import { useState, useEffect, useCallback, useMemo, useRef } from 'react'
import { Link, useParams, useNavigate } from 'react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { useAuth } from '@/hooks/useAuth'
import { api } from '@/lib/api'
import { resolveMediaUrl } from '@/lib/media'
import { initPushNotifications, getPushPermissionState, isPushAvailable } from '@/lib/push'
import {
  User, Shield, Calendar, LogOut, ArrowLeft, Trash2,
  CreditCard, Zap, Crown, Clock, Bell, MessageCircle, Link2,
  Unlink, Mail, Check, Sparkles, Tag, AlertTriangle, Lock,
  Landmark, Database, Inbox, GraduationCap, Terminal, Star, ListTodo,
} from 'lucide-react'
import { isPremiumUser, isInGrace, isExpiredPaidPlan } from '@/lib/subscription'
import { fetchMyCourses, fetchHighlights } from '@/lib/educationApi' // ТЗ-237
import { useUndoableDelete } from '@/hooks/useUndoableDelete' // ТЗ-240
import type { Highlight } from '@/lib/educationApi'
import { StickyNote } from 'lucide-react' // ТЗ-237
import type { MyCourse } from '@/lib/educationApi'
import { lastActivityLabel } from '@/lib/lastActivity'
import NotificationMatrix from '@/components/NotificationMatrix'
import { useChannelFeatures } from '@/hooks/useChannelFeatures'
import ProfileTodoActions, { useOpenTodoActions } from '@/components/education/ProfileTodoActions' // ТЗ-251
import BrokersTab from '@/pages/account/BrokersTab'
import DataTab from '@/pages/account/DataTab'
import SubmissionsTab from '@/pages/account/SubmissionsTab'
import McpTokensTab from '@/pages/account/McpTokensTab'
// TZ-197-club Задача 7: вкладка «Клуб» (закрытый Telegram-канал)
import ClubTab from '@/pages/account/ClubTab'

/* =============================================================================
   PULSE — Profile Page (Liquid Glass Design)
   ============================================================================= */

interface StatsData {
  total_news: number
  total_news_24h: number
  personal_news: number
  personal_news_24h: number
  user_tags_count: number
}

interface PaymentItem {
  id: string
  amount: number
  base_amount: number
  discount: number
  status: string
  paid_at: string
  created_at: string
  plan_id?: string
  billing_cycle?: string
  promo_discount_type?: 'percent' | 'trial' | null
  promo_discount_value?: number
}

interface SavedMethod {
  id: string
  payment_method_id: string
  card_last4: string
  card_brand: string
  card_expiry: string
  is_default: boolean
}

interface Renewal {
  id: string
  plan_id: string
  billing_cycle: string
  status: string
  period_start: string
  period_end: string
  amount?: number
  paid_at?: string
}

interface TariffData {
  subscription: {
    plan: string
    active: boolean
    expiresAt: string | null
    autoRenew: boolean
    daysLeft: number
    inGracePeriod: boolean
    scheduledDowngrade: string | null
  }
  plan: {
    id: string
    name: string
    price?: number
    tagLimit: number
    features: Record<string, any>
  }
  tagUsage: {
    active: number
    frozen: number
    limit: number
  }
  savedMethods: SavedMethod[]
  renewals: Renewal[]
}

// TZ-197-club Задача 7: вкладка «Клуб» — закрытый Telegram-канал по тарифу
type TabType = 'profile' | 'notifications' | 'data' | 'tariff' | 'club' | 'payments' | 'brokers' | 'submissions' | 'mcp'

interface TelegramStatus {
  connected: boolean
  channelExists?: boolean
  chatId?: string
}

const easeOutExpo: [number, number, number, number] = [0.16, 1, 0.3, 1]

/* ─── Liquid Glass Card ─── */
function GlassCard({
  children,
  className = '',
  accentColor,
}: {
  children: React.ReactNode
  className?: string
  accentColor?: string
}) {
  return (
    <div
      className={`rounded-2xl p-6 md:p-8 relative overflow-hidden ${className}`}
      style={{
        background: 'rgba(255, 255, 255, 0.02)',
        backdropFilter: 'blur(12px) saturate(180%)',
        WebkitBackdropFilter: 'blur(12px) saturate(180%)',
        border: `1px solid ${accentColor ? accentColor + '20' : 'rgba(255, 255, 255, 0.06)'}`,
      }}
    >
      {accentColor && (
        <div
          className="absolute -top-20 -right-20 w-40 h-40 rounded-full opacity-15 pointer-events-none"
          style={{ background: `radial-gradient(circle, ${accentColor}30, transparent)` }}
        />
      )}
      {children}
    </div>
      )
}

/* ─── Toggle Switch ─── */
function Toggle({
  enabled,
  onChange,
  activeColor = '#00D4FF',
}: {
  enabled: boolean
  onChange: () => void
  activeColor?: string
}) {
  return (
    <button
      onClick={onChange}
      className="w-11 h-6 rounded-full transition-colors relative shrink-0"
      style={{ backgroundColor: enabled ? activeColor : '#333' }}
    >
      <div
        className="w-5 h-5 rounded-full bg-white absolute top-0.5 transition-all shadow-sm"
        style={{ left: enabled ? '24px' : '2px' }}
      />
    </button>
  )
}

/* ─── ТЗ-251 Задача 10: карточка «Действия из курсов» (профиль) ─── */
function TodoActionsCard() {
  const items = useOpenTodoActions()
  if (!items || items.length === 0) return null
  return (
    <GlassCard accentColor="#00D4FF">
      <div className="flex items-center gap-3 mb-4">
        <div
          className="w-9 h-9 rounded-lg flex items-center justify-center"
          style={{ backgroundColor: 'rgba(0, 212, 255, 0.08)', border: '1px solid rgba(0, 212, 255, 0.15)' }}
        >
          <ListTodo size={18} style={{ color: '#00D4FF' }} />
        </div>
        <h2 className="text-base font-bold text-white">Действия из курсов</h2>
      </div>
      <ProfileTodoActions items={items} />
    </GlassCard>
  )
}

/* ─── Main Component ─── */
export default function Profile() {
  const { user, isLoggedIn, logout, portfolio, removeTag } = useAuth()
  // ТЗ-240: undo-удаление заметок — строго наверху компонента (правила хуков)
  const { scheduleDelete, deletingIds, restoredIds } = useUndoableDelete()
  const { tab } = useParams<{ tab?: string }>()
  const navigate = useNavigate()
  const [activeTab, setActiveTab] = useState<TabType>(() => {
    if (tab === 'subscription') return 'tariff'
    if (tab && ['profile', 'notifications', 'data', 'tariff', 'club', 'payments', 'brokers', 'submissions', 'mcp'].includes(tab)) return tab as TabType
    return 'profile'
  })
  const [stats, setStats] = useState<StatsData | null>(null)
  const [myCourses, setMyCourses] = useState<MyCourse[] | null>(null)
  // ТЗ-237: «Мои заметки» — 3 последних + total для «Все заметки (N)»
  const [myNotes, setMyNotes] = useState<Highlight[] | null>(null)
  const [myNotesTotal, setMyNotesTotal] = useState(0)
  const [payments, setPayments] = useState<PaymentItem[]>([])
  const [loadingPayments, setLoadingPayments] = useState(false)
  const [tgStatus, setTgStatus] = useState<TelegramStatus | null>(null)
  const [loadingTg, setLoadingTg] = useState(false)
  const [tgLink, setTgLink] = useState<string | null>(null)
  const [emailDigest, setEmailDigest] = useState<{ email: string }>({
    email: '',
  })
  const [loadingEmail, setLoadingEmail] = useState(false)
  const [emailSaved, setEmailSaved] = useState(false)
  const [pushPermission, setPushPermission] = useState<'granted' | 'denied' | 'prompt' | 'unsupported'>('unsupported')
  const [pushLoading, setPushLoading] = useState(false)
  const [tariff, setTariff] = useState<TariffData | null>(null)
  const [loadingTariff, setLoadingTariff] = useState(false)
  const [trialInfo, setTrialInfo] = useState<{ active: boolean; daysLeft: number; renewalPrice: number } | null>(null)
  const [updateCardLoading, setUpdateCardLoading] = useState(false)
  const [showDowngradeModal, setShowDowngradeModal] = useState(false)
  const [downgradeTarget, setDowngradeTarget] = useState<string | null>(null)
  const [downgradePreview, setDowngradePreview] = useState<{ tagId: string; tagName: string; tagType: string }[]>([])
  const [downgradeLoading, setDowngradeLoading] = useState(false)
  const [allPlans, setAllPlans] = useState<{ id: string; name: string; tag_limit: number; features: Record<string, any> }[]>([])
  const channels = useChannelFeatures()

  // Load all plans (for lost features comparison)
  useEffect(() => {
    if (!isLoggedIn) return
    api.get('/plans')
      .then(data => setAllPlans(data.plans || data || []))
      .catch(() => setAllPlans([]))
  }, [isLoggedIn])

  // Load stats
  useEffect(() => {
    if (isLoggedIn) {
      api.get('/user/stats')
        .then(data => setStats(data))
        .catch(() => setStats(null))
    }
  }, [isLoggedIn])

  // ТЗ-126: «Продолжить обучение» — мои курсы (первая карточка вкладки profile).
  // Ошибка/пусто — секция просто не рендерится (без error-стейта на весь таб).
  useEffect(() => {
    if (activeTab !== 'profile' || !isLoggedIn) return
    let cancelled = false
    fetchMyCourses()
      .then(data => { if (!cancelled) setMyCourses(data.courses) })
      .catch(() => { if (!cancelled) setMyCourses(null) })
    // ТЗ-237: заметки — limit=4 (3 карточки + total счётчика); моки без функции — молча
    try {
      fetchHighlights({ limit: 4 })
        .then(d => {
          if (cancelled) return
          setMyNotes(Array.isArray(d?.items) ? d.items.slice(0, 3) : [])
          setMyNotesTotal(Number(d?.total || 0))
        })
        .catch(() => { if (!cancelled) setMyNotes([]) })
    } catch { setMyNotes([]) }
    return () => { cancelled = true }
  }, [activeTab, isLoggedIn])

  // ТЗ-240: удаление заметки из ЛК — undo-паттерн: карточка тает на месте
  // (.dying), DELETE отложен на 5 сек; список и счётчик «Все заметки (N)»
  // меняем только после фактически успешного DELETE (при undo/ошибке не трогаем)
  const handleDeleteNote = (id: string) => {
    scheduleDelete(id, {
      surface: 'profile',
      onDeleted: () => {
        setMyNotes(prev => (prev || []).filter(n => n.id !== id))
        setMyNotesTotal(t => Math.max(0, t - 1))
      },
    })
  }

  // Load Telegram status + auto-refresh while on notifications tab
  const loadTgStatus = useCallback(async () => {
    try {
      const data = await api.get('/user/telegram-status')
      setTgStatus(data)
    } catch {
      // silent fail — polling should not spam errors
    }
  }, [])

  useEffect(() => {
    if (activeTab !== 'notifications' || !isLoggedIn) return

    let isMounted = true
    setLoadingTg(true)
    loadTgStatus().finally(() => {
      if (isMounted) setLoadingTg(false)
    })

    const interval = setInterval(() => {
      loadTgStatus()
    }, 5000)

    const handleFocus = () => {
      if (activeTab === 'notifications') loadTgStatus()
    }
    window.addEventListener('focus', handleFocus)

    return () => {
      isMounted = false
      clearInterval(interval)
      window.removeEventListener('focus', handleFocus)
    }
  }, [activeTab, isLoggedIn, loadTgStatus])

  // Load Email digest settings (override address only; enabled lives in matrix)
  useEffect(() => {
    if (activeTab === 'notifications' && isLoggedIn) {
      setLoadingEmail(true)
      api.get('/user/email-settings')
        .then(data => setEmailDigest({ email: data.email || '' }))
        .catch(() => setEmailDigest({ email: '' }))
        .finally(() => setLoadingEmail(false))
    }
  }, [activeTab, isLoggedIn])

  // Load Push permission state only (enabled flags moved to matrix)
  useEffect(() => {
    if (activeTab !== 'notifications' || !isLoggedIn) return

    const loadPush = async () => {
      setPushLoading(true)
      try {
        const permission = await getPushPermissionState()
        setPushPermission(permission)
      } catch {
        setPushPermission('unsupported')
      } finally {
        setPushLoading(false)
      }
    }

    loadPush()
  }, [activeTab, isLoggedIn])

  const saveEmailDigest = async () => {
    setLoadingEmail(true)
    try {
      await api.post('/user/email-settings', { email: emailDigest.email })
      setEmailSaved(true)
      setTimeout(() => setEmailSaved(false), 3000)
    } catch {
      alert('Ошибка сохранения email')
    } finally {
      setLoadingEmail(false)
    }
  }

  const handleEnablePush = async () => {
    setPushLoading(true)
    try {
      const registered = await initPushNotifications()
      const permission = await getPushPermissionState()
      setPushPermission(permission)
      if (!registered && permission === 'denied') {
        alert('Разрешите уведомления в настройках устройства')
      }
    } finally {
      setPushLoading(false)
    }
  }

  const generateTgLink = async () => {
    setLoadingTg(true)
    try {
      const data = await api.get('/telegram/link')
      if (data.deepLink) setTgLink(data.deepLink)
      else if (data.error) alert('Ошибка: ' + data.error)
    } catch (err: any) {
      const msg = err.message || ''
      if (msg.includes('403') || msg.includes('Premium')) alert('Требуется подписка Premium')
      else alert('Ошибка: ' + msg)
    } finally {
      setLoadingTg(false)
    }
  }

  const disconnectTg = async () => {
    if (!confirm('Отключить Telegram-уведомления?')) return
    try {
      await api.post('/user/telegram-disconnect', {})
      setTgStatus(prev => prev ? { ...prev, connected: false } : null)
      setTgLink(null)
    } catch {
      alert('Ошибка отключения')
    }
  }

  useEffect(() => {
    if (activeTab === 'payments') {
      setLoadingPayments(true)
      api.get('/payment/history')
        .then(data => setPayments(data.payments || []))
        .catch(() => {})
        .finally(() => setLoadingPayments(false))
    }
  }, [activeTab])

  // Sync URL tab param with active tab
  useEffect(() => {
    const expected = activeTab === 'profile' ? undefined : activeTab
    if (expected && tab !== expected) {
      navigate(`/profile/${expected}`, { replace: true })
    } else if (!expected && tab) {
      navigate('/profile', { replace: true })
    }
  }, [activeTab, tab, navigate])

  // Load tariff status
  const loadTariff = useCallback(async () => {
    setLoadingTariff(true)
    try {
      const data = await api.get('/user/tariff-status')
      setTariff(data)
    } catch {
      setTariff(null)
    } finally {
      setLoadingTariff(false)
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'tariff' && isLoggedIn) {
      loadTariff()
    }
  }, [activeTab, isLoggedIn, loadTariff])

  // Detect active trial promo
  useEffect(() => {
    if (activeTab !== 'tariff' || !isLoggedIn || !tariff) {
      setTrialInfo(null)
      return
    }
    const detectTrial = async () => {
      try {
        const [history, myPlan] = await Promise.all([
          api.get('/payment/history'),
          api.get('/user/my-plan'),
        ])
        const payments: PaymentItem[] = history.payments || []
        const hasTrial = payments.some(p =>
          p.promo_discount_type === 'trial' &&
          (p.status === 'completed' || p.status === 'succeeded' || p.status === 'paid')
        )
        const renewalPrice = myPlan.plan?.price_monthly ?? myPlan.plan?.price ?? tariff.plan?.price ?? 0
        if (hasTrial && tariff.subscription.active && tariff.subscription.daysLeft > 0) {
          setTrialInfo({ active: true, daysLeft: tariff.subscription.daysLeft, renewalPrice })
        } else {
          setTrialInfo(null)
        }
      } catch {
        setTrialInfo(null)
      }
    }
    detectTrial()
  }, [activeTab, isLoggedIn, tariff])

  const handleUpdateCard = async () => {
    setUpdateCardLoading(true)
    try {
      const data = await api.post('/user/update-payment-method', {})
      if (data.confirmation_url) {
        window.location.href = data.confirmation_url
      } else {
        alert('Не удалось получить ссылку для обновления карты')
      }
    } catch (err: any) {
      alert(err.message || 'Ошибка при обновлении карты')
    } finally {
      setUpdateCardLoading(false)
    }
  }

  const openDowngradeModal = async (targetPlan: string) => {
    setDowngradeTarget(targetPlan)
    setShowDowngradeModal(true)
    setDowngradeLoading(true)
    try {
      const data = await api.get(`/user/downgrade-preview?targetPlan=${targetPlan}`)
      setDowngradePreview(data.tags || [])
    } catch {
      setDowngradePreview([])
    } finally {
      setDowngradeLoading(false)
    }
  }

  const confirmDowngrade = async () => {
    if (!downgradeTarget) return
    setDowngradeLoading(true)
    try {
      await api.post('/user/downgrade', { targetPlan: downgradeTarget })
      await loadTariff()
      setShowDowngradeModal(false)
    } catch {
      alert('Не удалось запланировать понижение')
    } finally {
      setDowngradeLoading(false)
    }
  }

  const cancelDowngrade = async () => {
    try {
      await api.post('/user/downgrade/cancel', {})
      await loadTariff()
    } catch {
      alert('Не удалось отменить понижение')
    }
  }

  const toggleAutoRenew = async () => {
    const next = !(tariff?.subscription.autoRenew ?? false)
    try {
      await api.post('/user/auto-renew', { enabled: next })
      setTariff(prev => prev ? { ...prev, subscription: { ...prev.subscription, autoRenew: next } } : prev)
    } catch {
      alert('Не удалось обновить настройки')
    }
  }

  const deleteMethod = async (id: string) => {
    if (!confirm('Удалить сохранённую карту?')) return
    try {
      await api.delete(`/user/payment-methods/${id}`)
      await loadTariff()
    } catch {
      alert('Не удалось удалить карту')
    }
  }

  const freePlan = allPlans.find(p => p.id === 'free')
  const lostFeatureLabels = useMemo(() => {
    if (!tariff || tariff.subscription.active) return []
    const currentFeatures = tariff.plan.features || {}
    const freeFeatures = freePlan?.features || { telegram: false, push: false, ai_summary: false, alerts: false, priority: 'normal' }
    const labels: Record<string, string> = {
      telegram: 'Telegram-дайджест',
      push: 'Push-уведомления',
      ai_summary: 'AI-саммари по портфелю',
      alerts: 'Sentiment-алерты',
      priority: 'Приоритетная доставка',
      early_delivery: 'Ранняя доставка',
      custom_thresholds: 'Кастомные пороги',
      club_access: 'Club доступ',
      api_access: 'API доступ',
    }
    return Object.entries(currentFeatures)
      .filter(([key, val]) => val === true && !freeFeatures[key])
      .map(([key]) => labels[key] || key)
  }, [tariff, freePlan])

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#0a0a0a' }}>
        <GlassCard className="text-center max-w-sm">
          <User className="w-12 h-12 text-[#6B7280] mx-auto mb-4" />
          <p className="mb-4 text-[#9CA3AF]">Войдите, чтобы увидеть профиль</p>
          <Link to="/" className="text-[#00D4FF] hover:underline text-sm">На главную</Link>
        </GlassCard>
      </div>
    )
  }

  const isPremium = user?.subscription?.active ?? false
  const expiresAt = user?.subscription?.expiresAt
  const daysLeft = expiresAt ? Math.max(0, Math.floor((new Date(expiresAt).getTime() - Date.now()) / 86400000)) : 0

  const tabs: { id: TabType; label: string; icon: typeof User }[] = [
    { id: 'profile', label: 'Профиль', icon: User },
    { id: 'notifications', label: 'Уведомления', icon: Bell },
    { id: 'data', label: 'Ваши данные', icon: Database },
    { id: 'brokers', label: 'Брокеры', icon: Landmark },
    { id: 'mcp', label: 'API / MCP', icon: Terminal },
    { id: 'tariff', label: 'Тариф', icon: Crown },
    { id: 'club', label: 'Клуб', icon: Star }, // TZ-197-club: сразу после «Тариф»
    { id: 'payments', label: 'Платежи', icon: CreditCard },
    { id: 'submissions', label: 'Мои предложения', icon: Inbox },
  ]

  // ТЗ-121 (аналог админки): активный таб прокручиваем в видимую область полосы
  // (только внутри полосы, без горизонтального скролла страницы)
  const tabsStripRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const strip = tabsStripRef.current
    const idx = tabs.findIndex(t => t.id === activeTab)
    const btn = idx >= 0 ? strip?.querySelectorAll('button')[idx] : undefined
    btn?.scrollIntoView({ inline: 'nearest', block: 'nearest' })
    // deps: только activeTab — tabs пересоздаётся каждый рендер, автоскролл нужен при смене таба
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab])

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#0a0a0a' }}>
      {/* ═══════ HERO HEADER ═══════ */}
      <div
        className="pt-24 pb-10 px-6 md:px-12"
        style={{
          background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(0, 212, 255, 0.06), transparent)',
        }}
      >
        <div className="max-w-[900px] mx-auto">
          {/* Back link */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            transition={{ duration: 0.4 }}
          >
            <Link
              to="/"
              className="inline-flex items-center gap-2 text-sm text-[#6B7280] hover:text-white transition-colors mb-6"
            >
              <ArrowLeft size={16} />
              <span>На главную</span>
            </Link>
          </motion.div>

          {/* User header */}
          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: easeOutExpo }}
            className="flex items-center gap-5"
          >
            {/* Avatar */}
            <div
              className="w-20 h-20 rounded-2xl flex items-center justify-center flex-shrink-0"
              style={{
                background: 'linear-gradient(135deg, rgba(0, 212, 255, 0.15), rgba(52, 211, 153, 0.1))',
                border: '1px solid rgba(0, 212, 255, 0.2)',
              }}
            >
              <User size={36} style={{ color: '#00D4FF' }} />
            </div>

            {/* Info */}
            <div className="flex-1 min-w-0">
              <div className="flex items-center gap-3 mb-1">
                <h1 className="text-3xl font-bold tracking-tight text-white">
                  {user?.username || 'Пользователь'}
                </h1>
                {isPremiumUser(user) && (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
                    style={{
                      background: 'linear-gradient(135deg, rgba(0, 212, 255, 0.15), rgba(0, 153, 204, 0.1))',
                      border: '1px solid rgba(0, 212, 255, 0.3)',
                      color: '#00D4FF',
                    }}
                  >
                    <Zap size={12} />
                    {user?.subscription?.plan || 'Premium'}
                  </span>
                )}
                {isInGrace(user) && (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
                    style={{
                      background: 'linear-gradient(135deg, rgba(245, 158, 11, 0.15), rgba(217, 119, 6, 0.1))',
                      border: '1px solid rgba(245, 158, 11, 0.3)',
                      color: '#FBBF24',
                    }}
                  >
                    <AlertTriangle size={12} />
                    {user?.subscription?.plan} · грейс {user?.subscription?.daysLeft} дн.
                  </span>
                )}
                {isExpiredPaidPlan(user) && (
                  <span
                    className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
                    style={{
                      background: 'rgba(107, 114, 128, 0.15)',
                      border: '1px solid rgba(107, 114, 128, 0.3)',
                      color: '#9CA3AF',
                    }}
                  >
                    <Shield size={12} />
                    Подписка истекла
                  </span>
                )}
              </div>
              <p className="text-[#9CA3AF] text-sm mb-2">{user?.email}</p>
              <div className="flex flex-wrap gap-3">
                {user?.isAdmin && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-purple-400">
                    <Shield size={12} />
                    Администратор
                  </span>
                )}
                {expiresAt && (
                  <span className="inline-flex items-center gap-1.5 text-xs text-[#6B7280]">
                    <Calendar size={12} />
                    {daysLeft > 0 ? `Осталось ${daysLeft} дн.` : 'Подписка истекла'}
                  </span>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      </div>

      {/* ═══════ TABS ═══════ */}
      <div className="max-w-[900px] mx-auto px-6 md:px-12 mb-8">
        {/* ТЗ-121 (аналог админки): на мобильных полоса табов скроллится
            горизонтально (7 табов не влезают в ширину) */}
        <div
          ref={tabsStripRef}
          className="flex gap-1 p-1 rounded-xl overflow-x-auto"
          style={{ background: 'rgba(255, 255, 255, 0.02)', border: '1px solid rgba(255, 255, 255, 0.06)', WebkitOverflowScrolling: 'touch' }}
        >
          {tabs.map(tab => {
            const Icon = tab.icon
            const isActive = activeTab === tab.id
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className="shrink-0 whitespace-nowrap md:flex-1 flex items-center justify-center gap-2 py-2.5 px-3 rounded-lg text-sm font-medium transition-all duration-200"
                style={{
                  backgroundColor: isActive ? 'rgba(0, 212, 255, 0.08)' : 'transparent',
                  color: isActive ? '#00D4FF' : '#6B7280',
                  border: isActive ? '1px solid rgba(0, 212, 255, 0.15)' : '1px solid transparent',
                }}
              >
                <Icon size={15} />
                {tab.label}
              </button>
            )
          })}
        </div>
      </div>

      {/* ═══════ CONTENT ═══════ */}
      <div className="max-w-[900px] mx-auto px-6 md:px-12 pb-20">
        <AnimatePresence mode="wait">
          {/* ====== TAB: PROFILE ====== */}
          {activeTab === 'profile' && (
            <motion.div
              key="profile"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.3, ease: easeOutExpo }}
              className="space-y-6"
            >
              {/* ТЗ-126: «Продолжить обучение» — первая карточка (перенос 1:1
                  по мокапу profile.html 49a2d96). Секция целиком скрыта при
                  пустом списке или ошибке запроса. */}
              {myCourses && myCourses.length > 0 && (
                <GlassCard accentColor="#00D4FF">
                  <div className="flex items-center gap-3 mb-5">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center"
                      style={{ backgroundColor: 'rgba(0, 212, 255, 0.08)', border: '1px solid rgba(0, 212, 255, 0.15)' }}
                    >
                      <GraduationCap size={18} style={{ color: '#00D4FF' }} />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-white">Продолжить обучение</h2>
                      <p className="text-xs text-[#6B7280]">Мои курсы</p>
                    </div>
                  </div>

                  <div className="flex flex-col" style={{ gap: 10 }}>
                    {myCourses.slice(0, 3).map(course => {
                      const p = course.progress
                      const done = p.percent === 100 || (course.next_lesson_id === null && p.total_lessons > 0)
                      const noLessons = p.total_lessons === 0 && course.next_lesson_id === null
                      const cover = course.cover_url ? (
                        <img
                          src={resolveMediaUrl(course.cover_url)}
                          alt={course.title}
                          className="flex-none object-cover"
                          style={{ width: 84, height: 56, borderRadius: 10, border: '1px solid #222' }}
                        />
                      ) : (
                        <div
                          className="flex-none"
                          style={{
                            width: 84, height: 56, borderRadius: 10, border: '1px solid #222',
                            background: 'linear-gradient(135deg, hsl(200 55% 14%), hsl(240 45% 22%))',
                          }}
                        />
                      )
                      const btnBase: React.CSSProperties = {
                        fontSize: '12.5px', fontWeight: 700, whiteSpace: 'nowrap',
                        borderRadius: 12, padding: '9px 16px', flex: 'none',
                      }
                      return (
                        <div
                          key={course.id}
                          className="flex items-center gap-3.5 flex-wrap"
                          style={{
                            background: 'rgba(255,255,255,.02)', border: '1px solid #1c1c1c',
                            borderRadius: 16, padding: '12px 14px',
                          }}
                        >
                          {cover}
                          <div className="flex-1 min-w-0">
                            <div
                              className="text-white"
                              style={{
                                fontSize: '13.5px', fontWeight: 700, marginBottom: 6,
                                overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
                              }}
                            >
                              {course.title}
                            </div>
                            <div className="flex items-center" style={{ gap: 10 }}>
                              <div
                                className="flex-1"
                                style={{ height: 4, background: '#1c1c1c', borderRadius: 2, overflow: 'hidden' }}
                              >
                                <div
                                  style={{
                                    display: 'block', height: '100%',
                                    background: done ? '#34D399' : '#00D4FF', borderRadius: 2,
                                    boxShadow: done ? '0 0 8px rgba(52,211,153,.5)' : '0 0 8px rgba(0,212,255,.5)',
                                    width: `${p.percent}%`,
                                  }}
                                />
                              </div>
                              {done ? (
                                <span style={{ fontSize: 11, fontWeight: 700, color: '#34D399', whiteSpace: 'nowrap' }}>✓ Пройден</span>
                              ) : (
                                <span style={{ fontSize: 11, fontWeight: 700, color: '#00D4FF', whiteSpace: 'nowrap' }}>{p.percent}%</span>
                              )}
                            </div>
                            {course.last_activity && (
                              <div style={{ fontSize: 11, color: '#6B7280', marginTop: 5 }}>
                                {lastActivityLabel(course.last_activity)}
                              </div>
                            )}
                          </div>
                          {noLessons ? (
                            <Link
                              to={`/education/${course.slug}`}
                              className="inline-block text-center transition-all hover:brightness-115 max-[560px]:w-full"
                              style={{ ...btnBase, background: 'transparent', border: '1px solid #2a2a2a', color: '#9CA3AF' }}
                            >
                              Открыть
                            </Link>
                          ) : done ? (
                            <Link
                              to={`/education/${course.slug}`}
                              className="inline-block text-center transition-all hover:brightness-115 max-[560px]:w-full"
                              style={{ ...btnBase, background: 'transparent', border: '1px solid #2a2a2a', color: '#9CA3AF' }}
                            >
                              Повторить
                            </Link>
                          ) : (
                            <Link
                              to={`/education/lesson/${course.next_lesson_id}`}
                              className="inline-block text-center text-[#060606] transition-all hover:brightness-115 max-[560px]:w-full"
                              style={{ ...btnBase, background: 'linear-gradient(135deg, #00D4FF, #0099CC)', border: 'none' }}
                            >
                              Продолжить
                            </Link>
                          )}
                        </div>
                      )
                    })}
                  </div>

                  {myCourses.length > 3 && (
                    <div className="mt-4 text-right">
                      <Link
                        to="/education?filter=mine"
                        className="text-xs font-semibold text-[#00D4FF] hover:brightness-115 transition-all"
                      >
                        Все мои курсы →
                      </Link>
                    </div>
                  )}
                </GlassCard>
              )}

              {/* ТЗ-251 Задача 10: «Действия из курсов» — все открытые дела по
                  всем курсам (кроме muted/snoozed), самое горячее первым;
                  пустой ответ — блок не рендерится (§6.4). */}
              <TodoActionsCard />

              {/* ТЗ-237: «Мои заметки» — компактный блок (≤3 + «Все заметки (N)»);
                  скрыт, если заметок нет (7.2) */}
              {myNotes && myNotes.length > 0 && (
                <GlassCard accentColor="#00D4FF">
                  <div className="flex items-center justify-between mb-4">
                    <div className="flex items-center gap-3">
                      <div
                        className="w-9 h-9 rounded-lg flex items-center justify-center"
                        style={{ backgroundColor: 'rgba(0, 212, 255, 0.08)', border: '1px solid rgba(0, 212, 255, 0.15)' }}
                      >
                        <StickyNote size={18} style={{ color: '#00D4FF' }} />
                      </div>
                      <h2 className="text-base font-bold text-white">Мои заметки</h2>
                    </div>
                    <Link
                      to="/education/review?tab=all"
                      className="text-xs font-semibold text-[#00D4FF] hover:brightness-115 transition-all"
                    >
                      Все заметки ({myNotesTotal})
                    </Link>
                  </div>
                  <div className="flex flex-col">
                    {myNotes.map((n, i) => (
                      <div
                        key={n.id}
                        className={`py-2.5 flex items-center gap-2 transition-colors hover:brightness-125${deletingIds.has(n.id) ? ' dying' : ''}${restoredIds.has(n.id) ? ' hl-restored' : ''}`}
                        style={i > 0 ? { borderTop: '1px solid #222222' } : undefined}
                      >
                        <Link
                          to={`/education/lesson/${n.lesson_id}?hl=${n.id}`}
                          className="flex-1 min-w-0"
                          onClick={(e) => { if (deletingIds.has(n.id)) e.preventDefault() }}
                        >
                          <span className="block text-[13px] leading-[1.45] text-[#D1D5DB]">
                            {n.exact_text.length > 120 ? `${n.exact_text.slice(0, 120)}…` : n.exact_text}
                          </span>
                          <span className="block text-[11px] text-[#9CA3AF] mt-1">
                            {n.course_title} · {n.lesson_title}
                          </span>
                        </Link>
                        <button
                          type="button"
                          className="hl-note-del"
                          aria-label="Удалить заметку"
                          onClick={() => handleDeleteNote(n.id)}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    ))}
                  </div>
                </GlassCard>
              )}

              {/* Stats Card */}
              <GlassCard accentColor="#10B981">
                  <div className="flex items-center gap-3 mb-5">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center"
                      style={{ backgroundColor: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.15)' }}
                    >
                      <Sparkles size={18} style={{ color: '#10B981' }} />
                    </div>
                    <div>
                      <h2 className="text-lg font-semibold text-white">Объём информации</h2>
                      <p className="text-xs text-[#6B7280]">Сколько новостей мы анализируем для вас</p>
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    {/* Total news */}
                    <div className="text-center p-4 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)' }}>
                      <div className="text-3xl font-bold text-white" style={{ fontSize: 'clamp(28px, 5vw, 36px)' }}>
                        {(stats?.total_news ?? 0).toLocaleString('ru-RU')}
                      </div>
                      <div className="text-xs text-[#6B7280] mt-1">новостей в базе</div>
                    </div>

                    {/* Personal news */}
                    <div className="text-center p-4 rounded-xl" style={{ background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.1)' }}>
                      <div className="text-3xl font-bold" style={{ color: '#10B981', fontSize: 'clamp(28px, 5vw, 36px)' }}>
                        {(stats?.personal_news ?? 0).toLocaleString('ru-RU')}
                      </div>
                      <div className="text-xs text-[#6B7280] mt-1">по вашим тегам</div>
                    </div>

                    {/* 24h total */}
                    <div className="text-center p-4 rounded-xl" style={{ background: 'rgba(255,255,255,0.03)' }}>
                      <div className="text-2xl font-semibold text-white">
                        +{(stats?.total_news_24h ?? 0).toLocaleString('ru-RU')}
                      </div>
                      <div className="text-xs text-[#6B7280] mt-1">за 24 часа</div>
                    </div>

                    {/* 24h personal */}
                    <div className="text-center p-4 rounded-xl" style={{ background: 'rgba(16, 185, 129, 0.05)', border: '1px solid rgba(16, 185, 129, 0.1)' }}>
                      <div className="text-2xl font-semibold" style={{ color: '#10B981' }}>
                        +{(stats?.personal_news_24h ?? 0).toLocaleString('ru-RU')}
                      </div>
                      <div className="text-xs text-[#6B7280] mt-1">по тегам за 24ч</div>
                    </div>
                  </div>

                  {(stats?.user_tags_count ?? portfolio.length) === 0 && (
                    <p className="text-xs text-[#6B7280] mt-4 text-center">
                      Добавьте теги — и увидите персональную статистику
                    </p>
                  )}
                </GlassCard>

              {/* Tags Card */}
              <GlassCard accentColor="#00D4FF">
                <div className="flex items-center gap-3 mb-5">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                    style={{ backgroundColor: 'rgba(0, 212, 255, 0.08)', border: '1px solid rgba(0, 212, 255, 0.15)' }}
                  >
                    <Tag size={18} style={{ color: '#00D4FF' }} />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-white">Мои теги</h2>
                    <p className="text-xs text-[#6B7280]">{portfolio.length} {portfolio.length === 1 ? 'тег' : portfolio.length < 5 ? 'тега' : 'тегов'}</p>
                  </div>
                </div>

                {portfolio.length === 0 ? (
                  <p className="text-[#6B7280] text-sm">Нет отслеживаемых тегов. Добавьте на главной странице.</p>
                ) : (
                  <div className="flex flex-wrap gap-2">
                    {portfolio.map(tag => (
                      <div
                        key={tag.id}
                        className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm"
                        style={{
                          background: tag.is_frozen
                            ? 'rgba(255, 255, 255, 0.03)'
                            : 'rgba(0, 212, 255, 0.06)',
                          border: tag.is_frozen
                            ? '1px solid rgba(255, 255, 255, 0.08)'
                            : '1px solid rgba(0, 212, 255, 0.12)',
                          color: tag.is_frozen ? '#9CA3AF' : '#00D4FF',
                        }}
                      >
                        {tag.is_frozen ? (
                          <Lock size={13} className="shrink-0" />
                        ) : (
                          <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: '#00D4FF' }} />
                        )}
                        <span>{tag.tag_name}</span>
                        {tag.is_frozen ? (
                          <Link
                            to="/pricing"
                            className="ml-1 text-[#00D4FF] hover:underline text-xs whitespace-nowrap"
                          >
                            Восстановить Premium
                          </Link>
                        ) : (
                          <button
                            onClick={() => removeTag(tag.tag_id)}
                            className="ml-1 text-[#6B7280] hover:text-red-400 transition-colors"
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </GlassCard>

              {/* Logout */}
              <GlassCard>
                <button
                  onClick={logout}
                  className="flex items-center gap-3 text-red-400 hover:text-red-300 transition-colors"
                >
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                    style={{ backgroundColor: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.15)' }}
                  >
                    <LogOut size={16} />
                  </div>
                  <span className="text-sm font-medium">Выйти из аккаунта</span>
                </button>
              </GlassCard>
            </motion.div>
          )}

          {/* ====== TAB: TARIFF ====== */}
          {activeTab === 'tariff' && (
            <motion.div
              key="tariff"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.3, ease: easeOutExpo }}
              className="space-y-6"
            >
              {loadingTariff ? (
                <div className="flex items-center justify-center py-12">
                  <div className="w-6 h-6 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
                </div>
              ) : !tariff ? (
                <GlassCard className="text-center py-10">
                  <p className="text-[#9CA3AF]">Не удалось загрузить данные тарифа</p>
                </GlassCard>
              ) : (
                <>
                  {/* Grace banner */}
                  {tariff.subscription.inGracePeriod && (
                    <div className="rounded-xl p-4 border border-amber-500/20 bg-amber-500/10 flex items-start gap-3">
                      <AlertTriangle size={18} className="text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm font-medium text-amber-200">Подписка истекла, но функции пока работают</p>
                        <p className="text-xs text-amber-200/70 mt-1">
                          Grace-период: осталось {tariff.subscription.daysLeft} дн. Оплатите продление, чтобы сохранить доступ.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* Current Tariff */}
                  <GlassCard accentColor={tariff.subscription.active ? '#00D4FF' : '#6B7280'}>
                    <div className="flex items-center gap-4 mb-6">
                      <div
                        className="w-14 h-14 rounded-xl flex items-center justify-center"
                        style={{
                          background: tariff.subscription.active
                            ? 'linear-gradient(135deg, rgba(0, 212, 255, 0.15), rgba(0, 153, 204, 0.1))'
                            : 'rgba(255, 255, 255, 0.03)',
                          border: `1px solid ${tariff.subscription.active ? 'rgba(0, 212, 255, 0.2)' : 'rgba(255, 255, 255, 0.06)'}`,
                        }}
                      >
                        {tariff.subscription.active ? <Zap size={28} style={{ color: '#00D4FF' }} /> : <Shield size={28} className="text-[#6B7280]" />}
                      </div>
                      <div>
                        <div className="flex items-center gap-2 mb-1">
                          <h2 className="text-xl font-bold text-white">{tariff.plan.name}</h2>
                          {trialInfo?.active && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold" style={{ backgroundColor: '#2563EB22', border: '1px solid #2563EB44', color: '#60A5FA' }}>
                              Пробный период
                            </span>
                          )}
                        </div>
                        <p className="text-sm text-[#6B7280]">
                          {tariff.subscription.inGracePeriod ? 'Grace-период' : tariff.subscription.active ? 'Активная подписка' : 'Базовый тариф'}
                        </p>
                        {trialInfo?.active && (
                          <p className="text-xs mt-1" style={{ color: '#9CA3AF' }}>
                            Осталось {trialInfo.daysLeft} дн. пробного периода.
                            После {new Date(Date.now() + trialInfo.daysLeft * 86400000).toLocaleDateString('ru-RU')}: ~{Math.round(trialInfo.renewalPrice).toLocaleString('ru-RU')} ₽/мес (цена может измениться)
                          </p>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 mb-4">
                      <Clock size={15} style={{ color: '#00D4FF' }} />
                      <span className="text-sm text-[#D1D5DB]">
                        Осталось: <strong className="text-white">{tariff.subscription.daysLeft} дн.</strong>
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full overflow-hidden mb-4" style={{ backgroundColor: '#222' }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${Math.min(100, (tariff.subscription.daysLeft / 30) * 100)}%`,
                          background: tariff.subscription.inGracePeriod
                            ? 'linear-gradient(90deg, #F59E0B, #D97706)'
                            : 'linear-gradient(90deg, #00D4FF, #0099CC)',
                        }}
                      />
                    </div>
                    {tariff.subscription.expiresAt && (
                      <p className="text-xs text-[#6B7280] mb-6">
                        Действует до: {new Date(tariff.subscription.expiresAt).toLocaleDateString('ru-RU')}
                      </p>
                    )}

                    {/* Scheduled downgrade */}
                    {tariff.subscription.scheduledDowngrade && (
                      <div className="rounded-xl p-4 mb-4 border border-[#222] bg-[#0a0a0a]">
                        <p className="text-sm text-[#D1D5DB]">
                          Запланировано понижение до <strong className="text-white">{tariff.subscription.scheduledDowngrade}</strong> после окончания оплаченного периода.
                        </p>
                        <button
                          onClick={cancelDowngrade}
                          className="mt-3 text-xs text-[#00D4FF] hover:underline"
                        >
                          Отменить понижение
                        </button>
                      </div>
                    )}

                    <div className="flex flex-wrap gap-3">
                      <Link
                        to="/pricing"
                        className="inline-flex items-center gap-2 h-11 px-6 rounded-xl text-sm font-semibold transition-all hover:brightness-115"
                        style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
                      >
                        {tariff.subscription.active ? 'Продлить / сменить' : 'Выбрать тариф'}
                      </Link>
                      {tariff.subscription.active && tariff.plan.id !== 'free' && (
                        <button
                          onClick={() => openDowngradeModal('free')}
                          className="inline-flex items-center gap-2 h-11 px-5 rounded-xl text-sm font-medium border border-[#222] hover:bg-[#222] transition-colors text-[#9CA3AF]"
                        >
                          Понизить до Free
                        </button>
                      )}
                    </div>
                  </GlassCard>

                  {/* Lost features (when not active) */}
                  {lostFeatureLabels.length > 0 && (
                    <GlassCard accentColor="#EF4444">
                      <div className="flex items-center gap-3 mb-4">
                        <div
                          className="w-9 h-9 rounded-lg flex items-center justify-center"
                          style={{ backgroundColor: 'rgba(239, 68, 68, 0.08)', border: '1px solid rgba(239, 68, 68, 0.15)' }}
                        >
                          <Lock size={18} style={{ color: '#EF4444' }} />
                        </div>
                        <div>
                          <h3 className="text-lg font-semibold text-white">Недоступные функции</h3>
                          <p className="text-xs text-[#6B7280]">На Free эти опции не работают</p>
                        </div>
                      </div>
                      <div className="space-y-2 mb-5">
                        {lostFeatureLabels.map(f => (
                          <div key={f} className="flex items-center gap-2 text-sm text-[#D1D5DB]">
                            <span className="w-1.5 h-1.5 rounded-full bg-[#EF4444]" />
                            {f}
                          </div>
                        ))}
                      </div>
                      <Link
                        to="/pricing"
                        className="inline-flex items-center gap-2 h-11 px-6 rounded-xl text-sm font-semibold transition-all hover:brightness-115"
                        style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
                      >
                        Восстановить Premium
                      </Link>
                    </GlassCard>
                  )}

                  {/* Tag usage */}
                  <GlassCard accentColor="#34D399">
                    <div className="flex items-center justify-between mb-4">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-9 h-9 rounded-lg flex items-center justify-center"
                          style={{ backgroundColor: 'rgba(52, 211, 153, 0.08)', border: '1px solid rgba(52, 211, 153, 0.15)' }}
                        >
                          <Tag size={18} style={{ color: '#34D399' }} />
                        </div>
                        <h3 className="text-lg font-semibold text-white">Теги</h3>
                      </div>
                      <span className="text-sm text-[#D1D5DB]">
                        {tariff.tagUsage.active} / {tariff.tagUsage.limit < 0 ? '∞' : tariff.tagUsage.limit}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full overflow-hidden mb-2" style={{ backgroundColor: '#222' }}>
                      <div
                        className="h-full rounded-full transition-all"
                        style={{
                          width: `${tariff.tagUsage.limit < 0 ? 100 : Math.min(100, (tariff.tagUsage.active / tariff.tagUsage.limit) * 100)}%`,
                          background: 'linear-gradient(90deg, #34D399, #10B981)',
                        }}
                      />
                    </div>
                    {tariff.tagUsage.frozen > 0 && (
                      <p className="text-xs text-amber-400 mt-2">
                        {tariff.tagUsage.frozen} {tariff.tagUsage.frozen === 1 ? 'тег заморожен' : tariff.tagUsage.frozen < 5 ? 'тега заморожено' : 'тегов заморожено'} — повысьте тариф, чтобы разморозить.
                      </p>
                    )}
                  </GlassCard>

                  {/* Auto-renew */}
                  <GlassCard>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-9 h-9 rounded-lg flex items-center justify-center"
                          style={{ backgroundColor: 'rgba(0, 212, 255, 0.08)', border: '1px solid rgba(0, 212, 255, 0.15)' }}
                        >
                          <Clock size={18} style={{ color: '#00D4FF' }} />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-white">Автопродление</h3>
                          <p className="text-xs text-[#6B7280]">Пока недоступно для автосписания</p>
                        </div>
                      </div>
                      <Toggle enabled={tariff.subscription.autoRenew} onChange={toggleAutoRenew} />
                    </div>
                  </GlassCard>

                  {/* Update card */}
                  <GlassCard>
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-3">
                        <div
                          className="w-9 h-9 rounded-lg flex items-center justify-center"
                          style={{ backgroundColor: 'rgba(16, 185, 129, 0.08)', border: '1px solid rgba(16, 185, 129, 0.15)' }}
                        >
                          <CreditCard size={18} style={{ color: '#34D399' }} />
                        </div>
                        <div>
                          <h3 className="text-sm font-semibold text-white">Привязанная карта</h3>
                          <p className="text-xs text-[#6B7280]">Обновить данные карты для автопродления</p>
                        </div>
                      </div>
                      <button
                        onClick={handleUpdateCard}
                        disabled={updateCardLoading}
                        className="inline-flex items-center gap-2 h-9 px-4 rounded-xl text-sm font-medium transition-all hover:brightness-115 disabled:opacity-50"
                        style={{ background: 'linear-gradient(135deg, #34D399, #10B981)', color: '#060606' }}
                      >
                        {updateCardLoading && <div className="w-4 h-4 border-2 border-[#060606] border-t-transparent rounded-full animate-spin" />}
                        Обновить карту
                      </button>
                    </div>
                  </GlassCard>

                  {/* Saved cards */}
                  {tariff.savedMethods.length > 0 && (
                    <GlassCard>
                      <div className="flex items-center gap-3 mb-4">
                        <CreditCard size={18} style={{ color: '#00D4FF' }} />
                        <h3 className="text-sm font-semibold text-white">Сохранённые карты</h3>
                      </div>
                      <div className="space-y-2">
                        {tariff.savedMethods.map(m => (
                          <div
                            key={m.id}
                            className="flex items-center justify-between px-3 py-2 rounded-xl border border-[#222] bg-[#0a0a0a]"
                          >
                            <span className="text-sm text-[#D1D5DB]">
                              {m.card_brand} •••• {m.card_last4} <span className="text-[#6B7280]">({m.card_expiry})</span>
                            </span>
                            <button
                              onClick={() => deleteMethod(m.id)}
                              className="text-xs text-red-400 hover:text-red-300"
                            >
                              Удалить
                            </button>
                          </div>
                        ))}
                      </div>
                    </GlassCard>
                  )}

                  {/* Renewals history */}
                  {tariff.renewals.length > 0 && (
                    <GlassCard>
                      <div className="flex items-center gap-3 mb-4">
                        <Calendar size={18} style={{ color: '#00D4FF' }} />
                        <h3 className="text-sm font-semibold text-white">История продлений</h3>
                      </div>
                      <div className="space-y-2">
                        {tariff.renewals.map(r => (
                          <div
                            key={r.id}
                            className="flex items-center justify-between px-3 py-2 rounded-xl border border-[#222] bg-[#0a0a0a]"
                          >
                            <div>
                              <p className="text-sm text-white">{r.plan_id} — {r.billing_cycle === 'yearly' ? 'год' : 'месяц'}</p>
                              <p className="text-xs text-[#6B7280]">
                                {new Date(r.period_start).toLocaleDateString('ru-RU')} – {new Date(r.period_end).toLocaleDateString('ru-RU')}
                              </p>
                            </div>
                            <span className="text-sm text-[#D1D5DB]">{r.amount ?? '-'} ₽</span>
                          </div>
                        ))}
                      </div>
                    </GlassCard>
                  )}

                  {/* Downgrade modal */}
                  {showDowngradeModal && downgradeTarget && (
                    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 bg-black/70">
                      <div className="w-full max-w-md rounded-2xl border border-[#222] bg-[#111] p-6">
                        <h3 className="text-lg font-bold text-white mb-2">Понизить тариф?</h3>
                        <p className="text-sm text-[#9CA3AF] mb-4">
                          {tariff?.subscription.inGracePeriod
                            ? `Оплаченный период завершён. Тариф изменится на ${downgradeTarget} сейчас, а теги сверх лимита будут заморожены.`
                            : tariff?.subscription.active
                              ? `После окончания текущего периода тариф изменится на ${downgradeTarget}.`
                              : `Подписка уже истекла. Тариф изменится на ${downgradeTarget} сейчас, а теги сверх лимита будут заморожены.`}
                        </p>

                        {downgradeLoading ? (
                          <div className="flex justify-center py-4">
                            <div className="w-6 h-6 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
                          </div>
                        ) : downgradePreview.length > 0 ? (
                          <>
                            <p className="text-sm text-amber-400 mb-2">Эти теги будут заморожены:</p>
                            <div className="max-h-40 overflow-y-auto space-y-1 mb-4 pr-1">
                              {downgradePreview.map(t => (
                                <div key={t.tagId} className="px-3 py-2 rounded-lg bg-[#0a0a0a] border border-[#222] text-sm text-[#D1D5DB]">
                                  {t.tagName}
                                </div>
                              ))}
                            </div>
                          </>
                        ) : (
                          <p className="text-sm text-emerald-400 mb-4">Ни один тег не пострадает.</p>
                        )}

                        <div className="flex gap-3">
                          <button
                            onClick={() => setShowDowngradeModal(false)}
                            className="flex-1 h-11 rounded-xl border border-[#222] text-sm font-medium text-[#9CA3AF] hover:bg-[#222] transition-colors"
                          >
                            Отмена
                          </button>
                          <button
                            onClick={confirmDowngrade}
                            disabled={downgradeLoading}
                            className="flex-1 h-11 rounded-xl text-sm font-semibold transition-all hover:brightness-115 disabled:opacity-50"
                            style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
                          >
                            Подтвердить
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </>
              )}
            </motion.div>
          )}

          {/* ====== TAB: NOTIFICATIONS ====== */}
          {activeTab === 'notifications' && (
            <motion.div
              key="notifications"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.3, ease: easeOutExpo }}
              className="space-y-6"
            >
              {/* Telegram */}
              <div className={`relative ${!channels.telegram ? 'opacity-40 pointer-events-none' : ''}`}>
                {!channels.telegram && (
                  <div className="absolute inset-0 flex items-center justify-center z-10 pointer-events-none">
                    <span className="px-3 py-1 rounded text-xs" style={{ background: '#F59E0B22', color: '#FBBF24' }}>
                      Доступно на тарифе с Telegram
                    </span>
                  </div>
                )}
                <GlassCard accentColor="#0088CC">
                  <div className="flex items-center gap-3 mb-5">
                    <div
                      className="w-9 h-9 rounded-lg flex items-center justify-center"
                      style={{ backgroundColor: 'rgba(0, 136, 204, 0.1)', border: '1px solid rgba(0, 136, 204, 0.2)' }}
                    >
                      <MessageCircle size={18} style={{ color: '#0088CC' }} />
                    </div>
                    <div>
                      <h3 className="text-lg font-semibold text-white">Telegram</h3>
                      <p className="text-xs text-[#6B7280]">@Insidepulse_bot</p>
                    </div>
                  </div>

                  {loadingTg ? (
                  <div className="flex items-center justify-center py-6">
                    <div className="w-6 h-6 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : tgStatus?.connected ? (
                  <div className="space-y-5">
                    <div className="flex items-center gap-2 text-emerald-400 text-sm">
                      <div className="w-2 h-2 rounded-full bg-emerald-400" />
                      <span>Подключено</span>
                    </div>

                    <button
                      onClick={disconnectTg}
                      className="flex items-center gap-2 text-red-400 hover:text-red-300 text-sm transition-colors pt-3"
                      style={{ borderTop: '1px solid rgba(255, 255, 255, 0.06)' }}
                    >
                      <Unlink size={14} />
                      <span>Отключить Telegram</span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-4">
                    {tgStatus?.channelExists ? (
                      <div className="flex items-start gap-2 text-xs text-amber-400 bg-amber-400/10 rounded-xl p-3">
                        <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                        <span>
                          Telegram отключён. Возможно, вы заблокировали бота или удалили чат.
                        </span>
                      </div>
                    ) : (
                      <p className="text-[#9CA3AF] text-sm">Подключите Telegram для дайджестов и алертов.</p>
                    )}
                    {!tgLink ? (
                      <button
                        onClick={generateTgLink}
                        disabled={loadingTg}
                        className="flex items-center gap-2 h-11 px-6 rounded-xl text-sm font-semibold transition-all hover:brightness-115 disabled:opacity-50"
                        style={{ background: 'linear-gradient(135deg, #0088CC, #0055AA)', color: '#fff' }}
                      >
                        <Link2 size={16} />
                        Получить ссылку
                      </button>
                    ) : (
                      <div className="space-y-3">
                        <a
                          href={tgLink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="block break-all text-[#0088CC] text-sm hover:underline text-center rounded-xl px-4 py-3"
                          style={{ background: 'rgba(0, 136, 204, 0.05)', border: '1px solid rgba(0, 136, 204, 0.15)' }}
                        >
                          Открыть @Insidepulse_bot
                        </a>
                        {(() => {
                          const startParam = tgLink.match(/\?start=(.+)/)?.[1]
                          if (!startParam) return null
                          const cmd = `/start ${decodeURIComponent(startParam)}`
                          return (
                            <div className="space-y-2">
                              <p className="text-[#6B7280] text-xs">На компьютере скопируйте и отправьте боту:</p>
                              <div className="flex gap-2">
                                <code className="flex-1 rounded-xl px-3 py-2 text-sm text-[#9CA3AF] font-mono break-all" style={{ background: 'rgba(0, 0, 0, 0.3)', border: '1px solid rgba(255, 255, 255, 0.06)' }}>
                                  {cmd}
                                </code>
                                <button
                                  onClick={() => navigator.clipboard.writeText(cmd).then(() => alert('Скопировано!')).catch(() => {})}
                                  className="h-10 px-3 rounded-xl text-xs text-[#9CA3AF] hover:text-white transition-colors shrink-0"
                                  style={{ background: 'rgba(255, 255, 255, 0.04)', border: '1px solid rgba(255, 255, 255, 0.08)' }}
                                >
                                  Копировать
                                </button>
                              </div>
                            </div>
                          )
                        })()}
                        <p className="text-[#6B7280] text-xs">Ссылка действительна 24 часа.</p>
                      </div>
                    )}
                  </div>
                )}
              </GlassCard>
            </div>

              {/* Email Digest */}
              <GlassCard accentColor="#F59E0B">
                <div className="flex items-center gap-3 mb-5">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                    style={{ backgroundColor: 'rgba(245, 158, 11, 0.1)', border: '1px solid rgba(245, 158, 11, 0.2)' }}
                  >
                    <Mail size={18} style={{ color: '#F59E0B' }} />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-white">Email-дайджест</h3>
                    <p className="text-xs text-[#6B7280]">HTML-письма с новостями</p>
                  </div>
                </div>

                {loadingEmail ? (
                  <div className="flex items-center justify-center py-6">
                    <div className="w-6 h-6 border-2 border-[#F59E0B] border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div>
                      <label className="text-[#9CA3AF] text-sm mb-2 block">Email для дайджеста</label>
                      <div className="flex gap-2">
                        <input
                          type="email"
                          value={emailDigest.email}
                          onChange={e => setEmailDigest(prev => ({ ...prev, email: e.target.value }))}
                          placeholder="your@email.com"
                          className="flex-1 rounded-xl px-4 py-2.5 text-sm text-white placeholder:text-[#4B5563] focus:outline-none focus:border-[#F59E0B]"
                          style={{ background: 'rgba(0, 0, 0, 0.3)', border: '1px solid rgba(255, 255, 255, 0.08)' }}
                        />
                        <button
                          onClick={saveEmailDigest}
                          disabled={loadingEmail}
                          className="h-11 px-5 rounded-xl text-sm font-medium transition-all hover:brightness-115 disabled:opacity-50"
                          style={{ background: 'linear-gradient(135deg, #F59E0B, #D97706)', color: '#060606' }}
                        >
                          {emailSaved ? (
                            <span className="flex items-center gap-1">
                              <Check size={14} /> Сохранено
                            </span>
                          ) : (
                            'Сохранить'
                          )}
                        </button>
                      </div>
                    </div>

                    <div className="text-[#4B5563] text-xs space-y-1 pt-3" style={{ borderTop: '1px solid rgba(255, 255, 255, 0.06)' }}>
                      <p>• Если пусто — используется email аккаунта</p>
                      <p>• Включить/выключить дайджест можно в матрице ниже</p>
                    </div>
                  </div>
                )}
              </GlassCard>

              {/* Notification Matrix: what to send */}
              <GlassCard accentColor="#00D4FF">
                <div className="flex items-center gap-3 mb-5">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                    style={{ backgroundColor: 'rgba(0, 212, 255, 0.08)', border: '1px solid rgba(0, 212, 255, 0.15)' }}
                  >
                    <Bell size={18} style={{ color: '#00D4FF' }} />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-white">Что присылать</h3>
                    <p className="text-xs text-[#6B7280]">Продукты × каналы</p>
                  </div>
                </div>
                <NotificationMatrix isPremium={isPremium} />
              </GlassCard>

              {/* Push Notifications */}
              <GlassCard accentColor="#34D399">
                <div className="flex items-center gap-3 mb-5">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                    style={{ backgroundColor: 'rgba(52, 211, 153, 0.1)', border: '1px solid rgba(52, 211, 153, 0.2)' }}
                  >
                    <Bell size={18} style={{ color: '#34D399' }} />
                  </div>
                  <div>
                    <h3 className="text-lg font-semibold text-white">Push-уведомления</h3>
                    <p className="text-xs text-[#6B7280]">На экран смартфона</p>
                  </div>
                </div>

                {pushLoading ? (
                  <div className="flex items-center justify-center py-6">
                    <div className="w-6 h-6 border-2 border-[#34D399] border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : !isPushAvailable() ? (
                  <p className="text-[#9CA3AF] text-sm">Push-уведомления не поддерживаются на этом устройстве.</p>
                ) : pushPermission === 'denied' ? (
                  <div className="space-y-4">
                    <div className="flex items-start gap-2 text-xs text-amber-400 bg-amber-400/10 rounded-xl p-3">
                      <AlertTriangle size={14} className="shrink-0 mt-0.5" />
                      <span>Разрешение отклонено. Включите уведомления для PULSE в настройках устройства.</span>
                    </div>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <div className="flex items-center gap-2 text-sm">
                      <div className={`w-2 h-2 rounded-full ${pushPermission === 'granted' ? 'bg-emerald-400' : 'bg-[#6B7280]'}`} />
                      <span className={pushPermission === 'granted' ? 'text-emerald-400' : 'text-[#9CA3AF]'}>
                        {pushPermission === 'granted' ? 'Разрешено' : 'Не разрешено'}
                      </span>
                    </div>

                    {pushPermission !== 'granted' && (
                      <button
                        onClick={handleEnablePush}
                        disabled={pushLoading}
                        className="flex items-center gap-2 h-11 px-6 rounded-xl text-sm font-semibold transition-all hover:brightness-115 disabled:opacity-50"
                        style={{ background: 'linear-gradient(135deg, #34D399, #10B981)', color: '#060606' }}
                      >
                        <Bell size={16} />
                        Разрешить уведомления
                      </button>
                    )}

                    <div className="text-[#4B5563] text-xs space-y-1 pt-3" style={{ borderTop: '1px solid rgba(255, 255, 255, 0.06)' }}>
                      <p>• Включить виды push можно в матрице выше</p>
                      <p>• Тихие часы учитываются</p>
                    </div>
                  </div>
                )}
              </GlassCard>
            </motion.div>
          )}

          {/* ====== TAB: CLUB (TZ-197-club — закрытый Telegram-канал Клуба) ====== */}
          {activeTab === 'club' && (
            <motion.div
              key="club"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.3, ease: easeOutExpo }}
              className="space-y-6"
            >
              <ClubTab />
            </motion.div>
          )}

          {/* ====== TAB: BROKERS ====== */}
          {activeTab === 'brokers' && <BrokersTab />}

          {/* ====== TAB: API / MCP (ТЗ-183 Задача 4 — MCP-токены для ИИ-агентов) ====== */}
          {activeTab === 'mcp' && <McpTokensTab />}

          {/* ====== TAB: DATA (ваши данные — согласие на передачу файлов оператору ИИ) ====== */}
          {activeTab === 'data' && <DataTab />}

          {/* ====== TAB: PAYMENTS ====== */}
          {activeTab === 'payments' && (
            <motion.div
              key="payments"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.3, ease: easeOutExpo }}
              className="space-y-6"
            >
              <GlassCard accentColor="#00D4FF">
                <div className="flex items-center gap-3 mb-6">
                  <div
                    className="w-9 h-9 rounded-lg flex items-center justify-center"
                    style={{ backgroundColor: 'rgba(0, 212, 255, 0.08)', border: '1px solid rgba(0, 212, 255, 0.15)' }}
                  >
                    <CreditCard size={18} style={{ color: '#00D4FF' }} />
                  </div>
                  <h3 className="text-lg font-semibold text-white">История платежей</h3>
                </div>

                {loadingPayments ? (
                  <div className="flex items-center justify-center py-8">
                    <div className="w-6 h-6 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
                  </div>
                ) : payments.length === 0 ? (
                  <div className="text-center py-8">
                    <CreditCard size={32} className="mx-auto mb-3 text-[#4B5563]" />
                    <p className="text-[#6B7280] text-sm">Платежей пока нет</p>
                    {!isPremium && (
                      <Link to="/pricing" className="text-[#00D4FF] text-sm hover:underline mt-2 inline-block">
                        Оформить Premium
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {payments.map(p => (
                      <div
                        key={p.id}
                        className="flex items-center justify-between px-4 py-3 rounded-xl"
                        style={{ background: 'rgba(0, 0, 0, 0.2)', border: '1px solid rgba(255, 255, 255, 0.05)' }}
                      >
                        <div>
                          <p className="text-sm font-medium text-white">{p.amount} ₽</p>
                          <p className="text-xs text-[#6B7280]">
                            {p.paid_at ? new Date(p.paid_at).toLocaleDateString('ru-RU') : new Date(p.created_at).toLocaleDateString('ru-RU')}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          {p.discount > 0 && (
                            <span className="text-xs text-emerald-400">-{p.discount}%</span>
                          )}
                          <span
                            className="text-xs px-2.5 py-1 rounded-full"
                            style={{
                              backgroundColor: p.status === 'completed' ? 'rgba(52, 211, 153, 0.1)' : 'rgba(245, 158, 11, 0.1)',
                              color: p.status === 'completed' ? '#34D399' : '#F59E0B',
                            }}
                          >
                            {p.status === 'completed' ? 'Оплачен' : 'В обработке'}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </GlassCard>
            </motion.div>
          )}

          {/* ====== TAB: SUBMISSIONS (ТЗ-102 — мои предложения материалов курсам) ====== */}
          {activeTab === 'submissions' && (
            <motion.div
              key="submissions"
              initial={{ opacity: 0, y: 12 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -12 }}
              transition={{ duration: 0.3, ease: easeOutExpo }}
              className="space-y-6"
            >
              <SubmissionsTab />
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  )
}
