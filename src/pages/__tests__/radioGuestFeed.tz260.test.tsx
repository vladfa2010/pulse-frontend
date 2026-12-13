/**
 * =============================================================================
 * PULSE — ТЗ-260: гостевой эфир из публичной ленты /news/global
 * =============================================================================
 *
 * Прогон: npx vitest run src/pages/__tests__/radioGuestFeed.tz260.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import RadioPage from '@/pages/RadioPage'
import { useAuth } from '@/hooks/useAuth'
import { useRadioConfig } from '@/hooks/useRadioConfig'
import { api } from '@/lib/api'
import { loadMp3 } from '@/lib/radio/mp3Cache'
import { fetchIndexQuote } from '@/lib/radio/adapters/indexAdapter'
import { fetchTodayCascadesGreeting, fetchViralTop } from '@/lib/radio/viralAdapter'
import { fetchUserTags } from '@/lib/radio/tagMap'
import { getCalendar } from '@/lib/calendarApi'
import { DEFAULT_RADIO_LOCAL_CONFIG } from '@/lib/radio/config'
import { DEFAULT_RADIO_CONFIG } from '@/hooks/useRadioConfig'
import type { RadioNewsItem, RadioSegment } from '@/types/radio'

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

const newsFeedMock = vi.fn()

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn().mockResolvedValue({}) },
}))
vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }))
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
vi.mock('@/components/radio/NewsFeed', () => ({
  NewsFeed: (props: { items: RadioNewsItem[]; readIds: ReadonlySet<string> }) => {
    newsFeedMock(props)
    return <div data-testid="news-feed-count">{props.items.length}</div>
  },
}))
vi.mock('@/components/radio/QueuePanel', () => ({ QueuePanel: () => null }))
vi.mock('@/components/radio/CalendarPanel', () => ({ CalendarPanel: () => null }))
vi.mock('@/components/radio/SummaryBar', () => ({
  SummaryBar: ({ onReadPersonal }: { onReadPersonal: () => void }) => (
    <button onClick={onReadPersonal}>PERSONAL</button>
  ),
}))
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

const GLOBAL_ARTICLES = [
  {
    id: 'g1',
    title_ru: 'Одиночная новость',
    summary_ru: 'Текст один',
    source: 'РБК',
    published_at: '2026-12-11T10:00:00.000Z',
    sentiment_score: -0.5,
  },
  {
    id: 'g2',
    title_ru: 'Главная новость каскада',
    summary_ru: 'Текст каскада',
    source: 'ТАСС',
    published_at: '2026-12-11T10:05:00.000Z',
    sentiment_score: 0.9,
    cluster_id: 'c1',
    cluster_size: 2,
    cluster_position: 1,
  },
  {
    id: 'g3',
    title_ru: 'Перепечатка каскада',
    summary_ru: 'Текст перепечатки',
    source: 'Интерфакс',
    published_at: '2026-12-11T10:06:00.000Z',
    sentiment_score: 0.4,
    cluster_id: 'c1',
    cluster_size: 2,
    cluster_position: 2,
  },
]

const USER_ARTICLES = [
  {
    id: 'u1',
    title_ru: 'Новость по тегу Сбер',
    summary_ru: 'Текст по Сберу',
    source: 'РБК',
    published_at: '2026-12-11T10:00:00.000Z',
    sentiment_score: 0.7,
    matched_tags: ['t1'],
  },
]

function setup(opts: { isLoggedIn?: boolean; globalError?: boolean } = {}) {
  const { isLoggedIn = false, globalError = false } = opts

  vi.mocked(useAuth).mockReturnValue({ isLoggedIn, user: null, isLoading: false } as any)
  vi.mocked(useRadioConfig).mockReturnValue({
    ...DEFAULT_RADIO_CONFIG,
    radio_voice_provider: 'minimax',
    radio_service_enabled: true,
  })
  vi.mocked(fetchUserTags).mockResolvedValue([{ tag_id: 't1', tag_name: 'Сбер' }])
  vi.mocked(getCalendar).mockResolvedValue({
    server_date: '2026-12-11',
    generated_at: '2026-12-11T00:00:00.000Z',
    stale: false,
    days: [],
  })
  vi.mocked(fetchTodayCascadesGreeting).mockResolvedValue(null)
  vi.mocked(fetchViralTop).mockResolvedValue(null)
  vi.mocked(fetchIndexQuote).mockResolvedValue(null)
  vi.mocked(loadMp3).mockResolvedValue(new Blob(['mp3']))

  vi.mocked(api.get).mockImplementation(async (url: string) => {
    if (url === '/news/global') {
      if (globalError) throw new Error('500')
      return { articles: GLOBAL_ARTICLES, total: null, page: 1, hasMore: false }
    }
    if (url === '/news') return { articles: USER_ARTICLES, buckets: [] }
    if (url === '/user/summary?hours=12') return { summary: 'Личная сводка' }
    if (url === '/user/summary-global') return { summary: 'Общая сводка' }
    throw new Error(`unexpected GET ${url}`)
  })

  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <RadioPage />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { client }
}

function fireEntryEnd(item: Partial<RadioNewsItem> & { id: string }) {
  const calls = speechMock.updateOptions.mock.calls
  const opts = calls[calls.length - 1][0] as { onEntryEnd: (i: { id: string }) => void }
  act(() => opts.onEntryEnd(item))
}

describe('ТЗ-260: гостевой эфир из /news/global', () => {
  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    speechMock.isSpeaking = false
    speechMock.paused = false
    speechMock.rate = 1.05
    speechMock.speakCustom.mockReturnValue(undefined)
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('гость: лента с /news/global, счётчик с учётом кластеров, очередь в эфир, ноль /news и 401-запросов', async () => {
    setup({ isLoggedIn: false })

    await waitFor(() => expect(screen.getByTestId('news-feed-count').textContent).toBe('3'))
    const getUrls = vi.mocked(api.get).mock.calls.map((c) => c[0])
    expect(getUrls).toContain('/news/global')
    expect(getUrls).not.toContain('/news')
    expect(getUrls).not.toContain('/user/summary-global')
    expect(fetchUserTags).not.toHaveBeenCalled()

    // Warm-start ждёт ленту: 3 статьи → 2 новости в приветствии после коллапса кластера
    await waitFor(() => expect(vi.mocked(loadMp3).mock.calls.length).toBeGreaterThan(0))
    expect(String(vi.mocked(loadMp3).mock.calls[0][0])).toContain('Собрал 2 главные новости — начну с самого важного')
    expect(String(vi.mocked(loadMp3).mock.calls[0][0])).toContain('Войдите в аккаунт')

    fireEvent.click(screen.getByText('PLAY'))
    await waitFor(() => expect(speechMock.enqueue).toHaveBeenCalledTimes(2))

    const titles = speechMock.enqueue.mock.calls.map((c) => (c[0] as RadioNewsItem).title)
    expect(titles).toEqual(['Главная новость каскада', 'Одиночная новость'])
    expect(speechMock.enqueue.mock.calls[0][1]).toBe('эфир · 1 из 2 · сюжет из 2 источника')
    expect(speechMock.enqueue.mock.calls[1][1]).toBe('эфир · 2 из 2')

    const calls = speechMock.speakCustom.mock.calls as Array<[string, RadioSegment[]]>
    expect(calls.find((c) => c[0] === 'Приветствие')![1][0].text).toContain('Собрал 2 главные новости')
    expect(calls.some((c) => c[0] === 'Повестка дня')).toBe(true)
    expect(calls.some((c) => c[0] === 'Персональное саммари')).toBe(false)
    expect(calls.some((c) => c[0] === 'Пока вас не было')).toBe(false)

    // Маркировка прочитанного у гостя — только локальный readIds, без POST /news/:id/read
    vi.mocked(api.post).mockClear()
    fireEntryEnd({ id: 'g2' })
    await waitFor(() => {
      const lastProps = newsFeedMock.mock.calls[newsFeedMock.mock.calls.length - 1][0]
      expect(lastProps.readIds.has('g2')).toBe(true)
    })
    expect(api.post).not.toHaveBeenCalled()

    // On-demand персональное саммари гостя тоже без /user/summary
    vi.mocked(api.get).mockClear()
    fireEvent.click(screen.getByText('PERSONAL'))
    expect(speechMock.speakCustom).toHaveBeenCalledWith('Персональное саммари', expect.any(Array))
    expect(vi.mocked(api.get).mock.calls.map((c) => c[0])).not.toContain('/user/summary?hours=12')
  })

  it('гость при ошибке /news/global: warm-start не зависает, эфир стартует без новостей и без POST', async () => {
    setup({ isLoggedIn: false, globalError: true })

    await waitFor(() => expect(vi.mocked(loadMp3).mock.calls.length).toBeGreaterThan(0))
    expect(String(vi.mocked(loadMp3).mock.calls[0][0])).toContain('Смотрю без персонализации')

    fireEvent.click(screen.getByText('PLAY'))
    await waitFor(() =>
      expect(speechMock.speakCustom).toHaveBeenCalledWith('Приветствие', expect.any(Array))
    )
    expect(speechMock.enqueue).not.toHaveBeenCalled()
    expect(api.post).not.toHaveBeenCalled()
  })

  it('авторизованный: лента с /news, /news/global не вызывается, onEntryEnd шлёт POST /news/:id/read', async () => {
    setup({ isLoggedIn: true })

    await waitFor(() => expect(screen.getByTestId('news-feed-count').textContent).toBe('1'))
    const getUrls = vi.mocked(api.get).mock.calls.map((c) => c[0])
    expect(getUrls).toContain('/news')
    expect(getUrls).not.toContain('/news/global')

    fireEvent.click(screen.getByText('PLAY'))
    await waitFor(() => expect(speechMock.enqueue).toHaveBeenCalledTimes(1))
    expect((speechMock.enqueue.mock.calls[0][0] as RadioNewsItem).id).toBe('u1')

    fireEntryEnd({ id: 'u1' })
    await waitFor(() =>
      expect(api.post).toHaveBeenCalledWith('/news/u1/read', {})
    )
  })
})
