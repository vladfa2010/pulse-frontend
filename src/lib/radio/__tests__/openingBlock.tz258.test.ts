/**
 * =============================================================================
 * PULSE — ТЗ-258: чистая сборка стартового блока эфира (openingBlock.ts)
 * =============================================================================
 *
 * Прогон: npx vitest run src/lib/radio/__tests__/openingBlock.tz258.test.ts
 */

import { describe, it, expect, vi, afterEach } from 'vitest'
import { buildOpeningBlock, pickBroadcastNews, withOpeningMeta } from '@/lib/radio/openingBlock'
import { buildGreeting } from '@/lib/radio/greeting'
import { nextEventLine } from '@/lib/radio/calendarAdapter'
import { buildIndexSegments } from '@/lib/radio/adapters/indexAdapter'
import { buildBucketStep } from '@/lib/radio/adapters/bucketsAdapter'
import { sanitizeForTts } from '@/lib/radio/ttsSanitizer'
import { getMinimaxVoiceParams } from '@/lib/radio/mp3Cache'
import type { RadioNewsItem } from '@/types/radio'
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

const NOW = new Date('2026-12-11T10:15:00')
const MOOD = 'Рынки уже проснулись — давайте наверстаем.'
const IMOEX = { value: 2212.4, changePct: -1.4 }
const CAL = [{ time: '17:00', title: 'Сбер (SBER)', kind: 'СД' }]
const BUCKETS: BucketPayload[] = [
  {
    key: 'night',
    label: 'Ночь',
    range_start: '2026-12-11T00:00:00.000Z',
    range_end: '2026-12-11T06:00:00.000Z',
    count: 3,
    sentiment: { pos: 1, neg: 1 },
    viral_stories: 1,
    summary: 'Ночная сводка',
    top_news: [],
    generated_at: null,
  },
  {
    key: 'morning',
    label: 'Утро',
    range_start: '2026-12-11T06:00:00.000Z',
    range_end: '2026-12-11T12:00:00.000Z',
    count: 2,
    sentiment: { pos: 1, neg: 1 },
    viral_stories: 0,
    summary: 'Утренняя сводка',
    top_news: [],
    generated_at: null,
  },
]

afterEach(() => {
  vi.restoreAllMocks()
})

describe('ТЗ-258: pickBroadcastNews — паритет pickedCount со startBroadcast', () => {
  it('сворачивает перепечатки каскада, наследует max score группы и режет broadcastLimit', () => {
    const feed: RadioNewsItem[] = [
      item({ id: 'a1', score: 9, clusterId: 'c1', clusterSize: 2, clusterPosition: 1 }),
      item({ id: 'a2', score: 10, clusterId: 'c1', clusterSize: 2, clusterPosition: 2 }),
      item({ id: 'b1', score: 8, clusterId: 'c2', clusterSize: 3, clusterPosition: 1 }),
      item({ id: 'b2', score: 9.5, clusterId: 'c2', clusterSize: 3, clusterPosition: 2 }),
      item({ id: 'b3', score: 7, clusterId: 'c2', clusterSize: 3, clusterPosition: 3 }),
      item({ id: 's1', score: 6 }),
      item({ id: 's2', score: 5 }),
      item({ id: 's3', score: 4 }),
      item({ id: 's4', score: 3 }),
    ]
    // 9 новостей, 3 перепечатки в 2 каскадах → 6 уникальных сюжетов
    const all = pickBroadcastNews(feed, 12)
    expect(all).toHaveLength(6)
    // a1 наследует max score группы 10 → выше b1 (9.5)
    expect(all[0].id).toBe('a1')
    expect(all[0].score).toBe(10)
    expect(all[1].id).toBe('b1')
    expect(all[1].score).toBe(9.5)
    expect(pickBroadcastNews(feed, 3)).toHaveLength(3)
  })
})

describe('ТЗ-258: buildOpeningBlock — посимвольная идентичность и лимит ≤ 4', () => {
  it('совпадает посимвольно с прямым вызовом билдеров (юзер, все шаги)', () => {
    const feed = [item({ id: 'x1' }), item({ id: 'x2' }), item({ id: 'x3' })]
    const block = buildOpeningBlock({
      feed, broadcastLimit: 8, now: NOW, isLoggedIn: true, moodOverride: MOOD,
      indexQuote: IMOEX, calendarEvents: CAL, buckets: BUCKETS,
    })
    expect(block.greeting[0].text).toBe(buildGreeting(3, 3, NOW, true, MOOD))
    expect(block.imoex).toEqual(buildIndexSegments(IMOEX))
    expect(block.calendarLine?.[0].text).toBe(nextEventLine(CAL, NOW))
    expect(block.bucketStep).toEqual(buildBucketStep(BUCKETS))
    expect(block.preloadSegments).toHaveLength(4)
    expect(block.preloadSegments.map((s) => s.text)).toEqual([
      block.greeting[0].text,
      block.imoex![0].text,
      block.calendarLine![0].text,
      block.bucketStep!.segments[0].text,
    ])
    // Полный шаг бакетов (вводная ТЗ-263 + 1 слот) НЕ обрезан до прелоад-лимита
    expect(block.bucketStep!.segments).toHaveLength(3)
  })

  it('гость без ленты/IMOEX/календаря: только приветствие с CTA; без IMOEX/календаря бакеты не раздувают прелоад', () => {
    const guest = buildOpeningBlock({
      feed: [], broadcastLimit: 8, now: NOW, isLoggedIn: false, moodOverride: MOOD,
    })
    expect(guest.preloadSegments).toHaveLength(1)
    expect(guest.greeting[0].text).toBe(buildGreeting(0, 0, NOW, false, MOOD))
    expect(guest.greeting[0].text).toContain('<#0.5#>')

    const withBuckets = buildOpeningBlock({
      feed: [], broadcastLimit: 8, now: NOW, isLoggedIn: false, moodOverride: MOOD, buckets: BUCKETS,
    })
    // IMOEX и календаря нет → прелоадим greeting + ТОЛЬКО вводную бакетов (не весь шаг!)
    expect(withBuckets.preloadSegments).toHaveLength(2)
    expect(withBuckets.preloadSegments[1].text).toBe(withBuckets.bucketStep!.segments[0].text)
  })

  it('чистота: при переданном замороженном moodOverride не зависит от Math.random() внутри', () => {
    const feed = [item()]
    vi.spyOn(Math, 'random').mockReturnValue(0.01)
    const a = buildOpeningBlock({ feed, broadcastLimit: 8, now: NOW, isLoggedIn: true, moodOverride: MOOD })
    vi.spyOn(Math, 'random').mockReturnValue(0.99)
    const b = buildOpeningBlock({ feed, broadcastLimit: 8, now: NOW, isLoggedIn: true, moodOverride: MOOD })
    expect(b.greeting).toEqual(a.greeting)
  })

  it('все preloadSegments идемпотентны для sanitizeForTts (ключ прелоада == ключ плеера)', () => {
    const block = buildOpeningBlock({
      feed: [item()], broadcastLimit: 8, now: NOW, isLoggedIn: false,
      indexQuote: IMOEX, calendarEvents: CAL, buckets: BUCKETS,
    })
    for (const seg of block.preloadSegments) {
      const once = sanitizeForTts(seg.text)
      expect(sanitizeForTts(once)).toBe(once)
    }
  })
})

describe('ТЗ-258: withOpeningMeta — прогрессивная догрузка без смены приветствия (блокер ревью)', () => {
  it('поздние IMOEX и календарь НЕ пересобирают приветствие со случайным MOOD и бакеты', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.05)
    const feed = [item({ id: 'x1' }), item({ id: 'x2' })]
    const initial = buildOpeningBlock({
      feed, broadcastLimit: 8, now: NOW, isLoggedIn: true, buckets: BUCKETS,
    })
    expect(initial.imoex).toBeUndefined()
    expect(initial.calendarLine).toBeUndefined()

    vi.spyOn(Math, 'random').mockReturnValue(0.95)
    const later = withOpeningMeta(initial, { indexQuote: IMOEX, calendarEvents: CAL, now: NOW })

    expect(later.greeting).toBe(initial.greeting) // та же ссылка и тот же текст!
    expect(later.bucketStep).toBe(initial.bucketStep)
    expect(later.imoex).toEqual(buildIndexSegments(IMOEX))
    expect(later.calendarLine?.[0].text).toBe(nextEventLine(CAL, NOW))
    expect(later.preloadSegments).toHaveLength(4)

    // Повторный вызов с другим курсом IMOEX / поздним временем не затирает уже собранное
    const again = withOpeningMeta(later, {
      indexQuote: { value: 9999, changePct: 5 }, calendarEvents: [], now: new Date('2026-12-11T23:59:00'),
    })
    expect(again).toEqual(later)
  })
})

describe('ТЗ-258: getMinimaxVoiceParams — паритет с useSpeech', () => {
  it('single/host → hostVoice, pitch 0; guest при равных голосах → guestVoice, pitch 2', () => {
    expect(getMinimaxVoiceParams('single', 'presenter_male', 'presenter_female')).toEqual({ voiceId: 'presenter_male', pitch: 0 })
    expect(getMinimaxVoiceParams('host', 'presenter_male', 'presenter_female')).toEqual({ voiceId: 'presenter_male', pitch: 0 })
    expect(getMinimaxVoiceParams('guest', 'presenter_male', 'presenter_female')).toEqual({ voiceId: 'presenter_female', pitch: 0 })
    expect(getMinimaxVoiceParams('guest', 'same_voice', 'same_voice')).toEqual({ voiceId: 'same_voice', pitch: 2 })
  })
})
