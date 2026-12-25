import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { motion } from 'framer-motion'
import { TrendingUp, TrendingDown, Minus, Shield, ShieldCheck, ShieldAlert, ShieldOff, Lock, BookOpen } from 'lucide-react'
import { SentimentTooltip } from './SentimentTooltip'
import { AmbientBackground, type AmbientStyle } from './AmbientBackground'
import { useAuth } from '@/hooks/useAuth'
import { isFeatureAccessible } from '@/lib/subscription'
import { api } from '@/lib/api'
import { NEWS_CHART_STALE_TIME } from '@/lib/newsChart'
import NewsReactionChart from './NewsReactionChart'
import { getStackLayout } from '@/lib/cascadeStack'
import { highlightQuery as renderHighlighted } from '@/lib/highlight'
import { displayNewsSource } from '@/lib/newsSource'
import { useCascadeExpand } from '@/components/CascadeExpandProvider'
import type { NewsArticle } from '@/types/news'
import type { InstrumentChart } from '@/lib/newsChart'

interface NewsCardProps {
  article: NewsArticle
  index?: number
  tagLabel?: string
  tagsMap?: Map<string, string>  // ← tag_id → tag_name для отображения всех тегов
  variant?: 'portrait' | 'landscape'
  ambientStyle?: AmbientStyle
  showChart?: boolean  // TZ-3.2: price-reaction chart; секция декларирует явно, default false
  // ТЗ-161: поисковый запрос для подсветки вхождений в заголовке (лента в режиме поиска)
  highlightQuery?: string
  // ТЗ-100: клик по чипу каскада. Пробрасывается снаружи (карусель/лента);
  // при отсутствии пропа — контекст разъезда ТЗ-101 (провайдер в NewsCarousel
  // /NewsFeed): разъезд панели под каруселью или interim-navigate под флагом.
  onCascadeClick?: (clusterId: string) => void
  // ТЗ-229: счётчики материалов к новости (уроки+курсы по смыслу) — чип «по теме»
  materials?: { lessons: number; courses: number }
  // TZ-283: точка непрочитанного в мета-строке (зона «Вы не видели» тег-ленты)
  unreadDot?: boolean
}

const sentimentConfig = {
  positive: {
    // Liquid glass: зелёное свечение снизу
    glassBg: 'linear-gradient(180deg, rgba(52,211,153,0.06) 0%, rgba(52,211,153,0.02) 100%)',
    glassBorder: 'rgba(52, 211, 153, 0.15)',
    glassBorderHover: 'rgba(52, 211, 153, 0.35)',
    glowShadow: '0 4px 20px -4px rgba(52, 211, 153, 0.15), inset 0 -1px 0 0 rgba(52, 211, 153, 0.1)',
    glowShadowHover: '0 8px 30px -4px rgba(52, 211, 153, 0.25), inset 0 -1px 0 0 rgba(52, 211, 153, 0.2)',
    icon: TrendingUp,
    label: 'Позитив',
    color: '#34D399',
    badgeBg: 'rgba(52, 211, 153, 0.12)',
  },
  negative: {
    // Liquid glass: красное свечение снизу
    glassBg: 'linear-gradient(180deg, rgba(239,68,68,0.06) 0%, rgba(239,68,68,0.02) 100%)',
    glassBorder: 'rgba(239, 68, 68, 0.15)',
    glassBorderHover: 'rgba(239, 68, 68, 0.35)',
    glowShadow: '0 4px 20px -4px rgba(239, 68, 68, 0.15), inset 0 -1px 0 0 rgba(239, 68, 68, 0.1)',
    glowShadowHover: '0 8px 30px -4px rgba(239, 68, 68, 0.25), inset 0 -1px 0 0 rgba(239, 68, 68, 0.2)',
    icon: TrendingDown,
    label: 'Негатив',
    color: '#EF4444',
    badgeBg: 'rgba(239, 68, 68, 0.12)',
  },
  neutral: {
    // Liquid glass: нейтральное, без цветного свечения
    glassBg: 'linear-gradient(180deg, rgba(255,255,255,0.03) 0%, rgba(255,255,255,0.01) 100%)',
    glassBorder: 'rgba(255, 255, 255, 0.08)',
    glassBorderHover: 'rgba(255, 255, 255, 0.20)',
    glowShadow: '0 2px 12px -4px rgba(0, 0, 0, 0.3)',
    glowShadowHover: '0 4px 20px -4px rgba(0, 0, 0, 0.4)',
    icon: Minus,
    label: 'Нейтрально',
    color: '#9CA3AF',
    badgeBg: 'rgba(156, 163, 175, 0.10)',
  },
}

const easeOutExpo: [number, number, number, number] = [0.16, 1, 0.3, 1]

// Все теги статьи: первые 3 + +N, полный список в title (hover tooltip)
function formatTags(article: NewsArticle, tagsMap?: Map<string, string>): { display: string; full: string } | null {
  const ids = article.matched_tags
  if (!ids || ids.length === 0) return null
  // ТЗ-46: при пустом tagsMap не рендерим сырые id (офз_26238) — дождёмся портфеля.
  // tagLabel, если передан, используется как fallback на уровне компонента.
  if (!tagsMap || tagsMap.size === 0) return null
  const names = ids.map(id => tagsMap.get(id) || id)
  const full = names.join(' · ')
  const display = names.length > 3 ? `${names.slice(0, 3).join(' · ')} +${names.length - 3}` : full
  return { display, full }
}

function FactCheckIcon({ article }: { article: NewsArticle }) {
  const { isLoggedIn, user } = useAuth()
  const isPremium = isLoggedIn && isFeatureAccessible(user, 'factcheck')

  // Результат факт-чекинга v4 виден всем
  if (
    article.fact_check_status === 'checked' &&
    article.fact_check_result &&
    article.fact_check_result.version === 4
  ) {
    const result = article.fact_check_result
    const checkedAt = result.checked_at ? new Date(result.checked_at) : null
    const isStale = checkedAt ? Date.now() - checkedAt.getTime() > 24 * 60 * 60 * 1000 : false

    const label = result.assessment?.credibility_label || 'Средняя'

    let icon = <Shield size={16} style={{ color: '#9CA3AF' }} />
    let title = 'Проверено'

    if (result.error) {
      icon = <ShieldOff size={16} style={{ color: '#F97316' }} />
      title = 'Ошибка проверки'
    } else if (label === 'Высокая') {
      icon = <ShieldCheck size={16} style={{ color: '#22C55E' }} />
      title = 'Высокая достоверность'
    } else if (label === 'Средняя') {
      icon = <ShieldAlert size={16} style={{ color: '#EAB308' }} />
      title = 'Средняя достоверность'
    } else if (label === 'Низкая') {
      icon = <ShieldAlert size={16} style={{ color: '#F97316' }} />
      title = 'Низкая достоверность'
    } else if (label === 'Критическая') {
      icon = <ShieldOff size={16} style={{ color: '#EF4444' }} />
      title = 'Критическая достоверность'
    }

    return (
      <div
        className="absolute bottom-2 right-2 z-10"
        title={isStale ? `${title} — результат устарел` : title}
        style={{ opacity: isStale ? 0.5 : 1 }}
      >
        {icon}
      </div>
    )
  }

  // Teaser for non-premium when not checked
  if (!isPremium) {
    return (
      <div className="absolute bottom-2 right-2 z-10" title="Факт-чекинг доступен на Premium">
        <div className="flex items-center" style={{ opacity: 0.4 }}>
          <Shield size={16} style={{ color: '#9CA3AF' }} />
          <Lock size={10} style={{ color: '#9CA3AF', marginLeft: -6 }} />
        </div>
      </div>
    )
  }

  return null
}

// ТЗ-100: чип каскада «k из N» (иконка слоёв; у растущего — пульс-точка).
function CascadeChip({ article, onClick }: { article: NewsArticle; onClick?: (e: React.MouseEvent<HTMLSpanElement>) => void }) {
  if (!article.cluster_id || !article.cluster_position || !article.cluster_size) return null
  return (
    <span
      className={`cascade-chip${onClick ? ' hover:bg-[#00D4FF]/20' : ''}`}
      title={`Каскад из ${article.cluster_size} новостей — открыть`}
      onClick={onClick}
    >
      {article.cluster_growing ? (
        <span className="cascade-chip__pulse" />
      ) : (
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M12 2 2 7l10 5 10-5-10-5z" />
          <path d="m2 12 10 5 10-5" />
          <path d="m2 17 10 5 10-5" />
        </svg>
      )}
      каскад · {article.cluster_position} из {article.cluster_size}
    </span>
  )
}

// ТЗ-100: серый pending-чип «···» — новость ещё не кластеризована (первые 15 мин).
function PendingChip() {
  return (
    <span className="cascade-pending-chip ml-auto" title="Кластеризация ещё проверяет эту новость">
      <span className="cascade-pending-chip__dot" />
      <span className="cascade-pending-chip__dot" />
      <span className="cascade-pending-chip__dot" />
    </span>
  )
}

export default function NewsCard({ article, index = 0, tagLabel, tagsMap, variant = 'portrait', ambientStyle, showChart = false, onCascadeClick, highlightQuery, materials, unreadDot = false }: NewsCardProps) {
  const tagsResult = formatTags(article, tagsMap)
  const allTags = tagsResult?.display || tagLabel || null
  const allTagsFull = tagsResult?.full || tagLabel || null
  const sentiment = article.sentiment || 'neutral'
  const config = sentimentConfig[sentiment]
  const SentimentIcon = config.icon

  const cardRef = useRef<HTMLDivElement>(null)
  const [visible, setVisible] = useState(false)

  useEffect(() => {
    if (!showChart || visible) return
    const el = cardRef.current
    if (!el) return
    const io = new IntersectionObserver(
      (entries) => { if (entries[0]?.isIntersecting) { setVisible(true); io.disconnect() } },
      { rootMargin: '200px' }
    )
    io.observe(el)
    return () => io.disconnect()
  }, [showChart, visible])

  const { data: chart } = useQuery<{ published_at: string; instruments: InstrumentChart[] }>({
    queryKey: ['newsChart', article.id],
    queryFn: () => api.get(`/market/news-chart?news_id=${encodeURIComponent(article.id)}`),
    enabled: showChart && visible,
    staleTime: NEWS_CHART_STALE_TIME,
    retry: false,
  })

  const [activeIns, setActiveIns] = useState(0)

  // ТЗ-3.6: ресет активного инструмента при смене статьи (на случай реюза без remount)
  useEffect(() => { setActiveIns(0) }, [article.id])

  // ТЗ-3.6: безопасный акцессор активного инструмента
  const activeInstrument = chart?.instruments?.[activeIns] ?? chart?.instruments?.[0]

  // Show sentiment badge ONLY for real LLM analysis, not keyword fallback or errors
  const hasRealSentiment = article.sentiment_source === 'llm' || article.sentiment_source === 'llm-partial'

  const published = new Date(article.published_at)
  const minutes = Math.floor((Date.now() - published.getTime()) / 60000)
  const timeAgo =
    minutes < 60 ? `${minutes} мин` :
    minutes < 1440 ? `${Math.floor(minutes / 60)} ч` :
    `${Math.floor(minutes / 1440)} д`

  // ТЗ-100: каскадные поля. Слои живут в CascadeStackCard (снаружи), здесь —
  // чип «k из N», pending «···» и акцентная рамка/свечение карточки каскада.
  const cascadeCtx = useCascadeExpand()
  const cascadeClickHandler = onCascadeClick ?? cascadeCtx?.handleCascadeClick
  const stackLayout = getStackLayout(article, variant)
  const cascadeChip = (
    <CascadeChip
      article={article}
      onClick={cascadeClickHandler && article.cluster_id
        ? (e) => { e.stopPropagation(); cascadeClickHandler(article.cluster_id!) }
        : undefined}
    />
  )
  // Показывать чип (CascadeChip сам рендерит null без кластера — строку
  // внизу карточки рисуем только когда чип реально есть)
  const hasCascade = !!(article.cluster_id && article.cluster_position && article.cluster_size)
  // ТЗ-229: чип «материалы по теме» — в тот же мета-ряд, что чип каскада.
  // Плюрализация в title обязательна («1 урок, 2 курса» — регрессия
  // «· 5 новости» ТЗ-226 не повторяем). Не интерактивен: клик по карточке
  // и так ведёт в модалку новости, где блок «Материалы по теме».
  const materialsChip = (() => {
    const total = (materials?.lessons ?? 0) + (materials?.courses ?? 0)
    if (total <= 0) return null
    const decl = (n: number, one: string, few: string, many: string) => {
      const m = n % 10, h = n % 100
      if (m === 1 && h !== 11) return one
      if (m >= 2 && m <= 4 && (h < 10 || h >= 20)) return few
      return many
    }
    const parts: string[] = []
    if (materials!.lessons > 0) parts.push(`${materials!.lessons} ${decl(materials!.lessons, 'урок', 'урока', 'уроков')}`)
    if (materials!.courses > 0) parts.push(`${materials!.courses} ${decl(materials!.courses, 'курс', 'курса', 'курсов')}`)
    return (
      <span
        className="cascade-chip"
        style={{ color: 'rgba(167,139,250,0.85)', borderColor: 'rgba(167,139,250,0.3)', background: 'rgba(167,139,250,0.07)' }}
        title={`По теме: ${parts.join(', ')}`}
      >
        <BookOpen size={10} />
        {total}
      </span>
    )
  })()
  // Граница карточки каскада: rgba(0,212,255,.30), hover → .55 (ТЗ-105: у всех
  // карт каскада, не только первоисточника — единый язык «это карточка каскада»;
  // позиция читается из чипа).
  const cardBorder = stackLayout.inCluster ? 'rgba(0,212,255,.30)' : config.glassBorder
  const cardBorderHover = stackLayout.inCluster ? 'rgba(0,212,255,.55)' : config.glassBorderHover
  // Свечение — сантиментное. Cyan-свечение каскада рисует подложка под слоями
  // стопки (CascadeStackCard + ::before, ТЗ-108) — box-shadow карточки поверх
  // слоёв заливал линии хвоста.

  // ─── ТЗ-123 (Android TV): фокус с пульта = hover-визуал; Enter/Space = клик ───
  // onClick по карточке ловит обёртка .cascade-card-wrap (CascadeStackCard —
  // хозяин клика по ТЗ-100 §2.4), поэтому активация с клавиатуры делегирует
  // ей нативный .click().
  const setHoverLook = (el: HTMLElement) => {
    el.style.borderColor = cardBorderHover
    el.style.boxShadow = config.glowShadowHover
  }
  const resetHoverLook = (el: HTMLElement) => {
    el.style.borderColor = cardBorder
    el.style.boxShadow = config.glowShadow
  }
  const handleCardKeyDown = (e: React.KeyboardEvent<HTMLElement>) => {
    if (e.key !== 'Enter' && e.key !== ' ') return
    e.preventDefault()
    const wrap = e.currentTarget.closest('.cascade-card-wrap') as HTMLElement | null
    wrap?.click()
  }

  // ─── 16:9 Landscape variant (wide card) ─────────────────────────────
  if (variant === 'landscape') {
    return (
      <motion.article
        ref={cardRef}
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.35, delay: index * 0.06, ease: easeOutExpo }}
        className="focusable flex-shrink-0 w-[85vw] sm:w-[425px] h-[225px] rounded-xl overflow-hidden cursor-pointer group relative
                   transition-all duration-300 hover:scale-[1.02] hover:-translate-y-0.5 gpu-layer"
        style={{
          background: config.glassBg,
          border: `1px solid ${cardBorder}`,
          boxShadow: config.glowShadow,
          backdropFilter: 'blur(12px) saturate(180%)',
          WebkitBackdropFilter: 'blur(12px) saturate(180%)',
        }}
        tabIndex={0}
        onFocus={e => setHoverLook(e.currentTarget)}
        onBlur={e => resetHoverLook(e.currentTarget)}
        onKeyDown={handleCardKeyDown}
        onMouseEnter={e => {
          e.currentTarget.style.borderColor = cardBorderHover
          e.currentTarget.style.boxShadow = config.glowShadowHover
        }}
        onMouseLeave={e => {
          e.currentTarget.style.borderColor = cardBorder
          e.currentTarget.style.boxShadow = config.glowShadow
        }}
      >
        {/* Ambient background (только для Carousel 1) */}
        {ambientStyle && <AmbientBackground style={ambientStyle} sentiment={sentiment} id={article.id} />}

        {/* Liquid glass highlight line at top */}
        <div
          className="absolute top-0 left-4 right-4 h-px opacity-60 relative z-[2]"
          style={{ background: `linear-gradient(90deg, transparent, ${config.color}, transparent)` }}
        />

        <div className="p-4 h-full flex flex-col relative z-[2]">
          {/* Row: tag label + sentiment badge + time (horizontally) */}
          <div className="flex items-center justify-between mb-2">
            <div className="flex items-center gap-2">
              {allTags && (
                <span className="text-[10px] font-bold uppercase tracking-wider truncate max-w-[200px]" style={{ color: '#00D4FF' }} title={allTagsFull || undefined}>
                  {allTags}
                </span>
              )}
              {stackLayout.showPending ? (
                <PendingChip />
              ) : hasRealSentiment && (
                <SentimentTooltip
                  reasoning={article.sentiment_reasoning || ''}
                  score={article.sentiment_score ?? 0}
                >
                  <div
                    className="flex items-center gap-1 px-2 py-0.5 rounded-full backdrop-blur-sm cursor-help"
                    style={{ backgroundColor: config.badgeBg }}
                  >
                    <SentimentIcon size={10} style={{ color: config.color }} />
                    <span className="text-[10px] font-semibold" style={{ color: config.color }}>{config.label}</span>
                    {article.sentiment_score !== undefined && article.sentiment_score !== null && (
                      <span className="text-[10px] font-bold ml-0.5" style={{ color: config.color }}>
                        {article.sentiment_score > 0 ? '+' : ''}{article.sentiment_score}
                      </span>
                    )}
                  </div>
                </SentimentTooltip>
              )}
            </div>
            <span className="text-[10px] text-text-muted">{timeAgo}</span>
          </div>

          {/* Divider */}
          <div className="h-px w-full mb-2" style={{ backgroundColor: 'rgba(255,255,255,0.06)' }} />

          {/* Title — wider, more text fits */}
          <h3 className="text-[13px] font-semibold leading-[1.4] line-clamp-3 mb-2 flex-1">
            {article.title_ru || article.title_original || '(без заголовка)'}
          </h3>

          {/* Price reaction chart (TZ-3 / TZ-3.2) */}
          {showChart && chart && chart.instruments.length > 0 && activeInstrument && (
            <div className="mb-2">
              {chart.instruments.length > 1 && (
                <div className="flex gap-1 mb-1">
                  {chart.instruments.map((ins, i) => (
                    <button
                      key={ins.symbol}
                      onClick={(e) => { e.stopPropagation(); setActiveIns(i) }}
                      className={`px-1.5 py-0.5 rounded text-[9px] font-medium transition-colors ${
                        i === activeIns
                          ? 'bg-[#2563EB22] text-[#60A5FA] border border-[#2563EB44]'
                          : 'bg-[#111111] text-gray-500 border border-[#222222] hover:border-[#333333]'
                      }`}
                    >
                      {ins.symbol.split('@')[0]}
                    </button>
                  ))}
                </div>
              )}
              <NewsReactionChart
                instrument={activeInstrument}
                publishedAt={chart.published_at}
              />
              <div className="text-[10px] text-gray-500 mt-1 flex items-center gap-1.5 flex-wrap">
                {/* ТЗ-3.9: тикер первым элементом — при нескольких инструментах видно, что на графике */}
                <span>
                  <span className="text-gray-400 font-semibold">{activeInstrument.symbol.split('@')[0]}</span>
                  {' · '}{activeInstrument.exchange_name || activeInstrument.exchange_mic} · время биржи
                </span>
                {activeInstrument.shifted && (
                  <span>· вне сессии — показан ближайший день {activeInstrument.date}</span>
                )}
              </div>
            </div>
          )}

          {/* Bottom row: tag impact pills + source + multi-source count */}
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1">
              {/* Tag Impact pills (compact) */}
              {article.tag_impact && article.tag_impact.slice(0, 2).map((ti) => {
                const impactColor =
                  ti.score > 0 ? '#34D399' :
                  ti.score < 0 ? '#EF4444' : '#9CA3AF'
                return (
                  <span
                    key={ti.tag}
                    className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium"
                    style={{
                      backgroundColor: `${impactColor}15`,
                      color: impactColor,
                      border: `1px solid ${impactColor}30`,
                    }}
                    title={ti.reasoning || undefined}
                  >
                    <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: impactColor }} />
                    {ti.tag}
                    <span className="font-bold">{ti.score > 0 ? '+' : ''}{ti.score}</span>
                  </span>
                )
              })}
              {article.tag_impact && article.tag_impact.length > 2 && (
                <span className="text-[9px] text-text-muted px-1">+{article.tag_impact.length - 2}</span>
              )}
            </div>
            <div className="flex items-center gap-1.5">
              {/* TZ-283: точка непрочитанного (зона «Вы не видели») */}
              {unreadDot && (
                <span
                  aria-label="Не прочитано"
                  style={{ width: 6, height: 6, borderRadius: '50%', background: '#00D4FF', boxShadow: '0 0 6px rgba(0,212,255,.7)', flex: 'none' }}
                />
              )}
              <span className="text-[10px] text-text-muted truncate max-w-[130px]" title={displayNewsSource(article)}>{displayNewsSource(article)}</span>
              {/* Чип каскада — в одну линию с источником */}
              {hasCascade && cascadeChip}
              {/* ТЗ-229: чип материалов — рядом с чипом каскада */}
              {materialsChip}
              {(article.source_count || 1) > 1 && (
                <span className="text-[9px] px-1.5 py-0.5 rounded-full backdrop-blur-sm" style={{ backgroundColor: 'rgba(0,212,255,0.08)', color: '#00D4FF' }}>
                  +{article.source_count! - 1}
                </span>
              )}
            </div>
          </div>
        </div>

        {/* Bottom glow line */}
        {sentiment !== 'neutral' && (
          <div
            className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full opacity-40 group-hover:opacity-70 transition-opacity relative z-[2]"
            style={{ background: `linear-gradient(90deg, transparent, ${config.color}, transparent)` }}
          />
        )}
        <FactCheckIcon article={article} />
      </motion.article>
    )
  }

  // ─── Portrait variant (default, tall card) ──────────────────────────
  return (
    <motion.article
      ref={cardRef}
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.35, delay: index * 0.06, ease: easeOutExpo }}
      className="focusable flex-shrink-0 w-[75vw] sm:w-[275px] rounded-xl overflow-hidden cursor-pointer group relative
                 transition-all duration-300 hover:scale-[1.02] hover:-translate-y-0.5 gpu-layer"
      style={{
        background: config.glassBg,
        border: `1px solid ${cardBorder}`,
        boxShadow: config.glowShadow,
        backdropFilter: 'blur(12px) saturate(180%)',
        WebkitBackdropFilter: 'blur(12px) saturate(180%)',
      }}
      tabIndex={0}
      onFocus={e => setHoverLook(e.currentTarget)}
      onBlur={e => resetHoverLook(e.currentTarget)}
      onKeyDown={handleCardKeyDown}
      onMouseEnter={e => {
        e.currentTarget.style.borderColor = cardBorderHover
        e.currentTarget.style.boxShadow = config.glowShadowHover
      }}
      onMouseLeave={e => {
        e.currentTarget.style.borderColor = cardBorder
        e.currentTarget.style.boxShadow = config.glowShadow
      }}
    >
      {/* Liquid glass highlight line at top */}
      <div
        className="absolute top-0 left-4 right-4 h-px opacity-60"
        style={{
          background: `linear-gradient(90deg, transparent, ${config.color}, transparent)`,
        }}
      />

      <div className="p-4">
        {/* Top: tag + cascade chip + sentiment badge */}
        <div className="flex items-center justify-between mb-2">
          {allTags && (
            <span className="text-[10px] font-bold uppercase tracking-wider truncate max-w-[200px]" style={{ color: '#00D4FF' }} title={allTagsFull || undefined}>
              {allTags}
            </span>
          )}
          {stackLayout.showPending ? (
            <PendingChip />
          ) : hasRealSentiment && (
            <SentimentTooltip
              reasoning={article.sentiment_reasoning || ''}
              score={article.sentiment_score ?? 0}
            >
              <div
                className="flex items-center gap-1 ml-auto px-2 py-0.5 rounded-full backdrop-blur-sm cursor-help"
                style={{ backgroundColor: config.badgeBg }}
              >
                <SentimentIcon size={10} style={{ color: config.color }} />
                <span className="text-[10px] font-semibold" style={{ color: config.color }}>
                  {config.label}
                </span>
                {article.sentiment_score !== undefined && article.sentiment_score !== null && (
                  <span className="text-[10px] font-bold ml-0.5" style={{ color: config.color }}>
                    {article.sentiment_score > 0 ? '+' : ''}{article.sentiment_score}
                  </span>
                )}
              </div>
            </SentimentTooltip>
          )}
        </div>

        {/* Divider */}
        <div className="h-px w-full mb-2.5" style={{ backgroundColor: 'rgba(255,255,255,0.06)' }} />

        {/* Title (ТЗ-161: подсветка вхождений поискового запроса) */}
        <h3 className="text-[13px] font-semibold leading-[1.4] line-clamp-3 mb-2 min-h-[54px]">
          {highlightQuery
            ? renderHighlighted(article.title_ru || article.title_original || '(без заголовка)', highlightQuery)
            : (article.title_ru || article.title_original || '(без заголовка)')}
        </h3>

        {/* Price reaction chart (TZ-3 / TZ-3.2) */}
        {showChart && chart && chart.instruments.length > 0 && activeInstrument && (
          <div className="mb-2.5">
            {chart.instruments.length > 1 && (
              <div className="flex gap-1 mb-1">
                {chart.instruments.map((ins, i) => (
                  <button
                    key={ins.symbol}
                    onClick={(e) => { e.stopPropagation(); setActiveIns(i) }}
                    className={`px-1.5 py-0.5 rounded text-[9px] font-medium transition-colors ${
                      i === activeIns
                        ? 'bg-[#2563EB22] text-[#60A5FA] border border-[#2563EB44]'
                        : 'bg-[#111111] text-gray-500 border border-[#222222] hover:border-[#333333]'
                    }`}
                  >
                    {ins.symbol.split('@')[0]}
                  </button>
                ))}
              </div>
            )}
            <NewsReactionChart
              instrument={activeInstrument}
              publishedAt={chart.published_at}
            />
            <div className="text-[10px] text-gray-500 mt-1 flex items-center gap-1.5 flex-wrap">
              {/* ТЗ-3.9: тикер первым элементом — при нескольких инструментах видно, что на графике */}
              <span>
                <span className="text-gray-400 font-semibold">{activeInstrument.symbol.split('@')[0]}</span>
                {' · '}{activeInstrument.exchange_name || activeInstrument.exchange_mic} · время биржи
              </span>
              {activeInstrument.shifted && (
                <span>· вне сессии — показан ближайший день {activeInstrument.date}</span>
              )}
            </div>
          </div>
        )}

        {/* Tag Impact — цветные pills для каждого тега */}
        {article.tag_impact && article.tag_impact.length > 0 && (
          <div className="flex flex-wrap gap-1 mb-2.5">
            {article.tag_impact.slice(0, 3).map((ti) => {
              const impactColor =
                ti.score > 0 ? '#34D399' :
                ti.score < 0 ? '#EF4444' : '#9CA3AF'
              return (
                <span
                  key={ti.tag}
                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[9px] font-medium"
                  style={{
                    backgroundColor: `${impactColor}15`,
                    color: impactColor,
                    border: `1px solid ${impactColor}30`,
                  }}
                  title={ti.reasoning || undefined}
                >
                  <span
                    className="w-1.5 h-1.5 rounded-full"
                    style={{ backgroundColor: impactColor }}
                  />
                  {ti.tag}
                  <span className="font-bold">{ti.score > 0 ? '+' : ''}{ti.score}</span>
                </span>
              )
            })}
            {article.tag_impact.length > 3 && (
              <span className="text-[9px] text-text-muted px-1">+{article.tag_impact.length - 3}</span>
            )}
          </div>
        )}

        {/* Bottom meta */}
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[10px] text-text-muted">
            <span className="truncate max-w-[130px]" title={displayNewsSource(article)}>{displayNewsSource(article)}</span>
            <span>·</span>
            <span>{timeAgo}</span>
            {/* ТЗ-161/ТЗ-213: бейдж смыслового совпадения — в одну линию с источником */}
            {article.match_type === 'semantic' && (
              <span className="cascade-chip" style={{ color: 'rgba(0,212,255,0.5)', borderColor: 'rgba(0,212,255,0.25)', background: 'rgba(0,212,255,0.06)' }} title={`Смысловое совпадение · близость ${article.similarity ?? '—'}`}>
                по смыслу · {Math.round((article.similarity ?? 0) * 100)}%
              </span>
            )}
            {/* Чип каскада — в одну линию с источником */}
            {hasCascade && <span className="ml-1">{cascadeChip}</span>}
            {/* ТЗ-229: чип материалов — рядом с чипом каскада */}
            {materialsChip && <span className="ml-1">{materialsChip}</span>}
          </div>
          {(article.source_count || 1) > 1 && (
            <span className="text-[9px] px-1.5 py-0.5 rounded-full backdrop-blur-sm" style={{ backgroundColor: 'rgba(0,212,255,0.08)', color: '#00D4FF' }}>
              +{article.source_count! - 1}
            </span>
          )}
        </div>

        {/* Bottom glow line — цветное свечение в зависимости от sentiment */}
        {sentiment !== 'neutral' && (
          <div
            className="absolute bottom-0 left-2 right-2 h-[2px] rounded-full opacity-40 group-hover:opacity-70 transition-opacity"
            style={{
              background: `linear-gradient(90deg, transparent, ${config.color}, transparent)`,
            }}
          />
        )}
      </div>
      <FactCheckIcon article={article} />
    </motion.article>
  )
}
