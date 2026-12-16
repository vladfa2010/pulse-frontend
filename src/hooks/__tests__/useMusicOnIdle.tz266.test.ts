/**
 * ТЗ-266 — unit-тесты useMusicOnIdle: метаданные currentTrack, skip (⏭),
 * pause/resume, resume после новости и гашение по userStopped (TZ-75).
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { renderHook, act, cleanup } from '@testing-library/react'

const mocks = vi.hoisted(() => {
  const mockAudio = {
    src: '',
    paused: true,
    onended: null as (() => void) | null,
    onerror: null as (() => void) | null,
    play: vi.fn(function (this: any) {
      this.paused = false
      return Promise.resolve()
    }),
    pause: vi.fn(function (this: any) {
      this.paused = true
    }),
    removeAttribute: vi.fn(function (this: any, name: string) {
      if (name === 'src') this.src = ''
    }),
  }
  return {
    mockAudio,
    speech: {
      isSpeaking: false,
      queue: [] as Array<{ item: { id: string } }>,
      speakCustom: vi.fn(),
      userStopped: false,
    },
    adminFlag: true,
    apiGet: vi.fn(),
    fadeOutMusic: vi.fn((onComplete?: () => void, durationMs = 1500) => {
      if (onComplete) setTimeout(onComplete, durationMs)
    }),
    fadeInMusic: vi.fn(),
    stopMusicGain: vi.fn(),
  }
})

vi.mock('@/contexts/SpeechContext', () => ({
  useSpeechContext: () => mocks.speech,
}))

vi.mock('@/hooks/useRadioConfig', () => ({
  useRadioConfig: () => ({ radio_music_enabled: mocks.adminFlag }),
}))

vi.mock('@/contexts/AudioContextContext', () => ({
  useAudioContext: () => ({ ready: true }),
}))

vi.mock('@/lib/api', () => ({
  api: { get: (...args: any[]) => mocks.apiGet(...args) },
}))

vi.mock('@/services/audioContext', () => ({
  getMusicElement: () => mocks.mockAudio,
  fadeOutMusic: (...args: any[]) => mocks.fadeOutMusic(...(args as [() => void, number])),
  fadeInMusic: (...args: any[]) => mocks.fadeInMusic(...args),
  stopMusicGain: () => mocks.stopMusicGain(),
}))

import { useMusicOnIdle } from '../useMusicOnIdle'

const TRACK_A = {
  url: '/api/radio/music/file/a.mp3',
  title: 'Night Drive',
  year: 2021,
  genre: 'synthwave',
  tempo: 'medium',
}

const TRACK_B = {
  url: '/api/radio/music/file/b.mp3',
  title: 'Sunrise',
  year: 2024,
  genre: 'ambient',
  tempo: 'slow',
}

async function flushMicrotasks() {
  await Promise.resolve()
  await Promise.resolve()
}

async function advance(ms: number) {
  await act(async () => {
    vi.advanceTimersByTime(ms)
    await flushMicrotasks()
  })
}

async function startPlayingTrack(rerender: () => void) {
  // 1-й fetch → speakCustom('Музыкальная пауза')
  await advance(0)
  expect(mocks.speech.speakCustom).toHaveBeenCalledTimes(1)

  // Интро-фраза встала в очередь как custom-... и закончилась
  mocks.speech = {
    ...mocks.speech,
    isSpeaking: true,
    queue: [{ item: { id: 'custom-intro-1' } }],
  }
  rerender()
  mocks.speech = { ...mocks.speech, isSpeaking: false, queue: [] }
  rerender()
  await advance(0)
  expect(mocks.mockAudio.src).toBe(TRACK_A.url)
}

describe('useMusicOnIdle (ТЗ-266)', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    vi.clearAllMocks()
    mocks.mockAudio.src = ''
    mocks.mockAudio.paused = true
    mocks.mockAudio.onended = null
    mocks.mockAudio.onerror = null
    mocks.speech = {
      isSpeaking: false,
      queue: [],
      speakCustom: vi.fn(),
      userStopped: false,
    }
    mocks.adminFlag = true
    mocks.apiGet.mockResolvedValue(TRACK_A)
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('currentTrack заполняется всеми метаданными из /radio/music/next после интро-фразы', async () => {
    const { result, rerender } = renderHook(() => useMusicOnIdle())
    await startPlayingTrack(rerender)

    expect(result.current.isPlaying).toBe(true)
    expect(result.current.paused).toBe(false)
    expect(result.current.currentTrack).toEqual({
      title: 'Night Drive',
      year: 2021,
      genre: 'synthwave',
      tempo: 'medium',
    })
  })

  it('skip: быстрый fade-out 300 мс → следующий трек без повтора интро-фразы', async () => {
    const { result, rerender } = renderHook(() => useMusicOnIdle())
    await startPlayingTrack(rerender)
    // До старта трека A было 2 вызова: проверка библиотеки (интро) + запуск трека A
    expect(mocks.apiGet).toHaveBeenCalledTimes(2)
    mocks.apiGet.mockResolvedValueOnce(TRACK_B)

    act(() => {
      result.current.skip()
    })
    expect(result.current.isPlaying).toBe(false)
    expect(mocks.apiGet).toHaveBeenCalledTimes(2) // fetch ещё не ушёл — идёт fade-out

    await advance(299)
    expect(mocks.apiGet).toHaveBeenCalledTimes(2)

    await advance(1)
    expect(mocks.fadeOutMusic).toHaveBeenLastCalledWith(expect.any(Function), 300)
    expect(mocks.apiGet).toHaveBeenCalledTimes(3)
    expect(mocks.mockAudio.src).toBe(TRACK_B.url)
    expect(result.current.isPlaying).toBe(true)
    expect(result.current.currentTrack).toEqual({
      title: 'Sunrise',
      year: 2024,
      genre: 'ambient',
      tempo: 'slow',
    })
    expect(mocks.speech.speakCustom).toHaveBeenCalledTimes(1) // интро не повторилось
  })

  it('skip в тишине (нет загруженного трека) — no-op', async () => {
    mocks.speech.userStopped = true
    const { result } = renderHook(() => useMusicOnIdle())
    await advance(0)

    act(() => {
      result.current.skip()
    })
    await advance(1000)

    expect(mocks.apiGet).not.toHaveBeenCalled()
    expect(mocks.fadeOutMusic).not.toHaveBeenCalled()
  })

  it('ручная пауза/продолжение не будит idle-эффект и сохраняет currentTrack', async () => {
    const { result, rerender } = renderHook(() => useMusicOnIdle())
    await startPlayingTrack(rerender)

    act(() => {
      result.current.togglePause()
    })
    expect(result.current.paused).toBe(true)
    expect(result.current.isPlaying).toBe(true)
    expect(result.current.currentTrack?.title).toBe('Night Drive')

    rerender()
    await advance(10000)
    expect(mocks.apiGet).toHaveBeenCalledTimes(2) // новый трек не запрашивался

    await act(async () => {
      result.current.togglePause()
      await flushMicrotasks()
    })
    expect(result.current.paused).toBe(false)
    expect(result.current.isPlaying).toBe(true)
    expect(result.current.currentTrack?.title).toBe('Night Drive')
  })

  it('новость прерывает трек → возврат в idle резюмит тот же трек с currentTrack', async () => {
    const { result, rerender } = renderHook(() => useMusicOnIdle())
    await startPlayingTrack(rerender)

    mocks.speech = {
      ...mocks.speech,
      isSpeaking: true,
      queue: [{ item: { id: 'news-1' } }],
    }
    rerender()
    await advance(1500)
    expect(result.current.isPlaying).toBe(false)
    expect(mocks.mockAudio.paused).toBe(true)
    expect(result.current.currentTrack?.title).toBe('Night Drive')

    mocks.speech = { ...mocks.speech, isSpeaking: false, queue: [] }
    rerender()
    await advance(0)

    expect(mocks.apiGet).toHaveBeenCalledTimes(2) // resume без нового fetch
    expect(mocks.mockAudio.src).toBe(TRACK_A.url)
    expect(result.current.isPlaying).toBe(true)
    expect(result.current.currentTrack?.title).toBe('Night Drive')
  })

  it('■ (userStopped) во время музыки гасит трек и не возобновляет его сам', async () => {
    const { result, rerender } = renderHook(() => useMusicOnIdle())
    await startPlayingTrack(rerender)

    mocks.speech = { ...mocks.speech, userStopped: true }
    rerender()
    await advance(1500)

    expect(result.current.isPlaying).toBe(false)
    expect(result.current.currentTrack).toBeNull()
    expect(mocks.mockAudio.paused).toBe(true)

    await advance(10000)
    rerender()
    await advance(0)
    expect(mocks.apiGet).toHaveBeenCalledTimes(2)
    expect(mocks.mockAudio.paused).toBe(true)
  })

  it('■ (userStopped) во время skip отменяет переключение: скипнутый трек не стартует и не резюмится', async () => {
    const { result, rerender } = renderHook(() => useMusicOnIdle())
    await startPlayingTrack(rerender)

    act(() => {
      result.current.skip()
    })
    mocks.speech = {
      ...mocks.speech,
      userStopped: true,
      isSpeaking: true,
      queue: [{ item: { id: 'news-1' } }],
    }
    rerender()
    await advance(1500)

    expect(mocks.apiGet).toHaveBeenCalledTimes(2)
    expect(mocks.stopMusicGain).toHaveBeenCalled()
    expect(result.current.currentTrack).toBeNull()

    mocks.speech = { ...mocks.speech, isSpeaking: false, queue: [] }
    rerender()
    await advance(5000)
    expect(mocks.apiGet).toHaveBeenCalledTimes(2)
    expect(mocks.mockAudio.src).not.toBe(TRACK_B.url)
  })
})
