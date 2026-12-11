/**
 * =============================================================================
 * PULSE — ТЗ-271: прокидка к блоку «Факт-чекинг» в NewsDetailModal
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/__tests__/newsDetailScroll.tz271.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Routes, Route, useLocation } from 'react-router'
import NewsDetailModal from '@/components/NewsDetailModal'
import { api } from '@/lib/api'

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(), delete: vi.fn() },
  adminApi: { delete: vi.fn() },
}))
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ isLoggedIn: true, user: { isAdmin: false } }),
}))
vi.mock('@/hooks/useToast', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }),
}))
vi.mock('@/components/FactCheckSection', () => ({
  default: () => <div data-testid="fc-section">Факт-чекинг</div>,
}))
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

const article = {
  id: 'n-1',
  slug: 'test-news',
  title_ru: 'Тестовая новость',
  summary_ru: 'Содержание',
  title_original: null,
  summary_original: null,
  lang_original: 'ru',
  source: 'РБК',
  url: 'https://example.com/1',
  published_at: '2026-12-11T10:00:00.000Z',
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
  fact_check_status: 'checked',
}

function StateProbe() {
  const loc = useLocation()
  return <div data-testid="state-probe">{JSON.stringify(loc.state)}</div>
}

describe('NewsDetailModal: scrollToFactCheck (ТЗ-271)', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('скроллит к #factcheck-section один раз, чистит scrollToFactCheck и сохраняет background', async () => {
    let resolveMaterials: ((v: any) => void) | null = null
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path.includes('/tag-enrichments')) return { tags: [] }
      if (path.endsWith('/materials')) {
        return new Promise(r => { resolveMaterials = r })
      }
      return article
    })

    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const background = { pathname: '/', search: '', hash: '', state: null, key: 'bg' }
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[{ pathname: '/news/test-news', state: { background, scrollToFactCheck: true } }]}>
          <Routes>
            <Route path="/news/:slugOrId" element={<NewsDetailModal slugOrId="test-news" onClose={() => {}} />} />
          </Routes>
          <StateProbe />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.getByTestId('fc-section')).toBeTruthy())
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1))
    expect((Element.prototype.scrollIntoView as any).mock.calls[0][0]).toEqual({ behavior: 'smooth', block: 'start' })

    await waitFor(() => {
      const st = JSON.parse(screen.getByTestId('state-probe').textContent || '{}')
      expect(st.scrollToFactCheck).toBeUndefined()
      expect(st.background?.pathname).toBe('/')
    })

    // Догрузка «Материалов по теме» сдвигает блок — одна мгновенная коррекция
    act(() => {
      resolveMaterials?.({ lessons: [], courses: [{ slug: 'c1', title: 'Курс', type: 'mini', size: 'short', price: 0, lessons_count: 3 }] })
    })
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2))
    expect((Element.prototype.scrollIntoView as any).mock.calls[1][0]).toEqual({ behavior: 'auto', block: 'start' })

    // После загрузки материалов новый 900-мс таймер НЕ ставится — третьего рывка нет
    vi.useFakeTimers()
    try {
      act(() => { vi.advanceTimersByTime(2500) })
      expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })

  it('без scrollToFactCheck в state прокидки нет (обычный клик по новости)', async () => {
    vi.mocked(api.get).mockImplementation(async (path: string) => {
      if (path.includes('/tag-enrichments')) return { tags: [] }
      if (path.endsWith('/materials')) return {}
      return article
    })
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    render(
      <QueryClientProvider client={client}>
        <MemoryRouter initialEntries={[{ pathname: '/news/test-news', state: { background: { pathname: '/' } } }]}>
          <Routes>
            <Route path="/news/:slugOrId" element={<NewsDetailModal slugOrId="test-news" onClose={() => {}} />} />
          </Routes>
        </MemoryRouter>
      </QueryClientProvider>,
    )
    await waitFor(() => expect(screen.getByTestId('fc-section')).toBeTruthy())
    await new Promise(r => setTimeout(r, 30))
    expect(Element.prototype.scrollIntoView).not.toHaveBeenCalled()
  })
})
