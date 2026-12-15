import { useState, useEffect, useCallback, useRef } from 'react'
import { api } from '@/lib/api'
import { adminApi } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'
import { useToast } from '@/hooks/useToast'
import { useQueryClient } from '@tanstack/react-query'
import DeleteNewsConfirmModal from './admin/DeleteNewsConfirmModal'
import { createPortal } from 'react-dom'
import { X, ExternalLink, Clock, Globe, Key, Brain, Building2, MapPin, Shield, Check, Link2, Share2, Database, Trash2, BookOpen } from 'lucide-react'
import FactCheckSection from './FactCheckSection'
import type { FactCheckResult } from '@/types/factCheck'
import CourseCard, { type CourseCardData } from './CourseCard' // ТЗ-229: «Материалы по теме»
import SearchLessonCard, { type SearchLesson } from './SearchLessonCard' // ТЗ-229
import { logAnalyticsEvent } from '@/lib/analytics' // ТЗ-229
import { displayNewsSource } from '@/lib/newsSource'
import { useNavigate, useLocation } from 'react-router'
import { motion, AnimatePresence } from 'framer-motion'
import { Share } from '@capacitor/share'
import { Capacitor } from '@capacitor/core'
import { useModalFocusTrap } from '@/hooks/useModalFocusTrap'

// Фиксированный прод-домен: не window.location.origin (в Capacitor это https://localhost)
// и не VITE_FRONTEND_URL (в сборочном .env.production оставался старый IP sslip.io).
const BASE_URL = 'https://pulse.inside-trade.ru'

interface TagImpact {
  tag: string
  score: number
  reasoning: string
}

interface TagEnrichment {
  tag_id: string
  tag_name: string
  ticker: string | null
  website: string | null
  description_ru: string | null
  key_products: string[]
  synonyms_en: string[]
  synonyms_ru: string[]
  related_entities: string[]
}

interface NewsDetail {
  id: string
  slug: string | null
  title_ru: string | null
  summary_ru: string | null
  title_original: string | null
  summary_original: string | null
  lang_original: string | null
  source: string
  url: string
  published_at: string
  sentiment: 'positive' | 'negative' | 'neutral'
  sentiment_score: number
  sentiment_reasoning: string
  sentiment_source: string
  matched_tags: string[]
  tag_impact: TagImpact[]
  is_political: boolean
  article_type: 'micro' | 'macro'
  source_count: number
  all_sources: string[]
  fact_check_status?: 'not_checked' | 'in_progress' | 'checked'
  fact_check_result?: FactCheckResult | null
}

interface Props {
  slugOrId: string
  onClose: () => void
  onPrev?: () => void
  onNext?: () => void
}

export default function NewsDetailModal({ slugOrId, onClose, onPrev, onNext }: Props) {
  const { user } = useAuth()
  const isAdmin = user?.isAdmin === true
  const queryClient = useQueryClient()
  const { toast } = useToast()
  const [article, setArticle] = useState<NewsDetail | null>(null)
  const [tagEnrichments, setTagEnrichments] = useState<TagEnrichment[]>([])
  // ТЗ-229: «Материалы по теме» — null/пусто → блок не рендерится; lessons/courses
  // null (новость без эмбеддинга или флаг OFF → 404) — то же «блока нет»
  const [materials, setMaterials] = useState<{ lessons: SearchLesson[]; courses: CourseCardData[] } | null>(null)
  const navigate = useNavigate()
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [lang, setLang] = useState<'ru' | 'en'>('ru')
  const [copied, setCopied] = useState(false)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useState<string | null>(null)
  const panelRef = useRef<HTMLDivElement>(null)
  // ТЗ-229 фоллоу-ап (ревью): счётчик загрузок — гонка ответов при смене
  // новости без размонтирования (history назад/вперёд между /news/:slug);
  // materials не сбрасывались → stale-материалы прошлой новости
  const loadSeq = useRef(0)
  // ТЗ-123 (Android TV): focus trap + возврат фокуса на карточку-источник.
  // Компонент монтируется только на время показа (route), Escape обрабатывается
  // своим слушателем ниже (с гардом на диалог удаления) — onClose не передаём.
  useModalFocusTrap({ open: true, containerRef: panelRef })

  const load = useCallback(async () => {
    const seq = ++loadSeq.current
    setLoading(true)
    setError(null)
    setMaterials(null) // фоллоу-ап ревью: сброс материалов при смене новости
    try {
      const [articleData, enrichData] = await Promise.all([
        api.get(`/news/by-slug/${encodeURIComponent(slugOrId)}`),
        api.get(`/news/by-slug/${encodeURIComponent(slugOrId)}/tag-enrichments`).catch(() => ({ tags: [] })),
      ])
      // Гонка history-навигации: статья/обогащения/спиннер — только для
      // текущего seq (тот же паттерн, что гард материалов ниже)
      if (loadSeq.current !== seq) return
      setArticle(articleData)
      setTagEnrichments(enrichData.tags || [])
      // ТЗ-229: материалы к новости — вторым запросом, ошибки (404 флага, нет
      // эмбеддинга) молча глотаем — блок просто не появляется
      api.get(`/news/${articleData.id}/materials`)
        .then((m: any) => {
          if (loadSeq.current !== seq) return // гонка: ответ не для текущей новости
          const lessons: SearchLesson[] = Array.isArray(m?.lessons) ? m.lessons : []
          const courses: CourseCardData[] = Array.isArray(m?.courses)
            ? m.courses.map((c: any) => ({
                slug: c.slug,
                title: c.title,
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
              }))
            : []
          if (lessons.length === 0 && courses.length === 0) return
          setMaterials({ lessons, courses })
          logAnalyticsEvent('news_materials_view', {
            news_id: articleData.id,
            lessons_count: lessons.length,
            courses_count: courses.length,
          })
        })
        .catch(() => null)
    } catch (err: any) {
      if (loadSeq.current === seq) {
        if (err?.status === 404) {
          // ТЗ-274: новость удалена/дедуплицирована — рефетчим карусели, чтобы мёртвая карточка ушла
          queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
          queryClient.invalidateQueries({ queryKey: ['historyNews'] })
          queryClient.invalidateQueries({ queryKey: ['globalNews'] })
          queryClient.invalidateQueries({ queryKey: ['demoFeed'] })
          setError('Новость недоступна — удалена или объединена с дубликатом')
        } else {
          setError(err.message || 'Failed to load article')
        }
      }
    } finally {
      if (loadSeq.current === seq) setLoading(false)
    }
  }, [slugOrId, queryClient])

  useEffect(() => { load() }, [load])

  // ТЗ-271: переход с checked-плашки — однократная прокидка к блоку «Факт-чекинг».
  // Скроллит внешний оверлей; state очищаем, чтобы листание «Пред/След» не дёргало
  // следующие статьи. Повтор после подгрузки «Материалов по теме» (они выше).
  const location = useLocation()
  const scrollToFactCheck = !!(location.state as { scrollToFactCheck?: boolean } | null)?.scrollToFactCheck
  const scrolledForArticleId = useRef<string | null>(null)
  const scrollSeqRef = useRef(0)
  const scrollUserInterruptedRef = useRef(false)
  const [scrollRequest, setScrollRequest] = useState<{ articleId: string; seq: number } | null>(null)

  useEffect(() => {
    if (!scrollToFactCheck || !article || loading) return
    if (scrolledForArticleId.current === article.id) return
    scrolledForArticleId.current = article.id
    scrollUserInterruptedRef.current = false
    setScrollRequest({ articleId: article.id, seq: ++scrollSeqRef.current })

    const prevState = (location.state as Record<string, unknown> | null) || {}
    const nextState: Record<string, unknown> = { ...prevState }
    delete nextState.scrollToFactCheck
    navigate(location.pathname, { replace: true, state: nextState })
  }, [scrollToFactCheck, article, loading, location.pathname, location.state, navigate])

  const materialsLoaded = materials !== null
  useEffect(() => {
    if (!scrollRequest || scrollRequest.articleId !== article?.id) return
    let cancelled = false
    const reduceMotion = typeof window.matchMedia === 'function'
      && window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const onUserScroll = () => { scrollUserInterruptedRef.current = true }
    window.addEventListener('wheel', onUserScroll, { capture: true, passive: true })
    window.addEventListener('touchstart', onUserScroll, { capture: true, passive: true })

    const scrollNow = (behavior: ScrollBehavior) => {
      if (cancelled || scrollUserInterruptedRef.current) return
      document.getElementById('factcheck-section')?.scrollIntoView({ behavior, block: 'start' })
    }
    // Пока материалы не загрузились — плавный скролл + один фолбэк через 900 мс
    // (если материалов нет вовсе). После загрузки материалов — одна мгновенная
    // коррекция позиции БЕЗ нового таймера, чтобы не дёргать экран повторно.
    const behavior: ScrollBehavior = materialsLoaded || reduceMotion ? 'auto' : 'smooth'
    let raf2 = 0
    const raf1 = requestAnimationFrame(() => { raf2 = requestAnimationFrame(() => scrollNow(behavior)) })
    const retryTimer = materialsLoaded ? 0 : window.setTimeout(() => scrollNow('auto'), 900)
    return () => {
      cancelled = true
      window.removeEventListener('wheel', onUserScroll, { capture: true })
      window.removeEventListener('touchstart', onUserScroll, { capture: true })
      cancelAnimationFrame(raf1)
      cancelAnimationFrame(raf2)
      if (retryTimer) clearTimeout(retryTimer)
    }
  }, [scrollRequest, article?.id, materialsLoaded])

  // Keyboard navigation
  // ТЗ-удаление-новости v1.3: гард на Escape — при открытом диалоге подтверждения
  // Esc закрывает диалог, а не всю модалку; стрелки под диалогом не листают.
  useEffect(() => {
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (showDeleteConfirm) {
          setShowDeleteConfirm(false)
          setDeleteError(null)
          return
        }
        onClose()
      }
      if (showDeleteConfirm) return
      if (e.key === 'ArrowRight' && onNext) onNext()
      if (e.key === 'ArrowLeft' && onPrev) onPrev()
    }
    window.addEventListener('keydown', handleKey)
    return () => window.removeEventListener('keydown', handleKey)
  }, [onClose, onPrev, onNext, showDeleteConfirm])

  // ТЗ-удаление-новости v1.3: полное удаление новости админом
  const handleDelete = async () => {
    if (!article) return
    setIsDeleting(true)
    setDeleteError(null)
    try {
      await adminApi.delete(`/api/admin/news/${article.id}`)

      // Реальные ключи React Query (аудит v1.2): ['news'] и ['newsSearch'] мёртвые.
      // Покрывают все три карусели: UnreadNewsCarousel, AllNewsCarousel (historyNews),
      // GlobalNewsCarousel. historyNews инвалидируем обязательно — удалённая новость
      // уже может лежать в истории (в отличие от SSE-refresh, где её намеренно пропускают).
      queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
      queryClient.invalidateQueries({ queryKey: ['historyNews'] })
      queryClient.invalidateQueries({ queryKey: ['globalNews'] })

      // NewsFeed.tsx живёт на локальном стейте — React Query его не обновит.
      // Единственный слушатель этого события в проекте.
      window.dispatchEvent(new CustomEvent('news:deleted', { detail: { id: article.id } }))

      setShowDeleteConfirm(false)
      onClose() // App.tsx: navigate(-1) или navigate('/')
      toast('Новость удалена', 'success')
    } catch (err: any) {
      if (err?.status === 404) {
        // Новость уже удалена (например, другим админом) — закрываемся, кэши всё равно чистим
        setShowDeleteConfirm(false)
        onClose()
        queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
        queryClient.invalidateQueries({ queryKey: ['historyNews'] })
        queryClient.invalidateQueries({ queryKey: ['globalNews'] })
        window.dispatchEvent(new CustomEvent('news:deleted', { detail: { id: article.id } }))
        return
      }
      setDeleteError(
        err?.isTransportError
          ? 'Сервер не отвечает. Проверьте интернет.'
          : err?.status === 403
            ? 'Недостаточно прав'
            : err?.message || 'Не удалось удалить новость. Попробуйте позже.'
      )
    } finally {
      setIsDeleting(false)
    }
  }

  // Prevent body scroll when modal is open
  useEffect(() => {
    document.body.style.overflow = 'hidden'
    return () => { document.body.style.overflow = '' }
  }, [])

  // Update document title and canonical link for SEO
  useEffect(() => {
    if (!article) return
    const originalTitle = document.title
    document.title = article.title_ru || article.title_original || 'PULSE'
    // ТЗ-140 Задача 3: статичный canonical с id="canonical-link" из шаблона
    // удалён — ищем любой link[rel="canonical"] (может стоять от helmet на
    // текущем маршруте); если нет — создаём свой и удаляем на unmount.
    let link = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    const created = !link
    if (!link) {
      link = document.createElement('link')
      link.id = 'canonical-link'
      link.rel = 'canonical'
      document.head.appendChild(link)
    }
    const originalHref = link.getAttribute('href')
    link.href = `${BASE_URL}/news/${article.slug || article.id}`
    return () => {
      document.title = originalTitle
      if (created) {
        link.remove()
      } else if (originalHref != null) {
        link.setAttribute('href', originalHref)
      }
    }
  }, [article])

  const handleCopyLink = async () => {
    if (!article) return
    const url = `${BASE_URL}/news/${article.slug || article.id}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      setTimeout(() => setCopied(false), 2000)
    } catch {
      // fallback silently
    }
  }

  const handleShare = async () => {
    if (!article) return
    const url = `${BASE_URL}/news/${article.slug || article.id}`
    const title = article.title_ru || article.title_original || 'PULSE'

    if (Capacitor.isNativePlatform()) {
      await Share.share({
        title,
        text: title,
        url,
        dialogTitle: 'Поделиться новостью',
      })
    } else {
      window.open(
        `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`,
        '_blank',
      )
    }
  }

  const sentimentColor = article?.sentiment === 'positive' ? '#34D399' : article?.sentiment === 'negative' ? '#EF4444' : '#9CA3AF'
  const keywordTags = article?.matched_tags || []

  // Parse reasoning into paragraphs
  const reasoningParagraphs = article?.sentiment_reasoning
    ? article.sentiment_reasoning.split('\n\n').filter(Boolean)
    : []
  const reasoningLabels = ['Что произошло', 'Почему важно', 'Каскадный эффект']

  // Sentiment gauge angle: -10 → 0°, +10 → 180°, 0 → 90°
  const gaugeAngle = article ? ((article.sentiment_score + 10) / 20) * 180 : 90

  // Time ago
  const timeAgo = (iso: string) => {
    const mins = Math.floor((Date.now() - new Date(iso).getTime()) / 60000)
    if (mins < 60) return `${mins} мин`
    if (mins < 1440) return `${Math.floor(mins / 60)} ч`
    return `${Math.floor(mins / 1440)} д`
  }

  return createPortal(
    <>
      <AnimatePresence>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        transition={{ duration: 0.2 }}
        className="fixed inset-0 z-[70] flex items-start justify-center overflow-y-auto py-6 px-4"
        style={{ backgroundColor: 'rgba(0,0,0,0.85)' }}
        onClick={onClose}
      >
        <motion.div
          initial={{ opacity: 0, scale: 0.95, y: 20 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          exit={{ opacity: 0, scale: 0.95, y: 20 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          ref={panelRef}
          className="w-full rounded-2xl overflow-hidden my-auto"
          style={{ backgroundColor: '#111111', border: '1px solid #222222', maxWidth: 680 }}
          onClick={e => e.stopPropagation()}
        >
          {loading ? (
            <div className="flex items-center justify-center py-20" style={{ color: '#9CA3AF' }}>
              <div className="w-5 h-5 border-2 border-t-transparent rounded-full animate-spin mr-2" style={{ borderColor: '#333', borderTopColor: 'transparent' }} />
              Загрузка...
            </div>
          ) : error || !article ? (
            <div className="text-center py-12">
              <p style={{ color: '#EF4444' }}>{error || 'Article not found'}</p>
              <button onClick={onClose} className="mt-4 px-4 py-2 rounded-lg text-sm" style={{ backgroundColor: '#222', color: '#fff' }}>Закрыть</button>
            </div>
          ) : (
            <>
              {/* ═══ HEADER ═══ */}
              <div className="flex items-center justify-between px-5 py-3 border-b" style={{ borderColor: '#222' }}>
                <div className="flex items-center gap-2">
                  {article.article_type === 'micro' ? (
                    <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded" style={{ backgroundColor: '#2563EB22', color: '#60A5FA' }}>
                      <Building2 size={10} /> Micro
                    </span>
                  ) : (
                    <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded" style={{ backgroundColor: '#F59E0B22', color: '#FBBF24' }}>
                      <MapPin size={10} /> Macro
                    </span>
                  )}
                  {article.is_political && (
                    <span className="flex items-center gap-1 text-[10px] px-2 py-0.5 rounded" style={{ backgroundColor: '#EF444422', color: '#EF4444' }}>
                      <Shield size={10} /> Политика
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1">
                  <button onClick={handleCopyLink} className="focusable p-2 rounded-lg hover:bg-[#222] transition-colors" style={{ color: copied ? '#34D399' : '#6B7280' }} title={copied ? 'Скопировано!' : 'Копировать ссылку'}>
                    {copied ? <Check size={16} /> : <Link2 size={16} />}
                  </button>
                  <button onClick={handleShare} className="focusable p-2 rounded-lg hover:bg-[#222] transition-colors" style={{ color: '#6B7280' }} title="Поделиться">
                    <Share2 size={16} />
                  </button>
                  <button onClick={onClose} className="focusable p-2 rounded-lg hover:bg-[#222] transition-colors" style={{ color: '#6B7280' }}>
                    <X size={18} />
                  </button>
                </div>
              </div>

              {/* ═══ CONTENT ═══ */}
              <div className="p-5 space-y-4">

                {/* Badges row */}
                <div className="flex flex-wrap items-center gap-2">
                  <span className="flex items-center gap-1 text-xs px-2 py-1 rounded font-medium" style={{ backgroundColor: `${sentimentColor}15`, color: sentimentColor, border: `1px solid ${sentimentColor}30` }}>
                    {article.sentiment === 'positive' ? '+' : ''}{article.sentiment_score} · {article.sentiment === 'positive' ? 'Позитив' : article.sentiment === 'negative' ? 'Негатив' : 'Нейтрально'}
                  </span>
                  <span className="text-[10px] px-2 py-0.5 rounded" style={{ backgroundColor: article.sentiment_source?.startsWith('llm') ? '#8B5CF622' : '#6B728022', color: article.sentiment_source?.startsWith('llm') ? '#A78BFA' : '#9CA3AF' }}>
                    {article.sentiment_source?.startsWith('llm') ? 'Brain LLM' : 'Keyword'}
                  </span>
                  <span className="flex items-center gap-1 text-[10px]" style={{ color: '#6B7280' }}>
                    <Globe size={10} /> {displayNewsSource(article)} · <Clock size={10} /> {timeAgo(article.published_at)}
                  </span>
                </div>

                {/* Sentiment Gauge */}
                <div className="flex flex-col items-center py-2">
                  <svg width="180" height="90" viewBox="0 0 180 90">
                    <path d="M 18 90 A 72 72 0 0 1 162 90" fill="none" stroke="#222" strokeWidth="10" strokeLinecap="round" />
                    <path d="M 18 90 A 72 72 0 0 1 162 90" fill="none" stroke={sentimentColor} strokeWidth="10" strokeLinecap="round" strokeDasharray={`${(gaugeAngle / 180) * 226} 226`} style={{ transition: 'stroke-dasharray 0.8s ease-out' }} />
                    <line x1="90" y1="90" x2={90 + 60 * Math.cos(Math.PI - (gaugeAngle * Math.PI / 180))} y2={90 - 60 * Math.sin(Math.PI - (gaugeAngle * Math.PI / 180))} stroke="#fff" strokeWidth="2.5" strokeLinecap="round" style={{ transition: 'all 0.8s ease-out' }} />
                    <circle cx="90" cy="90" r="4" fill="#fff" />
                    <text x="12" y="85" fontSize="7" fill="#6B7280" textAnchor="middle">-10</text>
                    <text x="90" y="50" fontSize="7" fill="#6B7280" textAnchor="middle">0</text>
                    <text x="168" y="85" fontSize="7" fill="#6B7280" textAnchor="middle">+10</text>
                  </svg>
                  <span className="text-sm font-bold -mt-1" style={{ color: sentimentColor }}>{article.sentiment_score > 0 ? '+' : ''}{article.sentiment_score}</span>
                </div>

                {/* Title + Translation Toggle */}
                <div>
                  {article.title_original && (
                    <div className="flex items-center gap-1 mb-2">
                      <button onClick={() => setLang('ru')} className="text-[10px] px-2 py-0.5 rounded transition-colors" style={{ backgroundColor: lang === 'ru' ? '#222' : 'transparent', color: lang === 'ru' ? '#fff' : '#6B7280' }}>RU</button>
                      <button onClick={() => setLang('en')} className="text-[10px] px-2 py-0.5 rounded transition-colors" style={{ backgroundColor: lang === 'en' ? '#222' : 'transparent', color: lang === 'en' ? '#fff' : '#6B7280' }}>{article.lang_original?.toUpperCase() || 'EN'}</button>
                    </div>
                  )}
                  <h2 className="text-xl font-bold leading-snug" style={{ color: '#FFFFFF' }}>
                    {(lang === 'en' ? article.title_original : article.title_ru) || article.title_original || article.title_ru || '(без заголовка)'}
                  </h2>
                </div>

                {/* Summary */}
                {(article.summary_ru || article.summary_original) && (
                  <p className="text-sm leading-relaxed" style={{ color: '#D1D5DB' }}>{article.summary_ru || article.summary_original}</p>
                )}

                {/* Reasoning Card */}
                {reasoningParagraphs.length > 0 && (
                  <div className="rounded-xl p-4 space-y-3" style={{ backgroundColor: '#0A0A0A', border: '1px solid #1a1a1a' }}>
                    <p className="text-[10px] uppercase tracking-wider" style={{ color: '#6B7280' }}>Reasoning — LLM анализ</p>
                    {reasoningParagraphs.map((p, i) => (
                      <div key={i} className="flex gap-3">
                        <div className="w-1 shrink-0 rounded-full" style={{ backgroundColor: i === 0 ? sentimentColor : '#333' }} />
                        <div>
                          <p className="text-[10px] mb-0.5" style={{ color: '#6B7280' }}>{reasoningLabels[i] || `P${i + 1}`}</p>
                          <p className="text-sm leading-relaxed" style={{ color: '#D1D5DB' }}>{p}</p>
                        </div>
                      </div>
                    ))}
                  </div>
                )}

                {/* Keyword Tags (Layer 1) */}
                {keywordTags.length > 0 && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider mb-2 flex items-center gap-1" style={{ color: '#6B7280' }}>
                      <Key size={10} /> Теги — Keyword matching (Layer 1)
                    </p>
                    <div className="flex flex-wrap gap-1.5">
                      {keywordTags.map((tag: string) => (
                        <span key={tag} className="flex items-center gap-1 text-xs px-2 py-1 rounded" style={{ backgroundColor: '#1a1a1a', color: '#9CA3AF', border: '1px solid #222' }}>
                          <Key size={9} color="#6B7280" /> {tag}
                        </span>
                      ))}
                    </div>
                  </div>
                )}

                {/* LLM Tags (Layer 2) */}
                {article.tag_impact && article.tag_impact.length > 0 && (
                  <div>
                    <p className="text-[10px] uppercase tracking-wider mb-2 flex items-center gap-1" style={{ color: '#6B7280' }}>
                      <Brain size={10} /> Теги — LLM анализ (Layer 2)
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {article.tag_impact.map((ti: TagImpact) => {
                        const c = ti.score > 0 ? '#34D399' : ti.score < 0 ? '#EF4444' : '#9CA3AF'
                        return (
                          <div key={ti.tag} className="group relative">
                            <span className="flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full cursor-default" style={{ backgroundColor: `${c}12`, color: c, border: `1px solid ${c}25` }}>
                              <span className="w-1.5 h-1.5 rounded-full" style={{ backgroundColor: c }} />
                              {ti.tag} <span className="font-bold">{ti.score > 0 ? '+' : ''}{ti.score}</span>
                            </span>
                            {ti.reasoning && (
                              <div className="absolute bottom-full left-1/2 -translate-x-1/2 mb-2 px-3 py-2 rounded-lg text-xs max-w-[240px] z-10 opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity" style={{ backgroundColor: '#1a1a1a', color: '#D1D5DB', border: '1px solid #333' }}>
                                {ti.reasoning}
                              </div>
                            )}
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )}

                {/* ═══ Tag Enrichments (from user_defined_tags) ═══ */}
                {tagEnrichments.length > 0 && (
                  <div className="space-y-3">
                    <p className="text-[10px] uppercase tracking-wider flex items-center gap-1" style={{ color: '#6B7280' }}>
                      <Database size={10} /> Данные из нашей базы
                    </p>

                    {tagEnrichments.map((te) => (
                      <div key={te.tag_id} className="rounded-xl p-4 space-y-2.5" style={{ backgroundColor: '#0A0A0A', border: '1px solid #1a1a1a' }}>
                        {/* Tag name + ticker + website */}
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-semibold" style={{ color: '#FFFFFF' }}>{te.tag_name}</span>
                          {te.ticker && (
                            <span className="text-xs px-2 py-0.5 rounded font-mono" style={{ backgroundColor: '#05966915', color: '#34D399', border: '1px solid #05966930' }}>${te.ticker}</span>
                          )}
                          {te.website && (
                            <a href={te.website} target="_blank" rel="noopener noreferrer" className="text-[10px] hover:underline" style={{ color: '#60A5FA' }}>{te.website.replace(/^https?:\/\//, '')}</a>
                          )}
                        </div>

                        {/* Description */}
                        {te.description_ru && (
                          <p className="text-xs leading-relaxed" style={{ color: '#9CA3AF' }}>{te.description_ru}</p>
                        )}

                        {/* Related Entities */}
                        {te.related_entities.length > 0 && (
                          <div>
                            <p className="text-[10px] mb-1" style={{ color: '#6B7280' }}>Связанные компании</p>
                            <div className="flex flex-wrap gap-1.5">
                              {te.related_entities.map((entity: string) => (
                                <span key={entity} className="text-xs px-2 py-1 rounded-full" style={{ backgroundColor: '#2563EB15', color: '#60A5FA', border: '1px solid #2563EB30' }}>{entity}</span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Key Products */}
                        {te.key_products.length > 0 && (
                          <div>
                            <p className="text-[10px] mb-1" style={{ color: '#6B7280' }}>Продукты</p>
                            <div className="flex flex-wrap gap-1.5">
                              {te.key_products.map((product: string) => (
                                <span key={product} className="text-xs px-2 py-1 rounded" style={{ backgroundColor: '#1a1a1a', color: '#D1D5DB', border: '1px solid #222' }}>{product}</span>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Synonyms */}
                        {(te.synonyms_en.length > 0 || te.synonyms_ru.length > 0) && (
                          <div>
                            <p className="text-[10px] mb-1" style={{ color: '#6B7280' }}>Синонимы</p>
                            <div className="flex flex-wrap gap-1.5">
                              {te.synonyms_en.map((s: string) => (
                                <span key={s} className="text-[10px] px-2 py-0.5 rounded" style={{ backgroundColor: '#7C3AED15', color: '#A78BFA', border: '1px solid #7C3AED30' }}>{s}</span>
                              ))}
                              {te.synonyms_ru.map((s: string) => (
                                <span key={s} className="text-[10px] px-2 py-0.5 rounded" style={{ backgroundColor: '#7C3AED15', color: '#A78BFA', border: '1px solid #7C3AED30' }}>{s}</span>
                              ))}
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {/* ═══ Материалы по теме (ТЗ-229: уроки первыми — зерно точнее) ═══ */}
                {materials && (materials.lessons.length > 0 || materials.courses.length > 0) && (
                  <div className="space-y-3">
                    <p className="text-[10px] uppercase tracking-wider flex items-center gap-1" style={{ color: '#6B7280' }}>
                      <BookOpen size={10} /> Материалы по теме
                    </p>
                    {materials.lessons.length > 0 && (
                      <div className="space-y-2">
                        {materials.lessons.map((l, i) => (
                          <div
                            key={l.lesson_id}
                            onClick={() => logAnalyticsEvent('news_materials_click', {
                              news_id: article.id,
                              material_type: 'lesson',
                              target: l.is_free_preview ? 'lesson' : 'course_page',
                            })}
                          >
                            <SearchLessonCard
                              lesson={l}
                              index={i}
                              href={l.is_free_preview ? `/education/lesson/${l.lesson_id}` : undefined}
                            />
                          </div>
                        ))}
                      </div>
                    )}
                    {materials.courses.length > 0 && (
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                        {materials.courses.map((c, i) => (
                          <div
                            key={c.slug}
                            onClick={() => logAnalyticsEvent('news_materials_click', {
                              news_id: article.id,
                              material_type: 'course',
                              target: 'course_page',
                            })}
                          >
                            <CourseCard course={c} index={i} onSelectCategory={() => navigate('/education')} />
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* Fact Check */}
                <div id="factcheck-section" className="scroll-mt-4">
                  <FactCheckSection
                    article={article}
                    onUpdate={(patch) => setArticle((prev) => (prev ? { ...prev, ...patch } : null))}
                  />
                </div>

                {/* Source Chain */}
                {article.source_count > 1 && article.all_sources && (
                  <p className="text-xs" style={{ color: '#6B7280' }}>Источники: {article.all_sources.join(' → ')} ({article.source_count})</p>
                )}

                {/* Original Link */}
                <a href={article.url} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 w-full py-3 rounded-xl text-sm font-medium transition-all hover:opacity-90" style={{ backgroundColor: '#1a1a1a', color: '#60A5FA', border: '1px solid #222' }}>
                  <ExternalLink size={14} /> Открыть оригинал
                </a>

                {/* Debug: News ID */}
                <div className="pt-3 border-t" style={{ borderColor: '#222' }}>
                  <p className="text-[10px] font-mono break-all" style={{ color: '#6B7280' }}>
                    ID: {article.id}
                  </p>
                </div>

                {/* ТЗ-удаление-новости v1.3: секция Admin — полное удаление новости */}
                {isAdmin && (
                  <div>
                    <div style={{ height: 1, background: '#222', marginBottom: 12 }} />
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2 text-xs" style={{ color: '#6B7280' }}>
                        <Shield size={14} style={{ color: '#F59E0B' }} />
                        <span>Admin</span>
                      </div>
                      <button
                        onClick={() => setShowDeleteConfirm(true)}
                        className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-medium transition-colors"
                        style={{
                          backgroundColor: '#EF444418',
                          color: '#EF4444',
                          border: '1px solid #EF444430',
                        }}
                        onMouseEnter={e => {
                          e.currentTarget.style.backgroundColor = '#EF444428'
                          e.currentTarget.style.borderColor = '#EF444450'
                        }}
                        onMouseLeave={e => {
                          e.currentTarget.style.backgroundColor = '#EF444418'
                          e.currentTarget.style.borderColor = '#EF444430'
                        }}
                      >
                        <Trash2 size={16} />
                        Удалить новость
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}
        </motion.div>
      </motion.div>
      </AnimatePresence>
      {/* Диалог подтверждения удаления — вне AnimatePresence и stacking-context модалки (z-70), свой z-80 */}
      {showDeleteConfirm && article && (
        <DeleteNewsConfirmModal
          title={article.title_ru || article.title_original || 'Без названия'}
          onConfirm={handleDelete}
          onCancel={() => {
            setShowDeleteConfirm(false)
            setDeleteError(null)
          }}
          isLoading={isDeleting}
          error={deleteError}
        />
      )}
    </>,
    document.body
  )
}
