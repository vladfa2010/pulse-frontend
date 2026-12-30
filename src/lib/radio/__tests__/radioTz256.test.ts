/**
 * =============================================================================
 * PULSE — ТЗ-256: живое открытие эфира и контекстность реплик (задачи 1–16)
 * =============================================================================
 *
 * Прогон: npx vitest run src/lib/radio/__tests__/radioTz256.test.ts
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, cleanup } from '@testing-library/react'
import { pluralRu, unreadWord, percentWordForIndex, pluralSources } from '@/lib/radio/plural'
import { sanitizeForTts, intToWords } from '@/lib/radio/ttsSanitizer'
import { buildGreeting } from '@/lib/radio/greeting'
import { buildSegments } from '@/lib/radio/scripts'
import { buildPersonalSummary, buildMarketSummary, buildQuotesSegments } from '@/lib/radio/summary'
import { buildCalendarSegments, nextEventLine } from '@/lib/radio/calendarAdapter'
import { buildIndexSegments, fetchIndexQuote, resetIndexQuoteCache } from '@/lib/radio/adapters/indexAdapter'
import { buildBucketStep } from '@/lib/radio/adapters/bucketsAdapter'
import { fetchTodayCascadesGreeting, buildViralSegments, resetViralAdapterCaches } from '@/lib/radio/viralAdapter'
import { api } from '@/lib/api'
import { loadMp3 } from '@/lib/radio/mp3Cache'
import { useSpeech } from '@/hooks/useSpeech'
import type { RadioNewsItem, RadioQuote, RadioSegment } from '@/types/radio'
import type { BucketPayload } from '@/types/news'

vi.mock('@/lib/api', () => ({ api: { get: vi.fn(), post: vi.fn() } }))
vi.mock('@/lib/radio/mp3Cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/radio/mp3Cache')>()),
  loadMp3: vi.fn(),
}))
vi.mock('@/services/audioContext', () => ({ getTtsElement: vi.fn() }))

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

const QUOTES: RadioQuote[] = [
  { symbol: 'SBER@MISX', name: 'Сбер', price: 3152.7, changePct: 1.4, currency: 'RUB' },
]

function bucket(overrides: Partial<BucketPayload> = {}): BucketPayload {
  return {
    key: 'night',
    label: 'Ночь',
    range_start: '2026-12-11T00:00:00.000Z',
    range_end: '2026-12-11T06:00:00.000Z',
    count: 5,
    sentiment: { pos: 4, neg: 0 },
    viral_stories: 0,
    summary: 'Ночью рынки росли',
    top_news: [],
    generated_at: '2026-12-11T06:05:00.000Z',
    ...overrides,
  }
}

beforeEach(() => {
  vi.clearAllMocks()
  resetIndexQuoteCache()
  resetViralAdapterCaches()
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('ТЗ-256 задачи 1/4: плюрализация', () => {
  it('unreadWord: 0/1/3/11/21/24/101', () => {
    expect(unreadWord(0)).toBe('непрочитанных')
    expect(unreadWord(1)).toBe('непрочитанная')
    expect(unreadWord(3)).toBe('непрочитанных')
    expect(unreadWord(11)).toBe('непрочитанных')
    expect(unreadWord(21)).toBe('непрочитанная')
    expect(unreadWord(24)).toBe('непрочитанных')
    expect(unreadWord(101)).toBe('непрочитанная')
  })

  it('pluralRu и pluralSources', () => {
    expect(pluralSources(0)).toBe('источников')
    expect(pluralSources(1)).toBe('источник')
    expect(pluralSources(3)).toBe('источника')
    expect(pluralSources(21)).toBe('источник')
    expect(pluralSources(24)).toBe('источника')
    expect(pluralRu(5, 'слот', 'слота', 'слотов')).toBe('слотов')
  })

  it('percentWordForIndex: 0.1–0.4 → «процента», 0.5–0.9 → «процентов», целые по правилу', () => {
    for (const x of [0.1, 0.2, 0.3, 0.4, 1.4, 2.3]) expect(percentWordForIndex(x)).toBe('процента')
    for (const x of [0.5, 0.7, 0.9, 1.5]) expect(percentWordForIndex(x)).toBe('процентов')
    expect(percentWordForIndex(1)).toBe('процент')
    expect(percentWordForIndex(2)).toBe('процента')
    expect(percentWordForIndex(5)).toBe('процентов')
  })
})

describe('ТЗ-256 задачи 13/15: санитайзер чисел, годов и ссылок', () => {
  it('годы: 1998 / 2000 / 2026', () => {
    expect(intToWords(1998)).toBe('тысяча девятьсот девяносто восемь')
    expect(intToWords(2000)).toBe('две тысячи')
    expect(intToWords(2026)).toBe('две тысячи двадцать шесть')
    expect(sanitizeForTts('отчётность 2026')).toBe('отчётность две тысячи двадцать шесть')
  })

  it('дробные и тысячи (пробел и NBSP)', () => {
    expect(sanitizeForTts('3 152,7')).toBe('три тысячи сто пятьдесят две целых семь десятых')
    expect(sanitizeForTts('3\u00A0152,7')).toBe('три тысячи сто пятьдесят две целых семь десятых')
    expect(sanitizeForTts('3152')).toBe('три тысячи сто пятьдесят два')
    expect(sanitizeForTts('0,54%')).toBe('ноль целых пятьдесят четыре сотых%')
    expect(sanitizeForTts('152,7')).toBe('сто пятьдесят две целых семь десятых')
    expect(sanitizeForTts('1,0')).toBe('1')
  })

  it('малые счётчики 1–99, тикеры, №, время, даты и sound-теги неизменны', () => {
    const s = '3 источника, 14 новостей, 21 источник; USD000UTSTOM и COVID-19; № 44-ФЗ и № 2026; в 14:35 11.12.2026 <#0.5#> конец'
    expect(sanitizeForTts(s)).toBe(s)
  })

  it('ссылки и висячие предлоги/союзы/тире', () => {
    expect(sanitizeForTts('[Читать далее](https://example.com/a?b=1)')).toBe('Читать далее')
    expect(sanitizeForTts('подробности https://t.me/x')).toBe('подробности')
    expect(sanitizeForTts('сайт www.ria.ru,')).toBe('сайт,')
    expect(sanitizeForTts('Причина — в https://example.com')).toBe('Причина')
    expect(sanitizeForTts('Рынок вырос, и')).toBe('Рынок вырос')
  })
})

describe('ТЗ-256 задача 1: IMOEX-адаптер', () => {
  it('buildIndexSegments: округление значения, знак, «процента» словами (ТЗ-267 задача 6)', () => {
    const segs = buildIndexSegments({ value: 3152.4, changePct: -0.4 })
    // ТЗ-267 задача 6: «минус ноль и четыре процента» — без «целых/десятых»
    expect(segs[0].text).toBe('Ситуация на рынках. Индекс Мосбиржи — 3152, минус ноль и четыре процента.')
    expect(sanitizeForTts(segs[0].text)).toBe(
      'Ситуация на рынках. Индекс Мосбиржи — три тысячи сто пятьдесят два, минус ноль и четыре процента.'
    )
    expect(buildIndexSegments({ value: 2212.6, changePct: 1.5 })[0].text).toContain('2213, плюс один и пять процентов.')
  })

  it('fetchIndexQuote: кэш 60 с; ошибка → null без throw', async () => {
    vi.mocked(api.get).mockResolvedValueOnce({ value: 2212.31, changePct: -1.4 })
    expect(await fetchIndexQuote()).toEqual({ value: 2212.31, changePct: -1.4 })
    expect(await fetchIndexQuote()).toEqual({ value: 2212.31, changePct: -1.4 })
    expect(api.get).toHaveBeenCalledTimes(1)

    resetIndexQuoteCache()
    vi.mocked(api.get).mockRejectedValueOnce(new Error('502'))
    expect(await fetchIndexQuote()).toBeNull()
  })
})

describe('ТЗ-256 задачи 2/3/5/14: приветствие и виральность', () => {
  const d = new Date('2026-12-11T09:00:00')

  it('buildGreeting: pickedCount === unreadCount → «зачитаю все», иначе «Собрал N главных из M»', () => {
    expect(buildGreeting(1, 1, d, true)).toContain('У вас 1 непрочитанная — зачитаю все.')
    expect(buildGreeting(21, 21, d, true)).toContain('У вас 21 непрочитанная — зачитаю все.')
    expect(buildGreeting(12, 5, d, true)).toContain('Собрал для вас 5 главных из ваших 12 непрочитанных.')
    expect(buildGreeting(0, 0, d, true)).toContain('Нового для вас пока нет')
  })

  it('moodOverride заменяет MOOD; утренний пул расширен', () => {
    expect(buildGreeting(3, 3, d, true, 'Пока вы отдыхали, произошло: 2 новых каскада.'))
      .toContain('Пока вы отдыхали, произошло: 2 новых каскада.')
    const seen = new Set<string>()
    for (let i = 0; i < 40; i++) {
      const g = buildGreeting(0, 0, d, true)
      seen.add(g.split('. ')[2])
    }
    expect(seen.size).toBeGreaterThanOrEqual(4)
  })

  it('fetchTodayCascadesGreeting: утро 5–12 и вечер 18–24; днём и при пустом окне → null', async () => {
    // ТЗ-261: фикстуры и вызовы от одной опорной даты в локальной TZ (как d.getHours() в viralAdapter),
    // иначе тест падал днём и в UTC-окружении (смешение Date.now() и 2026-12-11).
    const ref = new Date(2026, 11, 11, 8, 0, 0)
    const mskMidnight = Math.floor((ref.getTime() + 3 * 3600_000) / 86_400_000) * 86_400_000 - 3 * 3600_000
    const todayTs = new Date(mskMidnight + 3600_000).toISOString()
    const yesterdayTs = new Date(mskMidnight - 3600_000).toISOString()
    vi.mocked(api.get).mockResolvedValue({
      cascades: [
        { cluster_id: 'c1', size: 6, first_news: { title: 'Главный сюжет', published_at: todayTs } },
        { cluster_id: 'c2', size: 3, first_news: { title: 'Второй сюжет', published_at: todayTs } },
        { cluster_id: 'c3', size: 9, first_news: { title: 'Вчерашний', published_at: yesterdayTs } },
      ],
    })
    const morning = await fetchTodayCascadesGreeting(new Date(2026, 11, 11, 8, 0, 0))
    expect(morning).toBe('Пока вы отдыхали, произошло: 2 каскада, крупнейший — Главный сюжет, 6 источников.')
    const evening = await fetchTodayCascadesGreeting(new Date(2026, 11, 11, 20, 0, 0))
    expect(evening).toBe('За день — 2 каскада, самый обсуждаемый — Главный сюжет.')
    expect(await fetchTodayCascadesGreeting(new Date(2026, 11, 11, 14, 0, 0))).toBeNull()
    expect(api.get).toHaveBeenCalledTimes(1) // общий кэш 24h-окна

    resetViralAdapterCaches()
    vi.mocked(api.get).mockResolvedValueOnce({ cascades: [] })
    expect(await fetchTodayCascadesGreeting(new Date(2026, 11, 11, 9, 0, 0))).toBeNull()
  })

  it('в viralAdapter «за последние сутки» вместо «за сегодня»', async () => {
    const segs = await buildViralSegments([{ clusterId: 'c1', size: 4, lifeMin: 40, title: 'Тема', source: 'РБК', tags: [], storyId: null }])
    expect(segs[0].text).toBe('Самое обсуждаемое за последние сутки.')
  })
})

describe('ТЗ-256 задачи 6/7/8/9/10/11/12: саммари, скрипты, календарь', () => {
  it('задача 6: три причины пустоты в buildPersonalSummary', () => {
    const allRead = buildPersonalSummary([item()], new Set(['n1']), [], 4, ['нефть'], { isLoggedIn: true, hasAnyItems: true })
    expect(allRead.segments[0].text).toContain('Вы всё прочитали')
    const noTags = buildPersonalSummary([], new Set(), [], 4, [], { isLoggedIn: true, hasAnyItems: false })
    expect(noTags.segments[0].text).toContain('Лента пуста, потому что интересы не заданы')
    const guest = buildPersonalSummary([], new Set(), [], 4, [], { isLoggedIn: false, hasAnyItems: false })
    expect(guest.segments[0].text).toContain('Войдите — будет персональная подборка')
  })

  it('задачи 8/9: без смешанных ординалов, котировки «к закрытию вчерашнего дня», CTA перепечаток сохранён', () => {
    const mine = item({ id: 'm1', tags: ['нефть'], score: 3 })
    const other = item({ id: 'o1', tags: ['зерно'], score: 9 })
    const { segments, pickedIds } = buildPersonalSummary([other, mine], new Set(), QUOTES, 4, ['нефть'])
    const allText = segments.map((s) => s.text).join(' ')
    expect(allText).not.toContain('Во-первых')
    expect(allText).not.toContain('Во-вторых')
    // ТЗ-267 задача 2: «Первая:» вместо «Сначала ваша тема:»
    expect(segments[1].text).toContain('Первая:')
    expect(segments[2].text).toContain('Остальное в ленте')
    expect(allText).toContain('к закрытию вчерашнего дня')
    expect(allText).not.toContain('процента за сутки')
    expect(allText).toContain('перепечатки помечены')
    expect(pickedIds.has('m1') && pickedIds.has('o1')).toBe(true)
    expect(buildQuotesSegments(QUOTES)[1].text).toContain('к закрытию вчерашнего дня')
  })

  it('задача 10: прогноз следующего саммари по темпу (минимум 1 час; fallback без темпа)', () => {
    // ТЗ-267 задача 9: клозер — «следующая сводка», без металога «саммари»
    const m = buildMarketSummary([item()], [], 10, 20, 2 * 3600_000)
    expect(m.text).toContain('Следующая сводка — примерно через 4 часа при текущем темпе ленты.')
    const fast = buildMarketSummary([item()], [], 100, 20, 3600_000)
    expect(fast.text).toContain('примерно через 1 час при текущем темпе ленты.')
    const noTempo = buildMarketSummary([item()], [], 10, 20)
    expect(noTempo.text).toContain('когда накопится ещё 20 свежих.')
  })

  it('задачи 7/11: text === title или пустой text читается один раз во всех режимах; «Сюжет развивается»', () => {
    const shortItem = item({ title: 'Короткая новость', text: 'Короткая новость', score: 0, clusterSize: 4, clusterPosition: 1, clusterGrowing: true })
    for (const mode of ['text', 'reflect', 'podcast'] as const) {
      const segs = buildSegments(shortItem, mode, 'Размышление. Анализ')
      const newsSeg = segs.find((s) => s.text.includes('Короткая новость'))!
      expect(newsSeg.text.match(/Короткая новость/g)?.length).toBe(1)
      // ТЗ-267 задача 1: «Сюжет» один раз («…— его подали…», не «…: Сюжет подали…»)
      expect(newsSeg.text).toContain('Сюжет развивается прямо сейчас — его подали ещё 3 источника.')
      expect(newsSeg.text).not.toContain('Сюжет развивается прямо сейчас: Сюжет')
    }
    const emptyText = buildSegments(item({ title: 'Только заголовок', text: '', score: 0 }), 'text', '')
    expect(emptyText[0].text).toBe('Только заголовок')
  })

  it('задача 12: пустой календарь озвучивается, nextEventLine работает', () => {
    expect(buildCalendarSegments([])[0].text).toBe('Сегодня событий в вашем календаре нет.')
    const line = nextEventLine([{ time: '17:00', title: 'Сбер (SBER)', kind: 'СД' }], new Date('2026-12-11T10:00:00'))
    // ТЗ-267 задача 8: ровные часы для голоса — «в 17 часов», не «в 17:00»
    expect(line).toBe('Ближайшее в календаре — в 17 часов: Сбер (SBER).')
  })
})

describe('ТЗ-256 задача 16 + ТЗ-257: шаг «Пока вас не было» (бакеты)', () => {
  it('хронология (night → morning → evening), лимит 3 слота, свёрток остатка; older исключён (ТЗ-257)', () => {
    const step = buildBucketStep([
      bucket({ key: 'evening', range_start: '2026-12-11T18:00:00.000Z', count: 2, summary: 'Вечерняя сводка' }),
      bucket({ key: 'morning', range_start: '2026-12-11T06:00:00.000Z', count: 3, summary: 'Утренняя сводка', sentiment: { pos: 0, neg: 5 }, viral_stories: 2 }),
      bucket({ key: 'night', range_start: '2026-12-11T00:00:00.000Z', count: 1, summary: null, sentiment: { pos: 1, neg: 0 }, top_news: [{ id: 't1', slug: 's', title: 'Главная ночная', source: 'РБК', sentiment: 'neutral' }] }),
      bucket({ key: 'day', range_start: '2026-12-11T12:00:00.000Z', count: 6, summary: 'Дневная сводка', sentiment: { pos: 3, neg: 3 } }),
      bucket({ key: 'older', range_start: null, range_end: '2026-12-10T21:00:00.000Z', count: 40, summary: 'Многодневный хвост', sentiment: { pos: 2, neg: 2 } }),
    ])!
    expect(step.spokenKeys).toEqual(['night', 'morning', 'day'])
    expect(step.segments).toHaveLength(5)
    const allText = step.segments.map((s) => s.text).join(' ')
    expect(allText).not.toContain('прошлые дни')
    expect(allText).not.toContain('Многодневный хвост')
    // ТЗ-263: вводная рамка шага + пометка периода отсутствия в каждом слоте
    expect(step.segments[0].text).toBe('Пока вас не было — пройдусь по времени, что накопилось.')
    expect(step.segments[1].text).toBe('Ночью, пока вас не было, — 1 новость, главное: Главная ночная.')
    // ТЗ-267 задача 10: «настрой негативный», не телеграфное «тона негативный»
    expect(step.segments[2].text).toBe('Утром, пока вас не было, — 3 новости, настрой негативный. Утренняя сводка. Виральных сюжетов: 2.')
    expect(step.segments[4].text).toBe('И ещё 1 слот — полная сводка на главной.')
  })

  it('ТЗ-257: [older, night, morning] → архивируются только night/morning; только older → шага нет', () => {
    const step = buildBucketStep([
      bucket({ key: 'older', range_start: null, count: 15, summary: 'Старое' }),
      bucket({ key: 'morning', range_start: '2026-12-11T06:00:00.000Z', count: 3, summary: 'Утро', sentiment: { pos: 1, neg: 1 } }),
      bucket({ key: 'night', range_start: '2026-12-11T00:00:00.000Z', count: 2, summary: 'Ночь', sentiment: { pos: 1, neg: 1 } }),
    ])!
    expect(step.spokenKeys).toEqual(['night', 'morning'])
    expect(step.segments.map((s) => s.text).join(' ')).not.toContain('прошлые дни')
    expect(buildBucketStep([bucket({ key: 'older', range_start: null, count: 15, summary: 'Старое' })])).toBeNull()
  })

  it('слот без summary → top_news[0], без текста → только head; пустой пейлоад → null', () => {
    const step = buildBucketStep([
      bucket({ key: 'day', range_start: '2026-12-11T12:00:00.000Z', count: 5, summary: null, sentiment: { pos: 5, neg: 1 }, top_news: [{ id: 'd1', slug: 's', title: 'Дневное главное', source: 'ТАСС', sentiment: 'positive' }] }),
      bucket({ key: 'evening', range_start: '2026-12-11T18:00:00.000Z', count: 2, summary: null, sentiment: { pos: 1, neg: 0 }, top_news: [] }),
    ])!
    expect(step.segments[0].text).toBe('Пока вас не было — пройдусь по времени, что накопилось.')
    expect(step.segments[1].text).toBe('Днём, пока вас не было, — 5 новостей, настрой позитивный, главное: Дневное главное.')
    expect(step.segments[2].text).toBe('Вечером, пока вас не было, — 2 новости.')
    expect(buildBucketStep([])).toBeNull()
    expect(buildBucketStep([bucket({ count: 0 })])).toBeNull()
  })
})

describe('ТЗ-256 задачи 13/15/16: интеграция useSpeech (санитайзер + onComplete)', () => {
  it('speakCustom: текст санитизируется ДО loadMp3, onComplete вызывается только после последнего сегмента', async () => {
    const handlers: { onended?: () => void } = {}
    const audioMock = {
      src: '',
      paused: false,
      play: vi.fn().mockResolvedValue(undefined),
      pause: vi.fn(),
      set onended(fn: (() => void) | undefined) { handlers.onended = fn },
      get onended() { return handlers.onended },
      onerror: null,
    }
    const { getTtsElement } = await import('@/services/audioContext')
    vi.mocked(getTtsElement).mockReturnValue(audioMock as any)
    vi.mocked(loadMp3).mockResolvedValue(new Blob(['mp3']))
    vi.stubGlobal('URL', { ...URL, createObjectURL: () => 'blob:1', revokeObjectURL: vi.fn() })

    const onComplete = vi.fn()
    const segments: RadioSegment[] = [
      { role: 'single', text: 'Ночью — 3 новости. Читать далее https://t.me/x' },
      { role: 'single', text: 'Индекс 3152, минус 0,54 процента.' },
    ]

    const { result } = renderHook(() => useSpeech({ provider: 'minimax' }))
    act(() => {
      result.current.speakCustom('Пока вас не было', segments, onComplete)
    })

    expect(onComplete).not.toHaveBeenCalled()
    expect(loadMp3).toHaveBeenCalledWith('Ночью — 3 новости. Читать далее', expect.any(String), expect.any(Number), expect.any(Number))

    await act(async () => { await Promise.resolve() })
    expect(handlers.onended).toBeDefined()
    act(() => { handlers.onended?.() })
    expect(onComplete).not.toHaveBeenCalled()

    await act(async () => { await Promise.resolve() })
    expect(loadMp3).toHaveBeenCalledWith('Индекс три тысячи сто пятьдесят два, минус ноль целых пятьдесят четыре сотых процента.', expect.any(String), expect.any(Number), expect.any(Number))
    act(() => { handlers.onended?.() })
    expect(onComplete).toHaveBeenCalledTimes(1)
    vi.unstubAllGlobals()
  })
})
