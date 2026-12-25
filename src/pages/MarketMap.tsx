/**
 * PULSE — Страница «Где активность» (ТЗ-284, роут /market-map).
 *
 * Левая колонка — «Карта рынка» (leaders, squarified treemap 1:1 по мокапу),
 * правая — «Монстры стакана» (гейт l2monsters, пейволл) и «Объёмные аномалии».
 * Клик по тайлу → /feed?tag=<TICKER>. Виджет главной — отдельное ТЗ, не трогаем.
 */

import { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '@/lib/api';
import { useAuth } from '@/hooks/useAuth';
import MapTreemap, { type MapRow } from '@/components/market-map/MapTreemap';
import MonstersPanel from '@/components/market-map/MonstersPanel';
import VolumePanel from '@/components/market-map/VolumePanel';
import { fetchLeaders, fetchMonsters, fetchVolumes, fmtMsk, type LeaderMapRow, type VolumesResponse } from '@/components/market-map/api';
import '@/components/market-map/market-map.css';

const LEADERS_POLL_MS = 60_000;

function fmtDateLine(): string {
  const d = new Date();
  return d.toLocaleDateString('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' });
}

export default function MarketMap() {
  const navigate = useNavigate();
  const { isLoggedIn } = useAuth();
  const [rows, setRows] = useState<LeaderMapRow[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const updatedAtRef = useRef<string | null>(null);
  const [volumes, setVolumes] = useState<VolumesResponse>({ day: [], hour: [], m15: [], updated_at: null });
  const [myTickers, setMyTickers] = useState<Set<string> | null>(null);
  const [canViewMonsters, setCanViewMonsters] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const tick = async () => {
      try {
        const [l, v] = await Promise.all([fetchLeaders(), fetchVolumes().catch(() => null)]);
        if (cancelled) return;
        // Мемо по updated_at: replace на фабрике раз в 10 мин — не дергаем стейт,
        // если данные те же (иначе treemap на ~1000 нод пересчитывается впустую).
        setRows((prev) => (l.updated_at && l.updated_at === updatedAtRef.current ? prev : l.rows));
        if (l.updated_at !== updatedAtRef.current) {
          updatedAtRef.current = l.updated_at;
          setUpdatedAt(l.updated_at);
        }
        if (v) setVolumes((prev) => (v.updated_at && v.updated_at === prev.updated_at ? prev : v));
      } catch {
        /* сеть — оставляем последнее состояние */
      }
    };
    tick();
    const t = setInterval(tick, LEADERS_POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  // «Мои» тикеры — теги пользователя (как в NewsFeed).
  useEffect(() => {
    if (!isLoggedIn) {
      setMyTickers(null);
      return;
    }
    api
      .get('/user/tags')
      .then((data: any) => {
        // ТЗ-284 (аудит): матчим тайлы по tag_name И по enriched ticker —
        // иначе кириллические теги («Газпром») не подсвечивают GAZP@MISX.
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

  // Гейт монстров: пробуем запрос — 403 → пейволл, 200 → показываем.
  useEffect(() => {
    let cancelled = false;
    fetchMonsters()
      .then(() => {
        if (!cancelled) setCanViewMonsters(true);
      })
      .catch(() => {
        if (!cancelled) setCanViewMonsters(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // symbol → max(day/hour/m15 ratio) для бейджа ×N.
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

  return (
    <div className="market-map">
      <div className="mm-page">
        <div className="mm-feed-head">
          <h1>Где активность</h1>
          <span className="mm-date">{fmtDateLine()}</span>
        </div>
        <div className="mm-feed-sub">MOEX · leaders + level2monsters + volumeDay/Hour/15m · ваши тикеры — на циане</div>

        <div className="mm-layout">
          <div>
            <div className="mm-panel">
              <div className="mm-p-head">
                <h3>Карта рынка</h3>
                <span className="mm-live">LIVE</span>
                <span className="mm-upd">{fmtMsk(updatedAt)}</span>
              </div>
              <MapTreemap rows={mapRows} hotRatios={hotRatios} myTickers={myTickers} />
              <div className="mm-legend">
                <span>−10%</span>
                <div className="bar" />
                <span>+10%</span>
              </div>
              <div className="mm-w-foot">
                <span>размер = оборот · цвет = Δ% · циан = ваши · ×N = объём к среднему за 7 дн · пунктир = без новостей</span>
                <button className="mm-link-btn" onClick={() => navigate('/feed')}>В ленту →</button>
              </div>
            </div>
          </div>
          <div>
            <MonstersPanel canView={canViewMonsters} />
            <VolumePanel leaders={rows} volumes={volumes} />
          </div>
        </div>
      </div>
    </div>
  );
}
