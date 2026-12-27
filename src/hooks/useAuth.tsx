/**
 * =============================================================================
 * PULSE Frontend — Auth Context (useAuth)
 * =============================================================================
 *
 * Центральный хук управления аутентификацией.
 * Хранит состояние: user, isLoggedIn, portfolio (теги пользователя).
 *
 * Архитектура:
 *   - React Context API (данные доступны во всём приложении)
 *   - JWT токен хранится ТОЛЬКО в localStorage (ключ: 'pulse_token')
 *   - Всё остальное (user, теги) — на бэкенде (PostgreSQL)
 *
 * Проблема: Race Condition (ИСПРАВЛЕНО)
 *   При загрузке страницы useEffect шлёт GET /auth/me (проверка старого токена).
 *   Если пользователь быстро вводит логин/пароль — login() сохраняет НОВЫЙ токен.
 *   Старый запрос возвращается с 401 и НЕ должен стирать новый токен.
 *
 * Решение:
 *   - Запоминаем токен на момент старта запроса (tokenAtStart)
 *   - При 401: стираем localStorage ТОЛЬКО если токен не изменился
 *   - api.ts: dispatch 'auth:logout' ДО удаления токена (useAuth проверяет)
 */

import { useState, useCallback, useEffect, createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { initPushNotifications } from '@/lib/push'
import { saveTokenToNativeStorage, clearNativeStorage } from '@/lib/nativeAuth'
import { safeStorage } from '@/lib/safeStorage'
import { Capacitor } from '@capacitor/core'

// ─── Типы данных ──────────────────────────────────────────────────────────

export interface User {
  id: string
  username: string
  email: string
  isVerified: boolean
  isAdmin: boolean
  // Согласие на передачу файлов оператору ИИ (§5 TZ фактчекинга)
  ai_file_consent: boolean
  ai_file_consent_at?: string | null
  subscription: {
    plan: string
    active: boolean
    expiresAt: string | null
    autoRenew: boolean
    daysLeft: number
    inGracePeriod: boolean
    scheduledDowngrade: string | null
    // ТЗ-208: фича-флаги effective-плана с бэкенда (buildSubscriptionStatus)
    features?: Record<string, boolean>
  }
}

export interface PortfolioTag {
  id: string
  tag_id: string
  tag_name: string
  tag_type: string
  enriched?: boolean
  is_frozen?: boolean
  news_per_month?: number
}

// Интерфейс контекста — что доступно через useAuth()
interface AuthCtx {
  user: User | null           // Данные пользователя (null = не вошёл)
  isLoggedIn: boolean         // Упрощённая проверка
  isLoading: boolean          // Идёт инициализация (показываем спиннер)
  initError: 'transport' | null // Ошибка инициализации: таймаут/сеть
  hasToken: boolean           // ТЗ-46: синхронный признак наличия токена (не валидности!)
  portfolio: PortfolioTag[]   // Теги пользователя (портфель)
  tagVersion: number          // Инкрементируется при изменении тегов
  login: (email: string, password: string) => Promise<{ success: boolean; error?: string; code?: string | null; status?: number | null }>
  logout: () => void
  register: (username: string, email: string, password: string) => Promise<{ success: boolean; starterTags?: Array<{ tag_name: string; tag_type: string }>; error?: string; code?: string | null; status?: number | null }>
  forgotPassword: (email: string) => Promise<{ success: boolean; error?: string }>
  verifyCode: (email: string, code: string) => Promise<{ success: boolean; resetToken?: string; error?: string }>
  resetPassword: (resetToken: string, password: string) => Promise<{ success: boolean; error?: string }>
  loadPortfolio: () => Promise<void>
  addTag: (tag: { tagId: string; tagName: string; tagType: string }) => Promise<{ success: boolean; tag?: PortfolioTag; alreadySubscribed?: boolean; error?: string }>
  removeTag: (tagId: string) => Promise<boolean>
  refreshUser: () => Promise<void>
  retryInit: () => void       // Повторить инициализацию после транспортной ошибки
}

// Создаём React Context (глобальное хранилище для auth)
const AuthContext = createContext<AuthCtx | null>(null)

// ═══════════════════════════════════════════════════════════════════════════
// AuthProvider — обёртка для всего приложения (в main.tsx)
// ═══════════════════════════════════════════════════════════════════════════
export function AuthProvider({ children }: { children: ReactNode }) {
  // ─── Состояние ────────────────────────────────────────────────────────
  const queryClient = useQueryClient()
  const [user, setUser] = useState<User | null>(null)
  const [isLoggedIn, setIsLoggedIn] = useState(false)
  const [isLoading, setIsLoading] = useState(true)  // true = проверяем токен
  const [initError, setInitError] = useState<'transport' | null>(null)
  const [hasToken, setHasToken] = useState(() => !!safeStorage.get('pulse_token'))
  const [portfolio, setPortfolio] = useState<PortfolioTag[]>([])
  const [tagVersion, setTagVersion] = useState(0)

  // ═══════════════════════════════════════════════════════════════════════
  // Инициализация при загрузке страницы (F5)
  // ═══════════════════════════════════════════════════════════════════════
  // Проверяем: есть ли токен в localStorage? Валиден ли он?
  // Если да — восстанавливаем сессию без повторного ввода пароля.
  const initAuth = useCallback(() => {
    const tokenAtStart = safeStorage.get('pulse_token')
    if (!tokenAtStart) {
      setInitError(null)  // токена нет — ошибка инициализации не актуальна
      setIsLoading(false)  // Нет токена — сразу показываем "Войти"
      return
    }

    // ТЗ-46/47: запрашиваем /auth/me и /user/tags параллельно, убираем водопад.
    // Нога tags ловит свои ошибки локально — падение tags НЕ должно разлогинивать сессию.
    // Race guard перенесён на оба ответа: если токен изменился, не применяем ничего.
    Promise.all([
      api.get('/auth/me'),
      api.get('/user/tags').catch(() => ({ tags: [] })),
    ])
      .then(([me, tags]) => {
        const currentToken = safeStorage.get('pulse_token')
        if (currentToken !== tokenAtStart) return  // устаревший запрос — не применяем НИЧЕГО

        if (me.user) {
          setUser(mapUser(me.user))
          setIsLoggedIn(true)
          setInitError(null)
          setPortfolio(tags.tags || [])
          saveTokenToNativeStorage(tokenAtStart).catch(() => {})
          initPushNotifications().catch(() => {})
        } else {
          setInitError(null)
        }
      })
      .catch((err) => {
        if (err?.isTransportError) {
          setInitError('transport')
          return
        }
        setInitError(null)
        const currentToken = safeStorage.get('pulse_token')
        if (currentToken === tokenAtStart) {
          safeStorage.remove('pulse_token')
          setHasToken(false)
          clearNativeStorage().catch(() => {})
        }
      })
      .finally(() => {
        setIsLoading(false)
      })
  }, [])

  useEffect(() => { initAuth() }, [initAuth])

  const retryInit = useCallback(() => {
    setIsLoading(true)
    initAuth()
  }, [initAuth])

  // ═══════════════════════════════════════════════════════════════════════
  // Эффект 2: Слушаем событие 401 logout от api.ts
  // ═══════════════════════════════════════════════════════════════════════
  // Когда api.ts получает 401 — он dispatch 'auth:logout' CustomEvent.
  // Мы слушаем это событие и обновляем React state.
  useEffect(() => {
    const handleLogout = () => {
      // Только если токена НЕТ — иначе это ложное срабатывание
      if (safeStorage.get('pulse_token')) return
      clearNativeStorage().catch(() => {})
      setUser(null)
      setPortfolio([])
      setIsLoggedIn(false)
      setHasToken(false)
    }
    window.addEventListener('auth:logout', handleLogout)
    return () => window.removeEventListener('auth:logout', handleLogout)
  }, [])

  // ─── Загрузка портфеля (тегов) с бэкенда ────────────────────────────
  const loadPortfolio = useCallback(async () => {
    try {
      const data = await api.get('/user/tags')
      setPortfolio(data.tags || [])
    } catch {
      // ТЗ-266 (D4): сетевой сбой НЕ обнуляет портфель — иначе один failing
      // /user/tags (напр. visibilitychange-рефетч) стирает теги на главной,
      // selectedTags пустеет и саммари размонтируется, хотя теги живы на сервере
    }
  }, [])

  // ─── Добавление тега ────────────────────────────────────────────────
  const addTag = useCallback(async (tag: { tagId: string; tagName: string; tagType: string }) => {
    try {
      const data = await api.post('/user/tags', tag)
      if (data.tag) {
        const returnedTag: PortfolioTag = {
          id: data.tag.tag_id,
          tag_id: data.tag.tag_id,
          tag_name: data.tag.tag_name,
          tag_type: data.tag.tag_type,
          enriched: data.tag.enriched,
        }

        setPortfolio(prev => {
          // Если тег уже есть (например, найден по транслиту), не дублируем строку
          if (prev.some(t => t.tag_id === returnedTag.tag_id)) {
            return prev.map(t => (t.tag_id === returnedTag.tag_id ? { ...t, ...returnedTag } : t))
          }
          return [...prev, returnedTag]
        })
        setTagVersion(v => v + 1)  // инвалидируем кэш каруселей

        // Если обогащение пошло в фон — опрашиваем статус через 5/10/20 сек
        if (data.backgroundEnrichmentStarted && returnedTag.tag_id) {
          const delays = [5000, 10000, 20000]
          const tagId = returnedTag.tag_id
          ;(async () => {
            for (const delay of delays) {
              await new Promise(r => setTimeout(r, delay))
              try {
                const fresh = await api.get('/user/tags')
                const freshTags: PortfolioTag[] = fresh.tags || []
                const freshTag = freshTags.find((t: PortfolioTag) => t.tag_id === tagId)
                if (freshTag) {
                  setPortfolio(prev =>
                    prev.map(t => (t.tag_id === tagId ? { ...t, enriched: freshTag.enriched } : t))
                  )
                  if (freshTag.enriched) break
                }
              } catch (e) {
                // игнорируем ошибки polling
              }
            }
          })().catch(() => {})
        }

        return { success: true, tag: returnedTag, alreadySubscribed: data.alreadySubscribed === true }
      }
      return { success: false, error: 'Unknown error' }
    } catch (err: any) {
      return {
        success: false,
        error: err.message || 'Failed to add tag',
      }
    }
  }, [])

  // ─── Удаление тега ──────────────────────────────────────────────────
  const removeTag = useCallback(async (tagId: string) => {
    try {
      await api.delete(`/user/tags/${tagId}`)
      setPortfolio(prev => prev.filter(t => t.tag_id !== tagId))
      setTagVersion(v => v + 1)  // инвалидируем кэш каруселей
      return true
    } catch {
      return false
    }
  }, [])

  // ═══════════════════════════════════════════════════════════════════════
  // Логин ────────────────────────────────────────────────────────────────
  // 1. Шлём email/password на бэкенд
  // 2. Получаем JWT токен → сохраняем в localStorage
  // 3. Загружаем данные пользователя и портфель
  // ═══════════════════════════════════════════════════════════════════════
  const login = useCallback(async (email: string, password: string) => {
    try {
      const data = await api.post('/auth/login', { email, password, source: Capacitor.getPlatform() })
      safeStorage.set('pulse_token', data.token)  // Сохраняем токен
      setHasToken(true)
      setUser(mapUser(data.user))
      setIsLoggedIn(true)
      // Теги приходят сразу в ответе логина (TZ-05). Fallback — старая загрузка.
      if (Array.isArray(data.tags)) {
        setPortfolio(data.tags)
      } else {
        loadPortfolio().catch(() => {})
      }
      // Фоновые задачи — не блокируем закрытие модалки
      saveTokenToNativeStorage(data.token).catch(() => {})
      initPushNotifications().catch(() => {})
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message || 'Неправильный логин или пароль', code: err.data?.code ?? null, status: err.status ?? null }
    }
  }, [loadPortfolio])

  // ─── Регистрация ────────────────────────────────────────────────────
  const register = useCallback(async (username: string, email: string, password: string) => {
    try {
      // ТЗ-187: токен разового шеринга урока (если гость открыл меджик-линк) —
      // бэк атрибутирует регистрацию шереру (registration_source='lesson_share').
      const shareToken = safeStorage.get('lesson_share_token') || undefined
      const data = await api.post('/auth/register', {
        username, email, password, source: Capacitor.getPlatform(),
        share_token: shareToken,
      })
      safeStorage.set('pulse_token', data.token)
      if (shareToken) safeStorage.remove('lesson_share_token')
      setHasToken(true)
      setUser(mapUser(data.user))
      setIsLoggedIn(true)
      setPortfolio([])
      // ТЗ-119 v3: стартовые теги уже созданы на бэке — подтягиваем портфель
      loadPortfolio().catch(() => {})
      // Фоновая синхронизация с нативным хранилищем — не блокируем UI
      saveTokenToNativeStorage(data.token).catch(() => {})
      // Register push token after registration
      initPushNotifications().catch(() => {})
      const starterTags: Array<{ tag_name: string; tag_type: string }> = Array.isArray(data.starterTags)
        ? data.starterTags
        : []
      return { success: true, starterTags }
    } catch (err: any) {
      return { success: false, error: err.message || 'Ошибка регистрации', code: err.data?.code ?? null, status: err.status ?? null }
    }
  }, [loadPortfolio])

  // ─── Обновление данных пользователя (после оплаты и т.д.) ───────────
  const refreshUser = useCallback(async () => {
    try {
      const data = await api.get('/auth/me')
      if (data.user) {
        setUser(mapUser(data.user))
      }
    } catch {
      // ignore — не логируем ошибку, это опциональный вызов
    }
  }, [])

  // ═══════════════════════════════════════════════════════════════════════
  // Эффект 3: обновляем пользователя при возврате во вкладку
  // (immediate-downgrade, оплата в другой табе и т.д.)
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    const handleVisibility = () => {
      if (document.visibilityState !== 'visible' || !isLoggedIn) return
      // 1) user (план, грейс)
      refreshUser().catch(() => {})
      // 2) portfolio — свежие is_frozen после auto-fallback кроном (Gap A)
      loadPortfolio().catch(() => {})
      // 3) событие для потребителей (FreezeTagsBanner и др.)
      window.dispatchEvent(new CustomEvent('subscription:refresh'))
    }
    document.addEventListener('visibilitychange', handleVisibility)
    return () => document.removeEventListener('visibilitychange', handleVisibility)
  }, [isLoggedIn, refreshUser, loadPortfolio])

  // ═══════════════════════════════════════════════════════════════════════
  // Эффект 4: dev-предупреждения о неконсистентных состояниях подписки
  // ═══════════════════════════════════════════════════════════════════════
  useEffect(() => {
    if (import.meta.env.DEV && user?.subscription) {
      const sub = user.subscription
      if (!sub.active && sub.inGracePeriod) {
        console.warn('[useAuth] неконсистентный грейс: active=false, inGracePeriod=true', sub)
      }
      if (!sub.active && !sub.inGracePeriod && sub.plan && sub.plan !== 'free') {
        console.warn('[useAuth] залипший premium без грейса (ожидается auto-fallback):', sub)
      }
    }
  }, [user])

  // ═══════════════════════════════════════════════════════════════════════
  // Восстановление пароля — запрос кода
  // ═══════════════════════════════════════════════════════════════════════
  const forgotPassword = useCallback(async (email: string) => {
    try {
      await api.post('/auth/forgot-password', { email })
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message || 'Не удалось отправить код' }
    }
  }, [])

  // ═══════════════════════════════════════════════════════════════════════
  // Восстановление пароля — проверка кода
  // ═══════════════════════════════════════════════════════════════════════
  const verifyCode = useCallback(async (email: string, code: string) => {
    try {
      const data = await api.post('/auth/verify-code', { email, code })
      return { success: true, resetToken: data.resetToken }
    } catch (err: any) {
      return { success: false, error: err.message || 'Неверный или просроченный код' }
    }
  }, [])

  // ═══════════════════════════════════════════════════════════════════════
  // Восстановление пароля — установка нового пароля
  // ═══════════════════════════════════════════════════════════════════════
  const resetPassword = useCallback(async (resetToken: string, password: string) => {
    try {
      const data = await api.post('/auth/reset-password', { resetToken, password })
      safeStorage.set('pulse_token', data.token)
      setHasToken(true)
      setUser(mapUser(data.user))
      setIsLoggedIn(true)
      // Фоновые задачи — не блокируем закрытие флоу
      saveTokenToNativeStorage(data.token).catch(() => {})
      loadPortfolio().catch(() => {})
      initPushNotifications().catch(() => {})
      return { success: true }
    } catch (err: any) {
      return { success: false, error: err.message || 'Не удалось сменить пароль' }
    }
  }, [loadPortfolio])

  // ─── Выход ──────────────────────────────────────────────────────────
  const logout = useCallback(() => {
    safeStorage.remove('pulse_token')  // Удаляем токен
    // ТЗ-293: гасим cookie-сессию (она же несёт /ai-fund навигацию) —
    // иначе после «Выйти» полная перезагрузка /ai-fund осталась бы залогинена.
    if (typeof document !== 'undefined') {
      document.cookie = 'pulse_token=; Path=/; SameSite=Lax; Max-Age=0'
    }
    clearNativeStorage().catch(() => {})
    setUser(null)
    setPortfolio([])
    setIsLoggedIn(false)
    setHasToken(false)
    // ТЗ-46: чистим весь RQ-кэш при смене/выходе пользователя,
    // чтобы данные юзера A не мелькали у юзера B.
    queryClient.clear()
  }, [queryClient])

  // ─── Провайдер — делает данные доступными всему приложению ──────────
  return (
    <AuthContext.Provider value={{
      user, isLoggedIn, isLoading, initError, hasToken, portfolio, tagVersion,
      login, logout, register, forgotPassword, verifyCode, resetPassword,
      loadPortfolio, addTag, removeTag, refreshUser, retryInit
    }}>
      {children}
    </AuthContext.Provider>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// mapUser — преобразуем ответ бэкенда в тип User
// ═══════════════════════════════════════════════════════════════════════════
function mapUser(u: any): User {
  const sub = u.subscription || {}
  return {
    id: u.id,
    username: u.username,
    email: u.email,
    isVerified: u.is_verified ?? false,
    isAdmin: u.is_admin === true || u.is_admin === 1,
    ai_file_consent: u.ai_file_consent === true || !!u.ai_file_consent_at,
    ai_file_consent_at: u.ai_file_consent_at ?? null,
    subscription: {
      plan: sub.plan || 'free',
      active: sub.active ?? false,
      expiresAt: sub.expiresAt ?? null,
      autoRenew: sub.autoRenew ?? true,
      daysLeft: sub.daysLeft ?? 0,
      inGracePeriod: sub.inGracePeriod ?? false,
      scheduledDowngrade: sub.scheduledDowngrade ?? null,
      // ТЗ-208: без этого поля isFeatureAccessible всегда false — гейт фич сломан для всех
      features: sub.features,
    },
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// useAuth — хук для доступа к контексту
// ═══════════════════════════════════════════════════════════════════════════
// Использование: const { user, isLoggedIn, login, logout } = useAuth()
export function useAuth(): AuthCtx {
  const ctx = useContext(AuthContext)
  if (!ctx) throw new Error('useAuth must be inside AuthProvider')
  return ctx
}
