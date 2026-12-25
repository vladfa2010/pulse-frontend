// @vitest-environment jsdom
import { describe, expect, it, beforeAll } from 'vitest';

beforeAll(() => {
  // jsdom не имеет ResizeObserver — минимальный стаб для MapTreemap
  (globalThis as any).ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
  // clientWidth/clientHeight = 0 в jsdom — даём размеры для treemap
  Object.defineProperty(HTMLElement.prototype, 'clientWidth', { configurable: true, get() { return 900 } });
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { configurable: true, get() { return 430 } });
});
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { widgetFooterLine } from '../MarketMapWidget';
import MapTreemap, { type MapRow } from '@/components/market-map/MapTreemap';

const rows: MapRow[] = [
  { symbol: 'SBER@MISX', pct: 1.2, turnover: 5000, news24: 3, tag: 'сбер' },
  { symbol: 'GAZP@MISX', pct: -0.8, turnover: 3000, news24: 0, tag: null },
  { symbol: 'LKOH@MISX', pct: 0.4, turnover: 2000, news24: 1, tag: null },
];

function renderMap(myTickers: Set<string> | null) {
  return render(
    <MemoryRouter>
      <div style={{ width: 900, height: 430 }}>
        <MapTreemap rows={rows} hotRatios={new Map()} myTickers={myTickers} variant="widget" />
      </div>
    </MemoryRouter>,
  );
}

describe('ТЗ-285: сценарии футера', () => {
  it('B (гость/без тегов): служебная строка MOEX', () => {
    expect(widgetFooterLine([], false)).toBe('MOEX · топ по обороту · snapshot + replace / 10 мин');
  });
  it('A (с тегами, все в leaders): пустая строка', () => {
    expect(widgetFooterLine([], true)).toBe('');
  });
  it('C: перечисление до 3 тикеров', () => {
    expect(widgetFooterLine(['FIVE', 'TCSG'], true)).toBe('размер = оборот · нет в leaders: FIVE, TCSG');
  });
  it('C: свыше 3 — «и ещё N»', () => {
    expect(widgetFooterLine(['FIVE', 'TCSG', 'A', 'B', 'C'], true)).toContain('и ещё 2');
  });
});

describe('ТЗ-285: сценарии карты (ВАШ/приглушение)', () => {
  it('A: свой тикер — рамка ВАШ, чужие приглушены', () => {
    const { container } = renderMap(new Set(['SBER']));
    const mine = container.querySelector('.mm-tt .tag');
    expect(mine?.textContent).toBe('ВАШ');
    const dimmed = container.querySelectorAll('.mm-tt.dim').length;
    expect(dimmed).toBeGreaterThan(0);
    // подписи без @MISX
    expect(screen.getByText('SBER')).toBeTruthy();
    expect(screen.queryByText(/@MISX/)).toBeNull();
  });
  it('B: без тегов — без ВАШ и без приглушения', () => {
    const { container } = renderMap(null);
    expect(container.querySelector('.mm-tt .tag')).toBeNull();
    expect(container.querySelectorAll('.mm-tt.dim').length).toBe(0);
  });
});
