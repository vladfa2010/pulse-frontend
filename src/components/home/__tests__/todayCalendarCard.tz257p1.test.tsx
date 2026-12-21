/**
 * =============================================================================
 * PULSE — Правка №1 к ТЗ-257: шапка TodayCalendarCard в паттерне NewsCarousel
 * =============================================================================
 * Прогон: npx vitest run src/components/home/__tests__/todayCalendarCard.tz257p1.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import TodayCalendarCard from '@/components/home/TodayCalendarCard'
import type { PortfolioTag } from '@/hooks/useAuth'
import type { CalendarResponse } from '@/types/calendar'

let queryState: { data?: CalendarResponse; isLoading: boolean; isError: boolean } = { isLoading: false, isError: false }

const { navigateMock } = vi.hoisted(() => ({ navigateMock: vi.fn() }))

vi.mock('react-router', () => ({
  useNavigate: () => navigateMock,
}))
vi.mock('@tanstack/react-query', () => ({
  useQuery: () => queryState,
}))

const CAL_DATA = {
  server_date: '2026-12-04',
  generated_at: '2026-12-04T08:00:00Z',
  stale: false,
  days: [
    {
      date: '2026-12-04',
      weekday: 'пт',
      groups: [
        { title: 'Дивиденды 37 RUB', kind: 'Дивиденды', companies: [{ ticker: 'SBER', name: 'ПАО Сбербанк' }] },
        { title: 'Совет директоров', kind: 'СД', companies: [{ ticker: 'SBER', name: 'Сбербанк' }] },
      ],
    },
    {
      date: '2026-12-05',
      weekday: 'сб',
      groups: [
        { title: 'МСФО за квартал', kind: 'МСФО', companies: [{ ticker: 'LKOH', name: 'Лукойл' }] },
      ],
    },
  ],
} as unknown as CalendarResponse

const SBER_PORTFOLIO = [{ tag_id: 'SBER', tag_name: 'Сбербанк' }] as unknown as PortfolioTag[]
const LKOH_PORTFOLIO = [{ tag_id: 'LKOH', tag_name: 'Лукойл' }] as unknown as PortfolioTag[]

describe('TodayCalendarCard — Правка №1 к ТЗ-257 (шапка NewsCarousel)', () => {
  beforeEach(() => {
    navigateMock.mockReset()
    queryState = { data: CAL_DATA, isLoading: false, isError: false }
  })
  afterEach(() => cleanup())

  it('Авторизованный, события есть: h2 24px semibold #6B7280, subtitle справа, одна кнопка в шапке', () => {
    const { container } = render(<TodayCalendarCard portfolio={SBER_PORTFOLIO} />)

    const h2 = container.querySelector('h2')
    expect(h2).not.toBeNull()
    expect(h2!.textContent).toBe('Сегодня · пятница, 4 декабря')
    expect(h2!.className).toContain('text-2xl')
    expect(h2!.className).toContain('font-semibold')
    expect(h2!.style.color).toBe('rgb(107, 114, 128)') // #6B7280
    expect(container.querySelector('h3')).toBeNull()

    const subtitle = screen.getByText('2 события по вашим бумагам')
    expect(subtitle.className).toContain('text-[10px]')
    expect(subtitle.className).toContain('text-text-muted')
    expect(subtitle.className).toContain('hidden')
    expect(subtitle.className).toContain('sm:inline')

    const buttons = screen.getAllByRole('button', { name: /Полный календарь/ })
    expect(buttons).toHaveLength(1)
    expect(buttons[0].className).not.toContain('w-full')
    expect(buttons[0].parentElement?.className).toContain('gap-3')
    expect(buttons[0].parentElement?.parentElement?.className).toContain('mb-4')

    // Иконка CalendarDays убрана — в шапке только стрелка ArrowRight кнопки
    expect(container.querySelector('.lucide-calendar-days')).toBeNull()
    expect(h2!.parentElement!.querySelectorAll('svg')).toHaveLength(1)

    fireEvent.click(buttons[0])
    expect(navigateMock).toHaveBeenCalledWith('/calendar')

    expect(container.querySelector('#investor-calendar')?.className).toContain('scroll-mt-[88px]')
  })

  it('Авторизованный, сегодня событий нет: subtitle «по вашим бумагам событий нет», «Спокойный день» и «Ближайшее» в теле', () => {
    render(<TodayCalendarCard portfolio={LKOH_PORTFOLIO} />)

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Сегодня · пятница, 4 декабря')
    expect(screen.getByText('по вашим бумагам событий нет')).toBeTruthy()
    expect(screen.getByText('Спокойный день — можно не следить за лентой')).toBeTruthy()
    expect(screen.getByText(/Ближайшее:/).textContent).toContain('МСФО за квартал')
    expect(screen.getAllByRole('button', { name: /Полный календарь/ })).toHaveLength(1)
  })

  it('Гость: «Сегодня на рынке · дата», subtitle «главные события дня», гостевой хинт на месте', () => {
    render(<TodayCalendarCard portfolio={[]} />)

    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Сегодня на рынке · пятница, 4 декабря')
    expect(screen.getByText('главные события дня')).toBeTruthy()
    expect(screen.getByText('Войдите и добавьте портфель — покажем события ваших бумаг')).toBeTruthy()
    expect(screen.getAllByRole('button', { name: /Полный календарь/ })).toHaveLength(1)
  })

  it('Скелетон: полоса заголовка h-6 w-2/5', () => {
    queryState = { data: undefined, isLoading: true, isError: false }
    const { container } = render(<TodayCalendarCard portfolio={SBER_PORTFOLIO} />)
    const bar = Array.from(container.querySelectorAll('div')).find((d) => d.className.includes('w-2/5'))
    expect(bar).toBeTruthy()
    expect(bar!.className).toContain('h-6')
    expect(bar!.className).toContain('bg-white/5')
  })
})
