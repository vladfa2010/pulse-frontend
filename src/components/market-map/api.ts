/**
 * PULSE — «Где активность»: клиент к /api/market-map (ТЗ-284).
 */

import { API_BASE, getToken } from '@/lib/api';

export interface LeaderMapRow {
  symbol: string;
  pct: number;
  last: number;
  change: number;
  turnover: number;
  volume: number;
  news24: number;
  /** Платформенное имя тега (user_defined_tags.tag_name) для /feed?tag=. */
  tag: string | null;
  /** ТЗ-285: symbol без суффикса '@<MIC>' (нормализация на бэкенде). */
  ticker: string;
}

export interface VolumeRow {
  symbol: string;
  ticker: string;
  name: string;
  volume: number;
  avg7d: number;
  dayRatio: number;
  hourVol: number;
  hourRatio: number;
  m15Vol: number;
  m15Ratio: number;
}

export interface VolumesResponse {
  day: VolumeRow[];
  hour: VolumeRow[];
  m15: VolumeRow[];
  updated_at: string | null;
}

export interface MonsterRow {
  symbol: string;
  side: 'bid' | 'ask';
  price: string;
  size: string;
  mult: number;
}

export interface BalanceRow {
  symbol: string;
  bidVol: number;
  askVol: number;
  bidPct: number;
  askPct: number;
}

async function get<T>(path: string, withAuth: boolean): Promise<T> {
  const res = await fetch(`${API_BASE}${path}`, {
    headers: withAuth && getToken() ? { Authorization: `Bearer ${getToken()}` } : {},
  });
  if (res.status === 403) throw Object.assign(new Error('forbidden'), { status: 403 });
  if (!res.ok) throw new Error(`market-map ${res.status}`);
  return (await res.json()) as T;
}

export const fetchLeaders = () =>
  get<{ rows: LeaderMapRow[]; updated_at: string | null }>('/market-map/leaders', false);

export const fetchVolumes = () => get<VolumesResponse>('/market-map/volumes', false);

export const fetchMonsters = () =>
  get<{ rows: MonsterRow[]; updated_at: string | null }>('/market-map/monsters', true);

export const fetchBalance = () =>
  get<{ rows: BalanceRow[]; updated_at: string | null }>('/market-map/monsters/balance', true);

/** «10:42 МСК» из ISO — фабрика шлёт UTC, МСК = UTC+3. */
export function fmtMsk(iso: string | null | undefined): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  const msk = new Date(d.getTime() + 3 * 3_600_000);
  const hh = String(msk.getUTCHours()).padStart(2, '0');
  const mm = String(msk.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} МСК`;
}

/** «238 млн» / «1,4 млрд» — короткий объём с запятой (>=1000 млн → млрд). */
export function fmtMln(v: number): string {
  if (!Number.isFinite(v)) return '—';
  if (Math.abs(v) >= 1000) {
    const r = Math.round((v / 1000) * 10) / 10;
    return String(r).replace('.', ',') + ' млрд';
  }
  // Мелкие значения — 2 знака (avg7d 0,45 млн), крупные — 1 (238,3 млн)
  const digits = Math.abs(v) < 10 ? 100 : 10;
  const r = Math.round(v * digits) / digits;
  return String(r).replace('.', ',') + ' млн';
}

/** «×4,2» — ratio с одним знаком (сырые значения фабрики бывают double-длинными). */
export function fmtRatio(v: number): string {
  if (!Number.isFinite(v)) return '—';
  return '×' + String(Math.round(v * 10) / 10).replace('.', ',');
}
