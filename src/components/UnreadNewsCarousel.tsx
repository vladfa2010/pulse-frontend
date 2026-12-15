/**
 * PULSE — Карусель "Это вы ещё не видели" с анимацией новых карточек (ТЗ-230)
 *
 * Только живые непрочитанные карточки. Бакеты "Пока вас не было" переехали
 * в отдельный BucketDigestBlock под этой каруселью.
 */

import { useCallback, useRef, useEffect, useState, useMemo } from 'react'
import { useLocation, useNavigate } from 'react-router'
import { api, API_BASE, getToken } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { CheckCircle2, CheckCheck, Loader2, ShieldCheck, ShieldAlert, ShieldOff, X } from 'lucide-react'
import { useNewsStream } from '@/hooks/useNewsStream'
import { useAmbientStyles } from '@/hooks/useAmbientStyles'
import { dedupById } from '@/lib/dedup'
import { fetchUnreadNews, type HistoryPage, type PendingFactCheck } from '@/lib/unreadNews'
import { verdictColor } from '@/lib/factCheckInput'
import NewsCard from './NewsCard'
import CascadeStackCard from './CascadeStackCard'
import NewsCarousel from './NewsCarousel'
import BorderGlow from './BorderGlow'
import { FactCheckDetailModal } from './factCheck/FactCheckDetailModal'
import type { NewsArticle } from '@/types/news'
import type { FactCheckListItem } from '@/types/factCheck'

async function markNewsAsRead(newsId: string): Promise<void> {
  await api.post(`/news/${newsId}/read`, {})
}

export default function UnreadNewsCarousel({
  onMarkAllRead,
}: {
  onMarkAllRead?: (keys: string[]) => Promise<void>
}) {
  const { portfolio, isLoading: isAuthLoading } = useAuth()
  const tagsMap = useMemo(() => new Map(portfolio.map((t: any) => [t.tag_id, t.tag_name])), [portfolio])
  const queryClient = useQueryClient()
  const location = useLocation()
  const navigate = useNavigate()
  const readSet = useRef<Set<string>>(new Set())
  const [fadingIds, setFadingIds] = useState<Set<string>>(new Set())
  const [markedIds, setMarkedIds] = useState<Set<string>>(new Set())
  const [isMarkingAll, setIsMarkingAll] = useState(false)
  const removalTimers = useRef<Map<string, number>>(new Map())

  const {
    data,
    isLoading,
    isFetchingNextPage,
    fetchNextPage,
    hasNextPage,
  } = useInfiniteQuery({
    queryKey: ['unreadNews'],
    queryFn: fetchUnreadNews,
    initialPageParam: 1,
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.page + 1 : undefined),
    staleTime: 2 * 60 * 1000,
    refetchInterval: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  })

  // Плоский дедуплицированный список всех загруженных страниц (ТЗ-177).
  // Именно он — источник истины для auto-read, snapshot'ов и рендера.
  const allArticles = useMemo(
    () => dedupById(data?.pages.flatMap((p) => p.articles) || []),
    [data]
  )

  // ТЗ-177: реальный счётчик непрочитанных для бейджа «Прочитать всё».
  // Ключ unreadNewsCount, а не unreadCount — последний занят UnreadCountContext
  // (SSE-бейдж вкладки), счётчики разные и независимые.
  const { data: unreadTotal } = useQuery({
    queryKey: ['unreadNewsCount'],
    queryFn: async () => {
      const data = await api.get('/news/unread-count')
      return data.count as number
    },
    refetchInterval: 2 * 60 * 1000,
    refetchOnWindowFocus: false,
  })

  // Отслеживаем новые статьи для анимации появления
  const articles = useNewsStream(allArticles)

  // ТЗ-230: бакеты больше не в треке карусели, но «Прочитать всё» должен
  // сообщить Home, что все бакеты помечены, чтобы блок под каруселью исчез.
  const buckets = useMemo(() => data?.pages[0]?.buckets || [], [data])

  // ─── ТЗ-271: плашки готовых проверок фактчека ───────────────────────────
  const dismissedFcRef = useRef<Set<string>>(new Set())
  const playedFcRef = useRef<Set<string>>(new Set())
  const firstPlateRef = useRef<HTMLDivElement | null>(null)
  const plateElsRef = useRef<Map<string, HTMLDivElement>>(new Map())
  const trackRef = useRef<HTMLDivElement>(null)
  const markAllBtnRef = useRef<HTMLButtonElement>(null)
  const sweepSeqRef = useRef(0)
  // Сигнал пробега привязан к ключу конкретной первой checked-плашки — при смене
  // первой плашки (напр. после закрытия failed) чужой сигнал не наследуется.
  const [sweepTarget, setSweepTarget] = useState<{ key: string; signal: number } | null>(null)
  const [reducedMotion, setReducedMotion] = useState(false)
  const [failedItem, setFailedItem] = useState<FactCheckListItem | null>(null)
  // Пока failed-модалка открыта (и 50 мс после закрытия на возврат TV-фокуса)
  // плашка остаётся в DOM, даже если фоновый рефетч после seen её уже не вернул.
  const [pinnedFailed, setPinnedFailed] = useState<PendingFactCheck | null>(null)
  const failedSeenFailedRef = useRef(false)

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)')
    setReducedMotion(mq.matches)
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches)
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  const factcheckPending = useMemo(() => {
    const raw = data?.pages[0]?.factcheck_pending || []
    const seenIds = new Set<string>()
    const list: PendingFactCheck[] = []
    for (const p of raw) {
      if (dismissedFcRef.current.has(p.news_id) || seenIds.has(p.news_id)) continue
      seenIds.add(p.news_id)
      list.push(p)
    }
    if (pinnedFailed && !dismissedFcRef.current.has(pinnedFailed.news_id) && !seenIds.has(pinnedFailed.news_id)) {
      list.unshift(pinnedFailed)
    }
    return list
  }, [data, pinnedFailed])

  const removePlateFromCache = useCallback((newsId: string) => {
    dismissedFcRef.current.add(newsId)
    queryClient.setQueryData(['unreadNews'], (old: { pages: HistoryPage[]; pageParams: number[] } | undefined) => {
      if (!old) return old
      return {
        ...old,
        pages: old.pages.map(p => ({
          ...p,
          factcheck_pending: (p.factcheck_pending || []).filter(fc => fc.news_id !== newsId),
        })),
      }
    })
  }, [queryClient])

  // Прямой fetch с keepalive: клик сразу ведёт на /news/:slug, штатный api.post
  // не поддерживает keepalive и мог бы оборваться при навигации.
  const markFactCheckSeenKeepalive = useCallback(async (newsId: string) => {
    const token = getToken()
    if (!token) return
    const res = await fetch(`${API_BASE}/news/${newsId}/fact-check/seen`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: '{}',
      keepalive: true,
    })
    if (!res.ok) throw new Error(`fact-check seen failed: ${res.status}`)
  }, [])

  const handleCheckedPlateClick = useCallback((fc: PendingFactCheck) => {
    if (dismissedFcRef.current.has(fc.news_id)) return
    // Прямой POST /read: markAsRead карусели имеет ранний return, если новости
    // нет в allArticles (напр. на стр. 2 или у юзера без тегов).
    api.post(`/news/${fc.news_id}/read`, {}).catch(() => {})
    removePlateFromCache(fc.news_id)
    // Новость под плашкой могла быть непрочитанной — уточняем счётчики одним запросом по клику.
    queryClient.invalidateQueries({ queryKey: ['unreadNewsCount'] })
    queryClient.invalidateQueries({ queryKey: ['tagUnreadCounts'] })
    markFactCheckSeenKeepalive(fc.news_id).catch(() => {
      dismissedFcRef.current.delete(fc.news_id)
      queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
    })
    navigate(`/news/${fc.slug ?? fc.news_id}`, { state: { background: location, scrollToFactCheck: true } })
  }, [location, navigate, queryClient, removePlateFromCache, markFactCheckSeenKeepalive])

  const handleFailedPlateClick = useCallback((fc: PendingFactCheck) => {
    if (pinnedFailed) return
    failedSeenFailedRef.current = false
    setPinnedFailed(fc)
    markFactCheckSeenKeepalive(fc.news_id).catch(() => {
      failedSeenFailedRef.current = true
    })
    setFailedItem({
      id: fc.news_id,
      kind: 'news',
      status: 'failed',
      title: fc.title,
      created_at: fc.ordered_at,
      result: null,
    })
  }, [pinnedFailed, markFactCheckSeenKeepalive])

  const handleFailedModalClose = useCallback(() => {
    const fc = pinnedFailed
    setFailedItem(null)
    if (!fc) return
    // Ждём unmount модалки и срабатывание useModalFocusTrap (возврат фокуса
    // на ещё живую плашку на Android TV), и только потом убираем плашку.
    window.setTimeout(() => {
      const plateEl = plateElsRef.current.get(fc.news_id)
      const active = document.activeElement
      // Если фокус вернулся на сгорающую плашку — передаём его соседнему элементу,
      // иначе после удаления DOM-узла фокус упал бы на <body> и D-pad прыгнул в шапку.
      if (plateEl && (active === plateEl || plateEl.contains(active))) {
        const section = trackRef.current?.closest('section')
        const nextPlate = Array.from(trackRef.current?.querySelectorAll<HTMLElement>('.fc-plate') ?? [])
          .find(el => el !== plateEl)
        const nextCard = trackRef.current?.querySelector<HTMLElement>('[data-news-id] .focusable')
        // Если сгорает последний элемент карусели, секция заменится на «Всё прочитано!»
        // и размонтируется — переносим фокус на следующий блок страницы (как D-pad Вниз).
        const outside = Array.from(document.querySelectorAll<HTMLElement>('.focusable'))
          .filter(el => !section?.contains(el) && el !== plateEl && !el.hasAttribute('disabled'))
        const afterSection = section
          ? outside.find(el => (section.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0)
          : undefined
        const target = nextPlate ?? nextCard ?? afterSection ?? outside[0] ?? markAllBtnRef.current
        target?.focus({ preventScroll: true })
      }
      if (failedSeenFailedRef.current) {
        dismissedFcRef.current.delete(fc.news_id)
        queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
      } else {
        removePlateFromCache(fc.news_id)
      }
      setPinnedFailed(null)
    }, 50)
  }, [pinnedFailed, queryClient, removePlateFromCache])

  // Автопробег — только у первой checked-плашки при входе во вьюпорт (≥60%), один раз.
  const firstPlate = factcheckPending[0]
  const firstPlateKey = firstPlate ? `${firstPlate.news_id}:${firstPlate.ordered_at}` : null
  const firstPlateChecked = firstPlate?.status === 'checked'
  useEffect(() => {
    const el = firstPlateRef.current
    if (!el || !firstPlateKey || !firstPlateChecked || reducedMotion || playedFcRef.current.has(firstPlateKey)) return
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
          io.disconnect()
          setSweepTarget({ key: firstPlateKey, signal: ++sweepSeqRef.current })
        }
      }
    }, { threshold: 0.6 })
    io.observe(el)
    return () => io.disconnect()
  }, [firstPlateKey, firstPlateChecked, reducedMotion])

  const handleFirstSweepStart = useCallback(() => {
    if (firstPlateKey) playedFcRef.current.add(firstPlateKey)
  }, [firstPlateKey])

  // Стабильные ambient-стили для карточек Carousel 1
  const ambientStyles = useAmbientStyles(articles)

  // ─── ОПТИМИСТИЧНОЕ ОБНОВЛЕНИЕ — карточка исчезает через 60 сек ──────
  const REMOVE_DELAY = 180_000 // 3 минуты перед удалением

  const markAsRead = useCallback((newsId: string) => {
    if (readSet.current.has(newsId)) return
    readSet.current.add(newsId)

    // Оптимистичный декремент счётчика (ТЗ-177): инвалидация на карточку запрещена —
    // auto-read стреляет на каждую карточку, полный пересчёт только при read-all.
    queryClient.setQueryData(['unreadNewsCount'], (old: number | undefined) =>
      old == null ? old : Math.max(0, old - 1)
    )

    const article = allArticles.find(a => a.id === newsId)
    if (!article) return

    // ТЗ-260 Задача 7: оптимистичный декремент бейджей облака по тегам
    // новости (полный refetch на карточку запрещён — паттерн ТЗ-177)
    queryClient.setQueryData(['tagUnreadCounts'], (old: Record<string, number> | undefined) => {
      if (!old) return old
      const next = { ...old }
      for (const t of (article as { matched_tags?: string[] }).matched_tags ?? []) {
        if (typeof next[t] === 'number') next[t] = Math.max(0, next[t] - 1)
      }
      return next
    })

    // Шаг 1: Помечаем как "будет удалена" — полупрозрачная + индикатор
    setMarkedIds(prev => new Set(prev).add(newsId))

    // Шаг 2: Через 60 сек — запускаем fade-out и удаляем
    const removeTimer = window.setTimeout(() => {
      // Fade-out анимация
      setFadingIds(prev => new Set(prev).add(newsId))

      // Удаляем из 1-й карусели после fade-out (1125ms)
      setTimeout(() => {
        // ТЗ-177: кэх страничный — фильтруем карточку в каждой загруженной странице
        queryClient.setQueryData(['unreadNews'], (old: { pages: HistoryPage[]; pageParams: number[] } | undefined) => {
          if (!old) return { pages: [], pageParams: [] }
          return {
            ...old,
            pages: old.pages.map(p => ({ ...p, articles: p.articles.filter(a => a.id !== newsId) })),
          }
        })
        setFadingIds(prev => {
          const next = new Set(prev)
          next.delete(newsId)
          return next
        })
        setMarkedIds(prev => {
          const next = new Set(prev)
          next.delete(newsId)
          return next
        })
      }, 1125)
    }, REMOVE_DELAY)

    removalTimers.current.set(newsId, removeTimer)

    // Шаг 3: Мгновенно добавляем во 2-ю карусель
    queryClient.setQueryData(['historyNews'], (old: { pages: HistoryPage[]; pageParams: number[] } | undefined) => {
      if (!old || !old.pages || old.pages.length === 0) {
        return {
          pages: [{ articles: [article], page: 1, hasMore: false }],
          pageParams: [1],
        }
      }
      const firstPage = old.pages[0]
      if (firstPage.articles.some(a => a.id === newsId)) return old
      return {
        ...old,
        pages: [
          { ...firstPage, articles: [article, ...firstPage.articles] },
          ...old.pages.slice(1),
        ],
      }
    })

    // Шаг 4: Отправляем на бэкенд
    markNewsAsRead(newsId).catch(() => {})
  }, [allArticles, queryClient])

  // Auto-read: 2s at 80%+ visibility
  const visibilityTimers = useRef<Map<string, number>>(new Map())
  const cardRefs = useRef<Map<string, HTMLDivElement>>(new Map())

  // Cleanup removal timers on unmount
  useEffect(() => {
    return () => {
      removalTimers.current.forEach(t => clearTimeout(t))
    }
  }, [])

  useEffect(() => {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach(entry => {
          const newsId = entry.target.getAttribute('data-news-id')
          if (!newsId) return
          if (entry.isIntersecting && entry.intersectionRatio >= 0.8) {
            if (!visibilityTimers.current.has(newsId)) {
              const timer = window.setTimeout(() => {
                markAsRead(newsId)
                visibilityTimers.current.delete(newsId)
              }, 2000)
              visibilityTimers.current.set(newsId, timer)
            }
          } else {
            const timer = visibilityTimers.current.get(newsId)
            if (timer) { clearTimeout(timer); visibilityTimers.current.delete(newsId) }
          }
        })
      },
      { threshold: [0, 0.5, 0.8, 1.0] }
    )
    cardRefs.current.forEach(el => observer.observe(el))
    return () => {
      observer.disconnect()
      visibilityTimers.current.forEach(t => clearTimeout(t))
    }
  }, [allArticles, markAsRead])

  // ТЗ-177: sentinel бесконечной догрузки — по образцу AllNewsCarousel
  const sentinelRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const sentinel = sentinelRef.current
    if (!sentinel || !hasNextPage) return

    // root — родительский скролл-контейнер карусели
    const root = sentinel.parentElement
    if (!root) return

    const observer = new IntersectionObserver(
      ([entry]) => {
        if (entry.isIntersecting && !isFetchingNextPage) {
          fetchNextPage()
        }
      },
      { root, threshold: 0, rootMargin: '0px 200px 0px 0px' }
    )

    observer.observe(sentinel)
    return () => observer.disconnect()
  }, [hasNextPage, isFetchingNextPage, fetchNextPage])

  const setCardRef = (id: string, el: HTMLDivElement | null) => {
    if (el) cardRefs.current.set(id, el)
    else cardRefs.current.delete(id)
  }

  const handleCardClick = useCallback((item: { id: string; data: NewsArticle }) => {
    // ТЗ-274: у свежей новости slug может ещё не проставиться — открываем по id
    navigate(`/news/${item.data.slug || item.data.id}`, { state: { background: location } })
    markAsRead(item.id)
  }, [markAsRead, navigate, location])

  const handleMarkRead = useCallback((e: React.MouseEvent, item: { id: string }) => {
    e.stopPropagation()
    markAsRead(item.id)
  }, [markAsRead])

  // ─── Прочитать всё — массовая отметка через POST /news/read-all ─────
  const CASCADE_STEP = 113
  const FADE_DURATION = 1125

  const markAllAsRead = useCallback(async () => {
    if (isMarkingAll || (allArticles.length === 0 && factcheckPending.length === 0)) return
    setIsMarkingAll(true)

    const snapshot = allArticles
    const fcSnapshot = factcheckPending
    let readAllFailed = false

    // ТЗ-271: плашки сгорают оптимистично сразу, без каскада и тостов
    fcSnapshot.forEach(p => dismissedFcRef.current.add(p.news_id))
    if (fcSnapshot.length > 0) {
      queryClient.setQueryData(['unreadNews'], (old: { pages: HistoryPage[]; pageParams: number[] } | undefined) => {
        if (!old) return old
        return { ...old, pages: old.pages.map(p => ({ ...p, factcheck_pending: [] })) }
      })
    }

    // 1. Гасим все таймеры — иначе removal-таймеры стрельнут во время каскада
    removalTimers.current.forEach(t => clearTimeout(t))
    removalTimers.current.clear()
    visibilityTimers.current.forEach(t => clearTimeout(t))
    visibilityTimers.current.clear()

    // 2. id → readSet, все карточки → marked; ТЗ-230/235: сообщаем Home, что все
    // бакеты прочитаны — Home шлёт POST на каждый ключ (синк с бэкендом)
    snapshot.forEach(a => readSet.current.add(a.id))
    setMarkedIds(new Set(snapshot.map(a => a.id)))
    const bucketsRequest = onMarkAllRead?.(buckets.map((b) => b.key))

    // 3. Запрос на бэкенд — сразу, параллельно анимации
    const request = api.post('/news/read-all', {}).catch(() => {
      readAllFailed = true
      fcSnapshot.forEach(p => dismissedFcRef.current.delete(p.news_id))
      queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
      queryClient.invalidateQueries({ queryKey: ['historyNews'] })
      queryClient.invalidateQueries({ queryKey: ['unreadNewsCount'] })
      queryClient.invalidateQueries({ queryKey: ['tagUnreadCounts'] })
    })

    // 4. Каскад fade-out со stagger
    snapshot.forEach((a, i) => {
      window.setTimeout(() => {
        setFadingIds(prev => new Set(prev).add(a.id))
      }, CASCADE_STEP * i)
    })

    // 5. После каскада — очищаем карусель 1 и переносим всё во 2-ю
    const totalDuration = CASCADE_STEP * (snapshot.length - 1) + FADE_DURATION
    window.setTimeout(() => {
      if (readAllFailed) return
      // ТЗ-177: страничная структура + счётчик в ноль
      queryClient.setQueryData(['unreadNews'], { pages: [], pageParams: [] })
      queryClient.setQueryData(['unreadNewsCount'], 0)
      // ТЗ-260 Задача 7: всё прочитано → бейджи облака обнуляются сразу
      queryClient.setQueryData(['tagUnreadCounts'], {})
      queryClient.setQueryData(['historyNews'], (old: { pages: HistoryPage[]; pageParams: number[] } | undefined) => {
        if (!old || !old.pages || old.pages.length === 0) {
          return { pages: [{ articles: snapshot, page: 1, hasMore: false }], pageParams: [1] }
        }
        const firstPage = old.pages[0]
        const existing = new Set(firstPage.articles.map(a => a.id))
        const fresh = snapshot.filter(a => !existing.has(a.id))
        return {
          ...old,
          pages: [{ ...firstPage, articles: [...fresh, ...firstPage.articles] }, ...old.pages.slice(1)],
        }
      })
      setMarkedIds(new Set())
      setFadingIds(new Set())
    }, totalDuration + 100)

    await Promise.all([request, bucketsRequest ?? Promise.resolve()])
    setIsMarkingAll(false)
  }, [isMarkingAll, allArticles, factcheckPending, buckets, queryClient, onMarkAllRead])

  // ТЗ-46/47 + ТЗ-271: юзер без тегов видит секцию, если у него есть готовые проверки.
  // Гард строго после всех хуков, иначе React #310.
  if (!isAuthLoading && portfolio.length === 0 && factcheckPending.length === 0) return null

  // ─── Loading ──────────────────────────────────────────────────────────
  if (isLoading) {
    return (
      <NewsCarousel title="Это вы ещё не видели">
        {[1, 2, 3, 4, 5].map(i => (
          <div key={i} className="w-[220px] h-[140px] rounded-xl bg-[#161616] animate-pulse flex-shrink-0" />
        ))}
      </NewsCarousel>
    )
  }

  // ─── Empty ────────────────────────────────────────────────────────────
  // ТЗ-230: карусель 1 — только живые карточки; бакеты переехали в блок ниже.
  // ТЗ-236: плашка показывается всегда при пустой карусели — иначе при активных
  // пилюлях бакетов оставалось пустое место вместо «Всё прочитано!».
  // ТЗ-271: если новостей 0, но есть плашки фактчека — рендерим карусель с плашками.
  // ТЗ-271: если новость есть в выдаче и у неё есть плашка — рендерим плашку,
  // а дублирующую обычную карточку скрываем.
  const plateNewsIds = new Set(factcheckPending.map(p => p.news_id))
  const visibleArticles = articles.filter(item => !plateNewsIds.has(item.id))

  if (visibleArticles.length === 0 && factcheckPending.length === 0) {
    return (
      <div className="max-w-[1200px] mx-auto px-6 py-5">
        <div className="flex items-center gap-2 mb-2">
          <h2 className="text-2xl font-semibold text-emerald-400">Всё прочитано!</h2>
        </div>
        <p className="text-[11px] text-text-muted">Новые новости появятся после следующего обновления RSS</p>
      </div>
    )
  }

  // ─── Cards с анимацией появления ─────────────────────────────────────
  return (
    <>
    <NewsCarousel
      ref={trackRef}
      title="Это вы ещё не видели"
      accentColor="#6B7280"
      hideArrowsOnMobile
      trackClassName={factcheckPending.length > 0 ? 'pt-5 pb-5 -mt-2 -mb-4' : 'pb-1'}
      headerAction={
        <button
          ref={markAllBtnRef}
          onClick={markAllAsRead}
          disabled={isMarkingAll}
          className="focusable flex items-center gap-1.5 h-7 sm:h-6 px-3 sm:px-2.5 mr-0 sm:mr-2 rounded-full border transition-colors
            whitespace-nowrap flex-shrink-0
            bg-[#00D4FF]/10 hover:bg-[#00D4FF]/25 border-[#00D4FF]/30 disabled:opacity-50"
          title="Отметить все новости прочитанными"
        >
          <span className="inline-flex scale-125 sm:scale-100 origin-center">
            {isMarkingAll
              ? <Loader2 size={11} className="text-[#00D4FF] animate-spin" />
              : <CheckCheck size={11} className="text-[#00D4FF]" />}
          </span>
          <span className="text-xs sm:text-[11px] font-medium text-[#00D4FF]">Прочитать всё</span>
          {!isMarkingAll && unreadTotal != null && unreadTotal > 0 && (
            <span className="min-w-[18px] text-center px-2 sm:px-1.5 rounded-full bg-[#00D4FF]/20 text-[11px] sm:text-[10px] font-semibold text-[#00D4FF] leading-4">
              {unreadTotal}
            </span>
          )}
        </button>
      }
    >
      {/* ТЗ-271: плашки готовых проверок — вне auto-read observer (без data-news-id
          и cardRefs), первыми в треке. Автопробег BorderGlow — только у первой
          checked-плашки, у остальных статичная рамка + hover. */}
      {factcheckPending.map((fc, idx) => {
        const isChecked = fc.status === 'checked'
        const verdict = isChecked ? verdictColor(fc.label ?? undefined, fc.score ?? undefined) : '#F87171'
        // WCAG AA для мелкого текста: #EF4444 и #6B7280 на тёмной подложке < 4.5:1
        const textColor = verdict === '#EF4444' ? '#F87171' : verdict === '#6B7280' ? '#9CA3AF' : verdict
        const badgeBg = !isChecked
          ? 'rgba(239,68,68,0.12)'
          : verdict === '#6B7280' ? 'rgba(255,255,255,0.08)' : `${verdict}1F`
        const VerdictIcon = fc.label === 'Высокая' ? ShieldCheck : fc.label === 'Критическая' ? ShieldOff : ShieldAlert
        const plateKey = `${fc.news_id}:${fc.ordered_at}`
        const isFirstChecked = isChecked && idx === 0
        const plateSignal = isFirstChecked && !reducedMotion && sweepTarget?.key === plateKey ? sweepTarget.signal : 0
        const openPlate = () => isChecked ? handleCheckedPlateClick(fc) : handleFailedPlateClick(fc)
        const ariaLabel = isChecked
          ? `Проверка готова${fc.label ? `: ${fc.label}` : ''}${fc.score != null ? `, ${fc.score}/100` : ''} — ${fc.title}`
          : `Проверка не удалась: ${fc.title}`
        return (
          <div
            key={plateKey}
            ref={el => {
              if (el) plateElsRef.current.set(fc.news_id, el)
              else plateElsRef.current.delete(fc.news_id)
              if (idx === 0) firstPlateRef.current = el
            }}
            role="button"
            tabIndex={0}
            aria-label={ariaLabel}
            onClick={openPlate}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                openPlate()
              }
            }}
            className="fc-plate focusable relative flex-shrink-0 carousel-item w-[85vw] sm:w-[425px] h-[225px] cursor-pointer rounded-xl"
          >
            <BorderGlow
              animated={isFirstChecked && !reducedMotion}
              sweepSignal={plateSignal}
              onSweepStart={idx === 0 ? handleFirstSweepStart : undefined}
              sweepDelay={1000}
              sweepAngleEnd={740}
              sweepScale={3.08}
              backgroundColor="#0E0E0E"
              borderRadius={12}
              glowRadius={16}
              glowIntensity={1.2}
              className="flex-shrink-0 w-full h-full"
              contentClassName="overflow-hidden h-full w-full"
            >
              <div
                className="fc-body flex flex-col justify-between w-full h-full p-4 text-left rounded-[11px]"
                style={{
                  background: isChecked ? '#161616' : 'rgba(239,68,68,0.08)',
                  border: '1px solid transparent',
                }}
              >
                <div className="flex flex-col gap-2 min-h-0">
                  <span
                    className="fc-badge self-start inline-flex items-center gap-1.5 text-[11px] font-semibold px-2.5 py-1 rounded-full whitespace-nowrap"
                    style={{ color: textColor, background: badgeBg }}
                  >
                    {isChecked ? <VerdictIcon size={12} /> : <X size={12} />}
                    {isChecked
                      ? (fc.score != null ? `Проверка готова · ${fc.score}/100` : 'Проверка готова')
                      : 'Не удалось'}
                  </span>
                  <p className="fc-title text-[15px] font-semibold leading-snug text-white line-clamp-3">
                    {fc.title}
                  </p>
                </div>
                <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/5">
                  {isChecked && fc.label ? (
                    <span className="fc-verdict text-xs font-medium truncate" style={{ color: textColor }}>
                      {fc.label} достоверность
                    </span>
                  ) : <span />}
                  <span className="fc-cta text-[11px] whitespace-nowrap ml-auto" style={{ color: '#9CA3AF' }}>
                    {isChecked ? 'Смотреть вердикт →' : 'Подробнее о сбое →'}
                  </span>
                </div>
              </div>
            </BorderGlow>
          </div>
        )
      })}
      {visibleArticles.map((item, i) => {
        const isFading = fadingIds.has(item.id)
        const isMarked = markedIds.has(item.id)
        return (
          <div
            key={item.id}
            ref={el => setCardRef(item.id, el)}
            data-news-id={item.id}
            className={`relative flex-shrink-0 carousel-item ${item.isNew ? 'is-new' : ''}`}
            style={{
              opacity: isFading ? 0 : isMarked ? 0.5 : 1,
              transform: isFading
                ? 'scale(0.9) translateX(-30px)'
                : item.isNew
                  ? 'translateY(0) scale(1)'
                  : 'translateY(0) scale(1)',
              transition: isFading
                ? 'opacity 1125ms ease, transform 1125ms ease'
                : isMarked
                  ? 'opacity 750ms ease'
                  : item.isNew
                    ? 'opacity 500ms ease, transform 500ms cubic-bezier(0.16, 1, 0.3, 1)'
                    : 'transform 400ms cubic-bezier(0.16, 1, 0.3, 1)',
              pointerEvents: isFading ? 'none' : 'auto',
            }}
          >
            {/* Зелёная рамка для отмеченных карточек */}
            {isMarked && !isFading && (
              <div
                className="absolute -inset-[1px] rounded-xl pointer-events-none z-30"
                style={{
                  border: '2px solid rgba(52, 211, 153, 0.4)',
                  boxShadow: '0 0 12px rgba(52, 211, 153, 0.15), inset 0 0 8px rgba(52, 211, 153, 0.05)',
                }}
              />
            )}
            <button
              onClick={(e) => handleMarkRead(e, item)}
              className={`absolute -top-1.5 -right-1.5 z-20 w-6 h-6 rounded-full flex items-center justify-center transition-colors
                ${isMarked ? 'bg-emerald-500/30' : 'bg-[#00D4FF]/20 hover:bg-[#00D4FF]/50'}`}
              title={isMarked ? 'Прочитано (исчезнет через 3 мин)' : 'Отметить прочитанной'}
            >
              <CheckCircle2 size={12} className={isMarked ? 'text-emerald-400' : 'text-[#00D4FF]'} />
            </button>
            {/* ТЗ-100: обёртка каскада. Landscape: слои НЕ рисуем (хвост ломает
                сетку 16:9), меняется только назначение клика для первоисточника. */}
            <CascadeStackCard
              flipId={item.id}
              article={item.data}
              variant="landscape"
              onCardClick={() => handleCardClick(item)}
            >
              <NewsCard article={item.data} index={i} tagsMap={tagsMap} variant="landscape" ambientStyle={ambientStyles[i]} showChart={false} />
            </CascadeStackCard>
          </div>
        )
      })}
      {/* ТЗ-177: sentinel + loader бесконечной догрузки (как «Вся лента») */}
      {hasNextPage && (
        <div
          ref={sentinelRef}
          className="flex-shrink-0 flex items-center justify-center w-[120px] h-[140px]"
        >
          {isFetchingNextPage ? (
            <div className="flex flex-col items-center gap-2">
              <div className="w-6 h-6 rounded-full border-2 border-white/20 border-t-white/80 animate-spin" />
              <span className="text-[10px] text-text-muted">загрузка...</span>
            </div>
          ) : (
            <div className="w-8 h-8 rounded-full bg-white/5" />
          )}
        </div>
      )}
    </NewsCarousel>
    <FactCheckDetailModal item={failedItem} onClose={handleFailedModalClose} />
    </>
  )
}
