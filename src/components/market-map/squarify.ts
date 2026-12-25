/**
 * PULSE — «Где активность»: squarified treemap (ТЗ-284, алгоритм по мокапу).
 *
 * Площадь ∝ turnover, сортировка по убыванию, кап доли площади 12% с
 * пропорциональным перераспределением излишка, классический squarify Bruls:
 * ряды строятся минимизацией худшего aspect ratio, толщина ряда
 * rowSum/length, остаток рекурсивно ресайзится.
 *
 * Чистая функция — без DOM, покрывается property-тестами (критерий 7 ТЗ-284).
 */

export interface TreemapItem {
  key: string;
  /** Значение, пропорциональное площади (turnover). */
  value: number;
}

export interface TreemapRect {
  key: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/** Доля площади одного тайла — не более 12% (излишек перераспределяется). */
export const MAX_AREA_SHARE = 0.12;
const CAP_TOLERANCE = 1e-9;

/**
 * Кап 12%: значения выше 12% общей суммы обрезаются, излишек
 * пропорционально (по весу) раздаётся необрезанным; повторяем до стабильности
 * (максимум items.length итераций — хвостовая рекурсия сходится быстро).
 */
export function capAreaShares(items: TreemapItem[]): TreemapItem[] {
  const total = items.reduce((s, i) => s + i.value, 0);
  if (total <= 0) return items.map((i) => ({ ...i, value: 0 }));
  const limit = total * MAX_AREA_SHARE;
  const result = items.map((i) => ({ ...i }));
  for (let iter = 0; iter < items.length + 1; iter += 1) {
    let excess = 0;
    let underWeight = 0;
    for (const r of result) {
      if (r.value > limit) excess += r.value - limit;
      else if (r.value < limit - CAP_TOLERANCE) underWeight += r.value;
    }
    if (excess <= CAP_TOLERANCE) break;
    if (underWeight <= CAP_TOLERANCE) break; // дегenerate: все «под капом» — математический потолок
    for (const r of result) {
      if (r.value > limit) r.value = limit;
      else if (r.value < limit - CAP_TOLERANCE) r.value += (r.value / underWeight) * excess;
    }
  }
  return result;
}

/** Aspect ratio худшего прямоугольника в ряду (для выбора ориентации). */
function worstRatio(row: number[], side: number): number {
  let worst = 0;
  const sum = row.reduce((a, b) => a + b, 0);
  for (const v of row) {
    const ratio = Math.max((side * side * v) / (sum * sum), (sum * sum) / (side * side * v));
    if (ratio > worst) worst = ratio;
  }
  return worst;
}

/**
 * Bruls squarify: жадная сборка ряда с минимизацией худшего aspect ratio.
 * values — доли площади (сумма любая > 0), area — площадь контейнера.
 */
export function squarify(items: TreemapItem[], x: number, y: number, w: number, h: number): TreemapRect[] {
  if (items.length === 0 || w <= 0 || h <= 0) return [];
  const total = items.reduce((s, i) => s + Math.max(0, i.value), 0);
  if (total <= 0) {
    return items.map((i) => ({ key: i.key, x, y, w: 0, h: 0 }));
  }

  const sorted = items
    .filter((i) => i.value > 0)
    .map((i) => ({ key: i.key, area: (Math.max(0, i.value) / total) * w * h }))
    .sort((a, b) => b.area - a.area);
  const zeroItems = items.filter((i) => i.value <= 0).map((i) => ({ key: i.key, x, y, w: 0, h: 0 }));

  const rects: TreemapRect[] = [];
  let remaining = sorted.slice();
  let rx = x;
  let ry = y;
  let rw = w;
  let rh = h;

  while (remaining.length > 0) {
    const side = Math.min(rw, rh);
    const row: { key: string; area: number }[] = [remaining[0]];
    let rowSum = remaining[0].area;
    let i = 1;
    while (i < remaining.length) {
      const candidate = remaining[i];
      const withNew = worstRatio([...row.map((r) => r.area), candidate.area], side);
      const without = worstRatio(row.map((r) => r.area), side);
      if (withNew < without) {
        row.push(candidate);
        rowSum += candidate.area;
        i += 1;
      } else {
        break;
      }
    }

    // Bruls: ряд лежит вдоль КОРОТКОЙ стороны (side), толщина растёт вдоль длинной.
    const thickness = rowSum / side;

    if (rw >= rh) {
      // вертикальный столбец: ширина = thickness (вдоль rw), длина — вдоль rh
      let cursor = ry;
      for (const item of row) {
        const len = item.area / thickness;
        rects.push({ key: item.key, x: rx, y: cursor, w: thickness, h: len });
        cursor += len;
      }
      rx += thickness;
      rw -= thickness;
    } else {
      // горизонтальная полоса: высота = thickness (вдоль rh), длина — вдоль rw
      let cursor = rx;
      for (const item of row) {
        const len = item.area / thickness;
        rects.push({ key: item.key, x: cursor, y: ry, w: len, h: thickness });
        cursor += len;
      }
      ry += thickness;
      rh -= thickness;
    }
    remaining = remaining.slice(row.length);
    if (rw <= 0 || rh <= 0) break;
  }

  return [...rects, ...zeroItems];
}

/** Полная цепочка: сортировка + кап 12% + раскладка (страница использует это). */
export function buildTreemap(items: TreemapItem[], x: number, y: number, w: number, h: number): TreemapRect[] {
  const capped = capAreaShares(items);
  return squarify(capped, x, y, w, h);
}
