/**
 * =============================================================================
 * PULSE — ТЗ-274: fallback на id при пустом slug + обработка 404 в модалке
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/__tests__/newsSlugFallback.tz274.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router'
import UnreadNewsCarousel from '@/components/UnreadNewsCarousel'
import DemoFeedCarousel from '@/components/home/DemoFeedCarousel'
import NewsDetailModal from '@/components/NewsDetailModal'
import { fetchUnreadNews } from '@/lib/unreadNews'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  adminApi: { delete: vi.fn() },
}))
vi.mock('@/lib/unreadNews', () => ({ fetchUnreadNews: vi.fn() }))
vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }))
vi.mock('@/hooks/useToast', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }),
}))
vi.mock('@/components/NewsCard', () => ({ default: () => null }))
vi.mock('@/components/NewsCarousel', () => ({
  default: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
}))
vi.mock('@/components/CascadeStackCard', () => ({
  default: ({ onCardClick, children }: { onCardClick: () => void; children: React.ReactNode }) => (
    <div>
      <button data-testid="card-open" onClick={onCardClick}>open</button>
      {children}
    </div>
  ),
}))
vi.mock('@/components/FactCheckDetailModal', () => ({ default: () => null }))
vi.mock('@/components/FactCheckSection', () => ({ default: () => null }))
vi.mock('@/components/CourseCard', () => ({ default: () => null }))
vi.mock('@/components/SearchLessonCard', () => ({ default: () => null }))
vi.mock('@/components/admin/DeleteNewsConfirmModal', () => ({ default: () => null }))
vi.mock('@capacitor/core', () => ({ Capacitor: { isNativePlatform: () => false } }))
vi.mock('@capacitor/share', () => ({ Share: { share: vi.fn() } }))
vi.mock('framer-motion', () => {
  const cache = new Map<string, any>()
  return {
    AnimatePresence: ({ children }: { children: React.ReactNode }) => <>{children}</>,
    motion: new Proxy({}, {
      get: (_t, prop: string) => {
        if (!cache.has(prop)) {
          cache.set(prop, ({ children, ...rest }: any) => {
            const { initial, animate, exit, transition, ...dom } = rest
            return <div {...dom}>{children}</div>
          })
        }
        return cache.get(prop)
      },
    }),
  }
})

class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const UUID_1 = '11111111-1111-4111-8111-111111111111'

function makeArticle(over: Record<string, any> = {}) {
  return {
    id: UUID_1,
    slug: null,
    title_ru: 'Новость без slug',
    summary_ru: 'Текст',
    title_original: 'News without slug',
    summary_original: null,
    lang_original: 'ru',
    source: 'РБК',
    url: 'https://example.com/1',
    published_at: '2026-12-15T10:00:00.000Z',
    sentiment: 'neutral',
    sentiment_score: 0,
    sentiment_reasoning: '',
    sentiment_source: 'llm',
    matched_tags: [],
    tag_impact: [],
    is_political: false,
    article_type: 'micro',
    source_count: 1,
    all_sources: ['РБК'],
    ...over,
  }
}

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="pathname">{loc.pathname}</div>
}

function makeClient() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } })
}

describe('ТЗ-274: fallback slug → id и обработка 404', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', IntersectionObserverStub)
    document.querySelectorAll('link[rel="canonical"]').forEach((el) => el.remove())
    vi.mocked(useAuth).mockReturnValue({
      isLoggedIn: true,
      user: { isAdmin: false },
      portfolio: [{ tag_id: 't1', tag_name: 'Сбер' }],
      isLoading: false,
    } as any)
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  it('UnreadNewsCarousel: клик по новости со slug=null ведёт на /news/<id>, а не /news/null', async () => {
    vi.mocked(fetchUnreadNews).mockResolvedValue({
      articles: [makeArticle()],
      page: 1,
      hasMore: false,
      buckets: [],
    } as any)
    vi.mocked(api.get).mockResolvedValue({ count: 1 })
    vi.mocked(api.post).mockResolvedValue({})

    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter initialEntries={['/']}>
          <UnreadNewsCarousel onMarkAllRead={async () => {}} />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    const btn = await screen.findByTestId('card-open')
    fireEvent.click(btn)
    await waitFor(() => expect(screen.getByTestId('pathname').textContent).toBe(`/news/${UUID_1}`))
  })

  it('UnreadNewsCarousel: при наличии slug навигация по-прежнему идёт по slug', async () => {
    vi.mocked(fetchUnreadNews).mockResolvedValue({
      articles: [makeArticle({ slug: 'normal-slug-12345678' })],
      page: 1,
      hasMore: false,
      buckets: [],
    } as any)
    vi.mocked(api.get).mockResolvedValue({ count: 1 })
    vi.mocked(api.post).mockResolvedValue({})

    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter initialEntries={['/']}>
          <UnreadNewsCarousel onMarkAllRead={async () => {}} />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.click(await screen.findByTestId('card-open'))
    await waitFor(() => expect(screen.getByTestId('pathname').textContent).toBe('/news/normal-slug-12345678'))
  })

  it('DemoFeedCarousel (гость): клик по новости без slug ведёт на /news/<id>', async () => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: false, user: null, isLoading: false } as any)
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/public/demo-feed') return { articles: [makeArticle()], page: 1, hasMore: false }
      if (url === '/public/demo-tags') return { tags: [] }
      return {}
    })

    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter initialEntries={['/']}>
          <DemoFeedCarousel />
          <LocationProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    fireEvent.click(await screen.findByTestId('card-open'))
    await waitFor(() => expect(screen.getByTestId('pathname').textContent).toBe(`/news/${UUID_1}`))
  })

  it('NewsDetailModal: 404 → человеческий текст + инвалидация unreadNews/historyNews/globalNews/demoFeed', async () => {
    const notFound = Object.assign(new Error('News not found'), { status: 404 })
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/tag-enrichments')) return { tags: [] }
      throw notFound
    })
    const client = makeClient()
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries')

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <NewsDetailModal slugOrId={UUID_1} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Новость недоступна — удалена или объединена с дубликатом')).toBeTruthy()
    expect(screen.queryByText('News not found')).toBeNull()
    for (const key of ['unreadNews', 'historyNews', 'globalNews', 'demoFeed']) {
      expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: [key] })
    }
  })

  it('NewsDetailModal: ошибка 500 → прежний текст ошибки, кэши каруселей не инвалидируются', async () => {
    const serverError = Object.assign(new Error('Ошибка 500'), { status: 500 })
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/tag-enrichments')) return { tags: [] }
      throw serverError
    })
    const client = makeClient()
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries')

    render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <NewsDetailModal slugOrId={UUID_1} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    expect(await screen.findByText('Ошибка 500')).toBeTruthy()
    for (const key of ['unreadNews', 'historyNews', 'globalNews', 'demoFeed']) {
      expect(invalidateSpy).not.toHaveBeenCalledWith({ queryKey: [key] })
    }
  })

  it('NewsDetailModal: статья открыта по UUID и в БД slug ещё NULL → canonical и копирование ссылки используют id', async () => {
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/tag-enrichments')) return { tags: [] }
      if (url.endsWith('/materials')) return { lessons: [], courses: [] }
      return makeArticle()
    })
    const writeText = vi.fn().mockResolvedValue(undefined)
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })

    render(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter>
          <NewsDetailModal slugOrId={UUID_1} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    // Даже если в сборочном окружении остался старый sslip.io — ссылки идут на прод-домен
    vi.stubEnv('VITE_FRONTEND_URL', 'https://155.212.216.142.sslip.io')

    await screen.findByText('Новость без slug')
    const canonical = document.querySelector<HTMLLinkElement>('link[rel="canonical"]')
    expect(canonical?.getAttribute('href')).toBe(`https://pulse.inside-trade.ru/news/${UUID_1}`)

    fireEvent.click(screen.getByTitle('Копировать ссылку'))
    await waitFor(() => expect(writeText).toHaveBeenCalledTimes(1))
    expect(writeText.mock.calls[0][0]).toBe(`https://pulse.inside-trade.ru/news/${UUID_1}`)
  })
})
