/**
 * Админ-таба «Система» (ТЗ-292) — визуализация системных метрик.
 *
 * Источники (adminMiddleware + общий adminLimiter):
 *   GET /api/admin/system/snapshot      — снапшот провайдеров (кэш 5 с на бэке)
 *   GET /api/admin/system/series?points=60 — ring buffer (30 мин × 30 с)
 *
 * Провайдеры v1: pools, process, pgActivity, tagMatcher, boot, timers.
 * Ошибка провайдера приходит как {error} в его слоте — рендерится плашкой,
 * табу не роняет. Автообновление каждые 10 с, полная очистка таймеров
 * при размонтировании. Реестр провайдеров на бэке расширяем — новый
 * провайдер виден здесь через общий рендер providers.
 */
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  Cpu,
  RefreshCw,
  AlertTriangle,
  Loader2,
  Timer,
  Database,
  Activity,
  Tag,
} from 'lucide-react'
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
} from 'recharts'
import { adminApi } from '@/lib/api'

// ═══════════════════════════════════════════════════════════════════════════
// Types
// ═══════════════════════════════════════════════════════════════════════════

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

interface PoolEntry {
  name: 'web' | 'bg'
  max: number
  totalCount: number
  idleCount: number
  waitingCount: number
  acquireTimeouts: number
}

interface ProcessMetrics {
  rssMb: number
  heapUsedMb: number
  cpuUserSec: number
  cpuSystemSec: number
  uptimeSec: number
  eventLoopLagMs: number
  error?: string
}

interface PgActivity {
  total: number
  byApp: Record<string, number>
  byState: Record<string, number>
  skipped?: boolean
  reason?: string
  error?: string
}

interface TagMatcherMetrics {
  articles: number
  uniqueKw: number
  regexTests: number
  timeMs: number
  skipped?: boolean
  reason?: string
  error?: string
}

interface BootInfo {
  bootTs: string
  quiet: boolean
  grace: boolean
  quietMin: number
  graceMin: number
  events: Record<string, number>
  error?: string
}

interface DispatcherEntry {
  name: string
  kind: 'once' | 'recur'
  dueAt: string | null
  expr: string | null
  periodMs: number | null
  lastFiredAt: string | null
  fireCount: number
  pending: boolean
}

interface TimersInfo {
  tickCount: number
  tickMs: number
  bootTs: number
  entries: DispatcherEntry[]
  registrySize: number
  error?: string
}

interface Snapshot {
  generatedAt: string
  uptimeSec: number
  providers: {
    pools?: { pools: PoolEntry[]; byName: Record<string, PoolEntry> }
    process?: ProcessMetrics
    pgActivity?: PgActivity
    tagMatcher?: TagMatcherMetrics
    boot?: BootInfo
    timers?: TimersInfo
  }
}

interface SeriesPoint {
  ts: number
  webTotal: number
  webWaiting: number
  bgTotal: number
  bgWaiting: number
  rssMb: number
  heapUsedMb: number
  tagMatcherRegexTests: number
}

// ═══════════════════════════════════════════════════════════════════════════
// Helpers
// ═══════════════════════════════════════════════════════════════════════════

function isErr(p: unknown): p is { error: string } {
  return !!p && typeof p === 'object' && typeof (p as any).error === 'string'
}

function fmtUptime(sec: number): string {
  const d = Math.floor(sec / 86400)
  const h = Math.floor((sec % 86400) / 3600)
  const m = Math.floor((sec % 3600) / 60)
  if (d > 0) return `${d}д ${h}ч ${m}м`
  if (h > 0) return `${h}ч ${m}м`
  return `${m}м ${sec % 60}с`
}

function fmtMb(v: number): string {
  return `${Math.round(v * 10) / 10} МБ`
}

function fmtLocal(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (isNaN(d.getTime())) return '—'
  return d.toLocaleString('ru-RU', {
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

type TimerStatus = 'live' | 'dead' | 'pending'

/**
 * Оценка периода cron-выражения, мин (для порога «мёртвости»).
 * Поддержаны формы кодовой базы: шаг по минутам 'star/N', 'M * * * *'
 * (каждый час в :M), 'M star/H * * *' (каждые H часов), 'M H * * *'
 * (сутки), 'M H * * D' (неделя при D 0..6). Иначе — null (неизвестно, не красим).
 */
function estimateCronPeriodMin(expr: string): number | null {
  const f = expr.trim().split(/\s+/)
  if (f.length !== 5) return null
  const m = f[0].match(/^\*\/(\d+)$/)
  if (m) return parseInt(m[1], 10)
  if (!/^\d+$/.test(f[0])) return null
  if (f[1].startsWith('*/')) {
    const h = parseInt(f[1].slice(2), 10)
    return Number.isFinite(h) && h > 0 ? h * 60 : null
  }
  if (f[1] === '*') return 60
  if (f[2] === '*' && f[3] === '*') return f[4] === '*' ? 24 * 60 : 7 * 24 * 60
  return null
}

/**
 * Мёртвое расписание (ТЗ-292 v1.1, правка по ревизии 27.12 — порог по
 * периоду выражения, чтобы недельные/суточные кроны не горели ложным
 * красным первые сутки после boot):
 *  - once: dueAt в прошлом и ещё pending (диспетчер прошарил мимо);
 *  - recur (periodMs): fireCount=0 и с bootTs прошло >3×periodMs, либо
 *    lastFiredAt старше 3×period (тики не идут);
 *  - recur (cron-expr): fireCount=0 и с bootTs прошло >max(24ч, 2×период).
 */
function timerStatus(e: DispatcherEntry, bootTsMs: number | null): TimerStatus {
  const now = Date.now()
  if (e.kind === 'once') {
    if (e.pending && e.dueAt && Date.parse(e.dueAt) < now - 60_000) return 'dead'
    return e.pending ? 'pending' : 'live'
  }
  if (e.periodMs) {
    if (e.fireCount === 0 && bootTsMs !== null && now - bootTsMs > 3 * e.periodMs) return 'dead'
    if (e.lastFiredAt && now - Date.parse(e.lastFiredAt) > 3 * e.periodMs) return 'dead'
  } else if (e.expr) {
    const periodMin = estimateCronPeriodMin(e.expr)
    if (periodMin !== null && e.fireCount === 0 && bootTsMs !== null) {
      const thresholdMs = Math.max(24 * 3600_000, 2 * periodMin * 60_000)
      if (now - bootTsMs > thresholdMs) return 'dead'
    }
  }
  return 'live'
}

// ═══════════════════════════════════════════════════════════════════════════
// UI primitives
// ═══════════════════════════════════════════════════════════════════════════

function Card({ title, icon, children }: { title: string; icon?: React.ReactNode; children: React.ReactNode }) {
  return (
    <div
      className="rounded-lg p-4"
      style={{ backgroundColor: C.bgCard, border: `1px solid ${C.border}` }}
    >
      <div className="flex items-center gap-2 mb-3">
        {icon}
        <h3 className="text-sm font-semibold" style={{ color: C.text }}>
          {title}
        </h3>
      </div>
      {children}
    </div>
  )
}

function ErrorPlaque({ error }: { error: string }) {
  return (
    <div
      className="flex items-start gap-2 rounded-md p-2 text-xs"
      style={{ backgroundColor: 'rgba(248,113,113,.08)', border: `1px solid rgba(248,113,113,.3)`, color: C.red }}
    >
      <AlertTriangle size={14} className="mt-px shrink-0" />
      <span>Ошибка провайдера: {error}</span>
    </div>
  )
}

function CounterCard({
  title,
  value,
  subtitle,
  color,
}: {
  title: string
  value: string
  subtitle?: string
  color?: string
}) {
  return (
    <div
      className="rounded-lg p-4"
      style={{ backgroundColor: C.bgCard, border: `1px solid ${C.border}` }}
    >
      <div className="text-xs mb-1" style={{ color: C.muted }}>
        {title}
      </div>
      <div className="text-xl font-bold" style={{ color: color || C.text }}>
        {value}
      </div>
      {subtitle && (
        <div className="text-xs mt-1" style={{ color: C.secondary }}>
          {subtitle}
        </div>
      )}
    </div>
  )
}

function Sparkline({
  title,
  data,
  dataKey,
  color,
  formatter,
}: {
  title: string
  data: SeriesPoint[]
  dataKey: keyof SeriesPoint
  color: string
  formatter?: (v: number) => string
}) {
  const last = data.length > 0 ? (data[data.length - 1][dataKey] as number) : null
  return (
    <div
      className="rounded-lg p-3"
      style={{ backgroundColor: C.bgCard, border: `1px solid ${C.border}` }}
    >
      <div className="flex items-baseline justify-between mb-1">
        <span className="text-xs" style={{ color: C.muted }}>
          {title}
        </span>
        <span className="text-sm font-semibold" style={{ color }}>
          {last !== null ? (formatter ? formatter(last) : last) : '—'}
        </span>
      </div>
      {data.length >= 2 ? (
        <ResponsiveContainer width="100%" height={56}>
          <LineChart data={data} margin={{ top: 2, right: 2, bottom: 2, left: 2 }}>
            <CartesianGrid stroke={C.border} strokeDasharray="2 4" vertical={false} />
            <XAxis dataKey="ts" hide />
            <YAxis hide domain={['auto', 'auto']} />
            <Tooltip
              contentStyle={{ backgroundColor: C.bg, border: `1px solid ${C.border}`, fontSize: 12 }}
              labelFormatter={(ts) => fmtLocal(new Date(Number(ts)).toISOString())}
              formatter={(v: any) => [formatter ? formatter(Number(v)) : String(v), title]}
            />
            <Line type="monotone" dataKey={dataKey} stroke={color} strokeWidth={1.5} dot={false} isAnimationActive={false} />
          </LineChart>
        </ResponsiveContainer>
      ) : (
        <div className="text-xs py-4 text-center" style={{ color: C.muted }}>
          Накапливаю историю (до 30 мин)…
        </div>
      )}
    </div>
  )
}

// ═══════════════════════════════════════════════════════════════════════════
// Main component
// ═══════════════════════════════════════════════════════════════════════════

export default function SystemTab() {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null)
  const [series, setSeries] = useState<SeriesPoint[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const inFlightRef = useRef(false)

  const load = useCallback(async () => {
    if (inFlightRef.current) return
    inFlightRef.current = true
    try {
      const [snap, ser] = await Promise.all([
        adminApi.get('/api/admin/system/snapshot'),
        adminApi.get('/api/admin/system/series?points=60'),
      ])
      setSnapshot(snap)
      setSeries(Array.isArray(ser?.points) ? ser.points : [])
      setError(null)
      setLastRefresh(new Date())
    } catch (err: any) {
      setError(err?.message || 'Не удалось загрузить метрики')
    } finally {
      inFlightRef.current = false
      setLoading(false)
    }
  }, [])

  // Первый заход + автообновление каждые 10 с; полная очистка при размонтировании.
  useEffect(() => {
    load()
    const interval = setInterval(load, 10_000)
    return () => clearInterval(interval)
  }, [load])

  const providers = snapshot?.providers
  const pools = providers?.pools?.pools
  const proc = providers?.process
  const pg = providers?.pgActivity
  const tm = providers?.tagMatcher
  const boot = providers?.boot
  const timers = providers?.timers

  const bootStatus = boot ? (boot.quiet ? 'quiet' : boot.grace ? 'grace' : 'normal') : null
  const bootStatusMeta: Record<string, { label: string; color: string }> = {
    quiet: { label: `Quiet (тихое окно, ${boot?.quietMin} мин)`, color: C.amber },
    grace: { label: `Grace (щадящий режим, ${boot?.graceMin} мин)`, color: C.amber },
    normal: { label: 'Normal', color: C.green },
  }
  const acquireTimeouts = pools?.filter((p) => p.acquireTimeouts > 0) ?? []

  return (
    <div className="space-y-6">
      {/* ─── Header ─── */}
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <Cpu size={18} style={{ color: C.accent }} />
          <h2 className="text-lg font-bold" style={{ color: C.text }}>
            Система
          </h2>
          {lastRefresh && (
            <span className="text-xs" style={{ color: C.muted }}>
              обновлено {lastRefresh.toLocaleTimeString('ru-RU')}
            </span>
          )}
        </div>
        <button
          onClick={load}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-md text-xs font-medium transition-all"
          style={{ backgroundColor: C.bgCard, border: `1px solid ${C.border}`, color: C.secondary }}
        >
          <RefreshCw size={12} />
          Обновить
        </button>
      </div>

      {error && <ErrorPlaque error={error} />}
      {loading && !snapshot && (
        <div className="flex items-center gap-2 py-8 justify-center" style={{ color: C.muted }}>
          <Loader2 size={16} className="animate-spin" />
          Загружаю метрики…
        </div>
      )}

      {snapshot && (
        <>
          {/* ─── Карточки-счётчики ─── */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
            <CounterCard
              title="Uptime процесса"
              value={fmtUptime(snapshot.uptimeSec)}
              subtitle={`сгенерировано ${fmtLocal(snapshot.generatedAt)}`}
            />
            {proc && !isErr(proc) ? (
              <>
                <CounterCard
                  title="RSS"
                  value={fmtMb(proc.rssMb)}
                  subtitle={`heap ${fmtMb(proc.heapUsedMb)}`}
                />
                <CounterCard
                  title="Heap used"
                  value={fmtMb(proc.heapUsedMb)}
                  subtitle={`CPU ${proc.cpuUserSec}s user / ${proc.cpuSystemSec}s sys`}
                />
                <CounterCard
                  title="Event loop lag"
                  value={`${proc.eventLoopLagMs} мс`}
                  color={proc.eventLoopLagMs > 100 ? C.amber : undefined}
                />
              </>
            ) : (
              <div className="col-span-3">
                {proc && isErr(proc) ? <ErrorPlaque error={proc.error} /> : null}
              </div>
            )}
            {boot && !isErr(boot) ? (
              <CounterCard
                title="Boot-статус"
                value={bootStatusMeta[bootStatus || 'normal'].label}
                color={bootStatusMeta[bootStatus || 'normal'].color}
                subtitle={`старт ${fmtLocal(boot.bootTs)}`}
              />
            ) : (
              <div>{boot && isErr(boot) ? <ErrorPlaque error={boot.error} /> : null}</div>
            )}
            {acquireTimeouts.length > 0 ? (
              <CounterCard
                title="Acquire timeouts"
                value={String(acquireTimeouts.reduce((s, p) => s + p.acquireTimeouts, 0))}
                color={C.red}
                subtitle={acquireTimeouts.map((p) => `${p.name}: ${p.acquireTimeouts}`).join(' · ')}
              />
            ) : (
              <CounterCard title="Acquire timeouts" value="0" subtitle="web/bg пулы отдают нормально" color={C.green} />
            )}
          </div>

          {/* ─── Sparklines ─── */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <Sparkline title="Web waiting" data={series} dataKey="webWaiting" color={C.amber} />
            <Sparkline title="Bg waiting" data={series} dataKey="bgWaiting" color={C.amber} />
            <Sparkline title="RSS, МБ" data={series} dataKey="rssMb" color={C.accent} formatter={(v) => String(Math.round(v))} />
            <Sparkline title="Heap used, МБ" data={series} dataKey="heapUsedMb" color={C.green} formatter={(v) => String(Math.round(v))} />
          </div>

          {/* ─── Пулы БД ─── */}
          <Card title="Пулы БД" icon={<Database size={14} style={{ color: C.accent }} />}>
            {!pools || pools.length === 0 ? (
              <div className="text-xs" style={{ color: C.muted }}>
                Метрики пулов недоступны (SQLite-режим?)
              </div>
            ) : (
              <div className="space-y-3">
                {pools.map((p) => {
                  const pct = p.max > 0 ? Math.min(100, Math.round((p.totalCount / p.max) * 100)) : 0
                  const barColor = p.waitingCount > 0 ? C.amber : p.acquireTimeouts > 0 ? C.red : C.green
                  return (
                    <div key={p.name}>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span style={{ color: C.text }} className="font-medium">
                          {p.name}
                        </span>
                        <span style={{ color: p.waitingCount > 0 ? C.amber : C.secondary }}>
                          {p.totalCount}/{p.max} занято · idle {p.idleCount} · waiting{' '}
                          <b>{p.waitingCount}</b>
                          {p.acquireTimeouts > 0 && (
                            <b style={{ color: C.red }}> · timeouts {p.acquireTimeouts}</b>
                          )}
                        </span>
                      </div>
                      <div
                        className="h-2 rounded-full overflow-hidden"
                        style={{ backgroundColor: C.border }}
                      >
                        <div
                          className="h-full rounded-full transition-all"
                          style={{ width: `${pct}%`, backgroundColor: barColor }}
                        />
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </Card>

          {/* ─── PG-активность + TagMatcher ─── */}
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            <Card title="PG-активность" icon={<Activity size={14} style={{ color: C.accent }} />}>
              {pg && isErr(pg) ? (
                <ErrorPlaque error={pg.error} />
              ) : pg?.skipped ? (
                <div className="text-xs" style={{ color: C.muted }}>
                  Пропущено ({pg.reason})
                </div>
              ) : pg ? (
                <div className="space-y-3">
                  <div className="text-xs" style={{ color: C.secondary }}>
                    Всего соединений: <b style={{ color: C.text }}>{pg.total}</b>
                  </div>
                  <table className="w-full text-xs">
                    <thead>
                      <tr style={{ color: C.muted }}>
                        <th className="text-left py-1 font-medium">application_name</th>
                        <th className="text-right py-1 font-medium">count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {Object.entries(pg.byApp || {})
                        .sort((a, b) => b[1] - a[1])
                        .map(([app, count]) => (
                          <tr key={app} style={{ borderTop: `1px solid ${C.border}` }}>
                            <td className="py-1" style={{ color: C.text }}>
                              {app}
                            </td>
                            <td className="py-1 text-right" style={{ color: C.secondary }}>
                              {count}
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                  <div className="flex flex-wrap gap-2 pt-1">
                    {Object.entries(pg.byState || {}).map(([state, count]) => (
                      <span
                        key={state}
                        className="px-2 py-0.5 rounded-full"
                        style={{ backgroundColor: C.bg, border: `1px solid ${C.border}`, color: C.secondary }}
                      >
                        {state}: {count}
                      </span>
                    ))}
                  </div>
                </div>
              ) : null}
            </Card>

            <Card title="TagMatcher" icon={<Tag size={14} style={{ color: C.accent }} />}>
              {tm && isErr(tm) ? (
                <ErrorPlaque error={tm.error} />
              ) : tm?.skipped ? (
                <div className="text-xs" style={{ color: C.muted }}>
                  Прогона ещё не было — метрики появятся после первого сбора новостей.
                </div>
              ) : tm ? (
                <div className="grid grid-cols-2 gap-3">
                  <CounterCard title="Статей (окно)" value={String(tm.articles)} />
                  <CounterCard title="Уникальных keyword" value={String(tm.uniqueKw)} />
                  <CounterCard
                    title="Regex-тестов"
                    value={String(tm.regexTests)}
                    subtitle={`≈ ${tm.articles > 0 ? Math.round(tm.regexTests / tm.articles) : 0} на статью`}
                  />
                  <CounterCard title="Время матчинга" value={`${tm.timeMs} мс`} />
                </div>
              ) : null}
            </Card>
          </div>

          {/* ─── Таймеры и расписания (ТЗ-290.5) ─── */}
          <Card title="Таймеры и расписания" icon={<Timer size={14} style={{ color: C.accent }} />}>
            {timers && isErr(timers) ? (
              <ErrorPlaque error={timers.error} />
            ) : timers ? (
              <div className="space-y-3">
                <div className="flex flex-wrap gap-2 text-xs">
                  <span
                    className="px-2 py-1 rounded-md"
                    style={{ backgroundColor: C.bg, border: `1px solid ${C.border}`, color: C.secondary }}
                  >
                    Тик диспетчера: <b style={{ color: C.text }}>{timers.tickCount}</b> ({timers.tickMs} мс)
                  </span>
                  <span
                    className="px-2 py-1 rounded-md"
                    style={{ backgroundColor: C.bg, border: `1px solid ${C.border}`, color: C.secondary }}
                  >
                    Размер реестра: <b style={{ color: C.text }}>{timers.registrySize}</b>
                  </span>
                </div>
                {timers.entries.length === 0 ? (
                  <div className="text-xs" style={{ color: C.muted }}>
                    Реестр пуст — расписания ещё не зарегистрированы.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr style={{ color: C.muted }}>
                          <th className="text-left py-1.5 pr-2 font-medium">Имя</th>
                          <th className="text-left py-1.5 pr-2 font-medium">Тип</th>
                          <th className="text-left py-1.5 pr-2 font-medium">Расписание</th>
                          <th className="text-left py-1.5 pr-2 font-medium">Последний запуск</th>
                          <th className="text-right py-1.5 pr-2 font-medium">fireCount</th>
                          <th className="text-left py-1.5 font-medium">Статус</th>
                        </tr>
                      </thead>
                      <tbody>
                        {(() => {
                          const bootTsMs = boot && !isErr(boot) ? Date.parse(boot.bootTs) : null
                          return timers.entries.map((e) => {
                            const st = timerStatus(e, isNaN(bootTsMs as number) ? null : bootTsMs)
                            const stColor = st === 'dead' ? C.red : st === 'pending' ? C.amber : C.green
                            const schedule =
                              e.kind === 'once'
                                ? `due ${fmtLocal(e.dueAt)}`
                                : e.expr
                                  ? `cron ${e.expr}`
                                  : `каждые ${Math.round((e.periodMs || 0) / 1000)} с`
                            return (
                              <tr
                                key={`${e.kind}:${e.name}`}
                                style={{ borderTop: `1px solid ${C.border}`, color: stColor }}
                              >
                                <td className="py-1.5 pr-2 font-medium">{e.name}</td>
                                <td className="py-1.5 pr-2" style={{ color: C.secondary }}>
                                  {e.kind}
                                </td>
                                <td className="py-1.5 pr-2" style={{ color: st === 'dead' ? stColor : C.secondary }}>
                                  {schedule}
                                </td>
                                <td className="py-1.5 pr-2" style={{ color: C.secondary }}>
                                  {fmtLocal(e.lastFiredAt)}
                                </td>
                                <td className="py-1.5 pr-2 text-right" style={{ color: C.secondary }}>
                                  {e.fireCount}
                                </td>
                                <td className="py-1.5 font-semibold" style={{ color: stColor }}>
                                  {st === 'dead' ? 'мёртвое' : st === 'pending' ? 'ожидает' : 'живо'}
                                </td>
                              </tr>
                            )
                          })
                        })()}
                      </tbody>
                    </table>
                  </div>
                )}
                <div className="text-[11px]" style={{ color: C.muted }}>
                  «Мёртвое» (красным): once с dueAt в прошлом и pending; recur с fireCount=0 спустя
                  3×periodMs от старта или lastFiredAt старше 3×period; cron-expr без единого
                  запуска спустя 24 ч.
                </div>
              </div>
            ) : null}
          </Card>
        </>
      )}
    </div>
  )
}
