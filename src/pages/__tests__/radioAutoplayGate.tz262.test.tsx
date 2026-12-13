/**
 * =============================================================================
 * PULSE — ТЗ-262: гейт автопотока SSE + пометка прочитанным по завершении
 * =============================================================================
 *
 * Интеграционный тест на РЕАЛЬНОМ SpeechProvider (useSpeech):
 *   - SSE вне активного эфира (!started / current=null / userStopped) → только
 *     в ленту (liveItems), без enqueue, без звука и без POST /read;
 *   - SSE в активном эфире (после кулдауна ТЗ-47) → в очередь и дочитывается;
 *   - SSE на паузе внутри эфира → очередь растёт, звук не стартует до resume;
 *   - пауза/резюм/скип/стоп → НЕТ POST /read; дослушанный каскад → POST для всех id группы.
 *
 * Прогон: npx vitest run src/pages/__tests__/radioAutoplayGate.tz262.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import RadioPage from '@/pages/RadioPage'
import { SpeechProvider, useSpeechContext } from '@/contexts/SpeechContext'
import { useAuth } from '@/hooks/useAuth'
import { useRadioConfig } from '@/hooks/useRadioConfig'
import { api } from '@/lib/api'
import { loadMp3 } from '@/lib/radio/mp3Cache'
import { fetchIndexQuote } from '@/lib/radio/adapters/indexAdapter'
import { fetchTodayCascadesGreeting, fetchViralTop } from '@/lib/radio/viralAdapter'
import { fetchUserTags } from '@/lib/radio/tagMap'
import { getCalendar } from '@/lib/calendarApi'
import { playSfxCueFromLibrary } from '@/lib/radio/sfx'
import { DEFAULT_RADIO_LOCAL_CONFIG } from '@/lib/radio/config'
import { DEFAULT_RADIO_CONFIG } from '@/hooks/useRadioConfig'
import type { RadioNewsItem } from '@/types/radio'

const mocks = vi.hoisted(() => {
  const mockAudio = {
    src: '',
    paused: true,
    onended: null as (() => void) | null,
    onerror: null as (() => void) | null,
    play: vi.fn(),
    pause: vi.fn(),
  }
  return {
    mockAudio,
    sseOnNews: null as ((item: RadioNewsItem) => void) | null,
    newsFeedProps: [] as Array<{ items: RadioNewsItem[]; readIds: ReadonlySet<string> }>,
  }
})

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn().mockResolvedValue({}) },
}))
vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }))
vi.mock('@/hooks/useRadioConfig', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/hooks/useRadioConfig')>()),
  useRadioConfig: vi.fn(),
}))
vi.mock('@/hooks/useRadioSse', () => ({
  useRadioSse: (opts: { enabled: boolean; onNews: (item: RadioNewsItem) => void }) => {
    if (opts.enabled) mocks.sseOnNews = opts.onNews
  },
}))
vi.mock('@/services/audioContext', () => ({
  getTtsElement: () => mocks.mockAudio,
}))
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
  loadMp3: vi.fn().mockResolvedValue(new Blob(['mp3'])),
}))
vi.mock('@/lib/radio/adapters/indexAdapter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/radio/adapters/indexAdapter')>()),
  fetchIndexQuote: vi.fn().mockResolvedValue(null),
}))
vi.mock('@/lib/radio/viralAdapter', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/radio/viralAdapter')>()),
  fetchTodayCascadesGreeting: vi.fn().mockResolvedValue(null),
  fetchViralTop: vi.fn().mockResolvedValue(null),
}))

vi.mock('@/components/radio/Header', () => ({ Header: () => null }))
vi.mock('@/components/radio/TickerBar', () => ({ TickerBar: () => null }))
vi.mock('@/components/radio/Watchlist', () => ({ Watchlist: () => null }))
vi.mock('@/components/radio/NewsFeed', () => ({
  NewsFeed: (props: { items: RadioNewsItem[]; readIds: ReadonlySet<string> }) => {
    mocks.newsFeedProps.push(props)
    return <div data-testid="feed-ids">{props.items.map((i) => i.id).join(',')}</div>
  },
}))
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

URL.createObjectURL = vi.fn(() => 'blob:mock-url')
URL.revokeObjectURL = vi.fn()

const USER_ARTICLES = [
  {
    id: 'u1',
    title_ru: 'Первая новость каскада',
    summary_ru: 'Текст первой',
    source: 'ТАСС',
    published_at: '2026-12-13T10:00:00.000Z',
    sentiment_score: 0.9,
    matched_tags: ['t1'],
    cluster_id: 'c1',
    cluster_size: 2,
    cluster_position: 1,
  },
  {
    id: 'u2',
    title_ru: 'Перепечатка каскада',
    summary_ru: 'Текст второй',
    source: 'РБК',
    published_at: '2026-12-13T10:01:00.000Z',
    sentiment_score: 0.4,
    matched_tags: ['t1'],
    cluster_id: 'c1',
    cluster_size: 2,
    cluster_position: 2,
  },
  {
    id: 'u3',
    title_ru: 'Одиночная новость',
    summary_ru: 'Текст третьей',
    source: 'Интерфакс',
    published_at: '2026-12-13T09:00:00.000Z',
    sentiment_score: 0.2,
    matched_tags: ['t1'],
  },
]

function makeSseItem(id: string): RadioNewsItem {
  return {
    id,
    time: '2026-12-13T12:00:00.000Z',
    title: `SSE ${id}`,
    text: 'Свежий текст',
    source: 'РБК',
    url: '',
    tags: ['Сбер'],
    score: 6,
    reprint: false,
    sources: ['РБК'],
    tagImpact: [],
    sentimentReasoning: '',
    clusterId: null,
    clusterSize: null,
    clusterPosition: null,
    clusterGrowing: null,
  }
}

function PlayerProbe() {
  const s = useSpeechContext()
  return (
    <div>
      <div data-testid="probe-current">{s.current?.item.id ?? 'none'}</div>
      <div data-testid="probe-queue">{s.queue.map((q) => q.item.id).join(',')}</div>
      <div data-testid="probe-paused">{String(s.paused)}</div>
      <div data-testid="probe-stopped">{String(s.userStopped)}</div>
      <button onClick={s.togglePause}>PROBE_PAUSE</button>
      <button onClick={s.skip}>PROBE_SKIP</button>
      <button onClick={s.stopAll}>PROBE_STOP</button>
    </div>
  )
}

function setup() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <SpeechProvider>
          <RadioPage />
          <PlayerProbe />
        </SpeechProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

async function flushAll() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 30))
  })
}

async function finishSegment() {
  const onended = mocks.mockAudio.onended
  expect(onended).toBeTruthy()
  await act(async () => {
    onended!()
    await Promise.resolve()
  })
  await flushAll()
}

async function fireSse(id: string) {
  expect(mocks.sseOnNews).toBeTruthy()
  await act(async () => {
    mocks.sseOnNews!(makeSseItem(id))
    await Promise.resolve()
  })
  await flushAll()
}

function readPosts(): string[] {
  return vi
    .mocked(api.post)
    .mock.calls.map((c) => c[0])
    .filter((u) => /\/news\/.+\/read/.test(u))
}

describe('ТЗ-262: гейт автопотока SSE и пометка по завершении', () => {
  let now: number

  beforeEach(() => {
    localStorage.clear()
    vi.clearAllMocks()
    mocks.sseOnNews = null
    mocks.newsFeedProps.length = 0
    mocks.mockAudio.paused = true
    mocks.mockAudio.onended = null
    mocks.mockAudio.onerror = null
    mocks.mockAudio.play.mockImplementation(() => {
      mocks.mockAudio.paused = false
      return Promise.resolve()
    })
    mocks.mockAudio.pause.mockImplementation(() => {
      mocks.mockAudio.paused = true
    })
    now = 1_765_600_000_000
    vi.spyOn(Date, 'now').mockImplementation(() => now)

    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: true, user: null, isLoading: false } as any)
    vi.mocked(useRadioConfig).mockReturnValue({
      ...DEFAULT_RADIO_CONFIG,
      radio_voice_provider: 'minimax',
      radio_default_mode: 'text',
      radio_service_enabled: true,
    })
    vi.mocked(fetchUserTags).mockResolvedValue([{ tag_id: 't1', tag_name: 'Сбер' }])
    vi.mocked(loadMp3).mockResolvedValue(new Blob(['mp3']))
    vi.mocked(fetchIndexQuote).mockResolvedValue(null)
    vi.mocked(fetchTodayCascadesGreeting).mockResolvedValue(null)
    vi.mocked(fetchViralTop).mockResolvedValue(null)
    vi.mocked(playSfxCueFromLibrary).mockResolvedValue(true)
    vi.mocked(api.post).mockResolvedValue({})
    vi.mocked(getCalendar).mockResolvedValue({
      server_date: '2026-12-13',
      generated_at: '2026-12-13T00:00:00.000Z',
      stale: false,
      days: [],
    })
    vi.mocked(api.get).mockImplementation(async (url: string) => {
      if (url === '/news') return { articles: USER_ARTICLES, buckets: [] }
      if (url === '/user/summary?hours=12') return { summary: 'Личная сводка по Сберу' }
      return {}
    })
  })

  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('гейт: !started и userStopped → SSE только в ленту, без очереди, звука и POST /read', async () => {
    setup()
    await waitFor(() => expect(screen.getByTestId('feed-ids').textContent).toContain('u1'))

    await fireSse('sse-idle')
    expect(screen.getByTestId('feed-ids').textContent).toContain('sse-idle')
    expect(screen.getByTestId('probe-queue').textContent).toBe('')
    expect(screen.getByTestId('probe-current').textContent).toBe('none')
    expect(mocks.mockAudio.play).not.toHaveBeenCalled()
    expect(playSfxCueFromLibrary).toHaveBeenCalled()

    fireEvent.click(screen.getByText('PROBE_STOP'))
    expect(screen.getByTestId('probe-stopped').textContent).toBe('true')
    await fireSse('sse-stopped')
    expect(screen.getByTestId('feed-ids').textContent).toContain('sse-stopped')
    expect(screen.getByTestId('probe-queue').textContent).toBe('')
    expect(mocks.mockAudio.play).not.toHaveBeenCalled()
    expect(readPosts()).toEqual([])
  })

  it('сценарий владельца: очередь доиграла (current=null) → новые SSE не запускают звук и не помечаются', async () => {
    localStorage.setItem('radio-started-v1', '1')
    setup()
    await waitFor(() => expect(screen.getByTestId('feed-ids').textContent).toContain('u1'))

    // До явного ▶ в этой сессии current === null — SSE не стартует эфир
    await fireSse('sse-before-start')
    expect(mocks.mockAudio.play).not.toHaveBeenCalled()

    fireEvent.click(screen.getByText('START'))
    now += 31_000
    await flushAll()

    for (let i = 0; i < 15 && screen.getByTestId('probe-current').textContent !== 'none'; i++) {
      await finishSegment()
    }
    expect(screen.getByTestId('probe-current').textContent).toBe('none')
    expect(screen.getByTestId('probe-queue').textContent).toBe('')
    // sse-before-start лежал в liveItems и вошёл в эфир только после явного ▶
    expect(readPosts().sort()).toEqual([
      '/news/sse-before-start/read',
      '/news/u1/read',
      '/news/u2/read',
      '/news/u3/read',
    ])

    vi.mocked(api.post).mockClear()
    mocks.mockAudio.play.mockClear()
    await fireSse('sse-after-end')

    expect(screen.getByTestId('feed-ids').textContent).toContain('sse-after-end')
    expect(screen.getByTestId('probe-current').textContent).toBe('none')
    expect(screen.getByTestId('probe-queue').textContent).toBe('')
    expect(mocks.mockAudio.play).not.toHaveBeenCalled()
    expect(readPosts()).toEqual([])
  })

  it('активный эфир: SSE на паузе пополняет очередь без старта звука, после resume дочитывается и помечается', async () => {
    setup()
    await waitFor(() => expect(screen.getByTestId('feed-ids').textContent).toContain('u1'))
    fireEvent.click(screen.getByText('PLAY'))
    now += 31_000
    await flushAll()

    for (let i = 0; i < 10 && screen.getByTestId('probe-current').textContent !== 'u1'; i++) {
      await finishSegment()
    }
    expect(screen.getByTestId('probe-current').textContent).toBe('u1')

    fireEvent.click(screen.getByText('PROBE_PAUSE'))
    expect(screen.getByTestId('probe-paused').textContent).toBe('true')
    mocks.mockAudio.play.mockClear()

    await fireSse('sse-live')
    expect(screen.getByTestId('probe-queue').textContent).toContain('sse-live')
    expect(mocks.mockAudio.play).not.toHaveBeenCalled()
    expect(readPosts()).toEqual([])

    fireEvent.click(screen.getByText('PROBE_PAUSE'))
    await flushAll()
    await finishSegment()
    expect(readPosts()).toEqual(expect.arrayContaining(['/news/u1/read', '/news/u2/read']))

    // sse-live в хвосте FIFO-очереди за u3 и «Повесткой дня»
    for (let i = 0; i < 5 && screen.getByTestId('probe-current').textContent !== 'sse-live'; i++) {
      await finishSegment()
    }
    expect(screen.getByTestId('probe-current').textContent).toBe('sse-live')
    await finishSegment()
    expect(readPosts()).toContain('/news/sse-live/read')
  })

  it('end-семантика: пауза/резюм/скип/стоп — без POST; дослушанный каскад помечает все id группы', async () => {
    setup()
    await waitFor(() => expect(screen.getByTestId('feed-ids').textContent).toContain('u1'))
    fireEvent.click(screen.getByText('PLAY'))
    now += 31_000
    await flushAll()

    for (let i = 0; i < 10 && screen.getByTestId('probe-current').textContent !== 'u1'; i++) {
      await finishSegment()
    }
    expect(screen.getByTestId('probe-current').textContent).toBe('u1')
    vi.mocked(api.post).mockClear()

    // Пауза на 2-й секунде + резюм — POST нет
    fireEvent.click(screen.getByText('PROBE_PAUSE'))
    await flushAll()
    fireEvent.click(screen.getByText('PROBE_PAUSE'))
    await flushAll()
    expect(readPosts()).toEqual([])

    // Дослушали u1 → помечены u1 и u2 (весь кластер)
    await finishSegment()
    await waitFor(() => expect(readPosts().sort()).toEqual(['/news/u1/read', '/news/u2/read']))

    // Следующая карточка u3 — скип → не помечается
    await waitFor(() => expect(screen.getByTestId('probe-current').textContent).toBe('u3'))
    fireEvent.click(screen.getByText('PROBE_SKIP'))
    await flushAll()
    expect(readPosts()).toEqual(['/news/u1/read', '/news/u2/read'])

    // Стоп на «Повестке дня» → больше никаких POST
    fireEvent.click(screen.getByText('PROBE_STOP'))
    await flushAll()
    expect(screen.getByTestId('probe-stopped').textContent).toBe('true')
    expect(readPosts()).toEqual(['/news/u1/read', '/news/u2/read'])
  })

  it('откат readIds при reject POST /news/:id/read: карточка и кластер остаются непрочитанными', async () => {
    vi.mocked(api.post).mockImplementation(async (url: string) => {
      if (url === '/news/u1/read') throw new Error('500')
      return {}
    })
    setup()
    await waitFor(() => expect(screen.getByTestId('feed-ids').textContent).toContain('u1'))
    fireEvent.click(screen.getByText('PLAY'))
    now += 31_000
    await flushAll()

    for (let i = 0; i < 10 && screen.getByTestId('probe-current').textContent !== 'u1'; i++) {
      await finishSegment()
    }
    expect(screen.getByTestId('probe-current').textContent).toBe('u1')

    // Дослушали u1 → POST /news/u1/read упал → оптимистичная пометка u1 и u2 откатывается
    await finishSegment()
    await waitFor(() => expect(api.post).toHaveBeenCalledWith('/news/u1/read', {}))
    await flushAll()

    const afterRollback = mocks.newsFeedProps[mocks.newsFeedProps.length - 1]
    expect(afterRollback.readIds.has('u1')).toBe(false)
    expect(afterRollback.readIds.has('u2')).toBe(false)
    expect(screen.getByTestId('feed-ids').textContent).toContain('u1')

    // Следующая карточка u3 с успешным POST помечается штатно
    expect(screen.getByTestId('probe-current').textContent).toBe('u3')
    await finishSegment()
    await waitFor(() => {
      const p = mocks.newsFeedProps[mocks.newsFeedProps.length - 1]
      expect(p.readIds.has('u3')).toBe(true)
      expect(p.readIds.has('u1')).toBe(false)
    })
  })
})
