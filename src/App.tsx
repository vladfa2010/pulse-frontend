import { useCallback, useEffect, useState, lazy, Suspense } from 'react'
import { Routes, Route, useLocation, useNavigate, useParams } from 'react-router'
import { WifiOff, RotateCcw, Loader2 } from 'lucide-react'
import Layout from './components/Layout'
import { AppUpdateModal } from './components/AppUpdateModal'
import { GlobalPlayerBar } from './components/radio/GlobalPlayerBar'
import { MusicOnIdleWrapper } from './components/MusicOnIdleWrapper'
import { SpeechProvider } from './contexts/SpeechContext'
import { AudioContextProvider } from './contexts/AudioContextContext'
import { useAuth } from './hooks/useAuth'
import { useAppUpdate } from './hooks/useAppUpdate'
import { useAnalyticsPageTracking } from './hooks/useAnalyticsPageTracking'
import { useBackButton } from './hooks/useBackButton'
import { useSpatialNavigation } from './hooks/useSpatialNavigation' // ТЗ-272: JS D-pad только на Android TV
import { useSseNews } from './hooks/useSseNews'
import { useSoundToggle } from './hooks/useSoundToggle'
import { useUnreadBadge } from './hooks/useUnreadBadge'
import { useUnreadCount } from './contexts/UnreadCountContext'
import { useAuthModal } from './contexts/AuthModalContext'
import { initPushDeepLinks, initWebPushNav } from './lib/push' // ТЗ-223
import Home from './pages/Home'
import NewsDetailModal from './components/NewsDetailModal'

// Lazy-loaded routes — keep main bundle small
const Pricing = lazy(() => import('./pages/Pricing'))
const Profile = lazy(() => import('./pages/Profile'))
const NewsFeed = lazy(() => import('./pages/NewsFeed'))
const Experts = lazy(() => import('./pages/Experts'))
const Admin = lazy(() => import('./pages/Admin'))
const Terms = lazy(() => import('./pages/Terms'))
const Privacy = lazy(() => import('./pages/Privacy'))
const PaymentReturn = lazy(() => import('./pages/PaymentReturn'))
const SentimentIndex = lazy(() => import('./pages/SentimentIndex'))
const DownloadPage = lazy(() => import('./pages/DownloadPage'))
const PortfolioPage = lazy(() => import('./pages/PortfolioPage'))
const MarketMap = lazy(() => import('./pages/MarketMap'))
const ActivityMap = lazy(() => import('./pages/ActivityMap'))
// ТЗ-194: страница «Календарь» — носитель виджета «Ритм рынков»
const CalendarPage = lazy(() => import('./pages/CalendarPage'))
const CascadesPage = lazy(() => import('./pages/CascadesPage'))
const FactCheckPage = lazy(() => import('./pages/FactCheckPage'))
// ТЗ-43: страница радио (каркас; визуал и голос — ТЗ-44)
const RadioPage = lazy(() => import('./pages/RadioPage'))
// ТЗ-102: публичная страница курса (блок «Материалы сообщества» + предложение материала)
const CoursePage = lazy(() => import('./pages/CoursePage'))
const ReviewPage = lazy(() => import('@/pages/ReviewPage')) // ТЗ-237
// ТЗ-103: витрина образования (носитель блока «Сегодня в календаре»)
const Education = lazy(() => import('./pages/Education'))
// Страница урока LMS: контент, тест (грейдинг на бэке), прогресс, prev/next
const LessonPage = lazy(() => import('./pages/LessonPage'))
// Шеринг инвестиционного пути: публичная страница по токену (/education/path/:token)
const SharedPathPage = lazy(() => import('./pages/SharedPathPage'))
// ТЗ-187: «Меджик-линк» — публичная страница разового шеринга урока (/share/lesson/:token)
const SharedLessonPage = lazy(() => import('./pages/SharedLessonPage'))
// ТЗ-209: многоразовый шеринг результата фактчека (/share/factcheck/:token)
const ShareFactCheckPage = lazy(() => import('./pages/ShareFactCheckPage'))
// ТЗ-105 v2: страница программы (/education/paths/:slug) — роут ОБЯЗАН стоять
// выше /education/:slug, иначе «paths» сожрётся как slug курса
const EducationPath = lazy(() => import('./pages/EducationPath'))
// ТЗ-191: еженедельный отчёт — live-вид (/reports/weekly) и архив (/reports/weekly/:id)
const WeeklyReportPage = lazy(() => import('./pages/WeeklyReportPage'))
// ТЗ-182 v15: клиентские портфели (advisor) — пилот, пункт меню только для админа
const AdviserPage = lazy(() => import('./pages/AdviserPage'))
const AdviserClientPage = lazy(() => import('./pages/AdviserClientPage'))

function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo(0, 0)
  }, [pathname])
  return null
}

// ТЗ-293: клиентский переход на /ai-fund (returnUrl после логина) обязан
// закончиться ПОЛНОЙ загрузкой: /ai-fund — внешний SPA бэкенда (gate +
// rewrite + инжект), React Router показал бы catch-all вместо панели.
function AiFundRedirect() {
  useEffect(() => {
    window.location.replace('/ai-fund')
  }, [])
  return null
}

function NewsDetailModalRoute() {
  const { slugOrId } = useParams<{ slugOrId: string }>()
  const navigate = useNavigate()
  const location = useLocation()
  if (!slugOrId) return null

  const handleClose = useCallback(() => {
    if (location.state?.background) {
      navigate(-1)
    } else {
      navigate('/')
    }
  }, [location.state, navigate])

  return (
    <NewsDetailModal
      slugOrId={slugOrId}
      onClose={handleClose}
    />
  )
}

function AppRoutes() {
  const location = useLocation()
  const state = location.state as { background?: Location } | null

  return (
    <Suspense fallback={<div className="min-h-[50dvh]" style={{ backgroundColor: '#060606' }} />}>
      <Routes location={state?.background || location}>
        <Route path="/" element={<Home />} />
        <Route path="/pricing" element={<Pricing />} />
        <Route path="/profile" element={<Profile />} />
        <Route path="/profile/:tab" element={<Profile />} />
        <Route path="/feed" element={<NewsFeed />} />
        <Route path="/experts" element={<Experts />} />
        <Route path="/admin" element={<Admin />} />
        <Route path="/sentiment" element={<SentimentIndex />} />
        <Route path="/terms" element={<Terms />} />
        <Route path="/privacy" element={<Privacy />} />
        <Route path="/payment/return" element={<PaymentReturn />} />
        <Route path="/download" element={<DownloadPage />} />
        <Route path="/portfolio" element={<PortfolioPage />} />
        <Route path="/reports/weekly" element={<WeeklyReportPage />} />
        <Route path="/reports/weekly/:id" element={<WeeklyReportPage />} />
        <Route path="/market-map" element={<MarketMap />} />
        <Route path="/activity-map" element={<ActivityMap />} />
        {/* ТЗ-194: «Календарь» — виджет «Ритм рынков», публичная страница */}
        <Route path="/calendar" element={<CalendarPage />} />
        <Route path="/cascades" element={<CascadesPage />} />
        <Route path="/factcheck" element={<FactCheckPage />} />
        <Route path="/radio" element={<RadioPage />} />
        {/* ТЗ-182 v15: клиентские портфели (advisor) — пилот только для админа */}
        <Route path="/adviser" element={<AdviserPage />} />
        <Route path="/adviser/:id" element={<AdviserClientPage />} />
        {/* Страница урока — статический сегмент «lesson» ранжируется выше :slug */}
        <Route path="/education/lesson/:id" element={<LessonPage />} />
        {/* Шеринг пути: публичный маршрут по токену — выше :slug */}
        <Route path="/education/path/:token" element={<SharedPathPage />} />
        {/* ТЗ-187: разовый шеринг урока — корневой публичный маршрут */}
        <Route path="/share/lesson/:token" element={<SharedLessonPage />} />
        {/* ТЗ-209: шеринг результата фактчека — публичный маршрут, многоразовая ссылка */}
        <Route path="/share/factcheck/:token" element={<ShareFactCheckPage />} />
        {/* ТЗ-105 v2: страница программы — строго между /path/:token и /:slug,
            иначе «paths» сожрётся как slug курса */}
        <Route path="/education/paths/:slug" element={<EducationPath />} />
        {/* ТЗ-237: повторение выделений — ВЫШЕ /education/:slug, иначе «review» сожрётся как slug */}
        <Route path="/education/review" element={<ReviewPage />} />
        {/* ТЗ-102: страница курса — /education/:slug (ссылки из админки витрины) */}
        <Route path="/education/:slug" element={<CoursePage />} />
        {/* ТЗ-293: клиентский returnUrl после логина на /ai-fund — см. AiFundRedirect */}
        <Route path="/ai-fund" element={<AiFundRedirect />} />
        {/* ТЗ-103: витрина образования */}
        <Route path="/education" element={<Education />} />
        <Route path="/news/:slugOrId" element={null} />
      </Routes>

      <Routes>
        <Route path="/news/:slugOrId" element={<NewsDetailModalRoute />} />
      </Routes>
    </Suspense>
  )
}

export default function App() {
  useBackButton()
  useSpatialNavigation()
  useAnalyticsPageTracking()
  const navigate = useNavigate()
  const { initError, retryInit, isLoading } = useAuth()
  const [autoAttempts, setAutoAttempts] = useState(0)
  const { showModal, info, dismiss, update, updating, progress } = useAppUpdate()
  const { isMuted } = useSoundToggle()
  const { unreadCount } = useUnreadCount()
  useSseNews(true, isMuted)
  useUnreadBadge(unreadCount)

  // ТЗ-220: диплинки из пушей на Android (App Link → appUrlOpen / getLaunchUrl)
  // ТЗ-223: диплинки пушей в вебе (iOS PWA): IndexedDB pending + postMessage от SW
  useEffect(() => {
    initPushDeepLinks(navigate)
    initWebPushNav(navigate)
  }, [navigate])

  // Авторекавери: при транспортной ошибке повторяем /auth/me каждые 7 сек, до 5 попыток
  useEffect(() => {
    if (initError !== 'transport' || autoAttempts >= 5) return
    const t = setTimeout(() => {
      setAutoAttempts(n => n + 1)
      retryInit()
    }, 7000)
    return () => clearTimeout(t)
  }, [initError, autoAttempts, retryInit])

  // Сброс счётчика автопопыток — только после успешно завершённой инициализации
  useEffect(() => {
    if (initError === null && !isLoading) setAutoAttempts(0)
  }, [initError, isLoading])

  // Migrate old hash-based links (e.g. #/news/slug) to clean URLs
  useEffect(() => {
    if (window.location.hash.startsWith('#/')) {
      const path = window.location.hash.slice(1)
      window.location.replace(path)
    }
  }, [])

  // ТЗ-293: вход/регистрация по ссылке из апселла «ИИ хедж-фонд»
  // (/?auth=login|register&returnUrl=/ai-fund) — открываем AuthModal в нужном
  // режиме с returnUrl; после логина navigate(returnUrl) попадает на роут
  // /ai-fund → AiFundRedirect → полная загрузка панели с бэкенда.
  const { open: openAuthModal } = useAuthModal()
  useEffect(() => {
    const params = new URLSearchParams(window.location.search)
    const authMode = params.get('auth')
    if (authMode !== 'login' && authMode !== 'register') return
    const returnUrl = params.get('returnUrl') || undefined
    openAuthModal(authMode, { returnUrl })
    // Чистим query: F5 не должен открывать модалку повторно.
    window.history.replaceState(null, '', window.location.pathname)
  }, [openAuthModal])

  if (initError === 'transport') {
    const isRetrying = autoAttempts > 0 && autoAttempts < 5
    return (
      <div className="min-h-[100dvh] flex flex-col items-center justify-center px-6 text-center" style={{ backgroundColor: '#060606' }}>
        <div className="w-16 h-16 rounded-full flex items-center justify-center mb-6" style={{ backgroundColor: 'rgba(0, 212, 255, 0.12)' }}>
          {isRetrying ? (
            <Loader2 size={32} style={{ color: '#00D4FF' }} className="animate-spin" />
          ) : (
            <WifiOff size={32} style={{ color: '#00D4FF' }} />
          )}
        </div>
        <h1 className="text-xl font-semibold text-white mb-2">
          {isRetrying ? 'Пробуем снова…' : 'Сервер недоступен'}
        </h1>
        <p className="text-sm mb-8 max-w-sm" style={{ color: 'rgba(255,255,255,0.6)' }}>
          {isRetrying
            ? `Попытка ${autoAttempts} из 5. Идёт обновление или пропала связь.`
            : 'Идёт обновление или пропала связь. Попробуйте ещё раз через несколько секунд.'}
        </p>
        <button
          onClick={() => { setAutoAttempts(0); retryInit() }}
          className="inline-flex items-center gap-2 px-5 py-2.5 rounded-lg text-sm font-medium transition-colors"
          style={{ backgroundColor: '#00D4FF', color: '#060606' }}
        >
          <RotateCcw size={18} />
          Повторить
        </button>
      </div>
    )
  }

  return (
    <AudioContextProvider>
      <SpeechProvider>
        {/* TZ70+ТЗ-51: MusicProvider оборачивает весь контент — sibling-провайдер
            контекст потребителям не отдаёт (useMusic в RadioPage падал) */}
        <MusicOnIdleWrapper>
        <Layout>
          <ScrollToTop />
          <AppRoutes />
        </Layout>
        {/* ТЗ-67-HOTFIX-2: рендерим ВНЕ <main className="gpu-content"> — transform:
            translateZ(0) создаёт containing block для position: fixed, плеер был
            привязан к <main>, а не к viewport (виден только в конце скролла).
            На уровне SpeechProvider ancestors без transform → fixed = viewport. */}
        <GlobalPlayerBar />
        {showModal && info && (
          <AppUpdateModal version={info.version} onUpdate={update} onDismiss={dismiss} updating={updating} progress={progress} />
        )}
        </MusicOnIdleWrapper>
      </SpeechProvider>
    </AudioContextProvider>
  )
}
