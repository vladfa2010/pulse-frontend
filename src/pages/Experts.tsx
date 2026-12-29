/**
 * =============================================================================
 * PULSE — ТЗ-295: страница «Эксперты» (эпик ТЗ-182 этап 2)
 * =============================================================================
 *
 * Базовая лента TG-постов брокеров и экспертов — read-only клиент поверх
 * /api/hub (hub.ts). Без классификации (ТЗ-185), без саммари дня (ТЗ-188),
 * без бейджей прогнозов (ТЗ-187 — резерв data-slot="forecast" в карточке).
 *
 * Правовая рамка (ТЗ-182 §8): сервер отдаёт выжимку ≤ 200 символов + permalink;
 * полный текста поста на клиенте нет и не будет.
 *
 * Мокап: Мокап-ТЗ-295-лента-экспертов.html (4 состояния: лента / пусто-посты /
 * пусто-каналы / мобильный 375px).
 */

import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router'
import { useAuth } from '@/hooks/useAuth'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { api } from '@/lib/api'

// ─── Типы (контракт hub.ts) ─────────────────────────────────────────────────

interface HubChannel {
  id: string
  title: string
  username: string | null
  author_type: string
  post_count_30d: number
}

interface HubPost {
  id: string
  posted_at: string | null
  excerpt: string
  permalink: string | null
  edited: boolean
  channel: {
    id: string
    title: string
    username: string | null
    author_type: string
  }
}

// ТЗ-188: саммари дня «что в фокусе» (GET /api/hub/summary-daily)
interface SummaryTopic {
  name: string
  posts: number
  sentiment: 'positive' | 'negative' | 'neutral'
}

interface DailySummary {
  date: string
  payload: {
    topics: SummaryTopic[]
    sentiment_split: { positive: number; neutral: number; negative: number }
    focus_today: string
    forecasts_mentioned: { asset: string; summary: string; channel: string; permalink: string }[]
    truncated_count: number
  }
  posts_count: number
  model: string
  created_at: string
}

// ТЗ-188: клиентский фильтр типа поста (forecast_conditional/idea/news/noise
// в фильтр не выносим — ленточные типы по ТЗ)
const POST_TYPE_FILTERS = [
  { value: 'all', label: 'Все типы' },
  { value: 'forecast', label: 'Прогнозы' },
  { value: 'opinion', label: 'Мнения' },
  { value: 'review', label: 'Обзоры' },
  { value: 'trade', label: 'Сделки' },
] as const
type PostTypeFilter = (typeof POST_TYPE_FILTERS)[number]['value']

const TOPIC_SENTIMENT_COLOR: Record<string, string> = {
  positive: '#34D399',
  neutral: '#9CA3AF',
  negative: '#F87171',
}

const AUTHOR_TYPES = ['broker', 'influencer', 'company', 'blogger', 'gov'] as const
type AuthorType = (typeof AUTHOR_TYPES)[number]

const AUTHOR_LABELS: Record<AuthorType, string> = {
  broker: 'Брокеры',
  influencer: 'Инфлюенсеры',
  company: 'Компании',
  blogger: 'Блогеры',
  gov: 'Госструктуры',
}

const AUTHOR_BADGE: Record<string, { label: string; cls: string }> = {
  broker: { label: 'БРОКЕР', cls: 'bg-[rgba(6,182,212,.13)] text-[#06B6D4]' },
  influencer: { label: 'ИНФЛЮЕНСЕР', cls: 'bg-[rgba(245,158,11,.14)] text-[#F59E0B]' },
  company: { label: 'КОМПАНИЯ', cls: 'bg-[rgba(156,163,175,.13)] text-[#9CA3AF]' },
  blogger: { label: 'БЛОГЕР', cls: 'bg-[rgba(168,85,247,.14)] text-[#A855F7]' },
  gov: { label: 'ГОССТРУКТУРА', cls: 'bg-[rgba(59,130,246,.14)] text-[#3B82F6]' },
}

const PAGE_SIZE = 20

// ─── Относительное время (паттерн NewsFeed.tsx) ─────────────────────────────

function plural(n: number, forms: [string, string, string]): string {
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

// ─── Подтабы раздела (ТЗ-295 v2) ────────────────────────────────────────────

// Задел под ТЗ-187: контент подтабы — отдельный компонент, массив — здесь.
// Прогнозы/Рейтинг наполнятся без перестройки страницы и навигации.
const HUB_TABS: { id: HubTabId; label: string; soon?: boolean }[] = [
  { id: 'feed', label: 'Лента' },
  { id: 'forecasts', label: 'Прогнозы', soon: true },
  { id: 'rating', label: 'Рейтинг', soon: true },
]

type HubTabId = 'feed' | 'forecasts' | 'rating'

// ─── Блок саммари дня (ТЗ-188) ──────────────────────────────────────────────
// Саммари нет (404 / ещё не собрано) → блок не рендерится: лента без пустой
// карточки. posts_count < 10 → доп. дисклеймер «мало данных».

function DailySummaryBlock() {
  const [summary, setSummary] = useState<DailySummary | null>(null)

  useEffect(() => {
    let cancelled = false
    api.get('/hub/summary-daily')
      .then((d) => { if (!cancelled && d?.payload) setSummary(d) })
      .catch(() => { if (!cancelled) setSummary(null) }) // 404 — норма, блок скрыт
    return () => { cancelled = true }
  }, [])

  if (!summary) return null

  const { payload, posts_count, date } = summary
  const split = payload.sentiment_split || { positive: 0, neutral: 0, negative: 0 }
  const splitTotal = Math.max(1e-9, split.positive + split.neutral + split.negative)
  const dateLabel = new Date(`${date}T12:00:00`).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })

  return (
    <section
      aria-label="Саммари дня"
      className="bg-[#0E0E0E] border border-[rgba(255,255,255,.07)] rounded-lg px-[18px] py-4 mb-4"
    >
      <div className="flex items-center gap-2 mb-3 flex-wrap">
        <h2 className="text-[15px] font-semibold text-[#E5E7EB]">Что в фокусе</h2>
        <span className="text-[12px] text-[#6B7280]">· {dateLabel}</span>
        {payload.truncated_count > 0 && (
          <span className="text-[11px] text-[#6B7280]">анализ последних 100 из {posts_count + payload.truncated_count} постов</span>
        )}
      </div>

      {/* О чём говорят: топ-темы чипами */}
      {payload.topics?.length > 0 && (
        <div className="mb-3">
          <div className="text-[12px] text-[#6B7280] mb-1.5">О чём говорят</div>
          <div className="flex flex-wrap gap-1.5">
            {payload.topics.map((t) => (
              <span
                key={t.name}
                className="text-[12px] px-2.5 py-1 rounded-full border border-[rgba(255,255,255,.07)] bg-[#111111] text-[#9CA3AF]"
              >
                {t.name} <span style={{ color: TOPIC_SENTIMENT_COLOR[t.sentiment] || '#9CA3AF' }}>· {t.posts}</span>
              </span>
            ))}
          </div>
        </div>
      )}

      {/* Баланс тональности: полоса пропорций */}
      <div className="mb-3">
        <div className="text-[12px] text-[#6B7280] mb-1.5">Баланс тональности</div>
        <div className="flex h-2 rounded-full overflow-hidden bg-[#111111]">
          <div style={{ width: `${(split.positive / splitTotal) * 100}%`, backgroundColor: '#34D399' }} />
          <div style={{ width: `${(split.neutral / splitTotal) * 100}%`, backgroundColor: '#4B5563' }} />
          <div style={{ width: `${(split.negative / splitTotal) * 100}%`, backgroundColor: '#F87171' }} />
        </div>
        <div className="flex gap-3 mt-1.5 text-[11.5px] text-[#9CA3AF]">
          <span><span className="text-[#34D399]">{(split.positive * 100).toFixed(0)}%</span> позитив</span>
          <span><span className="text-[#9CA3AF]">{(split.neutral * 100).toFixed(0)}%</span> нейтрально</span>
          <span><span className="text-[#F87171]">{(split.negative * 100).toFixed(0)}%</span> негатив</span>
        </div>
      </div>

      {/* В фокусе сегодня */}
      {payload.focus_today && (
        <div className="mb-3">
          <div className="text-[12px] text-[#6B7280] mb-1">В фокусе сегодня</div>
          <p className="text-[13.5px] text-[#E5E7EB] whitespace-pre-wrap">{payload.focus_today}</p>
        </div>
      )}

      {/* Прогнозы дня: тикер — суть — канал — ссылка ↗ */}
      {payload.forecasts_mentioned?.length > 0 && (
        <div className="mb-3">
          <div className="text-[12px] text-[#6B7280] mb-1.5">Прогнозы дня</div>
          <ul className="space-y-1.5">
            {payload.forecasts_mentioned.map((f, i) => (
              <li key={`${f.asset}-${i}`} className="text-[13px] text-[#E5E7EB] flex items-baseline gap-2 flex-wrap">
                <span className="font-semibold text-[#00D4FF]">{f.asset}</span>
                <span className="text-[#E5E7EB]">{f.summary}</span>
                <span className="text-[12px] text-[#6B7280]">{f.channel}</span>
                <a
                  href={f.permalink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[12.5px] text-[#00D4FF] hover:underline whitespace-nowrap"
                >
                  ↗
                </a>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Дисклеймеры */}
      <p className="text-[11.5px] text-[#6B7280]">
        Автоматическая выжимка мнений, не инвестиционная рекомендация
        {posts_count < 10 && <span className="text-[#F59E0B]"> · мало данных, саммари предварительное</span>}
      </p>
    </section>
  )
}

// ─── Лента (тело v1, ТЗ-295; ТЗ-188: саммари + фильтр типа) ─────────────────

function FeedTab() {
  const { isLoggedIn } = useAuth()

  const [channels, setChannels] = useState<HubChannel[]>([])
  const [posts, setPosts] = useState<HubPost[]>([])
  const [typeFilter, setTypeFilter] = useState<AuthorType | 'all'>('all')
  const [channelFilter, setChannelFilter] = useState<string>('all')
  // ТЗ-188: фильтр типа поста (маппинг на параметр type API)
  const [postTypeFilter, setPostTypeFilter] = useState<PostTypeFilter>('all')
  const [loading, setLoading] = useState(false)
  const [loaded, setLoaded] = useState(false)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  // Гостевой гейт — на уровне страницы (Experts); здесь только данные.

  // Список активных каналов для фильтра.
  useEffect(() => {
    if (!isLoggedIn) return
    api.get('/hub/channels')
      .then((d) => setChannels(Array.isArray(d?.channels) ? d.channels : []))
      .catch(() => setChannels([]))
  }, [isLoggedIn])

  // Первая страница ленты + сброс при смене фильтров.
  useEffect(() => {
    if (!isLoggedIn) return
    let cancelled = false
    setLoading(true)
    setError(false)
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: '0' })
    if (typeFilter !== 'all') params.set('author_type', typeFilter)
    if (channelFilter !== 'all') params.set('channel_id', channelFilter)
    if (postTypeFilter !== 'all') params.set('type', postTypeFilter)
    api.get(`/hub/feed?${params.toString()}`)
      .then((d) => {
        if (cancelled) return
        const list = Array.isArray(d?.posts) ? d.posts : []
        setPosts(list)
        setHasMore(list.length === PAGE_SIZE)
        setLoaded(true)
      })
      .catch(() => {
        if (cancelled) return
        setPosts([])
        setHasMore(false)
        setLoaded(true)
        setError(true)
      })
      .finally(() => { if (!cancelled) setLoading(false) })
    return () => { cancelled = true }
  }, [isLoggedIn, typeFilter, channelFilter, postTypeFilter, reloadKey])

  const loadMore = () => {
    // Снапшот фильтров: ответ не должен дописаться после смены фильтра —
    // иначе посты старой выдачи попадут в новую (дедуп по id не спасает).
    const snapType = typeFilter
    const snapChannel = channelFilter
    const snapPostType = postTypeFilter
    const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(posts.length) })
    if (snapType !== 'all') params.set('author_type', snapType)
    if (snapChannel !== 'all') params.set('channel_id', snapChannel)
    if (snapPostType !== 'all') params.set('type', snapPostType)
    setLoading(true)
    api.get(`/hub/feed?${params.toString()}`)
      .then((d) => {
        if (snapType !== typeFilter || snapChannel !== channelFilter || snapPostType !== postTypeFilter) return
        const list = Array.isArray(d?.posts) ? d.posts : []
        setPosts((prev) => {
          const seen = new Set(prev.map((p) => p.id))
          return [...prev, ...list.filter((p: HubPost) => !seen.has(p.id))]
        })
        setHasMore(list.length === PAGE_SIZE)
      })
      .catch(() => setHasMore(false))
      .finally(() => setLoading(false))
  }

  const noChannels = loaded && channels.length === 0
  const noPosts = loaded && channels.length > 0 && posts.length === 0 && !error

  return (
    <>

      {/* ТЗ-188: блок саммари дня наверху ленты (саммари нет — не рендерится) */}
      <DailySummaryBlock />

      {/* Фильтры: чипы author_type + тип поста + выбор канала (скрыты, пока каналов нет — мокап, состояние 3) */}
      {!noChannels && (
      <div className="flex flex-wrap items-center gap-2 mt-[22px] mb-[18px]">
        <button
          type="button"
          onClick={() => setTypeFilter('all')}
          className={`text-[12.5px] px-3.5 py-1.5 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D4FF]/50 ${
            typeFilter === 'all'
              ? 'bg-[rgba(0,212,255,.12)] border-[rgba(0,212,255,.5)] text-[#00D4FF] font-semibold'
              : 'border-[rgba(255,255,255,.07)] bg-[#0E0E0E] text-[#9CA3AF] hover:text-[#E5E7EB] hover:border-[rgba(255,255,255,.16)]'
          }`}
        >
          Все
        </button>
        {AUTHOR_TYPES.map((t) => (
          <button
            key={t}
            type="button"
            onClick={() => setTypeFilter(t)}
            className={`text-[12.5px] px-3.5 py-1.5 rounded-full border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D4FF]/50 ${
              typeFilter === t
                ? 'bg-[rgba(0,212,255,.12)] border-[rgba(0,212,255,.5)] text-[#00D4FF] font-semibold'
                : 'border-[rgba(255,255,255,.07)] bg-[#0E0E0E] text-[#9CA3AF] hover:text-[#E5E7EB] hover:border-[rgba(255,255,255,.16)]'
            }`}
          >
            {AUTHOR_LABELS[t]}
          </button>
        ))}
        <select
          value={postTypeFilter}
          onChange={(e) => setPostTypeFilter(e.target.value as PostTypeFilter)}
          className="text-[12.5px] px-3 py-[7px] rounded-lg border border-[rgba(255,255,255,.07)] bg-[#0E0E0E] text-[#9CA3AF] cursor-pointer focus-visible:outline-none focus-visible:border-[#00D4FF]/50"
          aria-label="Тип поста"
        >
          {POST_TYPE_FILTERS.map((t) => (
            <option key={t.value} value={t.value}>{t.label}</option>
          ))}
        </select>
        <select
          value={channelFilter}
          onChange={(e) => setChannelFilter(e.target.value)}
          className="ml-auto sm:ml-auto w-full sm:w-auto text-[12.5px] px-3 py-[7px] rounded-lg border border-[rgba(255,255,255,.07)] bg-[#0E0E0E] text-[#9CA3AF] cursor-pointer order-last sm:order-none focus-visible:outline-none focus-visible:border-[#00D4FF]/50"
          aria-label="Канал"
        >
          <option value="all">Все каналы</option>
          {channels.map((c) => (
            <option key={c.id} value={c.id}>{c.title}</option>
          ))}
        </select>
      </div>
      )}

      {/* Первая загрузка — спиннер по паттерну NewsFeed */}
      {loading && posts.length === 0 && !noChannels && (
        <div className="flex items-center justify-center py-12">
          <div className="w-6 h-6 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
        </div>
      )}

      {/* Пустые состояния (мокап, состояния 2 и 3) */}
      {noChannels && (
        <div className="text-center pt-[110px] pb-8 text-[#6B7280]">
          <div className="w-[52px] h-[52px] mx-auto mb-4 rounded-[14px] bg-[#0E0E0E] border border-[rgba(255,255,255,.07)] flex items-center justify-center text-[#9CA3AF]">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M12 16v-4M12 8h.01" />
            </svg>
          </div>
          <div className="text-[#E5E7EB] text-[16px] font-semibold mb-1.5">Эксперты скоро подключатся</div>
          <p className="text-[13.5px] max-w-[380px] mx-auto">
            Каналы брокеров и аналитиков подключаются — скоро здесь появятся мнения и обзоры.
          </p>
        </div>
      )}

      {noPosts && (
        <div className="text-center pt-[90px] pb-8 text-[#6B7280]">
          <div className="w-[52px] h-[52px] mx-auto mb-4 rounded-[14px] bg-[#0E0E0E] border border-[rgba(255,255,255,.07)] flex items-center justify-center text-[#9CA3AF]">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z" />
            </svg>
          </div>
          <div className="text-[#E5E7EB] text-[16px] font-semibold mb-1.5">Пока тихо</div>
          <p className="text-[13.5px] max-w-[380px] mx-auto">
            Новые посты появятся после синхронизации каналов — инжест запускается каждые 5 минут.
          </p>
        </div>
      )}

      {error && (
        <div className="text-center pt-[90px] pb-8 text-[#6B7280]">
          <div className="w-[52px] h-[52px] mx-auto mb-4 rounded-[14px] bg-[#0E0E0E] border border-[rgba(255,255,255,.07)] flex items-center justify-center text-[#9CA3AF]">
            <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">
              <circle cx="12" cy="12" r="10" />
              <path d="M12 8v4M12 16h.01" />
            </svg>
          </div>
          <div className="text-[#E5E7EB] text-[16px] font-semibold mb-1.5">Не удалось загрузить ленту</div>
          <p className="text-[13.5px]">Проверьте соединение и попробуйте снова.</p>
          <button
            type="button"
            onClick={() => setReloadKey((k) => k + 1)}
            className="mt-4 text-[13px] text-[#9CA3AF] bg-[#0E0E0E] border border-[rgba(255,255,255,.07)] rounded-lg px-[22px] py-[9px] cursor-pointer hover:text-[#E5E7EB] hover:border-[rgba(255,255,255,.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D4FF]/50"
          >
            Повторить
          </button>
        </div>
      )}

      {/* Лента */}
      {posts.map((post) => {
        const badge = AUTHOR_BADGE[post.channel.author_type] ?? AUTHOR_BADGE.company
        return (
          <article
            key={post.id}
            className="bg-[#0E0E0E] border border-[rgba(255,255,255,.07)] rounded-lg px-[18px] py-4 mb-3"
          >
            <div className="flex items-center gap-2 mb-2 flex-wrap">
              <span className="text-[13px] font-semibold text-[#E5E7EB]">{post.channel.title}</span>
              {post.channel.username && (
                <span className="text-[12px] text-[#6B7280]">@{post.channel.username}</span>
              )}
              <span className={`text-[10.5px] font-semibold tracking-[.03em] px-[9px] py-[2.5px] rounded-full ${badge.cls}`}>
                {badge.label}
              </span>
              {post.posted_at && (
                <span className="ml-auto text-[12px] text-[#6B7280] whitespace-nowrap">{relTime(post.posted_at)}</span>
              )}
            </div>
            <p className="text-[14px] text-[#E5E7EB] whitespace-pre-wrap">{post.excerpt}</p>
            {post.edited && (
              <p className="text-[11.5px] text-[#F59E0B] mt-2">обновлено в TG · в ленте первая версия поста</p>
            )}
            {/* Резерв под бейдж прогноза ТЗ-187 — сейчас пусто, место зарезервировано */}
            <div data-slot="forecast" />
            <div className="flex items-center gap-3.5 mt-3">
              {post.permalink && (
                <a
                  href={post.permalink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-[12.5px] text-[#00D4FF] inline-flex items-center gap-1 hover:underline"
                >
                  оригинал ↗
                </a>
              )}
            </div>
          </article>
        )
      })}

      {hasMore && !loading && (
        <button
          type="button"
          onClick={loadMore}
          className="block mx-auto mt-[22px] text-[13px] text-[#9CA3AF] bg-[#0E0E0E] border border-[rgba(255,255,255,.07)] rounded-lg px-[22px] py-[9px] cursor-pointer hover:text-[#E5E7EB] hover:border-[rgba(255,255,255,.16)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D4FF]/50"
        >
          Загрузить ещё
        </button>
      )}
      {loading && posts.length > 0 && (
        <p className="text-center text-[13px] text-[#6B7280] mt-[22px]">Загружаем…</p>
      )}
    </>
  )
}

// ─── Страница «Эксперты» (раздел с подтабами, ТЗ-295 v2) ───────────────────

export default function Experts() {
  const { isLoggedIn, isLoading: isAuthLoading } = useAuth()
  const { open: openAuthModal } = useAuthModal()
  const [searchParams, setSearchParams] = useSearchParams()

  // Гость: модалка входа с возвратом на страницу (паттерн ActivityMap.tsx).
  useEffect(() => {
    if (isAuthLoading) return
    if (!isLoggedIn) {
      openAuthModal('login', { returnUrl: '/experts' })
    }
  }, [isAuthLoading, isLoggedIn, openAuthModal])

  // Активная подтаба из ?tab= (паттерн админки); неизвестные/disabled → feed.
  const rawTab = searchParams.get('tab')
  const activeTab: HubTabId = HUB_TABS.some((t) => t.id === rawTab && !t.soon) ? (rawTab as HubTabId) : 'feed'

  const selectTab = (tab: HubTabId) => {
    const meta = HUB_TABS.find((t) => t.id === tab)
    if (!meta || meta.soon) return // disabled-подтабы URL не меняют
    if (tab === activeTab) return
    setSearchParams((prev) => {
      const next = new URLSearchParams(prev)
      next.set('tab', tab)
      return next
    })
  }

  return (
    <div className="mx-auto w-full max-w-[720px] px-4 sm:px-5 pt-24 pb-16">
      <h1 className="text-[22px] sm:text-[26px] font-bold tracking-[-0.01em]">Эксперты</h1>
      <p className="text-[13.5px] text-[#6B7280] mt-1.5">
        Мнения и аналитика из Telegram-каналов брокеров и экспертов
      </p>

      {/* Подтаб-бар раздела: Лента / Прогнозы (скоро) / Рейтинг (скоро) */}
      <div className="flex items-center gap-1 mt-5 mb-6 border-b border-[rgba(255,255,255,.07)]" role="tablist">
        {HUB_TABS.map((tab) => {
          const active = tab.id === activeTab
          const base = 'text-[13.5px] px-3.5 py-2.5 -mb-px border-b-2 transition-colors whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00D4FF]/50'
          if (tab.soon) {
            return (
              <span
                key={tab.id}
                role="tab"
                aria-disabled="true"
                aria-selected="false"
                className={`${base} border-transparent text-[#6B7280] cursor-default`}
              >
                {tab.label}
                <span className="hidden min-[380px]:inline text-[10.5px] text-[#4B5563] ml-1.5">· скоро</span>
              </span>
            )
          }
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => selectTab(tab.id)}
              className={`${base} cursor-pointer ${
                active
                  ? 'border-[#00D4FF] text-[#00D4FF] font-semibold'
                  : 'border-transparent text-[#9CA3AF] hover:text-[#E5E7EB]'
              }`}
            >
              {tab.label}
            </button>
          )
        })}
      </div>

      {/* Контент активной подтабы; ТЗ-187 добавит ForecastsTab/RatingTab сюда */}
      {activeTab === 'feed' && <FeedTab />}
    </div>
  )
}
