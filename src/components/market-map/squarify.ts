/**
 * PULSE — «Где активность»: squarified treemap (ТЗ-284).
 *
 * 1:1-порт алгоритма из мокапа `Мокап-Страница-Карта-рынка.html` (ревизия 3):
 * shares → кап 12% (single-pass, излишек пропорционально «ниже капа») →
 * рекурсивный squarify с минимизацией худшего aspect ratio, ряд вдоль длинной
 * стороны, толщина rowSum/length, ресайз остатка через sc.
 *
 * Чистая функция — property-тесты в __tests__/squarify.test.ts.
 */

export interface TreemapItem {
  key: string;
  /** Доля площади ∝ turnover. */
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

/** areaList из мокапа: нормализация в доли (shares), сумма = 1. */
function areaList(items: TreemapItem[]): { key: string; v: number }[] {
  const total = items.reduce((s, i) => s + Math.max(0, i.value), 0);
  if (total <= 0) return items.map((i) => ({ key: i.key, v: 0 }));
  return items.map((i) => ({ key: i.key, v: Math.max(0, i.value) / total }));
}

/**
 * Кап 12% из мокапа (single-pass): всё выше CAP обрезается, излишек раздаётся
 * пропорционально элементам ниже CAP (Math.max(belowSum, 1e-9) — как в мокапе).
 */
export function capAreaShares(items: TreemapItem[]): TreemapItem[] {
  const shares = areaList(items);
  let excess = 0;
  let belowSum = 0;
  for (const q of shares) {
    if (q.v > MAX_AREA_SHARE) excess += q.v - MAX_AREA_SHARE;
    else belowSum += q.v;
  }
  return shares.map((q) => ({
    key: q.key,
    value: q.v > MAX_AREA_SHARE ? MAX_AREA_SHARE : q.v + excess * (q.v / Math.max(belowSum, 1e-9)),
  }));
}

interface AreaEntry {
  key: string;
  v: number; // площадь (px²)
}

/**
 * squarify из мокапа: ряд вдоль длинной стороны, худший aspect ratio
 * (worst = max(l²·max/s², s²/(l²·min))), ресайз остатка sc, рекурсия.
 */
function squarifyRecursive(entries: AreaEntry[], x: number, y: number, w: number, h: number, out: TreemapRect[]): void {
  if (!entries.length || w <= 0 || h <= 0) return;
  if (entries.length === 1) {
    out.push({ key: entries[0].key, x, y, w, h });
    return;
  }
  const alongW = w >= h;
  const length = alongW ? w : h;
  const worst = (row: AreaEntry[], sum: number): number => {
    const mx = Math.max(...row.map((q) => q.v));
    const mn = Math.min(...row.map((q) => q.v));
    const s2 = sum * sum;
    const l2 = length * length;
    return Math.max((l2 * mx) / s2, s2 / (l2 * mn));
  };
  let row: AreaEntry[] = [];
  let rowSum = 0;
  let i = 0;
  while (i < entries.length) {
    const cand = [...row, entries[i]];
    const candSum = rowSum + entries[i].v;
    if (!row.length || worst(cand, candSum) <= worst(row, rowSum) + 1e-9) {
      row = cand;
      rowSum = candSum;
      i += 1;
    } else {
      break;
    }
  }
  const rowLen = rowSum / length;
  let off = 0;
  for (const q of row) {
    const side = q.v / rowLen;
    out.push(alongW ? { key: q.key, x: x + off, y, w: side, h: rowLen } : { key: q.key, x, y: y + off, w: rowLen, h: side });
    off += side;
  }
  const rest = entries.slice(i).map((q) => ({ ...q }));
  const restSum = rest.reduce((s, q) => s + q.v, 0);
  const total = entries.reduce((s, q) => s + q.v, 0);
  const sc = restSum > 0 ? (total - rowSum) / restSum : 1;
  for (const q of rest) q.v *= sc;
  if (alongW) squarifyRecursive(rest, x, y + rowLen, w, h - rowLen, out);
  else squarifyRecursive(rest, x + rowLen, y, w - rowLen, h, out);
}

/**
 * Полная цепочка из мокапа: shares → (mobile: топ-24 с ренормализацией) →
 * кап 12% → площади px² → squarify.
 */
export function buildTreemap(
  items: TreemapItem[],
  x: number,
  y: number,
  w: number,
  h: number,
  opts: { mobileTop?: number } = {},
): TreemapRect[] {
  if (!items.length || w <= 0 || h <= 0) return [];
  let shares = areaList(items).sort((a, b) => b.v - a.v);
  // На узком экране полный набор вырождается в щели — топ-N по обороту (мокап: 24 при W<700).
  const top = opts.mobileTop ?? 0;
  if (top > 0 && shares.length > top) {
    shares = shares.slice(0, top);
    const s = shares.reduce((sum, q) => sum + q.v, 0);
    shares.forEach((q) => (q.v /= s));
  }
  let excess = 0;
  let belowSum = 0;
  for (const q of shares) {
    if (q.v > MAX_AREA_SHARE) excess += q.v - MAX_AREA_SHARE;
    else belowSum += q.v;
  }
  const capped = shares.map((q) => ({
    key: q.key,
    v: q.v > MAX_AREA_SHARE ? MAX_AREA_SHARE : q.v + excess * (q.v / Math.max(belowSum, 1e-9)),
  }));
  const out: TreemapRect[] = [];
  squarifyRecursive(capped.map((q) => ({ key: q.key, v: q.v * w * h })), x, y, w, h, out);
  return out;
}

/** Прямой squarify по долям (внешние тесты). */
export function squarify(items: TreemapItem[], x: number, y: number, w: number, h: number): TreemapRect[] {
  return buildTreemap(items, x, y, w, h);
}
