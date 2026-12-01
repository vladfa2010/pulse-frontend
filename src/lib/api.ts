/**
 * =============================================================================
 * PULSE Frontend — API Client
 * =============================================================================
 *
 * Единая точка входа для ВСЕХ запросов к бэкенду.
 *
 * Возможности:
 *   - Автоматически добавляет JWT токен в каждый запрос
 *   - При 401 (сессия истекла) → чистит auth и dispatch событие logout
 *   - Retry: при сетевой ошибке делает 1 повторную попытку через 1 сек (только GET)
 *   - Обработка JSON-ответов
 *
 * Использование:
 *   import { api } from '@/lib/api'
 *   const data = await api.get('/auth/me')
 *   const data = await api.post('/auth/login', { email, password })
 *   const data = await api.delete(`/user/tags/${tagId}`)
 *
 * ⚠️ ВАЖНО: API URL жёстко прописан (не через import.meta.env)
 *   import.meta.env пустой на Render Static Site → запросы уходили в пустоту
 */

import { safeStorage } from './safeStorage'

// API_BASE — жёстко прописан для продакшена
// Для локальной разработки: http://localhost:3001/api
export const API_BASE = 'https://pulse.inside-trade.ru/api'

/** Прогресс upload'а (TZ70 v3). loaded/total в байтах; total = -1 когда тело
 *  полностью отправлено и бэк обрабатывает запрос (percent уже 100). */
export interface UploadProgress {
  loaded: number
  total: number
  percent: number // 0..100
}

// ─── Получение токена ─────────────────────────────────────────────────────
// Экспортирован для прямых fetch-вызовов вне api-клиента (ТЗ-173: скачивание
// материала с Authorization-заголовком).
export function getToken() {
  return safeStorage.get('pulse_token') || ''
}

// ─── Очистка аутентификации при 401 ──────────────────────────────────────
// ВАЖНО: Сначала удаляем токен, ПОТОМ dispatch событие.
// Если наоборот — handleLogout увидит, что токена нет, и проигнорирует событие,
// React state не обновится, и при следующем клике пользователя разлогинит.
function clearAuth() {
  // 1. Сначала удаляем токен — чтобы handleLogout видел, что токена нет
  safeStorage.remove('pulse_token')
  // 2. Потом dispatch — useAuth обновит React state
  window.dispatchEvent(new CustomEvent('auth:logout'))
}
export { clearAuth }

// ═══════════════════════════════════════════════════════════════════════════
// request — базовая функция для HTTP-запросов
// ═══════════════════════════════════════════════════════════════════════════
const DEFAULT_TIMEOUT_MS = 15_000
const EXTENDED_TIMEOUT_MS = 60_000

async function request(
  method: string,           // GET, POST, PUT, DELETE
  path: string,            // '/auth/login', '/user/tags', ...
  body?: any,              // Тело запроса (для POST/PUT)
  retry = method === 'GET', // Повторная попытка только для GET (идемпотентные)
  timeoutMs = DEFAULT_TIMEOUT_MS // Таймаут текущей попытки
): Promise<any> {
  const url = `${API_BASE}${path}`
  const headers: Record<string, string> = {
    Authorization: `Bearer ${getToken()}`,  // JWT токен
  }
  if (body) {
    headers['Content-Type'] = 'application/json'
  }

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), timeoutMs)

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    clearTimeout(timeoutId)

    // ─── 401 Unauthorized ────────────────────────────────────────────
    // Различаем: логин/регистрация (ошибка ввода) vs защищённые endpoint (сессия протухла)
    if (res.status === 401) {
      const isAuthEndpoint = ['/auth/login', '/auth/register', '/auth/forgot-password', '/auth/verify-code', '/auth/reset-password'].includes(path)
      const data = await res.json().catch(() => ({}))
      if (isAuthEndpoint) {
        // Логин/регистрация: 401 = неверный пароль/email — НЕ чистим токен
        throw new Error(data.error || 'Неправильный логин или пароль')
      }
      // Защищённые endpoint: 401 = сессия истекла — чистим токен
      clearAuth()
      throw new Error(data.error || 'Сессия истекла. Пожалуйста, войдите снова.')
    }

    // ─── 429 Too Many Requests ───────────────────────────────────────
    if (res.status === 429) {
      const retryAfter = res.headers.get('Retry-After') || '15'
      const data = await res.json().catch(() => ({}))
      const err: any = new Error(data.error || `Слишком много запросов. Попробуйте через ${retryAfter} сек.`)
      err.status = 429
      err.retryAfter = data.retry_after || parseInt(retryAfter, 10) || 15
      throw err
    }

    // ─── Ошибка сервера (4xx, 5xx) ────────────────────────────────────
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      const err: any = new Error(data.message || data.error || `Ошибка ${res.status}`)
      err.status = res.status
      // Тело ответа целиком — у некоторых эндпоинтов там машиночитаемый reason
      // (например LMS: locked_by_drip с unlock_in_days, test_blocked).
      err.data = data
      throw err
    }

    // ─── Успех → парсим JSON ──────────────────────────────────────────
    return res.status === 204 ? null : res.json()

  } catch (err) {
    clearTimeout(timeoutId)
    // ─── Таймаут ─────────────────────────────────────────────────────
    // AbortError — таймаут запроса. Для GET делаем одну повторную попытку
    // с увеличенным таймаутом, чтобы пережить медленные деплой-окна бэкенда.
    if (err instanceof Error && err.name === 'AbortError') {
      if (retry) {
        await new Promise(r => setTimeout(r, 1000))  // Ждём 1 сек
        return request(method, path, body, false, EXTENDED_TIMEOUT_MS) // Повтор с extended timeout
      }
      const e: any = new Error('Сервер не отвечает. Проверьте интернет и попробуйте снова.')
      e.isTransportError = true
      throw e
    }
    // ─── Сетевая ошибка (offline, DNS, CORS) → retry ─────────────────
    // TypeError = fetch не смог выполнить запрос (сеть, CORS, DNS)
    if (retry && err instanceof TypeError) {
      await new Promise(r => setTimeout(r, 1000))  // Ждём 1 сек
      return request(method, path, body, false)     // Повтор без retry
    }
    // ─── Повторный TypeError (retry исчерпан) — тоже транспорт ──────
    if (err instanceof TypeError) {
      (err as any).isTransportError = true
    }
    throw err  // Пробрасываем ошибку дальше (useAuth покажет сообщение)
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// Экспорт удобных методов
// ═══════════════════════════════════════════════════════════════════════════
export const api = {
  get: (path: string) => request('GET', path),
  post: (path: string, body: any) => request('POST', path, body),
  put: (path: string, body: any) => request('PUT', path, body),
  patch: (path: string, body: any) => request('PATCH', path, body),
  delete: (path: string) => request('DELETE', path),
}

// ═══════════════════════════════════════════════════════════════════════════
// Admin API (root path, NOT /api prefix)
// ═══════════════════════════════════════════════════════════════════════════
export const ADMIN_BASE = 'https://pulse.inside-trade.ru'

async function adminRequest(method: string, path: string, body?: any): Promise<any> {
  const url = `${ADMIN_BASE}${path}`
  const headers: Record<string, string> = {
    Authorization: `Bearer ${getToken()}`,
  }
  if (body) headers['Content-Type'] = 'application/json'

  const controller = new AbortController()
  const timeoutId = setTimeout(() => controller.abort(), DEFAULT_TIMEOUT_MS)

  try {
    const res = await fetch(url, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    })
    clearTimeout(timeoutId)

    if (res.status === 429) {
      const retryAfter = res.headers.get('Retry-After') || '15'
      const data = await res.json().catch(() => ({}))
      const err = new Error(data.message || data.error || `Слишком много запросов. Попробуйте через ${retryAfter} сек.`)
      ;(err as any).status = 429
      throw err
    }
    if (res.status === 401) {
      clearAuth()
      const data = await res.json().catch(() => ({}))
      throw new Error(data.message || data.error || 'Admin access required')
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      const err: any = new Error(data.message || data.error || `Ошибка ${res.status}`)
      err.errors = data.errors || null
      err.data = data // ТЗ-199: тело ответа целиком (напр. usages при 409)
      err.status = res.status
      throw err
    }
    return res.json()
  } catch (err) {
    clearTimeout(timeoutId)
    if (err instanceof Error && err.name === 'AbortError') {
      const e: any = new Error('Сервер не отвечает. Проверьте интернет и попробуйте снова.')
      e.isTransportError = true
      throw e
    }
    throw err
  }
}

export interface ClubNotifyChannels {
  email: boolean
  push: boolean
  telegram: boolean
}

export function notifyClub(userId: string, channels: Array<keyof ClubNotifyChannels>): Promise<{ ok: boolean; result: { sent: Partial<ClubNotifyChannels>; skipped: Partial<Record<keyof ClubNotifyChannels, string>>; failed: Partial<Record<keyof ClubNotifyChannels, string>> } }> {
  return adminApi.post('/api/admin/club/notify', { userId, channels })
}

export const adminApi = {
  get: (path: string) => adminRequest('GET', path),
  post: (path: string, body: any) => adminRequest('POST', path, body),
  put: (path: string, body: any) => adminRequest('PUT', path, body),
  patch: (path: string, body: any) => adminRequest('PATCH', path, body),
  delete: (path: string) => adminRequest('DELETE', path),
  /**
   * POST multipart/form-data (TZ70: upload mp3-треков радио). FormData передаётся
   * как есть — Content-Type НЕ ставим руками: браузер сам добавит boundary.
   * Таймаут увеличен до 120 с: файл до 10 МБ на медленном аплинке.
   * Ошибки бэка (413/400/409) пробрасываются с кодом в err.code.
   *
   * TZ70 v3: реализован через XMLHttpRequest (fetch не отдаёт upload progress).
   * - onProgress — опциональный callback прогресса: { loaded, total, percent }.
   *   Когда тело полностью отправлено и бэк начал обрабатывать, приходит
   *   { loaded: -1, total: -1, percent: 100 } («Обрабатывается на сервере…»).
   * - signal — опциональный AbortSignal для отмены загрузки (кнопка «Отменить»).
   *   Вызов signal.abort() → reject с err.isTransportError = true.
   * Оба параметра опциональны: postForm(path, fd) работает как раньше.
   */
  postForm: async (
    path: string,
    formData: FormData,
    onProgress?: (p: UploadProgress) => void,
    signal?: AbortSignal,
  ): Promise<any> => {
    const url = `${ADMIN_BASE}${path}`
    const token = getToken()
    if (!token) {
      clearAuth()
      throw new Error('Требуется админский токен')
    }

    return new Promise((resolve, reject) => {
      const xhr = new XMLHttpRequest()
      let timedOut = false
      const timeoutId = setTimeout(() => {
        timedOut = true
        xhr.abort()
      }, 120_000)
      const onUserAbort = () => xhr.abort()
      if (signal) {
        if (signal.aborted) {
          clearTimeout(timeoutId)
          const e: any = new Error('Загрузка отменена.')
          e.isTransportError = true
          reject(e)
          return
        }
        signal.addEventListener('abort', onUserAbort, { once: true })
      }

      xhr.open('POST', url, true)
      xhr.setRequestHeader('Authorization', `Bearer ${token}`)
      // Content-Type НЕ ставим — браузер сам добавит boundary для multipart

      if (onProgress) {
        xhr.upload.addEventListener('progress', (e: ProgressEvent) => {
          if (e.lengthComputable) {
            const percent = Math.min(100, Math.round((e.loaded / e.total) * 100))
            onProgress({ loaded: e.loaded, total: e.total, percent })
          }
        })
        // Тело полностью отправлено, бэк начал обрабатывать
        xhr.upload.addEventListener('load', () => {
          onProgress({ loaded: -1, total: -1, percent: 100 })
        })
      }

      xhr.onload = () => {
        clearTimeout(timeoutId)
        signal?.removeEventListener('abort', onUserAbort)
        let data: any = {}
        try { data = JSON.parse(xhr.responseText) } catch { /* не-JSON ответ */ }
        if (xhr.status === 401) {
          clearAuth()
          reject(new Error(data.message || data.error || 'Admin access required'))
          return
        }
        if (xhr.status < 200 || xhr.status >= 300) {
          const err: any = new Error(data.message || data.error || `Ошибка ${xhr.status}`)
          err.status = xhr.status
          err.code = data.error || null
          err.reason = data.reason || null
          // Тело ответа целиком (паттерн fetch-пути api.ts): у эндпоинтов
          // вроде import-md там массив details с ошибками валидации файла.
          err.data = data
          reject(err)
          return
        }
        resolve(data)
      }

      xhr.onerror = () => {
        clearTimeout(timeoutId)
        signal?.removeEventListener('abort', onUserAbort)
        const e: any = new Error('Сетевая ошибка при загрузке файла.')
        e.isTransportError = true
        reject(e)
      }

      xhr.onabort = () => {
        clearTimeout(timeoutId)
        signal?.removeEventListener('abort', onUserAbort)
        const e: any = new Error(
          timedOut ? 'Загрузка заняла слишком много времени. Попробуйте снова.' : 'Загрузка отменена.',
        )
        e.isTransportError = true
        reject(e)
      }

      xhr.send(formData)
    })
  },
  /**
   * GET бинарного ответа (Blob) — например экспорт курса в MD (ТЗ-191).
   * Возвращает и Blob, и Content-Disposition (имя файла отдаёт бэк, RFC 5987).
   */
  getBlob: async (path: string): Promise<{ blob: Blob; filename: string }> => {
    const url = `${ADMIN_BASE}${path}`
    const res = await fetch(url, {
      method: 'GET',
      headers: { Authorization: `Bearer ${getToken()}` },
    })

    if (res.status === 401) {
      clearAuth()
      const data = await res.json().catch(() => ({}))
      throw new Error(data.message || data.error || 'Admin access required')
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      const err: any = new Error(data.message || data.error || `Ошибка ${res.status}`)
      err.status = res.status
      err.code = data.error || null
      throw err
    }
    // filename*=UTF-8''<urlencoded> → декодируем; fallback — простое имя
    const cd = res.headers.get('content-disposition') || ''
    const m = /filename\*=UTF-8''([^;]+)/i.exec(cd)
    const filename = m ? decodeURIComponent(m[1].trim()) : 'export.md'
    return { blob: await res.blob(), filename }
  },
  /**
   * POST, возвращающий бинарный ответ (Blob) — например mp3-превью голоса
   * (ТЗ68). Обрабатывает 401/429/прочие ошибки так же, как adminRequest.
   */
  postBlob: async (path: string, body: any): Promise<Blob> => {
    const url = `${ADMIN_BASE}${path}`
    // Превью TTS до 1000 символов может генерироваться до ~30 сек — таймаут
    // больше дефолтного 15s общего adminRequest.
    const BLOB_TIMEOUT_MS = 60_000
    const controller = new AbortController()
    const timeoutId = setTimeout(() => controller.abort(), BLOB_TIMEOUT_MS)
    try {
      const res = await fetch(url, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${getToken()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(body),
        signal: controller.signal,
      })
      clearTimeout(timeoutId)

      if (res.status === 401) {
        clearAuth()
        const data = await res.json().catch(() => ({}))
        throw new Error(data.message || data.error || 'Admin access required')
      }
      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        const err: any = new Error(data.message || data.error || `Ошибка ${res.status}`)
        err.status = res.status
        err.code = data.error || null
        throw err
      }
      return await res.blob()
    } catch (err) {
      clearTimeout(timeoutId)
      if (err instanceof TypeError) {
        const e: any = new Error('Сервер не отвечает. Проверьте интернет и попробуйте снова.')
        e.isTransportError = true
        throw e
      }
      throw err
    }
  },
}
