/**
 * TZ-283 Задача 6.3 — график инструмента тега: карусель таймфреймов 5м/Д/М
 * (мокап v21 1:1). Данные — GET /api/market/tag-chart?tag_id&tf (кэш 5 мин,
 * stale в техокно Finam отдаёт бэкенд сам). 404 no_instrument — блок целиком
 * не рендерится (родитель не монтирует компонент).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import { api } from '@/lib/api'
import CandleChart from '@/components/CandleChart'
import FinamStatusBadge from '@/components/FinamStatusBadge'

interface TagChartPayload {
  ticker: string
  exchange: string
  tf: Tf
  times: string[]
  ohlc: number[][]
  volumes: number[]
  news_markers: { id: string; slug: string | null; title: string; source: string; published_at: string }[]
  price: { last: number | null; chg_pct: number | null }
}

type Tf = '5m' | 'd' | 'm'

const TF_ORDER: Tf[] = ['5m', 'd', 'm']
const TF_LABEL: Record<Tf, string> = {
  '5m': '5-минутные свечи · Finam · метки — новости тега',
  d: 'дневные свечи · Finam · метки — новости тега',
  m: 'месячные свечи · Finam · метки — новости тега',
}
// Мокап v21: «5 минут» / «День» / «Месяц»
const TF_TAG: Record<Tf, string> = { '5m': '5 минут', d: 'День', m: 'Месяц' }

export default function TagChartBlock({ tagId, tagName }: { tagId: string; tagName: string }) {
  const navigate = useNavigate()
  const [data, setData] = useState<Record<Tf, TagChartPayload | 'loading' | 'error' | 'nodata'>>({
    '5m': 'loading',
    d: 'loading',
    m: 'loading',
  })
  const carouselRef = useRef<HTMLDivElement>(null)
  const [activeSlide, setActiveSlide] = useState(0)

  useEffect(() => {
    let cancelled = false
    for (const tf of TF_ORDER) {
      api.get(`/market/tag-chart?tag_id=${encodeURIComponent(tagId)}&tf=${tf}`)
        .then((payload: TagChartPayload) => {
          if (cancelled) return
          const valid = payload && Array.isArray(payload.times)
          setData(prev => ({ ...prev, [tf]: valid ? (payload.times.length > 0 ? payload : 'nodata') : 'nodata' }))
        })
        .catch((err: any) => {
          if (cancelled) return
          const status = err?.status ?? err?.response?.status
          setData(prev => ({ ...prev, [tf]: status === 404 ? 'nodata' : 'error' }))
        })
    }
    return () => { cancelled = true }
  }, [tagId])

  // активная точка — по центру видимой области карусели
  useEffect(() => {
    const carousel = carouselRef.current
    if (!carousel) return
    const onScroll = () => {
      const center = carousel.scrollLeft + carousel.clientWidth / 2
      let best = 0
      let bestDist = Infinity
      Array.from(carousel.children).forEach((child, i) => {
        const el = child as HTMLElement
        const childCenter = el.offsetLeft + el.offsetWidth / 2
        const dist = Math.abs(childCenter - center)
        if (dist < bestDist) { bestDist = dist; best = i }
      })
      setActiveSlide(best)
    }
    carousel.addEventListener('scroll', onScroll, { passive: true })
    return () => carousel.removeEventListener('scroll', onScroll)
  }, [])

  const first = useMemo(() => {
    for (const tf of TF_ORDER) {
      const v = data[tf]
      if (v !== 'loading' && v !== 'error' && v !== 'nodata') return v
    }
    return null
  }, [data])

  const goTo = (i: number) => {
    const carousel = carouselRef.current
    const child = carousel?.children[i] as HTMLElement | undefined
    child?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
  }

  if (!first) {
    // все три ТФ упали с ошибкой провайдера (типично — техокно Finam):
    // показываем плашку техработ, а не пустоту (мокап/спека 6.4)
    const anyLoading = TF_ORDER.some(tf => data[tf] === 'loading')
    if (anyLoading) {
      return (
        <div className="tf-section">
          <div className="flex items-center justify-center py-12">
            <div className="w-6 h-6 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
          </div>
        </div>
      )
    }
    const allError = TF_ORDER.every(tf => data[tf] === 'error')
    if (allError) {
      return (
        <div className="tf-section">
          <div className="tf-note-line">
            <FinamStatusBadge finam={{ ok: true, ms: 0, error: 'maintenance' }} />
            <span>график инструмента временно недоступен</span>
          </div>
        </div>
      )
    }
    // 404 no_instrument / нет данных — блок целиком не рендерится (спека 6.4)
    return null
  }

  const chg = first.price.chg_pct
  const chgClass = chg !== null && chg >= 0 ? 'up' : 'dn'

  return (
    <div className="tf-section">
      <div className="tf-chart-head">
        {/* Мокап v21: акцент на тикере — «Нефть · **BNO**» */}
        <span className="tf-chart-title">
          {tagName} · <b>{first.ticker}</b>
        </span>
        <span className="tf-chart-sub">{TF_LABEL[TF_ORDER[activeSlide]]}</span>
        <span className="tf-chart-price">
          <span className="val">{first.price.last !== null ? first.price.last : '—'}</span>
          {chg !== null && (
            <span className={`chg ${chgClass}`}>
              {chg >= 0 ? '+' : ''}{chg}%
            </span>
          )}
        </span>
      </div>
      <div className="tf-carousel" ref={carouselRef}>
        {TF_ORDER.map((tf) => {
          const payload = data[tf]
          return (
            <div className="tf-slide" key={tf}>
              <span className="tf-tag">{TF_TAG[tf]}</span>
              {typeof payload === 'object' && payload !== null && (
                <div style={{ position: 'absolute', inset: 0 }}>
                  <CandleChart
                    times={payload.times}
                    ohlc={payload.ohlc}
                    volumes={payload.volumes}
                    marks={payload.news_markers
                      .filter(m => m.slug)
                      .map(m => ({ time: m.published_at, title: m.title, onClick: () => navigate(`/news/${m.slug}`) }))}
                  />
                </div>
              )}
              {(payload === 'error' || payload === 'nodata') && (
                <div className="flex items-center justify-center h-full text-[12px]" style={{ color: '#6B7280' }}>
                  {payload === 'error' ? 'Рынок временно недоступен (Finam)' : 'Нет данных за период'}
                </div>
              )}
            </div>
          )
        })}
      </div>
      <div className="tf-dots">
        {TF_ORDER.map((tf, i) => (
          <button
            key={tf}
            type="button"
            aria-label={TF_TAG[tf]}
            className={`tf-dot${i === activeSlide ? ' active' : ''}`}
            onClick={() => goTo(i)}
          />
        ))}
      </div>
    </div>
  )
}
