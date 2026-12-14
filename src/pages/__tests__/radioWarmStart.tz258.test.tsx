/**
 * =============================================================================
 * PULSE — ТЗ-258: warm-start прелоад стартовых сегментов в RadioPage
 * =============================================================================
 *
 * Прогон: npx vitest run src/pages/__tests__/radioWarmStart.tz258.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import RadioPage from '@/pages/RadioPage'
import { useAuth } from '@/hooks/useAuth'
import { useRadioConfig } from '@/hooks/useRadioConfig'
import { loadMp3 } from '@/lib/radio/mp3Cache'
import { fetchIndexQuote } from '@/lib/radio/adapters/indexAdapter'
import { fetchTodayCascadesGreeting, fetchViralTop } from '@/lib/radio/viralAdapter'
import { fetchUserTags } from '@/lib/radio/tagMap'
import { getCalendar } from '@/lib/calendarApi'
import { api } from '@/lib/api'
import { sanitizeForTts } from '@/lib/radio/ttsSanitizer'
import { DEFAULT_RADIO_LOCAL_CONFIG } from '@/lib/radio/config'
import { DEFAULT_RADIO_CONFIG } from '@/hooks/useRadioConfig'
import type { RadioSegment } from '@/types/radio'

const speechMock = {
  speakCustom: vi.fn(),
  enqueue: vi.fn(),
  stopAll: vi.fn(),
  updateOptions: vi.fn(),
  rate: 1.05,
  isSpeaking: false,
  paused: false,
  queue: [],
  current: null,
}

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }))
vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn().mockResolvedValue({}) },
}))
vi.mock('@/hooks/useRadioConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useRadioConfig')>()),
  useRadioConfig: vi.fn(),
}))
vi.mock('@/contexts/SpeechContext', () => ({ useSpeechContext: () => speechMock }))
vi.mock('@/hooks/useRadioLocalConfig', () => ({
  useRadioLocalConfig: () => ({
    config: DEFAULT_RADIO_LOCAL_CONFIG,
    update: vi.fn(),
    toggleBlock: vi.fn(),
    reset: vi.fn(),
  }),
}))
vi.mock('@/hooks/useFinamWatchlist', () => ({
  useFinamWatchlist: () => ({ quotes: [], offline: false, lastUpdate: null }),
}))
vi.mock('@/contexts/MusicContext', () => ({
  useMusic: () => ({ isPlaying: false, paused: false }),
}))
vi.mock('@/hooks/useRadioSse', () => ({ useRadioSse: vi.fn() }))
vi.mock('@/lib/radio/sound', () => ({ beep: vi.fn(), beepCritical: vi.fn(), unlockAudio: vi.fn() }))
vi.mock('@/lib/radio/sfx', () => ({ playSfxCueFromLibrary: vi.fn().mockResolvedValue(true) }))
vi.mock('@/lib/radio/fetchMarketCached', () => ({ fetchMarketCached: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/radio/fetchMarketDialog', () => ({ fetchMarketDialog: vi.fn().mockResolvedValue(null) }))
vi.mock('@/lib/radio/tagMap', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/radio/tagMap')>()),
  fetchUserTags: vi.fn(),
}))
vi.mock('@/lib/calendarApi', () => ({ getCalendar: vi.fn() }))
vi.mock('@/lib/radio/mp3Cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/radio/mp3Cache')>()),
  loadMp3: vi.fn(),
}))
vi.mock('@/lib/radio/adapters/indexAdapter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/radio/adapters/indexAdapter')>()),
  fetchIndexQuote: vi.fn(),
}))
vi.mock('@/lib/radio/viralAdapter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/radio/viralAdapter')>()),
  fetchTodayCascadesGreeting: vi.fn(),
  fetchViralTop: vi.fn().mockResolvedValue(null),
}))

vi.mock('@/components/radio/Header', () => ({ Header: () => null }))
vi.mock('@/components/radio/TickerBar', () => ({ TickerBar: () => null }))
vi.mock('@/components/radio/Watchlist', () => ({ Watchlist: () => null }))
vi.mock('@/components/radio/NewsFeed', () => ({ NewsFeed: () => null }))
vi.mock('@/components/radio/QueuePanel', () => ({ QueuePanel: () => null }))
vi.mock('@/components/radio/CalendarPanel', () => ({ CalendarPanel: () => null }))
vi.mock('@/components/radio/SummaryBar', () => ({ SummaryBar: () => null }))
vi.mock('@/components/radio/SettingsPanel', () => ({ SettingsPanel: () => null }))
vi.mock('@/components/radio/AdminPanel', () => ({ AdminPanel: () => null }))
vi.mock('@/components/radio/FeedBlurOverlay', () => ({
  FeedBlurOverlay: ({ onPlay }: { onPlay: () => void }) => <button onClick={onPlay}>PLAY</button>,
}))
vi.mock('@/components/radio/GlobalPlayerBar', () => ({
  GlobalPlayerBar: ({ onStartBroadcast }: { onStartBroadcast: () => void }) => (
    <button onClick={onStartBroadcast}>START</button>
  ),
}))

const FEED_RESPONSE = {
  articles: [
    {
      id: '11111111-1111-4111-8111-000000000001',
      title_ru: 'Новость один',
      summary_ru: 'Текст',
      source: 'РБК',
      published_at: '2026-12-11T10:00:00.000Z',
      sentiment_score: 5,
      matched_tags: ['t1'],
    },
  ],
  buckets: [
    {
      key: 'night',
      label: 'Ночь',
      range_start: '2026-12-11T00:00:00.000Z',
      range_end: '2026-12-11T06:00:00.000Z',
      count: 2,
      sentiment: { pos: 1, neg: 1 },
      viral_stories: 0,
      summary: 'Ночная сводка',
      top_news: [],
      generated_at: null,
    },
  ],
}

function setup(opts: {
  isLoggedIn?: boolean
  provider?: string
  serviceEnabled?: boolean
  withFeed?: boolean
  withImoex?: boolean
  withCalendar?: boolean
  rate?: number
  deferImoex?: boolean
} = {}) {
  const {
    isLoggedIn = true,
    provider = 'minimax',
    serviceEnabled = true,
    withFeed = true,
    withImoex = true,
    withCalendar = true,
    rate = 1.05,
  } = opts

  vi.mocked(useAuth).mockReturnValue({ isLoggedIn, user: null, isLoading: false } as any)
  vi.mocked(useRadioConfig).mockReturnValue({
    ...DEFAULT_RADIO_CONFIG,
    radio_voice_provider: provider,
    radio_service_enabled: serviceEnabled,
  })
  speechMock.rate = rate
  vi.mocked(fetchUserTags).mockResolvedValue([{ tag_id: 't1', tag_name: 'Сбер' }])
  vi.mocked(getCalendar).mockResolvedValue({
    server_date: '2026-12-11',
    generated_at: '2026-12-11T00:00:00.000Z',
    stale: false,
    days: [],
  })
  vi.mocked(fetchTodayCascadesGreeting).mockResolvedValue(null)
  vi.mocked(fetchViralTop).mockResolvedValue(null)
  if (!opts.deferImoex) {
    vi.mocked(fetchIndexQuote).mockResolvedValue(
      withImoex ? { value: 2212.4, changePct: -1.4 } : null
    )
  }

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  if (withFeed && isLoggedIn) {
    client.setQueryData(['radio', 'tags'], [{ tag_id: 't1', tag_name: 'Сбер' }])
    client.setQueryData(['radio', 'feed'], FEED_RESPONSE)
  }
  if (withCalendar) {
    client.setQueryData(['radio', 'calendar'], {
      server_date: '2026-12-11',
      generated_at: '2026-12-11T00:00:00.000Z',
      stale: false,
      days: [
        {
          date: '2026-12-11',
          weekday: 'пт',
          groups: [{ title: 'Отчётность (до 23:59)', kind: 'МСФО', status: 'confirmed', companies: [{ name: 'Сбер', ticker: 'SBER' }] }],
        },
      ],
    })
  }

  const view = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RadioPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { client, ...view }
}

function rerenderWithClient(client: QueryClient, ui: ReturnType<typeof render>) {
  ui.rerender(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RadioPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

/** Мок с контрактом реального mp3Cache: повторный вызов с тем же ключом — cache hit без сети */
function mockMp3SingleFlight(failOnText?: string) {
  const seen = new Set<string>()
  vi.mocked(loadMp3).mockImplementation((text, voice = '', speed = 1.05, pitch = 0) => {
    const key = `${text}\x00${voice}\x00${speed}\x00${pitch}`
    if (seen.has(key)) return Promise.resolve(new Blob(['cached']))
    seen.add(key)
    if (failOnText && text.includes(failOnText)) return Promise.reject(new Error('tts 502'))
    return Promise.resolve(new Blob(['mp3']))
  })
}

describe('ТЗ-258: warm-start прелоад в RadioPage', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    speechMock.isSpeaking = false
    speechMock.paused = false
    speechMock.rate = 1.05
    speechMock.speakCustom.mockReturnValue(undefined)
    vi.mocked(api.get).mockResolvedValue({ articles: [] })
    mockMp3SingleFlight()
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('тёплый Minimax: прелоадит ≤ 4 сегментов (приветствие, IMOEX, календарь, вводная бакетов), ▶ берёт те же тексты', async () => {
    setup()
    await waitFor(() => expect(vi.mocked(loadMp3).mock.calls.length).toBe(4))

    for (const call of vi.mocked(loadMp3).mock.calls) {
      expect(call[1]).toBe('presenter_male')
      expect(call[2]).toBe(1.05)
      expect(call[3]).toBe(0)
    }
    const preloadedTexts = vi.mocked(loadMp3).mock.calls.map((c) => c[0] as string)
    expect(preloadedTexts.some((t) => t.includes('Индекс Мосбиржи'))).toBe(true)
    expect(preloadedTexts.some((t) => t.includes('Ближайшее в календаре'))).toBe(true)
    expect(preloadedTexts.some((t) => t.includes('Пока вас не было — пройдусь по времени'))).toBe(true)

    fireEvent.click(screen.getByText('PLAY'))
    await waitFor(() => expect(speechMock.speakCustom).toHaveBeenCalled())

    const calls = speechMock.speakCustom.mock.calls as Array<[string, RadioSegment[], (() => void)?]>
    const greetingCall = calls.find((c) => c[0] === 'Приветствие')!
    const imoexCall = calls.find((c) => c[0] === 'Ситуация на рынках')!
    const calCall = calls.find((c) => c[0] === 'Ближайшее в календаре')!
    const bucketCall = calls.find((c) => c[0] === 'Пока вас не было')!

    // Байт-в-байт совпадение ключа прелоада и воспроизведения
    expect(sanitizeForTts(greetingCall[1][0].text)).toBe(preloadedTexts[0])
    expect(sanitizeForTts(imoexCall[1][0].text)).toBe(preloadedTexts[1])
    expect(sanitizeForTts(calCall[1][0].text)).toBe(preloadedTexts[2])
    expect(sanitizeForTts(bucketCall[1][0].text)).toBe(preloadedTexts[3])
    // В эфир ушёл ПОЛНЫЙ шаг бакетов (вводная + слот) и onComplete
    expect(bucketCall[1].length).toBeGreaterThan(1)
    expect(typeof bucketCall[2]).toBe('function')
  })

  it('прогрессивная догрузка IMOEX НЕ пересобирает приветствие со случайным MOOD (блокер ревью)', async () => {
    let resolveImoex: ((v: { value: number; changePct: number }) => void) | null = null
    vi.mocked(fetchIndexQuote).mockImplementation(
      () => new Promise((r) => { resolveImoex = r })
    )
    const rand = vi.spyOn(Math, 'random').mockReturnValue(0.01)
    setup({ withImoex: false, withCalendar: false, deferImoex: true })

    await waitFor(() => expect(vi.mocked(loadMp3).mock.calls.length).toBe(2)) // приветствие + вводная бакетов
    const greetingKey = vi.mocked(loadMp3).mock.calls[0][0]

    rand.mockReturnValue(0.99)
    await act(async () => {
      resolveImoex?.({ value: 2212.4, changePct: -1.4 })
      await Promise.resolve()
    })
    await waitFor(() =>
      expect(vi.mocked(loadMp3).mock.calls.some((c) => String(c[0]).includes('Индекс Мосбиржи'))).toBe(true)
    )
    // КЛЮЧЕВОЙ инвариант: несмотря на смену Math.random() и догрузку IMOEX,
    // текст приветствия за все прогоны ОДИН И ТОТ ЖЕ (новый MOOD не выбирался).
    const greetingTexts = new Set(
      vi.mocked(loadMp3).mock.calls
        .map((c) => String(c[0]))
        .filter((t) => !t.includes('Индекс Мосбиржи') && !t.includes('Пока вас не было'))
    )
    expect(greetingTexts.size).toBe(1)
    expect(greetingTexts.has(String(greetingKey))).toBe(true)

    fireEvent.click(screen.getByText('PLAY'))
    await waitFor(() => expect(speechMock.speakCustom).toHaveBeenCalled())
    const spokenGreeting = (speechMock.speakCustom.mock.calls.find((c) => c[0] === 'Приветствие')![1] as RadioSegment[])[0].text
    expect(sanitizeForTts(spokenGreeting)).toBe(greetingKey)
  })

  it('ошибка одного сегмента прелоада не мешает остальным и не ломает ▶', async () => {
    mockMp3SingleFlight('Индекс Мосбиржи')
    setup()
    await waitFor(() => expect(vi.mocked(loadMp3).mock.calls.length).toBe(4))
    fireEvent.click(screen.getByText('PLAY'))
    await waitFor(() => expect(speechMock.speakCustom).toHaveBeenCalledWith('Приветствие', expect.any(Array)))
  })

  it('гость: прелоадит приветствие без ожидания ленты, в тексте есть гостевой CTA', async () => {
    setup({ isLoggedIn: false, withFeed: false, withImoex: false, withCalendar: false })
    await waitFor(() => expect(vi.mocked(loadMp3).mock.calls.length).toBe(1))
    expect(vi.mocked(loadMp3).mock.calls[0][0]).toContain('Войдите в аккаунт')
    expect(fetchUserTags).not.toHaveBeenCalled()
  })

  it('гейты: provider=browser, kill-switch и юзер без тегов НЕ вызывают loadMp3', async () => {
    setup({ provider: 'browser' })
    await waitFor(() => expect(fetchTodayCascadesGreeting).toHaveBeenCalled())
    expect(loadMp3).not.toHaveBeenCalled()
    cleanup()
    vi.clearAllMocks()
    vi.mocked(loadMp3).mockResolvedValue(new Blob(['x']))

    setup({ serviceEnabled: false })
    await waitFor(() => expect(fetchTodayCascadesGreeting).toHaveBeenCalled())
    expect(loadMp3).not.toHaveBeenCalled()
    cleanup()
    vi.clearAllMocks()
    vi.mocked(loadMp3).mockResolvedValue(new Blob(['x']))

    // Авторизован без тегов (и пока теги грузятся) — «Радио молчит», прелоад молчит
    vi.mocked(fetchUserTags).mockResolvedValue([])
    setup({ withFeed: false })
    await waitFor(() => expect(fetchTodayCascadesGreeting).toHaveBeenCalled())
    expect(loadMp3).not.toHaveBeenCalled()
  })

  it('смена speech.rate до клика прогревает новый ключ; после ▶ (consumed / isSpeaking) прелоад не повторяется', async () => {
    const { client, rerender } = setup({ rate: 1.05 })
    await waitFor(() => expect(vi.mocked(loadMp3).mock.calls.length).toBe(4))

    speechMock.rate = 1.2
    rerenderWithClient(client, { rerender } as ReturnType<typeof render>)
    await waitFor(() => expect(vi.mocked(loadMp3).mock.calls.length).toBe(8))
    expect(vi.mocked(loadMp3).mock.calls.slice(4).every((c) => c[2] === 1.2)).toBe(true)

    fireEvent.click(screen.getByText('PLAY'))
    await waitFor(() => expect(speechMock.speakCustom).toHaveBeenCalled())
    speechMock.isSpeaking = true
    rerenderWithClient(client, { rerender } as ReturnType<typeof render>)
    rerenderWithClient(client, { rerender } as ReturnType<typeof render>)
    expect(vi.mocked(loadMp3).mock.calls.length).toBe(8)
  })
})
