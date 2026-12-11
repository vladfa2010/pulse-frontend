/**
 * =============================================================================
 * PULSE — Чистые хелперы виджета «Неделя сверху» (ТЗ-198)
 * =============================================================================
 */

import type { WeeklyMood } from '@/lib/reportsApi'

export interface WeekWidgetTag {
  tag_id: string
  name: string
  type: string
  current: number
  prev: number
}

/** Строго по убыванию current (tie — prev, затем алфавит). */
export function sortActiveTags<T extends { current: number; prev: number; name: string }>(tags: T[]): T[] {
  return [...tags].sort((a, b) =>
    b.current - a.current || b.prev - a.prev || a.name.localeCompare(b.name),
  )
}

/**
 * Триггерная строка (до 2 аномалий). Пороги разведены по масштабам (ТЗ-198):
 *  - user (десятки): |Δ| ≥ 5 ИЛИ (prev > 0 И cur/prev ≥ 1.4); prev = 0 → cur ≥ 10;
 *  - guest (сотни): prev > 0 И |Δ|/prev ≥ 0.15; prev = 0 → cur ≥ 100.
 * Выбор топ-2 по нормированному скору |Δ| / max(1, prev).
 */
export function buildWeekTriggers(tags: WeekWidgetTag[], isGuest: boolean): string[] {
  const scored: { text: string; score: number; absDelta: number }[] = []
  for (const t of tags) {
    const delta = t.current - t.prev
    const absDelta = Math.abs(delta)
    let isAnomaly = false
    if (t.prev === 0) {
      // При нулевой базе рост с 0 до 5–9 — шум, аномалия только от порога (ТЗ-198)
      isAnomaly = isGuest ? t.current >= 100 : t.current >= 10
    } else if (isGuest) {
      isAnomaly = absDelta / t.prev >= 0.15
    } else {
      isAnomaly = absDelta >= 5 || t.current / t.prev >= 1.4
    }
    if (!isAnomaly || delta === 0) continue
    const mark = delta > 0 ? `▲${delta}` : `▼${absDelta}`
    scored.push({
      text: `${t.name}: ${mark} к прошлой неделе`,
      score: absDelta / Math.max(1, t.prev),
      absDelta,
    })
  }
  return scored
    .sort((a, b) => b.score - a.score || b.absDelta - a.absDelta)
    .slice(0, 2)
    .map((s) => s.text)
}

export const WEEK_DAY_LETTERS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'] as const

/** Индекс дня недели (0=Пн … 6=Вс) для ISO-даты YYYY-MM-DD. */
export function weekdayIndex(isoDate: string): number {
  const dow = new Date(`${isoDate}T12:00:00.000Z`).getUTCDay()
  return dow === 0 ? 6 : dow - 1
}

/** Ступенчатая SVG-кривая (step-after) настроения: path + точки переломов. */
export function buildMoodSvg(mood: WeeklyMood, weekStartIso: string, width = 1000, height = 58) {
  const t0 = new Date(`${weekStartIso}T00:00:00.000+03:00`).getTime()
  const t1 = t0 + 7 * 24 * 60 * 60 * 1000
  const pts = mood.points.map((p) => {
    const ms = new Date(p.t).getTime()
    const f = Math.min(1, Math.max(0, (ms - t0) / (t1 - t0)))
    return { x: f * width, cum: p.cum }
  })
  // Цвет точки — по знаку шага (сравниваем с предыдущей точкой серии)
  const dots = mood.points.map((p, i) => {
    const prevCum = i === 0 ? 0 : mood.points[i - 1].cum
    return { x: pts[i].x, cum: p.cum, delta: p.cum - prevCum }
  })
  const maxAbs = Math.max(2, ...mood.points.map((p) => Math.abs(p.cum)))
  const y = (v: number) => height / 2 - (v / maxAbs) * (height / 2 - 5)
  let d = `M 0 ${y(0)}`
  let prev = 0
  for (const p of pts) {
    d += ` L ${p.x.toFixed(1)} ${y(prev).toFixed(1)} L ${p.x.toFixed(1)} ${y(p.cum).toFixed(1)}`
    prev = p.cum
  }
  return {
    path: d,
    zeroY: y(0),
    dots,
    y,
    width,
    height,
    finalX: pts.length > 0 ? pts[pts.length - 1].x : width,
    finalY: y(mood.final),
  }
}
