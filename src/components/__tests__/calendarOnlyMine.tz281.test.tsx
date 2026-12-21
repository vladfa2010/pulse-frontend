/**
 * =============================================================================
 * PULSE — ТЗ-281: сегмент-контрол «Все события / Только моё» в CalendarBlock
 * =============================================================================
 * Прогон: npx vitest run src/components/__tests__/calendarOnlyMine.tz281.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import CalendarBlock from '@/components/CalendarBlock'
import { logAnalyticsEvent } from '@/lib/analytics'
import type { CalendarResponse } from '@/types/calendar'
import type { PortfolioTag } from '@/hooks/useAuth'

const { getCalendarMock } = vi.hoisted(() => ({ getCalendarMock: vi.fn() }))
const { logMock } = vi.hoisted(() => ({ logMock: vi.fn() }))

vi.mock('@/lib/calendarApi', () => ({ getCalendar: () => getCalendarMock() }))
vi.mock('@/lib/analytics', () => ({ logAnalyticsEvent: logMock }))
vi.mock('@/lib/educationApi', () => ({ fetchCoursesForEvent: vi.fn(async () => []) }))

const RESPONSE: CalendarResponse = {
  server_date: '2026-12-22',
  generated_at: '2026-12-22T08:00:00.000Z',
  stale: false,
  days: [
    {
      date: '2026-12-21',
      weekday: 'пн',
      groups: [
        { title: 'Дивиденды Сбера вчера', kind: 'Дивиденды', status: 'confirmed', companies: [{ name: 'Сбербанк', ticker: 'SBER' }] },
      ],
    },
    {
      date: '2026-12-22',
      weekday: 'вт',
      groups: [
        { title: 'МСФО Сбера', kind: 'МСФО', status: 'confirmed', companies: [{ name: 'Сбербанк', ticker: 'SBER' }] },
        { title: 'МСФО Лукойла', kind: 'МСФО', status: 'confirmed', companies: [{ name: 'Лукойл', ticker: 'LKOH' }] },
        { title: 'Дивиденды Газпрома', kind: 'Дивиденды', status: 'confirmed', companies: [{ name: 'Газпром', ticker: 'GAZP' }] },
        { title: 'СД Сбера', kind: 'СД', status: 'confirmed', companies: [{ name: 'Сбербанк', ticker: 'sber' }] },
      ],
    },
    {
      date: '2026-12-23',
      weekday: 'ср',
      groups: [
        { title: 'МСФО Газпрома', kind: 'МСФО', status: 'confirmed', companies: [{ name: 'Газпром', ticker: 'GAZP' }] },
      ],
    },
    {
      date: '2026-12-24',
      weekday: 'чт',
      groups: [
        { title: 'РСБУ Сбера', kind: 'РСБУ', status: 'confirmed', companies: [{ name: 'Сбербанк', ticker: 'SBER' }] },
      ],
    },
  ],
}

const PORTFOLIO = [{ tag_id: 'sber', tag_name: 'Сбербанк', tag_type: 'company' }] as unknown as PortfolioTag[]
const ALL_TITLES = ['МСФО Сбера', 'МСФО Лукойла', 'Дивиденды Газпрома', 'СД Сбера']

function renderBlock(portfolio: PortfolioTag[] = PORTFOLIO) {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={qc}>
      <CalendarBlock portfolio={portfolio} />
    </QueryClientProvider>
  )
}

function h4Titles(container: HTMLElement): string[] {
  return Array.from(container.querySelectorAll('h4')).map((h) => h.textContent || '')
}

function onlyMineEvents(): any[][] {
  return logMock.mock.calls.filter((c) => c[0] === 'calendar_only_mine_toggle')
}

describe('ТЗ-281: сегмент-контрол «Все события / Только моё»', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    localStorage.clear()
    window.location.hash = ''
    ;(Element.prototype as any).scrollTo = vi.fn()
    window.scrollTo = vi.fn()
    getCalendarMock.mockResolvedValue(RESPONSE)
  })

  afterEach(() => cleanup())

  it('контрол с двумя метками, переключение, повторный клик — no-op, без лишних запросов', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(h4Titles(container)).toEqual(ALL_TITLES))

    const group = screen.getByRole('group', { name: 'Фильтр по портфелю' })
    expect(group.className).toContain('flex-shrink-0')
    expect(group.className).toContain('whitespace-nowrap')
    const chipsZone = group.previousElementSibling as HTMLElement
    expect(chipsZone.className).toContain('overflow-x-auto')
    expect(chipsZone.className).toContain('flex-1')
    expect(chipsZone.className).toContain('min-w-0')

    const allBtn = screen.getByRole('button', { name: 'Все события' })
    const mineBtn = screen.getByRole('button', { name: 'Только моё' })
    expect(allBtn.getAttribute('aria-pressed')).toBe('true')
    expect(mineBtn.getAttribute('aria-pressed')).toBe('false')
    expect(allBtn.style.color).toBe('rgb(0, 212, 255)')
    expect(mineBtn.style.color).toBe('rgb(156, 163, 175)')

    fireEvent.click(mineBtn)
    await waitFor(() => expect(h4Titles(container)).toEqual(['МСФО Сбера', 'СД Сбера']))
    expect(allBtn.getAttribute('aria-pressed')).toBe('false')
    expect(mineBtn.getAttribute('aria-pressed')).toBe('true')
    expect(screen.getByText('Все события')).toBeTruthy()
    expect(localStorage.getItem('pulse_calendar_only_mine')).toBe('1')
    expect(screen.getAllByText('в портфеле').length).toBeGreaterThan(0)
    expect(onlyMineEvents()).toHaveLength(1)
    expect(onlyMineEvents()[0]).toEqual(['calendar_only_mine_toggle', { only_mine: true }])

    // Повторный клик по активному сегменту — no-op
    fireEvent.click(mineBtn)
    expect(onlyMineEvents()).toHaveLength(1)
    expect(mineBtn.getAttribute('aria-pressed')).toBe('true')
    expect(h4Titles(container)).toEqual(['МСФО Сбера', 'СД Сбера'])

    // Переключение не вызывает повторного запроса календаря
    expect(getCalendarMock).toHaveBeenCalledTimes(1)
  })

  it('комбинация по И с kind-чипами и сохранение kind-фильтра при возврате «Все события»', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(h4Titles(container)).toEqual(ALL_TITLES))

    fireEvent.click(screen.getByRole('button', { name: 'Только моё' }))
    fireEvent.click(screen.getByRole('button', { name: 'МСФО' }))
    await waitFor(() => expect(h4Titles(container)).toEqual(['МСФО Сбера']))
    expect(localStorage.getItem('pulse_calendar_filter')).toBe('МСФО')
    expect(localStorage.getItem('pulse_calendar_only_mine')).toBe('1')

    // Возврат «Все события» — kind-фильтр «МСФО» остаётся, показываем все МСФО дня
    fireEvent.click(screen.getByRole('button', { name: 'Все события' }))
    await waitFor(() => expect(h4Titles(container)).toEqual(['МСФО Сбера', 'МСФО Лукойла']))
    expect(screen.getByRole('button', { name: 'Все события' }).getAttribute('aria-pressed')).toBe('true')
    expect(onlyMineEvents()).toHaveLength(2)
    expect(onlyMineEvents()[1]).toEqual(['calendar_only_mine_toggle', { only_mine: false }])

    // Снять kind-фильтр («Все») в режиме «Только моё» — все свои группы дня
    fireEvent.click(screen.getByRole('button', { name: 'Только моё' }))
    fireEvent.click(screen.getByRole('button', { name: 'Все' }))
    await waitFor(() => expect(h4Titles(container)).toEqual(['МСФО Сбера', 'СД Сбера']))
  })

  it('пустое состояние «Только моё» и «Только моё + тип»', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(h4Titles(container)).toEqual(ALL_TITLES))

    fireEvent.click(screen.getByRole('button', { name: 'Только моё' }))
    const dayChip = container.querySelector('[data-date="2026-12-23"]') as HTMLElement
    expect(dayChip).not.toBeNull()
    fireEvent.click(dayChip)

    await screen.findByText('По вашим бумагам событий нет в этот день')
    fireEvent.click(screen.getByRole('button', { name: 'МСФО' }))
    await screen.findByText('Событий этого типа нет')
    expect(screen.queryByText('По вашим бумагам событий нет в этот день')).toBeNull()
  })

  it('персистентность после перезагрузки (размонтирование) и независимость kind-фильтра', async () => {
    localStorage.setItem('pulse_calendar_only_mine', '1')
    localStorage.setItem('pulse_calendar_filter', 'МСФО')
    const first = renderBlock()
    await waitFor(() => expect(h4Titles(first.container)).toEqual(['МСФО Сбера']))
    expect(screen.getByRole('button', { name: 'Только моё' }).getAttribute('aria-pressed')).toBe('true')

    // Повторный запуск с чистым кэшем React Query — состояние читается из localStorage
    cleanup()
    const qc2 = new QueryClient({ defaultOptions: { queries: { retry: false } } })
    const second = render(
      <QueryClientProvider client={qc2}>
        <CalendarBlock portfolio={PORTFOLIO} />
      </QueryClientProvider>
    )
    await waitFor(() => expect(h4Titles(second.container)).toEqual(['МСФО Сбера']))
    expect(screen.getByRole('button', { name: 'Только моё' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('гость (portfolio пуст): контрола нет, календарь полный — в том числе при старом localStorage «1»', async () => {
    localStorage.setItem('pulse_calendar_only_mine', '1')
    const { container } = renderBlock([])
    await waitFor(() => expect(h4Titles(container)).toEqual(ALL_TITLES))
    expect(screen.queryByRole('group', { name: 'Фильтр по портфелю' })).toBeNull()
    expect(screen.queryByText('Только моё')).toBeNull()
  })

  it('шапка карточки события: на мобилке бейджи в первой строке, заголовок на всю ширину ниже; на десктопе — одна строка', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(h4Titles(container)).toEqual(ALL_TITLES))
    const h4 = container.querySelector('h4')!
    const header = h4.parentElement!
    expect(header.className).toContain('flex-wrap')
    expect(header.className).toContain('justify-between')
    expect(header.className).toContain('sm:flex-nowrap')
    expect(h4.className).toContain('min-w-0')
    expect(h4.className).toContain('break-words')
    expect(h4.className).toContain('basis-full')
    expect(h4.className).toContain('sm:basis-auto')
    expect(h4.className).toContain('sm:flex-1')
    const kindBadge = header.querySelector('span')!
    expect(kindBadge.className).toContain('shrink-0')
    expect(kindBadge.className).toContain('whitespace-nowrap')
    const statusBadge = h4.previousElementSibling as HTMLElement
    expect(statusBadge.tagName).toBe('SPAN')
    expect(statusBadge.className).toContain('whitespace-nowrap')
    expect(statusBadge.className).toContain('order-2')
  })

  it('стрип в режиме «Все события» — прежнее поведение (без «ближ.», полоса портфеля по совпадениям)', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(h4Titles(container)).toEqual(ALL_TITLES))

    const chip = (d: string) => container.querySelector(`[data-date="${d}"]`) as HTMLButtonElement
    expect(container.textContent).not.toContain('ближ.')
    expect(chip('2026-12-22').querySelector('.h-3')).toBeNull()
    expect(chip('2026-12-23').style.opacity).toBe('1')
    expect(chip('2026-12-22').querySelectorAll('.w-1').length).toBeGreaterThan(0)
    // Градиентная полоса: на дне с SBER есть, на дне только GAZP — нет
    expect(chip('2026-12-22').querySelectorAll('div.absolute')).toHaveLength(1)
    expect(chip('2026-12-23').querySelectorAll('div.absolute')).toHaveLength(0)
  })

  it('стрип в «Только моё»: чужие дни приглушены и без точек, своё освещено, «ближ.» только на одном ближайшем дне', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(h4Titles(container)).toEqual(ALL_TITLES))

    fireEvent.click(screen.getByRole('button', { name: 'Только моё' }))
    await waitFor(() => expect(h4Titles(container)).toEqual(['МСФО Сбера', 'СД Сбера']))

    const chip = (d: string) => container.querySelector(`[data-date="${d}"]`) as HTMLButtonElement
    // Равная высота: маркерный слот фиксированной высоты h-3 во всех чипах
    for (const d of ['2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24']) {
      expect(chip(d).querySelector('.h-3')).not.toBeNull()
    }
    // Прошедший день с своим событием (21-е) — не приглушён, но не «ближ.» (оно ищется от server_date вперёд)
    expect(chip('2026-12-21').style.opacity).toBe('1')
    expect(chip('2026-12-21').textContent).not.toContain('ближ.')
    // Сегодня (22-е) — ближайшее с «своими»
    expect(chip('2026-12-22').style.opacity).toBe('1')
    expect(chip('2026-12-22').textContent).toContain('ближ.')
    // Чужой день 23-го — opacity 0.4, 0 точек, нет полосы портфеля
    expect(chip('2026-12-23').style.opacity).toBe('0.4')
    expect(chip('2026-12-23').textContent).not.toContain('ближ.')
    expect(chip('2026-12-23').querySelectorAll('.w-1')).toHaveLength(0)
    expect(chip('2026-12-23').querySelectorAll('div.absolute')).toHaveLength(0)
    // Свой день 24-го (РСБУ) — освещён, без «ближ.», одна точка РСБУ
    expect(chip('2026-12-24').style.opacity).toBe('1')
    expect(chip('2026-12-24').textContent).not.toContain('ближ.')
    expect(chip('2026-12-24').querySelectorAll('.w-1')).toHaveLength(1)
    expect((chip('2026-12-24').querySelector('.w-1') as HTMLElement).style.backgroundColor).toBe('rgb(167, 139, 250)')
    // «ближ.» ровно одна на весь стрип
    expect(container.querySelectorAll('.h-3').length).toBe(4)
  })

  it('стрип «Только моё» + kind-чип: метка «ближ.» переходит на ближайший день с этим типом по моим бумагам', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(h4Titles(container)).toEqual(ALL_TITLES))

    fireEvent.click(screen.getByRole('button', { name: 'Только моё' }))
    fireEvent.click(screen.getByRole('button', { name: 'РСБУ' }))
    // Выбранный день остаётся 22-м (без автоскролла/автосмены дня): в нём РСБУ Сбера нет → пустое состояние по типу
    await screen.findByText('Событий этого типа нет')

    const chip = (d: string) => container.querySelector(`[data-date="${d}"]`) as HTMLButtonElement
    // 22-е: у Сбера только МСФО/СД, для РСБУ не подходит → приглушён и без «ближ.»
    expect(chip('2026-12-22').style.opacity).toBe('0.4')
    expect(chip('2026-12-22').textContent).not.toContain('ближ.')
    // 24-е: РСБУ Сбера → освещён и получает «ближ.»
    expect(chip('2026-12-24').style.opacity).toBe('1')
    expect(chip('2026-12-24').textContent).toContain('ближ.')

    // Клик по 24-му показывает РСБУ Сбера в списке
    fireEvent.click(chip('2026-12-24'))
    await waitFor(() => expect(h4Titles(container)).toEqual(['РСБУ Сбера']))

    // Возврат «Все события» при активном чипе «РСБУ» — kind-фильтр сохраняется, стрип в старом режиме
    fireEvent.click(screen.getByRole('button', { name: 'Все события' }))
    expect(chip('2026-12-24').querySelector('.h-3')).toBeNull()
    expect(container.textContent).not.toContain('ближ.')
    expect(chip('2026-12-23').style.opacity).toBe('0.4') // в старом режиме dim по kind-фильтру РСБУ
    expect(chip('2026-12-24').style.opacity).toBe('1')
    expect(h4Titles(container)).toEqual(['РСБУ Сбера'])
  })

  it('logAnalyticsEvent импортирован как мок (защита от случайной отправки в Firebase)', () => {
    expect(vi.isMockFunction(logAnalyticsEvent)).toBe(true)
  })
})
