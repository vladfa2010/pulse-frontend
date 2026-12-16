/**
 * Админ-таба «TimeMachine» (ТЗ-278) — live-диагностика WSS-фабрики данных.
 *
 * Источники (adminMiddleware + timemachineLimiter, чтение из памяти бэкенда):
 *   GET /api/admin/timemachine/status   — каждые 5 с (пока вкладка видима)
 *   GET /api/admin/timemachine/monsters — каждые 2 с (суб-таб «Монстры стакана»)
 *   GET /api/admin/timemachine/leaders  — каждые 10 с (суб-таб «Лидеры рынка»)
 *
 * Опрос цепочкой setTimeout (без наложения запросов), пауза на скрытой вкладке
 * браузера (visibilitychange), полная очистка таймеров при размонтировании.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import { Waves, Copy, Check, AlertTriangle, Loader2, Activity, KeyRound, Radio } from 'lucide-react'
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

function splitSymbol(symbol: string): { ticker: string; mic: string | null } {
  const idx = symbol.indexOf('@')
  if (idx === -1) return { ticker: symbol, mic: null }
  return { ticker: symbol.slice(0, idx), mic: symbol.slice(idx + 1) }
}

function formatNumber(value: string | number, maxFraction = 4): string {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isFinite(n)) return String(value ?? '—')
  return n.toLocaleString('ru-RU', { maximumFractionDigits: maxFraction })
}

function formatSigned(value: number, suffix = ''): string {
  if (!Number.isFinite(value)) return '—'
  return `${value > 0 ? '+' : ''}${value.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}${suffix}`
}

function formatTurnover(value: number): string {
  if (!Number.isFinite(value)) return '—'
  if (Math.abs(value) >= 1_000_000) return `${(value / 1_000_000).toLocaleString('ru-RU', { maximumFractionDigits: 2 })} млн ₽`
  if (Math.abs(value) >= 1_000) return `${(value / 1_000).toLocaleString('ru-RU', { maximumFractionDigits: 1 })} тыс. ₽`
  return `${formatNumber(value, 0)} ₽`
}

function formatAgo(iso: string | null, nowMs: number): string {
  if (!iso) return '—'
  const ts = new Date(iso).getTime()
  if (Number.isNaN(ts)) return '—'
  const sec = Math.max(0, Math.floor((nowMs - ts) / 1000))
  if (sec < 3) return 'только что'
  if (sec < 60) return `${sec} с назад`
  return `${Math.floor(sec / 60)} мин ${sec % 60} с назад`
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

function TickerCell({ symbol }: { symbol: string }) {
  const { ticker, mic } = splitSymbol(symbol)
  return (
    <div className="flex items-baseline gap-1.5">
      <span className="font-semibold" style={{ color: C.text }}>{ticker}</span>
      {mic && <span className="text-[10px]" style={{ color: C.muted }}>{mic}</span>}
    </div>
  )
}

export default function TimeMachineTab() {
  const { toast } = useToast()
  const [subTab, setSubTab] = useState<SubTab>('overview')
  const [status, setStatus] = useState<TimeMachineStatus | null>(null)
  const [monsters, setMonsters] = useState<RowsResponse<MonsterRow> | null>(null)
  const [leaders, setLeaders] = useState<RowsResponse<LeaderRow> | null>(null)
  const [forbidden, setForbidden] = useState(false)
  const [rateLimited, setRateLimited] = useState(false)
  const [copied, setCopied] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [flash, setFlash] = useState<Record<string, FlashKind>>({})
  const [removedRows, setRemovedRows] = useState<MonsterRow[]>([])

  const prevMonstersRef = useRef<Map<string, MonsterRow>>(new Map())
  const flashTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  const handleError = useCallback((err: any) => {
    if (err?.status === 403) {
      setForbidden(true)
      return
    }
    if (err?.status === 429) {
      setRateLimited(true)
      return
    }
  }, [])

  // Тикающие часы для «обновлено X с назад» и аптайма (1 с, только пока вкладка видима).
  useEffect(() => {
    const tick = () => {
      if (document.visibilityState === 'visible') setNowMs(Date.now())
    }
    const id = setInterval(tick, 1000)
    return () => clearInterval(id)
  }, [])

  // Опрос /status каждые 5 с (цепочка setTimeout + пауза на скрытой вкладке).
  useEffect(() => {
    if (forbidden) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null

    const run = async () => {
      if (cancelled || document.visibilityState === 'hidden') return
      try {
        const res = (await adminApi.get('/api/admin/timemachine/status')) as TimeMachineStatus
        if (cancelled) return
        setStatus(res)
        setRateLimited(false)
      } catch (err: any) {
        if (cancelled) return
        handleError(err)
      }
      if (!cancelled && document.visibilityState === 'visible') {
        timer = setTimeout(run, 5000)
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer)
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
    let timer: ReturnType<typeof setTimeout> | null = null

    const run = async () => {
      if (cancelled || document.visibilityState === 'hidden') return
      try {
        const res = (await adminApi.get('/api/admin/timemachine/monsters')) as RowsResponse<MonsterRow>
        if (cancelled) return
        const nextRows = res.rows || []
        const prev = prevMonstersRef.current
        if (prev.size > 0) {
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
        prevMonstersRef.current = new Map(nextRows.map((r) => [monsterKey(r), r]))
        setMonsters({ rows: nextRows, updated_at: res.updated_at })
        setRateLimited(false)
      } catch (err: any) {
        if (cancelled) return
        handleError(err)
      }
      if (!cancelled && document.visibilityState === 'visible') {
        timer = setTimeout(run, 2000)
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer)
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
    let timer: ReturnType<typeof setTimeout> | null = null

    const run = async () => {
      if (cancelled || document.visibilityState === 'hidden') return
      try {
        const res = (await adminApi.get('/api/admin/timemachine/leaders')) as RowsResponse<LeaderRow>
        if (cancelled) return
        setLeaders({ rows: res.rows || [], updated_at: res.updated_at })
        setRateLimited(false)
      } catch (err: any) {
        if (cancelled) return
        handleError(err)
      }
      if (!cancelled && document.visibilityState === 'visible') {
        timer = setTimeout(run, 10000)
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        if (timer) clearTimeout(timer)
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
    }
  }, [])

  const copyMask = async () => {
    if (!status?.key_mask) return
    try {
      await navigator.clipboard.writeText(status.key_mask)
      setCopied(true)
      toast('Маска ключа скопирована')
      setTimeout(() => setCopied(false), 1800)
    } catch {
      toast('Не удалось скопировать')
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
  const disabled = conn === 'disabled'

  const renderDataState = (updatedAt: string | null) => {
    if (conn === 'reconnecting') {
      return (
        <div className="mb-3 flex items-center gap-2 rounded-lg border px-3 py-2 text-xs" style={{ borderColor: `${C.amber}55`, backgroundColor: `${C.amber}10`, color: C.amber }}>
          <AlertTriangle size={13} />
          Соединение прервано — показаны данные на момент обрыва{updatedAt ? ` (${formatAgo(updatedAt, nowMs)})` : ''}.
        </div>
      )
    }
    return null
  }

  return (
    <div className="space-y-4">
      {/* Шапка + пилюля статуса + суб-табы */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="grid h-10 w-10 place-items-center rounded-lg border" style={{ borderColor: `${C.accent}44`, backgroundColor: `${C.accent}10`, color: C.accent }}>
            <Waves size={18} />
          </div>
          <div>
            <h1 className="text-lg font-semibold" style={{ color: C.text }}>TimeMachine</h1>
            <p className="text-xs" style={{ color: C.muted }}>Фабрика данных · стакан и лидеры рынка в реальном времени</p>
          </div>
          <span
            className="inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium"
            style={{ borderColor: `${meta.color}55`, backgroundColor: `${meta.color}14`, color: meta.color }}
          >
            <span className="h-1.5 w-1.5 rounded-full" style={{ backgroundColor: meta.color }} />
            {meta.label}
            {conn === 'online' && status ? ` · ${status.streams.length} потока` : ''}
          </span>
        </div>

        <div className="flex items-center gap-1 rounded-lg border p-1" style={{ backgroundColor: C.bgCard, borderColor: C.border }}>
          {([
            ['overview', 'Обзор и ключи'],
            ['monsters', 'Монстры стакана'],
            ['leaders', 'Лидеры рынка'],
          ] as Array<[SubTab, string]>).map(([id, label]) => (
            <button
              key={id}
              onClick={() => setSubTab(id)}
              className="rounded-md px-3 py-1.5 text-xs font-medium transition-colors"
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

      {rateLimited && (
        <div className="rounded-lg border px-3 py-2 text-xs" style={{ borderColor: `${C.amber}44`, color: C.amber, backgroundColor: `${C.amber}0A` }}>
          Превышен лимит запросов — опрос продолжится автоматически.
        </div>
      )}

      {authError && (
        <div className="flex items-center gap-2 rounded-lg border px-4 py-3 text-sm" style={{ borderColor: `${C.red}66`, backgroundColor: `${C.red}12`, color: C.red }}>
          <AlertTriangle size={16} />
          Ключ фабрики отклонён (401). Проверьте TIMEMACHINE_KEY на сервере и пересоздайте backend-контейнер.
        </div>
      )}

      {disabled && (
        <div className="rounded-xl border p-8 text-center" style={{ backgroundColor: C.bg, borderColor: C.border }}>
          <KeyRound size={22} className="mx-auto mb-3" style={{ color: C.muted }} />
          <h2 className="text-base font-semibold" style={{ color: C.text }}>TimeMachine не настроен</h2>
          <p className="mt-1 text-sm" style={{ color: C.secondary }}>Задайте TIMEMACHINE_KEY в /opt/pulse/.env на сервере и выполните docker compose up -d backend.</p>
        </div>
      )}

      {!authError && !disabled && subTab === 'overview' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {/* Карточка «Соединение» */}
          <div className="rounded-xl border p-5" style={{ backgroundColor: C.bg, borderColor: C.border }}>
            <div className="mb-4 flex items-center gap-2">
              <Radio size={15} style={{ color: C.accent }} />
              <h2 className="text-sm font-semibold" style={{ color: C.text }}>Соединение</h2>
            </div>
            <dl className="space-y-2.5 text-sm">
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.muted }}>Эндпоинт</dt>
                <dd className="truncate font-mono text-xs" style={{ color: C.secondary }}>{status?.endpoint ?? '—'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.muted }}>Транспорт</dt>
                <dd style={{ color: C.secondary }}>{status?.transport ?? 'MessagePack · TLS'}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.muted }}>Статус</dt>
                <dd style={{ color: meta.color }}>{meta.label}</dd>
              </div>
              {status?.latency_ms !== undefined && (
                <div className="flex justify-between gap-4">
                  <dt style={{ color: C.muted }}>Задержка (ping/pong)</dt>
                  <dd style={{ color: C.green }}>{status.latency_ms} мс</dd>
                </div>
              )}
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.muted }}>Аптайм соединения</dt>
                <dd className="font-mono text-xs" style={{ color: C.secondary }}>{formatDuration(status?.connected_at ?? null, nowMs)}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.muted }}>Последний reconnect</dt>
                <dd style={{ color: C.secondary }}>
                  {status?.last_reconnect_at ? `${formatAgo(status.last_reconnect_at, nowMs)} (всего ${status.reconnect_count})` : '—'}
                </dd>
              </div>
              {conn === 'reconnecting' && (
                <div className="flex justify-between gap-4">
                  <dt style={{ color: C.muted }}>Текущий backoff</dt>
                  <dd style={{ color: C.amber }}>{((status?.backoff_ms ?? 0) / 1000).toFixed(1)} с</dd>
                </div>
              )}
              <div className="flex justify-between gap-4 border-t pt-2.5" style={{ borderColor: C.border }}>
                <dt style={{ color: C.muted }}>Сообщений / дельт применено</dt>
                <dd style={{ color: C.secondary }}>{status?.messages_total ?? 0} / {status?.deltas_applied ?? 0}</dd>
              </div>
              <div className="flex justify-between gap-4">
                <dt style={{ color: C.muted }}>Отброшено stale / вытеснено</dt>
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
              <p className="mt-2 text-[11px]" style={{ color: C.muted }}>Полный ключ хранится только в env сервера и через API не отдаётся.</p>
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
                      <div className="text-[11px]" style={{ color: C.muted }}>v{s.version} · {s.partition} · {s.mode}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-semibold" style={{ color: C.accent }}>{s.row_count} строк</div>
                      <div className="text-[11px]" style={{ color: C.muted }}>обновлено {formatAgo(s.updated_at, nowMs)}</div>
                    </div>
                  </div>
                ))}
                {!status && (
                  <div className="flex items-center gap-2 text-xs" style={{ color: C.muted }}>
                    <Loader2 size={13} className="animate-spin" /> Загрузка статуса…
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {!authError && !disabled && subTab === 'monsters' && (
        <div className="rounded-xl border" style={{ backgroundColor: C.bg, borderColor: C.border }}>
          <div className="flex items-center justify-between border-b px-5 py-3" style={{ borderColor: C.border }}>
            <h2 className="text-sm font-semibold" style={{ color: C.text }}>Крупные заявки в стакане</h2>
            <span className="text-xs" style={{ color: C.muted }}>обновлено {formatAgo(monsters?.updated_at ?? null, nowMs)} · опрос 2 с</span>
          </div>
          <div className="p-4">
            {renderDataState(monsters?.updated_at ?? null)}
            {!monsters || (!monsters.updated_at && monsters.rows.length === 0) ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm" style={{ color: C.muted }}>
                <Loader2 size={15} className="animate-spin" /> Ожидание первого снапшота…
              </div>
            ) : monsters.rows.length === 0 && removedRows.length === 0 ? (
              <div className="py-12 text-center text-sm" style={{ color: C.muted }}>Сейчас крупных заявок нет (вытеснены или сняты).</div>
            ) : (
              <table className="w-full text-sm">
                <thead>
                  <tr className="text-left text-xs" style={{ color: C.muted }}>
                    <th className="pb-2 pr-4 font-medium">Тикер</th>
                    <th className="pb-2 pr-4 font-medium">Сторона</th>
                    <th className="pb-2 pr-4 text-right font-medium">Цена</th>
                    <th className="pb-2 pr-4 text-right font-medium">Объём</th>
                    <th className="pb-2 text-right font-medium">× к среднему</th>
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
                        <td className="py-2 pr-4 text-right tabular-nums" style={{ color: C.text }}>{formatNumber(row.price)}</td>
                        <td className="py-2 pr-4 text-right tabular-nums" style={{ color: C.secondary }}>{formatNumber(row.size, 0)}</td>
                        <td className="py-2 text-right font-semibold tabular-nums" style={{ color: C.amber }}>×{formatNumber(row.mult, 2)}</td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </div>
        </div>
      )}

      {!authError && !disabled && subTab === 'leaders' && (
        <div className="rounded-xl border" style={{ backgroundColor: C.bg, borderColor: C.border }}>
          <div className="flex items-center justify-between border-b px-5 py-3" style={{ borderColor: C.border }}>
            <h2 className="text-sm font-semibold" style={{ color: C.text }}>Лидеры роста и падения</h2>
            <span className="text-xs" style={{ color: C.muted }}>обновлено {formatAgo(leaders?.updated_at ?? null, nowMs)} · опрос 10 с</span>
          </div>
          <div className="p-4">
            {renderDataState(leaders?.updated_at ?? null)}
            {!leaders || (!leaders.updated_at && leaders.rows.length === 0) ? (
              <div className="flex items-center justify-center gap-2 py-12 text-sm" style={{ color: C.muted }}>
                <Loader2 size={15} className="animate-spin" /> Ожидание первого снапшота…
              </div>
            ) : leaders.rows.length === 0 ? (
              <div className="py-12 text-center text-sm" style={{ color: C.muted }}>Список лидеров пуст.</div>
            ) : (
              <div className="space-y-5">
                {([
                  ['Победители', leaders.rows.filter((r) => r.pct >= 0), C.green],
                  ['Проигравшие', leaders.rows.filter((r) => r.pct < 0), C.red],
                ] as Array<[string, LeaderRow[], string]>).map(([title, rows, color]) => (
                  <div key={title}>
                    <h3 className="mb-2 text-xs font-semibold uppercase tracking-wider" style={{ color }}>
                      {title} ({rows.length})
                    </h3>
                    <table className="w-full text-sm">
                      <thead>
                        <tr className="text-left text-xs" style={{ color: C.muted }}>
                          <th className="pb-2 pr-4 font-medium">Тикер</th>
                          <th className="pb-2 pr-4 text-right font-medium">Цена</th>
                          <th className="pb-2 pr-4 text-right font-medium">Изм.</th>
                          <th className="pb-2 pr-4 text-right font-medium">%</th>
                          <th className="pb-2 pr-4 text-right font-medium">Объём</th>
                          <th className="pb-2 text-right font-medium">Оборот</th>
                        </tr>
                      </thead>
                      <tbody>
                        {rows.map((row) => (
                          <tr key={row.symbol} className="border-t" style={{ borderColor: C.border }}>
                            <td className="py-2 pr-4"><TickerCell symbol={row.symbol} /></td>
                            <td className="py-2 pr-4 text-right tabular-nums" style={{ color: C.text }}>{formatNumber(row.last)}</td>
                            <td className="py-2 pr-4 text-right tabular-nums" style={{ color }}>{formatSigned(row.change)}</td>
                            <td className="py-2 pr-4 text-right font-semibold tabular-nums" style={{ color }}>{formatSigned(row.pct, '%')}</td>
                            <td className="py-2 pr-4 text-right tabular-nums" style={{ color: C.secondary }}>{formatNumber(row.volume, 0)}</td>
                            <td className="py-2 text-right tabular-nums" style={{ color: C.secondary }}>{formatTurnover(row.turnover)}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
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
