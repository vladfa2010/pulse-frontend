/**
 * =============================================================================
 * PULSE — ТЗ-279: тип «Облигации» и отображение corp-событий TimeMachine
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/__tests__/calendarCorp.tz279.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import CalendarBlock, { KIND_COLORS } from '@/components/CalendarBlock'
import { eventKindColor } from '@/lib/educationMatch'
import type { CalendarResponse } from '@/types/calendar'

const { getCalendarMock } = vi.hoisted(() => ({
  getCalendarMock: vi.fn(),
}))

vi.mock('@/lib/calendarApi', () => ({
  getCalendar: () => getCalendarMock(),
}))
vi.mock('@/lib/analytics', () => ({
  logAnalyticsEvent: vi.fn(),
}))
vi.mock('@/lib/educationApi', () => ({
  fetchCoursesForEvent: vi.fn(async () => []),
}))

const RESPONSE: CalendarResponse = {
  server_date: '2026-12-27',
  generated_at: '2026-12-27T08:00:00.000Z',
  stale: false,
  days: [
    {
      date: '2026-12-27',
      weekday: 'вс',
      groups: [
        {
          title: 'Совет директоров',
          kind: 'СД',
          status: 'confirmed',
          companies: [{ name: 'Сбербанк (ручное)', ticker: 'SBER' }],
        },
        {
          title: 'Дивиденд',
          kind: 'Дивиденды',
          status: 'confirmed',
          source: 'timemachine',
          companies: [
            { name: 'Сбербанк ПАО', ticker: 'SBER', label: 'Дивиденд 37,64 RUB', source: 'timemachine' },
          ],
        },
        {
          title: 'Купон',
          kind: 'Облигации',
          status: 'confirmed',
          source: 'timemachine',
          companies: [
            { name: 'ОФЗ 29010', ticker: 'SU29010RMFS4', label: 'Купон 82,72₽', source: 'timemachine' },
          ],
        },
      ],
    },
  ],
}

function renderBlock() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CalendarBlock portfolio={[{ tag_id: 'sber', tag_name: 'Сбербанк', tag_type: 'company' } as any]} />
    </QueryClientProvider>
  )
}

describe('CalendarBlock + TimeMachine (ТЗ-279)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    window.location.hash = ''
    ;(Element.prototype as any).scrollTo = vi.fn()
    window.scrollTo = vi.fn()
    getCalendarMock.mockResolvedValue(RESPONSE)
  })

  afterEach(() => {
    cleanup()
  })

  it('каноническая группа идёт первой, corp-группы — после неё с бейджем TM и суммой из label', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(screen.getByText('Сбербанк ПАО')).toBeTruthy())

    const headings = Array.from(container.querySelectorAll('h4')).map((h) => h.textContent)
    expect(headings).toEqual(['Совет директоров', 'Дивиденд', 'Купон'])
    expect(screen.getAllByText('TM').length).toBe(2)
    expect(screen.getByText('37,64 RUB')).toBeTruthy()
    expect(screen.getByText('82,72₽')).toBeTruthy()
    // Подсветка портфеля по короткому тикеру SBER работает и у corp-события
    expect(screen.getAllByText('в портфеле').length).toBe(2)
  })

  it('фильтр «Облигации» показывает только облигационные события, цвет #60A5FA', async () => {
    renderBlock()
    await waitFor(() => expect(screen.getByText('Сбербанк ПАО')).toBeTruthy())

    const filterBtn = screen.getByRole('button', { name: 'Облигации' })
    fireEvent.click(filterBtn)

    await waitFor(() => expect(screen.queryByText('Сбербанк ПАО')).toBeNull())
    expect(screen.queryByText('Сбербанк (ручное)')).toBeNull()
    expect(screen.getByText('ОФЗ 29010')).toBeTruthy()
    expect(screen.getByText('82,72₽')).toBeTruthy()

    const kindBadge = screen.getByText('Облигации', { selector: 'span.uppercase' })
    expect(kindBadge.style.color).toBe('rgb(96, 165, 250)')
    expect(KIND_COLORS['Облигации']).toBe('#60A5FA')
    expect(eventKindColor('Облигации')).toBe('#60A5FA')
    expect(localStorage.getItem('pulse_calendar_filter')).toBe('Облигации')
  })

  it('сохранённый в localStorage фильтр «Облигации» валиден и применяется при маунте', async () => {
    localStorage.setItem('pulse_calendar_filter', 'Облигации')
    renderBlock()
    await waitFor(() => expect(screen.getByText('ОФЗ 29010')).toBeTruthy())
    expect(screen.queryByText('Сбербанк ПАО')).toBeNull()
  })
})
