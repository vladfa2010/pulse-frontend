/**
 * =============================================================================
 * PULSE — ТЗ-198: виджет «Неделя сверху» + якоря страницы отчёта
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/home/__tests__/weekoverview.tz198.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter, Route, Routes } from 'react-router'
import WeekOverviewWidget from '@/components/home/WeekOverviewWidget'
import WeeklyReportPage from '@/pages/WeeklyReportPage'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { logAnalyticsEvent } from '@/lib/analytics'

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn(async () => ({})) },
}))
vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }))
vi.mock('@/contexts/AuthModalContext', () => ({ useAuthModal: vi.fn() }))
vi.mock('@/lib/analytics', () => ({ logAnalyticsEvent: vi.fn() }))
vi.mock('@/components/weekly/WeekChartBlock', () => ({ default: () => <div data-testid="week-chart" /> }))
vi.mock('@/components/weekly/WeekStrip', () => ({ default: () => null }))
vi.mock('@/components/weekly/TagCloud', () => ({ default: () => null }))

class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

const guestSummary = {
  elapsedDays: 3,
  topTags: [
    { tag_id: 'g1', name: 'Сбербанк', type: 'company', current: 412, prev: 356 },
    { tag_id: 'g2', name: 'Нефть', type: 'trend', current: 341, prev: 402 },
  ],
  perDay: [
    { date: '2026-12-07', count: 100 },
    { date: '2026-12-08', count: 120 },
    { date: '2026-12-09', count: 90 },
  ],
  perDayTon: [
    { date: '2026-12-07', positive: 40, neutral: 40, negative: 20 },
    { date: '2026-12-08', positive: 50, neutral: 50, negative: 20 },
    { date: '2026-12-09', positive: 30, neutral: 40, negative: 20 },
  ],
  sentiment: { positive: 120, neutral: 130, negative: 60 },
  mood: {
    points: [
      { t: '2026-12-07T10:00:00.000Z', cum: 1 },
      { t: '2026-12-08T10:00:00.000Z', cum: 0 },
      { t: '2026-12-09T10:00:00.000Z', cum: 2 },
    ],
    final: 2,
  },
  marketPulse: 'Рынок живёт ожиданиями решения ЦБ по ставке',
}

const livePayload = {
  live: true,
  week_start: '2026-12-07',
  elapsed_days: 3,
  pace: { elapsed_total: 30, prev_same_weekdays_total: 22 },
  content: {
    period: '7 — 13 декабря',
    tagSummaries: [
      { tagId: 'tag-0', tagName: 'Газпром', articles: [] },
      { tagId: 'tag-1', tagName: 'Сбербанк', articles: [] },
    ],
    totalArticles: 30,
    sentimentBreakdown: { positive: 15, negative: 8, neutral: 7 },
    stats: {
      perTag: [
        { tagId: 'tag-0', tagName: 'Газпром', current: 18, prevWeek: 10, monthAvg: 12 },
        { tagId: 'tag-1', tagName: 'Сбербанк', current: 12, prevWeek: 12, monthAvg: 11 },
      ],
      perDay: [{ date: '2026-12-07', count: 10 }],
      perDayTon: [{ date: '2026-12-07', positive: 6, neutral: 2, negative: 2 }],
      sentiment: { positive: 15, negative: 8, neutral: 7, prevPositive: 10, prevNegative: 7, prevNeutral: 5 },
      mood: { points: guestSummary.mood.points, final: 7 },
      kpis: { totalDeltaWeekPct: null, totalDeltaMonthPct: null, topTagId: 'tag-0', peakDay: '2026-12-07' },
    },
  },
  ai: { overall: null, perTag: [], meta: null },
}

function renderWithRouter(ui: React.ReactNode, initial = '/') {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[initial]}>
        <Routes>
          <Route path="/" element={ui} />
          <Route path="/reports/weekly" element={<WeeklyReportPage />} />
          <Route path="/reports/weekly/:id" element={<WeeklyReportPage />} />
          <Route path="/pricing" element={<div>Тарифы</div>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ТЗ-198: WeekOverviewWidget', () => {
  const openAuth = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', IntersectionObserverStub)
    sessionStorage.clear()
    vi.mocked(useAuthModal).mockReturnValue({ open: openAuth, close: vi.fn(), isOpen: false, defaultMode: 'login' })
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('гость: платформенная сводка + CTA открывает AuthModal поверх главной', async () => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: false, isLoading: false, portfolio: [] } as any)
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('platform-summary')) return guestSummary
      throw new Error('unexpected ' + url)
    })
    renderWithRouter(<WeekOverviewWidget />)

    await screen.findByText('Неделя на PULSE — взгляд сверху')
    expect(screen.getByText(/идёт, 3 из 7 дней/)).toBeTruthy()
    expect(screen.getByText('Сбербанк')).toBeTruthy()
    expect(screen.getByText(/Рынок живёт ожиданиями/)).toBeTruthy()

    fireEvent.click(screen.getByText('Получать такой отчёт по своим акциям'))
    expect(openAuth).toHaveBeenCalledWith('register')
    expect(logAnalyticsEvent).toHaveBeenCalledWith('week_widget_block_click', expect.objectContaining({ block: 'cta', state: 'guest' }))
  })

  it('гость с hideGuestAi (виден «Пульс рынка») → AI-строка не дублируется', async () => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: false, isLoading: false, portfolio: [] } as any)
    vi.mocked(api.get).mockResolvedValue(guestSummary)
    renderWithRouter(<WeekOverviewWidget hideGuestAi />)

    await screen.findByText('Неделя на PULSE — взгляд сверху')
    expect(screen.queryByText(/Рынок живёт ожиданиями/)).toBeNull()
  })

  it('залогиненный без тарифа (403) → апселл «Смотреть тарифы» с превью, данные не догружаются', async () => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: true, isLoading: false, portfolio: [{ tag_id: 'tag-0', tag_name: 'Газпром' }] } as any)
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/reports/weekly/current')) throw { status: 403 }
      throw new Error('unexpected ' + url)
    })
    renderWithRouter(<WeekOverviewWidget />)

    await screen.findByText('Смотреть тарифы')
    expect(screen.getByText('Тариф с отчётами')).toBeTruthy()
    fireEvent.click(screen.getByText('Смотреть тарифы'))
    await screen.findByText('Тарифы')
    expect(vi.mocked(api.get).mock.calls.some(([u]) => String(u).includes('platform-summary'))).toBe(false)
  })

  it('залогиненный: клик по тегу ведёт в отчёт ?src=widget#tag_id', async () => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: true, isLoading: false, portfolio: [{ tag_id: 'tag-0', tag_name: 'Газпром' }, { tag_id: 'tag-1', tag_name: 'Сбербанк' }] } as any)
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.includes('/reports/weekly/current')) return livePayload
      if (url.includes('/user/summary')) return { summary: 'Итоги дня', articles_count: 5, cached: true, generated_at: '2026-12-10' }
      if (url.includes('/reports/weekly')) return { reports: [] }
      return {}
    })
    renderWithRouter(<WeekOverviewWidget />)

    await screen.findByText('Ваша неделя — взгляд сверху')
    fireEvent.click(screen.getByText('Газпром', { selector: '.wk-tag .name' }))
    await waitFor(() =>
      expect(logAnalyticsEvent).toHaveBeenCalledWith('week_widget_block_click', {
        block: 'tag', state: 'user-live', tag_name: 'Газпром',
      }),
    )
    await waitFor(() =>
      expect(logAnalyticsEvent).toHaveBeenCalledWith('weekly_report_open', { source: 'widget', mode: 'live' }),
    )
  })

  it('{snapshot_id} → итоговый режим без live-пилюли', async () => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: true, isLoading: false, portfolio: [] } as any)
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.endsWith('/reports/weekly/current')) return { snapshot_id: 'snap-1' }
      if (url.includes('/reports/weekly/snap-1')) {
        return {
          id: 'snap-1', week_start: '2026-11-30', content: livePayload.content,
          ai: { overall: 'Итоги недели', perTag: [], meta: null },
        }
      }
      return { reports: [] }
    })
    renderWithRouter(<WeekOverviewWidget />)

    await screen.findByText('Ваша неделя — итоги')
    expect(screen.queryByText(/идёт,/)).toBeNull()
    expect(screen.getByText('Смотреть итоги недели')).toBeTruthy()
  })
})

describe('ТЗ-198: якоря и returnUrl на странице отчёта', () => {
  const openAuth = vi.fn()
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', IntersectionObserverStub)
    vi.mocked(useAuthModal).mockReturnValue({ open: openAuth, close: vi.fn(), isOpen: false, defaultMode: 'login' })
    Element.prototype.scrollIntoView = vi.fn()
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('гость по защищённому якорю → returnUrl сохраняет query и hash', async () => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: false, isLoading: false, portfolio: [] } as any)
    renderWithRouter(<div />, '/reports/weekly?src=widget#days')
    await waitFor(() =>
      expect(openAuth).toHaveBeenCalledWith('login', { returnUrl: '/reports/weekly?src=widget#days' }),
    )
  })

  it('залогиненный с #days → скролл к блоку «Динамика по дням» после загрузки', async () => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: true, isLoading: false, portfolio: [] } as any)
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url.endsWith('/reports/weekly/current')) return livePayload
      if (url.includes('/reports/weekly')) return { reports: [] }
      return {}
    })
    renderWithRouter(<div />, '/reports/weekly?src=widget#days')
    await screen.findByText('Динамика по дням')
    await waitFor(() =>
      expect(logAnalyticsEvent).toHaveBeenCalledWith('weekly_report_open', { source: 'widget', mode: 'live' }),
    )
    await waitFor(() => expect(Element.prototype.scrollIntoView).toHaveBeenCalled(), { timeout: 1500 })
  })
})
