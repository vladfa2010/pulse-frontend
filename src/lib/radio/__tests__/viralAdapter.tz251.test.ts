/**
 * ТЗ-251: тесты viralAdapter — виральность и каскады в радио.
 * Проверяем: фильтры топа, нормализацию кэш-hit, билдер сегментов,
 * утренний бриф и фолбэк. Все запросы мокаем — без сети.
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

beforeEach(async () => {
  vi.clearAllMocks()
  vi.resetModules()
  const mod = await import('@/lib/radio/viralAdapter')
  fetchViralTop = mod.fetchViralTop
  buildViralSegments = mod.buildViralSegments
  fetchMorningViralBrief = mod.fetchMorningViralBrief
  fetchMorningViralFallback = mod.fetchMorningViralFallback
})

describe('fetchViralTop — фильтры и маппинг (ТЗ-251)', () => {
  it('возвращает топ-3 по size с фильтрами size>=3 и life_min>=30', async () => {
    mockGet.mockResolvedValueOnce({
      cascades: [
        { cluster_id: 'c1', size: 10, life_min: 120, first_news: { title: 'A', source: 'S1' }, tags: ['t1'], story_id: 's1' },
        { cluster_id: 'c2', size: 5, life_min: 60, first_news: { title: 'B', source: 'S2' }, tags: [], story_id: null },
        { cluster_id: 'c3', size: 2, life_min: 45, first_news: { title: 'C', source: 'S3' }, tags: [], story_id: null }, // size < 3 — отфильтрован
        { cluster_id: 'c4', size: 8, life_min: 20, first_news: { title: 'D', source: 'S4' }, tags: [], story_id: null }, // life < 30 — отфильтрован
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

describe('buildViralSegments — билдер сегментов (ТЗ-251)', () => {
  it('пустой топ → пустой массив', async () => {
    const segs = await buildViralSegments([])
    expect(segs).toEqual([])
  })

  it('один топ: вводная + фраза с местом и источниками', async () => {
    mockGet.mockResolvedValue({ instruments: [] }) // cascade-chart без инструментов
    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Нефть растёт', source: 'РБК', tags: ['нефть', 'рынок'], storyId: null },
    ])
    expect(segs.length).toBeGreaterThanOrEqual(2)
    expect(segs[0].text).toContain('Самое обсуждаемое за сегодня')
    expect(segs[1].text).toContain('Первое место — Нефть растёт')
    expect(segs[1].text).toContain('5 источников')
    expect(segs[1].text).toContain('Темы: нефть, рынок')
  })

  it('котировочная связка: движение >= 0.3% добавляет фразу', async () => {
    const now = Math.floor(Date.now() / 1000)
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve({
          instruments: [
            {
              ticker: 'SBER',
              exchange: 'MOEX',
              name: 'Сбер',
              candles: [
                { time: now - 3600, open: 100, high: 101, low: 99, close: 100 },
                { time: now, open: 100, high: 102, low: 99, close: 101.5 },
              ],
            },
          ],
          news_markers: [{ published_at: new Date((now - 3600) * 1000).toISOString(), title: 'Новость' }],
        })
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Сбер отчёт', source: 'РБК', tags: [], storyId: null },
    ])
    expect(segs.some((s) => s.text.includes('SBER вырос на 1.5%'))).toBe(true)
  })

  it('движение < 0.3% — фразы нет', async () => {
    const now = Math.floor(Date.now() / 1000)
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve({
          instruments: [
            {
              ticker: 'SBER',
              exchange: 'MOEX',
              name: 'Сбер',
              candles: [
                { time: now - 3600, open: 100, high: 100.1, low: 99.9, close: 100 },
                { time: now, open: 100, high: 100.2, low: 99.8, close: 100.1 },
              ],
            },
          ],
          news_markers: [{ published_at: new Date((now - 3600) * 1000).toISOString(), title: 'Новость' }],
        })
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Сбер отчёт', source: 'РБК', tags: [], storyId: null },
    ])
    expect(segs.some((s) => s.text.includes('SBER'))).toBe(false)
  })

  it('нормализация кэш-hit: принимает {at, payload}', async () => {
    const now = Math.floor(Date.now() / 1000)
    mockGet.mockImplementation((url: string) => {
      if (url.includes('cascade-chart')) {
        return Promise.resolve({
          at: Date.now(),
          payload: {
            instruments: [
              {
                ticker: 'SBER',
                exchange: 'MOEX',
                name: 'Сбер',
                candles: [
                  { time: now - 3600, open: 100, high: 101, low: 99, close: 100 },
                  { time: now, open: 100, high: 102, low: 99, close: 101.5 },
                ],
              },
            ],
            news_markers: [{ published_at: new Date((now - 3600) * 1000).toISOString(), title: 'Новость' }],
          },
        })
      }
      return Promise.resolve({})
    })

    const segs = await buildViralSegments([
      { clusterId: 'c1', size: 5, lifeMin: 90, title: 'Сбер отчёт', source: 'РБК', tags: [], storyId: null },
    ])
    expect(segs.some((s) => s.text.includes('SBER вырос на 1.5%'))).toBe(true)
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
    // Независимое ожидание: полночь МСК = floor((now + 3ч) / 24ч) * 24ч - 3ч
    const MSK_OFFSET_MS = 3 * 60 * 60 * 1000
    const DAY_MS = 24 * 60 * 60 * 1000
    const mskMidnight = Math.floor((Date.now() + MSK_OFFSET_MS) / DAY_MS) * DAY_MS - MSK_OFFSET_MS
    const todayTs = new Date(mskMidnight + 3600_000).toISOString() // 01:00 МСК сегодня
    const yesterdayTs = new Date(mskMidnight - 3600_000).toISOString() // 23:00 МСК вчера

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

    // 1 каскад
    mockGet.mockResolvedValueOnce({
      cascades: [{ cluster_id: 'c1', size: 5, first_news: { title: 'A', published_at: todayTs } }],
    })
    let segs = await fetchMorningViralFallback()
    expect(segs![0].text).toContain('1 новый каскад')

    // 2 каскада
    mockGet.mockResolvedValueOnce({
      cascades: [
        { cluster_id: 'c1', size: 5, first_news: { title: 'A', published_at: todayTs } },
        { cluster_id: 'c2', size: 3, first_news: { title: 'B', published_at: todayTs } },
      ],
    })
    segs = await fetchMorningViralFallback()
    expect(segs![0].text).toContain('2 новых каскада')

    // 5 каскадов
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
