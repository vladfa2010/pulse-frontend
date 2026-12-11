import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link, useLocation, useNavigate, useParams } from 'react-router'
import { Helmet } from 'react-helmet-async'
import { motion } from 'framer-motion'
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  CheckCircle2,
  ChevronLeft,
  Clock,
  Download,
  GraduationCap,
  Link2,
  Lock,
  Newspaper,
  X,
} from 'lucide-react'
import {
  completeLesson,
  fetchLesson,
  materialDownloadPath,
  shareLesson,
  submitLessonTest,
  type LessonButton,
  type LessonContent,
} from '@/lib/educationApi'
import GlassModal from '@/components/GlassModal'
import { logAnalyticsEvent } from '@/lib/analytics'
import { API_BASE, getToken } from '@/lib/api'
import { canonicalCourse } from '@/lib/seo'
import { useLessonAudio } from '@/lib/useLessonAudio'
import { toEmbedUrl, videoHostName } from '@/lib/videoEmbed'
import ReadMode from '@/components/education/ReadMode'
import HighlightLayer from '@/components/education/HighlightLayer'
import { ExpansionsPanel, ExpansionModal } from '@/components/education/ExpansionsPanel' // ТЗ-259 // ТЗ-237
import { fetchHighlights, resolveQuoteToken, type Highlight } from '@/lib/educationApi' // ТЗ-237
import { fetchExpansions, type LessonExpansion } from '@/lib/educationApi' // ТЗ-259
import { SafeHtmlContent } from '@/components/education/SafeHtmlContent'
import LessonTodoWidget from '@/components/education/LessonTodoWidget' // ТЗ-251
import LessonChartBlock, { readChartBlockAttrs, type ChartBlockAttrs } from '@/components/education/LessonChartBlock'
import TagSelectBlockView from '@/components/education/TagSelectBlockView'
import CommunityTagsBlockView from '@/components/education/CommunityTagsBlockView'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { useAuth } from '@/hooks/useAuth'

// Страница урока LMS (контракт GET /api/education/lessons/:id, ТЗ-100):
// видео (embed из белого списка доменов), текст (санитизированный HTML с бэка),
// тест (correct вырезаны — грейдинг через POST /lessons/:id/test), кнопка
// «Отметить пройденным» (POST /complete), навигация prev/next по позициям курса.
// Маршрут: /education/lesson/:id.

const easeOutExpo = [0.16, 1, 0.3, 1] as const

// ТЗ-165: тайминги детекта недоступности видео. 15 с на попытку, 3 попытки
// итого (2 молчаливых авто-ретрая), оверлей «загружается…» после 5 с.
const VIDEO_LOAD_TIMEOUT_MS = 15000
const VIDEO_MAX_ATTEMPTS = 3
const VIDEO_LOADING_HINT_MS = 5000

type LoadState =
  | { kind: 'loading' }
  | { kind: 'not-found' }
  | { kind: 'auth-required' }
  | { kind: 'forbidden'; message: string; unlockInDays: number | null }
  | { kind: 'error'; message: string }
  | { kind: 'ok'; lesson: LessonContent }

// ТЗ-132: plain-text сегменты конспекта для озвучки — по абзацам (p/h/li),
// короткие склеиваются до ≤1800 символов (запас от лимита TTS 2000).
function extractSegments(html: string): string[] {
  const doc = new DOMParser().parseFromString(html, 'text/html')
  // ТЗ-137: доверенную вёрстку html-блоков не озвучиваем — сырой HTML попал бы
  // в озвучку мусором (кнопки/формы как текст).
  doc.querySelectorAll('.html-block').forEach((el) => el.remove())
  const blocks = Array.from(doc.querySelectorAll('p,h1,h2,h3,h4,li,blockquote'))
    .map(el => (el.textContent || '').trim())
    .filter(Boolean)
  const chunks = blocks.length > 0 ? blocks : [(doc.body.textContent || '').trim()].filter(Boolean)
  const out: string[] = []
  for (const b of chunks) {
    const last = out[out.length - 1]
    if (last && last.length + b.length + 2 <= 1800) out[out.length - 1] = `${last}\n\n${b}`
    else out.push(b)
  }
  return out
}

// ТЗ-132: формат времени аудио-линии «M:SS».
function fmtTime(s: number): string {
  const sec = Math.max(0, Math.round(s))
  return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`
}

// ТЗ-132 §5.1: SVG-иконки сегмента/читалки/плеера (дословно из мокапа).
const BookIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M4 5.5A2.5 2.5 0 016.5 3H20v15H6.5A2.5 2.5 0 004 20.5z"/><path d="M4 20.5V5.5"/></svg>
)
const SpeakerIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M3 10v4a2 2 0 002 2h2l4 4V4L7 8H5a2 2 0 00-2 2z"/></svg>
)
const ExpandIcon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><path d="M8 3H5a2 2 0 00-2 2v3m18 0V5a2 2 0 00-2-2h-3m0 18h3a2 2 0 002-2v-3M3 16v3a2 2 0 002 2h3"/></svg>
)
// ТЗ-187: иконка «Поделиться» (lucide Share2) для ридер-бара.
const Share2Icon = () => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2}><circle cx="18" cy="5" r="3"/><circle cx="6" cy="12" r="3"/><circle cx="18" cy="19" r="3"/><path d="M8.6 13.5l6.8 4M15.4 6.5l-6.8 4"/></svg>
)
const PlayIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M8 5.5v13l11-6.5z"/></svg>
)
const PauseIcon = () => (
  <svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 5h3.5v14H7zM13.5 5H17v14h-3.5z"/></svg>
)

export default function LessonPage() {
  const { id } = useParams<{ id: string }>()
  const { open: openAuthModal } = useAuthModal()
  const { isLoggedIn } = useAuth()
  const [state, setState] = useState<LoadState>({ kind: 'loading' })
  const location = useLocation()
  const navigate = useNavigate()
  // ТЗ-151: цепочка бесшовного чтения. Источник — location.state.keepReader,
  // который ставит CTA читалки (Задача 1). Храним локально, чтобы флаг
  // пережил внутренние перерендеры, и сразу стираем из history (replace) —
  // повторный заход по истории/шеринг ссылки не должен авто-открывать читалку.
  const [readerChain, setReaderChain] = useState<boolean>(
    () => (location.state as any)?.keepReader === true,
  )
  useEffect(() => {
    if ((location.state as any)?.keepReader) {
      setReaderChain(true)
      navigate(location.pathname, { replace: true, state: {} })
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [location.key])

  // ТЗ-151: урок не загрузился (not-found/forbidden/error) — цепочка сбрасывается,
  // юзер видит обычный гейт-экран, читалка не висит поверх.
  useEffect(() => {
    if (state.kind !== 'loading' && state.kind !== 'ok') setReaderChain(false)
  }, [state.kind])

  useEffect(() => {
    if (!id) return
    setState({ kind: 'loading' })
    fetchLesson(id)
      .then(lesson => setState({ kind: 'ok', lesson }))
      .catch((err: any) => {
        if (err?.status === 404) return setState({ kind: 'not-found' })
        if (err?.status === 401) return setState({ kind: 'auth-required' })
        if (err?.status === 403) {
          const reason = err?.data?.reason || err?.data?.error
          const message =
            reason === 'subscription_expired'
              ? 'Ваша подписка истекла — продлите тариф, чтобы продолжить обучение.'
              : reason === 'test_blocked'
                ? 'Сначала пройдите тест предыдущего урока.'
                : reason === 'locked_by_drip'
                  ? 'Урок пока закрыт — он откроется по расписанию курса.'
                  : err?.message || 'Доступ к уроку закрыт'
          const unlockInDays =
            reason === 'locked_by_drip' && Number.isFinite(err?.data?.unlock_in_days)
              ? Number(err.data.unlock_in_days)
              : null
          return setState({ kind: 'forbidden', message, unlockInDays })
        }
        setState({ kind: 'error', message: err?.message || 'Не удалось загрузить урок' })
      })
    // isLoggedIn в deps (ТЗ-106 Задача 2): доступ к уроку зависит от JWT
    // (200/401/403, locked_by_drip) — после логина/логаута перезапрашиваем.
  }, [id, isLoggedIn])

  if (state.kind === 'loading') {
    if (readerChain) {
      // ТЗ-151: бесшовный переход — тот же тёмный полноэкранный контекст,
      // что у читалки; страница под ней не «проблескивает».
      return (
        <div className="rm-loading">
          <div className="rm-loading-spin" />
        </div>
      )
    }
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#0a0a0a' }}>
        <div className="w-8 h-8 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  if (state.kind === 'not-found') {
    return (
      <Shell>
        <GraduationCap size={40} className="mx-auto mb-4 text-[#4B5563]" />
        <h1 className="text-xl font-semibold text-white mb-2">Урок не найден</h1>
        <p className="text-sm text-[#9CA3AF] mb-6">
          Возможно, урок снят с публикации или ссылка устарела.
        </p>
        <Link to="/education" className="text-[#00D4FF] hover:underline text-sm">Все курсы</Link>
      </Shell>
    )
  }

  if (state.kind === 'auth-required') {
    return (
      <Shell>
        <Lock size={40} className="mx-auto mb-4 text-[#4B5563]" />
        <h1 className="text-xl font-semibold text-white mb-2">Войдите, чтобы открыть урок</h1>
        <p className="text-sm text-[#9CA3AF] mb-6">
          Этот урок доступен ученикам курса. Войдите или запишитесь на курс.
        </p>
        <button
          type="button"
          onClick={() => openAuthModal()}
          className="h-11 px-6 rounded-xl text-[13px] font-bold transition-all hover:brightness-115"
          style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
        >
          Войти
        </button>
      </Shell>
    )
  }

  if (state.kind === 'forbidden') {
    return (
      <Shell>
        <Lock size={40} className="mx-auto mb-4 text-[#4B5563]" />
        <h1 className="text-xl font-semibold text-white mb-2">Урок недоступен</h1>
        <p className="text-sm text-[#9CA3AF] mb-2">{state.message}</p>
        {state.unlockInDays !== null && (
          <p className="text-sm text-[#FBBF24] mb-4">Откроется через {state.unlockInDays} дн.</p>
        )}
        <Link to="/education" className="text-[#00D4FF] hover:underline text-sm">Все курсы</Link>
      </Shell>
    )
  }

  if (state.kind === 'error') {
    return (
      <Shell>
        <h1 className="text-xl font-semibold text-white mb-2">Не удалось загрузить урок</h1>
        <p className="text-sm text-[#9CA3AF] mb-6">{state.message}</p>
        <Link to="/education" className="text-[#00D4FF] hover:underline text-sm">Все курсы</Link>
      </Shell>
    )
  }

  return (
    <LessonView
      lesson={state.lesson}
      onChanged={l => setState({ kind: 'ok', lesson: l })}
      autoOpenReader={readerChain}
      onReaderClosed={() => setReaderChain(false)}
    />
  )
}

const KIND_LABEL: Record<string, string> = {
  video: 'Видео',
  text: 'Текст',
  video_text: 'Видео + текст',
}

function Shell({ children }: { children: React.ReactNode }) {
  return (
    <div
      className="min-h-screen flex items-center justify-center px-3 text-center"
      style={{ backgroundColor: '#0a0a0a' }}
    >
      <div className="max-w-sm">{children}</div>
    </div>
  )
}

function LessonView({ lesson, onChanged, autoOpenReader, onReaderClosed }: {
  lesson: LessonContent
  onChanged: (l: LessonContent) => void
  autoOpenReader?: boolean // ТЗ-151: переход из читалки — сразу открыть читалку нового урока
  onReaderClosed?: () => void // ТЗ-151: ручное закрытие обрывает цепочку чтения
}) {
  const { isLoggedIn } = useAuth()
  const { open: openAuthModal } = useAuthModal()
  const navigate = useNavigate()
  const [answers, setAnswers] = useState<(number | null)[]>(
    () => lesson.test?.questions.map(() => null) ?? [],
  )
  const [testResult, setTestResult] = useState<{ score: number; passed: boolean } | null>(null)
  const [testError, setTestError] = useState<string | null>(null)
  const [submitting, setSubmitting] = useState(false)
  const [completing, setCompleting] = useState(false)
  const [completeError, setCompleteError] = useState<string | null>(null)
  // ТЗ-129: детект недоступности видео (onLoad не сработал / onError).
  // ТЗ-165: 15 с на попытку, 2 молчаливых авто-ретрая (счётчик videoAttemptRef).
  const [videoFailed, setVideoFailed] = useState(false)
  const [videoRetryKey, setVideoRetryKey] = useState(0)
  const [videoLoadingHint, setVideoLoadingHint] = useState(false)
  // ТЗ-190: сворачивание прилипшего видео на мобильном — на сессию просмотра
  // (не в localStorage). Свёрнуто → iframe размонтирован, звук остановлен.
  const [videoCollapsed, setVideoCollapsed] = useState(false)
  const videoLoadedRef = useRef(false)
  const videoAttemptRef = useRef(0)

  // ТЗ-127 Задача 4: ридер-бар конспекта — шаг 10%, диапазон 80–130%,
  // настройка в localStorage переживает переходы между уроками.
  const [readerScale, setReaderScale] = useState(() => {
    const v = Number(window.localStorage.getItem('lms_reader_scale'))
    return Number.isFinite(v) && v >= 0.8 && v <= 1.3 ? v : 1
  })
  const setScale = (v: number) => {
    const clamped = Math.min(1.3, Math.max(0.8, Math.round(v * 10) / 10))
    setReaderScale(clamped)
    window.localStorage.setItem('lms_reader_scale', String(clamped))
  }

  // ТЗ-132: режимы конспекта «Читать/Слушать» (НЕ персистим — каждый заход
  // начинается с чтения).
  const [segMode, setSegMode] = useState<'read' | 'listen'>('read')
  // Читалка: позиция/посещённые страницы — на сессию (state в LessonPage,
  // localStorage не используем).
  const [readOpen, setReadOpen] = useState(false)
  const [rmPage, setRmPage] = useState(1)
  const [rmPages, setRmPages] = useState(1)
  const [visited, setVisited] = useState<Set<number>>(new Set())
  const [rmDone, setRmDone] = useState(false)
  // ТЗ-263 Задача 5: тост может нести кнопку-действие (string-форма
  // сохранена для существующих вызовов)
  const [toast, setToast] = useState<string | { message: string; actionLabel?: string; onAction?: () => void } | null>(null)
  // ТЗ-187: «Меджик-линк» — разовая ссылка для гостя (квота 2/12 ч на бэке).
  const [shareOpen, setShareOpen] = useState(false)
  const [shareUrl, setShareUrl] = useState<string | null>(null)
  const [shareBusy, setShareBusy] = useState(false)
  // ТЗ-184: флаг автозаписи (auto_enrolled из ответа test/complete)
  const [autoEnrolled, setAutoEnrolled] = useState(false)
  const toastTimerRef = useRef<number | undefined>(undefined)
  const sentinelRef = useRef<HTMLDivElement | null>(null)
  const autoFiredRef = useRef(false)

  const hasTest = !!lesson.test && lesson.test.questions.length > 0
  const completed = !!lesson.progress?.completed
  const embedUrl = useMemo(
    () => (lesson.video_embed_url ? toEmbedUrl(lesson.video_embed_url) : null),
    [lesson.video_embed_url],
  )

  // ─── ТЗ-234: фиксация просмотра, восстановление и трекинг скролла ────────
  // LessonView живёт при переходе prev/next (не пересоздаётся) — эффект
  // ключуется lesson.id. Гость — ничего не шлёт и не восстанавливает.
  const userScrolledRef = useRef(false)
  // ТЗ-236: refs для гарда/flush — эффект трекинга не пересоздаётся при
  // открытии читалки (deps не трогаем), актуальные значения — через ref.
  const readOpenRef = useRef(false)
  readOpenRef.current = readOpen
  const rmPageRef = useRef(1)
  rmPageRef.current = rmPage
  // ТЗ-236: postView вынесен из эффекта — используется и трекингом, и
  // handleRmPage (персист страницы читалки). fetch вместо api-клиента:
  // тестовые моки '@/lib/api' знают только getToken; keepalive — тот же fetch.
  const postView = useCallback((body: Record<string, number>, keepalive = false) => {
    if (!isLoggedIn) return
    try {
      fetch(`${API_BASE}/education/lessons/${lesson.id}/view`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify(body),
        ...(keepalive ? { keepalive: true } : {}),
      }).catch(() => undefined)
    } catch {
      // тестовые моки '@/lib/api' без getToken / среда без fetch — молча
    }
  }, [lesson.id, isLoggedIn])


  useEffect(() => {
    if (!isLoggedIn) return

    // 4.1 фиксация просмотра (fire-and-forget, ошибки молча)
    postView({})

    // 4.2 восстановление позиции: только непройденный урок с сохранённым
    // скроллом. Детект юзер-скролла — по wheel/touchmove/keydown, НЕ по
    // scroll (программный scrollTo сам генерирует scroll-событие и иначе
    // отменил бы собственный повтор через 500 мс — изображения/видео
    // догружают высоту).
    userScrolledRef.current = false
    const markUserScroll = () => { userScrolledRef.current = true }
    window.addEventListener('wheel', markUserScroll, { passive: true })
    window.addEventListener('touchmove', markUserScroll, { passive: true })
    window.addEventListener('keydown', markUserScroll)
    const saved = lesson.my_view?.scroll_percent
    const timers: number[] = []
    if (!completed && typeof saved === 'number' && saved > 0) {
      const apply = () => {
        if (userScrolledRef.current) return
        const max = document.documentElement.scrollHeight - window.innerHeight
        if (max > 0) window.scrollTo(0, saved * max)
      }
      requestAnimationFrame(apply)
      timers.push(window.setTimeout(apply, 500))
    }

    // 4.3 трекинг скролла: throttle 3 с; финальный flush на hidden/pagehide
    // через fetch keepalive (не sendBeacon — нет заголовка Authorization).
    let lastSent = 0
    const currentPercent = () => {
      const max = document.documentElement.scrollHeight - window.innerHeight
      return max > 0 ? Math.min(1, Math.max(0, window.scrollY / max)) : 0
    }
    // ТЗ-236 (заменяет гард ТЗ-235 по body.style): пока читалка открыта,
    // scroll_percent НЕ пишется никогда — под fixed-body локом (ТЗ-235)
    // window.scrollY === 0 и flush затирал бы сохранённую позицию нулём.
    // При закрытии читалки cleanup лока делает scrollTo(scrollY) →
    // scroll-событие → onScroll сам перезапишет корректный процент.
    const flushKeepalive = () =>
      postView(
        readOpenRef.current ? { rm_page: rmPageRef.current } : { scroll_percent: currentPercent() },
        true,
      )
    const onScroll = () => {
      if (readOpenRef.current) return
      const now = Date.now()
      if (now - lastSent < 3000) return
      lastSent = now
      postView({ scroll_percent: currentPercent() })
    }
    const onVisibility = () => { if (document.visibilityState === 'hidden') flushKeepalive() }
    window.addEventListener('scroll', onScroll, { passive: true })
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pagehide', flushKeepalive)

    return () => {
      window.removeEventListener('wheel', markUserScroll)
      window.removeEventListener('touchmove', markUserScroll)
      window.removeEventListener('keydown', markUserScroll)
      window.removeEventListener('scroll', onScroll)
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pagehide', flushKeepalive)
      timers.forEach((t) => window.clearTimeout(t))
    }
  }, [lesson.id, isLoggedIn, completed, postView]) // eslint-disable-line react-hooks/exhaustive-deps

  // ТЗ-129: сброс состояния видео при смене урока (LessonView живёт при
  // переходе prev/next — компонент по роуту не пересоздаётся).
  // ТЗ-165: сброс и счётчика попыток, и оверлея загрузки.
  // ТЗ-190: свёрнутость — на текущий просмотр, при смене урока разворачиваем.
  useEffect(() => {
    setVideoFailed(false)
    setVideoRetryKey(0)
    setVideoLoadingHint(false)
    setVideoCollapsed(false)
    videoLoadedRef.current = false
    videoAttemptRef.current = 0
  }, [lesson.id])

  // ТЗ-193: ResizeObserver высоты стрипа удалён — стрип на мобильном больше
  // не липкий (липким только видео), точка прилипания — константа 64px в CSS.

  // ТЗ-165: таймаут 15 с на попытку — нет onLoad → молчаливый авто-ретрай
  // (до VIDEO_MAX_ATTEMPTS попыток), затем VideoErrorCard. После
  // VIDEO_LOADING_HINT_MS без onLoad — нейтральный оверлей «загружается…».
  // Ref'ы, чтобы таймеры после успешной загрузки стейт не трогали.
  useEffect(() => {
    if (!embedUrl || videoFailed) return
    videoLoadedRef.current = false
    setVideoLoadingHint(false)
    const hintT = window.setTimeout(() => {
      if (!videoLoadedRef.current) setVideoLoadingHint(true)
    }, VIDEO_LOADING_HINT_MS)
    const t = window.setTimeout(() => {
      if (videoLoadedRef.current) return
      if (videoAttemptRef.current < VIDEO_MAX_ATTEMPTS - 1) {
        videoAttemptRef.current += 1
        setVideoRetryKey(k => k + 1) // ремаунт iframe, эффект перезапустится
      } else {
        setVideoFailed(true)
      }
    }, VIDEO_LOAD_TIMEOUT_MS)
    return () => {
      window.clearTimeout(t)
      window.clearTimeout(hintT)
    }
  }, [embedUrl, videoRetryKey, videoFailed])

  const reload = () =>
    fetchLesson(lesson.id).then(onChanged).catch(() => undefined)

  const runTest = () => {
    if (submitting) return
    if (answers.some(a => a === null)) {
      setTestError('Ответьте на все вопросы')
      return
    }
    setSubmitting(true)
    setTestError(null)
    submitLessonTest(lesson.id, answers as number[])
      .then(async r => {
        setTestResult({ score: r.test_score, passed: r.passed })
        // ТЗ-184: бэк автоматически записал на курс — тост + флаг в стейте
        // (флаг страхует от повторного тоста, если /complete тоже вернёт флаг)
        if (r.auto_enrolled && !autoEnrolled) {
          setAutoEnrolled(true)
          showToast('Вы записаны на курс — прогресс сохраняется')
        }
        // Пройденный тест сразу фиксируем в прогрессе (complete проверит pass_score сам).
        // Автозапись происходит в первом запросе (/test), /complete уже видит запись.
        if (r.passed) {
          await completeLesson(lesson.id, r.test_score)
            .then(cr => {
              if (cr.auto_enrolled && !autoEnrolled) {
                setAutoEnrolled(true)
                showToast('Вы записаны на курс — прогресс сохраняется')
              }
            })
            .then(reload)
            .catch(() => undefined)
        }
      })
      .catch((err: any) => setTestError(err?.message || 'Не удалось проверить ответы'))
      .finally(() => setSubmitting(false))
  }

  const markCompleted = () => {
    if (completing || completed) return
    setCompleting(true)
    setCompleteError(null)
    completeLesson(lesson.id)
      .then(cr => {
        // ТЗ-184: автозапись произошла в этом запросе
        if (cr.auto_enrolled && !autoEnrolled) {
          setAutoEnrolled(true)
          showToast('Вы записаны на курс — прогресс сохраняется')
        }
      })
      .then(reload)
      .catch((err: any) => setCompleteError(err?.message || 'Не удалось отметить прогресс'))
      .finally(() => setCompleting(false))
  }

  const testPassedNow = testResult?.passed || (completed && lesson.progress?.test_score != null)
  // ТЗ-127 Задача 6: блокировка «Следующий урок» при непройденном блокирующем тесте
  const nextBlocked = hasTest && lesson.test!.is_blocking && !testPassedNow

  const resetTest = () => {
    setAnswers(lesson.test?.questions.map(() => null) ?? [])
    setTestResult(null)
    setTestError(null)
  }

  // ТЗ-132: сброс режимов конспекта при смене урока (LessonView переживает
  // переход prev/next — компонент по роуту не пересоздаётся).
  // ТЗ-151: если переход пришёл из читалки (autoOpenReader) и у нового урока
  // есть конспект — читалка НЕ закрывается, а сразу открывается на новом уроке.
  useEffect(() => {
    setSegMode('read')
    setAutoEnrolled(false)
    setReadOpen(!!autoOpenReader && !!lesson.text_content)
    // ТЗ-236: стоп-точка читалки — из my_view.rm_page (нет — 1); восстановленные
    // страницы считаем посещёнными, иначе гейт allVisited (ТЗ-132) блокировал бы
    // «Завершить урок ✓» до пролистывания всего конспекта заново
    const savedRmPage = lesson.my_view?.rm_page ?? 1
    setRmPage(savedRmPage)
    setVisited(new Set(Array.from({ length: savedRmPage }, (_, i) => i + 1)))
    setRmDone(false)
    setShareOpen(false)
    setShareUrl(null)
    autoFiredRef.current = false
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lesson.id])

  // ТЗ-237: выделения/заметки — состояние на урок; контейнеры painting —
  // обычный вид (state, не ref — нужен ре-рендер) и контент читалки.
  const [highlights, setHighlights] = useState<Highlight[]>([])
  const [expansions, setExpansions] = useState<LessonExpansion[]>([]) // ТЗ-259
  const [openExpansion, setOpenExpansion] = useState<LessonExpansion | null>(null) // ТЗ-259
  const [expansionStack, setExpansionStack] = useState<LessonExpansion[]>([]) // ТЗ-264: стек модала
  const [normalContentEl, setNormalContentEl] = useState<HTMLElement | null>(null)
  const [readerContentEl, setReaderContentEl] = useState<HTMLElement | null>(null)
  const [hlCoach, setHlCoach] = useState(false)
  const [hlFirstToast, setHlFirstToast] = useState(false)
  // Стабильная ссылка: memo-компаратор SafeHtmlContent сравнивает innerRef —
  // инлайн-стрелка пересоздавала бы innerHTML на каждый рендер (и терла <mark>)
  const handleContentRef = useCallback((el: HTMLDivElement | null) => {
    contentRef.current = el
    setNormalContentEl(el)
  }, [])
  const showToast = useCallback((msg: string | { message: string; actionLabel?: string; onAction?: () => void }) => {
    setToast(msg)
    window.clearTimeout(toastTimerRef.current)
    // Тост с кнопкой действия («К тесту ↓») держим дольше, чтобы успеть нажать
    const duration = typeof msg !== 'string' && msg.actionLabel ? 8000 : 4500
    toastTimerRef.current = window.setTimeout(() => setToast(null), duration)
  }, [])

  // ТЗ-237: хайлайты урока — только авторизованным (гость не трекается и не
  // получает чужих данных); смена урока — перезагрузка.
  useEffect(() => {
    if (!isLoggedIn) { setHighlights([]); return }
    let cancelled = false
    try {
      fetchHighlights({ lesson_id: lesson.id })
        .then(d => { if (!cancelled) setHighlights(Array.isArray(d?.items) ? d.items : []) })
        .catch(() => { if (!cancelled) setHighlights([]) })
      // ТЗ-259: материалы «Детальнее» — общий слой (гостю отдастся только ready)
      fetchExpansions(lesson.id)
        .then(d => {
          if (cancelled) return
          const items = Array.isArray(d?.items) ? d.items : []
          setExpansions(items)
          // Правка-1 ТЗ-259/3: пуш/письмо ведут на ?expansion=<id> — открываем модал
          const expId = new URLSearchParams(window.location.search).get('expansion')
          if (expId) {
            const found = items.find((x: LessonExpansion) => x.id === expId)
            if (found) setOpenExpansion(found)
          }
        })
        .catch(() => { if (!cancelled) setExpansions([]) })

    } catch {
      // тестовые моки educationApi без fetchHighlights — молча
      setHighlights([])
    }
    return () => { cancelled = true }
  }, [lesson.id, isLoggedIn])

  // ТЗ-263 Задача 4: материал из тулбара «Детальнее» — сразу в state
  const handleExpansionRequested = useCallback((e: LessonExpansion) => {
    setExpansions(prev => prev.some(x => x.id === e.id) ? prev : [...prev, e])
  }, [])

  // ТЗ-263 Задача 4-5: poll готовности, только пока есть «собирается»;
  // переход generating→ready → кликабельный тост.
  useEffect(() => {
    if (!expansions.some(e => e.status === 'generating')) return
    const t = window.setInterval(() => {
      fetchExpansions(lesson.id)
        .then(d => {
          const items = Array.isArray(d?.items) ? d.items : []
          setExpansions(prev => {
            const readyOnes = items.filter((x: LessonExpansion) => x.status === 'ready' && prev.some(p => p.id === x.id && p.status === 'generating'))
            if (readyOnes.length > 0) {
              const first = readyOnes[0]
              showToast({ message: `Материал готов: ${first.title}`, actionLabel: 'Открыть', onAction: () => setOpenExpansion(first) })
            }
            return items
          })
        })
        .catch(() => undefined)
    }, 30_000)
    return () => window.clearInterval(t)
  }, [expansions, lesson.id, showToast])

  // ТЗ-237 задача 9: диплинк ?hl=<id> — прокрутка к выделению + flash.
  // Orphan/удалённый — молча открываем урок без прокрутки (9.3).
  // 9.4: ?q=<share_token> (возврат с публичной ссылки) — резолв в hl_id.
  const [resolvedHlId, setResolvedHlId] = useState<string | null>(null)
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get('q')
    if (!q) return
    try {
      resolveQuoteToken(q)
        .then(r => { if (r.lesson_id === lesson.id) setResolvedHlId(r.highlight_id) })
        .catch(() => undefined)
    } catch { /* тестовые моки без resolveQuoteToken */ }
  }, [lesson.id])

  const hlDeepLinkDoneRef = useRef(false)
  useEffect(() => {
    const hlId = new URLSearchParams(window.location.search).get('hl') || resolvedHlId
    // приёмка F2: one-shot — повторные тоглы читалки/новые выделения при ?hl=
    // в URL не дёргают скролл и не повторяют flash
    if (!hlId || highlights.length === 0 || hlDeepLinkDoneRef.current) return
    const t = window.setTimeout(() => {
      const mark = document.querySelector(`mark[data-hl-id="${hlId}"]`) as HTMLElement | null
      if (!mark) return
      hlDeepLinkDoneRef.current = true
      if (readOpen) {
        // приёмка F2: в читалке — переход на СТРАНИЦУ с mark (rmGo), иначе
        // индикатор страницы врёт и перепагинация снапнет обратно (задача 9.2)
        const strip = mark.closest('.rm-strip') as HTMLElement | null
        if (strip && strip.scrollWidth > 0 && rmPages > 0) {
          const colWidth = strip.scrollWidth / rmPages
          const page = Math.min(rmPages, Math.max(1, Math.floor(mark.offsetLeft / colWidth) + 1))
          handleRmPage(page)
        }
      } else {
        mark.scrollIntoView({ block: 'center' })
      }
      mark.classList.add('edu-hl-flash')
      window.setTimeout(() => mark.classList.remove('edu-hl-flash'), 1600)
    }, 350) // после painting (paint идёт по highlights в HighlightLayer)
    return () => window.clearTimeout(t)
  }, [highlights, readOpen, resolvedHlId, rmPages]) // eslint-disable-line react-hooks/exhaustive-deps

  // ТЗ-237 задача 6: коучмарк при первом открытии урока с контентом —
  // один раз (localStorage), автоскрытие 6 с, всем ролям (воронка).
  useEffect(() => {
    if (!lesson.text_content) return
    try {
      if (localStorage.getItem('lms_hl_coach_seen')) return
    } catch { return }
    setHlCoach(true)
    const t = window.setTimeout(() => {
      setHlCoach(false)
      try { localStorage.setItem('lms_hl_coach_seen', '1') } catch { /* ignore */ }
    }, 6000)
    return () => window.clearTimeout(t)
  }, [lesson.id]) // eslint-disable-line react-hooks/exhaustive-deps

  const dismissHlCoach = useCallback(() => {
    setHlCoach(false)
    try { localStorage.setItem('lms_hl_coach_seen', '1') } catch { /* ignore */ }
  }, [])

  // ТЗ-237 задача 6.2: тост первого сохранения — один раз, с «Открыть» →
  // вкладка «Заметки» курса.
  const handleFirstSaved = useCallback(() => {
    try {
      if (localStorage.getItem('lms_hl_first_saved')) return
      localStorage.setItem('lms_hl_first_saved', '1')
    } catch { /* ignore */ }
    setHlFirstToast(true)
    window.setTimeout(() => setHlFirstToast(false), 6000)
  }, [])

  // ТЗ-187: создание разовой ссылки. Квота/права — на бэке: 429 показываем
  // тостом с текстом ошибки (retry_after_hours в сообщении бэка).
  const createShare = useCallback(() => {
    if (shareBusy) return
    setShareBusy(true)
    shareLesson(lesson.id)
      .then(r => {
        setShareUrl(r.url)
        setShareOpen(true)
      })
      .catch((err: any) => showToast(err?.message || 'Не удалось создать ссылку'))
      .finally(() => setShareBusy(false))
  }, [lesson.id, shareBusy, showToast])

  const copyShareUrl = useCallback(() => {
    if (!shareUrl) return
    navigator.clipboard.writeText(shareUrl)
      .then(() => showToast('Ссылка скопирована'))
      .catch(() => showToast(shareUrl))
  }, [shareUrl, showToast])

  // ТЗ-173 (дочинка): файл урока — кнопка с fetch вместо <a href>: протухший
  // токен (401) → AuthModal вместо сырого JSON, прочие ошибки — тостом.
  // redirect:'manual' — берём Location 302 без скачивания тела файла.
  const onMaterialFileClick = useCallback(async (materialId: string) => {
    if (!isLoggedIn) {
      showToast('Войдите, чтобы скачать материал')
      openAuthModal('login', { returnUrl: window.location.pathname })
      return
    }
    try {
      const res = await fetch(materialDownloadPath(materialId), {
        headers: { Authorization: `Bearer ${getToken()}` },
        redirect: 'manual',
      })
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get('location')
        if (loc) {
          window.open(loc, '_blank')
          return
        }
      }
      if (res.status === 401) {
        openAuthModal('login', { returnUrl: window.location.pathname })
        return
      }
      const data = await res.json().catch(() => ({}))
      showToast(data?.error || `Ошибка ${res.status}`)
    } catch {
      showToast('Не удалось скачать материал')
    }
  }, [isLoggedIn, openAuthModal, showToast])

  // ТЗ-270 (ревью UX): автоскролл к тесту выключен, но в тосте есть явная
  // кнопка «К тесту ↓» — прокрутка происходит только по тапу ученика.
  const testRef = useRef<HTMLDivElement | null>(null)
  const showTestToast = useCallback((source: 'read' | 'listen') => {
    showToast({
      message: source === 'listen' ? 'Прослушано до конца — теперь тест' : 'Конспект прочитан — теперь тест',
      actionLabel: 'К тесту ↓',
      onAction: () => testRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }),
    })
  }, [showToast])

  // ТЗ-132 Задача 4: автозачёт урока за чтение/прослушивание/скролл.
  // Вилка: без теста — completeLesson; с тестом — тост с кнопкой-якорем.
  const autoComplete = useCallback(
    (source: 'read' | 'listen' | 'scroll') => {
      if (!lesson.has_full_access || completed || autoFiredRef.current) return
      autoFiredRef.current = true
      if (hasTest) {
        showTestToast(source === 'listen' ? 'listen' : 'read')
        return
      }
      completeLesson(lesson.id)
        .then(reload)
        .catch(() => {
          autoFiredRef.current = false
        })
      showToast(source === 'listen' ? 'Конспект прослушан — урок засчитан ✓' : 'Урок засчитан ✓')
    },
    [completed, hasTest, lesson.id, lesson.has_full_access, reload, showToast, showTestToast],
  )

  // ТЗ-132 Задача 2: озвучка конспекта («Слушать»).
  const segments = useMemo(() => extractSegments(lesson.text_content || ''), [lesson.text_content])

  // ТЗ-143: chart-блоки конспекта — живые графики монтируются порталами в
  // пустые div.chart-block после рендера dangerouslySetInnerHTML.
  // ТЗ-201: та же механика для div.tag-select-block — живой блок тегов.
  // ТЗ-202: и для div.community-tags-block — теги сообщества.
  const contentRef = useRef<HTMLDivElement | null>(null)
  const [chartMounts, setChartMounts] = useState<{ el: HTMLElement; attrs: ChartBlockAttrs }[]>([])
  const [tagSelectMounts, setTagSelectMounts] = useState<HTMLElement[]>([])
  const [communityTagsMounts, setCommunityTagsMounts] = useState<HTMLElement[]>([])
  useEffect(() => {
    const root = contentRef.current
    if (!root || !lesson) { setChartMounts([]); setTagSelectMounts([]); setCommunityTagsMounts([]); return }
    const els = Array.from(root.querySelectorAll<HTMLElement>('div.chart-block'))
    setChartMounts(els.map((el) => ({ el, attrs: readChartBlockAttrs(el) })))
    setTagSelectMounts(Array.from(root.querySelectorAll<HTMLElement>('div.tag-select-block')))
    setCommunityTagsMounts(Array.from(root.querySelectorAll<HTMLElement>('div.community-tags-block')))
  }, [lesson, segMode]) // segMode: читалка пересобирает DOM конспекта
  const audio = useLessonAudio({
    lessonId: lesson.id,
    segments,
    active: segMode === 'listen',
    onListened: () => autoComplete('listen'),
    onError: (e) => {
      if (e.kind === 'fatal') {
        showToast(e.message)
        setSegMode('read') // тост «Озвучка недоступна» + возврат в «Читать»
      } else if (e.kind === 'toast') {
        showToast(e.message)
      }
      // kind === 'disabled' — заглушка «Аудио временно отключено» по audio.disabled
    },
  })

  // ТЗ-132 Задача 4 п.3: автозачёт за скролл — sentinel после конспекта
  // должен быть виден ≥2 с непрерывно (уход из вьюпорта сбрасывает таймер).
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || !lesson.text_content) return
    let timer: number | undefined
    const io = new IntersectionObserver(
      entries => {
        for (const en of entries) {
          if (en.isIntersecting) {
            if (timer == null) {
              timer = window.setTimeout(() => autoComplete('scroll'), 2000)
            }
          } else if (timer != null) {
            window.clearTimeout(timer)
            timer = undefined
          }
        }
      },
      { threshold: 0.6 },
    )
    io.observe(el)
    return () => {
      io.disconnect()
      if (timer != null) window.clearTimeout(timer)
    }
  }, [lesson.id, lesson.text_content, autoComplete])

  // ТЗ-132 Задача 3: читалка — страница и посещённые страницы.
  // ТЗ-236: + персист стоп-точки читалки (rm_page), fire-and-forget.
  const handleRmPage = useCallback((p: number) => {
    setRmPage(p)
    setVisited(prev => (prev.has(p) ? prev : new Set(prev).add(p)))
    postView({ rm_page: p })
  }, [postView])

  const onReadDone = useCallback(() => {
    if (!lesson.has_full_access || completed) return
    if (hasTest) {
      setReadOpen(false)
      showTestToast('read')
      return
    }
    completeLesson(lesson.id).then(reload).catch(() => undefined)
    setRmDone(true)
    // ТЗ-149: глобальный тост при открытой читалке не показываем —
    // ReadMode сам рисует .rm-note «Урок засчитан» (~3 с) по факту completed
  }, [completed, hasTest, lesson.id, lesson.has_full_access, reload, showToast, showTestToast])

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#0a0a0a' }}>
      {/* ТЗ-140: уроки не индексируем (контент дублирует карточку курса);
          canonical — на карточку. Slug курса из payload урока (в маршруте
          /education/lesson/:id slug нет). */}
      <Helmet>
        <meta name="robots" content="noindex, follow" />
        <link rel="canonical" href={canonicalCourse(lesson.course_slug)} />
      </Helmet>
      <div
        className="pt-24 pb-10"
        style={{ background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(0, 212, 255, 0.06), transparent)' }}
      >
        <div className="max-w-[1200px] mx-auto px-3 md:px-12">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}>
            <Link
              to={`/education/${encodeURIComponent(lesson.course_slug)}`}
              className="inline-flex items-center gap-2 text-sm text-[#6B7280] hover:text-white transition-colors mb-6 max-w-full"
            >
              <ArrowLeft size={16} className="flex-none" />
              {/* ТЗ-127 Задача 3: крошка мокапа — ellipsis на мобильном */}
              <span
                className="min-w-0"
                style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}
              >
                Образование · {lesson.course_title} · Урок {lesson.position}
              </span>
            </Link>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: easeOutExpo }}
          >
            {/* ТЗ-127 Задача 3: eyebrow «Урок N из M · Видео» (мокап .l-eyebrow) */}
            <p className="l-eyebrow">Урок {lesson.position} из {lesson.total_lessons} · {KIND_LABEL[lesson.kind] || 'Урок'}</p>
            <h1
              className="text-white font-bold tracking-tight mb-4"
              style={{ fontSize: 'clamp(26px, 3.5vw, 38px)', lineHeight: 1.15 }}
            >
              {lesson.title}
            </h1>
            {lesson.duration_min != null && (
              <span className="inline-flex items-center gap-1.5 text-[13px] text-[#9CA3AF]">
                <Clock size={14} />
                {lesson.duration_min} мин
              </span>
            )}
          </motion.div>
        </div>
      </div>

      {/* ТЗ-127 Задача 2: липкий стрип «Прогресс курса» — только залогиненному
          (у гостя прогресса нет, course_progress анониму всё равно 0/0). */}
      {isLoggedIn && lesson.course_progress.total_lessons > 0 && (
        <div className="lesson-strip">
          <div className="strip-in">
            <span className="s-label">Прогресс курса <b>{lesson.course_progress.percent}%</b></span>
            <div className="progress">
              <i style={{ width: `${lesson.course_progress.percent}%` }} />
            </div>
          </div>
        </div>
      )}

      <div className="max-w-[1200px] mx-auto px-3 md:px-12 pb-20">
        {/* ТЗ-127 Задача 1: open-banner гостю на free-preview уроке */}
        {!isLoggedIn && (
          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: easeOutExpo }}
            className="open-banner mt-2"
          >
            <div>
              Это <b>открытый урок</b> курса. Полная программа, тесты и материалы — после записи.
            </div>
            <Link
              to={`/education/${encodeURIComponent(lesson.course_slug)}`}
              className="inline-flex items-center justify-center h-10 px-5 rounded-xl text-[12.5px] font-bold transition-all hover:brightness-115"
              style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
            >
              Записаться на курс
            </Link>
          </motion.div>
        )}

        {/* ТЗ-127 Задача 7: layout 1fr + сайдбар «Программа курса» (на <960px
            сайдбар уходит вниз — колонка одна, aside после контента). */}
        <div className="lesson-layout">
          <div>
        {/* Видео (embed из белого списка доменов — бэк валидирует).
            ТЗ-129/ТЗ-165: детект недоступности эвристический (cross-origin
            iframe не даёт статуса) — 15 с на попытку, 2 молчаливых авто-ретрая
            (итого 3), затем карточка ошибки с «Повторить»; нативный onError —
            сразу карточка. Ограничение: если хост отдал загруженный
            iframe-документ, а видео внутри заблокировано — эвристика не ловит. */}
        {embedUrl && !videoFailed && !videoCollapsed && (
          // ТЗ-192: НЕ motion.div и никаких transform/will-change/filter на этом
          // элементе — sticky + композитный слой дрожит на iOS/Android при скролле.
          // Декоративные эффекты (blur кнопки, оверлей загрузки) — только на
          // дочерних элементах. CSS-страховка: .lesson-video-sticky !important.
          <div
            className="rounded-2xl overflow-hidden mb-8 lesson-video-sticky"
            style={{ border: '1px solid rgba(255,255,255,.08)' }}
          >
            {/* ТЗ-193: lesson-video-frame — композитный слой iframe (translateZ(0)
                на ВНУТРЕННЕМ контейнере; на sticky-элементе трансформы запрещены
                ТЗ-192). Не даёт iframe перерисовывать липкий блок при скролле. */}
            <div className="relative w-full lesson-video-frame" style={{ aspectRatio: '16/9' }}>
              <iframe
                key={videoRetryKey}
                src={embedUrl}
                title={lesson.title}
                className="absolute inset-0 w-full h-full"
                style={{ border: 0 }}
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
                onLoad={() => {
                  videoLoadedRef.current = true
                  setVideoLoadingHint(false)
                }}
                onError={() => setVideoFailed(true)}
              />
              {/* ТЗ-190: сворачивание прилипшего видео — размонтирует iframe
                  (звук/видео останавливаются), вместо блока — sticky-плашка. */}
              <button
                type="button"
                className="lesson-video-collapse-btn"
                aria-label="Свернуть видео"
                title="Свернуть видео"
                onClick={() => setVideoCollapsed(true)}
              >
                <X size={16} />
              </button>
              {/* ТЗ-165: нейтральный индикатор долгой загрузки — после 5 с без
                  onLoad. Не блокирует клики, исчезает при загрузке/ошибке. */}
              {videoLoadingHint && (
                <div
                  className="absolute inset-0 z-10 flex flex-col items-center justify-center gap-3 pointer-events-none"
                  style={{ background: 'rgba(0,0,0,0.6)', borderRadius: 'inherit' }}
                >
                  <div
                    className="w-8 h-8 rounded-full animate-spin"
                    style={{ border: '2px solid #D1D5DB', borderTopColor: 'transparent' }}
                  />
                  <div className="text-sm font-medium" style={{ color: '#D1D5DB' }}>
                    Видео загружается…
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
        {/* ТЗ-190: свёрнутое видео — компактная sticky-плашка, разворот
            возвращает iframe с чистым циклом загрузки (ТЗ-165). */}
        {embedUrl && !videoFailed && videoCollapsed && (
          <div className="lesson-video-sticky lesson-video-collapsed">
            <span>Видео свёрнуто · {videoHostName(lesson.video_embed_url)}</span>
            <button
              type="button"
              className="lesson-video-expand-btn"
              onClick={() => setVideoCollapsed(false)}
            >
              Развернуть
            </button>
          </div>
        )}
        {embedUrl && videoFailed && (
          <VideoErrorCard
            host={videoHostName(lesson.video_embed_url)}
            onRetry={() => {
              // ТЗ-165: ручной «Повторить» даёт полный цикл из 3 авто-попыток
              setVideoFailed(false)
              setVideoLoadingHint(false)
              videoLoadedRef.current = false
              videoAttemptRef.current = 0
              setVideoRetryKey(k => k + 1)
            }}
          />
        )}

        {/* ТЗ-132 Задача 1: ридер-бар — слева сегмент «Читать/Слушать», справа
            А−/100%/А+ и кнопка читалки (в режиме «Слушать» контролы скрыты).
            Масштаб — CSS-переменная --reader-scale на контейнере (.edu-content
            умножает кегли на var(--reader-scale,1)). */}
        {lesson.text_content && (
          <div className="reader-bar">
            <div className="seg-mode" role="tablist" aria-label="Режим конспекта">
              <button
                type="button"
                className={segMode === 'read' ? 'on' : ''}
                onClick={() => setSegMode('read')}
                role="tab"
                aria-selected={segMode === 'read'}
              >
                <BookIcon /> Читать
              </button>
              <button
                type="button"
                className={segMode === 'listen' ? 'on' : ''}
                onClick={() => setSegMode('listen')}
                role="tab"
                aria-selected={segMode === 'listen'}
              >
                <SpeakerIcon /> Слушать
              </button>
            </div>
            {segMode === 'read' && (
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  className="rb-btn"
                  title="Уменьшить текст"
                  disabled={readerScale <= 0.8}
                  onClick={() => setScale(readerScale - 0.1)}
                >
                  А−
                </button>
                <span className="rb-val" title="Сбросить размер" onClick={() => setScale(1)}>
                  {Math.round(readerScale * 100)}%
                </span>
                <button
                  type="button"
                  className="rb-btn"
                  title="Увеличить текст"
                  disabled={readerScale >= 1.3}
                  onClick={() => setScale(readerScale + 0.1)}
                >
                  А+
                </button>
                {/* ТЗ-132 Задача 3: вход в полноэкранную читалку (только «Читать»). */}
                <button type="button" className="rb-full" title="Режим чтения" onClick={() => setReadOpen(true)}>
                  <ExpandIcon />
                </button>
              </div>
            )}
            {/* ТЗ-187: «Меджик-линк» — разовая ссылка на урок для гостя.
                Гость видит только текст конспекта, поэтому кнопка живёт в
                ридер-баре (рендерится только когда конспект есть). */}
            <button
              type="button"
              className="rb-full"
              title="Поделиться уроком"
              disabled={shareBusy}
              onClick={createShare}
            >
              <Share2Icon />
            </button>
          </div>
        )}

        {/* ТЗ-132 Задача 2: аудио-линия «Слушать» — под reader-bar, текст
            конспекта на странице остаётся (можно следить глазами). */}
        {lesson.text_content && segMode === 'listen' && (
          audio.disabled ? (
            <div className="listen-bar">
              <span className="lb-disabled">Аудио временно отключено</span>
            </div>
          ) : (
            <div className="listen-bar">
              <button type="button" className="lb-play" onClick={audio.toggle} title="Слушать конспект">
                {audio.playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <div className="lb-body">
                <div
                  className="lb-track"
                  onClick={e => {
                    const r = e.currentTarget.getBoundingClientRect()
                    audio.seekByFraction((e.clientX - r.left) / r.width)
                  }}
                >
                  <i style={{ width: `${audio.pct}%` }} />
                </div>
                <div className="lb-meta">
                  <span>{fmtTime(audio.cur)}</span>
                  <span>
                    ≈ {fmtTime(audio.total)} · голос «Диктор»{audio.browserVoice ? ' · браузерный' : ''}
                  </span>
                </div>
              </div>
              <button type="button" className="lb-speed" onClick={audio.cycleSpeed} title="Скорость озвучки">
                {audio.speedLabel}
              </button>
            </div>
          )
        )}

        {/* Текст урока — HTML, санитизированный на бэке (sanitizeLessonHtml).
            Типографика — общий .edu-content (ТЗ-108), тот же класс, что в
            предпросмотре админки и карточке курса.
            Контент — SafeHtmlContent (memo): React 19 пересоздаёт innerHTML
            при любом ререндере родителя, что отбрасывает портальные
            chart-блоки (ТЗ-143) — см. компонент. */}
        {lesson.text_content && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.1, ease: easeOutExpo }}
            className="rounded-2xl px-4 md:px-6 py-6 mb-8"
            style={{
              background: 'rgba(255,255,255,.02)',
              border: '1px solid rgba(255,255,255,.05)',
              ['--reader-scale' as string]: readerScale,
            }}
          >
        {/* ТЗ-237: коучмарк первого открытия (§2.5) — у начала текста, всем ролям */}
        {hlCoach && lesson.text_content && (
          <div className="hl-coach mb-4" onClick={dismissHlCoach} style={{ cursor: 'pointer' }}>
            <div className="flex items-start gap-3">
              <div className="ic">💡</div>
              <div>
                <div className="t">Выделите текст</div>
                <div className="d">Сохраните в заметки или поделитесь цитатой — выделите фрагмент конспекта.</div>
              </div>
            </div>
          </div>
        )}
            <SafeHtmlContent
              html={lesson.text_content}
              className="edu-content text-[#D1D5DB] leading-relaxed"
              innerRef={handleContentRef}
            />
          </motion.div>
        )}
        {/* ТЗ-237: слой выделений обычного вида (читалка — свой экземпляр ниже) */}
        {!readOpen && normalContentEl && (
          <HighlightLayer
            container={normalContentEl}
            lessonId={lesson.id}
            courseSlug={lesson.course_slug}
            courseTitle={lesson.course_title}
            canHighlight={!!lesson.can_highlight}
            isLoggedIn={isLoggedIn}
            highlights={highlights}
            onCreated={(h) => { setHighlights(prev => [...prev, h]); dismissHlCoach() }}
            onUpdated={(h) => setHighlights(prev => prev.map(x => x.id === h.id ? h : x))}
            onDeleted={(id) => setHighlights(prev => prev.filter(x => x.id !== id))}
            onRestored={(h) => setHighlights(prev => prev.some(x => x.id === h.id) ? prev : [...prev, h])}
            onToast={showToast}
            onFirstSaved={handleFirstSaved}
            onLogin={() => openAuthModal('login')}
            expansions={expansions}
            onOpenExpansion={setOpenExpansion}
            onRequested={handleExpansionRequested}
          />
        )}
        {lesson.text_content && chartMounts.map((m, i) => createPortal(
          <LessonChartBlock key={`${m.attrs.ticker}-${m.attrs.exchange}-${i}`} {...m.attrs} />,
          m.el,
        ))}
        {lesson.text_content && tagSelectMounts.map((el, i) => createPortal(
          <TagSelectBlockView key={`tag-select-${i}`} glow={el.dataset.glow === '1'} sweepFocus />,
          el,
        ))}
        {lesson.text_content && communityTagsMounts.map((el, i) => createPortal(
          <CommunityTagsBlockView key={`community-tags-${i}`} glow={el.dataset.glow === '1'} />,
          el,
        ))}

        {/* ТЗ-132 Задача 4 п.3: sentinel скролл-автозачёта — пустой div сразу
            после конспекта (виден ≥2 с непрерывно → вилка автозачёта). */}
        {lesson.text_content && (
          <div ref={sentinelRef} style={{ height: 1 }} aria-hidden="true" />
        )}

        {/* ТЗ-124: CTA-кнопки урока — после конспекта, перед материалами.
            Внутренняя ссылка («/…») с target=self — Link; остальное — <a>. */}
        {lesson.buttons && lesson.buttons.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.12, ease: easeOutExpo }}
            className="l-ctas"
          >
            {lesson.buttons.map((btn, i) => (
              <LessonCta key={i} btn={btn} lessonId={lesson.id} />
            ))}
          </motion.div>
        )}

        {/* ТЗ-123: материалы урока — перенос 1:1 из мокапа lesson.html
            (карточки как «Материалы курса», одна колонка). Пустой массив —
            секция не рендерится вообще. */}
        {lesson.materials.length > 0 && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.15, ease: easeOutExpo }}
            className="l-materials"
          >
            <div className="l-materials-head">
              <div className="l-materials-title">
                <span className="inline-block w-2 h-2 rounded-full flex-none" style={{ background: '#00D4FF' }} />
                Материалы урока
              </div>
              <span className="l-materials-note">Файлы и ссылки к этому уроку</span>
            </div>
            <div className="l-materials-list">
              {lesson.materials.map(m => {
                const locked = !m.is_free && !lesson.has_full_access
                const kindMeta =
                  m.kind === 'news'
                    ? 'Новость PULSE'
                    : m.kind === 'link'
                      ? 'Внешняя ссылка'
                      : materialExt(m.url).toUpperCase() || 'Файл'
                const inner = (
                  <>
                    <span className={`m-ico${m.kind === 'news' ? ' news' : ''}`}>
                      {m.kind === 'news' ? (
                        <Newspaper size={18} strokeWidth={1.5} fill="none" />
                      ) : m.kind === 'link' ? (
                        <Link2 size={18} strokeWidth={1.5} />
                      ) : (
                        <Download size={18} strokeWidth={1.5} />
                      )}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div className="m-title">{m.title}</div>
                      <div className="m-kind">{kindMeta}</div>
                    </div>
                    {locked && (
                      <span className="m-lock">
                        <Lock size={16} strokeWidth={1.5} />
                      </span>
                    )}
                  </>
                )
                // locked-строка не кликабельна (как locked-материалы курса);
                // news — внутренняя ссылка на новость (ТЗ-123)
                if (locked) {
                  return (
                    <div key={m.id} className="material locked">
                      {inner}
                    </div>
                  )
                }
                if (m.kind === 'news') {
                  return (
                    <Link key={m.id} className="material" to={`/news/${m.news_id || m.id}`}>
                      {inner}
                    </Link>
                  )
                }
                if (m.kind === 'link' && m.url) {
                  return (
                    <a key={m.id} className="material" href={m.url} target="_blank" rel="noopener noreferrer">
                      {inner}
                    </a>
                  )
                }
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => onMaterialFileClick(m.id)}
                    className="material"
                    style={{ fontFamily: 'inherit', textAlign: 'left', width: '100%', cursor: 'pointer' }}
                  >
                    {inner}
                  </button>
                )
              })}
            </div>
          </motion.div>
        )}

        {/* Тест: correct на бэке не отдаём — грейдинг через POST /lessons/:id/test.
            ТЗ-127 Задача 5: violet-оформление мокапа, радио-кружки, подсветка
            выбранных после проверки, «Попробовать ещё». */}
        {hasTest && !testPassedNow && (
          <motion.div
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, delay: 0.15, ease: easeOutExpo }}
            className="l-test"
            ref={testRef}
          >
            <div className="l-test-head">
              <h2 className="l-test-title">
                <span className="tick" />
                Тест к уроку
              </h2>
            </div>
            <p className="l-test-rules">
              {lesson.test!.questions.length}{' '}
              {lesson.test!.questions.length === 1 ? 'вопрос' : lesson.test!.questions.length < 5 ? 'вопроса' : 'вопросов'} ·
              проходной балл <b>{lesson.test!.pass_score}%</b> ·{' '}
              {lesson.test!.is_blocking
                ? <>тест <b>блокирующий</b>: без прохождения следующий урок не откроется</>
                : 'тест неблокирующий'}
            </p>
            <div>
              {lesson.test!.questions.map((q, qi) => (
                <div key={qi} className="l-q">
                  <p className="l-q-title">
                    <span className="q-num">{String(qi + 1).padStart(2, '0')}</span>
                    <span>{q.q}</span>
                  </p>
                  <div>
                    {q.options.map((opt, oi) => {
                      const selected = answers[qi] === oi
                      // Подсветка после проверки: правильных индексов бэк не отдаёт
                      // (критерий 4 ТЗ-100) — выбранные помечаем ok при passed /
                      // bad при провале, опции блокируются до «Попробовать ещё».
                      const stateCls = testResult
                        ? selected
                          ? testResult.passed ? ' ok' : ' bad'
                          : ' lock'
                        : selected ? ' sel' : ''
                      return (
                        <button
                          key={oi}
                          type="button"
                          onClick={() =>
                            setAnswers(prev => prev.map((a, i) => (i === qi ? oi : a)))
                          }
                          className={`l-opt focusable w-full text-left${stateCls}`}
                        >
                          <span className="radio" />
                          {opt}
                        </button>
                      )
                    })}
                  </div>
                </div>
              ))}
            </div>
            {testError && <p className="text-[12px] text-[#F87171] mt-4">{testError}</p>}
            {testResult && !testResult.passed && (
              <div className="l-test-result fail">
                <span>
                  Набрано <b>{testResult.score}%</b> — нужно минимум {lesson.test!.pass_score}%. Попробуйте ещё раз.
                </span>
              </div>
            )}
            <div className="flex gap-2.5 mt-5 flex-wrap">
              <button
                type="button"
                disabled={submitting}
                onClick={runTest}
                className="h-11 px-6 rounded-xl text-[13px] font-bold transition-all hover:brightness-115 disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
              >
                {submitting ? 'Проверяем…' : 'Проверить ответы'}
              </button>
              {testResult && !testResult.passed && (
                <button
                  type="button"
                  onClick={resetTest}
                  className="h-11 px-6 rounded-xl text-[13px] font-bold transition-all hover:brightness-115"
                  style={{ border: '1px solid #222', background: 'transparent', color: '#fff' }}
                >
                  Попробовать ещё
                </button>
              )}
            </div>
          </motion.div>
        )}

        {testPassedNow && (
          <div
            className="l-test-result pass mb-8"
          >
            <CheckCircle2 size={18} />
            <span>
              Тест пройден
              {lesson.progress?.test_score != null && <> — <b>{lesson.progress.test_score}%</b></>}
            </span>
          </div>
        )}

        {/* Прогресс */}
        {!hasTest && (
          <div className="flex items-center gap-3 mb-8">
            {completed ? (
              <span className="inline-flex items-center gap-2 text-[13px]" style={{ color: '#34D399' }}>
                <CheckCircle2 size={16} />
                Урок пройден
              </span>
            ) : (
              <button
                type="button"
                disabled={completing}
                onClick={markCompleted}
                className="h-11 px-6 rounded-xl text-[13px] font-bold transition-all hover:brightness-115 disabled:opacity-60"
                style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
              >
                {completing ? 'Сохраняем…' : 'Отметить пройденным'}
              </button>
            )}
            {completeError && <p className="text-[12px] text-[#F87171]">{completeError}</p>}
          </div>
        )}

        {/* ТЗ-251 Задача 7: кумулятивный виджет «Дела урока» — после контента
            урока, перед навигацией. Дел нет (уроки 1..N без блоков) — не
            рендерится (empty state, UX-6). */}
        {lesson.todo && lesson.todo.items.length > 0 && (
          <LessonTodoWidget
            todo={lesson.todo}
            courseSlug={lesson.course_slug}
            program={lesson.program}
            currentLessonPosition={lesson.position}
          />
        )}

        {/* ТЗ-259: «Детальнее» — вкладка материалов под уроком + модал.
            Слой не участвует в прогрессе (решение 8). */}
        {(expansions.length > 0 || (isLoggedIn && !!lesson.text_content)) && (
          <ExpansionsPanel items={expansions} onOpen={setOpenExpansion} />
        )}
        <ExpansionModal
          expansion={openExpansion}
          stack={expansionStack}
          onBack={() => {
            setExpansionStack(prev => {
              const next = prev.slice(0, -1)
              const parent = next[next.length - 1] ?? null
              setOpenExpansion(parent)
              return next
            })
          }}
          onClose={() => { setOpenExpansion(null); setExpansionStack([]) }}
          onToast={showToast}
          onChildRequested={(child) => {
            setExpansionStack(prev => [...prev, ...(openExpansion ? [openExpansion] : [])])
            setOpenExpansion(child)
            setExpansions(prev => prev.some(x => x.id === child.id) ? prev : [...prev, child])
          }}
        />

        {/* ТЗ-127 Задача 6: навигация с номерами уроков; «Следующий» заблокирован
            (disabled + amber-подсказка), пока блокирующий тест не пройден —
            раньше юзер попадал на 403 test_blocked. */}
        <div className="lesson-nav">
          {lesson.prev_lesson ? (
            <Link
              to={`/education/lesson/${lesson.prev_lesson.id}`}
              className="inline-flex items-center gap-1.5 h-10 px-4 rounded-xl text-[13px] font-semibold transition-all hover:brightness-115"
              style={{ border: '1px solid #222', background: 'transparent', color: '#9CA3AF' }}
            >
              <ChevronLeft size={16} />
              Урок {lesson.prev_lesson.position}
            </Link>
          ) : (
            <span />
          )}
          {nextBlocked && (
            <span className="nav-note">
              ⚠ Сначала пройдите тест — он блокирует дальнейшее прохождение
            </span>
          )}
          {lesson.next_lesson ? (
            nextBlocked ? (
              <span
                className="inline-flex items-center gap-2 h-10 px-5 rounded-xl text-[13px] font-bold"
                style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606', opacity: 0.4, cursor: 'not-allowed' }}
              >
                Урок {lesson.next_lesson.position}
                <ArrowRight size={14} />
              </span>
            ) : (
              <Link
                to={`/education/lesson/${lesson.next_lesson.id}`}
                className="inline-flex items-center gap-2 h-10 px-5 rounded-xl text-[13px] font-bold transition-all hover:brightness-115"
                style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
              >
                Урок {lesson.next_lesson.position}
                <ArrowRight size={14} />
              </Link>
            )
          ) : (
            <Link
              to={`/education/${encodeURIComponent(lesson.course_slug)}`}
              className="inline-flex items-center gap-1.5 text-sm text-[#00D4FF] hover:underline"
            >
              К программе курса
            </Link>
          )}
        </div>
          </div>

          {/* ТЗ-127 Задача 7: сайдбар «Программа курса» (мокап .side-*).
              Locked-статусы v1 сознательно не вычисляем (drip/test-цепочки
              фронту не видны) — закрытый урок корректно покажет свою 403-
              страницу. Гостю программа видна, completed все false. */}
          <aside className="lesson-side">
            <div className="side-card">
              <div className="side-title">Программа курса</div>
              {lesson.program.map(p => {
                const cls = p.id === lesson.id ? 'side-lesson current' : p.completed ? 'side-lesson done' : 'side-lesson'
                return (
                  <Link key={p.id} to={`/education/lesson/${p.id}`} className={cls} title={p.title}>
                    <span className="s-dot">{p.completed && p.id !== lesson.id ? '✓' : p.position}</span>
                    <span className="s-name">{p.title}</span>
                  </Link>
                )
              })}
            </div>
          </aside>
        </div>

        {/* ТЗ-132 Задача 3: полноэкранная читалка конспекта (fixed-оверлей). */}
        {lesson.text_content && (
          <ReadMode
            lessonId={lesson.id}
            title={lesson.title}
            html={lesson.text_content}
            open={readOpen}
            onClose={() => { setReadOpen(false); onReaderClosed?.() }}
            page={rmPage}
            onPageChange={handleRmPage}
            pages={rmPages}
            onPages={setRmPages}
            readerScale={readerScale}
            allVisited={rmPages > 0 && visited.size >= rmPages}
            hasTest={hasTest}
            completed={completed || rmDone}
            canComplete={lesson.has_full_access && !completed}
            onDone={onReadDone}
            nextLesson={lesson.next_lesson}
            courseSlug={lesson.course_slug}
            onContentEl={setReaderContentEl}
          />
        )}
        {/* ТЗ-237: слой выделений читалки — тот же стейт, отдельный контейнер
            (multicol-DOM читалки); z-index тулбара 320 > читалки 200 */}
        {readOpen && readerContentEl && (
          <HighlightLayer
            container={readerContentEl}
            lessonId={lesson.id}
            courseSlug={lesson.course_slug}
            courseTitle={lesson.course_title}
            canHighlight={!!lesson.can_highlight}
            isLoggedIn={isLoggedIn}
            highlights={highlights}
            onCreated={(h) => { setHighlights(prev => [...prev, h]); dismissHlCoach() }}
            onUpdated={(h) => setHighlights(prev => prev.map(x => x.id === h.id ? h : x))}
            onDeleted={(id) => setHighlights(prev => prev.filter(x => x.id !== id))}
            onRestored={(h) => setHighlights(prev => prev.some(x => x.id === h.id) ? prev : [...prev, h])}
            onToast={showToast}
            onFirstSaved={handleFirstSaved}
            onLogin={() => openAuthModal('login')}
            expansions={expansions}
            onOpenExpansion={setOpenExpansion}
            onRequested={handleExpansionRequested}
          />
        )}

        {/* ТЗ-132: тосты автозачёта/ошибок озвучки.
            ТЗ-134: portal в body — тот же transformed-ancestor, что и у читалки;
            иначе тост заперт в stacking context <main> под шапкой. */}
        {toast && createPortal(
          <div className="lesson-toast" style={typeof toast !== 'string' && toast.actionLabel ? { display: 'flex', alignItems: 'center', gap: 10 } : undefined}>
            <span>{typeof toast === 'string' ? toast : toast.message}</span>
            {typeof toast !== 'string' && toast.actionLabel && (
              <button
                type="button"
                className="focusable"
                style={{ background: 'none', border: 'none', color: '#00D4FF', font: '700 12.5px Inter', cursor: 'pointer' }}
                onClick={() => { const a = typeof toast !== 'string' ? toast.onAction : undefined; setToast(null); a?.() }}
              >
                {toast.actionLabel}
              </button>
            )}
          </div>,
          document.body,
        )}
        {/* ТЗ-237 задача 6.2: тост первого сохранения с кнопкой «Открыть» (§2.5) */}
        {hlFirstToast && createPortal(
          <div className="lesson-toast" style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <span style={{ width: 28, height: 28, borderRadius: '50%', background: '#00D4FF', color: '#060606', display: 'inline-flex', alignItems: 'center', justifyContent: 'center', flex: 'none' }}>✓</span>
            <span>Сохранено в Заметки</span>
            <button
              type="button"
              style={{ background: 'none', border: 'none', color: '#00D4FF', font: '700 12.5px Inter', cursor: 'pointer' }}
              onClick={() => { setHlFirstToast(false); navigate(`/education/${lesson.course_slug}#notes`) }}
            >
              Открыть
            </button>
          </div>,
          document.body,
        )}
        {/* ТЗ-187: модал с разовой ссылкой — одноразовая, 1 час жизни.
            Портал в body: у предков LessonView есть transform (framer-motion),
            из-за него fixed внутри дерева центрируется по документу, а не
            по вьюпорту — как у тоста выше. */}
        {createPortal(
          <GlassModal open={shareOpen} onClose={() => setShareOpen(false)} title="Поделиться уроком">
            <p className="text-[13px] text-[#9CA3AF] mb-4">
              Ваш гость увидит текст этого урока без регистрации. Ссылка работает один раз и живёт 1 час.
            </p>
            <div className="flex items-center gap-2 mb-3">
              <input
                type="text"
                readOnly
                value={shareUrl || ''}
                onFocus={e => e.target.select()}
                className="flex-1 min-w-0 h-10 px-3 rounded-xl text-[13px] text-white bg-white/5 border border-white/10 focus:outline-none"
              />
              <button
                type="button"
                onClick={copyShareUrl}
                className="h-10 px-4 rounded-xl text-[12px] font-bold uppercase tracking-wide flex-none"
                style={{ background: '#00D4FF', color: '#060606' }}
              >
                Копировать
              </button>
            </div>
            <p className="text-[11px] text-[#6B7280]">
              Лимит 2 ссылки за 12 часов — только на платные уроки. Бесплатные — без ограничений.
            </p>
          </GlassModal>,
          document.body,
        )}
      </div>
    </div>
  )
}

// ТЗ-123: расширение файла материала для kind-меты («PDF», «XLSX»…) — из url
function materialExt(url: string | null): string {
  if (!url) return ''
  const m = /\.([a-z0-9]+)(?:[?#]|$)/i.exec(url)
  return m ? m[1] : ''
}

// ТЗ-129: одна CTA-кнопка урока. target=new_tab → новая вкладка + иконка ↗;
// target=self + «/…» → SPA-навигация; внешняя https → обычный переход.
function LessonCta({ btn, lessonId }: { btn: LessonButton; lessonId: string }) {
  const cls = `cta-btn c-${btn.color}`
  const track = () =>
    logAnalyticsEvent('education_lesson_cta_click', { lesson_id: lessonId, url: btn.url })
  const inner = (
    <>
      {btn.label}
      {btn.target === 'new_tab' && <ArrowUpRight size={15} strokeWidth={2} className="cta-ext" />}
    </>
  )
  if (btn.target === 'self' && btn.url.startsWith('/')) {
    return (
      <Link to={btn.url} className={cls} onClick={track}>
        {inner}
      </Link>
    )
  }
  if (btn.target === 'new_tab') {
    return (
      <a href={btn.url} target="_blank" rel="noopener noreferrer" className={cls} onClick={track}>
        {inner}
      </a>
    )
  }
  return (
    <a href={btn.url} className={cls} onClick={track}>
      {inner}
    </a>
  )
}

// ТЗ-129: карточка «Сервис видео временно недоступен» — вместо мёртвого
// чёрного iframe (перенос 1:1 из мокапа f988368, .player-err). Размер 16:9 —
// конспект под карточкой не прыгает.
function VideoErrorCard({ host, onRetry }: { host: string; onRetry: () => void }) {
  return (
    <div className="player-err">
      <span className="pe-host">{host}</span>
      <div className="pe-ico">
        {/* video-off: перечёркнутая камера */}
        <svg width="26" height="26" viewBox="0 0 24 24" fill="none" strokeWidth="1.6">
          <rect x="3" y="6" width="13" height="12" rx="2" />
          <path d="M16 10.5l5-3v9l-5-3z" strokeLinejoin="round" />
          <path d="M3.5 3.5l17 17" strokeLinecap="round" />
        </svg>
      </div>
      <div className="pe-title">Сервис видео временно недоступен</div>
      <div className="pe-text">
        {host} не отвечает — это замедление на стороне видео-сервиса, не у вас.
        Конспект и материалы урока ниже доступны полностью.
      </div>
      <div className="pe-actions">
        <button type="button" className="btn-ghost-video" onClick={onRetry}>↻ Повторить</button>
        <a
          className="btn-accent-video"
          href="mailto:vladfa@yandex.ru?subject=%D0%92%D0%B8%D0%B4%D0%B5%D0%BE%20%D0%BD%D0%B5%D0%B4%D0%BE%D1%81%D1%82%D1%83%D0%BF%D0%BD%D0%BE%20%E2%80%94%20%D1%83%D1%80%D0%BE%D0%BA%20%D0%BA%D1%83%D1%80%D1%81%D0%B0"
        >
          Написать в поддержку
        </a>
      </div>
    </div>
  )
}
