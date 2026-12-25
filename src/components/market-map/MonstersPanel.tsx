/**
 * PULSE — «Где активность»: панель «Монстры стакана» (ТЗ-284, 1:1 по мокапу).
 * Гейт l2monsters: 403 у анонима и free — единый пейволл-оверлей (без сценария «войди»).
 */

import { useEffect, useState } from 'react';
import { Lock } from 'lucide-react';
import { useNavigate } from 'react-router';
import { fetchBalance, fetchMonsters, fmtMln, type BalanceRow, type MonsterRow } from './api';

const POLL_MS = 15_000;

function MonsterRows({ rows, updatedAt }: { rows: MonsterRow[]; updatedAt: string | null }) {
  // Время строки — время снапшота потока (пер-строкового таймстемпа фабрика не шлёт).
  const tm = updatedAt ? updatedAt.slice(11, 19) : '--:--:--';
  const ordered = rows.slice(0, 8);
  return (
    <>
      {ordered.map((m) => {
        const price = Number(m.price);
        const size = Number(m.size ?? '0');
        const vol = Number.isFinite(price) && Number.isFinite(size) ? (price * size) / 1e6 : NaN;
        return (
          <div className="mm-mrow" key={`${m.symbol}:${m.side}:${m.price}`}>
            <span className="tm">{tm}</span>
            <span className="tk">{m.symbol.split('@')[0]}</span>
            <span className={`side ${m.side}`}>{m.side === 'bid' ? 'BID' : 'ASK'}</span>
            <span className="vol">{Number.isFinite(vol) ? fmtMln(vol) : '—'}</span>
            <span className="dist">×{String(m.mult).replace('.', ',')}</span>
          </div>
        );
      })}
      {ordered.length === 0 ? <div className="mm-empty">Ожидаем данные фабрики…</div> : null}
    </>
  );
}

function BalanceBars({ rows }: { rows: BalanceRow[] }) {
  if (rows.length === 0) return null; // без строк заголовок секции не рендерим (аудит N3)
  return (
    <div className="mm-balance">
      <div className="mm-sec-lbl" style={{ marginTop: 6 }}>Баланс bid/ask по объёму, 5 мин</div>
      {rows.map((b) => (
        <div className="brow" key={b.symbol}>
          <span className="bt">{b.symbol.split('@')[0]}</span>
          <div className="mm-bbalance">
            <i style={{ width: `${b.bidPct}%` }} />
          </div>
          <span className="bnum">{b.bidPct}/{b.askPct}</span>
        </div>
      ))}
    </div>
  );
}

export default function MonstersPanel({ canView }: { canView: boolean }) {
  const navigate = useNavigate();
  const [rows, setRows] = useState<MonsterRow[]>([]);
  const [balance, setBalance] = useState<BalanceRow[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);

  useEffect(() => {
    if (!canView) return;
    let cancelled = false;
    const tick = async () => {
      try {
        const [m, b] = await Promise.all([fetchMonsters(), fetchBalance()]);
        if (cancelled) return;
        setRows(m.rows as MonsterRow[]);
        setUpdatedAt(m.updated_at);
        setBalance(b.rows as BalanceRow[]);
      } catch {
        /* gate/сеть — оставляем последнее состояние */
      }
    };
    tick();
    const t = setInterval(tick, POLL_MS);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, [canView]);

  const content = (
    <>
      <MonsterRows rows={rows} updatedAt={updatedAt} />
      <BalanceBars rows={balance} />
    </>
  );

  return (
    <div className="mm-panel" id="monsters-panel">
      <div className="mm-p-head">
        <h3>Монстры стакана</h3>
        <span className="mm-live">LIVE</span>
        <span className="mm-upd">live-delta</span>
      </div>
      <div className="mm-p-sub">крупные заявки в стакане · add / update / remove</div>
      {canView ? (
        content
      ) : (
        <div className="mm-locked mm-locked--paywall">
          <div className="lock-content">{content}</div>
          <div className="mm-lock-overlay lock-overlay">
            <div className="lk-ic"><Lock size={15} /></div>
            <div className="lk-t">Монстры стакана — «Премиум» и «Клуб»</div>
            <div className="lk-s">Живой поток крупных заявок и баланс bid/ask по объёму</div>
            <button className="lk-btn" onClick={() => navigate('/pricing')}>Подключить тариф</button>
          </div>
        </div>
      )}
    </div>
  );
}
