/**
 * =============================================================================
 * PULSE — ТЗ-271: плашки готового фактчека в «Непрочитанном» + модалка проверки
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/__tests__/factcheckplates.tz271.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, useLocation } from 'react-router'
import UnreadNewsCarousel from '@/components/UnreadNewsCarousel'
import { FactCheckDetailModal } from '@/components/factCheck/FactCheckDetailModal'
import { fetchUnreadNews, type PendingFactCheck } from '@/lib/unreadNews'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'
import type { FactCheckListItem } from '@/types/factCheck'

const borderGlowCalls = vi.fn()

vi.mock('@/lib/unreadNews', () => ({
  fetchUnreadNews: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  API_BASE: 'https://pulse.inside-trade.ru/api',
  getToken: () => 'test-jwt',
  api: { get: vi.fn(), post: vi.fn() },
  adminApi: { delete: vi.fn() },
}))

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }))
vi.mock('@/hooks/useToast', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }),
}))
vi.mock('@/components/factCheck/ShareFactCheckButton', () => ({ default: () => null }))
vi.mock('@/components/factCheck/ResultTabs', () => ({
  ResultTabs: () => <div data-testid="result-tabs">Старый вердикт</div>,
}))
vi.mock('@/components/NewsCard', () => ({
  default: ({ article }: { article: { title: string } }) => <div data-testid="news-card">{article.title}</div>,
}))
vi.mock('@/components/CascadeStackCard', () => ({
  default: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}))
vi.mock('@/components/BorderGlow', () => ({
  default: (props: Record<string, unknown>) => {
    borderGlowCalls(props)
    return <div data-testid="border-glow">{props.children as React.ReactNode}</div>
  },
}))

class IOStub {
  static instances: IOStub[] = []
  cb: IntersectionObserverCallback
  constructor(cb: IntersectionObserverCallback) {
    this.cb = cb
    IOStub.instances.push(this)
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

const checkedPlate: PendingFactCheck = {
  kind: 'factcheck',
  news_id: 'fc-1',
  title: 'Готовая проверка один',
  slug: 'gotovaya-proverka-1',
  status: 'checked',
  score: 72,
  label: 'Средняя',
  ordered_at: '2026-12-11T10:00:00.000Z',
}

const failedPlate: PendingFactCheck = {
  kind: 'factcheck',
  news_id: 'fc-2',
  title: 'Провалившаяся проверка два',
  slug: 'failed-proverka-2',
  status: 'failed',
  ordered_at: '2026-12-11T11:00:00.000Z',
}

const thirdPlate: PendingFactCheck = {
  kind: 'factcheck',
  news_id: 'fc-3',
  title: 'Готовая проверка без score',
  slug: 'gotovaya-proverka-3',
  status: 'checked',
  score: null,
  label: null,
  ordered_at: '2026-12-11T09:00:00.000Z',
}

function LocationProbe() {
  const loc = useLocation()
  return (
    <div data-testid="loc-probe">
      {loc.pathname}|{JSON.stringify(loc.state)}
    </div>
  )
}

function renderCarousel(opts: {
  plates?: PendingFactCheck[]
  articles?: any[]
  portfolio?: any[]
  client?: QueryClient
}) {
  const plates = opts.plates ?? []
  const articles = opts.articles ?? []
  vi.mocked(fetchUnreadNews).mockResolvedValue({
    articles,
    page: 1,
    hasMore: false,
    buckets: [],
    factcheck_pending: plates,
  })
  vi.mocked(api.get).mockImplementation(async (path: string) => {
    if (path === '/news/unread-count') return { count: articles.length }
    if (path.startsWith('/fact-check/')) {
      return {
        id: 'fc-2',
        kind: 'news',
        status: 'failed',
        result: null,
        error_message: 'KIMI_API_KEY not configured',
        title: 'Провалившаяся проверка два',
      }
    }
    return { count: articles.length }
  })
  vi.mocked(api.post).mockResolvedValue({ ok: true })
  vi.mocked(useAuth).mockReturnValue({
    isLoggedIn: true,
    user: { isAdmin: false },
    portfolio: opts.portfolio ?? [{ tag_id: 't1', tag_name: 'Сбер' }],
    isLoading: false,
  } as any)

  const client = opts.client ?? new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const utils = render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={['/']}>
        <UnreadNewsCarousel onMarkAllRead={async () => {}} />
        <LocationProbe />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { client, ...utils }
}

describe('ТЗ-271: плашки фактчека в «Непрочитанном»', () => {
  beforeEach(() => {
    IOStub.instances = []
    vi.stubGlobal('IntersectionObserver', IOStub)
    vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
    Element.prototype.scrollIntoView = vi.fn()
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      value: (query: string) => ({
        matches: false, media: query, addEventListener: vi.fn(), removeEventListener: vi.fn(),
      }),
    })
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, status: 200 }))
  })

  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('плашки идут первыми; BorderGlow только у первой; бейджи по вердикту; без data-news-id', async () => {
    const { container } = renderCarousel({ plates: [checkedPlate, failedPlate, thirdPlate] })

    await waitFor(() => expect(screen.getAllByRole('button', { name: /проверка/i }).length).toBe(3))
    const plates = container.querySelectorAll('.fc-plate')
    expect(plates.length).toBe(3)
    expect(plates[0].textContent).toContain('Проверка готова · 72/100')
    expect(plates[0].textContent).toContain('Средняя достоверность')
    expect(plates[1].textContent).toContain('Не удалось')
    expect(plates[2].textContent).toContain('Проверка готова')
    expect(plates[2].textContent).not.toContain('/100')

    const badge = plates[0].querySelector('.fc-badge') as HTMLElement
    expect(badge.style.color).toBe('rgb(251, 191, 36)') // #FBBF24 для «Средняя»

    expect(screen.getAllByTestId('border-glow').length).toBe(1)
    expect(borderGlowCalls).toHaveBeenCalledWith(expect.objectContaining({
      sweepDelay: 1000,
      sweepAngleEnd: 740,
      sweepScale: 3.08,
      backgroundColor: '#0E0E0E',
      glowRadius: 16,
      contentClassName: 'overflow-hidden h-full w-full',
    }))
    plates.forEach(p => expect(p.hasAttribute('data-news-id')).toBe(false))
  })

  it('юзер без тегов видит плашки; без тегов и без плашек — секция скрыта', async () => {
    renderCarousel({ plates: [checkedPlate], portfolio: [] })
    await waitFor(() => expect(screen.getByText('Готовая проверка один')).toBeTruthy())

    cleanup()
    const { container } = renderCarousel({ plates: [], portfolio: [] })
    await waitFor(() => expect(fetchUnreadNews).toHaveBeenCalled())
    expect(container.querySelector('.fc-plate')).toBeNull()
    expect(screen.queryByText('Всё прочитано!')).toBeNull()
  })

  it('0 непрочитанных новостей + плашки → карусель с плашками, а не «Всё прочитано!»', async () => {
    renderCarousel({ plates: [checkedPlate], articles: [] })
    await waitFor(() => expect(screen.getByText('Готовая проверка один')).toBeTruthy())
    expect(screen.queryByText('Всё прочитано!')).toBeNull()
    expect(screen.getByText('Прочитать всё')).toBeTruthy()
  })

  it('клик по checked-плашке: прямой POST /read + keepalive seen + навигация со scrollToFactCheck + сгорание', async () => {
    const { container } = renderCarousel({ plates: [checkedPlate], articles: [] })
    await waitFor(() => expect(screen.getByText('Готовая проверка один')).toBeTruthy())

    fireEvent.click(screen.getByText('Готовая проверка один'))

    expect(api.post).toHaveBeenCalledWith('/news/fc-1/read', {})
    expect(fetch).toHaveBeenCalledWith(
      'https://pulse.inside-trade.ru/api/news/fc-1/fact-check/seen',
      expect.objectContaining({
        method: 'POST',
        keepalive: true,
        headers: expect.objectContaining({ Authorization: 'Bearer test-jwt' }),
      }),
    )
    await waitFor(() => expect(container.querySelectorAll('.fc-plate').length).toBe(0))
    const [pathname, stateJson] = (screen.getByTestId('loc-probe').textContent || '').split('|')
    const navState = JSON.parse(stateJson)
    expect(pathname).toBe('/news/gotovaya-proverka-1')
    expect(navState.scrollToFactCheck).toBe(true)
    expect(navState.background?.pathname).toBe('/')
  })

  it('failed-плашка: модалка с диагнозом без мелькания «Результат недоступен», плашка жива до закрытия, фокус возвращается', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    try {
      const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
      const { container } = renderCarousel({ plates: [failedPlate], client })
      await waitFor(() => expect(screen.getByText('Провалившаяся проверка два')).toBeTruthy())

      const plateEl = container.querySelector('.fc-plate') as HTMLElement
      plateEl.focus()
      fireEvent.click(plateEl)

      await waitFor(() => expect(screen.getByText('Проверка не удалась')).toBeTruthy())
      expect(screen.queryByText('Результат недоступен.')).toBeNull()
      expect(screen.getByText('Технические детали')).toBeTruthy()
      expect(screen.getByText('Открыть новость')).toBeTruthy()
      expect(screen.getByTestId('loc-probe').textContent).toBe('/|null')

      // Имитируем фоновый рефетч после seen, где сервер уже не вернул плашку
      act(() => {
        client.setQueryData(['unreadNews'], {
          pages: [{ articles: [], page: 1, hasMore: false, buckets: [], factcheck_pending: [] }],
          pageParams: [1],
        })
      })
      expect(container.querySelectorAll('.fc-plate').length).toBe(1)

      fireEvent.keyDown(document, { key: 'Escape' })
      await waitFor(() => expect(screen.queryByText('Проверка не удалась')).toBeNull())
      // Плашка ещё жива в момент cleanup useModalFocusTrap — фокус вернулся на неё
      expect(document.activeElement).toBe(plateEl)

      act(() => { vi.advanceTimersByTime(80) })
      await waitFor(() => expect(container.querySelectorAll('.fc-plate').length).toBe(0))
    } finally {
      vi.useRealTimers()
    }
  })

  it('«Прочитать всё» при 0 новостях сжигает плашки через /news/read-all', async () => {
    const { container } = renderCarousel({ plates: [checkedPlate, failedPlate], articles: [] })
    await waitFor(() => expect(container.querySelectorAll('.fc-plate').length).toBe(2))

    fireEvent.click(screen.getByText('Прочитать всё'))

    expect(api.post).toHaveBeenCalledWith('/news/read-all', {})
    await waitFor(() => expect(container.querySelectorAll('.fc-plate').length).toBe(0))
  })

  it('дедупликация: новость из выдачи не дублируется плашкой', async () => {
    const { container } = renderCarousel({
      plates: [checkedPlate],
      articles: [{ id: 'fc-1', slug: 'gotovaya-proverka-1', title: 'Обычная карточка новости', matched_tags: ['t1'] }],
    })
    await waitFor(() => expect(screen.getByTestId('news-card')).toBeTruthy())
    expect(container.querySelectorAll('.fc-plate').length).toBe(0)
    expect(screen.getAllByTestId('news-card').length).toBe(1)
  })
})

describe('ТЗ-271: FactCheckDetailModal — мердж failed и seen с любого входа', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: true, user: { isAdmin: false } } as any)
    vi.mocked(api.post).mockResolvedValue({ ok: true })
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  function renderDetail(item: FactCheckListItem) {
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    return render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <FactCheckDetailModal item={item} onClose={() => {}} />
        </MemoryRouter>
      </QueryClientProvider>,
    )
  }

  it('переход из «Моих проверок» со старым result + ответ failed → старый вердикт обнуляется, seen вызван 1 раз', async () => {
    const staleResult = {
      version: 4 as const,
      analysis: '',
      sources: [],
      assessment: {
        credibility_score: 90, credibility_label: 'Высокая' as const, tone: 'нейтральная' as const,
        facts_verified: 'да' as const, has_opinion_bias: false, missing_context: '', manipulation_risks: '', verdict: '',
      },
      checked_at: '2026-12-11T08:00:00.000Z',
      model: 'kimi',
      error: null,
    }
    const item: FactCheckListItem = {
      id: 'fc-9', kind: 'news', title: 'Перепроверка упала', status: 'checked', result: staleResult, created_at: '2026-12-11T08:00:00.000Z',
    }
    vi.mocked(api.get).mockResolvedValue({
      id: 'fc-9', kind: 'news', status: 'failed', result: null, error_message: 'LLM timeout', title: 'Перепроверка упала',
    })

    renderDetail(item)

    await waitFor(() => expect(screen.getByText('Проверка не удалась')).toBeTruthy())
    expect(screen.queryByTestId('result-tabs')).toBeNull()
    expect(screen.getByText('Открыть новость')).toBeTruthy()
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/news/fc-9/fact-check/seen', {}))
    expect(vi.mocked(api.post).mock.calls.filter(c => c[0] === '/news/fc-9/fact-check/seen').length).toBe(1)
  })

  it('ad-hoc проверка (kind=request) seen не вызывает', async () => {
    const item: FactCheckListItem = {
      id: 'req-1', kind: 'request', title: 'Своя проверка', status: 'failed', error_message: 'bad url', result: null, created_at: '2026-12-11T08:00:00.000Z',
    }
    vi.mocked(api.get).mockResolvedValue(item)
    renderDetail(item)
    await waitFor(() => expect(screen.getByText('Проверка не удалась')).toBeTruthy())
    expect(api.post).not.toHaveBeenCalled()
  })
})
