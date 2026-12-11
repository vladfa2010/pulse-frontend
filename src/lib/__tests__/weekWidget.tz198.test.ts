/**
 * PULSE — ТЗ-198: чистые хелперы виджета «Неделя сверху»
 * Прогон: npx vitest run src/lib/__tests__/weekWidget.tz198.test.ts
 */
import { describe, it, expect } from 'vitest'
import { buildWeekTriggers, sortActiveTags, type WeekWidgetTag } from '../weekWidget'

const tag = (name: string, current: number, prev: number): WeekWidgetTag =>
  ({ tag_id: name, name, type: 'company', current, prev })

describe('ТЗ-198: sortActiveTags', () => {
  it('строго по убыванию current', () => {
    const sorted = sortActiveTags([tag('A', 5, 99), tag('B', 20, 1), tag('C', 12, 50)])
    expect(sorted.map((t) => t.name)).toEqual(['B', 'C', 'A'])
  })
})

describe('ТЗ-198: buildWeekTriggers — пороги по масштабам', () => {
  it('user: |Δ| ≥ 5 или рост ×1.4; prev=0 → cur ≥ 10 (шум отфильтрован)', () => {
    expect(buildWeekTriggers([tag('Тихий', 4, 0)], false)).toEqual([])
    expect(buildWeekTriggers([tag('Шум6', 6, 0)], false)).toEqual([]) // ревью: при prev=0 порог только ≥10
    expect(buildWeekTriggers([tag('Новый', 12, 0)], false)).toEqual(['Новый: ▲12 к прошлой неделе'])
    expect(buildWeekTriggers([tag('Плюс3', 13, 10)], false)).toEqual([])
    expect(buildWeekTriggers([tag('Плюс5', 15, 10)], false)).toEqual(['Плюс5: ▲5 к прошлой неделе'])
    expect(buildWeekTriggers([tag('Рост', 14, 10)], false)).toEqual(['Рост: ▲4 к прошлой неделе']) // 1.4×
    expect(buildWeekTriggers([tag('Минус6', 4, 10)], false)).toEqual(['Минус6: ▼6 к прошлой неделе'])
  })

  it('guest: |Δ|/prev ≥ 15%; prev=0 → cur ≥ 100 (шум отфильтрован)', () => {
    expect(buildWeekTriggers([tag('Шум', 50, 0)], true)).toEqual([])
    expect(buildWeekTriggers([tag('Ноль100', 100, 0)], true)).toEqual(['Ноль100: ▲100 к прошлой неделе'])
    expect(buildWeekTriggers([tag('Рост14', 114, 100)], true)).toEqual([])
    expect(buildWeekTriggers([tag('Рост15', 115, 100)], true)).toEqual(['Рост15: ▲15 к прошлой неделе'])
    expect(buildWeekTriggers([tag('Падение', 340, 400)], true)).toEqual(['Падение: ▼60 к прошлой неделе'])
  })

  it('выбирает ровно 2 по нормированному скору |Δ|/max(1,prev)', () => {
    const res = buildWeekTriggers([
      tag('Маленькая база', 30, 10),   // score 2.0
      tag('Средняя', 160, 100),        // score 0.6
      tag('Большая база', 140, 100),   // score 0.4
      tag('Без аномалии', 102, 100),
    ], true)
    expect(res).toEqual([
      'Маленькая база: ▲20 к прошлой неделе',
      'Средняя: ▲60 к прошлой неделе',
    ])
  })

  it('без аномалий → пустой массив (блок скрыт)', () => {
    expect(buildWeekTriggers([tag('A', 10, 9), tag('B', 100, 99)], false)).toEqual([])
    expect(buildWeekTriggers([tag('A', 110, 100)], true)).toEqual([])
  })
})
