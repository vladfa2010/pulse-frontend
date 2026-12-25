/**
 * PULSE — «Где активность»: карта рынка (ТЗ-284, рендер тайлов 1:1 по мокапу).
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { buildTreemap, type TreemapRect } from './squarify';
import { fmtRatio } from './api';

export interface MapRow {
  symbol: string;
  pct: number;
  turnover: number;
  news24: number;
  tag: string | null;
}

interface MapTreemapProps {
  rows: MapRow[];
  /** symbol → max(day/hour/m15 ratio) для бейджа ×N. */
  hotRatios: Map<string, number>;
  /** null — без авторизации/без тегов: без ВАШ и без приглушения. */
  myTickers: Set<string> | null;
  emptyHint?: string;
  /** ТЗ-285: виджет главной — tmap 430px (мобайл 100vw/max 460 как на странице). */
  variant?: 'page' | 'widget';
}

/** fmtP из мокапа: знак +/− (U+2212), запятая, два знака. */
export function fmtPct(p: number): string {
  return (p > 0 ? '+' : '−') + Math.abs(p).toFixed(2).replace('.', ',') + '%';
}

function newsWord(n: number): string {
  const m = n % 10;
  const h = n % 100;
  if (m === 1 && h !== 11) return 'новость';
  if (m >= 2 && m <= 4 && (h < 12 || h > 14)) return 'новости';
  return 'новостей';
}

/** colorStyle из мокапа: стекло при |Δ|<0.35, градиент mint/red с k=min(|Δ|,10)/10. */
function colorStyle(p: number): { bg: string; border: string; glow: string } {
  const m = Math.abs(p);
  if (m < 0.35) {
    return {
      bg: 'linear-gradient(180deg, rgba(255,255,255,0.035) 0%, rgba(255,255,255,0.015) 100%)',
      border: 'rgba(255,255,255,0.10)',
      glow: 'inset 0 1px 0 rgba(255,255,255,0.08)',
    };
  }
  const rgb = p >= 0 ? '52,211,153' : '239,68,68';
  const k = Math.min(m, 10) / 10;
  const top = (0.24 + k * 0.18).toFixed(2);
  const bot = (0.08 + k * 0.1).toFixed(2);
  return {
    bg: `linear-gradient(180deg, rgba(${rgb},${top}) 0%, rgba(${rgb},${bot}) 100%)`,
    border: `rgba(${rgb},${(0.3 + k * 0.3).toFixed(2)})`,
    glow:
      m >= 3
        ? `0 4px 20px -4px rgba(${rgb},0.35), inset 0 1px 0 rgba(255,255,255,0.12), inset 0 -1px 0 rgba(${rgb},0.20)`
        : 'inset 0 1px 0 rgba(255,255,255,0.10)',
  };
}

const bare = (symbol: string): string => symbol.split('@')[0];

function Tile({
  rect,
  row,
  rv,
  mine,
  dim,
}: {
  rect: TreemapRect;
  row: MapRow;
  rv: number | null;
  mine: boolean;
  dim: boolean;
}) {
  const navigate = useNavigate();
  const w = Math.round(rect.w);
  const h = Math.round(rect.h);
  if (w < 6 || h < 6) return null;

  const showRv = rv !== null && w >= 60 && h >= 44;
  const cs = colorStyle(row.pct);
  const glow = mine
    ? 'inset 0 0 0 1px rgba(0,212,255,0.7), 0 0 14px rgba(0,212,255,0.25), inset 0 1px 0 rgba(255,255,255,0.12)'
    : cs.glow;
  const big = w >= 150 && h >= 96;
  const mid = w >= 92 && h >= 56;
  const lab = w >= 52 && h >= 30;
  const nwsOk = (th: number): boolean => h >= th && !(showRv && h < th + 14);

  const newsLine = (th: number) =>
    nwsOk(th) ? (
      row.news24 === 0 ? (
        <span className="nws zero" key="nws">
          <b>0</b> новостей
        </span>
      ) : (
        <span className="nws" key="nws">
          <b>{row.news24}</b> {newsWord(row.news24)}
        </span>
      )
    ) : null;

  let content: React.ReactNode = null;
  if (big) {
    content = (
      <>
        <span className="t" style={{ fontSize: 24 }}>{bare(row.symbol)}</span>
        <span className="p" style={{ fontSize: 16 }}>{fmtPct(row.pct)}</span>
        {newsLine(120)}
      </>
    );
  } else if (mid) {
    content = (
      <>
        <span className="t" style={{ fontSize: 13 }}>{bare(row.symbol)}</span>
        <span className="p" style={{ fontSize: 12.5 }}>{fmtPct(row.pct)}</span>
        {newsLine(72)}
      </>
    );
  } else if (lab) {
    content = (
      <>
        <span className="t">{bare(row.symbol)}</span>
        <span className="p">{fmtPct(row.pct)}</span>
        {newsLine(46)}
      </>
    );
  } else if (w >= 34 && h >= 20) {
    content = (
      <span className="t" style={{ fontSize: 8 }}>{bare(row.symbol)}</span>
    );
  }

  const className =
    'mm-tt' +
    (mine ? ' mine' : '') +
    (dim ? ' dim' : '') +
    (row.news24 === 0 ? ' nonews' : '');

  return (
    <div
      className={className}
      style={{
        left: Math.round(rect.x) + 1,
        top: Math.round(rect.y) + 1,
        width: w - 2,
        height: h - 2,
        background: cs.bg,
        borderColor: mine ? 'rgba(0,212,255,0.8)' : cs.border,
        boxShadow: glow,
        paddingBottom: showRv ? 13 : undefined,
      }}
      title={`${bare(row.symbol)} ${fmtPct(row.pct)} · оборот ${row.turnover} млн ₽ · новостей за сутки: ${row.news24}`}
      onClick={() => navigate(`/feed?tag=${encodeURIComponent(row.tag ?? bare(row.symbol))}`)}
    >
      {content}
      {mine && w >= 56 && h >= 40 ? <span className="tag">ВАШ</span> : null}
      {showRv ? (
        <span className={`rv${(rv as number) >= 3 ? ' hot' : ''}`}>{fmtRatio(rv as number)}</span>
      ) : null}
    </div>
  );
}

export default function MapTreemap({ rows, hotRatios, myTickers, emptyHint, variant = 'page' }: MapTreemapProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const w = el.clientWidth;
      const h = el.clientHeight;
      setSize((prev) => (prev.w === w && prev.h === h ? prev : { w, h }));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const isMobile = size.w > 0 && size.w < 700;

  const rects = useMemo(() => {
    if (!size.w || !size.h || rows.length === 0) return [];
    return buildTreemap(
      rows.map((r) => ({ key: r.symbol, value: Math.max(0, r.turnover) })),
      0,
      0,
      size.w,
      size.h,
      isMobile ? { mobileTop: 24 } : {},
    );
  }, [rows, size, isMobile]);

  const rowsBySymbol = useMemo(() => new Map(rows.map((r) => [r.symbol, r])), [rows]);
  const hasMine = myTickers !== null && myTickers.size > 0;

  return (
    <div className={variant === 'widget' ? 'mm-tmap mm-tmap--widget' : 'mm-tmap'} ref={ref}>
      {rows.length === 0 ? <div className="mm-tmap-empty">{emptyHint ?? 'Ожидаем данные фабрики…'}</div> : null}
      {rects.map((rect) => {
        const row = rowsBySymbol.get(rect.key);
        if (!row) return null;
        const mine = hasMine && myTickers.has(bare(row.symbol).toUpperCase());
        const rv = hotRatios.get(rect.key) ?? null;
        return <Tile key={rect.key} rect={rect} row={row} rv={rv} mine={mine} dim={hasMine && !mine} />;
      })}
    </div>
  );
}
