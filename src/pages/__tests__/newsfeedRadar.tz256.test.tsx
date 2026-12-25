/**
 * =============================================================================
 * PULSE — ТЗ-256: чип «Радар» в /feed (NewsFeed)
 * =============================================================================
 *
 * Проверяет, что ?source=proactive не срезается debounce-записью q в URL,
 * сохраняется при выборе тега и уходит в ветки API. Обновлён под TZ-283:
 * страница тега грузит зоны «Вы не видели» (/unread) и «История» (/history),
 * чип «Только непрочитанные» (ТЗ-260) удалён.
 *
 * Прогон: npx vitest run src/pages/__tests__/newsfeedRadar.tz256.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router'
import NewsFeed from '@/pages/NewsFeed'

const { getMock } = vi.hoisted(() => ({ getMock: vi.fn() }))

vi.mock('@/lib/api', () => ({
  API_BASE: 'https://test',
  api: { get: getMock, post: vi.fn(async () => ({})) },
}))
vi.mock('@/lib/analytics', () => ({ logAnalyticsEvent: vi.fn() }))
vi.mock('@/hooks/useNewsChartPrefetch', () => ({ useNewsChartPrefetch: () => {} }))
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ isLoggedIn: true, user: { id: 'u1' } }),
}))
vi.mock('@/contexts/AuthModalContext', () => ({
  useAuthModal: () => ({ open: vi.fn() }),
}))
vi.mock('@/components/NewsCard', () => ({ default: () => <div /> }))
vi.mock('@/components/CourseCard', () => ({ default: () => <div /> }))
vi.mock('@/components/CascadeStackCard', () => ({ default: () => <div /> }))
vi.mock('@/components/CascadeExpandProvider', () => ({ default: ({ children }: any) => <>{children}</> }))
vi.mock('@/components/cascades/CascadeExpandContainer', () => ({ default: () => null }))
vi.mock('@/components/TagEnrichment', () => ({ default: () => null }))
// TZ-283: блоки страницы тега — изолированы от этого теста (свои контракты)
vi.mock('@/components/TagChartBlock', () => ({ default: () => null }))
vi.mock('@/components/TagWeeklySummary', () => ({ default: () => null }))
vi.mock('@/components/TagActivityBlock', () => ({ default: () => null }))
// TZ-287: годовая сетка — тоже изолирована (мок api не отдаёт meta.empty)
vi.mock('@/components/TagYearActivityBlock', () => ({ default: () => null }))

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="loc">{loc.search}</div>
}

function renderFeed(initial = '/feed?source=proactive') {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <MemoryRouter initialEntries={[initial]}>
        <LocationProbe />
        <NewsFeed />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('NewsFeed — чип «Радар» (ТЗ-256)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    getMock.mockImplementation(async (url: string) => {
      if (url === '/user/tags') return { tags: [{ tag_id: 'seligdar', tag_name: 'Селигдар' }] }
      if (url.startsWith('/news/search')) return { articles: [], total: 0, semantic: null }
      return { articles: [] }
    })
  })
  afterEach(() => cleanup())

  it('debounce записи q в URL НЕ срезает ?source=proactive', async () => {
    renderFeed('/feed?source=proactive')
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/news?all=true&source=proactive'), { timeout: 2000 })

    fireEvent.change(screen.getByPlaceholderText('Поиск по новостям...'), { target: { value: 'золото' } })
    await waitFor(() => expect(getMock).toHaveBeenCalledWith(expect.stringContaining('/news/search?q=')), { timeout: 2000 })
    // Ждём ещё один цикл debounce и проверяем, что source остался в URL
    await new Promise((r) => setTimeout(r, 700))
    expect(screen.getByTestId('loc').textContent).toContain('source=proactive')
    expect(screen.getByTestId('loc').textContent).toContain('q=')
    expect(screen.getByText(/Поиск ищет по всем источникам/)).toBeTruthy()
  })

  // TZ-283: вместо чипа «Только непрочитанные» — зоны «Вы не видели»/«История»;
  // source=proactive уходит в /unread (ветка радара зоны «Вы не видели»)
  it('выбор тега сохраняет source=proactive в зонах страницы тега (TZ-283)', async () => {
    renderFeed('/feed?source=proactive')
    await screen.findByText('Селигдар')
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/news?all=true&source=proactive'), { timeout: 2000 })

    fireEvent.click(screen.getByText('Селигдар'))
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/news/tags/seligdar/unread?source=proactive'), { timeout: 2000 })
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/news/tags/seligdar/history'), { timeout: 2000 })
    expect(screen.getByTestId('loc').textContent).toContain('source=proactive')
    // чип «Только непрочитанные» удалён (TZ-283 Задача 7)
    expect(screen.queryByText('Только непрочитанные')).toBeNull()
  })

  it('кнопка «Все» сохраняет source=proactive, повторный клик по «Радар» снимает фильтр', async () => {
    renderFeed('/feed?tag=Селигдар&source=proactive')
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/news/tags/seligdar/unread?source=proactive'), { timeout: 2000 })

    fireEvent.click(screen.getAllByText('Все')[0])
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/news?all=true&source=proactive'), { timeout: 2000 })

    fireEvent.click(screen.getByRole('button', { name: /Радар/ }))
    await waitFor(() => expect(getMock).toHaveBeenCalledWith('/news?all=true'), { timeout: 2000 })
    expect(screen.getByTestId('loc').textContent).not.toContain('source=')
  })
})

