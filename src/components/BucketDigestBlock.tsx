/**
 * =============================================================================
 * PULSE — Блок «Пока вас не было» под каруселью непрочитанных (ТЗ-230)
 * =============================================================================
 *
 * Отдельный блок с корешком «Вчера» и табами окон (Утро/День/Вечер/Ночь).
 * Контент активного таба рендерится сразу под строкой выбора.
 * Источник данных — тот же кэш ['unreadNews'], что у UnreadNewsCarousel.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query'
import { Moon, Sunrise, Sun, Sunset, Archive, Flame, ChevronDown, ChevronUp, Check, Loader2 } from 'lucide-react'
import { api } from '@/lib/api'
import { fetchUnreadNews } from '@/lib/unreadNews'
import type { BucketPayload, BucketTopNews } from '@/types/news'

const PERIOD_ORDER = ['older', 'morning', 'day', 'evening', 'night']

const PERIOD_META: Record<
  string,
  { icon: typeof Moon; label: string; bg: string; border: string; color: string }
> = {
  night: { icon: Moon, label: 'Ночь', bg: 'rgba(107,114,128,.1)', border: 'rgba(107,114,128,.2)', color: '#6B7280' },
  morning: { icon: Sunrise, label: 'Утро', bg: 'rgba(245,158,11,.1)', border: 'rgba(245,158,11,.2)', color: '#F59E0B' },
  day: { icon: Sun, label: 'День', bg: 'rgba(0,212,255,.08)', border: 'rgba(0,212,255,.2)', color: '#00D4FF' },
  evening: { icon: Sunset, label: 'Вечер', bg: 'rgba(167,139,250,.1)', border: 'rgba(167,139,250,.2)', color: '#A78BFA' },
  older: { icon: Archive, label: 'Вчера', bg: 'rgba(255,255,255,.04)', border: 'rgba(255,255,255,.08)', color: '#9CA3AF' },
}

function sortBuckets(buckets: BucketPayload[]): BucketPayload[] {
  return [...buckets].sort((a, b) => PERIOD_ORDER.indexOf(a.key) - PERIOD_ORDER.indexOf(b.key))
}

function freshestKey(buckets: BucketPayload[]): string | null {
  if (buckets.length === 0) return null
  return buckets.reduce((max, b) =>
    new Date(b.range_end).getTime() > new Date(max.range_end).getTime() ? b : max,
  ).key
}

function fmtTime(iso: string): string {
  const d = new Date(iso)
  return d.toLocaleString('ru-RU', {
    timeZone: 'Europe/Moscow',
    day: '2-digit',
    month: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
  })
}

function fmtRange(startIso: string, endIso: string): string {
  return `${fmtTime(startIso)} — ${fmtTime(endIso)}`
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
    () => buckets.find((b) => b.key === activeKey) || sorted[0] || null,
    [buckets, sorted, activeKey],
  )

  // Инициализация и автопереключение при исчезновении активного таба
  useEffect(() => {
    if (sorted.length === 0) {
      setActiveKey(null)
      return
    }
    if (activeKey && buckets.some((b) => b.key === activeKey)) return
    setActiveKey(freshestKey(sorted))
  }, [sorted, buckets, activeKey])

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
    <div ref={blockRef} className="max-w-[1280px] mx-auto px-4 sm:px-6">
      <div
        className="flex gap-3 overflow-x-auto pb-3 scrollbar-thin"
        style={{ scrollbarWidth: 'thin' }}
      >
        {sorted.map((bucket) => (
          <TabButton
            key={bucket.key}
            bucket={bucket}
            active={activeKey === bucket.key}
            onClick={() => setActiveKey(bucket.key)}
          />
        ))}
      </div>
      {activeBucket && (
        <BucketContent bucket={activeBucket} onMarkRead={onMarkBucketRead} />
      )}
    </div>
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
  const meta = PERIOD_META[bucket.key] || PERIOD_META.day
  const Icon = meta.icon
  const narrow = bucket.key === 'older'

  return (
    <button
      type="button"
      onClick={onClick}
      className={`liquid-glass flex-shrink-0 flex items-center gap-2.5 text-left transition-all ${active ? 'ring-[1.5px] ring-[rgba(0,212,255,.5)]' : 'hover:brightness-110'}`}
      style={{
        width: narrow ? 113 : 'auto',
        minWidth: narrow ? 113 : 140,
        borderRadius: 12,
        padding: '12px 14px',
        background: meta.bg,
        border: `1px solid ${meta.border}`,
      }}
    >
      <span
        className="flex items-center justify-center"
        style={{
          width: 32,
          height: 32,
          borderRadius: 9,
          background: active ? 'rgba(0,212,255,.12)' : 'rgba(255,255,255,.04)',
          border: `1px solid ${active ? 'rgba(0,212,255,.25)' : meta.border}`,
          flexShrink: 0,
        }}
      >
        <Icon size={16} style={{ color: active ? '#00D4FF' : meta.color }} />
      </span>
      <div className="min-w-0">
        <div
          className="font-semibold truncate"
          style={{ fontSize: 14, letterSpacing: '.03em', color: '#FFFFFF', lineHeight: 1.2 }}
        >
          {meta.label}
        </div>
        <div className="text-muted truncate" style={{ fontSize: 11, lineHeight: 1.3 }}>
          {bucket.count} новостей
        </div>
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
      if (item.slug) navigate(`/news/${item.slug}`, { state: { background: location } })
      api.post(`/news/${item.id}/read`, {}).catch(() => {})
      queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
      queryClient.invalidateQueries({ queryKey: ['historyNews'] })
      queryClient.invalidateQueries({ queryKey: ['unreadNewsCount'] })
    },
    [location, navigate, queryClient],
  )

  const topNews = useMemo(() => sortTopNews(bucket.top_news), [bucket.top_news])
  const meta = PERIOD_META[bucket.key] || PERIOD_META.day

  return (
    <div
      className="liquid-glass mt-3"
      style={{
        borderRadius: 16,
        padding: '20px 22px',
        background: 'rgba(255,255,255,.02)',
        border: '1px solid rgba(255,255,255,.08)',
      }}
    >
      {/* Шапка */}
      <div className="flex items-start justify-between gap-4 mb-3">
        <div>
          <div className="font-semibold" style={{ fontSize: 22, letterSpacing: '.05em' }}>
            {meta.label}
          </div>
          <div className="text-muted" style={{ fontSize: 12 }}>
            {bucket.range_start
              ? fmtRange(bucket.range_start, bucket.range_end)
              : `до ${fmtTime(bucket.range_end)} · ${bucket.count} новостей`}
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
        <p className="text-secondary" style={{ fontSize: 13, lineHeight: 1.6, maxWidth: '95ch', whiteSpace: 'pre-line' }}>
          {bucket.summary}
        </p>
      )}
      {!bucket.summary && bucket.top_news.length > 0 && (
        <p className="text-muted" style={{ fontSize: 13 }}>
          Саммари готовится — пока главное из окна:
        </p>
      )}

      {/* Топ новостей */}
      <ul className="flex flex-col gap-2 m-0 p-0 list-none mt-3">
        {topNews.map((n) => (
          <li key={n.id}>
            <button
              type="button"
              onClick={() => openArticle(n)}
              className="w-full flex items-center gap-2 text-left transition-colors"
              style={{ padding: '9px 12px', borderRadius: 9, background: 'rgba(255,255,255,.02)', border: '1px solid transparent' }}
              onMouseEnter={(e) => (e.currentTarget.style.borderColor = 'rgba(0,212,255,.3)')}
              onMouseLeave={(e) => (e.currentTarget.style.borderColor = 'transparent')}
            >
              <span className="flex-1 text-sm" style={{ color: '#E5E7EB' }}>{n.title}</span>
              {n.source && <span className="text-muted whitespace-nowrap" style={{ fontSize: 11 }}>{n.source}</span>}
              {n.cascade && (
                <span className="whitespace-nowrap font-semibold" style={{ fontSize: 11, color: '#F59E0B' }}>
                  ×{n.source_count ?? 1}
                </span>
              )}
              <span
                style={{
                  fontSize: 11,
                  color: n.sentiment === 'positive' ? '#34D399' : n.sentiment === 'negative' ? '#EF4444' : '#6B7280',
                }}
              >
                {n.sentiment === 'positive' ? '▲' : n.sentiment === 'negative' ? '▼' : '•'}
              </span>
            </button>
          </li>
        ))}
      </ul>

      {/* Развернуть все */}
      {expandAll && allArticles && (
        <div className="mt-3" style={{ maxHeight: 280, overflowY: 'auto', scrollbarWidth: 'thin' }}>
          <ul className="flex flex-col gap-2 m-0 p-0 list-none">
            {allArticles.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  onClick={() => openArticle(n)}
                  className="w-full flex items-center gap-2 text-left transition-colors"
                  style={{ padding: '9px 12px', borderRadius: 9, background: 'rgba(255,255,255,.02)', border: '1px solid transparent' }}
                  onMouseEnter={(e) => (e.currentTarget.style.borderColor = 'rgba(0,212,255,.3)')}
                  onMouseLeave={(e) => (e.currentTarget.style.borderColor = 'transparent')}
                >
                  <span className="flex-1 text-sm" style={{ color: '#E5E7EB' }}>{n.title}</span>
                  {n.source && <span className="text-muted whitespace-nowrap" style={{ fontSize: 11 }}>{n.source}</span>}
                  {n.cascade && (
                    <span className="whitespace-nowrap font-semibold" style={{ fontSize: 11, color: '#F59E0B' }}>
                      ×{n.source_count ?? 1}
                    </span>
                  )}
                  <span
                    style={{
                      fontSize: 11,
                      color: n.sentiment === 'positive' ? '#34D399' : n.sentiment === 'negative' ? '#EF4444' : '#6B7280',
                    }}
                  >
                    {n.sentiment === 'positive' ? '▲' : n.sentiment === 'negative' ? '▼' : '•'}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {allTotal != null && allTotal > allArticles.length && (
            <div className="text-muted mt-2" style={{ fontSize: 11 }}>
              Показано {allArticles.length} из {allTotal}
            </div>
          )}
          {allError && (
            <div className="text-muted mt-2" style={{ fontSize: 11, color: '#EF4444' }}>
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
          Отметить прочитанными ({bucket.count})
        </button>
        <span className="text-muted" style={{ fontSize: 11 }}>
          Новости бакета уйдут из непрочитанного, саммари останется доступным
        </span>
      </div>
    </div>
  )
}
