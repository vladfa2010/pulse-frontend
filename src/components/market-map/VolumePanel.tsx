/**
 * PULSE — «Где активность»: панель «Объёмные аномалии» (ТЗ-284, 1:1 по мокапу).
 * Три секции volumeDay/Hour/15m + «Движение без новостей» (наш сигнал на фронте).
 */

import { useEffect, useState } from 'react';
import { fmtMln, fetchVolumes, type LeaderMapRow, type VolumeRow, type VolumesResponse } from './api';
import { fmtPct } from './MapTreemap';

const POLL_MS = 60_000;
const TOP_PER_SECTION = 5;

const bare = (s: string): string => s.split('@')[0];

function SigRow({ st, ss, sv }: { st: string; ss: string; sv: string }) {
  return (
    <div className="mm-sig">
      <span className="st">{st}</span>
      <span className="ss">{ss}</span>
      <span className="sv">{sv}</span>
    </div>
  );
}

function Section({ title, rows, kind }: { title: string; rows: VolumeRow[]; kind: 'day' | 'hour' | 'm15' }) {
  const sorted = rows
    .slice()
    .sort((a, b) => {
      const ra = kind === 'day' ? a.dayRatio : kind === 'hour' ? a.hourRatio : a.m15Ratio;
      const rb = kind === 'day' ? b.dayRatio : kind === 'hour' ? b.hourRatio : b.m15Ratio;
      return rb - ra;
    })
    .slice(0, TOP_PER_SECTION);
  return (
    <>
      <div className="mm-sec-lbl">{title}</div>
      {sorted.map((r) => {
        const ratio = kind === 'day' ? r.dayRatio : kind === 'hour' ? r.hourRatio : r.m15Ratio;
        const vol = kind === 'day' ? r.volume : kind === 'hour' ? r.hourVol : r.m15Vol;
        const base = kind === 'hour' ? 'за час' : kind === 'm15' ? 'за 15 мин' : 'объём';
        const usual = kind === 'hour' ? 'обычно' : 'avg7d';
        return (
          <SigRow
            key={r.symbol + kind}
            st={bare(r.symbol)}
            ss={`${base} ${fmtMln(vol)} · ${usual} ${fmtMln(r.avg7d)}`}
            sv={`×${String(ratio).replace('.', ',')}`}
          />
        );
      })}
      {sorted.length === 0 ? <SigRow st="" ss="Ожидаем данные фабрики…" sv="" /> : null}
    </>
  );
}

export default function VolumePanel({ leaders, updatedAt }: { leaders: LeaderMapRow[]; updatedAt: string | null }) {
  const [volumes, setVolumes] = useState<VolumesResponse>({ day: [], hour: [], m15: [], updated_at: null });

  useEffect(() => {
    let cancelled = false;
    const tick = () => {
      fetchVolumes()
        .then((d) => {
          if (!cancelled) setVolumes(d);
        })
        .catch(() => {});
    };
    tick();
    const t = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  // Движение без новостей: |Δ%| ≥ 0.8 и news24 = 0 (сигнал фронта по ТЗ-284).
  const noNews = leaders
    .filter((r) => Math.abs(r.pct) >= 0.8 && r.news24 === 0)
    .sort((a, b) => Math.abs(b.pct) - Math.abs(a.pct))
    .slice(0, 5);

  return (
    <div className="mm-panel">
      <div className="mm-p-head">
        <h3>Объёмные аномалии</h3>
        <span className="mm-live">LIVE</span>
        <span className="mm-upd">{updatedAt ?? ''}</span>
      </div>
      <div className="mm-p-sub">потоки volumeDay / volumeHour / volume15m · порог ×2,0 к среднему за 7 дн</div>
      <Section title="День · volumeDay" rows={volumes.day} kind="day" />
      <Section title="Час · volumeHour" rows={volumes.hour} kind="hour" />
      <Section title="15 минут · volume15m" rows={volumes.m15} kind="m15" />
      <div className="mm-sec-lbl">Движение без новостей</div>
      {noNews.map((r) => (
        <div className="mm-sig" key={r.symbol}>
          <span className="st">{bare(r.symbol)}</span>
          <span className="ss">{fmtPct(r.pct)} · повода в ленте нет</span>
          <span className="sv" style={{ color: 'var(--mm-amber)' }}>0 нов.</span>
        </div>
      ))}
      {noNews.length === 0 ? <SigRow st="" ss="Сейчас таких нет" sv="" /> : null}
    </div>
  );
}
