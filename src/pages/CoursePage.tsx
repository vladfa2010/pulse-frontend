import { useEffect, useRef, useState } from 'react'
import ShareCourseModal from '@/components/education/ShareCourseModal' // ТЗ-205
import { Link, useParams, useSearchParams } from 'react-router'
import { Helmet } from 'react-helmet-async'
import { motion } from 'framer-motion'
import { createPortal } from 'react-dom'
import { Trash2,
  ArrowLeft,
  BookOpen,
  CalendarDays,
  CheckCircle2,
  Clock,
  Download,
  ExternalLink,
  FileText,
  GraduationCap,
  Link2,
  Lock,
  Newspaper,
  Plus,
  User,
  Waypoints,
  Share2,
} from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useToast } from '@/hooks/useToast'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { api, getToken } from '@/lib/api'
import { resolveMediaUrl } from '@/lib/media'
import { enrollCourse, fetchCourseEvents, fetchHighlights, fetchMyCourses, fetchPublicCourse, materialDownloadPath, unenrollCourse } from '@/lib/educationApi' // ТЗ-237
import { useUndoableDelete } from '@/hooks/useUndoableDelete' // ТЗ-240
import type { CalendarMatchEvent, Highlight, MyCourse, PublicCourseCard, PublicCourseMaterial } from '@/lib/educationApi'
import { daysUntil, eventKindColor, moscowDateString } from '@/lib/educationMatch'
import { absoluteUrl, canonicalCourse,
  ogImageFromCover, courseTitle, metaDescription } from '@/lib/seo'
import SuggestMaterialModal from '@/components/education/SuggestMaterialModal'
import CourseKnowledgeGraph from '@/components/education/CourseKnowledgeGraph'
import LessonChartBlock, { readChartBlockAttrs, type ChartBlockAttrs } from '@/components/education/LessonChartBlock'
import { SafeHtmlContent } from '@/components/education/SafeHtmlContent'

// Публичная страница курса (ТЗ-100; UGC-блоки — ТЗ-102): титул, программа,
// редакционные материалы, «Материалы сообщества» (approved UGC с плашкой
// «предложил @username») и кнопка «+ Предложить материал» только для записанных.
// Маршрут: /education/:slug (ссылки из админки открывают именно его).

const easeOutExpo = [0.16, 1, 0.3, 1] as const

interface CourseNewsItem {
  id: string
  slug: string | null
  title_ru: string
  published_at: string | null
}

const SIZE_LABEL: Record<string, string> = {
  micro: 'Микро-курс',
  standard: 'Курс',
  full: 'Полный курс',
}

function fmtDate(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('ru-RU')
}

// ТЗ-131: дата ближайшего открытия урока в drip-note — «ДД.ММ».
function fmtDayMonth(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`
}

// ТЗ-131: перечисление номеров уроков для drip-note — «урок 8» / «уроки 8, 10 и 12».
function fmtLessonPositions(positions: number[]): string {
  const nums = positions.map(String)
  if (nums.length === 0) return ''
  if (nums.length === 1) return `урок ${nums[0]}`
  return `уроки ${nums.slice(0, -1).join(', ')} и ${nums[nums.length - 1]}`
}

function pluralDays(n: number): string {
  const m = n % 10
  const h = n % 100
  return m === 1 && h !== 11 ? 'день' : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? 'дня' : 'дней'
}

/** Разделение editorial/community (контракт ТЗ-102 — по полю origin; бэк также
 *  может отдать community отдельным полем community_materials — берём оба варианта). */
function splitMaterials(card: PublicCourseCard): {
  editorial: PublicCourseMaterial[]
  community: PublicCourseMaterial[]
} {
  const declared = card.community_materials
  const editorial = (card.materials || []).filter(
    m => (m as { origin?: string }).origin !== 'user',
  )
  const community = declared && declared.length
    ? declared
    : (card.materials || []).filter(m => (m as { origin?: string }).origin === 'user')
  return { editorial, community }
}

export default function CoursePage() {
  const { slug } = useParams<{ slug: string }>()
  const [searchParams] = useSearchParams()
  const { isLoggedIn } = useAuth()
  const [card, setCard] = useState<PublicCourseCard | null>(null)
  const [shareOpen, setShareOpen] = useState(false) // ТЗ-205

  // ТЗ-144: chart-блоки в описании курса — та же портальная монтировка,
  // что на странице урока (LessonPage). Редактор описания — тот же
  // RichTextField, санитайзер блок в description пропускает.
  const descRef = useRef<HTMLDivElement | null>(null)
  const [chartMounts, setChartMounts] = useState<{ el: HTMLElement; attrs: ChartBlockAttrs }[]>([])
  useEffect(() => {
    const root = descRef.current
    if (!root) { setChartMounts([]); return }
    const els = Array.from(root.querySelectorAll<HTMLElement>('div.chart-block'))
    setChartMounts(els.map((el) => ({ el, attrs: readChartBlockAttrs(el) })))
  }, [card?.description])
  const [courseNews, setCourseNews] = useState<CourseNewsItem[]>([])
  const [events, setEvents] = useState<CalendarMatchEvent[]>([])
  const [loading, setLoading] = useState(true)
  const [notFound, setNotFound] = useState(false)
  // ТЗ-233: записанный на draft — честная заглушка вместо «Курс не найден»
  const [notPublished, setNotPublished] = useState<{ title: string | null } | null>(null)
  // ТЗ-237: заметки курса (вкладка «Заметки», гейт — card.my_enrollment)
  const [courseNotes, setCourseNotes] = useState<Highlight[]>([])
  // ТЗ-240: удаление заметки из вкладки «Заметки» — undo-паттерн: карточка
  // тает на месте (.dying), DELETE отложен на 5 сек, тост с «Отменить»;
  // из списка убираем только после фактически успешного DELETE
  const { scheduleDelete, deletingIds, restoredIds } = useUndoableDelete()
  const handleDeleteNote = (id: string) => {
    scheduleDelete(id, {
      surface: 'course_tab',
      onDeleted: () => setCourseNotes(prev => prev.filter(n => n.id !== id)),
    })
  }

  // Приёмка F6: переход по #notes (тост «Сохранено в Заметки» → «Открыть»)
  useEffect(() => {
    if (window.location.hash !== '#notes' || !card) return
    const t = window.setTimeout(() => {
      document.getElementById('notes')?.scrollIntoView({ block: 'start', behavior: 'smooth' })
    }, 250)
    return () => window.clearTimeout(t)
  }, [card])
  const [showSuggest, setShowSuggest] = useState(false)
  const [enrolling, setEnrolling] = useState(false)
  const [enrollError, setEnrollError] = useState<string | null>(null)
  const [buying, setBuying] = useState(false)
  const [buyError, setBuyError] = useState<string | null>(null)
  const [verifyingPayment, setVerifyingPayment] = useState(false)
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null)
  // ТЗ-131: «мои курсы» — для deep link CTA «Продолжить» на первый
  // непройденный урок (next_lesson_id, ТЗ-126). Ошибку глушим — фолбэк #program.
  const [myNext, setMyNext] = useState<MyCourse | null>(null)
  const { open: openAuthModal } = useAuthModal()
  const { toast, toastError } = useToast()

  // Покупка платных курсов — под фичефлагом (VITE_EDUCATION_PAYMENTS_ENABLED).
  // Выкл → текущее поведение: платная карточка ведёт на /pricing.
  const paymentsEnabled = import.meta.env.VITE_EDUCATION_PAYMENTS_ENABLED === 'true'

  // Возврат с оплаты: ?payment_id=...[&paid=1] в URL карточки курса —
  // поллим статус платежа до completed, перезагружаем карточку (появится enrollment).
  const paymentId = searchParams.get('payment_id')

  // ТЗ-189: admin JWT из ?preview_token= — пропускает гейт draft/archived на
  // бэке (ТЗ-101). Гость с чужим/битым токеном получит 404 как раньше.
  const previewToken = searchParams.get('preview_token')

  useEffect(() => {
    if (!paymentId) return
    let cancelled = false
    let timer: number | undefined
    let attempts = 0
    const MAX_ATTEMPTS = 15 // 15 × 2 с = 30 с поллинга

    setVerifyingPayment(true)
    setPaymentNotice(null)

    const checkStatus = async () => {
      try {
        attempts++
        const data = await api.get(`/payment/status/${paymentId}`)
        const status = data?.payment?.status
        if (status === 'completed') {
          if (cancelled) return
          setVerifyingPayment(false)
          setPaymentNotice(null)
          // Доступ появился на бэке — перезапрашиваем карточку (my_enrollment).
          reloadCard()
          // Убираем query-параметры оплаты из URL.
          window.history.replaceState(null, '', window.location.pathname)
          return
        }
        if (status === 'failed' || status === 'canceled' || status === 'cancelled') {
          if (cancelled) return
          setVerifyingPayment(false)
          setPaymentNotice('Платёж не был завершён. Попробуйте купить курс снова.')
          return
        }
      } catch {
        // Сетевая ошибка — продолжаем поллить до лимита попыток.
      }
      if (cancelled) return
      if (attempts < MAX_ATTEMPTS) {
        timer = window.setTimeout(checkStatus, 2000)
      } else {
        setVerifyingPayment(false)
        setPaymentNotice('Платёж обрабатывается, доступ появится в течение пары минут')
      }
    }

    checkStatus()
    return () => { cancelled = true; if (timer) window.clearTimeout(timer) }
  }, [paymentId])

  const reloadCard = () => {
    if (!slug) return
    fetchPublicCourse(slug, previewToken).then(setCard).catch(() => undefined)
  }

  const onEnroll = () => {
    if (!slug || enrolling) return
    if (!isLoggedIn) {
      // Гостю — сначала авторизация, кнопка остаётся на месте после входа.
      openAuthModal()
      return
    }
    setEnrolling(true)
    setEnrollError(null)
    enrollCourse(slug)
      .then(() => reloadCard())
      // 409 (тариф сняли между рендером и кликом) и прочие ошибки —
      // показываем текст и перезапрашиваем карточку (CTA перерисуется актуальным).
      .catch((err: any) => {
        setEnrollError(err?.message || 'Не удалось записаться — попробуйте ещё раз')
        reloadCard()
      })
      .finally(() => setEnrolling(false))
  }

  // ТЗ-185: самоотписка. Прогресс на бэке сохраняется; у подписочного курса
  // запись восстановится при повторном открытии урока/теста (автозапись ТЗ-184).
  // 409 (purchase) — показываем текст бэкенда, карточку не перезапрашиваем.
  const [unenrolling, setUnenrolling] = useState(false)
  const onUnenroll = () => {
    if (!slug || unenrolling || !card?.my_enrollment) return
    const isSub = card.my_enrollment.source === 'subscription'
    const message = isSub
      ? 'Курс входит в вашу подписку: при повторном открытии урока/теста запись восстановится. Прогресс сохранится. Отписаться?'
      : 'Прогресс сохранится, можно записаться снова. Отписаться?'
    if (!window.confirm(message)) return
    setUnenrolling(true)
    unenrollCourse(slug)
      .then(() => {
        toast('Вы отписались от курса')
        reloadCard()
      })
      .catch((err: any) => {
        if (err?.status === 409) toastError(err?.message || 'Курс куплен: отписка невозможна')
        else toastError(err?.message || 'Не удалось отписаться — попробуйте ещё раз')
      })
      .finally(() => setUnenrolling(false))
  }

  const onBuy = () => {
    if (!slug || buying) return
    if (!isLoggedIn) {
      // Гостю — сначала авторизация; после входа карточка персонализируется (deps isLoggedIn).
      openAuthModal()
      return
    }
    setBuying(true)
    setBuyError(null)
    api
      .post(`/education/courses/${encodeURIComponent(slug)}/buy`, {})
      .then((data: any) => {
        // demo: true — редирект на существующую demo-страницу оплаты (сама доведёт);
        // иначе — редирект на ЮKassa. В обоих случаях уходим по confirmation_url.
        if (data?.confirmation_url) {
          window.location.href = data.confirmation_url
        } else {
          setBuyError('Не получили ссылку на оплату — попробуйте ещё раз')
          setBuying(false)
        }
      })
      .catch((err: any) => {
        if (err?.status === 409) {
          // Уже записан (гонка с оплатой/webhook) — просто перезагружаем карточку.
          reloadCard()
        } else {
          setBuyError(err?.message || 'Не удалось начать оплату — попробуйте ещё раз')
        }
        setBuying(false)
      })
  }

  useEffect(() => {
    if (!slug) return
    setLoading(true)
    setNotFound(false)
    setNotPublished(null)
    fetchPublicCourse(slug, previewToken)
      .then((c) => {
        setCard(c)
        // ТЗ-237: заметки — только записанному (у незаписанного хайлайтов нет)
        if (c.my_enrollment) {
          try {
            fetchHighlights({ course_id: c.id, limit: 200 })
              .then(d => setCourseNotes(Array.isArray(d?.items) ? d.items : []))
              .catch(() => setCourseNotes([]))
          } catch {
            setCourseNotes([]) // тестовые моки educationApi без fetchHighlights
          }
        } else {
          setCourseNotes([])
        }
      })
      .catch(err => {
        // ТЗ-233: записанный на неопубликованный курс — 409 course_not_published
        // (тело ошибки — err.data, api.ts его пробрасывает целиком)
        if (err?.status === 409 && err?.data?.code === 'course_not_published') {
          setNotPublished({ title: err.data.title ?? null })
        } else if (err?.status === 404) {
          setNotFound(true)
        }
        setCard(null)
      })
      .finally(() => setLoading(false))
    // «Курс в новостях» — необязательный блок, гасим ошибки.
    api
      .get(`/education/courses/${encodeURIComponent(slug)}/news`)
      .then(list => setCourseNews(Array.isArray(list) ? list : []))
      .catch(() => setCourseNews([]))
    // «Связанные события» (ТЗ-103) — необязательный блок: 404 (фичефлаг выкл)
    // и прочие ошибки гасим, блок не рендерится.
    fetchCourseEvents(slug)
      .then(data => setEvents(Array.isArray(data?.events) ? data.events : []))
      .catch(() => setEvents([]))
    // isLoggedIn в deps (ТЗ-106 Задача 2): карточка персонализирована
    // (my_enrollment, progress) — после логина/логаута без рефетча CTA врёт.
    // previewToken (ТЗ-189): смена токена перезагружает карточку.
  }, [slug, isLoggedIn, previewToken])

  // ТЗ-131: запись юзера на этот курс (для deep link «Продолжить»).
  useEffect(() => {
    if (!isLoggedIn || !card?.id) {
      setMyNext(null)
      return
    }
    let cancelled = false
    fetchMyCourses()
      .then(res => {
        if (cancelled) return
        setMyNext(res.courses.find(m => m.id === card.id) ?? null)
      })
      .catch(() => { if (!cancelled) setMyNext(null) })
    return () => { cancelled = true }
  }, [isLoggedIn, card?.id])

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center" style={{ backgroundColor: '#0a0a0a' }}>
        <div className="w-8 h-8 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
      </div>
    )
  }

  // ТЗ-233: заглушка «Курс пока не опубликован» — записанному на draft
  if (notPublished) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6" style={{ backgroundColor: '#0a0a0a' }}>
        <div className="text-center max-w-sm">
          <GraduationCap size={40} className="mx-auto mb-4 text-[#4B5563]" />
          <h1 className="text-xl font-semibold text-white mb-2">Курс пока не опубликован</h1>
          <p className="text-sm text-[#9CA3AF] mb-6">
            Вы записаны на этот курс — мы сообщим, когда он откроется.
          </p>
          <Link to="/" className="text-[#00D4FF] hover:underline text-sm">На главную</Link>
        </div>
      </div>
    )
  }

  if (notFound || !card) {
    return (
      <div className="min-h-screen flex items-center justify-center px-6" style={{ backgroundColor: '#0a0a0a' }}>
        <div className="text-center max-w-sm">
          <GraduationCap size={40} className="mx-auto mb-4 text-[#4B5563]" />
          <h1 className="text-xl font-semibold text-white mb-2">Курс не найден</h1>
          <p className="text-sm text-[#9CA3AF] mb-6">
            Возможно, курс снят с публикации или ссылка устарела.
          </p>
          <Link to="/" className="text-[#00D4FF] hover:underline text-sm">На главную</Link>
        </div>
      </div>
    )
  }

  const { editorial, community } = splitMaterials(card)
  // ТЗ-158: счётчик бесплатных материалов — чтобы не показывать «0 материалов бесплатно»
  const freeMaterials = editorial.filter(m => m.is_free).length
  const enrolled = !!card.my_enrollment
  // ТЗ-200: витринный режим «предпросмотр неопубликованного» — только когда
  // курс реально не опубликован. admin_preview сам по себе (ТЗ-171) остаётся
  // для показа материалов и живёт и на published.
  const previewMode = !!card.admin_preview && card.status !== 'published'
  // ТЗ-171: «гость-админ» в превю — материалы без записи (бэкенд их уже отдаёт,
  // гейт скачивания админа тоже пускает; фильтр ниже был единственным заслоном).
  const showAllMaterials = enrolled || !!card.admin_preview
  const totalMinutes = card.program.reduce((s, l) => s + (l.duration_min || 0), 0)

  // ТЗ-131: deep link CTA записанного. Есть непройденный урок — на него
  // («Продолжить» при прогрессе, иначе «Начать курс»); всё пройдено — «Повторить
  // курс» на первый урок программы. Данных нет (гость/ошибка) — старый якорь.
  // ТЗ-234: цель — resume_lesson_id (стоп-точка/первый пропуск) ?? next_lesson_id.
  const percent = card.progress?.percent ?? 0
  const targetLessonId = myNext?.resume_lesson_id ?? myNext?.next_lesson_id
  const continueTo = targetLessonId
    ? { to: `/education/lesson/${targetLessonId}`, label: percent > 0 ? 'Продолжить' : 'Начать курс' }
    : percent >= 100 && card.program.length > 0
      ? { to: `/education/lesson/${card.program[0].id}`, label: 'Повторить курс' }
      : null

  // ТЗ-131: drip-note — только клубный (подписочный) курс в режиме drip,
  // у которого есть уроки, заблокированные по мере подписки.
  const dripLocked =
    card.subscription_unlock_mode === 'drip' && card.my_enrollment?.source === 'subscription'
      ? card.program.filter(l => l.locked_by_drip)
      : []
  // ТЗ-121: альтернатива покупке — «курс в подписке». Показываем гостю и юзеру
  // без подходящего тарифа (платный курс, не записан, доступа по подписке нет,
  // тарифы привязаны). Основной тариф — первый (порядок из getActivePlans).
  const subAltTariffs =
    card.price > 0 && !card.my_enrollment && !card.access_via_subscription && (card.included_tariffs?.length ?? 0) > 0
      ? card.included_tariffs!
      : null

  return (
    <div className="min-h-screen" style={{ backgroundColor: '#0a0a0a' }}>
      {/* ТЗ-233: плашка «Курс в архиве» — только archived+enrolled (archived:true
          приходит с бэкенда); страница рендерится полностью, уроки кликабельны */}
      {card.archived === true && (
        <div
          className="px-4 py-2.5 text-center text-sm"
          style={{ background: 'rgba(245,158,11,.10)', borderBottom: '1px solid rgba(245,158,11,.25)', color: '#FBBF24' }}
        >
          Курс в архиве — запись закрыта, материалы остаются доступны
        </div>
      )}
      {/* ТЗ-140: клиентская мета для SPA-навигации — те же формулы, что в
          пререндере (src/lib/seo.ts). Скрытый курс — noindex. */}
      <Helmet>
        <title>{courseTitle(card.title)}</title>
        {metaDescription(card.description) && (
          <meta name="description" content={metaDescription(card.description)!} />
        )}
        <link rel="canonical" href={canonicalCourse(card.slug)} />
        <meta property="og:title" content={courseTitle(card.title)} />
        {metaDescription(card.description) && (
          <meta property="og:description" content={metaDescription(card.description)!} />
        )}
        <meta property="og:type" content="website" />
        <meta property="og:url" content={canonicalCourse(card.slug)} />
        <meta property="og:site_name" content="PULSE" />
        {(() => {
          // ТЗ-205.1: третий канал меты (helmet SPA) — та же деривация webp→og.jpg,
          // что в пререндере и runtime endpoint; alt = courseTitle (паритет)
          const ogImg = absoluteUrl(ogImageFromCover(card.cover_url ? resolveMediaUrl(card.cover_url) : null));
          const isJpg = ogImg.endsWith('.og.jpg');
          return (
            <>
              <meta property="og:image" content={ogImg} />
              <meta property="og:image:secure_url" content={ogImg} />
              {isJpg && <meta property="og:image:type" content="image/jpeg" />}
              {isJpg && <meta property="og:image:width" content="1200" />}
              {isJpg && <meta property="og:image:height" content="630" />}
            </>
          );
        })()}
        <meta property="og:locale" content="ru_RU" />
        <meta property="og:image:alt" content={courseTitle(card.title)} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={courseTitle(card.title)} />
        {metaDescription(card.description) && (
          <meta name="twitter:description" content={metaDescription(card.description)!} />
        )}
        <meta name="twitter:image" content={absoluteUrl(ogImageFromCover(card.cover_url ? resolveMediaUrl(card.cover_url) : null))} />
        {card.visibility === 'hidden' && <meta name="robots" content="noindex, follow" />}
      </Helmet>
      <div
        className="pt-24 pb-12 px-6 md:px-12"
        style={{ background: 'radial-gradient(ellipse 80% 50% at 50% -10%, rgba(0, 212, 255, 0.06), transparent)' }}
      >
        <div className="max-w-[1000px] mx-auto">
          <motion.div initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}>
            <Link
              to="/education"
              className="inline-flex items-center gap-2 text-sm text-[#6B7280] hover:text-white transition-colors mb-6"
            >
              <ArrowLeft size={16} />
              <span>Все курсы</span>
            </Link>
          </motion.div>

          <div className="grid md:grid-cols-[1.15fr_.85fr] gap-10 items-start">
            {/* Титул */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, ease: easeOutExpo }}
            >
              {card.badges.length > 0 && (
                <div className="flex flex-wrap gap-2 mb-4">
                  {card.badges.map(b => (
                    <span
                      key={b}
                      className="inline-flex items-center px-2.5 py-0.5 rounded-full text-[11px] font-semibold"
                      style={{
                        background: 'rgba(0,212,255,.08)',
                        border: '1px solid rgba(0,212,255,.25)',
                        color: '#00D4FF',
                      }}
                    >
                      {b === 'new' ? 'Новый' : b === 'popular' ? 'Популярный' : b === 'recommended' ? 'Рекомендуем' : b}
                    </span>
                  ))}
                </div>
              )}
              <h1 className="text-white font-bold tracking-tight mb-4" style={{ fontSize: 'clamp(28px, 4vw, 44px)', lineHeight: 1.1 }}>
                {card.title}
              </h1>
              {/* ТЗ-108: description — HTML (санитизирован на бэке), рендерим как
                  урок: .edu-content + SafeHtmlContent (memo) — React 19 пересоздаёт
                  innerHTML при ререндере, отбрасывая портальные chart-блоки (ТЗ-144).
                  whiteSpace pre-wrap — старые plain-text описания не слипнутся. */}
              {card.description && (
                <SafeHtmlContent
                  html={card.description}
                  innerRef={descRef}
                  className="edu-content leading-relaxed mb-6"
                  style={{ whiteSpace: 'pre-wrap' }}
                />
              )}
              {card.description && chartMounts.map((m, i) => createPortal(
                <LessonChartBlock key={`${m.attrs.ticker}-${m.attrs.exchange}-${i}`} {...m.attrs} />,
                m.el,
              ))}
              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-[13px] text-[#9CA3AF]">
                <span className="inline-flex items-center gap-1.5">
                  <BookOpen size={14} style={{ color: '#00D4FF' }} />
                  <b className="text-white">{SIZE_LABEL[card.size] || 'Курс'}</b>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <GraduationCap size={14} />
                  <b className="text-white">{card.program.length}</b>&nbsp;уроков
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <FileText size={14} />
                  <b className="text-white">{card.materials.length}</b>&nbsp;материалов
                </span>
                {totalMinutes > 0 && (
                  <span className="inline-flex items-center gap-1.5">
                    <Clock size={14} />
                    ≈ {Math.round(totalMinutes / 60 * 10) / 10} ч
                  </span>
                )}
                {card.author && (
                  <span className="inline-flex items-center gap-1.5">
                    <User size={14} />
                    {card.author}
                  </span>
                )}
                {/* ТЗ-205: шеринг курса — ghost как «Поделиться путём»; доступна всем,
                    включая гостей. Мобильная — 40px (тап-таргет) */}
                <button
                  type="button"
                  onClick={() => setShareOpen(true)}
                  className="course-share-btn inline-flex items-center gap-1.5 rounded-full transition-all hover:brightness-125"
                  style={{
                    height: 34,
                    padding: '0 14px',
                    background: 'rgba(0,212,255,.08)',
                    border: '1px solid rgba(0,212,255,.25)',
                    color: '#00D4FF',
                    fontSize: 12,
                    fontWeight: 650,
                  }}
                >
                  <Share2 size={13} /> Поделиться
                </button>
                {shareOpen && card && (
                  <ShareCourseModal
                    slug={card.slug}
                    courseName={card.title}
                    description={card.description ?? null}
                    onClose={() => setShareOpen(false)}
                  />
                )}
              </div>
            </motion.div>

            {/* ТЗ-105 v2: «Входит в программы» — плашки-ссылки на published-программы. */}
            {card.paths && card.paths.length > 0 && (
              <motion.div
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.5, delay: 0.08, ease: easeOutExpo }}
                className="flex flex-wrap items-center gap-2"
              >
                <span className="text-[11px] uppercase tracking-[.08em] text-[#6B7280] mr-1">Входит в программы</span>
                {card.paths.map(p => (
                  <Link
                    key={p.slug}
                    to={`/education/paths/${p.slug}`}
                    className="inline-flex items-center gap-1.5 h-8 px-4 rounded-full text-[11px] font-bold uppercase tracking-[.06em] transition-all hover:brightness-115"
                    style={{ background: 'rgba(0,212,255,.08)', border: '1px solid rgba(0,212,255,.25)', color: '#00D4FF' }}
                  >
                    <Waypoints size={12} />
                    {p.title}
                  </Link>
                ))}
              </motion.div>
            )}

            {/* Обложка + CTA */}
            <motion.div
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.1, ease: easeOutExpo }}
            >
              <div
                className="relative rounded-2xl overflow-hidden mb-4"
                style={{ border: '1px solid rgba(255,255,255,.08)' }}
              >
                {card.cover_url ? (
                  <img
                    src={resolveMediaUrl(card.cover_url)}
                    alt={card.title}
                    className="w-full block object-cover"
                    style={{ aspectRatio: '16/10', filter: 'saturate(.92)' }}
                  />
                ) : (
                  <div
                    className="w-full"
                    style={{ aspectRatio: '16/10', background: 'linear-gradient(135deg, hsl(200 55% 14%), hsl(240 45% 22%))' }}
                  />
                )}
              </div>
              <div className="rounded-2xl p-5" style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.06)' }}>
                {/* ТЗ-200: published + админ без записи — тонкая нейтральная
                    плашка рядом с CTA ученика (почему нет прогресса). */}
                {card.admin_preview && !previewMode && (
                  <p
                    className="text-[12px] px-4 py-2 rounded-xl mb-3"
                    style={{ border: '1px solid #222', color: '#6B7280', background: 'rgba(255,255,255,.02)' }}
                  >
                    Вы смотрите как админ · не записаны на курс
                  </p>
                )}
                {/* ТЗ-200: фиолетовый баннер — только витринный previewMode
                    (неопубликованный курс, ТЗ-189). На published админ видит
                    CTA как ученик; вместо баннера — тонкая muted-плашка ниже. */}
                {previewMode ? (
                  <p
                    className="text-[13px] px-4 py-3 rounded-xl"
                    style={{ border: '1px solid rgba(167,139,250,.35)', color: '#A78BFA', background: 'rgba(167,139,250,.06)' }}
                  >
                    Предпросмотр: курс не опубликован, ученики его не видят.
                  </p>
                ) : enrolled ? (
                  <>
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[12px] text-[#9CA3AF]">Вы записаны</span>
                      {card.progress && <b className="text-white text-sm">{card.progress.percent}%</b>}
                    </div>
                    {card.progress ? (
                      <div className="h-1.5 rounded-full mb-4" style={{ background: 'rgba(255,255,255,.06)' }}>
                        <div
                          className="h-full rounded-full"
                          style={{ width: `${card.progress.percent}%`, background: 'linear-gradient(90deg, #00D4FF, #0099CC)' }}
                        />
                      </div>
                    ) : (
                      <p className="text-[12px] text-[#9CA3AF] mb-4">Доступ ко всем урокам открыт</p>
                    )}
                    {continueTo ? (
                      <Link
                        to={continueTo.to}
                        className="block text-center h-11 leading-[44px] rounded-xl text-[13px] font-bold transition-all hover:brightness-115"
                        style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
                      >
                        {continueTo.label}
                      </Link>
                    ) : (
                      <a
                        href="#program"
                        className="block text-center h-11 leading-[44px] rounded-xl text-[13px] font-bold transition-all hover:brightness-115"
                        style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
                      >
                        {percent > 0 ? 'Продолжить' : 'Начать курс'}
                      </a>
                    )}
                    {dripLocked.length > 0 && (
                      <div className="drip-note">
                        Клубный курс: {fmtLessonPositions(dripLocked.map(l => l.position))}{' '}
                        {dripLocked.length === 1 ? 'откроется' : 'откроются'} по мере подписки.
                        {card.next_unlock_date && <> Ближайший — {fmtDayMonth(card.next_unlock_date)}.</>}
                        {' '}Подписка истечёт — доступ закроется; возобновишь — даты пересчитаются от текущей.
                      </div>
                    )}
                    {/* ТЗ-185: самоотписка (purchase — 409, кнопка не скрывается:
                        текст ошибки объяснит). Прогресс сохраняется. */}
                    <button
                      type="button"
                      disabled={unenrolling}
                      onClick={onUnenroll}
                      className="mt-3 w-full text-center text-[12px] text-[#6B7280] hover:text-[#F87171] transition-colors disabled:opacity-60"
                    >
                      {unenrolling ? 'Отписываем…' : 'Отписаться от курса'}
                    </button>
                  </>
                ) : card.access_via_subscription ? (
                  <>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[12px] text-[#9CA3AF]">Ваш тариф</span>
                      <b className="text-white text-sm">включён</b>
                    </div>
                    <p className="text-[12px] text-[#9CA3AF] mb-4">Курс входит в вашу подписку — покупать не нужно</p>
                    {enrollError && <p className="text-[12px] text-[#F87171] mb-2">{enrollError}</p>}
                    <button
                      type="button"
                      disabled={enrolling}
                      onClick={onEnroll}
                      className="w-full block text-center h-11 leading-[44px] rounded-xl text-[13px] font-bold transition-all hover:brightness-115 disabled:opacity-60"
                      style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
                    >
                      {enrolling ? 'Открываем…' : 'Открыть курс'}
                    </button>
                  </>
                ) : card.price > 0 && paymentsEnabled ? (
                  <>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[12px] text-[#9CA3AF]">Полный доступ</span>
                      <b className="text-white text-sm">{card.price.toLocaleString('ru-RU')} ₽</b>
                    </div>
                    {card.locked_materials_count > 0 && freeMaterials > 0 && (
                      <p className="text-[12px] text-[#34D399] mb-1">
                        {freeMaterials} материалов бесплатно — без покупки
                      </p>
                    )}
                    {verifyingPayment ? (
                      <div className="flex items-center justify-center gap-2 h-11 rounded-xl mt-1" style={{ background: 'rgba(0,212,255,.06)', border: '1px solid rgba(0,212,255,.2)' }}>
                        <div className="w-4 h-4 border-2 border-[#00D4FF] border-t-transparent rounded-full animate-spin" />
                        <span className="text-[13px] font-semibold text-[#00D4FF]">Проверяем оплату…</span>
                      </div>
                    ) : (
                      <>
                        {buyError && <p className="text-[12px] text-[#F87171] mb-2">{buyError}</p>}
                        {paymentNotice && <p className="text-[12px] text-[#FBBF24] mb-2">{paymentNotice}</p>}
                        <button
                          type="button"
                          disabled={buying}
                          onClick={onBuy}
                          className="w-full block text-center h-11 leading-[44px] rounded-xl text-[13px] font-bold transition-all hover:brightness-115 disabled:opacity-60"
                          style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
                        >
                          {buying ? 'Переходим к оплате…' : `Купить курс — ${card.price.toLocaleString('ru-RU')} ₽`}
                        </button>
                      </>
                    )}
                  </>
                ) : card.price > 0 ? (
                  <>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[12px] text-[#9CA3AF]">Полный доступ</span>
                      <b className="text-white text-sm">{card.price.toLocaleString('ru-RU')} ₽</b>
                    </div>
                    {card.locked_materials_count > 0 && freeMaterials > 0 && (
                      <p className="text-[12px] text-[#34D399] mb-1">
                        {freeMaterials} материалов бесплатно — без записи
                      </p>
                    )}
                    <Link
                      to="/pricing"
                      className="block text-center h-11 leading-[44px] rounded-xl text-[13px] font-bold transition-all hover:brightness-115"
                      style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
                    >
                      Купить курс
                    </Link>
                  </>
                ) : (
                  <>
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-[12px] text-[#9CA3AF]">Полный доступ</span>
                      <b className="text-white text-sm">бесплатно</b>
                    </div>
                    {card.locked_materials_count > 0 && freeMaterials > 0 && (
                      <p className="text-[12px] text-[#34D399] mb-1">
                        {freeMaterials} материалов бесплатно — без записи
                      </p>
                    )}
                    {enrollError && <p className="text-[12px] text-[#F87171] mb-2">{enrollError}</p>}
                    <button
                      type="button"
                      disabled={enrolling}
                      onClick={onEnroll}
                      className="w-full block text-center h-11 leading-[44px] rounded-xl text-[13px] font-bold transition-all hover:brightness-115 disabled:opacity-60"
                      style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
                    >
                      {enrolling ? 'Записываем…' : 'Записаться'}
                    </button>
                  </>
                )}
                {/* ТЗ-121: «или в подписке» — разделитель dashed + ghost-кнопка на
                    /pricing (у гостя там свой auth-flow). Цену «₽/мес» показываем
                    только для monthly-тарифов — годовую конверсию не считаем.
                    ТЗ-189/200: в previewMode (неопубликован) скрываем — это тоже покупка.
                    На published админ видит CTA как ученик. */}
                {subAltTariffs && !previewMode && (
                  <div className="mt-5">
                    <div className="flex items-center gap-3 mb-4">
                      <span className="flex-1" style={{ borderTop: '1px dashed rgba(167,139,250,.35)' }} />
                      <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: '#A78BFA' }}>или</span>
                      <span className="flex-1" style={{ borderTop: '1px dashed rgba(167,139,250,.35)' }} />
                    </div>
                    <div className="flex items-baseline justify-between gap-2 mt-4 mb-1">
                      <span className="text-[12px] text-[#9CA3AF]">В подписке {subAltTariffs[0].name}</span>
                      {subAltTariffs[0].billing_frequency === 'monthly' && subAltTariffs[0].price != null && (
                        <b className="text-sm whitespace-nowrap" style={{ color: '#A78BFA' }}>
                          {subAltTariffs[0].price.toLocaleString('ru-RU')} ₽/мес
                        </b>
                      )}
                    </div>
                    <p className="text-[12px] text-[#9CA3AF] mb-4">
                      Этот и все клубные курсы — пока подписка активна. Отмена в любой момент.
                    </p>
                    <Link
                      to="/pricing"
                      className="block text-center h-11 leading-[44px] rounded-xl text-[13px] font-bold transition-all hover:brightness-115"
                      style={{ border: '1px solid rgba(167,139,250,.45)', color: '#A78BFA', background: 'rgba(167,139,250,.06)' }}
                    >
                      Оформить {subAltTariffs[0].name} и открыть курс
                    </Link>
                    {subAltTariffs.length > 1 && (
                      <div className="flex flex-wrap items-center gap-2 mt-3">
                        <span className="text-[11px] text-[#6B7280]">Также входит в тариф:</span>
                        {subAltTariffs.slice(1).map(t => (
                          <Link
                            key={t.id}
                            to="/pricing"
                            className="text-[11px] font-bold px-2.5 py-1 rounded-full transition-colors hover:brightness-125"
                            style={{ color: '#A78BFA', border: '1px solid rgba(167,139,250,.45)' }}
                          >
                            {t.name}
                          </Link>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            </motion.div>
          </div>
        </div>
      </div>

      {/* Программа (ТЗ-242: пройденные ✓ + текущий «сейчас») */}
      <section id="program" className="max-w-[1000px] mx-auto px-6 md:px-12 mb-12">
        <SectionTitle>Программа курса</SectionTitle>
        {card.program.length === 0 ? (
          <p className="text-sm text-[#6B7280]">Программа появится позже.</p>
        ) : (
          <div className="space-y-2">
            {card.program.map(l => {
              // Состояния строки по приоритету (ТЗ-242):
              // 1. drip-замок; 2. пройден; 3. текущий (targetLessonId); 4. гость/не записан.
              const isDripLocked = l.locked_by_drip
              const isCompleted = !isDripLocked && !!l.completed
              const isCurrent = !isDripLocked && !isCompleted && l.id === targetLessonId
              const open = (enrolled || l.is_free_preview) && !isDripLocked

              const kindLabel =
                l.kind === 'video' ? 'видео' : l.kind === 'video_text' ? 'видео + текст' : 'текст'
              const subLabel = [kindLabel, l.duration_min != null ? `${l.duration_min} мин` : null]
                .filter(Boolean)
                .join(' · ')

              const rowInner = (
                <>
                  {/* Номер или ✓ */}
                  {isCompleted ? (
                    <span
                      className="w-7 h-7 rounded-full grid place-items-center flex-none text-[14px]"
                      style={{ background: 'rgba(52,211,153,.12)', color: '#34D399' }}
                    >
                      ✓
                    </span>
                  ) : (
                    <span
                      className="w-7 h-7 rounded-full grid place-items-center flex-none text-[12px] font-semibold"
                      style={{ background: 'rgba(255,255,255,.04)', color: '#9CA3AF' }}
                    >
                      {l.position}
                    </span>
                  )}

                  {/* Название + подстрока kind/duration */}
                  <div className="flex-1 min-w-0">
                    <div
                      className="text-sm leading-snug line-clamp-2"
                      style={{ color: isCompleted ? '#9CA3AF' : '#FFFFFF' }}
                    >
                      {l.title}
                    </div>
                    {subLabel && (
                      <div className="text-[11px] text-[#6B7280] mt-0.5 hidden min-[760px]:block">{subLabel}</div>
                    )}
                  </div>

                  {/* Правый статус + чип «дело» (ТЗ-257 Задача 2) */}
                  <span className="flex items-center gap-1.5 flex-none">
                    {isDripLocked ? (
                      <span className="inline-flex items-center gap-[5px] text-[11px] text-[#FBBF24]">
                        <Lock size={12} />
                        откроется через {l.unlock_in_days ?? '?'} дн.
                      </span>
                    ) : isCompleted ? (
                      <span className="text-[11px]" style={{ color: '#34D399' }}>
                        пройден
                      </span>
                    ) : isCurrent ? (
                      <span
                        className="text-[10px] font-bold uppercase tracking-wide px-[9px] py-[3px] rounded-full"
                        style={{ background: '#00D4FF', color: '#001018' }}
                      >
                        сейчас
                      </span>
                    ) : !enrolled && !l.is_free_preview ? (
                      <Lock size={13} className="text-[#4B5563]" />
                    ) : l.is_free_preview ? (
                      <span
                        className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full"
                        style={{ color: '#34D399', border: '1px solid rgba(52,211,153,.3)' }}
                      >
                        превью
                      </span>
                    ) : null}
                    {/* ТЗ-257 Задача 2: факт наличия блока дел — приглушённый
                        чип (не акцентный, не конкурирует со статусами). */}
                    {(l.todo_count ?? 0) > 0 && (
                      <span
                        className="text-[10px] font-semibold uppercase tracking-wide px-2 py-0.5 rounded-full"
                        style={{ color: '#9CA3AF', border: '1px solid rgba(255,255,255,.12)' }}
                      >
                        дело
                      </span>
                    )}
                  </span>
                </>
              )

              const currentStyle = isCurrent
                ? { background: 'rgba(0,212,255,.05)', border: '1px solid rgba(0,212,255,.4)' }
                : { background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.05)' }

              const rowClasses = open
                ? 'flex items-center gap-[14px] px-4 py-[13px] rounded-xl transition-colors hover:bg-[rgba(255,255,255,.04)] relative cursor-pointer'
                : 'flex items-center gap-[14px] px-4 py-[13px] rounded-xl relative cursor-default'

              return open ? (
                <Link
                  key={l.id}
                  to={`/education/lesson/${l.id}`}
                  className={rowClasses}
                  style={currentStyle}
                >
                  {isCurrent && (
                    <span
                      className="absolute rounded-full"
                      style={{ left: '-1px', top: '10px', bottom: '10px', width: '3px', background: '#00D4FF' }}
                    />
                  )}
                  {rowInner}
                </Link>
              ) : (
                <div
                  key={l.id}
                  className={rowClasses}
                  style={currentStyle}
                >
                  {isCurrent && (
                    <span
                      className="absolute rounded-full"
                      style={{ left: '-1px', top: '10px', bottom: '10px', width: '3px', background: '#00D4FF' }}
                    />
                  )}
                  {rowInner}
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* ТЗ-237: «Заметки» — выделения юзера по урокам курса (гейт: записан) */}
      {enrolled && (
        <section id="notes" className="max-w-[1000px] mx-auto px-6 md:px-12 mb-12">
          <div className="mb-5"><SectionTitle>Заметки</SectionTitle></div>
          {courseNotes.length === 0 ? (
            <p className="text-sm text-[#6B7280]">
              Выделяйте текст в уроках — цитаты и заметки появятся здесь
            </p>
          ) : (
            <div className="flex flex-col gap-4">
              {(card.program || [])
                .map(l => ({ lesson: l, items: courseNotes.filter(n => n.lesson_id === l.id) }))
                .filter(g => g.items.length > 0)
                .map(g => (
                  <div key={g.lesson.id}>
                    <div className="text-[11px] uppercase tracking-[.08em] text-[#9CA3AF] mb-2">
                      {g.lesson.title}
                    </div>
                    <div className="flex flex-col gap-2">
                      {g.items.map(n => (
                        <div
                          key={n.id}
                          className={`hl-note-item transition-colors hover:border-[#2e2e2e]${deletingIds.has(n.id) ? ' dying' : ''}${restoredIds.has(n.id) ? ' hl-restored' : ''}`}
                        >
                          <span className="bar" />
                          <Link
                            to={n.expansion_id
                              ? `/education/lesson/${n.lesson_id}?expansion=${n.expansion_id}`
                              : `/education/lesson/${n.lesson_id}?hl=${n.id}`}
                            className="hl-note-link"
                            onClick={(e) => { if (deletingIds.has(n.id)) e.preventDefault() }}
                          >
                            {n.expansion_id && (
                              <span style={{
                                display: 'inline-block', marginBottom: 4, padding: '1px 7px',
                                borderRadius: 9999, fontSize: 10, fontWeight: 700,
                                background: 'rgba(200,255,0,.12)', border: '1px solid rgba(200,255,0,.35)',
                                color: '#c8ff00',
                              }}>
                                из материала{n.expansion_title ? ` · ${n.expansion_title.slice(0, 40)}` : ''}
                              </span>
                            )}
                            <span className="q">{n.exact_text}</span>
                            {n.note && n.note.trim() && (
                              <span className="n">📝 <span>{n.note}</span></span>
                            )}
                          </Link>
                          <button
                            type="button"
                            className="hl-note-del"
                            aria-label="Удалить заметку"
                            onClick={() => handleDeleteNote(n.id)}
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
            </div>
          )}
        </section>
      )}

      {/* Материалы курса (редакционные) */}
      <section className="max-w-[1000px] mx-auto px-6 md:px-12 mb-12">
        <div className="flex items-center justify-between gap-4 mb-5">
          <SectionTitle>Материалы курса</SectionTitle>
          {enrolled && isLoggedIn && (
            <button
              onClick={() => setShowSuggest(true)}
              className="inline-flex items-center gap-1.5 h-9 px-4 rounded-full text-[12px] font-semibold transition-all hover:brightness-115"
              style={{ background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }}
            >
              <Plus size={14} />
              Предложить материал
            </button>
          )}
        </div>
        {editorial.length === 0 ? (
          <p className="text-sm text-[#6B7280]">Материалы появятся позже.</p>
        ) : (
          <>
            {/* ТЗ-171: маркер режима, чтобы редактор не перепутал превью с гостевым видом */}
            {card.admin_preview && (
              <p
                className="text-[12px] text-[#6B7280] mb-3 px-4 py-2 rounded-xl"
                style={{ border: '1px solid #222' }}
              >
                Показаны все материалы (режим превью администратора)
              </p>
            )}
            <div className="grid sm:grid-cols-2 gap-3">
              {editorial
                .filter(m => showAllMaterials || m.is_free)
                .map(m => (
                  <MaterialCard key={m.id} m={m} adminPreview={!!card.admin_preview} />
                ))}
            </div>
          </>
        )}
        {!showAllMaterials && card.locked_materials_count > 0 && (
          <p className="text-[12px] text-[#6B7280] mt-3">
            Ещё {card.locked_materials_count} материалов доступны после записи на курс.
          </p>
        )}
      </section>

      {/* Материалы сообщества (ТЗ-102): только если есть approved-UGC */}
      {community.length > 0 && (
        <section className="max-w-[1000px] mx-auto px-6 md:px-12 mb-12">
          <SectionTitle hint="Проверены редакцией, добавлены учениками курса">
            Материалы сообщества
          </SectionTitle>
          <div className="grid sm:grid-cols-2 gap-3">
            {community.map(m => (
              <MaterialCard key={m.id} m={m} community />
            ))}
          </div>
        </section>
      )}

      {/* Курс в новостях */}
      {courseNews.length > 0 && (
        <section className="max-w-[1000px] mx-auto px-6 md:px-12 mb-12">
          <SectionTitle hint="Свежие новости, к которым прикреплён курс">Курс в новостях</SectionTitle>
          <div className="space-y-2">
            {courseNews.map(n => (
              <Link
                key={n.id}
                to={n.slug ? `/news/${n.slug}` : '/feed'}
                className="flex items-center gap-4 px-4 py-3 rounded-xl transition-colors hover:bg-[rgba(255,255,255,.04)]"
                style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.05)' }}
              >
                <Newspaper size={15} className="flex-none" style={{ color: '#00D4FF' }} />
                <span className="flex-1 min-w-0 text-sm text-white truncate">{n.title_ru}</span>
                <span className="text-[11px] text-[#6B7280] flex-none">{fmtDate(n.published_at)}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Связанные события (ТЗ-103) — мэтчинг курса с событиями календаря
          ближайших 14 дней по общим тегам. Пусто/404 (флаг выкл) — блока нет. */}
      {(() => {
        const today = moscowDateString()
        // Прошедшие события не показываем нигде (бэк их и так не отдаёт — страховка).
        const future = events.filter(ev => {
          const d = daysUntil(ev.date, today)
          return !Number.isNaN(d) && d >= 0
        })
        if (future.length === 0) return null
        return (
          <section className="max-w-[1000px] mx-auto px-6 md:px-12 mb-20">
            <SectionTitle hint="События ближайших 14 дней, к которым подходит курс">
              Связанные события
            </SectionTitle>
            <div className="space-y-2">
              {future.map((ev, i) => {
                const color = eventKindColor(ev.kind)
                const days = daysUntil(ev.date, today)
                return (
                  <Link
                    key={`${ev.date}:${ev.kind}:${ev.ticker || ev.company || ''}:${i}`}
                    to={`/#calendar-${ev.date}`}
                    className="flex items-center gap-4 px-4 py-3 rounded-xl transition-colors hover:bg-[rgba(255,255,255,.04)]"
                    style={{ background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.05)' }}
                  >
                    <CalendarDays size={15} className="flex-none" style={{ color }} />
                    <span
                      className="px-2 py-0.5 rounded text-[10px] font-semibold uppercase tracking-wider flex-none"
                      style={{ background: `${color}1F`, color, border: `1px solid ${color}40` }}
                    >
                      {ev.kind}
                    </span>
                    <span className="flex-1 min-w-0 text-sm text-white truncate">
                      {ev.company || ev.title}
                      {ev.status === 'expected' && (
                        <span className="text-[11px] text-[#F59E0B]"> · ожидается</span>
                      )}
                    </span>
                    <span className="text-[11px] text-[#6B7280] flex-none">
                      {fmtDate(ev.date)}
                      {days > 0 && ` · через ${days} ${pluralDays(days)}`}
                    </span>
                  </Link>
                )
              })}
            </div>
          </section>
        )
      })()}

      {/* ТЗ-107: «Граф знаний» — внизу страницы, после программы/материалов.
          Компонент сам скрывается при 404 / graph: null (фичефлаг выкл). */}
      <CourseKnowledgeGraph slug={card.slug} />

      <div className="h-8" />

      <SuggestMaterialModal open={showSuggest} courseSlug={card.slug} onClose={() => setShowSuggest(false)} />
    </div>
  )
}

function SectionTitle({ children, hint }: { children: React.ReactNode; hint?: string }) {
  return (
    <div className="mb-5">
      <div className="flex items-center gap-2.5 mb-1">
        <span className="w-2 h-2 rounded-full flex-none" style={{ background: '#00D4FF' }} />
        <h2 className="text-lg font-semibold text-white">{children}</h2>
      </div>
      {hint && <p className="text-[12px] text-[#6B7280] pl-[18px]">{hint}</p>}
    </div>
  )
}

function MaterialCard({ m, community = false, adminPreview = false }: { m: PublicCourseMaterial; community?: boolean; adminPreview?: boolean }) {
  const { isLoggedIn } = useAuth()
  const { open: openAuthModal } = useAuthModal()
  const { toast, toastError } = useToast()

  // ТЗ-173: файл — больше не тупой <a href> (гость получал сырой 401/403 JSON).
  // redirect:'manual' — читаем Location 302 без скачивания тела: отдаём signed
  // URL браузеру, файл качает новая вкладка сама.
  const onFileClick = async () => {
    // Админ-превью (ТЗ-171): токен в query — прямой навигации заголовок не шлёт
    if (adminPreview) {
      window.open(
        `/api/education/materials/${m.id}/download?token=${encodeURIComponent(getToken())}`,
        '_blank',
      )
      return
    }
    if (m.is_free) {
      window.open(materialDownloadPath(m.id), '_blank')
      return
    }
    if (!isLoggedIn) {
      toast('Материал доступен после записи на курс', 'info')
      // returnUrl — вернём на страницу курса (в т.ч. preview_token из query)
      openAuthModal('login', { returnUrl: window.location.pathname + window.location.search })
      return
    }
    try {
      const res = await fetch(materialDownloadPath(m.id), {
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
        // Токен протух между рендером и кликом — как у гостя
        openAuthModal('login', { returnUrl: window.location.pathname + window.location.search })
        return
      }
      const data = await res.json().catch(() => ({}))
      if (res.status === 403) toast('Материал доступен после записи на курс')
      else toastError(data?.error || `Ошибка ${res.status}`)
    } catch {
      toastError('Не удалось скачать материал')
    }
  }

  const inner = (
    <>
      <div className="flex items-center gap-3 mb-2">
        {m.kind === 'link' ? (
          <Link2 size={16} style={{ color: community ? '#A78BFA' : '#00D4FF' }} />
        ) : m.kind === 'news' ? (
          <Newspaper size={16} style={{ color: community ? '#A78BFA' : '#00D4FF' }} />
        ) : (
          <FileText size={16} style={{ color: community ? '#A78BFA' : '#00D4FF' }} />
        )}
        <span className="flex-1 min-w-0 text-sm font-medium text-white line-clamp-2">{m.title}</span>
        {m.kind === 'link' ? (
          <ExternalLink size={13} className="flex-none text-[#6B7280]" />
        ) : (
          <Download size={13} className="flex-none text-[#6B7280]" />
        )}
      </div>
      {community && (
        <div className="flex items-center gap-1.5 pl-[28px]">
          <CheckCircle2 size={11} style={{ color: '#34D399' }} />
          <span className="text-[11px] text-[#6B7280]">
            предложил <b style={{ color: '#9CA3AF' }}>@{m.submitted_by?.username || 'ученик'}</b>
          </span>
        </div>
      )}
    </>
  )

  const style: React.CSSProperties = community
    ? { background: 'rgba(167,139,250,.04)', border: '1px solid rgba(167,139,250,.18)' }
    : { background: 'rgba(255,255,255,.02)', border: '1px solid rgba(255,255,255,.05)' }

  // Ссылки — в новой вкладке; новости не скачиваются (400 на бэке) — карточка
  // без перехода; файлы — кнопка с onFileClick (ТЗ-173: AuthModal/тост вместо
  // сырого 401/403 JSON).
  if (m.kind === 'news') {
    return (
      <div className="block px-4 py-3 rounded-xl" style={style}>
        {inner}
      </div>
    )
  }
  if (m.kind === 'link' && m.url) {
    return (
      <a
        href={m.url}
        target="_blank"
        rel="noopener noreferrer"
        className="block px-4 py-3 rounded-xl transition-all hover:brightness-125"
        style={style}
      >
        {inner}
      </a>
    )
  }
  return (
    <button
      type="button"
      onClick={onFileClick}
      className="block w-full text-left px-4 py-3 rounded-xl transition-all hover:brightness-125 cursor-pointer"
      style={{ ...style, fontFamily: 'inherit' }}
    >
      {inner}
    </button>
  )
}
