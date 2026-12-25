/**
 * PULSE — Виджет «Карта рынка» на главной (ТЗ-285).
 *
 * Компактный вход в страницу «Где активность» (/market-map): те же данные
 * /api/market-map/leaders + /api/market-map/volumes, тайлы и squarify —
 * общий модуль src/components/market-map (дублирования алгоритма нет).
 *
 * Сценарии (один виджет, состояния по пропсам/данным — НЕ переключатель):
 *   A — авторизован с тегами: свои тикеры на циане («ВАШ»), чужие приглушены;
 *   B — гость / без тегов: чистая карта;
 *   C — часть своих тикеров нет в leaders: футер «нет в leaders: FIVE, TCSG».
 *
 * Поллинг 60 с только пока виджет в viewport (IntersectionObserver); LazyRender
 * снаружи решает маунт. Ошибка API — молчаливая деградация (блок скрывается,
 * console.warn); пустой leaders без кэша — заглушка вместо карты.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';
import MapTreemap, { type MapRow } from '@/components/market-map/MapTreemap';
import { fetchLeaders, fetchVolumes, fmtMsk, type LeaderMapRow, type VolumesResponse } from '@/components/market-map/api';
import '@/components/market-map/market-map.css';

const POLL_MS = 60_000;
const MISSING_SHOWN = 3;

/** Чистый хелпер футера (сценарии B/C) — покрывается тестами без сети. */
export function widgetFooterLine(missingMine: string[], hasMine: boolean): string {
  if (missingMine.length === 0) {
    return hasMine ? '' : 'MOEX · топ по обороту · snapshot + replace / 10 мин';
  }
  const shown = missingMine.slice(0, MISSING_SHOWN).join(', ');
  const more = missingMine.length > MISSING_SHOWN ? ` и ещё ${missingMine.length - MISSING_SHOWN}` : '';
  return `размер = оборот · нет в leaders: ${shown}${more}`;
}

type Phase = 'loading' | 'ready' | 'empty' | 'error';

export default function MarketMapWidget() {
  const navigate = useNavigate();
  const { isLoggedIn } = useAuth();
  const rootRef = useRef<HTMLDivElement>(null);
  const [phase, setPhase] = useState<Phase>('loading');
  const [rows, setRows] = useState<LeaderMapRow[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [volumes, setVolumes] = useState<VolumesResponse>({ day: [], hour: [], m15: [], updated_at: null });
  const [myTickers, setMyTickers] = useState<Set<string> | null>(null);
  const stateRef = useRef({ visible: false, timer: null as ReturnType<typeof setInterval> | null });

  // Теги пользователя (только авторизован; матч по tag_name И enriched ticker).
  useEffect(() => {
    if (!isLoggedIn) {
      setMyTickers(null);
      return;
    }
    api
      .get('/user/tags')
      .then((data: any) => {
        const names = new Set<string>();
        for (const t of data.tags || []) {
          if (t.tag_name) names.add(String(t.tag_name).toUpperCase());
          if (t.ticker) names.add(String(t.ticker).toUpperCase());
          if (t.tag_id) names.add(String(t.tag_id).toUpperCase());
        }
        setMyTickers(names);
      })
      .catch(() => setMyTickers(new Set()));
  }, [isLoggedIn]);

  // Поллинг под IntersectionObserver: вне viewport — ни одного запроса.
  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const tick = async () => {
      try {
        const [l, v] = await Promise.all([fetchLeaders(), fetchVolumes().catch(() => null)]);
        // Пустой leaders при живом предыдущем — держим последний снапшот (ТЗ-285 Задача 3)
        setRows((prev) => (l.rows.length > 0 ? l.rows : prev));
        setUpdatedAt(l.updated_at ?? null);
        if (v) setVolumes((prev) => (v.updated_at && v.updated_at === prev.updated_at ? prev : v));
        setPhase((prev) => (l.rows.length > 0 || prev === 'ready' ? 'ready' : prev === 'loading' ? 'empty' : prev));
      } catch (err: any) {
        console.warn('[MarketMapWidget] poll failed:', err?.message);
        setPhase((prev) => {
          if (prev === 'loading' || prev === 'empty') return 'error';
          return prev; // при живых данных молча держим последний снапшот
        });
      }
    };

    const start = () => {
      if (stateRef.current.timer) return;
      void tick();
      stateRef.current.timer = setInterval(tick, POLL_MS);
    };
    const stop = () => {
      if (stateRef.current.timer) {
        clearInterval(stateRef.current.timer);
        stateRef.current.timer = null;
      }
    };

    const io = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          stateRef.current.visible = entry.isIntersecting;
          if (entry.isIntersecting) start();
          else stop();
        }
      },
      { threshold: 0.1 },
    );
    io.observe(el);
    return () => {
      io.disconnect();
      stop();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const hotRatios = useMemo(() => {
    const m = new Map<string, number>();
    const put = (symbol: string, ratio: number) => {
      const prev = m.get(symbol);
      if (prev === undefined || ratio > prev) m.set(symbol, ratio);
    };
    for (const r of volumes.day) put(r.symbol, r.dayRatio);
    for (const r of volumes.hour) put(r.symbol, r.hourRatio);
    for (const r of volumes.m15) put(r.symbol, r.m15Ratio);
    return m;
  }, [volumes]);

  const mapRows: MapRow[] = useMemo(
    () => rows.map((r) => ({ symbol: r.symbol, pct: r.pct, turnover: r.turnover, news24: r.news24, tag: r.tag ?? null })),
    [rows],
  );

  // Сценарий C: свои тикеры, которых нет в leaders (по нормализованному ticker).
  const missingMine = useMemo(() => {
    if (!myTickers || myTickers.size === 0 || rows.length === 0) return [];
    const leaderTickers = new Set(rows.map((r) => (r.ticker || r.symbol.split('@')[0]).toUpperCase()));
    return [...myTickers].filter((t) => !leaderTickers.has(t));
  }, [myTickers, rows]);

  const hasMine = myTickers !== null && myTickers.size > 0;
  const footerLeft = useMemo(() => widgetFooterLine(missingMine, hasMine), [missingMine, hasMine]);

  // ТЗ-285 Задача 3: ошибка API до первых данных — блок скрываем целиком.
  if (phase === 'error') return null;
  // Пусто и данных никогда не было — компактная заглушка вместо карты.
  if (phase === 'empty') {
    return (
      <div className="mm-panel" ref={rootRef}>
        <div className="mm-p-head">
          <h3>Карта рынка</h3>
          <span className="mm-upd">{fmtMsk(updatedAt)}</span>
        </div>
        <div className="mm-widget-fallback">Рыночные данные временно недоступны</div>
        <div className="mm-w-foot">
          <span />
          <button className="mm-link-btn" onClick={() => navigate('/market-map')}>Весь рынок →</button>
        </div>
      </div>
    );
  }

  return (
    <div className="mm-panel" ref={rootRef}>
      <div className="mm-p-head">
        <h3>Карта рынка</h3>
        <span className="mm-live">LIVE</span>
        <span className="mm-upd">{fmtMsk(updatedAt)}</span>
      </div>
      {phase === 'loading' ? (
        <div className="mm-skeleton" style={{ height: 430 }} />
      ) : (
        <>
          <MapTreemap rows={mapRows} hotRatios={hotRatios} myTickers={myTickers} variant="widget" />
          <div className="mm-legend">
            <span>−10%</span>
            <div className="bar" />
            <span>+10%</span>
          </div>
        </>
      )}
      <div className="mm-w-foot">
        <span>{footerLeft}</span>
        <button className="mm-link-btn" onClick={() => navigate('/market-map')}>Весь рынок →</button>
      </div>
    </div>
  );
}
