/**
 * =============================================================================
 * PULSE — Геометрия плашки выделения с резервом под нативный каллаут iOS (ТЗ-275 v2)
 * =============================================================================
 *
 * Нативный каллаут iOS («Скопировать | Найти | Перевести ›») рисуется поверх любого
 * z-index и по своей логике выбирает сторону выделения (порог переворота на iPhone
 * плавает между 40% и 48% высоты экрана). Поэтому пороги не используем: плашка
 * всегда отстоит от выделения на 8 + 120px в сторону, где есть место с учётом резерва.
 */

export const CALLOUT_RESERVE_PX = 120

export interface SelectionEdges {
  /** Верх первого rect выделения (для ветки «над выделением») */
  firstTop: number
  /** Низ последнего rect выделения (для ветки «под выделением» при многострочном выборе) */
  lastBottom: number
  /** Левая координата якоря клампа по X */
  anchorLeft: number
}

export interface ViewportSize {
  width: number
  height: number
}

export function computeSelectionToolbarPos(
  sel: SelectionEdges,
  viewport: ViewportSize,
  measuredWidth: number | null,
  measuredHeight: number | null,
  fallbackWidth: number,
  fallbackHeight = 46,
): { x: number; y: number } {
  const TH = measuredHeight && measuredHeight > 0 ? measuredHeight : fallbackHeight
  const W = measuredWidth && measuredWidth > 0 ? measuredWidth : fallbackWidth

  const below = sel.lastBottom + 8
  const y = below + CALLOUT_RESERVE_PX + TH + 8 <= viewport.height
    ? below + CALLOUT_RESERVE_PX
    : Math.max(8, sel.firstTop - TH - 8 - CALLOUT_RESERVE_PX)

  // Защита узкого экрана: если плашка шире вьюпорта, maxX не уходит в минус
  const maxX = Math.max(8, viewport.width - 8 - W)
  const x = Math.min(Math.max(8, sel.anchorLeft), maxX)

  return { x, y }
}
