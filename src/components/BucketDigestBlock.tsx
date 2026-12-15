/**
 * =============================================================================
 * PULSE — Блок «Пока вас не было» под каруселью непрочитанных (ТЗ-230 / ТЗ-231)
 * =============================================================================
 *
 * Отдельный блок с корешком «Вчера» и табами окон (Утро/День/Вечер/Ночь).
 * Контент активного таба рендерится сразу под строкой выбора.
 * Источник данных — тот же кэш ['unreadNews'], что у UnreadNewsCarousel.
 */

import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { Archive, Check, ChevronDown, ChevronUp, Flame, Loader2, Moon, Sun, Sunrise, Sunset } from 'lucide-react'
import { api } from '@/lib/api'
import { fetchUnreadNews } from '@/lib/unreadNews'
import type { BucketPayload, BucketTopNews } from '@/types/news'

const PERIOD_ORDER = ['older', 'morning', 'day', 'evening', 'night']

const PERIOD_LABEL: Record<string, string> = {
  night: 'Ночь',
  morning: 'Утро',
  day: 'День',
  evening: 'Вечер',
  older: 'Вчера',
}

const PERIOD_ICON: Record<string, typeof Moon> = {
  night: Moon,
  morning: Sunrise,
  day: Sun,
  evening: Sunset,
  older: Archive,
}

const PERIOD_GRADIENT: Record<string, { from: string; to: string }> = {
  night: { from: '#C4B5FD', to: '#7C3AED' },
  morning: { from: '#FCD34D', to: '#F59E0B' },
  day: { from: '#7DD3FC', to: '#0EA5E9' },
  evening: { from: '#F9A8D4', to: '#EC4899' },
  older: { from: '#9CA3AF', to: '#4B5563' },
}

function sortBuckets(buckets: BucketPayload[]): BucketPayload[] {
  return [...buckets].sort((a, b) => PERIOD_ORDER.indexOf(a.key) - PERIOD_ORDER.indexOf(b.key))
}

function fmtHM(iso: string, endOfRange = false): string {
  return new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: endOfRange ? 'h24' : 'h23',
  }).format(new Date(iso))
}

function mskDateKey(iso: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Moscow' }).format(
    typeof iso === 'string' ? new Date(iso) : iso,
  )
}

function dayLabel(iso: string): 'сегодня' | 'вчера' {
  return mskDateKey(iso) === mskDateKey(new Date()) ? 'сегодня' : 'вчера'
}

export function fmtRange(startIso: string, endIso: string): string {
  return `${fmtHM(startIso)} – ${fmtHM(endIso, true)} · ${dayLabel(startIso)}`
}

export function fmtDateTime(iso: string): string {
  const parts = new Intl.DateTimeFormat('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).formatToParts(new Date(iso))
  const part = (type: string) => parts.find((p) => p.type === type)?.value ?? ''
  return `${part('day')}.${part('month')}.${part('year')}, ${fmtHM(iso)}`
}

function sortTopNews(list: BucketTopNews[]): BucketTopNews[] {
  return [...list].sort((a, b) => (b.cascade ? 1 : 0) - (a.cascade ? 1 : 0))
}

interface Props {
  doneBucketKeys: Set<string>
  onMarkBucketRead: (key: string) => Promise<void>
}

export default function BucketDigestBlock({ doneBucketKeys, onMarkBucketRead }: Props) {
  const { data, isLoading } = useInfiniteQuery({
    queryKey: ['unreadNews'],
    queryFn: fetchUnreadNews,
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
    staleTime: 2 * 60 * 1000,
    refetchInterval: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  })

  const location = useLocation()
  const navigate = useNavigate()
  const blockRef = useRef<HTMLDivElement>(null)

  const allBuckets = useMemo(() => data?.pages[0]?.buckets || [], [data])
  const buckets = useMemo(
    () => allBuckets.filter((b) => !doneBucketKeys.has(b.key)),
    [allBuckets, doneBucketKeys],
  )
  const sorted = useMemo(() => sortBuckets(buckets), [buckets])

  const [activeKey, setActiveKey] = useState<string | null>(null)
  const activeBucket = useMemo(
    () => buckets.find((b) => b.key === activeKey) || null,
    [buckets, activeKey],
  )

  // Если активный таб исчез (например, пометили прочитанным), закрываем контент
  useEffect(() => {
    if (sorted.length === 0) {
      setActiveKey(null)
      return
    }
    if (activeKey && !buckets.some((b) => b.key === activeKey)) {
      setActiveKey(null)
    }
  }, [sorted, buckets, activeKey])

  const toggleTab = useCallback((key: string) => {
    setActiveKey((prev) => (prev === key ? null : key))
  }, [])

  // Deep link /?bucket=<key>
  const bucketParam = useMemo(() => {
    try {
      return new URLSearchParams(location.search).get('bucket')
    } catch {
      return null
    }
  }, [location.search])

  useEffect(() => {
    if (!bucketParam) return
    if (isLoading || data === undefined) return
    const match = allBuckets.find((b) => b.key === bucketParam)
    if (!match) {
      navigate(window.location.pathname, { replace: true })
      return
    }
    setActiveKey(match.key)
    navigate(window.location.pathname, { replace: true })
    requestAnimationFrame(() => {
      blockRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    })
  }, [bucketParam, isLoading, data, allBuckets, navigate])

  if (isLoading) return null
  if (sorted.length === 0) return null

  return (
    <div ref={blockRef} className="max-w-[1200px] mx-auto px-6">
      <div
        className="flex gap-3 overflow-x-auto pt-1.5 pb-3 scrollbar-thin"
        style={{ scrollbarWidth: 'thin' }}
      >
        {sorted.map((bucket) => (
          <TabButton
            key={bucket.key}
            bucket={bucket}
            active={activeKey === bucket.key}
            onClick={() => toggleTab(bucket.key)}
          />
        ))}
      </div>
      {activeBucket && (
        <BucketContent bucket={activeBucket} onMarkRead={onMarkBucketRead} />
      )}
    </div>
  )
}

function PeriodIcon({ period, size = 24 }: { period: string; size?: number }) {
  const rawId = useId()
  const gradId = useMemo(() => `${rawId.replace(/:/g, '_')}-${period}-grad`, [rawId, period])
  const Icon = PERIOD_ICON[period] || PERIOD_ICON.day
  const grad = PERIOD_GRADIENT[period] || PERIOD_GRADIENT.day

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      style={{ filter: 'drop-shadow(0 0 6px rgba(255,255,255,.15))' }}
    >
      <defs>
        <linearGradient id={gradId} x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor={grad.from} />
          <stop offset="100%" stopColor={grad.to} />
        </linearGradient>
      </defs>
      <Icon size={size} stroke={`url(#${gradId})`} strokeWidth={1.8} />
    </svg>
  )
}

function TabButton({
  bucket,
  active,
  onClick,
}: {
  bucket: BucketPayload
  active: boolean
  onClick: () => void
}) {
  const label = PERIOD_LABEL[bucket.key] || PERIOD_LABEL.day
  const isOlder = bucket.key === 'older'

  if (isOlder) {
    return (
      <button
        type="button"
        onClick={onClick}
        className="liquid-glass flex-shrink-0 flex flex-col items-center justify-center text-center transition-all"
        style={{
          width: 113,
          minWidth: 113,
          minHeight: 64,
          borderRadius: 12,
          padding: '10px 8px',
          outline: active ? '1.5px solid rgba(0,212,255,.5)' : 'none',
        }}
      >
        <div
          className="font-semibold"
          style={{ fontSize: 14, letterSpacing: '.03em', color: '#FFFFFF', lineHeight: 1.2 }}
        >
          {label}
        </div>
        <div className="text-text-muted" style={{ fontSize: 11, lineHeight: 1.3 }}>
          архив
        </div>
      </button>
    )
  }

  return (
    <button
      type="button"
      onClick={onClick}
      className="liquid-glass flex-shrink-0 flex items-center gap-3 text-left transition-all hover:brightness-110"
      style={{
        minWidth: 140,
        borderRadius: 12,
        padding: '12px 14px',
        outline: active ? '1.5px solid rgba(0,212,255,.5)' : 'none',
      }}
    >
      <PeriodIcon period={bucket.key} size={24} />
      <div className="min-w-0">
        <div
          className="font-semibold truncate"
          style={{ fontSize: 14, letterSpacing: '.03em', color: '#FFFFFF', lineHeight: 1.2 }}
        >
          {label}
        </div>
        <div className="text-text-muted truncate" style={{ fontSize: 11, lineHeight: 1.3 }}>
          {bucket.count} новостей
        </div>
      </div>
    </button>
  )
}

const SENTIMENT_STYLES: Record<
  string,
  {
    color: string
    bg: string
    border: string
    borderHover: string
  }
> = {
  positive: {
    color: '#34D399',
    bg: 'linear-gradient(180deg, rgba(52,211,153,.06) 0%, rgba(52,211,153,.02) 100%)',
    border: 'rgba(52,211,153,.15)',
    borderHover: 'rgba(52,211,153,.35)',
  },
  negative: {
    color: '#EF4444',
    bg: 'linear-gradient(180deg, rgba(239,68,68,.06) 0%, rgba(239,68,68,.02) 100%)',
    border: 'rgba(239,68,68,.15)',
    borderHover: 'rgba(239,68,68,.35)',
  },
  neutral: {
    color: '#9CA3AF',
    bg: 'linear-gradient(180deg, rgba(255,255,255,.03) 0%, rgba(255,255,255,.01) 100%)',
    border: 'rgba(255,255,255,.08)',
    borderHover: 'rgba(255,255,255,.20)',
  },
}

function NewsRow({
  n,
  onClick,
}: {
  n: BucketTopNews
  onClick: () => void
}) {
  const sentiment = n.sentiment === 'positive' || n.sentiment === 'negative' ? n.sentiment : 'neutral'
  const s = SENTIMENT_STYLES[sentiment]
  const [hover, setHover] = useState(false)

  return (
    <button
      type="button"
      onClick={onClick}
      className="w-full text-left transition-colors"
      style={{
        position: 'relative',
        borderRadius: 12,
        padding: '12px 14px',
        background: s.bg,
        border: `1px solid ${hover ? s.borderHover : s.border}`,
      }}
      onMouseEnter={() => setHover(true)}
      onMouseLeave={() => setHover(false)}
    >
      {/* top highlight */}
      <span
        style={{
          position: 'absolute',
          top: 0,
          left: 16,
          right: 16,
          height: 1,
          opacity: 0.6,
          background: `linear-gradient(90deg, transparent, ${s.color}, transparent)`,
          borderRadius: 9999,
        }}
      />
      {/* bottom glow */}
      {sentiment !== 'neutral' && (
        <span
          style={{
            position: 'absolute',
            bottom: 0,
            left: 8,
            right: 8,
            height: 2,
            borderRadius: 9999,
            opacity: hover ? 0.7 : 0.4,
            background: `linear-gradient(90deg, transparent, ${s.color}, transparent)`,
            transition: 'opacity 150ms',
          }}
        />
      )}

      <div className="flex items-center gap-2">
        <span
          className="flex-1 text-sm line-clamp-2"
          style={{ color: sentiment === 'neutral' ? '#E5E7EB' : s.color }}
        >
          {n.title}
        </span>
        {n.source && (
          <span
            className="whitespace-nowrap"
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: '#00D4FF',
              background: 'rgba(0,212,255,.1)',
              border: '1px solid rgba(0,212,255,.3)',
              borderRadius: 9999,
              padding: '2px 7px',
            }}
          >
            {n.source}
          </span>
        )}
        {n.cascade && (
          <span
            className="whitespace-nowrap"
            style={{
              fontSize: 10,
              fontWeight: 700,
              color: '#A78BFA',
              background: 'rgba(167,139,250,.12)',
              border: '1px solid rgba(167,139,250,.4)',
              borderRadius: 9999,
              padding: '2px 7px',
            }}
          >
            Каскад ×{n.source_count ?? 1}
          </span>
        )}
      </div>
    </button>
  )
}

function BucketContent({
  bucket,
  onMarkRead,
}: {
  bucket: BucketPayload
  onMarkRead: (key: string) => Promise<void>
}) {
  const location = useLocation()
  const navigate = useNavigate()
  const queryClient = useQueryClient()

  const [expandAll, setExpandAll] = useState(false)
  const [allArticles, setAllArticles] = useState<BucketTopNews[] | null>(null)
  const [allTotal, setAllTotal] = useState<number | null>(null)
  const [allLoading, setAllLoading] = useState(false)
  const [allError, setAllError] = useState(false)
  const [marking, setMarking] = useState(false)
  const [markDone, setMarkDone] = useState(false)
  const loadedKeyRef = useRef<string | null>(null)

  // Сброс локального состояния при смене бакета
  useEffect(() => {
    setExpandAll(false)
    setAllArticles(null)
    setAllTotal(null)
    setAllError(false)
    loadedKeyRef.current = null
    setMarking(false)
    setMarkDone(false)
  }, [bucket.key])

  const toggleExpandAll = useCallback(() => {
    if (expandAll) {
      setExpandAll(false)
      return
    }
    setExpandAll(true)
    if (loadedKeyRef.current === bucket.key) return
    setAllLoading(true)
    setAllError(false)
    api.get(`/news/buckets/${bucket.key}/articles`)
      .then((d: any) => {
        setAllArticles(sortTopNews(Array.isArray(d?.articles) ? d.articles : []))
        setAllTotal(typeof d?.total === 'number' ? d.total : null)
        loadedKeyRef.current = bucket.key
      })
      .catch(() => {
        setAllArticles([])
        setAllTotal(null)
        setAllError(true)
      })
      .finally(() => setAllLoading(false))
  }, [expandAll, bucket.key])

  const handleMarkRead = useCallback(() => {
    if (marking) return
    setMarking(true)
    onMarkRead(bucket.key)
      .then(() => {
        setMarking(false)
        setMarkDone(true)
        window.setTimeout(() => setMarkDone(false), 350)
      })
      .catch(() => setMarking(false))
  }, [marking, bucket.key, onMarkRead])

  const openArticle = useCallback(
    (item: { id: string; slug: string | null }) => {
      // ТЗ-274: fallback на id, пока slug не проставлен (раньше клик молча игнорировался)
      navigate(`/news/${item.slug || item.id}`, { state: { background: location } })
      api.post(`/news/${item.id}/read`, {}).catch(() => {})
      queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
      queryClient.invalidateQueries({ queryKey: ['historyNews'] })
      queryClient.invalidateQueries({ queryKey: ['unreadNewsCount'] })
      // ТЗ-260 Задача 7: бейджи облака тегов
      queryClient.invalidateQueries({ queryKey: ['tagUnreadCounts'] })
    },
    [location, navigate, queryClient],
  )

  const topNews = useMemo(() => sortTopNews(bucket.top_news), [bucket.top_news])
  const label = PERIOD_LABEL[bucket.key] || PERIOD_LABEL.day

  return (
    <div
      className="liquid-glass mt-3"
      style={{
        borderRadius: 16,
        padding: '20px 22px',
      }}
    >
      {/* Шапка */}
      <div className="flex items-start gap-3 mb-3">
        <div className="flex-shrink-0 pt-0.5">
          <PeriodIcon period={bucket.key} size={30} />
        </div>
        <div className="min-w-0">
          <div className="font-semibold" style={{ fontSize: 18, letterSpacing: '.03em', color: '#FFFFFF' }}>
            {label}
          </div>
          <div className="text-text-muted" style={{ fontSize: 12 }}>
            {bucket.range_start
              ? fmtRange(bucket.range_start, bucket.range_end)
              : `до ${fmtDateTime(bucket.range_end)} · ${bucket.count} новостей`}
          </div>
        </div>
      </div>

      {/* Виральные сюжеты */}
      {bucket.viral_stories > 0 && (
        <div className="flex items-center gap-1.5 mb-3" style={{ fontSize: 11, fontWeight: 600, color: '#F59E0B' }}>
          <Flame size={12} /> {bucket.viral_stories} виральных сюжетов (5+ источников) за период
        </div>
      )}

      {/* Саммари */}
      {bucket.summary && (
        <p className="text-text-secondary" style={{ fontSize: 13, lineHeight: 1.6, maxWidth: '95ch', whiteSpace: 'pre-line' }}>
          {bucket.summary}
        </p>
      )}
      {!bucket.summary && bucket.top_news.length > 0 && (
        <p className="text-text-muted" style={{ fontSize: 13 }}>
          Саммари готовится — пока главное из окна:
        </p>
      )}

      {/* Топ новостей */}
      <ul className="flex flex-col gap-2 m-0 p-0 list-none mt-3">
        {topNews.map((n) => (
          <li key={n.id}>
            <NewsRow n={n} onClick={() => openArticle(n)} />
          </li>
        ))}
      </ul>

      {/* Развернуть все */}
      {expandAll && allArticles && (
        <div className="mt-3" style={{ maxHeight: 280, overflowY: 'auto', scrollbarWidth: 'thin' }}>
          <ul className="flex flex-col gap-2 m-0 p-0 list-none">
            {allArticles.map((n) => (
              <li key={n.id}>
                <NewsRow n={n} onClick={() => openArticle(n)} />
              </li>
            ))}
          </ul>
          {allTotal != null && allTotal > allArticles.length && (
            <div className="text-text-muted mt-2" style={{ fontSize: 11 }}>
              Показано {allArticles.length} из {allTotal}
            </div>
          )}
          {allError && (
            <div className="text-text-muted mt-2" style={{ fontSize: 11, color: '#EF4444' }}>
              Не удалось загрузить список — сверните и разверните снова
            </div>
          )}
        </div>
      )}

      {/* Футер */}
      <div className="flex flex-wrap items-center gap-3 mt-4">
        <button
          type="button"
          onClick={toggleExpandAll}
          disabled={allLoading}
          className="flex items-center gap-1.5 rounded-full px-4 py-2.5 text-sm font-semibold transition-colors disabled:opacity-70"
          style={{ border: '1px solid rgba(255,255,255,.14)', color: '#9CA3AF', background: 'transparent' }}
        >
          {allLoading ? <Loader2 size={13} className="animate-spin" /> : expandAll ? <ChevronUp size={13} /> : <ChevronDown size={13} />}
          {expandAll ? 'Свернуть' : `Развернуть все${allTotal != null && allTotal > 0 ? ` (${allTotal})` : ''}`}
        </button>
        <button
          type="button"
          onClick={handleMarkRead}
          disabled={marking}
          className="flex items-center gap-1.5 rounded-full px-5 py-2.5 text-sm font-semibold transition-colors disabled:opacity-70"
          style={{
            border: `1px solid ${markDone ? 'rgba(52,211,153,.45)' : 'rgba(0,212,255,.45)'}`,
            color: markDone ? '#34D399' : '#00D4FF',
            background: 'transparent',
          }}
        >
          {marking && <Loader2 size={13} className="animate-spin" />}
          {markDone && <Check size={13} />}
          Отметить прочитанными
        </button>
        <span className="text-text-muted" style={{ fontSize: 11 }}>
          Новости бакета уйдут из непрочитанного, саммари останется доступным
        </span>
      </div>
    </div>
  )
}
