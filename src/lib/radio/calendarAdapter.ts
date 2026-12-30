/**
 * =============================================================================
 * PULSE — Радио: адаптер календаря (ТЗ-43, задача 2)
 * =============================================================================
 *
 * Из GET /api/calendar берём день date === server_date и разворачиваем группы
 * в плоский список событий. Время извлекается regex-ом из title группы
 * («…(до 17:00)», «…12:30…»); не извлеклось — событие без времени
 * (не выдумываем). Сортировка: с временем по возрастанию, без времени в конец.
 */
import type { CalendarResponse } from '@/types/calendar'
import type { RadioCalendarEvent, RadioSegment } from '@/types/radio'

// «17:00», «9.30», «до 17:00» — время в title; суммы вида «82.72₽» и «1 234,56» не время
const TIME_RE = /(?<![\d.,])(\d{1,2})[:.](\d{2})(?!\d|\s*(?:₽|руб))/gi

export function extractTime(title: string): string | null {
  for (const m of title.matchAll(TIME_RE)) {
    const hours = Number(m[1])
    const minutes = Number(m[2])
    if (hours <= 23 && minutes <= 59) return `${m[1].padStart(2, '0')}:${m[2]}`
  }
  return null
}

export function adaptCalendarToday(response: CalendarResponse): RadioCalendarEvent[] {
  const day = response.days?.find((d) => d.date === response.server_date)
  if (!day) return []

  const events: RadioCalendarEvent[] = []
  for (const group of day.groups ?? []) {
    const time = extractTime(group.title)
    for (const company of group.companies ?? []) {
      events.push({
        time,
        // UI: с тикером; голос: voiceName = только company.name (ТЗ-267 задача 7)
        title: `${company.name} (${company.ticker})`,
        voiceName: company.name,
        kind: group.kind,
      })
    }
  }

  return events.sort((a, b) => {
    if (a.time === b.time) return 0
    if (a.time === null) return 1
    if (b.time === null) return -1
    return a.time.localeCompare(b.time)
  })
}

/* ---------- голосовые строки календаря (ТЗ-44; в прототипе — lib/calendar.ts) ---------- */

/** ТЗ-267 задача 8: ровные часы для голоса — минуты «00» → «в 10 часов»,
 *  иначе как есть («в 14:30»). ТЗ-267 задача 7: голосом voiceName (без тикера). */
function voiceTime(time: string): string {
  const [hh, mm] = time.split(':')
  if (mm === '00') return `в ${Number(hh)} часов`
  return `в ${time}`
}

/** «Что сегодня»: зачитать повестку дня */
export function buildCalendarSegments(events: RadioCalendarEvent[]): RadioSegment[] {
  if (events.length === 0) {
    // ТЗ-256 задача 12: пустой календарь проговаривается, а не молчит
    return [{ role: 'single', text: 'Сегодня событий в вашем календаре нет.' }]
  }
  const segs: RadioSegment[] = [
    { role: 'single', text: `Повестка дня. Событий на сегодня: ${events.length}.` },
  ]
  for (const e of events.slice(0, 8)) {
    const when = e.time ? voiceTime(e.time) : 'в течение дня'
    segs.push({ role: 'single', text: `${when}: ${e.voiceName ?? e.title}, ${e.kind}.` })
  }
  if (events.length > 8) {
    segs.push({ role: 'single', text: `И ещё ${events.length - 8} событий — полный список в календаре.` })
  }
  return segs
}

/** ближайшее по времени событие — строка для приветствия эфира */
export function nextEventLine(events: RadioCalendarEvent[], d = new Date()): string {
  const nowHHMM = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  const upcoming = events.filter((e) => e.time !== null && e.time >= nowHHMM)
  if (upcoming.length === 0) return ''
  const next = upcoming[0]
  return `Ближайшее в календаре — ${voiceTime(next.time!)}: ${next.voiceName ?? next.title}.`
}
