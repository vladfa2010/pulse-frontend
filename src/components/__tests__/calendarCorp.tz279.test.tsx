/**
 * =============================================================================
 * PULSE — ТЗ-279 v2: тип «Облигации» и отображение канонических событий TimeMachine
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

// Каноническая выдача после ingestProviderSlice('timemachine'): title = label фабрики,
// ticker нормализован до короткого ('SBER', без '@MISX').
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
          title: 'Дивиденд 37,64 RUB',
          kind: 'Дивиденды',
          status: 'confirmed',
          companies: [{ name: 'Сбербанк', ticker: 'SBER' }],
        },
        {
          title: 'Купон 82,72₽',
          kind: 'Облигации',
          status: 'confirmed',
          companies: [{ name: 'ОФЗ 29010', ticker: 'SU29010RMFS4' }],
        },
        {
          title: 'Амортизация 1 000₽',
          kind: 'Облигации',
          status: 'confirmed',
          companies: [{ name: 'Роснфт1P3', ticker: 'RU000A0JX413' }],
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

describe('CalendarBlock + ТЗ-279 v2 («Облигации» и канон TimeMachine)', () => {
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

  it('канонические группы TimeMachine рендерятся с полным title=label, тикером и подсветкой портфеля', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(screen.getByText('Сбербанк')).toBeTruthy())

    const headings = Array.from(container.querySelectorAll('h4')).map((h) => h.textContent)
    expect(headings).toEqual(['Дивиденд 37,64 RUB', 'Купон 82,72₽', 'Амортизация 1 000₽'])
    expect(screen.getByText('SBER')).toBeTruthy()
    expect(screen.queryByText('SBER@MISX')).toBeNull()
    expect(screen.getByText('в портфеле')).toBeTruthy()
    expect(container.textContent).not.toContain('TM')
  })

  it('фильтр «Облигации» показывает купон и амортизацию и скрывает дивиденд, цвет #60A5FA', async () => {
    renderBlock()
    await waitFor(() => expect(screen.getByText('Сбербанк')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: 'Облигации' }))

    await waitFor(() => expect(screen.queryByText('Сбербанк')).toBeNull())
    expect(screen.getByText('ОФЗ 29010')).toBeTruthy()
    expect(screen.getByText('Роснфт1P3')).toBeTruthy()
    expect(screen.getByText('Купон 82,72₽')).toBeTruthy()
    expect(screen.getByText('Амортизация 1 000₽')).toBeTruthy()

    const kindBadges = screen.getAllByText('Облигации', { selector: 'span.uppercase' })
    expect(kindBadges.length).toBe(2)
    expect(kindBadges[0].style.color).toBe('rgb(96, 165, 250)')
    expect(KIND_COLORS['Облигации']).toBe('#60A5FA')
    expect(eventKindColor('Облигации')).toBe('#60A5FA')
    expect(localStorage.getItem('pulse_calendar_filter')).toBe('Облигации')
  })

  it('сохранённый в localStorage фильтр «Облигации» валиден и применяется при маунте', async () => {
    localStorage.setItem('pulse_calendar_filter', 'Облигации')
    renderBlock()
    await waitFor(() => expect(screen.getByText('ОФЗ 29010')).toBeTruthy())
    expect(screen.queryByText('Сбербанк')).toBeNull()
  })
})
