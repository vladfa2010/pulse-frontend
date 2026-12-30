/**
 * =============================================================================
 * PULSE — ТЗ-235: «Прочитать всё» синкает бакеты с бэкендом
 * =============================================================================
 *
 * markAllBucketsRead в Home раньше обновлял только локальный doneBucketKeys,
 * поэтому после перезагрузки пилюли бакетов возвращались. Теперь: POST
 * /news/buckets/:key/read на каждый ключ (Promise.allSettled), оптимистичное
 * обновление до запросов, после — invalidate 4 ключей, откат не нужен.
 *
 * Прогон: npx vitest run src/pages/__tests__/home.tz235.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import Home from '@/pages/Home'
import { ToastProvider } from '@/components/Toast'

const postMock = vi.fn()

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(async () => ({})),
    post: (...args: unknown[]) => postMock(...args),
  },
}))

vi.mock('@/lib/seo', () => ({
  BASE: 'https://test',
  HOME_DESCRIPTION: 'desc',
  HOME_TITLE: 'title',
  OG_DEFAULT_IMAGE: 'og.png',
}))
vi.mock('@/lib/analytics', () => ({ logAnalyticsEvent: vi.fn() }))
vi.mock('@/lib/subscription', () => ({ getEffectiveTagLimit: () => null }))

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    isLoggedIn: true,
    user: { id: 'u1', email: 't@t.ru' },
    portfolio: [{ tag_id: 't1', tag_name: 'Сбер' }],
    tagVersion: 0,
    addTag: vi.fn(),
    removeTag: vi.fn(),
    hasToken: true,
  }),
}))
vi.mock('@/contexts/AuthModalContext', () => ({
  useAuthModal: () => ({ open: vi.fn() }),
}))
vi.mock('@/contexts/UnreadCountContext', () => ({
  useUnreadCount: () => ({ reset: vi.fn() }),
}))

vi.mock('react-helmet-async', () => ({ Helmet: ({ children }: any) => <>{children}</> }))
vi.mock('framer-motion', () => ({
  motion: new Proxy({}, { get: (_t, k) => (k === 'then' ? undefined : (props: any) => <>{props.children}</>) }),
  AnimatePresence: ({ children }: any) => <>{children}</>,
}))
vi.mock('lucide-react', () => {
  const icon = () => null
  return {
    Search: icon,
    X: icon,
    ArrowRight: icon,
    Sparkles: icon,
    Plus: icon,
    Loader2: icon,
    AlertCircle: icon,
  }
})

// Дочерние блоки главной не участвуют в сценарии — глушим до нулевых рендеров.
vi.mock('@/components/Tag', () => ({ default: () => null }))
vi.mock('@/components/PulseLine', () => ({ default: () => null }))
vi.mock('@/components/PremiumPromptModal', () => ({ default: () => null }))
vi.mock('@/components/BucketDigestBlock', () => ({ default: () => null }))
vi.mock('@/components/AllNewsCarousel', () => ({ default: () => null }))
vi.mock('@/components/GlobalNewsCarousel', () => ({ default: () => null }))
vi.mock('@/components/FactCheckHomeBlock', () => ({ default: () => null }))
vi.mock('@/components/TelegramConnectBanner', () => ({ default: () => null }))
vi.mock('@/components/DailySummary', () => ({ default: () => null }))
vi.mock('@/components/GlobalSummary', () => ({ default: () => null }))
vi.mock('@/components/PopularTagsSlider', () => ({ default: () => null }))
vi.mock('@/components/education/HomeCoursesSection', () => ({ default: () => null }))
vi.mock('@/components/HomeTileReveal', () => ({ default: () => null }))
vi.mock('@/components/home/HomeScrollStack', () => ({ default: () => null }))
vi.mock('@/components/home/TodayCalendarCard', () => ({ default: () => null }))
vi.mock('@/components/HeroAnimation', () => ({ default: () => null }))
vi.mock('@/components/FreezeTagsBanner', () => ({ default: () => null }))
vi.mock('@/components/heatmap/MarketPulseMini', () => ({ default: () => null }))
vi.mock('@/components/home/FeaturesCarousel', () => ({ default: () => null }))
vi.mock('@/components/home/SuperpowerVideoBanner', () => ({ default: () => null }))
vi.mock('@/components/home/PublicInfoVolume', () => ({ default: () => null }))
vi.mock('@/components/CascadeTestBanner', () => ({ default: () => null }))
vi.mock('@/components/BorderGlow', () => ({ default: () => null }))
vi.mock('@/components/home/DemoTagsRow', () => ({ default: () => null }))
vi.mock('@/components/home/DemoFeedCarousel', () => ({ default: () => null }))
vi.mock('@/components/TextType', () => ({ default: () => null }))
vi.mock('@/components/react-bits/blur-highlight', () => ({ default: () => null }))
vi.mock('@/components/SentimentChartCard', () => ({ default: () => null }))
vi.mock('@/components/LazyRender', () => ({ default: ({ children }: any) => <>{children}</> }))

// Захватываем пропсы карусели: кнопка триггерит onMarkAllRead теми же ключами,
// что карусель передаёт из buckets (здесь — фиксированный набор для теста).
let capturedOnMarkAllRead: ((keys: string[]) => Promise<void>) | undefined
vi.mock('@/components/UnreadNewsCarousel', () => ({
  default: (props: any) => {
    capturedOnMarkAllRead = props.onMarkAllRead
    return (
      <button data-testid="mark-all" onClick={() => props.onMarkAllRead?.(['morning', 'evening'])}>
        mark all
      </button>
    )
  },
}))

class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function renderHome() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries')
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ToastProvider>
          <Home />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { queryClient, invalidateSpy }
}

describe('ТЗ-235: markAllBucketsRead синкает бакеты с бэкендом', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', IntersectionObserverStub)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }))
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    })
    capturedOnMarkAllRead = undefined
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('POST на каждый ключ ровно раз + invalidate 4 ключей', async () => {
    postMock.mockResolvedValue({})
    renderHome()
    fireEvent.click(screen.getByTestId('mark-all'))

    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(2))
    expect(postMock).toHaveBeenCalledWith('/news/buckets/morning/read', {})
    expect(postMock).toHaveBeenCalledWith('/news/buckets/evening/read', {})
    await waitFor(() => expect(capturedOnMarkAllRead).toBeDefined())
  })

  it('один падающий POST не роняет остальные; неуспешный ключ в console.warn', async () => {
    const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {})
    postMock.mockImplementation((url: string) =>
      url.includes('morning') ? Promise.reject(new Error('boom')) : Promise.resolve({}),
    )
    renderHome()
    fireEvent.click(screen.getByTestId('mark-all'))

    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(warnSpy).toHaveBeenCalled())
    expect(warnSpy.mock.calls.some((c) => String(c[0]).includes('morning'))).toBe(true)
    warnSpy.mockRestore()
  })

  it('после завершения инвалидируются unreadNews/historyNews/unreadNewsCount/tagUnreadCounts', async () => {
    postMock.mockResolvedValue({})
    const { invalidateSpy } = renderHome()
    fireEvent.click(screen.getByTestId('mark-all'))

    await waitFor(() => expect(postMock).toHaveBeenCalledTimes(2))
    await waitFor(() => {
      const keys = invalidateSpy.mock.calls.map((c) => (c[0] as any)?.queryKey?.[0])
      expect(keys).toContain('unreadNews')
      expect(keys).toContain('historyNews')
      expect(keys).toContain('unreadNewsCount')
      expect(keys).toContain('tagUnreadCounts')
    })
  })
})
