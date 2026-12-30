/**
 * =============================================================================
 * PULSE — ТЗ-267 v3: склейки и дубли реплик эфира — тесты критерия 10
 * =============================================================================
 *
 * Покрытие:
 *   - каскад: 4 ветки growing без двойного «Сюжет» (задача 1);
 *   - саммари: «Разбираю по порядку», «Первая:», «— N из них», «Ещё K сюжетов
 *     по вашим темам ждут в ленте», «Непрочитанного: N»; «тема/темам» ≤ 2 за
 *     шаг (задача 2);
 *   - MOOD: вечерняя и ночная строки без «вечер/ночь» (задача 4);
 *   - проценты: percentToWords (2.0/1.2/0.4/−0.75), котировки «плюс один и два
 *     процента», индекс «плюс ноль и четыре процента» (задача 6);
 *   - часы: «в 10 часов» / «в 14:30» (задача 8); тикеры: voiceName (задача 7);
 *   - сводка рынка: открывается «Сводка рынка…», клозер — следующая сводка,
 *     «саммари» ≤ 1 в блоке, text синхронизирован (задача 9);
 *   - бакеты: «настрой позитивный/негативный» (задача 10);
 *   - интро-фраза музыки (задача 5).
 */
import { describe, it, expect } from 'vitest'
import { percentToWords } from '@/lib/radio/plural'
import { buildGreeting } from '@/lib/radio/greeting'
import { MUSIC_INTRO_PHRASES } from '@/lib/radio/config'
import { buildSegments } from '@/lib/radio/scripts'
import { buildPersonalSummary, buildMarketSummary, buildQuotesSegments } from '@/lib/radio/summary'
import { buildCalendarSegments, nextEventLine, adaptCalendarToday } from '@/lib/radio/calendarAdapter'
import { buildIndexSegments } from '@/lib/radio/adapters/indexAdapter'
import { buildBucketStep } from '@/lib/radio/adapters/bucketsAdapter'
import type { RadioNewsItem, RadioQuote } from '@/types/radio'
import type { CalendarResponse } from '@/types/calendar'
import type { BucketPayload } from '@/types/news'

function item(overrides: Partial<RadioNewsItem> = {}): RadioNewsItem {
  return {
    id: 'n1',
    time: '2026-12-11T10:00:00.000Z',
    title: 'Заголовок',
    text: 'Текст новости',
    source: 'РБК',
    url: 'https://example.com',
    tags: [],
    score: 5,
    reprint: false,
    sources: ['РБК'],
    tagImpact: [],
    sentimentReasoning: '',
    clusterId: null,
    clusterSize: null,
    clusterPosition: null,
    clusterGrowing: null,
    ...overrides,
  }
}

function quote(overrides: Partial<RadioQuote> = {}): RadioQuote {
  return { symbol: 'SBER@MISX', name: 'Сбер', price: 3152.7, changePct: 1.4, currency: 'RUB', ...overrides }
}

function bucket(overrides: Partial<BucketPayload> = {}): BucketPayload {
  return {
    key: 'night',
    label: 'Ночь',
    range_start: '2026-12-11T00:00:00.000Z',
    range_end: '2026-12-11T06:00:00.000Z',
    count: 5,
    sentiment: { pos: 4, neg: 0 },
    viral_stories: 0,
    summary: 'Сводка',
    top_news: [],
    generated_at: '2026-12-11T06:05:00.000Z',
    ...overrides,
  }
}

// ─── Задача 1: каскад без двойного «Сюжет» ──────────────────────────────────

describe('ТЗ-267 задача 1: growing-каскад', () => {
  it('position 1, growing, extra=1', () => {
    const segs = buildSegments(item({ clusterSize: 2, clusterPosition: 1, clusterGrowing: true }), 'text', '')
    expect(segs[0].text).toContain('Сюжет развивается прямо сейчас — его подал ещё один источник.')
    expect(segs[0].text.match(/Сюжет/g)?.length).toBe(1)
  })

  it('position 1, growing, extra>1', () => {
    const segs = buildSegments(item({ clusterSize: 4, clusterPosition: 1, clusterGrowing: true }), 'text', '')
    expect(segs[0].text).toContain('Сюжет развивается прямо сейчас — его подали ещё 3 источника.')
    expect(segs[0].text.match(/Сюжет/g)?.length).toBe(1)
  })

  it('reprint, growing, extra=1', () => {
    const segs = buildSegments(item({ clusterSize: 2, clusterPosition: 2, sources: ['РБК'], clusterGrowing: true }), 'text', '')
    expect(segs[0].text).toContain('Сюжет развивается прямо сейчас — первым подал РБК, перепечатал ещё один источник.')
    expect(segs[0].text.match(/Сюжет/g)?.length).toBe(1)
  })

  it('reprint, growing, extra>1', () => {
    const segs = buildSegments(item({ clusterSize: 4, clusterPosition: 2, sources: ['РБК'], clusterGrowing: true }), 'text', '')
    expect(segs[0].text).toContain('Сюжет развивается прямо сейчас — первым подал РБК, перепечатали ещё 3 источника.')
    expect(segs[0].text.match(/Сюжет/g)?.length).toBe(1)
  })

  it('не-growing ветки без изменений (ТЗ-264)', () => {
    const segs = buildSegments(item({ clusterSize: 3, clusterPosition: 1 }), 'text', '')
    expect(segs[0].text).toContain('Сюжет подали ещё 2 источника.')
  })
})

// ─── Задача 2: персональное саммари ─────────────────────────────────────────

describe('ТЗ-267 задача 2: саммари без «тема-тема» и двойного «сюжетов»', () => {
  it('персональный режим: «из них», «Разбираю по порядку», «Первая:»', () => {
    const mine = item({ id: 'm1', tags: ['нефть'], score: 9 })
    const mine2 = item({ id: 'm2', tags: ['нефть'], score: 8, title: 'Вторая новость' })
    const other = item({ id: 'o1', tags: ['зерно'], score: 7 })
    const { segments } = buildPersonalSummary([other, mine, mine2], new Set(), [], 2, ['нефть'])
    const intro = segments[0].text
    expect(intro).toContain('— 2 из них.')
    expect(intro).toContain('Разбираю по порядку.')
    expect(intro).not.toContain('Начну с них')
    expect(segments[1].text.startsWith('Первая: ')).toBe(true)
    expect(segments.map((s) => s.text).join(' ')).not.toContain('Сначала ваша тема')
  })

  it('хвост: «Ещё K сюжетов по вашим темам ждут в ленте.»', () => {
    const feed = [
      item({ id: 'm1', tags: ['нефть'], score: 9 }),
      item({ id: 'm2', tags: ['нефть'], score: 8 }),
      item({ id: 'm3', tags: ['нефть'], score: 7 }),
    ]
    const { segments } = buildPersonalSummary(feed, new Set(), [], 2, ['нефть'])
    expect(segments.some((s) => s.text === 'Ещё 1 сюжетов по вашим темам ждут в ленте.')).toBe(true)
    expect(segments.map((s) => s.text).join(' ')).not.toContain('осталось ещё')
  })

  it('без интересов: «темы дня. Непрочитанного: N.»; «тема/темам» ≤ 2 за шаг', () => {
    const { segments } = buildPersonalSummary([item({ id: 'a' })], new Set(), [], 4, [])
    const all = segments.map((s) => s.text).join(' ')
    expect(segments[0].text).toContain('главные сюжеты и темы дня. Непрочитанного: 1.')
    expect(segments[0].text).not.toContain('Непрочитанных сюжетов')
    expect((all.match(/тема|темам/gi) ?? []).length).toBeLessThanOrEqual(2)
    // без двойного «сюжетов» подряд
    expect(all).not.toMatch(/сюжетов[^\wа-я]*сюжетов/i)
  })
})

// ─── Задача 4: MOOD + «В вашем списке» ──────────────────────────────────────

describe('ТЗ-267 задача 4: эхо через шаги', () => {
  it('вечерний MOOD-пул: новая строка, без «Вечерний эфир»', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) seen.add(buildGreeting(3, 3, new Date('2026-12-11T20:00:00')))
    const joined = [...seen].join(' | ')
    expect(joined).toContain('За день лента наполнилась — разберём по порядку.')
    expect(joined).not.toContain('Вечерний эфир: пока вы были заняты')
  })

  it('ночной MOOD-пул: новая строка, без «Ночной эфир»', () => {
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) seen.add(buildGreeting(3, 3, new Date('2026-12-11T02:00:00')))
    const joined = [...seen].join(' | ')
    expect(joined).toContain('Для тех, кто следит за рынками без пауз, эфир всегда открыт.')
    expect(joined).not.toContain('Ночной эфир — для тех')
  })

  it('котировки в саммари: «В вашем списке»', () => {
    const { segments } = buildPersonalSummary([item({ id: 'a' })], new Set(), [quote()], 4, ['нефть'])
    expect(segments.some((s) => s.text.startsWith('В вашем списке:'))).toBe(true)
  })
})

// ─── Задача 5: интро-фраза музыки ───────────────────────────────────────────

describe('ТЗ-267 задача 5: музыкальная интро-фраза', () => {
  it('«пауза/паузу» не эхом', () => {
    expect(MUSIC_INTRO_PHRASES).toContain('Эфир на паузе — заполним её треком.')
    expect([...MUSIC_INTRO_PHRASES].some((p) => p.includes('Заполним паузу'))).toBe(false)
  })
})

// ─── Задача 6: проценты по-радио ────────────────────────────────────────────

describe('ТЗ-267 задача 6: percentToWords', () => {
  it('2.0 → «два»; 1.2 → «один и два»; 0.4 → «ноль и четыре»; −0.75 → «минус ноль и восемь»', () => {
    expect(percentToWords(2.0)).toBe('два')
    expect(percentToWords(1.2)).toBe('один и два')
    expect(percentToWords(0.4)).toBe('ноль и четыре')
    expect(percentToWords(-0.75)).toBe('минус ноль и восемь')
  })

  it('котировки: «плюс один и два процента к закрытию вчерашнего дня»', () => {
    const segs = buildQuotesSegments([quote({ changePct: 1.2 }), quote({ changePct: -0.4 })])
    const all = segs.map((s) => s.text).join(' ')
    expect(all).toContain('плюс один и два процента к закрытию вчерашнего дня')
    expect(all).toContain('минус ноль и четыре процента к закрытию вчерашнего дня')
    expect(all).not.toContain('целых')
    expect(all).not.toContain('десят')
  })

  it('индекс: «плюс ноль и четыре процента»; целые — «плюс два процента»', () => {
    expect(buildIndexSegments({ value: 3200, changePct: 0.4 })[0].text).toBe(
      'Ситуация на рынках. Индекс Мосбиржи — 3200, плюс ноль и четыре процента.',
    )
    expect(buildIndexSegments({ value: 3200, changePct: 2.0 })[0].text).toBe(
      'Ситуация на рынках. Индекс Мосбиржи — 3200, плюс два процента.',
    )
    expect(buildIndexSegments({ value: 3200, changePct: -1.2 })[0].text).toBe(
      'Ситуация на рынках. Индекс Мосбиржи — 3200, минус один и два процента.',
    )
  })
})

// ─── Задачи 7/8: календарь голосом ──────────────────────────────────────────

describe('ТЗ-267 задачи 7/8: календарь — voiceName и ровные часы', () => {
  const calResponse = {
    server_date: '2026-12-11',
    days: [
      {
        date: '2026-12-11',
        groups: [
          { kind: 'Отчёт', title: 'Отчёт (до 10:00)', companies: [{ name: 'Сбер', ticker: 'SBER' }] },
          { kind: 'СД', title: 'Совет директоров 14:30', companies: [{ name: 'Лукойл', ticker: 'LKOH' }] },
        ],
      },
    ],
  } as unknown as CalendarResponse

  it('UI-title с тикером сохранён; voiceName — только имя компании', () => {
    const events = adaptCalendarToday(calResponse)
    expect(events[0].title).toBe('Сбер (SBER)')
    expect(events[0].voiceName).toBe('Сбер')
  })

  it('10:00 → «в 10 часов», 14:30 → «в 14:30»; голосом voiceName', () => {
    const events = adaptCalendarToday(calResponse)
    const segs = buildCalendarSegments(events)
    expect(segs.some((s) => s.text.startsWith('в 10 часов: Сбер, Отчёт.'))).toBe(true)
    expect(segs.some((s) => s.text.startsWith('в 14:30: Лукойл, СД.'))).toBe(true)
    expect(segs.map((s) => s.text).join(' ')).not.toContain('SBER')
  })

  it('nextEventLine: ровные часы и voiceName', () => {
    const events = adaptCalendarToday(calResponse)
    const line = nextEventLine(events, new Date('2026-12-11T09:00:00'))
    expect(line).toBe('Ближайшее в календаре — в 10 часов: Сбер.')
    const later = nextEventLine(events, new Date('2026-12-11T11:00:00'))
    expect(later).toBe('Ближайшее в календаре — в 14:30: Лукойл.')
  })
})

// ─── Задача 9: сводка рынка без металога ────────────────────────────────────

describe('ТЗ-267 задача 9: сводка рынка', () => {
  it('открывается «Сводка рынка…», клозер — следующая сводка, «саммари» ≤ 1', () => {
    const m = buildMarketSummary([item()], [], 10, 20, 2 * 3600_000)
    expect(m.segments[0].text).toBe('Сводка рынка. За период — 10 свежих новостей, повторы убрал.')
    const last = m.segments[m.segments.length - 1].text
    expect(last).toBe('Следующая сводка — примерно через 4 часа при текущем темпе ленты.')
    const allSegments = m.segments.map((s) => s.text).join(' ')
    expect((allSegments.match(/саммари/gi) ?? []).length).toBeLessThanOrEqual(1)
    // text для SummaryBar синхронизирован
    expect(m.text.startsWith('Сводка рынка. За период — 10 свежих новостей, повторы убрал.')).toBe(true)
    expect(m.text).toContain('Следующая сводка — примерно через 4 часа при текущем темпе ленты.')
    expect(m.text).not.toContain('Проанализировано')
    expect(m.text).not.toContain('закончено')
  })
})

// ─── Задача 10: «настрой позитивный» ────────────────────────────────────────

describe('ТЗ-267 задача 10: тон бакетов', () => {
  it('«настрой позитивный/негативный», не «тона»', () => {
    const step = buildBucketStep([
      bucket({ key: 'morning', count: 6, sentiment: { pos: 6, neg: 0 } }),
      bucket({ key: 'day', range_start: '2026-12-11T12:00:00.000Z', count: 6, sentiment: { pos: 0, neg: 6 } }),
    ])!
    const all = step.segments.map((s) => s.text).join(' ')
    expect(all).toContain('настрой позитивный')
    expect(all).toContain('настрой негативный')
    expect(all).not.toContain('тона ')
  })
})
