/**
 * =============================================================================
 * PULSE — ТЗ-236: плашка «Всё прочитано!» при активных бакетах
 * =============================================================================
 *
 * Раньше плашка показывалась только при `articles.length === 0 && !hasActiveBuckets`,
 * поэтому при пустой карусели и непрочитанных пилюлях бакетов оставалось пустое
 * место. Теперь плашка показывается всегда при пустой карусели.
 *
 * Прогон: npx vitest run src/components/__tests__/unreadcarousel.tz236.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import UnreadNewsCarousel from '@/components/UnreadNewsCarousel'
import { fetchUnreadNews } from '@/lib/unreadNews'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'
import type { BucketPayload } from '@/types/news'

vi.mock('@/lib/unreadNews', () => ({
  fetchUnreadNews: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
}))

vi.mock('@/hooks/useAuth', () => ({
  useAuth: vi.fn(),
}))

vi.mock('@/components/NewsCard', () => ({ default: () => null }))
vi.mock('@/components/CascadeStackCard', () => ({ default: () => null }))
vi.mock('@/components/NewsCarousel', () => ({
  default: ({ title }: { title: string }) => <div data-testid="news-carousel">{title}</div>,
}))

class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const buckets: BucketPayload[] = [
  {
    key: 'morning',
    label: 'Утро',
    range_start: '2026-12-10T06:00:00.000Z',
    range_end: '2026-12-10T12:00:00.000Z',
    count: 3,
    sentiment: { pos: 1, neg: 0 },
    viral_stories: 0,
    summary: 'Сводка утра',
    top_news: [{ id: 'm1', slug: 'ms1', title: 'Утренняя новость', source: 'РБК', sentiment: 'positive' }],
    generated_at: null,
  },
]

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
    },
  })
}

function renderCarousel({ articles, pageBuckets }: { articles: any[]; pageBuckets: BucketPayload[] }) {
  vi.mocked(fetchUnreadNews).mockResolvedValue({
    articles,
    page: 1,
    hasMore: false,
    buckets: pageBuckets,
  })
  vi.mocked(api.get).mockResolvedValue({ count: articles.length })
  vi.mocked(useAuth).mockReturnValue({
    portfolio: [{ tag_id: 't1', tag_name: 'Сбер' }],
    isLoading: false,
  } as any)
  const client = makeClient()
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <UnreadNewsCarousel onMarkAllRead={async () => {}} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ТЗ-236: empty state карусели непрочитанных', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', IntersectionObserverStub)
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('пустые статьи + активные пилюли бакетов → плашка «Всё прочитано!»', async () => {
    renderCarousel({ articles: [], pageBuckets: buckets })
    await waitFor(() => expect(screen.getByText('Всё прочитано!')).toBeTruthy())
  })

  it('пустые статьи + бакетов нет → плашка показывается (регрессия)', async () => {
    renderCarousel({ articles: [], pageBuckets: [] })
    await waitFor(() => expect(screen.getByText('Всё прочитано!')).toBeTruthy())
  })

  it('статьи есть → плашки нет, рендерится карусель', async () => {
    renderCarousel({
      articles: [
        {
          id: 'a1',
          slug: 's1',
          title: 'Новость один',
          source: 'РБК',
          matched_tags: ['t1'],
        },
      ],
      pageBuckets: buckets,
    })
    await waitFor(() => expect(screen.getByTestId('news-carousel')).toBeTruthy())
    expect(screen.queryByText('Всё прочитано!')).toBeNull()
  })
})
