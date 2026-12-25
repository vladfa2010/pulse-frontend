/**
 * TZ-287 — «Активность за год» на странице тега: годовая сетка в стиле GitHub
 * (мокап v22 1:1). Данные — готовый эндпоинт GET /api/news_heatmap
 * (?scope=tag&scale=year&tag_id=, maybeAuth — гостю виден, кэш per-user на
 * эндпоинте, ручной кэш не нужен). Блок НЕ зависит от маппинга инструмента —
 * только от новостей тега; пустой тег → блок не рендерится совсем.
 * Панель дня — независимая от блока «Активность · 90 дней» (TZ-283), тот же
 * контракт /articles?date= и строк «Истории».
 */

import { useEffect, useMemo, useState } from 'react'
import { X } from 'lucide-react'
import { api } from '@/lib/api'
import YearGrid from '@/components/heatmap/YearGrid'
import type { HeatmapCell, YearPayload } from '@/components/heatmap/types'

// 5-градационная cyan-шкала частоты (heatColors LV) — для легенды «меньше → больше»
const LEGEND_SCALE = [
  'rgba(255,255,255,.045)',
  'rgba(0,212,255,.18)',
  'rgba(0,212,255,.38)',
  'rgba(0,212,255,.65)',
  '#00D4FF',
]

interface DayArticle {
  id: string
  title: string
  slug: string | null
  source: string | null
  url: string | null
  published_at: string
  sentiment_score: number | null
}

interface Props {
  tagId: string
  tagName: string
  onOpenArticle: (article: DayArticle) => void
}

/** Сегодня в МСК (эндпоинт отдаёт дни в MSK — рамка должна совпадать). */
function todayMsk(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
}

export default function TagYearActivityBlock({ tagId, tagName, onOpenArticle }: Props) {
  const [payload, setPayload] = useState<YearPayload | null>(null)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [articles, setArticles] = useState<DayArticle[]>([])
  const [articlesLoading, setArticlesLoading] = useState(false)

  useEffect(() => {
    let cancelled = false
    setPayload(null)
    setSelectedDate(null)
    api.get(`/news_heatmap?scope=tag&scale=year&tag_id=${encodeURIComponent(tagId)}`)
      .then((data: YearPayload) => { if (!cancelled) setPayload(data) })
      .catch((err) => console.error('[TagYearActivity] heatmap load error:', err))
    return () => { cancelled = true }
  }, [tagId])

  // Панель дня — эффект по selectedDate (тогл через функциональный setState,
  // паттерн TagActivityBlock TZ-283)
  useEffect(() => {
    if (!selectedDate) {
      setArticles([])
      return
    }
    let cancelled = false
    setArticlesLoading(true)
    api.get(`/news/tags/${encodeURIComponent(tagId)}/articles?date=${selectedDate}`)
      .then((data: any) => { if (!cancelled) setArticles(data.articles || []) })
      .catch((err) => console.error('[TagYearActivity] articles error:', err))
      .finally(() => { if (!cancelled) setArticlesLoading(false) })
    return () => { cancelled = true }
  }, [selectedDate, tagId])

  const total = useMemo(
    () => (payload?.cells || []).reduce((sum, c) => sum + (c.stories || 0), 0),
    [payload]
  )

  // Условие рендера (спека 1.2): пустой тег → блока нет совсем, без заглушок.
  // meta/cells гардиим — кривой ответ ≠ краш страницы тега.
  if (!payload || !payload.meta || payload.meta.empty || !payload.cells?.some((c: HeatmapCell) => c.stories > 0)) {
    return null
  }

  return (
    <div className="tf-section">
      {/* Шапка 1:1 мокапа v22 */}
      <div className="tf-act-head" style={{ margin: '0 2px 10px' }}>
        <span className="tf-act-ticker">{tagName}</span>
        <span className="tf-act-sub">
          столбец — неделя (пн–вс) · цвет — число новостей тега за день
        </span>
        <span className="tf-act-total">
          за 12 месяцев: <b>{total}</b> новостей
        </span>
      </div>

      <div className="tf-act" style={{ paddingBottom: 10 }}>
        <YearGrid
          cells={payload.cells}
          quantiles={payload.quantiles}
          overlay="freq"
          todayDate={todayMsk()}
          onSelectDate={(date) => setSelectedDate(prev => (prev === date ? null : date))}
        />

        {/* Легенда: шкала «меньше → больше» + рамка «сегодня» (мокап v22) */}
        <div className="flex items-center gap-2 flex-wrap" style={{ margin: '8px 2px 0' }}>
          <span className="text-[10px]" style={{ color: '#6B7280' }}>меньше</span>
          {LEGEND_SCALE.map((color, i) => (
            <span
              key={i}
              style={{ width: 10, height: 10, borderRadius: 2, backgroundColor: color }}
            />
          ))}
          <span className="text-[10px]" style={{ color: '#6B7280' }}>больше</span>
          <span className="text-[10px] inline-flex items-center gap-1.5" style={{ color: '#6B7280', marginLeft: 'auto' }}>
            <span style={{ width: 10, height: 10, borderRadius: 2, border: '1.5px solid #00D4FF', display: 'inline-block' }} />
            рамка — сегодня
          </span>
        </div>

        {/* Панель дня — под сеткой, строки как «История» (tf-hist-row) */}
        {selectedDate && (
          <div className="tf-act-panel">
            <div className="flex items-center justify-between mb-2">
              <span className="text-[12px] font-semibold" style={{ color: '#E5E7EB' }}>
                {(() => {
                  const [y, m, d] = selectedDate.split('-')
                  return `${d}.${m}.${y}`
                })()}
              </span>
              <button
                type="button"
                onClick={() => setSelectedDate(null)}
                className="p-1 rounded hover:bg-white/5"
                aria-label="Закрыть"
              >
                <X size={14} style={{ color: '#6B7280' }} />
              </button>
            </div>
            {articlesLoading ? (
              <p className="text-[12px]" style={{ color: '#6B7280' }}>Загрузка новостей…</p>
            ) : articles.length > 0 ? (
              articles.map(a => (
                <div
                  key={a.id}
                  className="tf-hist-row"
                  onClick={() => a.slug && onOpenArticle(a)}
                >
                  <span className="tf-hist-title">{a.title}</span>
                  <span className="tf-hist-meta">
                    <span>{a.source || '—'}</span>
                    <span>·</span>
                    <span>
                      {new Date(a.published_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                  </span>
                </div>
              ))
            ) : (
              <p className="text-[12px]" style={{ color: '#6B7280' }}>Нет новостей за этот день.</p>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
