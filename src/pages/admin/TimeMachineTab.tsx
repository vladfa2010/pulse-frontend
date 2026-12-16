/**
 * Админ-таба «TimeMachine» (ТЗ-278) — live-диагностика WSS-фабрики данных.
 *
 * Источники (adminMiddleware + timemachineLimiter, чтение из памяти бэкенда):
 *   GET /api/admin/timemachine/status   — каждые 5 с (пока вкладка видима)
 *   GET /api/admin/timemachine/monsters — каждые 2 с (суб-таб «Монстры стакана»)
 *   GET /api/admin/timemachine/leaders  — каждые 10 с (суб-таб «Лидеры рынка»)
 *
 * Опрос цепочкой setTimeout + флаг inFlight (никаких параллельных запросов даже
 * при быстром hidden→visible), пауза на скрытой вкладке браузера, полная очистка
 * таймеров при размонтировании.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Waves, Copy, Check, AlertTriangle, Loader2, Activity, KeyRound, Radio, WifiOff } from 'lucide-react'
import { adminApi } from '@/lib/api'
import { useToast } from '@/hooks/useToast'

const C = {
  bg: '#111111',
  bgCard: '#0E0E0E',
  border: '#222222',
  text: '#FFFFFF',
  secondary: '#9CA3AF',
  muted: '#6B7280',
  accent: '#00D4FF',
  green: '#34D399',
  red: '#F87171',
  amber: '#FBBF24',
}

type ConnectionStatus = 'connecting' | 'online' | 'reconnecting' | 'auth_error' | 'disabled'
type SubTab = 'overview' | 'monsters' | 'leaders'
type FlashKind = 'add' | 'update' | 'remove'

interface StreamStatus {
  product: string
  version: number
  partition: string
  mode: string
  last_seq: number | null
  updated_at: string | null
  row_count: number
}

interface TimeMachineStatus {
  status: ConnectionStatus
  key_configured: boolean
  key_mask: string | null
  endpoint: string
  transport: string
  latency_ms?: number
  connected_at: string | null
  disconnected_at?: string | null
  last_reconnect_at: string | null
  reconnect_count: number
  backoff_ms: number
  last_message_at: string | null
  messages_total: number
  deltas_applied: number
  deltas_dropped_stale: number
  evictions_total: number
  streams: StreamStatus[]
}

interface MonsterRow {
  symbol: string
  side: 'bid' | 'ask'
  price: string
  size: string
  mult: number
}

interface LeaderRow {
  symbol: string
  pct: number
  last: number
  change: number
  turnover: number
  volume: number
}

interface RowsResponse<T> {
  rows: T[]
  updated_at: string | null
}

const STATUS_META: Record<ConnectionStatus, { label: string; color: string }> = {
  online: { label: 'Подключено', color: C.green },
  reconnecting: { label: 'Переподключение…', color: C.amber },
  auth_error: { label: 'Ошибка ключа (401)', color: C.red },
  disabled: { label: 'Не настроен', color: C.muted },
  connecting: { label: 'Подключение…', color: C.muted },
}

function monsterKey(r: MonsterRow): string {
  return `${r.symbol}:${r.side}:${r.price}`
}

function pluralStreams(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'поток'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'потока'
  return 'потоков'
}

function splitSymbol(symbol: string): { ticker: string; mic: string | null } {
  const idx = symbol.indexOf('@')
  if (idx === -1) return { ticker: symbol, mic: null }
  return { ticker: symbol.slice(0, idx), mic: symbol.slice(idx + 1) }
}

function toFinite(value: string | number | null | undefined): number | null {
  if (value === null || value === undefined || value === '') return null
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return null
  return Object.is(n, -0) ? 0 : n
}

function formatNumber(value: string | number | null | undefined, maxFraction = 4): string {
  const n = toFinite(value)
  if (n === null) return '—'
  return n.toLocaleString('ru-RU', { maximumFractionDigits: maxFraction })
}

function formatSigned(value: number | null | undefined, suffix = ''): string {
  const n = toFinite(value)
  if (n === null) return '—'
  return `${n > 0 ? '+' : ''}${n.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}${suffix}`
}

function formatTurnover(value: number | null | undefined): string {
  const n = toFinite(value)
  if (n === null) return '—'
  if (Math.abs(n) >= 1_000_000_000) return `${(n / 1_000_000_000).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} млрд ₽`
  if (Math.abs(n) >= 1_000_000) return `${(n / 1_000_000).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} млн ₽`
  if (Math.abs(n) >= 1_000) return `${(n / 1_000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} тыс. ₽`
  return `${formatNumber(n, 0)} ₽`
}

function formatAgo(iso: string | null, nowMs: number): string {
  if (!iso) return '—'
  const ts = new Date(iso).getTime()
  if (Number.isNaN(ts)) return '—'
  const sec = Math.max(0, Math.floor((nowMs - ts) / 1000))
  if (sec < 3) return 'только что'
  if (sec < 60) return `${sec} с назад`
  if (sec < 3600) return `${Math.floor(sec / 60)} мин ${sec % 60} с назад`
  return `${Math.floor(sec / 3600)} ч ${Math.floor((sec % 3600) / 60)} мин назад`
}

function formatDuration(fromIso: string | null, nowMs: number): string {
  if (!fromIso) return '—'
  const ts = new Date(fromIso).getTime()
  if (Number.isNaN(ts)) return '—'
  const sec = Math.max(0, Math.floor((nowMs - ts) / 1000))
  const h = Math.floor(sec / 3600)
  const m = Math.floor((sec % 3600) / 60)
  const s = sec % 60
  const pad = (v: number) => String(v).padStart(2, '0')
  return h > 0 ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`
}

function fallbackCopy(text: string): boolean {
  try {
    const ta = document.createElement('textarea')
    ta.value = text
    ta.style.position = 'fixed'
    ta.style.opacity = '0'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

function TickerCell({ symbol }: { symbol: string }) {
  const { ticker, mic } = splitSymbol(symbol)
  return (
    <div className="flex max-w-[200px] items-baseline gap-1.5">
      <span className="truncate font-semibold" style={{ color: C.text }} title={ticker}>{ticker}</span>
      {mic && <span className="shrink-0 text-[10px]" style={{ color: C.secondary }}>{mic}</span>}
    </div>
  )
}

export default function TimeMachineTab() {
  const { toast, toastError } = useToast()
  const [subTab, setSubTab] = useState<SubTab>('overview')
  const [status, setStatus] = useState<TimeMachineStatus | null>(null)
  const [monsters, setMonsters] = useState<RowsResponse<MonsterRow> | null>(null)
  const [leaders, setLeaders] = useState<RowsResponse<LeaderRow> | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [rateLimited, setRateLimited] = useState(false)
  const [transportError, setTransportError] = useState(false)
  const [copied, setCopied] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [flash, setFlash] = useState<Record<string, FlashKind>>({})
  const [removedRows, setRemovedRows] = useState<MonsterRow[]>([])

  const hasBaselineRef = useRef(false)
  const prevMonstersRef = useRef<Map<string, MonsterRow>>(new Map())
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const copyTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleError = useCallback((err: any) => {
    if (err?.status === 403) {
      setForbidden(true)
      return
    }
    if (err?.status === 429) {
      setRateLimited(true)
      return
    }
    setTransportError(true)
  }, [])

  // Тикающие часы для «обновлено X с назад» и аптайма (1 с, только пока вкладка видима).
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') setNowMs(Date.now())
    }
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])

  // Опрос /status каждые 5 с (цепочка setTimeout + inFlight + пауза на скрытой вкладке).
  useEffect(() => {
    if (forbidden) return
    let cancelled = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const run = async () => {
      if (cancelled || inFlight || document.visibilityState === 'hidden') return
      inFlight = true
      try {
        const res = (await adminApi.get('/api/admin/timemachine/status')) as TimeMachineStatus
        if (cancelled) return
        setStatus(res)
        setRateLimited(false)
        setTransportError(false)
      } catch (err: any) {
        if (!cancelled) handleError(err)
      } finally {
        inFlight = false
      }
      if (!cancelled && document.visibilityState === 'visible') {
        timer = setTimeout(run, 5000)
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
        void run()
      } else if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    void run()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [forbidden, handleError])

  // Опрос монстров (2 с) — только на активном суб-табе и видимой вкладке.
  // При auth_error / disabled данные на бэке всё равно пустые — не дёргаем API.
  const dataBlocked = forbidden || status?.status === 'auth_error' || status?.status === 'disabled'

  useEffect(() => {
    if (subTab !== 'monsters' || dataBlocked) return
    let cancelled = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const run = async () => {
      if (cancelled || inFlight || document.visibilityState === 'hidden') return
      inFlight = true
      try {
        const res = (await adminApi.get('/api/admin/timemachine/monsters')) as RowsResponse<MonsterRow>
        if (cancelled) return
        const nextRows = res.rows || []
        const hasSnapshot = res.updated_at !== null
        const prev = prevMonstersRef.current
        if (hasBaselineRef.current && hasSnapshot) {
          const nextFlash: Record<string, FlashKind> = {}
          const nextKeys = new Set<string>()
          for (const row of nextRows) {
            const key = monsterKey(row)
            nextKeys.add(key)
            const old = prev.get(key)
            if (!old) nextFlash[key] = 'add'
            else if (old.size !== row.size || old.mult !== row.mult) nextFlash[key] = 'update'
          }
          const removed = Array.from(prev.values()).filter((r) => !nextKeys.has(monsterKey(r)))
          for (const r of removed) nextFlash[monsterKey(r)] = 'remove'
          if (Object.keys(nextFlash).length > 0) {
            setFlash(nextFlash)
            setRemovedRows(removed)
            if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
            flashTimerRef.current = setTimeout(() => {
              setFlash({})
              setRemovedRows([])
            }, 1500)
          }
        }
        if (hasSnapshot) {
          hasBaselineRef.current = true
          prevMonstersRef.current = new Map(nextRows.map((r) => [monsterKey(r), r]))
        }
        setMonsters({ rows: nextRows, updated_at: res.updated_at })
        setRateLimited(false)
        setTransportError(false)
      } catch (err: any) {
        if (!cancelled) handleError(err)
      } finally {
        inFlight = false
      }
      if (!cancelled && document.visibilityState === 'visible') {
        timer = setTimeout(run, 2000)
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
        void run()
      } else if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    void run()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [subTab, dataBlocked, handleError])

  // Опрос лидеров (10 с) — только на активном суб-табе и видимой вкладке.
  useEffect(() => {
    if (subTab !== 'leaders' || dataBlocked) return
    let cancelled = false
    let inFlight = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const run = async () => {
      if (cancelled || inFlight || document.visibilityState === 'hidden') return
      inFlight = true
      try {
        const res = (await adminApi.get('/api/admin/timemachine/leaders')) as RowsResponse<LeaderRow>
        if (cancelled) return
        setLeaders({ rows: res.rows || [], updated_at: res.updated_at })
        setRateLimited(false)
        setTransportError(false)
      } catch (err: any) {
        if (!cancelled) handleError(err)
      } finally {
        inFlight = false
      }
      if (!cancelled && document.visibilityState === 'visible') {
        timer = setTimeout(run, 10000)
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) {
          clearTimeout(timer)
          timer = null
        }
        void run()
      } else if (timer) {
        clearTimeout(timer)
        timer = null
      }
    }

    void run()
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [subTab, dataBlocked, handleError])

  useEffect(() => {
    return () => {
      if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
    }
  }, [])

  const switchSubTab = (id: SubTab) => {
    if (id === subTab) return
    if (flashTimerRef.current) clearTimeout(flashTimerRef.current)
    setFlash({})
    setRemovedRows([])
    hasBaselineRef.current = false
    prevMonstersRef.current = new Map()
    setSubTab(id)
  }

  const copyMask = async () => {
    if (!status?.key_mask) return
    let ok = false
    if (navigator.clipboard?.writeText) {
      try {
        await navigator.clipboard.writeText(status.key_mask)
        ok = true
      } catch {
        ok = fallbackCopy(status.key_mask)
      }
    } else {
      ok = fallbackCopy(status.key_mask)
    }
    if (ok) {
      setCopied(true)
      toast('Маска ключа скопирована')
      if (copyTimerRef.current) clearTimeout(copyTimerRef.current)
      copyTimerRef.current = setTimeout(() => setCopied(false), 1800)
    } else {
      toastError('Не удалось скопировать')
    }
  }

  if (forbidden) {
    return (
      <div className="rounded-xl border p-8 text-center" style={{ backgroundColor: C.bg, borderColor: C.border }}>
        <AlertTriangle size={22} className="mx-auto mb-3" style={{ color: C.amber }} />
        <h2 className="text-base font-semibold" style={{ color: C.text }}>Нет доступа</h2>
        <p className="mt-1 text-sm" style={{ color: C.secondary }}>Раздел TimeMachine доступен только администраторам.</p>
      </div>
    )
  }

  const conn = status?.status ?? 'connecting'
  const meta = STATUS_META[conn]
  const authError = conn === 'auth_error'
  const disconnectedAt = status?.disconnected_at ? new Date(status.disconnected_at).getTime() : NaN
  const uptimeEndMs = conn === 'online' || Number.isNaN(disconnectedAt) ? nowMs : disconnectedAt

  const renderDataState = (updatedAt: string | null) => {
    if (conn === 'reconnecting' && updatedAt) {
      return (
        <div role="status" className="mb-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs" style={{ borderColor: `${C.amber}55`, backgroundColor: `${C.amber}10`, color: C.amber }}>
          <AlertTriangle size={13} />
          Соединение прервано — показаны данные на момент обрыва ({formatAgo(updatedAt, nowMs)}).
        </div>
      )
    }
    return null
  }

  const renderEmptyOrLoading = (data: RowsResponse<unknown> | null, emptyText: string) => {
    if (!data || (!data.updated_at && data.rows.length === 0)) {
      if (transportError) {
        return (
          <div className="flex items-center justify-center gap-2 py-12 text-sm" style={{ color: C.amber }}>
            <WifiOff size={15} /> Нет связи с сервером — повторим автоматически.
          </div>
        )
      }
      return (
        <div className="flex items-center justify-center gap-2 py-12 text-sm" style={{ color: C.secondary }}>
          <Loader2 size={15} className="animate-spin" /> Ожидание первого снапшота…
        </div>
      )
    }
    return <div className="py-12 text-center text-sm" style={{ color: C.secondary }}>{emptyText}</div>
  }

  return (
    <div className="space-y-4">
      {/* Шапка + пилюля статуса + суб-табы */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg border" style={{ borderColor: `${C.accent}44`, backgroundColor: `${C.accent}10`, color: C.accent }}>
            <Waves size={18} />
          </div>
          <div>
            <h1 className="text-lg font-semibold" style={{ color: C.text }}>TimeMachine</h1>
            <p className="text-xs" style={{ color: C.secondary }}>Фабрика данных · стакан и лидеры рынка в реальном времени</p>
          </div>
          <span
            role="status"
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
            style={{ borderColor: `${meta.color}55`, backgroundColor: `${meta.color}14`, color: meta.color }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
            {meta.label}
            {conn === 'online' && status ? ` · ${status.streams.length} ${pluralStreams(status.streams.length)}` : ''}
          </span>
        </div>

        <div role="tablist" aria-label="Разделы TimeMachine" className="flex max-w-full items-center gap-1 overflow-x-auto rounded-lg border p-1" style={{ backgroundColor: C.bgCard, borderColor: C.border }}>
          {([
            ['overview', 'Обзор и ключи'],
            ['monsters', 'Монстры стакана'],
            ['leaders', 'Лидеры рынка'],
          ] as Array<[SubTab, string]>).map(([id, label]) => (
            <button
              key={id}
              role="tab"
              aria-selected={subTab === id}
              onClick={() => switchSubTab(id)}
              className="shrink-0 whitespace-nowrap rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
              style={{
                backgroundColor: subTab === id ? `${C.accent}18` : 'transparent',
                color: subTab === id ? C.accent : C.secondary,
                border: `1px solid ${subTab === id ? `${C.accent}55` : 'transparent'}`,
              }}
            >
              {label}
              {id === 'monsters' && status?.streams.find((s) => s.product === 'level2monsters') ? ` (${status.streams.find((s) => s.product === 'level2monsters')!.row_count})` : ''}
            </button>
          ))}
        </div>
      </div>

      {transportError && (
        <div role="status" className="flex items-center gap-2 rounded-lg border px-3 py-2 text-xs" style={{ borderColor: `${C.amber}44`, color: C.amber, backgroundColor: `${C.amber}0A` }}>
          <WifiOff size={13} />
          Нет связи с сервером (таймаут или сбой сети) — опрос продолжится автоматически.
        </div>
      )}

      {rateLimited && (
        <div role="status" className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: `${C.amber}44`, color: C.amber, backgroundColor: `${C.amber}0A` }}>
          Превышен лимит запросов — опрос продолжится автоматически.
        </div>
      )}

      {authError && (
        <div role="alert" className="flex items-center gap-2 rounded-lg border px-4 py-3 text-sm" style={{ borderColor: `${C.red}66`, backgroundColor: `${C.red}12`, color: C.red }}>
          <AlertTriangle size={16} />
          Ключ фабрики отклонён (401). Проверьте TIMEMACHINE_KEY на сервере и пересоздайте backend-контейнер.
        </div>
      )}

      {conn === 'disabled' && (
        <div className="rounded-xl border p-8 text-center" style={{ backgroundColor: C.bg, borderColor: C.border }}>
          <KeyRound size={22} className="mx-auto mb-3" style={{ color: C.muted }} />
          <h2 className="text-base font-semibold" style={{ color: C.text }}>TimeMachine не настроен</h2>
          <p className="mt-1 text-sm" style={{ color: C.secondary }}>Задайте TIMEMACHINE_KEY в /opt/pulse/.env на сервере и выполните docker compose up -d backend.</p>
        </div>
      )}

      {!authError && conn !== 'disabled' && subTab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Карточка «Соединение» */}
          <div className="rounded-xl border p-5" style={{ backgroundColor: C.bg, borderColor: C.border }}>
            <div className="mb-4 flex items-center gap-2">
              <Radio size={15} style={{ color: C.accent }} />
              <h2 className="text-sm font-semibold" style={{ color: C.text }}>Соединение</h2>
            </div>
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.secondary }}>Эндпоинт</dt>
                <dd className="truncate font-mono text-xs" style={{ color: C.secondary }}>{status?.endpoint ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.secondary }}>Транспорт</dt>
                <dd style={{ color: C.secondary }}>{status?.transport ?? 'MessagePack · TLS'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.secondary }}>Статус</dt>
                <dd style={{ color: meta.color }}>{meta.label}</dd>
              </div>
              {status?.latency_ms !== undefined && (
                <div className="flex justify-between gap-4">
                  <dt style={{ color: C.secondary }}>Задержка (ping/pong)</dt>
                  <dd style={{ color: C.green }}>{status.latency_ms} мс</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.secondary }}>Аптайм соединения</dt>
                <dd className="font-mono text-xs" style={{ color: C.secondary }}>{formatDuration(status?.connected_at ?? null, uptimeEndMs)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.secondary }}>Последнее сообщение</dt>
                <dd style={{ color: C.secondary }}>{formatAgo(status?.last_message_at ?? null, nowMs)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.secondary }}>Последний reconnect</dt>
                <dd style={{ color: C.secondary }}>
                  {status?.last_reconnect_at ? `${formatAgo(status.last_reconnect_at, nowMs)} (всего ${status.reconnect_count})` : '—'}
                </dd>
              </div>
              {conn === 'reconnecting' && (
                <div className="flex justify-between gap-4">
                  <dt style={{ color: C.secondary }}>Текущий backoff</dt>
                  <dd style={{ color: C.amber }}>{((status?.backoff_ms ?? 0) / 1000).toFixed(1)} с</dd>
                </div>
              )}
              <div className="flex justify-between gap-4 border-t pt-2.5" style={{ borderColor: C.border }}>
                <dt style={{ color: C.secondary }}>Сообщений / дельт применено</dt>
                <dd style={{ color: C.secondary }}>{status?.messages_total ?? 0} / {status?.deltas_applied ?? 0}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.secondary }}>Отброшено stale / вытеснено</dt>
                <dd style={{ color: C.secondary }}>{status?.deltas_dropped_stale ?? 0} / {status?.evictions_total ?? 0}</dd>
              </div>
            </dl>
          </div>

          <div className="space-y-4">
            {/* Карточка «Ключ доступа» */}
            <div className="rounded-xl border p-5" style={{ backgroundColor: C.bg, borderColor: C.border }}>
              <div className="mb-3 flex items-center gap-2">
                <KeyRound size={15} style={{ color: C.accent }} />
                <h2 className="text-sm font-semibold" style={{ color: C.text }}>Ключ доступа</h2>
              </div>
              <div className="flex items-center justify-between gap-3">
                <code className="rounded-md border px-3 py-1.5 text-sm" style={{ borderColor: C.border, backgroundColor: C.bgCard, color: C.secondary }}>
                  {status?.key_mask ?? 'не задан'}
                </code>
                <button
                  onClick={copyMask}
                  disabled={!status?.key_mask}
                  className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs transition-colors disabled:opacity-40"
                  style={{ borderColor: C.border, color: C.secondary }}
                >
                  {copied ? <Check size={13} style={{ color: C.green }} /> : <Copy size={13} />}
                  Копировать маску
                </button>
              </div>
              <p className="mt-2 text-[11px]" style={{ color: C.secondary }}>Полный ключ хранится только в env сервера и через API не отдаётся.</p>
            </div>

            {/* Подписанные потоки */}
            <div className="rounded-xl border p-5" style={{ backgroundColor: C.bg, borderColor: C.border }}>
              <div className="mb-3 flex items-center gap-2">
                <Activity size={15} style={{ color: C.accent }} />
                <h2 className="text-sm font-semibold" style={{ color: C.text }}>Подписанные потоки</h2>
              </div>
              <div className="space-y-2">
                {(status?.streams ?? []).map((s) => (
                  <div key={s.product} className="flex items-center justify-between gap-3 rounded-lg border px-3 py-2.5" style={{ borderColor: C.border, backgroundColor: C.bgCard }}>
                    <div>
                      <div className="text-sm font-medium" style={{ color: C.text }}>{s.product}</div>
                      <div className="text-[11px]" style={{ color: C.secondary }}>v{s.version} · {s.partition} · {s.mode}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-semibold" style={{ color: C.accent }}>{s.row_count} строк</div>
                      <div className="font-mono text-[11px] tabular-nums" style={{ color: C.secondary }}>seq {s.last_seq ?? '—'}</div>
                      <div className="text-[11px]" style={{ color: C.secondary }}>обновлено {formatAgo(s.updated_at, nowMs)}</div>
                    </div>
                  </div>
                ))}
                {!status && (
                  <div className="flex items-center gap-2 text-xs" style={{ color: transportError ? C.amber : C.secondary }}>
                    {transportError ? <WifiOff size={13} /> : <Loader2 size={13} className="animate-spin" />}
                    {transportError ? 'Не удалось загрузить статус — повторяем попытку…' : 'Загрузка статуса…'}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {!authError && conn !== 'disabled' && subTab === 'monsters' && (
        <div className="rounded-xl border" style={{ backgroundColor: C.bg, borderColor: C.border }}>
          <div className="flex items-center justify-between border-b px-5 py-3" style={{ borderColor: C.border }}>
            <h2 className="text-sm font-semibold" style={{ color: C.text }}>Крупные заявки в стакане</h2>
            <span className="text-xs" style={{ color: C.secondary }}>обновлено {formatAgo(monsters?.updated_at ?? null, nowMs)} · опрос 2 с</span>
          </div>
          <div className="p-4">
            {renderDataState(monsters?.updated_at ?? null)}
            {!monsters || (!monsters.updated_at && monsters.rows.length === 0) || (monsters.rows.length === 0 && removedRows.length === 0)
              ? renderEmptyOrLoading(monsters, 'Сейчас крупных заявок нет (вытеснены или сняты).')
              : (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[560px] text-sm" aria-label="Крупные заявки в стакане">
                    <thead>
                      <tr className="text-left text-xs" style={{ color: C.secondary }}>
                        <th scope="col" className="pb-2 pr-4 font-medium">Тикер</th>
                        <th scope="col" className="pb-2 pr-4 font-medium">Сторона</th>
                        <th scope="col" className="pb-2 pr-4 text-right font-medium">Цена</th>
                        <th scope="col" className="pb-2 pr-4 text-right font-medium">Объём</th>
                        <th scope="col" className="pb-2 text-right font-medium">× к среднему</th>
                      </tr>
                    </thead>
                    <tbody>
                      {[...monsters.rows, ...removedRows].map((row) => {
                        const key = monsterKey(row)
                        const kind = flash[key]
                        const rowBg = kind === 'remove' ? `${C.red}18` : kind ? `${C.green}14` : 'transparent'
                        return (
                          <tr key={key} className="border-t transition-colors duration-500" style={{ borderColor: C.border, backgroundColor: rowBg, opacity: kind === 'remove' ? 0.55 : 1 }}>
                            <td className="py-2 pr-4"><TickerCell symbol={row.symbol} /></td>
                            <td className="py-2 pr-4">
                              <span className="rounded px-1.5 py-0.5 text-[10px] font-bold" style={{ color: row.side === 'bid' ? C.green : C.red, backgroundColor: row.side === 'bid' ? `${C.green}14` : `${C.red}14` }}>
                                {row.side === 'bid' ? 'BID' : 'ASK'}
                              </span>
                            </td>
                            <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums" style={{ color: C.text }}>{formatNumber(row.price)}</td>
                            <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums" style={{ color: C.secondary }}>{formatNumber(row.size, 0)}</td>
                            <td className="whitespace-nowrap py-2 text-right font-semibold tabular-nums" style={{ color: C.amber }}>×{formatNumber(row.mult, 2)}</td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}
          </div>
        </div>
      )}

      {!authError && conn !== 'disabled' && subTab === 'leaders' && (
        <div className="rounded-xl border" style={{ backgroundColor: C.bg, borderColor: C.border }}>
          <div className="flex items-center justify-between border-b px-5 py-3" style={{ borderColor: C.border }}>
            <h2 className="text-sm font-semibold" style={{ color: C.text }}>Лидеры роста и падения</h2>
            <span className="text-xs" style={{ color: C.secondary }}>обновлено {formatAgo(leaders?.updated_at ?? null, nowMs)} · опрос 10 с</span>
          </div>
          <div className="p-4">
            {renderDataState(leaders?.updated_at ?? null)}
            {!leaders || (!leaders.updated_at && leaders.rows.length === 0)
              ? renderEmptyOrLoading(leaders, 'Список лидеров пуст.')
              : leaders.rows.length === 0
                ? renderEmptyOrLoading(leaders, 'Список лидеров пуст.')
                : (
                  <div className="space-y-5">
                    {([
                      ['Победители', leaders.rows.filter((r) => Number(r.pct) >= 0), C.green],
                      ['Проигравшие', leaders.rows.filter((r) => Number(r.pct) < 0), C.red],
                    ] as Array<[string, LeaderRow[], string]>).filter(([, rows]) => rows.length > 0).map(([title, rows, sectionColor]) => (
                      <div key={title}>
                        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color: sectionColor }}>
                          {title} ({rows.length})
                        </h3>
                        <div className="overflow-x-auto">
                          <table className="w-full min-w-[720px] text-sm" aria-label={title}>
                            <thead>
                              <tr className="text-left text-xs" style={{ color: C.secondary }}>
                                <th scope="col" className="pb-2 pr-4 font-medium">Тикер</th>
                                <th scope="col" className="pb-2 pr-4 text-right font-medium">Цена</th>
                                <th scope="col" className="pb-2 pr-4 text-right font-medium">Изм.</th>
                                <th scope="col" className="pb-2 pr-4 text-right font-medium">%</th>
                                <th scope="col" className="pb-2 pr-4 text-right font-medium">Объём</th>
                                <th scope="col" className="pb-2 text-right font-medium">Оборот</th>
                              </tr>
                            </thead>
                            <tbody>
                              {rows.map((row, index) => {
                                const pct = toFinite(row.pct)
                                const rowColor = pct === null || pct === 0 ? C.secondary : sectionColor
                                return (
                                  <tr key={`${row.symbol}:${index}`} className="border-t" style={{ borderColor: C.border }}>
                                    <td className="py-2 pr-4"><TickerCell symbol={row.symbol} /></td>
                                    <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums" style={{ color: C.text }}>{formatNumber(row.last)}</td>
                                    <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums" style={{ color: rowColor }}>{formatSigned(row.change)}</td>
                                    <td className="whitespace-nowrap py-2 pr-4 text-right font-semibold tabular-nums" style={{ color: rowColor }}>{formatSigned(row.pct, '%')}</td>
                                    <td className="whitespace-nowrap py-2 pr-4 text-right tabular-nums" style={{ color: C.secondary }}>{formatNumber(row.volume, 0)}</td>
                                    <td className="whitespace-nowrap py-2 text-right tabular-nums" style={{ color: C.secondary }}>{formatTurnover(row.turnover)}</td>
                                  </tr>
                                )
                              })}
                            </tbody>
                          </table>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
          </div>
        </div>
      )}
    </div>
  )
}
