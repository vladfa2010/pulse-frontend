/**
 * =============================================================================
 * PULSE — Лента новостей (NewsFeed)
 * =============================================================================
 *
 * Страница для ОБУЧЕНИЯ: показывает ВСЕ новости (и прочитанные, и нет).
 *
 * Логика:
 *   1. Загружает ВСЕ новости: GET /api/news?all=true
 *      (параметр all=true отключает фильтр непрочитанных)
 *   2. Фильтр по тегам пользователя (кнопки)
 *   3. Поиск по словам через backend: GET /api/news/search?q=...&tag=...
 *      Ищет по title_ru, title_original, summary_ru, summary_original.
 *      Если выбран тег — ограничивает поиск статьями с этим тегом.
 *   4. Состояние фильтров синхронизируется с URL:
 *      - ?tag=<имя тега>
 *      - ?q=<поиск>
 *      - ?tag=<имя>&q=<поиск>
 *      Ссылки стали шерабельными, back/forward работают, F5 сохраняет выборку.
 *
 * Отличие от "Это вы ещё не видели":
 *   - Там: ТОЛЬКО непрочитанные (для быстрого просмотра)
 *   - Здесь: ВСЕ новости (для глубокого изучения)
 */

import { useState, useEffect, useMemo, useRef } from 'react'
import { Link, useSearchParams, useLocation, useNavigate } from 'react-router'
import { useQueryClient } from '@tanstack/react-query'
import { useAuth } from '@/hooks/useAuth'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { api } from '@/lib/api'
import { logAnalyticsEvent } from '@/lib/analytics'
import { useNewsChartPrefetch } from '@/hooks/useNewsChartPrefetch'
import { buildFeedParams, parseFeedParams } from '@/lib/feedParams'
import { ArrowLeft, Newspaper, Search, X, Check } from 'lucide-react'
import NewsCard from '@/components/NewsCard'
// ТЗ-214: карусель курсов в выдаче поиска — общий CourseCard с витрины
import CourseCard, { type CourseCardData } from '@/components/CourseCard'
import CascadeStackCard from '@/components/CascadeStackCard'
import CascadeExpandProvider from '@/components/CascadeExpandProvider'
import CascadeExpandContainer from '@/components/cascades/CascadeExpandContainer'
import TagEnrichment from '@/components/TagEnrichment'
import PremiumPromptModal from '@/components/PremiumPromptModal'
// TZ-283: страница тега — график инструмента, «Итоги недели», «Активность»,
// зоны «Вы не видели» / «История» (мокап v21); чип ТЗ-260 удалён (Задача 7)
import TagChartBlock from '@/components/TagChartBlock'
import TagWeeklySummary from '@/components/TagWeeklySummary'
import TagActivityBlock from '@/components/TagActivityBlock'
// TZ-287: «Активность за год» — годовая гит-сетка новостей тега (мокап v22)
import TagYearActivityBlock from '@/components/TagYearActivityBlock'
import SearchLessonCard from '@/components/SearchLessonCard'
import type { SearchLesson } from '@/components/SearchLessonCard'
import type { NewsArticle } from '@/types/news'

interface TagItem {
  id: string
  tag_id: string
  tag_name: string
  is_frozen?: boolean
  /** TZ-283 Задача 4: счётчик непрочитанного для пилюли (кэш 60 с на бэке) */
  unread_count?: number
}

// ТЗ-213: заголовок раздела выдачи 1:1 по мокапу e434e1b — label + pill-счётчик
// + градиентная линия + заметка (заметка скрыта на ≤640px через hidden sm:block).
function SearchSectionHeader({ label, count, note, cyan }: { label: string; count: number; note: string; cyan?: boolean }) {
  return (
    <div className="flex items-center gap-3" style={{ margin: '0 2px 14px' }}>
      <span
        className="text-[11px] font-bold uppercase"
        style={{ letterSpacing: '.14em', color: cyan ? 'rgba(0,212,255,.85)' : '#9CA3AF' }}
      >
        {label}
      </span>
      <span
        className="text-[10px] font-semibold rounded-full"
        style={{
          padding: '2px 8px',
          color: cyan ? 'rgba(0,212,255,.6)' : '#6B7280',
          border: `1px solid ${cyan ? 'rgba(0,212,255,.2)' : 'rgba(255,255,255,.12)'}`,
          backgroundColor: cyan ? 'rgba(0,212,255,.05)' : 'transparent',
        }}
      >
        {count}
      </span>
      <div
        className="flex-1"
        style={{
          height: 1,
          background: cyan
            ? 'linear-gradient(90deg, rgba(0,212,255,.3), rgba(0,212,255,.04) 60%, transparent)'
            : 'linear-gradient(90deg, rgba(255,255,255,.14), rgba(255,255,255,.03) 70%, transparent)',
        }}
      />
      <span className="hidden sm:block text-[11px]" style={{ color: '#6B7280' }}>{note}</span>
    </div>
  )
}

// TZ-283: «История» — относительное время строк («2 дня назад»), как в мокапе v21
function plural(n: number, forms: [string, string, string]): string {
  // русские плюрализы: 1 день, 2-4 дня, 5-20 дней, 21 день…
  const mod100 = n % 100
  if (mod100 >= 11 && mod100 <= 14) return forms[2]
  const mod10 = n % 10
  if (mod10 === 1) return forms[0]
  if (mod10 >= 2 && mod10 <= 4) return forms[1]
  return forms[2]
}

function relTime(iso: string): string {
  const diffMin = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000))
  if (diffMin < 60) return `${diffMin} ${plural(diffMin, ['минута', 'минуты', 'минут'])} назад`
  const diffH = Math.round(diffMin / 60)
  if (diffH < 24) return `${diffH} ${plural(diffH, ['час', 'часа', 'часов'])} назад`
  const diffD = Math.round(diffH / 24)
  if (diffD === 1) return 'вчера'
  if (diffD < 7) return `${diffD} ${plural(diffD, ['день', 'дня', 'дней'])} назад`
  return new Date(iso).toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' })
}

export default function NewsFeed() {
  const { isLoggedIn } = useAuth()
  const { open: openAuthModal } = useAuthModal()
  const queryClient = useQueryClient()
  const [searchParams, setSearchParams] = useSearchParams()
  const { q: urlQuery } = parseFeedParams(searchParams)

  const [tags, setTags] = useState<TagItem[]>([])
  const [tagsLoaded, setTagsLoaded] = useState(false)
  const [articles, setArticles] = useState<NewsArticle[]>([])
  // ТЗ-229: счётчики материалов для чипов на карточках (батч-lookup)
  const [materialsById, setMaterialsById] = useState<Record<string, { lessons: number; courses: number }>>({})
  // ТЗ-213 v3: смысловой раздел — фиксированный блок «20 лучших» без
  // пагинации (сервер отдаёт поле semantic { articles, total }).
  const [semantic, setSemantic] = useState<{ articles: NewsArticle[]; total: number } | null>(null)
  // ТЗ-213 v3: догрузка точных совпадений — повторный запрос с большим
  // limit; стартовая порция 20.
  const [exactLimit, setExactLimit] = useState(20)
  const [exactLoading, setExactLoading] = useState(false)
  const [searchTotal, setSearchTotal] = useState<number | null>(null)
  // ТЗ-214: раздел «Курсы по теме» — поле courses ответа поиска;
  // null/пусто → раздел не рендерится. similarity остаётся в API (калибровка порога).
  const [searchCourses, setSearchCourses] = useState<CourseCardData[] | null>(null)
  // ТЗ-215: раздел «Уроки по теме» — поле lessons ответа поиска;
  // клик ведёт на страницу курса (гейт урока 401/403 не обходим).
  const [searchLessons, setSearchLessons] = useState<SearchLesson[] | null>(null)
  const [filter, setFilter] = useState(urlQuery ?? '')
  // ТЗ-216: возврат фокуса в поле поиска после очистки крестиком
  const searchInputRef = useRef<HTMLInputElement>(null)
  const [activeTagId, setActiveTagId] = useState<string | null>(null)
  // ТЗ-256: фильтр «Радар» (?source=proactive)
  const [radarOnly, setRadarOnly] = useState(false)
  const [loading, setLoading] = useState(true)
  const location = useLocation()
  const navigate = useNavigate()

  // TZ-283 Задача 6: страница тега — зоны «Вы не видели» / «История»
  const [unseenArticles, setUnseenArticles] = useState<NewsArticle[]>([])
  const [historyArticles, setHistoryArticles] = useState<NewsArticle[]>([])
  const [historyLoaded, setHistoryLoaded] = useState(false)
  // TZ-286 Задача 7: гость-режим — платформенный тег (фабрика), на который юзер
  // не подписан. Имя/подписка приходят из GET /user/tags/resolve.
  const [resolvedTag, setResolvedTag] = useState<{ tag_id: string; tag_name: string; subscribed: boolean } | null>(null)
  // TZ-286: апгрейд-промпт при исчерпании tag_limit (существующий паттерн)
  const [limitPrompt, setLimitPrompt] = useState<{ current: number; limit: number } | null>(null)

  // ТЗ-3.5: префетч графиков вперёд по вертикальной ленте
  useNewsChartPrefetch(articles, { current: null }, true)

  // ТЗ-122: трекинг просмотра ленты (page_view_feed)
  useEffect(() => {
    if (!isLoggedIn) return
    api.post('/events/page-view', { page: 'feed' }).catch(() => {})
  }, [isLoggedIn])

  // ТЗ-удаление-новости v1.3: NewsFeed живёт на локальном стейте (без React Query) —
  // инвалидация ключей его не обновит. Единственный слушатель события в проекте:
  // при удалении новости админом из NewsDetailModal убираем карточку из списка.
  useEffect(() => {
    const onDeleted = (e: Event) => {
      const id = (e as CustomEvent<{ id: string }>).detail?.id
      if (!id) return
      setArticles(prev => prev.filter(a => a.id !== id))
    }
    window.addEventListener('news:deleted', onDeleted)
    return () => window.removeEventListener('news:deleted', onDeleted)
  }, [])

  // Маппинг tag_id → tag_name для отображения всех тегов
  const tagsMap = useMemo(() => new Map(tags.map(t => [t.tag_id, t.tag_name])), [tags])
  // Имя выбранного тега вычисляем из URL + загруженных тегов + гость-резолва — единый источник правды
  const activeTagName = activeTagId
    ? tagsMap.get(activeTagId) ?? (resolvedTag && resolvedTag.tag_id === activeTagId ? resolvedTag.tag_name : null)
    : null

  // ─── Загрузка тегов пользователя ──────────────────────────────────────
  useEffect(() => {
    if (!isLoggedIn) {
      setLoading(false)
      return
    }
    api.get('/user/tags')
      .then(data => {
        setTags(data.tags || [])
        setTagsLoaded(true)
      })
      .catch((err) => {
        console.error('[NewsFeed] tags load error:', err)
        setTagsLoaded(true)
      })
  }, [isLoggedIn])

  // ─── Синхронизация URL → state + TZ-286 гость-режим (back/forward, ссылка) ──
  useEffect(() => {
    if (!tagsLoaded) return
    const { tag: nextTag, q: nextQ, source: urlSource } = parseFeedParams(searchParams)
    const matched = nextTag
      ? tags.find((t: TagItem) =>
          t.tag_name === nextTag ||
          t.tag_id === nextTag ||
          // ТЗ-284: теги копируются в портфель с регистром ввода юзера —
          // преселект из карты рынка сравниваем без учёта регистра.
          (typeof t.tag_name === 'string' && t.tag_name.toLowerCase() === nextTag.toLowerCase())) || null
      : null
    setActiveTagId(matched ? matched.tag_id : null)
    setResolvedTag(null)
    setFilter(nextQ ?? '')
    setRadarOnly(urlSource === 'proactive')
    // TZ-286 Задача 7: тег не из портфеля юзера — резолвим платформенный
    // (фабричный) тег и открываем страницу в гость-режиме; не нашли →
    // прежний fallback в поисковый запрос q.
    if (nextTag && !matched) {
      let cancelled = false
      api.get(`/user/tags/resolve?name=${encodeURIComponent(nextTag)}`)
        .then((data: any) => {
          if (cancelled) return
          if (data?.found) {
            setActiveTagId(data.tag_id)
            setResolvedTag({ tag_id: data.tag_id, tag_name: data.tag_name, subscribed: !!data.subscribed })
          } else {
            setSearchParams(buildFeedParams(null, nextTag, urlSource), { replace: true })
          }
        })
        .catch(() => {
          if (!cancelled) setSearchParams(buildFeedParams(null, nextTag, urlSource), { replace: true })
        })
      return () => { cancelled = true }
    }
  }, [searchParams, tagsLoaded, tags, setSearchParams])

  // ─── Запись q в URL внутри debounce (replace, не засоряет историю) ────
  // source (ТЗ-256) сохраняем: иначе ребилд params срезал бы его.
  useEffect(() => {
    if (!isLoggedIn || !tagsLoaded) return
    const timer = setTimeout(() => {
      const currentTag = searchParams.get('tag')?.trim() || null
      const desiredQ = filter.trim() || null
      const keepSource = searchParams.get('source') === 'proactive' ? 'proactive' : null
      const desiredParams = buildFeedParams(currentTag, desiredQ, keepSource)
      if (desiredParams.toString() !== searchParams.toString()) {
        setSearchParams(desiredParams, { replace: true })
      }
    }, 600)
    return () => clearTimeout(timer)
  }, [filter, isLoggedIn, tagsLoaded, searchParams, setSearchParams])

  // ─── Загрузка: поиск / страница тега (TZ-283) / обычная лента ──────────
  // ТЗ-161: debounce 600 мс — семантика дёргает TEI на каждый запрос,
  // частоту запросов держим низкой.
  useEffect(() => {
    if (!isLoggedIn || !tagsLoaded) return

    const timer = setTimeout(() => {
      if (filter.trim()) {
        loadArticlesSearch(filter, activeTagId)
      } else if (activeTagId) {
        // TZ-283: страница тега — сетка не нужна, данные зон «Вы не видели» / «История»
        loadTagPage(activeTagId, radarOnly)
      } else {
        loadArticles(null, radarOnly)
      }
    }, 600)

    return () => clearTimeout(timer)
  }, [filter, activeTagId, radarOnly, isLoggedIn, tagsLoaded])

  // TZ-283 Задача 6: зоны «Вы не видели» (/tags/:id/unread, ТЗ-260 — чип удалён,
  // эндпоинт сохранён) и «История» (/tags/:id/history — прочитанные, LIMIT 50).
  const loadTagPage = (tagId: string, radar: boolean) => {
    setLoading(true)
    setSemantic(null)
    setSearchTotal(null)
    setSearchCourses(null)
    setSearchLessons(null)
    setExactLimit(20)
    setHistoryLoaded(false)
    const sourceParam = radar ? '?source=proactive' : ''
    api.get(`/news/tags/${encodeURIComponent(tagId)}/unread${sourceParam}`)
      .then(data => setUnseenArticles(data.articles || []))
      .catch((err) => { console.error('[NewsFeed] unseen load error:', err); setUnseenArticles([]) })
    api.get(`/news/tags/${encodeURIComponent(tagId)}/history`)
      .then(data => setHistoryArticles(data.articles || []))
      .catch((err) => { console.error('[NewsFeed] history load error:', err); setHistoryArticles([]) })
      .finally(() => { setHistoryLoaded(true); setLoading(false) })
  }

  // ТЗ-256: radarOnly → ?source=proactive в ветках загрузки.
  // TZ-283: режим unreadOnly удалён (чип ТЗ-260 заменён зонами «Вы не видели»).
  const loadArticles = (tagId: string | null, radar = false) => {
    setLoading(true)
    setSemantic(null)
    setSearchTotal(null)
    setSearchCourses(null)
    setSearchLessons(null)
    setExactLimit(20)
    const sourceParam = radar ? 'source=proactive' : ''
    const endpoint = tagId
      ? `/news/tags/${encodeURIComponent(tagId)}${sourceParam ? `?${sourceParam}` : ''}`
      : `/news?all=true${sourceParam ? `&${sourceParam}` : ''}`
    api.get(endpoint)
      .then(data => {
        setArticles(data.articles || [])
        // ТЗ-229: чипы материалов — батч-lookup счётчиков для страницы
        loadMaterialsCounts(data.articles || [])
      })
      .catch((err) => { console.error('[NewsFeed] loadArticles error:', err) })
      .finally(() => setLoading(false))
  }

  // ТЗ-229: батч-счётчики материалов (уроки+курсы) для чипов на карточках.
  // Ошибки молча — чипов просто нет (флаг OFF → {}, бэк лежит → catch);
  // повтор при каждой смене страницы/выборки.
  const loadMaterialsCounts = (list: NewsArticle[]) => {
    const ids = (list || []).map(a => a.id).filter(Boolean).slice(0, 100)
    if (ids.length === 0) { setMaterialsById({}); return }
    api.post('/news/materials-lookup', { ids })
      .then((data: any) => { setMaterialsById(data && typeof data === 'object' ? data : {}) })
      .catch(() => { /* чипы отсутствуют, лента не ломается */ })
  }

  // ТЗ-214: бэк отдаёт source_title строкой, CourseCard ест source { title }.
  const mapSearchCourses = (raw: any): CourseCardData[] =>
    (raw || []).map((c: any) => ({
      slug: c.slug,
      title: c.title,
      description: c.description ?? null,
      cover_url: c.cover_url ?? null,
      type: c.type,
      size: c.size,
      price: c.price,
      badges: c.badges ?? [],
      category: c.category ?? null,
      source: c.source_title ? { title: c.source_title } : null,
      lessons_count: c.lessons_count ?? 0,
      total_minutes: c.total_minutes ?? 0,
      students_count: c.students_count ?? 0,
      // ТЗ-277: проброс клубных флагов в общий CourseCard (паритет с витриной)
      in_club: !!c.in_club,
      club_unlocked: !!c.club_unlocked,
    }))

  const loadArticlesSearch = (q: string, tagId: string | null) => {
    setLoading(true)
    setSemantic(null)
    setExactLimit(20)
    setSearchCourses(null)
    setSearchLessons(null)
    const params = new URLSearchParams({ q: q.trim(), limit: '20' })
    if (tagId) params.set('tag', tagId)
    api.get(`/news/search?${params.toString()}`)
      .then(data => {
        setArticles(data.articles || [])
        loadMaterialsCounts(data.articles || [])
        setSearchTotal(typeof data.total === 'number' ? data.total : null)
        // ТЗ-213: semantic == null (SQLite/q<4/TEI недоступен/0 кандидатов) —
        // раздел целиком не рендерится.
        setSemantic(data.semantic ?? null)
        // ТЗ-214: курсы приходят вместе с семантикой (общий query-вектор);
        // при её фолбэке поля courses нет — раздел скрыт.
        setSearchCourses(data.courses?.length ? mapSearchCourses(data.courses) : null)
        // ТЗ-215: уроки приходят вместе с семантикой/курсами (общий
        // query-вектор); при её фолбэке поля lessons нет — раздел скрыт.
        setSearchLessons(data.lessons?.length ? data.lessons : null)
      })
      .catch((err) => { console.error('[NewsFeed] loadArticlesSearch error:', err) })
      .finally(() => setLoading(false))
  }

  // ТЗ-213 v3: «Показать ещё 50» / «Показать все» — повторный запрос с
  // большим limit; обновляем только точные (articles/total/hasMore).
  // Смысловой блок, курсы и уроки не перезапрашиваются.
  const loadMoreExact = (newLimit: number) => {
    if (exactLoading || !filter.trim()) return
    setExactLoading(true)
    const params = new URLSearchParams({ q: filter.trim(), limit: String(newLimit) })
    if (activeTagId) params.set('tag', activeTagId)
    api.get(`/news/search?${params.toString()}`)
      .then(data => {
        setArticles(data.articles || [])
        loadMaterialsCounts(data.articles || [])
        setSearchTotal(typeof data.total === 'number' ? data.total : null)
        setExactLimit(newLimit)
      })
      .catch((err) => { console.error('[NewsFeed] loadMoreExact error:', err) })
      .finally(() => setExactLoading(false))
  }

  // ─── Открыть детальную карточку и отметить как прочитанную ──────────
  const handleCardClick = (article: NewsArticle) => {
    logAnalyticsEvent('select_content', { content_type: 'news', item_id: article.id, title: article.title_ru || article.title_original || '' })
    api.post(`/news/${article.id}/read`, {}).catch(() => {})
    // ТЗ-260 Задача 7: пометка прочитанным → бейджи облака на главной
    queryClient.invalidateQueries({ queryKey: ['tagUnreadCounts'] })
    // TZ-283: счётчик пилюли и зоны страницы тега — локально (теги в локальном
    // стейте, не React Query): декремент бейджа, перенос карточки непрочитанного → история
    if (activeTagId) {
      setTags(prev => prev.map(t =>
        t.tag_id === activeTagId && (t.unread_count ?? 0) > 0
          ? { ...t, unread_count: (t.unread_count ?? 1) - 1 }
          : t
      ))
      const wasUnseen = unseenArticles.some(a => a.id === article.id)
      setUnseenArticles(prev => prev.filter(a => a.id !== article.id))
      if (wasUnseen) {
        setHistoryArticles(h => [article, ...h.filter(a => a.id !== article.id)].slice(0, 50))
      }
    }
    // ТЗ-274: fallback на id, пока slug не проставлен
    navigate(`/news/${article.slug || article.id}`, { state: { background: location } })
  }

  // ТЗ-101: клик по стопке/чипу каскада — разъезд панели под сеткой ленты
  // (контекст CascadeExpandProvider ниже; обработчик — в провайдере).

  // ─── Обработчики фильтров ─────────────────────────────────────────────
  const handleTagClick = (tag: TagItem) => {
    setActiveTagId(tag.tag_id)
    setFilter('')
    setSearchParams(buildFeedParams(tag.tag_name, null, radarOnly ? 'proactive' : null), { replace: false })
  }

  const handleAllClick = () => {
    setActiveTagId(null)
    setSearchParams(buildFeedParams(null, filter, radarOnly ? 'proactive' : null), { replace: false })
  }

  const handleRadarToggle = () => {
    const next = !radarOnly
    setRadarOnly(next)
    setSearchParams(
      buildFeedParams(activeTagName, filter, next ? 'proactive' : null),
      { replace: false },
    )
  }

  // TZ-286 Задача 7: подписка на гость-тег (фабричный). Лимит тарифа — 403
  // с текстом «Tag limit reached» → существующий паттерн PremiumPromptModal.
  const refreshUserTags = () => {
    api.get('/user/tags')
      .then(data => setTags(data.tags || []))
      .catch(() => {})
  }

  const handleSubscribe = () => {
    if (!resolvedTag) return
    api.post('/user/tags', { tagId: resolvedTag.tag_id, tagName: resolvedTag.tag_name, tagType: 'company' })
      .then(() => {
        setResolvedTag(prev => prev ? { ...prev, subscribed: true } : prev)
        refreshUserTags()
      })
      .catch((err: any) => {
        const status = err?.status ?? err?.response?.status
        if (status === 403) {
          const m = /Tag limit reached \((\d+)\)/.exec(err?.message || err?.response?.data?.error || '')
          setLimitPrompt({ current: tags.filter(t => !t.is_frozen).length, limit: m ? parseInt(m[1], 10) : tags.length })
        }
      })
  }

  // TZ-286 Задача 7: у join-действия — видимый обратный путь (паттерн с курсов).
  // Бар виден в обоих состояниях: «Подписаться» / «Вы подписаны · Отписаться».
  const handleUnsubscribe = () => {
    if (!resolvedTag) return
    api.delete(`/user/tags/${encodeURIComponent(resolvedTag.tag_id)}`)
      .then(() => {
        setResolvedTag(prev => prev ? { ...prev, subscribed: false } : prev)
        refreshUserTags()
      })
      .catch(() => {})
  }

  const isSearching = !!filter.trim()
  // TZ-283 Задача 6.1: новая структура страницы — тег выбран, поиск пуст, юзер авторизован
  const tagPageMode = !!activeTagId && !!activeTagName && !isSearching

  if (!isLoggedIn) {
    return (
      <div className="min-h-screen bg-[#060606] text-white flex items-center justify-center">
        <div className="text-center">
          <Newspaper className="w-12 h-12 text-slate-500 mx-auto mb-4" />
          <p className="mb-4 text-text-secondary">Войдите, чтобы увидеть ленту новостей</p>
          <button
            onClick={() => openAuthModal('login')}
            className="text-[#00D4FF] hover:underline"
          >
            Войти
          </button>
        </div>
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#060606] text-white">
      <CascadeExpandProvider>
      <div className="max-w-[1200px] mx-auto px-4 py-8">
        {/* Header */}
        <div className="flex items-center gap-4 mb-6">
          <Link to="/" className="flex items-center gap-2 text-text-secondary hover:text-white transition-colors">
            <ArrowLeft size={20} />
            <span>Назад</span>
          </Link>
          <h1 className="text-2xl font-bold">Лента новостей</h1>
          {/* TZ-286: контекстный чип тега — вход с карты рынка/виджета не теряет
              нить: заголовок «все новости» врёт, когда открыта страница тега
              (чип «тег: X» был в мокапе v21) */}
          {tagPageMode && activeTagName ? (
            <span
              className="text-[11px] font-semibold rounded-full"
              style={{ color: '#00D4FF', border: '1px solid rgba(0,212,255,.4)', padding: '3px 10px' }}
            >
              тег: {activeTagName}
            </span>
          ) : (
            <span className="text-xs text-text-muted ml-2">(все новости)</span>
          )}
        </div>

        {/* Search */}
        <div className="relative mb-4">
          <Search size={18} className="absolute left-4 top-1/2 -translate-y-1/2 text-text-muted" />
          <input
            ref={searchInputRef}
            type="text"
            value={filter}
            onChange={e => setFilter(e.target.value)}
            className="w-full h-12 pl-12 pr-12 rounded-xl bg-[#161616] border border-[#222222] text-text-primary placeholder-text-muted focus:outline-none focus:border-[#00D4FF] transition-colors"
            placeholder="Поиск по новостям..."
          />
          {/* ТЗ-216: крестик очистки — только при непустом поле, фокус возвращается в инпут */}
          {filter.length > 0 && (
            <button
              type="button"
              aria-label="Очистить поиск"
              onClick={() => { setFilter(''); searchInputRef.current?.focus() }}
              className="absolute right-4 top-1/2 -translate-y-1/2 text-text-muted hover:text-white transition-colors"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {/* Tag filters + ТЗ-256: чип «Радар» */}
        <div className="flex flex-wrap gap-2 mb-2">
          <button
            type="button"
            onClick={handleAllClick}
            aria-pressed={!activeTagId}
            className="focusable px-4 py-2 rounded-full text-sm transition-colors"
            style={{
              backgroundColor: !activeTagId ? 'rgba(0, 212, 255, 0.15)' : '#161616',
              border: `1px solid ${!activeTagId ? '#00D4FF' : '#222222'}`,
              color: !activeTagId ? '#00D4FF' : '#9CA3AF',
            }}
          >
            Все
          </button>
          <button
            type="button"
            onClick={handleRadarToggle}
            aria-pressed={radarOnly}
            aria-label={radarOnly && isSearching ? 'Снять приостановленный фильтр Радар' : 'Фильтр Радар'}
            title={radarOnly && isSearching ? 'Поиск ищет по всем источникам — нажмите, чтобы снять фильтр «Радар»' : 'Только новости, найденные проактивным поиском'}
            className="focusable px-4 py-2 rounded-full text-sm transition-colors inline-flex items-center gap-1.5"
            style={{
              backgroundColor: radarOnly && !isSearching ? 'rgba(0, 212, 255, 0.15)' : '#161616',
              border: radarOnly && isSearching ? '1px dashed #F59E0B' : `1px solid ${radarOnly ? '#00D4FF' : '#222222'}`,
              color: radarOnly ? (isSearching ? '#F59E0B' : '#00D4FF') : '#9CA3AF',
            }}
          >
            Радар
            {radarOnly && isSearching && <X size={12} aria-hidden="true" />}
          </button>
          {tags.map(tag => (
            <button
              key={tag.tag_id}
              type="button"
              onClick={() => handleTagClick(tag)}
              aria-pressed={activeTagId === tag.tag_id}
              className="focusable px-4 py-2 rounded-full text-sm transition-colors inline-flex items-center gap-1.5"
              style={{
                backgroundColor: activeTagId === tag.tag_id ? 'rgba(0, 212, 255, 0.15)' : '#161616',
                border: `1px solid ${activeTagId === tag.tag_id ? '#00D4FF' : '#222222'}`,
                color: activeTagId === tag.tag_id ? '#00D4FF' : '#9CA3AF',
              }}
            >
              {tag.tag_name}
              {/* TZ-283 Задача 4/6.8: счётчик непрочитанного на пилюле */}
              {!!tag.unread_count && (
                <span className="tpill-ucount">
                  <i />
                  {tag.unread_count}
                </span>
              )}
            </button>
          ))}
        </div>
        <div className="mb-4 min-h-[16px]">
          {radarOnly && isSearching && (
            <p className="text-[11px]" style={{ color: '#F59E0B' }}>
              Поиск ищет по всем источникам — фильтр «Радар» временно не применяется
            </p>
          )}
        </div>

        {/* Tag enrichment card — показываем когда выбран тег */}
        {activeTagName && <TagEnrichment tagName={activeTagName} />}

        {/* TZ-286 Задача 7: кнопка подписки на гость-тег (фабричный).
            Два состояния: не подписан — призыв + «Подписаться»; подписан —
            «Вы подписаны на этот тег» + «Отписаться» (обратный путь обязателен). */}
        {resolvedTag && activeTagId === resolvedTag.tag_id && (
          <div className="flex items-center gap-3 mt-3 mb-1">
            <span className="text-[12px]" style={{ color: '#6B7280' }}>
              {resolvedTag.subscribed
                ? 'Вы подписаны на этот тег'
                : 'Платформенный тег — подпишитесь, чтобы он появился в вашем портфеле'}
            </span>
            {resolvedTag.subscribed ? (
              <button
                type="button"
                onClick={handleUnsubscribe}
                className="focusable px-4 py-1.5 rounded-full text-[12px] font-semibold transition-colors"
                style={{ backgroundColor: '#161616', border: '1px solid #222222', color: '#9CA3AF' }}
              >
                Отписаться
              </button>
            ) : (
              <button
                type="button"
                onClick={handleSubscribe}
                className="focusable px-4 py-1.5 rounded-full text-[12px] font-semibold transition-colors"
                style={{ backgroundColor: 'rgba(0,212,255,.12)', border: '1px solid #00D4FF', color: '#00D4FF' }}
              >
                Подписаться
              </button>
            )}
          </div>
        )}

        {/* TZ-283 Задача 6: страница тега — график → Итоги недели → Активность →
            «Вы не видели» → «История» (мокап v21). Чип ТЗ-260 удалён (Задача 7) —
            его функцию несёт зона «Вы не видели». */}
        {tagPageMode && activeTagId && activeTagName && (
          <>
            <div className="mt-2" />
            <TagChartBlock tagId={activeTagId} tagName={activeTagName} />
            <TagWeeklySummary tagId={activeTagId} tagName={activeTagName} />
            {/* loading зон ленты, пока грузятся /unread + /history */}
            {!historyLoaded && (
              <div className="flex items-center justify-center py-8">
                <div className="w-6 h-6 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
              </div>
            )}
            <TagActivityBlock
              tagId={activeTagId}
              tagName={activeTagName}
              onOpenArticle={(a) => {
                api.post(`/news/${a.id}/read`, {}).catch(() => {})
                queryClient.invalidateQueries({ queryKey: ['tagUnreadCounts'] })
                // TZ-283: локальный декремент пилюли + перенос «Вы не видели» → «История»
                if (activeTagId) {
                  setTags(prev => prev.map(t =>
                    t.tag_id === activeTagId && (t.unread_count ?? 0) > 0
                      ? { ...t, unread_count: (t.unread_count ?? 1) - 1 }
                      : t
                  ))
                  const wasUnseen = unseenArticles.some(x => x.id === a.id)
                  setUnseenArticles(prev => prev.filter(x => x.id !== a.id))
                  if (wasUnseen) {
                    const historyEntry = {
                      id: a.id,
                      slug: a.slug,
                      title_ru: a.title,
                      source: a.source,
                      published_at: a.published_at,
                    } as NewsArticle
                    setHistoryArticles(h => [historyEntry, ...h.filter(x => x.id !== a.id)].slice(0, 50))
                  }
                }
                navigate(`/news/${a.slug || a.id}`, { state: { background: location } })
              }}
            />
            {/* TZ-287: «Активность за год» — годовая сетка в стиле GitHub; не
                зависит от маппинга инструмента, гостю виден, пустой тег → нет блока */}
            <TagYearActivityBlock
              tagId={activeTagId}
              tagName={activeTagName}
              onOpenArticle={(a) => {
                api.post(`/news/${a.id}/read`, {}).catch(() => {})
                queryClient.invalidateQueries({ queryKey: ['tagUnreadCounts'] })
                if (activeTagId) {
                  setTags(prev => prev.map(t =>
                    t.tag_id === activeTagId && (t.unread_count ?? 0) > 0
                      ? { ...t, unread_count: (t.unread_count ?? 1) - 1 }
                      : t
                  ))
                  const wasUnseen = unseenArticles.some(x => x.id === a.id)
                  setUnseenArticles(prev => prev.filter(x => x.id !== a.id))
                  if (wasUnseen) {
                    const historyEntry = {
                      id: a.id,
                      slug: a.slug,
                      title_ru: a.title,
                      source: a.source,
                      published_at: a.published_at,
                    } as NewsArticle
                    setHistoryArticles(h => [historyEntry, ...h.filter(x => x.id !== a.id)].slice(0, 50))
                  }
                }
                navigate(`/news/${a.slug || a.id}`, { state: { background: location } })
              }}
            />

            {/* «Вы не видели» — непрочитанные по тегу (ТЗ-260 эндпоинт) */}
            <div className="tf-section">
              {unseenArticles.length > 0 ? (
                <>
                  <SearchSectionHeader
                    label="Вы не видели"
                    count={unseenArticles.length}
                    note="сортировка по дате · новые сверху"
                    cyan
                  />
                  <div className="news-feed-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {unseenArticles.map((article, i) => (
                      <CascadeStackCard
                        key={article.id}
                        flipId={article.id}
                        article={article}
                        onCardClick={() => handleCardClick(article)}
                        dataAttrs={{ 'data-newsfeed-card': article.id }}
                        className="cursor-pointer"
                      >
                        <NewsCard article={article} index={i} tagsMap={tagsMap} showChart={true} materials={materialsById[article.id]} unreadDot />
                      </CascadeStackCard>
                    ))}
                  </div>
                </>
              ) : historyLoaded && historyArticles.length > 0 ? (
                // всё прочитано — тонкая строка-подсказка, секция скрыта (мокап: зелёная галка)
                <div className="tf-note-line" style={{ margin: '0 2px' }}>
                  <Check size={14} style={{ color: '#34D399', flex: 'none' }} />
                  По этому тегу всё прочитано — ниже история
                </div>
              ) : null}
            </div>

            {/* «История» — прочитанные по тегу (TZ-283 /tags/:id/history) */}
            {historyLoaded && historyArticles.length > 0 && (
              <div className="tf-section">
                <SearchSectionHeader
                  label="История"
                  count={historyArticles.length}
                  note="уже просмотрено · притушено · последние 50"
                />
                {historyArticles.map(article => (
                  <div
                    key={article.id}
                    className="tf-hist-row"
                    onClick={() => handleCardClick(article)}
                  >
                    <span className="tf-hist-title">
                      {article.title_ru || article.title_original}
                    </span>
                    <span
                      className="text-[9px] font-semibold rounded-md"
                      style={{
                        padding: '2px 6px',
                        color: '#9CA3AF',
                        border: '1px solid rgba(255,255,255,.12)',
                        flex: 'none',
                      }}
                    >
                      {activeTagName}
                    </span>
                    <span className="tf-hist-meta">
                      <span>{article.source || '—'}</span>
                      <span>·</span>
                      <span>{relTime(article.published_at)}</span>
                    </span>
                  </div>
                ))}
              </div>
            )}
            {historyLoaded && historyArticles.length === 0 && (
              unseenArticles.length === 0 ? (
                // TZ-286: свежий фабричный тег без новостей — строка про историю
                // некорректна по смыслу
                <div className="tf-note-line" style={{ margin: '0 2px 120px' }}>
                  По этому тегу пока нет новостей — по мере публикаций они появятся здесь
                </div>
              ) : (
                <div className="tf-note-line" style={{ margin: '0 2px 120px' }}>
                  Истории просмотров пока нет — читайте ленту, прочитанное будет собираться здесь
                </div>
              )
            )}
          </>
        )}

        {/* News grid — обычная лента и поисковая выдача (без страницы тега) */}
        {!tagPageMode && (loading ? (
          <div className="flex items-center justify-center py-12">
            <div className="w-6 h-6 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
          </div>
        ) : articles.length > 0 ? (
          <>
            {/* ТЗ-213: раздел «Прямое сходство» — точные совпадения */}
            {filter.trim() && (
              <div className="mb-[120px] md:mb-[156px]">
                <SearchSectionHeader
                  label="Прямое сходство"
                  count={searchTotal ?? articles.length}
                  note="слова запроса есть в тексте · подсвечены"
                />
                <div className="news-feed-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                  {articles.map((article, i) => (
                    <CascadeStackCard
                      key={article.id}
                      flipId={article.id}
                      article={article}
                      onCardClick={() => handleCardClick(article)}
                      dataAttrs={{ 'data-newsfeed-card': article.id }}
                      className="cursor-pointer"
                    >
                      <NewsCard article={article} index={i} tagsMap={tagsMap} showChart={true} highlightQuery={filter.trim() ? filter : undefined} materials={materialsById[article.id]} />
                    </CascadeStackCard>
                  ))}
                </div>
                {/* ТЗ-213 v3: догрузка точных — «ещё 50» / «все» + счётчик */}
                {(searchTotal ?? 0) > articles.length && (
                  <div className="flex flex-wrap items-center gap-3 mt-6">
                    <button
                      type="button"
                      onClick={() => loadMoreExact(exactLimit + 50)}
                      disabled={exactLoading}
                      className="transition-all disabled:opacity-50"
                      style={{
                        background: 'transparent',
                        border: '1px solid rgba(0,212,255,.45)',
                        color: '#00D4FF',
                        borderRadius: 999,
                        padding: '9px 20px',
                        fontSize: 12.5,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.background = 'rgba(0,212,255,.1)'
                        e.currentTarget.style.boxShadow = '0 0 14px rgba(0,212,255,.18)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.background = 'transparent'
                        e.currentTarget.style.boxShadow = 'none'
                      }}
                    >
                      {exactLoading ? 'Загрузка…' : 'Показать ещё 50'}
                    </button>
                    <button
                      type="button"
                      onClick={() => loadMoreExact(searchTotal ?? articles.length)}
                      disabled={exactLoading}
                      className="transition-colors disabled:opacity-50"
                      style={{
                        background: 'transparent',
                        border: '1px solid rgba(255,255,255,.12)',
                        color: '#9CA3AF',
                        borderRadius: 999,
                        padding: '9px 20px',
                        fontSize: 12.5,
                        fontWeight: 600,
                        whiteSpace: 'nowrap',
                      }}
                      onMouseEnter={(e) => {
                        e.currentTarget.style.color = '#E5E7EB'
                        e.currentTarget.style.borderColor = 'rgba(255,255,255,.25)'
                      }}
                      onMouseLeave={(e) => {
                        e.currentTarget.style.color = '#9CA3AF'
                        e.currentTarget.style.borderColor = 'rgba(255,255,255,.12)'
                      }}
                    >
                      Показать все
                    </button>
                    <span className="order-3 w-full text-center md:order-none md:w-auto md:ml-auto" style={{ fontSize: 11, color: '#6B7280' }}>
                      показано {articles.length} из {searchTotal ?? articles.length}
                    </span>
                  </div>
                )}
              </div>
            )}
            {/* Обычная лента (без поиска) — без воздуха ТЗ-213 v3 */}
            {!filter.trim() && (
              <div className="news-feed-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                {articles.map((article, i) => (
                  <CascadeStackCard
                    key={article.id}
                    flipId={article.id}
                    article={article}
                    onCardClick={() => handleCardClick(article)}
                    dataAttrs={{ 'data-newsfeed-card': article.id }}
                    className="cursor-pointer"
                  >
                    <NewsCard article={article} index={i} tagsMap={tagsMap} showChart={true} materials={materialsById[article.id]} />
                  </CascadeStackCard>
                ))}
              </div>
            )}
          </>
        ) : semantic?.articles.length ? (
          /* ТЗ-213 v3: точных нет — строка + указатель на смысловой блок */
          filter.trim() && (
            <div className="text-center py-12" style={{ color: '#9CA3AF' }}>
              <p style={{ fontSize: 14 }}>Точных совпадений нет</p>
              <p className="mt-2" style={{ fontSize: 12, color: '#6B7280' }}>
                ↓ лучшие результаты по контекстному поиску ниже
              </p>
            </div>
          )
        ) : (
          <div className="text-center py-12 text-text-muted">
            <Newspaper size={32} className="mx-auto mb-3 opacity-40" />
            <p>{filter.trim() ? 'Ничего не найдено' : radarOnly ? 'Радар пока ничего не нашёл' : 'Новостей пока нет'}</p>
          </div>
        ))}

        {/* ТЗ-213 v3: раздел «По смыслу» — фиксированный блок «20 лучших»,
            пагинации нет */}
        {!loading && filter.trim() && semantic && semantic.articles.length > 0 && (
          <div className="mb-[120px] md:mb-[156px]">
            <SearchSectionHeader
              label="По смыслу"
              count={semantic.total}
              note="20 лучших по контекстному поиску"
              cyan
            />
            <div className="news-feed-grid grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
              {semantic.articles.map((article, i) => (
                <CascadeStackCard
                  key={article.id}
                  flipId={article.id}
                  article={article}
                  onCardClick={() => handleCardClick(article)}
                  dataAttrs={{ 'data-newsfeed-card': article.id }}
                  className="cursor-pointer"
                >
                  <NewsCard article={article} index={i} tagsMap={tagsMap} showChart={true} materials={materialsById[article.id]} />
                </CascadeStackCard>
              ))}
            </div>
          </div>
        )}

        {/* ТЗ-214: раздел «Курсы по теме» — карусель CourseCard 1:1 с витриной
            (паттерн .row-scroll); пусто → раздел скрыт целиком */}
        {!loading && filter.trim() && searchCourses && searchCourses.length > 0 && (
          <div className="mb-[120px] md:mb-[156px]">
            <SearchSectionHeader
              label="Курсы по теме"
              count={searchCourses.length}
              note="из образовательной платформы PULSE"
              cyan
            />
            <div className="row-scroll">
              {searchCourses.map((course, i) => (
                <CourseCard
                  key={course.slug}
                  course={course}
                  index={i}
                  // поисковый контекст: фильтра витрины нет — пилюля ведёт на витрину
                  onSelectCategory={() => navigate('/education')}
                />
              ))}
            </div>
          </div>
        )}

        {/* ТЗ-215: раздел «Уроки по теме» — компактные карточки уроков;
            клик → страница КУРСА (гейт урока не обходим); пусто → скрыт целиком */}
        {!loading && filter.trim() && searchLessons && searchLessons.length > 0 && (
          <div className="mb-[120px] md:mb-[156px]">
            <SearchSectionHeader
              label="Уроки по теме"
              count={searchLessons.length}
              note="конкретные материалы из курсов · открывается страница курса"
              cyan
            />
            <div className="row-scroll lessons">
              {searchLessons.map((lesson, i) => (
                <SearchLessonCard key={lesson.lesson_id} lesson={lesson} index={i} />
              ))}
            </div>
          </div>
        )}

        {/* ТЗ-101: панель каскада разворачивается под сеткой ленты */}
        <CascadeExpandContainer />

        {/* TZ-286: апгрейд-промпт при исчерпании лимита тегов (существующий паттерн) */}
        <PremiumPromptModal
          isOpen={!!limitPrompt}
          onClose={() => setLimitPrompt(null)}
          currentTags={limitPrompt?.current}
          limit={limitPrompt?.limit}
        />
      </div>
      </CascadeExpandProvider>
    </div>
  )
}
