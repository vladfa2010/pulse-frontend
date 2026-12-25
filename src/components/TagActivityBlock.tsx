/**
 * TZ-283 Задача 5 (frontend) — «Активность по тегу · 90 дней» (мокап v21).
 * По образцу admin/TagMarketTimeline.tsx: ECharts динамический импорт (общий
 * чанк, main-бандл не растёт), двойной грид (свечи / столбцы новостей),
 * dataZoom, клик по столбцу → панель дня. Данные — публичные обёртки
 * /api/news/tags/:id/activity и /articles (auth). 404 no_instrument → блок не
 * рендерится (родитель); 503 → плашка техработ Finam.
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { X } from 'lucide-react'
import { api } from '@/lib/api'

interface ActivityPayload {
  ticker: string
  exchange: string
  days: number
  times: string[]
  ohlc: number[][]
  volumes: number[]
  news_daily: { day: string; count: number }[]
  total: number
}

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
  onOpenArticle: (article: { id: string; slug?: string | null; title?: string | null }) => void
}

function dayOf(iso: string): string {
  return iso.slice(0, 10)
}

export default function TagActivityBlock({ tagId, tagName, onOpenArticle }: Props) {
  const chartRef = useRef<HTMLDivElement>(null)
  const instanceRef = useRef<any>(null)
  const echartsRef = useRef<any>(null)
  const [chartReady, setChartReady] = useState(false)

  const [payload, setPayload] = useState<ActivityPayload | null>(null)
  const [error, setError] = useState<'no_instrument' | 'market_unavailable' | 'unknown' | null>(null)
  const [selectedDate, setSelectedDate] = useState<string | null>(null)
  const [articles, setArticles] = useState<DayArticle[]>([])
  const [articlesLoading, setArticlesLoading] = useState(false)

  // ─── данные активности ─────────────────────────────────────────────────
  useEffect(() => {
    let cancelled = false
    api.get(`/news/tags/${encodeURIComponent(tagId)}/activity?days=90`)
      .then((data: ActivityPayload) => { if (!cancelled) setPayload(data) })
      .catch((err: any) => {
        if (cancelled) return
        const status = err?.status ?? err?.response?.status
        setError(status === 404 ? 'no_instrument' : status === 503 ? 'market_unavailable' : 'unknown')
      })
    return () => { cancelled = true }
  }, [tagId])

  // ─── ECharts init ──────────────────────────────────────────────────────
  // deps: [payload] — canvas монтируется только когда данные пришли
  // (до этого ref=null и эффект выходит); повторный вход не случается,
  // т.к. payload не меняется после загрузки.
  useEffect(() => {
    if (!payload || !chartRef.current) return
    let disposed = false
    import('echarts').then((echarts) => {
      if (disposed || !chartRef.current) return
      echartsRef.current = echarts
      const instance = echarts.init(chartRef.current, 'dark')
      instanceRef.current = instance
      instance.on('click', (params: any) => {
        if (params?.componentType === 'series' && params?.seriesName === 'Новости' && typeof params?.name === 'string') {
          handleSelectDay(params.name)
        }
      })
      setChartReady(true)
      const onResize = () => instance.resize()
      window.addEventListener('resize', onResize)
    })
    return () => {
      disposed = true
      if (instanceRef.current) {
        instanceRef.current.dispose()
        instanceRef.current = null
      }
      setChartReady(false)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [payload])

  // ─── выборка дня (клик по столбцу; повторный клик — сворачивает) ────────
  const handleSelectDay = (date: string) => {
    if (selectedDate === date) {
      setSelectedDate(null)
      setArticles([])
      return
    }
    setSelectedDate(date)
    setArticles([])
    setArticlesLoading(true)
    api.get(`/news/tags/${encodeURIComponent(tagId)}/articles?date=${date}`)
      .then((data: any) => setArticles(data.articles || []))
      .catch((err) => console.error('[TagActivityBlock] articles error:', err))
      .finally(() => setArticlesLoading(false))
  }

  // ─── option ────────────────────────────────────────────────────────────
  const chartStats = useMemo(() => payload?.news_daily ?? [], [payload])
  const candles = useMemo(() => {
    if (!payload) return [] as { date: string; ohlc: number[] }[]
    return payload.times.map((t, i) => ({ date: dayOf(t), ohlc: payload.ohlc[i] }))
  }, [payload])

  useEffect(() => {
    if (!chartReady || !echartsRef.current || !instanceRef.current) return
    const chart = instanceRef.current
    const newsMap = new Map(chartStats.map(d => [d.day, d.count]))
    const candleMap = new Map(candles.map(c => [c.date, c.ohlc]))
    const axisDays = Array.from(new Set([...candleMap.keys(), ...newsMap.keys()])).sort()

    const candleData = axisDays.map(day => candleMap.get(day) ?? ('-' as any))
    const newsData = axisDays.map(day => newsMap.get(day) || 0)

    // акцентная рамка «текущая неделя» — последние 7 календарных дней
    const todayMsk = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date())
    const weekStart = (() => {
      const d = new Date(`${todayMsk}T00:00:00Z`)
      d.setUTCDate(d.getUTCDate() - 6)
      return d.toISOString().slice(0, 10)
    })()
    const lastDay = axisDays[axisDays.length - 1]
    const firstWeekDay = axisDays.find(d => d >= weekStart)

    const isMobile = window.matchMedia('(max-width: 640px)').matches

    chart.setOption({
      backgroundColor: 'transparent',
      tooltip: {
        trigger: 'axis',
        axisPointer: { type: 'cross' },
        backgroundColor: 'rgba(10,10,10,0.95)',
        borderColor: '#333',
        textStyle: { color: '#D1D5DB', fontSize: 11 },
      },
      grid: [
        { left: isMobile ? 30 : 48, right: 16, top: 24, height: '55%' },
        { left: isMobile ? 30 : 48, right: 16, top: '72%', height: '22%' },
      ],
      xAxis: [
        {
          type: 'category',
          data: axisDays,
          scale: true,
          boundaryGap: false,
          axisLine: { lineStyle: { color: '#333' } },
          axisLabel: { color: '#6B7280', fontSize: 10 },
          splitLine: { show: false },
        },
        {
          type: 'category',
          gridIndex: 1,
          data: axisDays,
          axisLine: { lineStyle: { color: '#333' } },
          axisLabel: { show: false },
          splitLine: { show: false },
        },
      ],
      yAxis: [
        {
          scale: true,
          axisLine: { lineStyle: { color: '#333' } },
          axisLabel: { show: !isMobile, color: '#6B7280', fontSize: 10 },
          splitLine: { lineStyle: { color: '#1a1a1a' } },
        },
        {
          scale: true,
          gridIndex: 1,
          splitNumber: 2,
          axisLabel: { show: false },
          axisLine: { show: false },
          axisTick: { show: false },
          splitLine: { show: false },
        },
      ],
      dataZoom: [
        { type: 'inside', xAxisIndex: [0, 1], start: 0, end: 100 },
        ...(isMobile
          ? []
          : [{ show: true, xAxisIndex: [0, 1], type: 'slider', bottom: 0, height: 16, borderColor: '#222', fillerColor: 'rgba(52,211,153,0.15)', handleStyle: { color: '#34D399' }, textStyle: { color: '#6B7280' } }]),
      ],
      series: [
        {
          name: 'MOEX',
          type: 'candlestick',
          data: candleData,
          itemStyle: {
            color: '#34D399',
            color0: '#EF4444',
            borderColor: '#34D399',
            borderColor0: '#EF4444',
          },
        },
        {
          name: 'Новости',
          type: 'bar',
          xAxisIndex: 1,
          yAxisIndex: 1,
          data: newsData,
          itemStyle: { color: 'rgba(96,165,250,0.7)', borderRadius: [2, 2, 0, 0] },
          markArea: firstWeekDay && lastDay && lastDay >= weekStart
            ? {
                silent: true,
                itemStyle: { color: 'rgba(0,212,255,0.05)', borderColor: 'rgba(0,212,255,0.25)', borderWidth: 1 },
                label: isMobile
                  ? { show: false }
                  : { show: true, position: 'insideTop' as const, color: 'rgba(0,212,255,0.8)', fontSize: 10, formatter: 'текущая неделя' },
                data: [[{ xAxis: firstWeekDay }, { xAxis: lastDay }]],
              }
            : undefined,
        },
      ],
    }, true)
  }, [candles, chartStats, chartReady])

  if (error === 'no_instrument') return null
  if (!payload && !error) {
    return (
      <div className="tf-section">
        <div className="flex items-center justify-center py-12">
          <div className="w-6 h-6 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
        </div>
      </div>
    )
  }

  return (
    <div className="tf-section">
      <div className="tf-act">
        <div className="tf-act-head">
          <span className="tf-act-ticker">{payload?.ticker}</span>
          <span className="tf-act-sub">
            свечи — Finam · столбцы — новости тега «{tagName}»
          </span>
          {payload && (
            <span className="tf-act-total">за {payload.days} дней: <b>{payload.total}</b> новостей</span>
          )}
        </div>
        {error === 'market_unavailable' ? (
          <div className="tf-note-line">Рыночные данные Finam временно недоступны (техработы до 06:15 МСК)</div>
        ) : (
          <>
            <div ref={chartRef} className="tf-act-canvas" />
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
                    onClick={() => { setSelectedDate(null); setArticles([]) }}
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
                      onClick={() => a.slug && onOpenArticle({ id: a.id, slug: a.slug, title: a.title })}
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
          </>
        )}
      </div>
    </div>
  )
}
