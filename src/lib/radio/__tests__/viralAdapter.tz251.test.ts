/**
 * ТЗ-251/ТЗ-253: тесты viralAdapter — виральность и каскады в радио.
 * Проверяем: фильтры топа, нормализацию кэш-hit, билдер сегментов,
 * утренний бриф и фолбэк. Все запросы мокаем — без сети.
 * ТЗ-253: моки приведены к реальной схеме cascade-chart (times/ohlc).
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { api } from '@/lib/api'

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
  },
}))

const mockGet = vi.mocked(api.get)

// Сброс кэшей модуля между тестами (cascadesCache/chartCache живут в модуле)
let fetchViralTop: typeof import('@/lib/radio/viralAdapter').fetchViralTop
let buildViralSegments: typeof import('@/lib/radio/viralAdapter').buildViralSegments
let fetchMorningViralBrief: typeof import('@/lib/radio/viralAdapter').fetchMorningViralBrief
let fetchMorningViralFallback: typeof import('@/lib/radio/viralAdapter').fetchMorningViralFallback
let resetViralAdapterCaches: typeof import('@/lib/radio/viralAdapter').resetViralAdapterCaches

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  const mod = await import('@/lib/radio/viralAdapter')
  fetchViralTop = mod.fetchViralTop
  buildViralSegments = mod.buildViralSegments
  fetchMorningViralBrief = mod.fetchMorningViralBrief
  fetchMorningViralFallback = mod.fetchMorningViralFallback
  resetViralAdapterCaches = mod.resetViralAdapterCaches
})

/** Реальная фикстура cascade-chart (ТЗ-253): times/ohlc, symbol может быть null.
 *  publishedAt — за 1 час до первой свечи, чтобы priceMovement находил startIdx. */
function makeChartFixture(opts: {
  symbol?: string | null
  tagName?: string
  startPrice?: number
  endPrice?: number
  candleCount?: number
}) {
  const {
    symbol = 'SBER',
    tagName = 'Сбербанк',
    startPrice = 100,
    endPrice = 101.5,
    candleCount = 3,
  } = opts
  const now = Date.now()
  // Первая свеча — 30 минут назад, publishedAt — за час до неё
  const firstCandleTs = now - 1800_000
  const publishedAt = new Date(firstCandleTs - 1800_000).toISOString()
  const times: string[] = []
  const ohlc: number[][] = []
  for (let i = 0; i < candleCount; i++) {
    const ts = new Date(firstCandleTs + i * 900_000).toISOString()
    times.push(ts)
    const o = i === 0 ? startPrice : startPrice + (endPrice - startPrice) * (i / candleCount)
    const c = i === candleCount - 1 ? endPrice : startPrice + (endPrice - startPrice) * ((i + 1) / candleCount)
    ohlc.push([o, c, Math.min(o, c) - 0.5, Math.max(o, c) + 0.5])
  }
  return {
    instruments: [
      {
        tag_id: 'tag-1',
        tag_name: tagName,
        symbol,
        exchange_name: 'MOEX',
        times,
        ohlc,
      },
    ],
    news_markers: [{ published_at: publishedAt, title: 'Новость' }],
  }
}

describe('fetchViralTop — фильтры и маппинг (ТЗ-251)', () => {
  it('возвращает топ-3 по size с фильтрами size>=3 и life_min>=30', async () => {
    mockGet.mockResolvedValueOnce({
      cascades: [
        { cluster_id: 'c1', size: 10, life_min: 120, first_news: { title: 'A', source: 'S1' }, tags: ['t1'], story_id: 's1' },
        { cluster_id: 'c2', size: 5, life_min: 60, first_news: { title: 'B', source: 'S2' }, tags: [], story_id: null },
        { cluster_id: 'c3', size: 2, life_min: 45, first_news: { title: 'C', source: 'S3' }, tags: [], story_id: null },
        { cluster_id: 'c4', size: 8, life_min: 20, first_news: { title: 'D', source: 'S4' }, tags: [], story_id: null },
        { cluster_id: 'c5', size: 7, life_min: 90, first_news: { title: 'E', source: 'S5' }, tags: ['t2'], story_id: 's2' },
      ],
    })

    const top = await fetchViralTop()

    expect(top).toHaveLength(3)
    expect(top![0].clusterId).toBe('c1')
    expect(top![0].size).toBe(10)
    expect(top![1].clusterId).toBe('c5')
    expect(top![2].clusterId).toBe('c2')
  })

  it('ошибка сети → null', async () => {
    mockGet.mockRejectedValueOnce(new Error('network'))
    const top = await fetchViralTop()
    expect(top).toBeNull()
  })

  it('пустой ответ → пустой массив', async () => {
    mockGet.mockResolvedValueOnce({ cascades: [] })
    const top = await fetchViralTop()
    expect(top).toEqual([])
  })
})

describe('buildViralSegments — билдер сегментов (ТЗ-251/ТЗ-253)', () => {
  it('пустой топ → пустой массив', async () => {
    const segs = await buildViralSegments([])
    expect(segs).toEqual([])
  })

  it('один топ: вводная + фраза с местом и источниками', async () => {
    mockGet.mockResolvedValue({ instruments: [] })
    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Нефть растёт', source: 'РБК', tags: ['нефть', 'рынок'], storyId: null },
    ])
    expect(segs.length).toBeGreaterThanOrEqual(2)
    expect(segs[0].text).toContain('Самое обсуждаемое за последние сутки')
    expect(segs[1].text).toContain('Первое место — Нефть растёт')
    expect(segs[1].text).toContain('5 источников')
    expect(segs[1].text).toContain('Темы: нефть, рынок')
  })

  it('котировочная связка: движение >= 0.3% добавляет фразу (реальная схема times/ohlc)', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve(makeChartFixture({ symbol: 'SBER', startPrice: 100, endPrice: 101.5 }))
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Сбер отчёт', source: 'РБК', tags: [], storyId: null },
    ])
    // ТЗ-267 задача 7: голосом русское имя тега, не тикер
    expect(segs.some((s) => s.text.includes('Сбербанк вырос на 1.5%'))).toBe(true)
    expect(segs.some((s) => s.text.includes('SBER вырос'))).toBe(false)
  })

  it('ТЗ-267 задача 7: нет тега — голосом symbol (fallback)', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve(makeChartFixture({ symbol: 'SBER', tagName: '', startPrice: 100, endPrice: 101.5 }))
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Сбер отчёт', source: 'РБК', tags: [], storyId: null },
    ])
    expect(segs.some((s) => s.text.includes('SBER вырос на 1.5%'))).toBe(true)
  })

  it('движение < 0.3% — фразы нет', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve(makeChartFixture({ symbol: 'SBER', startPrice: 100, endPrice: 100.1 }))
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Сбер отчёт', source: 'РБК', tags: [], storyId: null },
    ])
    expect(segs.some((s) => s.text.includes('SBER'))).toBe(false)
  })

  it('symbol null → фраза с tag_name (ТЗ-253)', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve(makeChartFixture({ symbol: null, tagName: 'Сбербанк', startPrice: 100, endPrice: 101.5 }))
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Сбер отчёт', source: 'РБК', tags: [], storyId: null },
    ])
    expect(segs.some((s) => s.text.includes('Сбербанк вырос на 1.5%'))).toBe(true)
    expect(segs.some((s) => s.text.includes('null'))).toBe(false)
  })

  it('ohlc из 1 свечи → без фразы, без падения (ТЗ-253)', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve({
          instruments: [{ tag_id: 't1', tag_name: 'X', symbol: 'X', times: ['2026-12-06T10:00:00Z'], ohlc: [[100, 100, 99, 101]] }],
          news_markers: [{ published_at: new Date().toISOString(), title: 'N' }],
        })
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Тест', source: 'РБК', tags: [], storyId: null },
    ])
    expect(segs.length).toBeGreaterThanOrEqual(2)
    expect(segs.some((s) => s.text.includes('вырос') || s.text.includes('упал'))).toBe(false)
  })

  it('пустой instruments → без фразы', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve({ instruments: [], news_markers: [{ published_at: new Date().toISOString(), title: 'N' }] })
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Тест', source: 'РБК', tags: [], storyId: null },
    ])
    expect(segs.length).toBeGreaterThanOrEqual(2)
  })

  it('news_markers пустой → без фразы', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve({ ...makeChartFixture({}), news_markers: [] })
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Тест', source: 'РБК', tags: [], storyId: null },
    ])
    expect(segs.some((s) => s.text.includes('вырос') || s.text.includes('упал'))).toBe(false)
  })

  it('нормализация кэш-hit: принимает {at, payload} (реальная схема)', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve({
          at: Date.now(),
          payload: makeChartFixture({ symbol: 'SBER', startPrice: 100, endPrice: 101.5 }),
        })
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Сбер отчёт', source: 'РБК', tags: [], storyId: null },
    ])
    // ТЗ-267 задача 7: голосом русское имя тега, не тикер
    expect(segs.some((s) => s.text.includes('Сбербанк вырос на 1.5%'))).toBe(true)
    expect(segs.some((s) => s.text.includes('SBER вырос'))).toBe(false)
  })

  it('buildViralSegments не бросает при ошибке cascade-chart (ТЗ-253)', async () => {
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.reject(new Error('network timeout'))
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Тест', source: 'РБК', tags: [], storyId: null },
    ])
    // Не бросает, возвращает сегменты без котировки
    expect(segs.length).toBeGreaterThanOrEqual(2)
    expect(segs[0].text).toContain('Самое обсуждаемое за последние сутки')
  })
})

describe('fetchMorningViralBrief — утренний бриф (ТЗ-251)', () => {
  it('virality с summary → озвучивает summary', async () => {
    mockGet.mockResolvedValueOnce({
      scopes: {
        cascades_24h: {
          summary: 'За ночь 12 новых каскадов. Крупнейший — нефтяной сюжет с 8 источниками.',
          top_topics: [{ title: 'Нефть', takeaway: 'Рост на фоне ОПЕК' }],
        },
      },
    })
    const segs = await fetchMorningViralBrief()
    expect(segs).toHaveLength(1)
    expect(segs![0].text).toContain('Виральность за ночь')
    expect(segs![0].text).toContain('За ночь 12 новых каскадов')
  })

  it('virality без summary, но с top_topics → озвучивает первую тему', async () => {
    mockGet.mockResolvedValueOnce({
      scopes: {
        cascades_24h: {
          top_topics: [{ title: 'Нефть', takeaway: 'Рост на фоне ОПЕК' }],
        },
      },
    })
    const segs = await fetchMorningViralBrief()
    expect(segs).toHaveLength(1)
    expect(segs![0].text).toContain('Главная тема — Нефть')
  })

  it('virality без данных → null', async () => {
    mockGet.mockResolvedValueOnce({ scopes: {} })
    const segs = await fetchMorningViralBrief()
    expect(segs).toBeNull()
  })

  it('ошибка → null', async () => {
    mockGet.mockRejectedValueOnce(new Error('500'))
    const segs = await fetchMorningViralBrief()
    expect(segs).toBeNull()
  })
})

describe('fetchMorningViralFallback — фолбэк за сегодня (ТЗ-251)', () => {
  it('фильтрует каскады за сегодня по МСК (независимо от tz браузера)', async () => {
    const MSK_OFFSET_MS = 3 * 60 * 60 * 1000
    const DAY_MS = 24 * 60 * 60 * 1000
    const mskMidnight = Math.floor((Date.now() + MSK_OFFSET_MS) / DAY_MS) * DAY_MS - MSK_OFFSET_MS
    const todayTs = new Date(mskMidnight + 3600_000).toISOString()
    const yesterdayTs = new Date(mskMidnight - 3600_000).toISOString()

    mockGet.mockResolvedValueOnce({
      cascades: [
        { cluster_id: 'c1', size: 5, first_news: { title: 'Сегодня', published_at: todayTs } },
        { cluster_id: 'c2', size: 3, first_news: { title: 'Вчера', published_at: yesterdayTs } },
      ],
    })

    const segs = await fetchMorningViralFallback()
    expect(segs).toHaveLength(1)
    expect(segs![0].text).toContain('За сегодня 1 новый каскад')
    expect(segs![0].text).toContain('Сегодня')
  })

  it('плюрализация каскадов: 1/2/5', async () => {
    const MSK_OFFSET_MS = 3 * 60 * 60 * 1000
    const DAY_MS = 24 * 60 * 60 * 1000
    const mskMidnight = Math.floor((Date.now() + MSK_OFFSET_MS) / DAY_MS) * DAY_MS - MSK_OFFSET_MS
    const todayTs = new Date(mskMidnight + 3600_000).toISOString()

    mockGet.mockResolvedValueOnce({
      cascades: [{ cluster_id: 'c1', size: 5, first_news: { title: 'A', published_at: todayTs } }],
    })
    resetViralAdapterCaches()
    let segs = await fetchMorningViralFallback()
    expect(segs![0].text).toContain('1 новый каскад')

    resetViralAdapterCaches()
    mockGet.mockResolvedValueOnce({
      cascades: [
        { cluster_id: 'c1', size: 5, first_news: { title: 'A', published_at: todayTs } },
        { cluster_id: 'c2', size: 3, first_news: { title: 'B', published_at: todayTs } },
      ],
    })
    segs = await fetchMorningViralFallback()
    expect(segs![0].text).toContain('2 новых каскада')

    resetViralAdapterCaches()
    mockGet.mockResolvedValueOnce({
      cascades: [1, 2, 3, 4, 5].map((i) => ({
        cluster_id: `c${i}`,
        size: 5,
        first_news: { title: `T${i}`, published_at: todayTs },
      })),
    })
    segs = await fetchMorningViralFallback()
    expect(segs![0].text).toContain('5 новых каскадов')
  })

  it('нет каскадов за сегодня → null', async () => {
    mockGet.mockResolvedValueOnce({ cascades: [] })
    const segs = await fetchMorningViralFallback()
    expect(segs).toBeNull()
  })
})
