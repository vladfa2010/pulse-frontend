/**
 * PULSE — Виджет «Неделя сверху»: выравнивание дней/тональности на 7 колонок Пн–Вс
 * Прогон: npx vitest run src/lib/__tests__/weekWidgetAlign.test.ts
 */
import { describe, it, expect } from 'vitest'
import { alignPerDay7, alignPerDayTon7 } from '../weekWidget'

describe('alignPerDay7 / alignPerDayTon7 (7 колонок Пн–Вс по мокапу)', () => {
  it('один прошедший день (понедельник) → 7 колонок Пн..Вс, остальные с 0', () => {
    const days = alignPerDay7([{ date: '2026-12-21', count: 418 }]) // Пн 21.12.2026
    expect(days.map((d) => d.label)).toEqual(['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'])
    expect(days.map((d) => d.count)).toEqual([418, 0, 0, 0, 0, 0, 0])

    const ton = alignPerDayTon7([{ date: '2026-12-21', positive: 100, neutral: 280, negative: 38 }])
    expect(ton).toHaveLength(7)
    expect(ton[0]).toEqual({ label: 'Пн', positive: 100, neutral: 280, negative: 38 })
    expect(ton[1]).toEqual({ label: 'Вт', positive: 0, neutral: 0, negative: 0 })
  })

  it('несортированные даты и пропуски раскладываются по своим дням недели', () => {
    const days = alignPerDay7([
      { date: '2026-12-23', count: 30 }, // Ср
      { date: '2026-12-21', count: 10 }, // Пн
      { date: '2026-12-27', count: 5 },  // Вс
    ])
    expect(days.map((d) => d.count)).toEqual([10, 0, 30, 0, 0, 0, 5])
  })

  it('вход в формате view.days ({ label, count }) тоже выравнивается на 7 слотов', () => {
    const days = alignPerDay7([{ label: 'Пн', count: 418 }])
    expect(days.map((d) => d.count)).toEqual([418, 0, 0, 0, 0, 0, 0])
  })

  it('пустой массив → 7 нулевых колонок, без падений', () => {
    expect(alignPerDay7([])).toHaveLength(7)
    expect(alignPerDayTon7([]).every((t) => t.positive + t.neutral + t.negative === 0)).toBe(true)
  })
})
