/**
 * ТЗ-275 v2 — геометрия плашки выделения (резерв 120px под каллаут iOS + кламп по реальной ширине).
 * Прогон: npx vitest run src/lib/__tests__/selectionToolbar.tz275.test.ts
 */
import { describe, it, expect } from 'vitest'
import { computeSelectionToolbarPos, CALLOUT_RESERVE_PX } from '@/lib/selectionToolbar'

const IPHONE = { width: 390, height: 844 }
const DESKTOP = { width: 1440, height: 900 }

describe('ТЗ-275 v2: computeSelectionToolbarPos', () => {
  it('выделение на 20%, 40%, 50% высоты iPhone → плашка снизу с зазором ≥ 120px (каллаут 80–110px не достаёт)', () => {
    for (const pct of [0.2, 0.4, 0.5]) {
      const top = Math.round(IPHONE.height * pct)
      const bottom = top + 22
      const { y } = computeSelectionToolbarPos(
        { firstTop: top, lastBottom: bottom, anchorLeft: 20 },
        IPHONE,
        420,
        46,
        260,
      )
      expect(y - bottom).toBeGreaterThanOrEqual(CALLOUT_RESERVE_PX)
      expect(y + 46).toBeLessThanOrEqual(IPHONE.height - 8)
    }
  })

  it('выделение на 90% высоты → снизу нет места с резервом, плашка над выделением с зазором ≥ 120px', () => {
    const top = 750
    const bottom = 772
    const { y } = computeSelectionToolbarPos(
      { firstTop: top, lastBottom: bottom, anchorLeft: 20 },
      IPHONE,
      420,
      46,
      260,
    )
    expect(top - (y + 46)).toBeGreaterThanOrEqual(CALLOUT_RESERVE_PX)
    expect(y).toBeGreaterThanOrEqual(8)
  })

  it('правый край на десктопе: кламп по реальной ширине 430px (а не константе 260px), повторный проход не циклится', () => {
    const sel = { firstTop: 200, lastBottom: 222, anchorLeft: 1250 }
    const first = computeSelectionToolbarPos(sel, DESKTOP, 260, 46, 260)
    expect(first.x).toBe(1440 - 8 - 260)
    // После рендера измерили реальные 430px
    const second = computeSelectionToolbarPos(sel, DESKTOP, 430, 46, 260)
    expect(second.x).toBe(1440 - 8 - 430)
    expect(second.x + 430).toBeLessThanOrEqual(1440 - 8)
    // Третий проход с теми же измерениями — позиция не меняется (нет цикла setState)
    const third = computeSelectionToolbarPos({ ...sel, anchorLeft: second.x }, DESKTOP, 430, 46, 260)
    expect(third).toEqual(second)
  })

  it('экран iPhone 390px уже плашки 430px: maxX не уходит в минус, левый край остаётся ≥ 8px', () => {
    const { x } = computeSelectionToolbarPos(
      { firstTop: 200, lastBottom: 222, anchorLeft: 300 },
      IPHONE,
      430,
      80,
      260,
    )
    expect(x).toBe(8)
  })

  it('многострочное выделение: низ считается по lastBottom, верх — по firstTop', () => {
    // Многострочный блок 300..360 на экране 500px: под ним 500 - 368 = 132 < 8 + 120 + 46 + 8 → уходит НАД firstTop
    const pos = computeSelectionToolbarPos(
      { firstTop: 300, lastBottom: 360, anchorLeft: 40 },
      { width: 800, height: 500 },
      430,
      46,
      260,
    )
    expect(pos.y).toBe(300 - 46 - 8 - CALLOUT_RESERVE_PX)
  })

  it('высота плашки после переноса кнопок (80px) учитывается в обеих ветках', () => {
    const belowPos = computeSelectionToolbarPos(
      { firstTop: 200, lastBottom: 222, anchorLeft: 8 },
      IPHONE,
      374,
      80,
      260,
    )
    expect(belowPos.y - 222).toBeGreaterThanOrEqual(CALLOUT_RESERVE_PX)

    const abovePos = computeSelectionToolbarPos(
      { firstTop: 700, lastBottom: 722, anchorLeft: 8 },
      IPHONE,
      374,
      80,
      260,
    )
    expect(700 - (abovePos.y + 80)).toBeGreaterThanOrEqual(CALLOUT_RESERVE_PX)
  })
})
