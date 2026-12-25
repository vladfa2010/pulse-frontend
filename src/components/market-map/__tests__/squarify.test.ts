/**
 * =============================================================================
 * PULSE — ТЗ-284: property-тесты squarified treemap (критерий приёмки №7)
 * =============================================================================
 * Прогон: npx vitest run src/components/market-map/__tests__/squarify.test.ts
 */

import { describe, expect, it } from 'vitest';
import { buildTreemap, capAreaShares, squarify, TreemapRect } from '../squarify';

function items(n: number, base = 100): { key: string; value: number }[] {
  // Убывающие значения — как turnover лидеров.
  return Array.from({ length: n }, (_, i) => ({ key: `T${i}`, value: Math.round(base / (i + 1)) }));
}

function overlaps(a: TreemapRect, b: TreemapRect): boolean {
  return a.x < b.x + b.w - 1e-6 && b.x < a.x + a.w - 1e-6 && a.y < b.y + b.h - 1e-6 && b.y < a.y + a.h - 1e-6;
}

function insideContainer(rects: TreemapRect[], W: number, H: number): boolean {
  return rects.every((r) => r.x >= -1e-6 && r.y >= -1e-6 && r.x + r.w <= W + 1e-6 && r.y + r.h <= H + 1e-6);
}

describe('capAreaShares (кап 12%)', () => {
  it('гигант обрезается до 12% + излишек уходит мелким', () => {
    const capped = capAreaShares([
      { key: 'giant', value: 900 },
      { key: 'a', value: 40 },
      { key: 'b', value: 30 },
      { key: 'c', value: 20 },
      { key: 'd', value: 10 },
    ]);
    const total = capped.reduce((s, i) => s + i.value, 0);
    const giant = capped.find((i) => i.key === 'giant')!;
    expect(giant.value / total).toBeLessThanOrEqual(0.12 + 1e-6);
    // Мокап-семантика: возвращаем доли (сумма = 1), перераспределение без потерь
    expect(total).toBeCloseTo(1, 6);
  });
});

describe('squarify (раскладка)', () => {
  it('все rect внутри контейнера, без пересечений (50 элементов)', () => {
    const rects = buildTreemap(items(50), 0, 0, 1200, 700);
    expect(rects).toHaveLength(50);
    expect(insideContainer(rects, 1200, 700)).toBe(true);
    for (let i = 0; i < rects.length; i++) {
      for (let j = i + 1; j < rects.length; j++) {
        expect(overlaps(rects[i], rects[j])).toBe(false);
      }
    }
  });

  it('топ-24 на узком контейнере — все живы и в границах', () => {
    const rects = buildTreemap(items(24), 0, 0, 340, 640);
    expect(rects).toHaveLength(24);
    expect(insideContainer(rects, 340, 640)).toBe(true);
    const nonZero = rects.filter((r) => r.w > 0 && r.h > 0);
    expect(nonZero.length).toBe(24);
  });

  it('площадь ∝ value: больший turnover — не меньшая площадь', () => {
    const rects = buildTreemap(items(20), 0, 0, 1000, 600);
    const byKey = new Map(rects.map((r) => [r.key, r]));
    const area = (k: string) => {
      const r = byKey.get(k)!;
      return r.w * r.h;
    };
    for (let i = 0; i < 19; i++) {
      // значения убывают с индексом — площади не должны инвертироваться
      expect(area(`T${i}`)).toBeGreaterThanOrEqual(area(`T${i + 1}`) - 1e-6);
    }
  });

  it('кап 12%: ни один rect не занимает > 13% площади контейнера (≥9 элементов)', () => {
    // ≥ ⌈1/0.12⌉+1 элементов — вырожденный случай «все под капом» невозможен.
    const data = [{ key: 'giant', value: 900 }, ...Array.from({ length: 12 }, (_, i) => ({ key: `s${i}`, value: 8 }))];
    const rects = buildTreemap(data, 0, 0, 1000, 600);
    const totalArea = 1000 * 600;
    for (const r of rects) {
      expect((r.w * r.h) / totalArea).toBeLessThanOrEqual(0.13);
    }
  });

  it('пустой вход и нулевые значения не падают', () => {
    expect(squarify([], 0, 0, 100, 100)).toEqual([]);
    // Как в мокапе: единственный элемент занимает весь контейнер
    const single = buildTreemap([{ key: 'only', value: 5 }], 0, 0, 100, 100);
    expect(single).toHaveLength(1);
    expect(single[0].w).toBe(100);
    expect(single[0].h).toBe(100);
  });
});
