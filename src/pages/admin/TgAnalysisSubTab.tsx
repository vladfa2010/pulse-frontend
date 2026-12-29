import { useCallback, useEffect, useState } from 'react'
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  CartesianGrid,
  Legend,
} from 'recharts'
import { RefreshCw, Play } from 'lucide-react'
import { adminApi } from '@/lib/api'

// ─── ТЗ-185: подвкладка «Аналитика» вкладки «TG-каналы» ─────────────────────
// Сводка LLM-классификации постов (тип/сентимент/темы): посты по типам
// (все 7), гистограмма сентимента по каналам, топ-20 тем за период +
// кнопка «Проанализировать историю» (ручной backfill по каналу) с
// подтверждением, показывающим posts_pending и оценку LLM-вызовов.
// API: GET /api/admin/tg-analysis/stats?days=, POST /api/admin/tg-analysis/backfill.

const POST_TYPE_LABELS: Record<string, string> = {
  forecast: 'Прогноз',
  forecast_conditional: 'Усл. прогноз',
  trade: 'Сделка',
  review: 'Обзор',
  opinion: 'Мнение',
  news: 'Новость',
  noise: 'Шум',
}

const POST_TYPE_COLORS: Record<string, string> = {
  forecast: '#00D4FF',
  forecast_conditional: '#22D3EE',
  trade: '#34D399',
  review: '#A78BFA',
  opinion: '#F59E0B',
  news: '#9CA3AF',
  noise: '#4B5563',
}

interface ChannelSentiment {
  id: string
  title: string
  positive: number
  negative: number
  neutral: number
  pending: number
}

interface Stats {
  days: number
  total_analyzed: number
  pending: number
  llm_error: number
  by_type: Record<string, number>
  channels: ChannelSentiment[]
  top_topics: { topic: string; count: number }[]
}

const CARD_STYLE = { backgroundColor: '#0a0a0a', border: '1px solid #1a1a1a', borderRadius: 12 } as const

export default function TgAnalysisSubTab() {
  const [stats, setStats] = useState<Stats | null>(null)
  const [days, setDays] = useState(7)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const [confirmChannel, setConfirmChannel] = useState<ChannelSentiment | null>(null)
  const [starting, setStarting] = useState(false)
  const [startMessage, setStartMessage] = useState<{ ok: boolean; text: string } | null>(null)

  // ТЗ-188: админ-пересборка саммари дня ленты экспертов
  const [rebuilding, setRebuilding] = useState(false)
  const [rebuildMessage, setRebuildMessage] = useState<{ ok: boolean; text: string } | null>(null)

  const rebuildSummary = async () => {
    if (rebuilding) return
    setRebuilding(true)
    setRebuildMessage(null)
    try {
      await adminApi.post('/api/admin/hub/summary-daily/rebuild', {})
      setRebuildMessage({ ok: true, text: 'Саммари за сегодня пересобирается в фоне — обновите страницу через минуту' })
    } catch (err: any) {
      setRebuildMessage({ ok: false, text: err?.message || 'Не удалось запустить пересборку' })
    } finally {
      setRebuilding(false)
    }
  }

  const load = useCallback(async () => {
    setLoading(true)
    setError(null)
    try {
      const data = await adminApi.get(`/api/admin/tg-analysis/stats?days=${days}`)
      setStats(data)
    } catch (err: any) {
      console.error('TgAnalysis stats load error:', err)
      setError(err?.message || 'Не удалось загрузить статистику')
    } finally {
      setLoading(false)
    }
  }, [days])

  useEffect(() => { load() }, [load])

  const startBackfill = async () => {
    if (!confirmChannel || starting) return
    setStarting(true)
    setStartMessage(null)
    try {
      const r = await adminApi.post('/api/admin/tg-analysis/backfill', { channel_id: confirmChannel.id })
      setStartMessage({ ok: true, text: `Backfill запущен: ${r.posts_pending} постов, ≈${r.estimated_llm_calls} LLM-вызовов` })
      setConfirmChannel(null)
    } catch (err: any) {
      setStartMessage({
        ok: false,
        text: err?.status === 409 ? 'Backfill уже выполняется — дождитесь завершения' : (err?.message || 'Не удалось запустить backfill'),
      })
    } finally {
      setStarting(false)
    }
  }

  const typeRows = stats
    ? Object.entries(stats.by_type).map(([type, count]) => ({
        type,
        label: POST_TYPE_LABELS[type] || type,
        count,
        color: POST_TYPE_COLORS[type] || '#6B7280',
      })).sort((a, b) => b.count - a.count)
    : []

  const sentimentData = (stats?.channels || [])
    .filter((c) => c.positive + c.negative + c.neutral > 0)
    .map((c) => ({ name: c.title || c.id.slice(0, 8), positive: c.positive, neutral: c.neutral, negative: c.negative }))
    .sort((a, b) => (b.positive + b.neutral + b.negative) - (a.positive + a.neutral + a.negative))
    .slice(0, 15)

  const channelsWithPending = (stats?.channels || []).filter((c) => c.pending > 0)

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4 flex-wrap gap-2">
        <div>
          <h3 className="text-sm font-semibold" style={{ color: '#E5E7EB' }}>Аналитика постов (LLM)</h3>
          <p className="text-xs mt-0.5" style={{ color: '#6B7280' }}>
            {stats ? `Размечено: ${stats.total_analyzed} | Ожидает: ${stats.pending} | Ошибок LLM: ${stats.llm_error}` : 'Загрузка...'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <select
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
            className="px-2 py-1.5 rounded-lg text-xs outline-none"
            style={{ backgroundColor: '#111111', border: '1px solid #222222', color: '#9CA3AF' }}
          >
            {[7, 14, 30, 90].map((d) => (
              <option key={d} value={d} style={{ backgroundColor: '#111111' }}>за {d} дн.</option>
            ))}
          </select>
          <button
            onClick={load}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors"
            style={{ backgroundColor: '#161616', border: '1px solid #222222', color: '#9CA3AF' }}
          >
            <RefreshCw size={12} /> Обновить
          </button>
        </div>
      </div>

      {startMessage && (
        <p className="text-xs mb-3" style={{ color: startMessage.ok ? '#34D399' : '#EF4444' }}>{startMessage.text}</p>
      )}

      {loading && !stats ? (
        <div className="text-center py-12 text-sm" style={{ color: '#6B7280' }}>Загрузка...</div>
      ) : error ? (
        <div className="text-center py-12 text-sm" style={{ color: '#EF4444' }}>
          {error}
          <button onClick={load} className="block mx-auto mt-2 text-xs underline" style={{ color: '#9CA3AF' }}>Повторить</button>
        </div>
      ) : stats && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {/* Сводка по типам (все 7) */}
          <div className="p-4" style={CARD_STYLE}>
            <h4 className="text-xs font-medium mb-3" style={{ color: '#9CA3AF' }}>Посты по типам</h4>
            <div className="space-y-2">
              {typeRows.map((r) => {
                const max = Math.max(1, ...typeRows.map((x) => x.count))
                return (
                  <div key={r.type} className="flex items-center gap-2">
                    <span className="text-xs w-28 shrink-0" style={{ color: '#9CA3AF' }}>{r.label}</span>
                    <div className="flex-1 h-4 rounded-sm overflow-hidden" style={{ backgroundColor: '#111111' }}>
                      <div className="h-full rounded-sm" style={{ width: `${(r.count / max) * 100}%`, backgroundColor: r.color }} />
                    </div>
                    <span className="text-xs w-10 text-right shrink-0" style={{ color: '#E5E7EB' }}>{r.count}</span>
                  </div>
                )
              })}
            </div>
          </div>

          {/* Топ-20 тем */}
          <div className="p-4" style={CARD_STYLE}>
            <h4 className="text-xs font-medium mb-3" style={{ color: '#9CA3AF' }}>Топ тем за период</h4>
            {stats.top_topics.length === 0 ? (
              <p className="text-xs py-6 text-center" style={{ color: '#6B7280' }}>
                Тем пока нет — классификатор ещё не разметил посты.
              </p>
            ) : (
              <div className="flex flex-wrap gap-1.5">
                {stats.top_topics.slice(0, 20).map((t) => (
                  <span
                    key={t.topic}
                    className="text-xs px-2 py-1 rounded-full"
                    style={{ backgroundColor: 'rgba(0,212,255,0.08)', border: '1px solid #1a1a1a', color: '#9CA3AF' }}
                  >
                    {t.topic} <span style={{ color: '#00D4FF' }}>{t.count}</span>
                  </span>
                ))}
              </div>
            )}
          </div>

          {/* Гистограмма сентимента по каналам */}
          <div className="p-4 lg:col-span-2" style={CARD_STYLE}>
            <h4 className="text-xs font-medium mb-3" style={{ color: '#9CA3AF' }}>Сентимент по каналам</h4>
            {sentimentData.length === 0 ? (
              <p className="text-xs py-6 text-center" style={{ color: '#6B7280' }}>Нет размеченных постов за период.</p>
            ) : (
              <ResponsiveContainer width="100%" height={Math.max(180, sentimentData.length * 32)}>
                <BarChart data={sentimentData} layout="vertical" margin={{ left: 8, right: 16 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1a1a1a" horizontal={false} />
                  <XAxis type="number" tick={{ fill: '#6B7280', fontSize: 11 }} axisLine={{ stroke: '#1a1a1a' }} tickLine={false} />
                  <YAxis type="category" dataKey="name" width={160} tick={{ fill: '#9CA3AF', fontSize: 11 }} axisLine={{ stroke: '#1a1a1a' }} tickLine={false} />
                  <Tooltip
                    contentStyle={{ backgroundColor: '#111111', border: '1px solid #222222', borderRadius: 8, fontSize: 12 }}
                    labelStyle={{ color: '#E5E7EB' }}
                    itemStyle={{ fontSize: 12 }}
                  />
                  <Legend wrapperStyle={{ fontSize: 12 }} />
                  <Bar dataKey="positive" name="Позитив" stackId="s" fill="#34D399" />
                  <Bar dataKey="neutral" name="Нейтрально" stackId="s" fill="#6B7280" />
                  <Bar dataKey="negative" name="Негатив" stackId="s" fill="#F87171" />
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Backfill */}
          <div className="p-4 lg:col-span-2" style={CARD_STYLE}>
            <h4 className="text-xs font-medium mb-1" style={{ color: '#9CA3AF' }}>Проанализировать историю</h4>
            <p className="text-xs mb-3" style={{ color: '#6B7280' }}>
              Ручный backfill LLM-разметки по каналу (батчи по 20 постов, пауза 2 с между батчами).
              Идемпотентно: повторный запуск продолжит с места.
            </p>
            {channelsWithPending.length === 0 ? (
              <p className="text-xs py-3 text-center" style={{ color: '#34D399' }}>
                Все посты размечены — backfill не нужен.
              </p>
            ) : (
              <div className="flex flex-wrap gap-2">
                {channelsWithPending.map((c) => (
                  <button
                    key={c.id}
                    onClick={() => setConfirmChannel(c)}
                    className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors"
                    style={{ backgroundColor: '#161616', border: '1px solid #222222', color: '#9CA3AF' }}
                  >
                    <Play size={11} /> {c.title || c.id.slice(0, 8)}
                    <span style={{ color: '#00D4FF' }}>{c.pending}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* ТЗ-188: пересборка саммари дня ленты экспертов */}
          <div className="p-4 lg:col-span-2" style={CARD_STYLE}>
            <h4 className="text-xs font-medium mb-1" style={{ color: '#9CA3AF' }}>Саммари дня ленты экспертов</h4>
            <p className="text-xs mb-3" style={{ color: '#6B7280' }}>
              Пересборка LLM-саммари «что в фокусе» за сегодня (Europe/Moscow). Один вызов модели
              по постам дня; результат виден в GET /api/hub/summary-daily и в блоке саммари ленты.
            </p>
            <button
              onClick={rebuildSummary}
              disabled={rebuilding}
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors disabled:opacity-50"
              style={{ backgroundColor: '#161616', border: '1px solid #222222', color: '#9CA3AF' }}
            >
              <RefreshCw size={11} /> {rebuilding ? 'Пересобираю...' : 'Пересобрать саммари за сегодня'}
            </button>
            {rebuildMessage && (
              <p className="text-xs mt-2" style={{ color: rebuildMessage.ok ? '#34D399' : '#EF4444' }}>
                {rebuildMessage.text}
              </p>
            )}
          </div>
        </div>
      )}

      {/* Подтверждение backfill с оценкой объёма */}
      {confirmChannel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}
          onClick={() => !starting && setConfirmChannel(null)}
        >
          <div className="w-full max-w-sm p-4" style={CARD_STYLE} onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-semibold" style={{ color: '#E5E7EB' }}>Проанализировать историю?</h3>
            <p className="text-xs mt-1.5" style={{ color: '#6B7280' }}>
              Канал «{confirmChannel.title || confirmChannel.id}»: ожидают разметки{' '}
              <span style={{ color: '#E5E7EB' }}>{confirmChannel.pending}</span> постов — оценка{' '}
              <span style={{ color: '#E5E7EB' }}>≈{Math.ceil(confirmChannel.pending / 20)}</span> LLM-вызовов.
              Backfill запустится в фоне, канал размечается батчами.
            </p>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setConfirmChannel(null)}
                disabled={starting}
                className="px-3 py-1.5 rounded-lg text-xs transition-colors"
                style={{ backgroundColor: '#161616', border: '1px solid #222222', color: '#9CA3AF' }}
              >
                Отмена
              </button>
              <button
                onClick={startBackfill}
                disabled={starting}
                className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                style={{ backgroundColor: '#00D4FF', color: '#060606' }}
              >
                {starting ? 'Запускаю...' : 'Запустить'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
