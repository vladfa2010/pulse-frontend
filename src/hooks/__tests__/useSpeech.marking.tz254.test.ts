/**
 * ТЗ-254 → ТЗ-262 — unit-тесты marking-логики useSpeech (end-семантика).
 *
 * Покрытие:
 *   1. Minimax: пометка только по onended последнего сегмента, не по play()
 *   2. Minimax: многосегментная карточка не помечается после промежуточного сегмента
 *   3. Minimax: пауза и resume (togglePause) НЕ помечают — резюм ≠ дослушал
 *   4. Minimax: play() reject → пауза без пометки; retry play() — тоже без пометки до onended
 *   5. Minimax: stopAll() → нет пометки, устаревший onended мёртв по genRef
 *   6. Minimax: skip() → пропущенная не помечается, следующая дослушанная — помечается
 *   7. Minimax: speakCustom (isCustom) → onComplete вызван, onEntryEnd НЕ вызван
 *   8. Minimax: пауза при загрузке сегмента (audioRef === null) + enqueue + resume
 *   9. Browser: utterance.onstart НЕ помечает, utterance.onend помечает один раз
 *  10. Browser: speakCustom (isCustom) → onEntryEnd НЕ вызван
 *
 * Мокаем: loadMp3 (mp3Cache), getTtsElement (audioContext), speechSynthesis.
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
    play: vi.fn(),
    pause: vi.fn(),
  }
  return {
    loadMp3: vi.fn(),
    getTtsElement: vi.fn(() => mockAudio),
    mockAudio,
    speechSynthesis: {
      speak: vi.fn(),
      cancel: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      getVoices: vi.fn(() => []),
      paused: false,
      speaking: false,
      onvoiceschanged: null as any,
    },
  }
})

vi.mock('@/lib/radio/mp3Cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/radio/mp3Cache')>()),
  loadMp3: (...args: any[]) => mocks.loadMp3(...args),
}))

vi.mock('@/services/audioContext', () => ({
  getTtsElement: () => mocks.getTtsElement(),
}))

Object.defineProperty(window, 'speechSynthesis', {
  value: mocks.speechSynthesis,
  writable: true,
})

URL.createObjectURL = vi.fn(() => 'blob:mock-url')
URL.revokeObjectURL = vi.fn()

const utterances: any[] = []
;(window as any).SpeechSynthesisUtterance = class {
  text: string
  voice: any = null
  lang = ''
  rate = 1
  pitch = 1
  onstart: any = null
  onend: any = null
  onerror: any = null
  constructor(text: string) {
    this.text = text
    utterances.push(this)
  }
}

import { useSpeech } from '../useSpeech'
import type { RadioNewsItem } from '@/types/radio'

function makeItem(id: string): RadioNewsItem {
  return {
    id,
    time: '2026-12-13T10:00:00Z',
    title: `Новость ${id}`,
    text: 'Текст новости',
    source: 'РБК',
    url: 'https://example.com',
    tags: [],
    score: 7,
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

function makeSegment(text: string) {
  return { role: 'single' as const, text }
}

async function flushAll() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 100))
  })
}

async function endCurrentAudioSegment() {
  const onended = mocks.mockAudio.onended
  expect(onended).toBeTruthy()
  await act(async () => {
    onended!()
    await Promise.resolve()
  })
  await flushAll()
}

describe('ТЗ-262 — marking по завершении карточки в useSpeech', () => {
  let onEntryEnd: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    utterances.length = 0
    onEntryEnd = vi.fn()
    mocks.mockAudio.paused = true
    mocks.mockAudio.onended = null
    mocks.mockAudio.onerror = null
    mocks.mockAudio.play.mockReset()
    mocks.mockAudio.pause.mockReset()
    mocks.speechSynthesis.speak.mockReset()
    mocks.speechSynthesis.cancel.mockReset()
  })

  afterEach(() => {
    cleanup()
  })

  describe('minimax-путь', () => {
    function setupMinimax() {
      const blob = new Blob(['fake-mp3'], { type: 'audio/mpeg' })
      mocks.loadMp3.mockResolvedValue(blob)
      mocks.mockAudio.play.mockImplementation(() => {
        mocks.mockAudio.paused = false
        return Promise.resolve()
      })
      mocks.mockAudio.pause.mockImplementation(() => {
        mocks.mockAudio.paused = true
      })
    }

    it('1. play() resolved НЕ помечает; пометка по onended последнего сегмента (1 раз)', async () => {
      setupMinimax()
      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'minimax' }))

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })
      await flushAll()

      expect(mocks.mockAudio.play).toHaveBeenCalledTimes(1)
      expect(onEntryEnd).not.toHaveBeenCalled()
      expect(result.current.current?.item.id).toBe('n1')

      await endCurrentAudioSegment()

      expect(onEntryEnd).toHaveBeenCalledTimes(1)
      expect(onEntryEnd).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }))
      expect(result.current.current).toBeNull()
      expect(result.current.queue).toHaveLength(0)
    })

    it('2. многосегментная карточка (reflect) помечается только после последнего сегмента', async () => {
      setupMinimax()
      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'minimax' }))

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'reflect')
      })
      await flushAll()

      await endCurrentAudioSegment()
      expect(onEntryEnd).not.toHaveBeenCalled()
      expect(result.current.current?.item.id).toBe('n1')

      await endCurrentAudioSegment()
      expect(onEntryEnd).toHaveBeenCalledTimes(1)
      expect(onEntryEnd).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }))
    })

    it('3. пауза на 2-й секунде и resume НЕ помечают; пометка только после дослушивания', async () => {
      setupMinimax()
      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'minimax' }))

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })
      await flushAll()

      await act(async () => {
        result.current.togglePause()
      })
      expect(result.current.paused).toBe(true)
      expect(onEntryEnd).not.toHaveBeenCalled()

      await act(async () => {
        result.current.togglePause()
      })
      await flushAll()
      expect(result.current.paused).toBe(false)
      expect(mocks.mockAudio.play).toHaveBeenCalledTimes(2)
      expect(onEntryEnd).not.toHaveBeenCalled()

      await endCurrentAudioSegment()
      expect(onEntryEnd).toHaveBeenCalledTimes(1)
    })

    it('4. play() reject → пауза без пометки; retry play() тоже без пометки до onended', async () => {
      setupMinimax()
      mocks.mockAudio.play
        .mockRejectedValueOnce(new DOMException('NotAllowedError'))
        .mockImplementationOnce(() => {
          mocks.mockAudio.paused = false
          return Promise.resolve()
        })

      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'minimax' }))
      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })
      await flushAll()

      expect(result.current.paused).toBe(true)
      expect(onEntryEnd).not.toHaveBeenCalled()

      await act(async () => {
        result.current.togglePause()
      })
      await flushAll()
      expect(result.current.paused).toBe(false)
      expect(onEntryEnd).not.toHaveBeenCalled()

      await endCurrentAudioSegment()
      expect(onEntryEnd).toHaveBeenCalledTimes(1)
    })

    it('5. stopAll() посреди карточки → нет пометки; устаревший onended игнорируется', async () => {
      setupMinimax()
      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'minimax' }))

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })
      await flushAll()
      const staleOnEnded = mocks.mockAudio.onended!

      await act(async () => {
        result.current.stopAll()
      })
      expect(result.current.userStopped).toBe(true)
      expect(result.current.current).toBeNull()

      await act(async () => {
        staleOnEnded()
        await Promise.resolve()
      })
      await flushAll()
      expect(onEntryEnd).not.toHaveBeenCalled()
    })

    it('6. skip() → пропущенная карточка не помечается, дослушанная следующая — помечается', async () => {
      setupMinimax()
      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'minimax' }))

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 2', 'text')
        result.current.enqueue(makeItem('n2'), 'эфир · 2 из 2', 'text')
      })
      await flushAll()
      const staleOnEnded = mocks.mockAudio.onended!

      await act(async () => {
        result.current.skip()
      })
      await flushAll()

      expect(onEntryEnd).not.toHaveBeenCalled()
      expect(result.current.current?.item.id).toBe('n2')

      await act(async () => {
        staleOnEnded()
        await Promise.resolve()
      })
      expect(onEntryEnd).not.toHaveBeenCalled()

      await endCurrentAudioSegment()
      expect(onEntryEnd).toHaveBeenCalledTimes(1)
      expect(onEntryEnd).toHaveBeenCalledWith(expect.objectContaining({ id: 'n2' }))
    })

    it('7. speakCustom (isCustom) доигрывает до конца → onComplete вызван, onEntryEnd НЕ вызван', async () => {
      setupMinimax()
      const onComplete = vi.fn()
      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'minimax' }))

      await act(async () => {
        result.current.speakCustom('Пока вас не было', [makeSegment('Ночная сводка')], onComplete)
      })
      await flushAll()
      await endCurrentAudioSegment()

      expect(onComplete).toHaveBeenCalledTimes(1)
      expect(onEntryEnd).not.toHaveBeenCalled()
    })

    it('8. пауза во время загрузки сегмента (audioRef === null) + enqueue + resume: звук ждёт resume, новости не теряются', async () => {
      setupMinimax()
      let resolveFirst!: (b: Blob) => void
      const firstLoad = new Promise<Blob>((r) => {
        resolveFirst = r
      })
      mocks.loadMp3.mockReset()
      mocks.loadMp3
        .mockImplementationOnce(() => firstLoad)
        .mockResolvedValue(new Blob(['fake-mp3'], { type: 'audio/mpeg' }))

      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'minimax' }))
      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 2', 'text')
      })
      expect(result.current.current?.item.id).toBe('n1')
      expect(mocks.mockAudio.play).not.toHaveBeenCalled()

      // Пауза до резолва loadMp3 (audioRef ещё null) → genRef не бампится
      await act(async () => {
        result.current.togglePause()
      })
      expect(result.current.paused).toBe(true)

      // SSE-новость на паузе пополняет очередь, новых загрузок не запускает
      await act(async () => {
        result.current.enqueue(makeItem('n2'), 'автоэфир', 'text')
      })
      expect(result.current.queue.map((q) => q.item.id)).toEqual(['n1', 'n2'])

      // Сегмент n1 догрузился на паузе — play() НЕ вызывается
      await act(async () => {
        resolveFirst(new Blob(['fake-mp3'], { type: 'audio/mpeg' }))
        await firstLoad
      })
      await flushAll()
      expect(mocks.mockAudio.play).not.toHaveBeenCalled()
      expect(result.current.paused).toBe(true)
      expect(onEntryEnd).not.toHaveBeenCalled()

      // Resume → играет n1, затем n2; обе помечаются только по завершении
      await act(async () => {
        result.current.togglePause()
      })
      await flushAll()
      expect(mocks.mockAudio.play).toHaveBeenCalledTimes(1)
      expect(onEntryEnd).not.toHaveBeenCalled()

      await endCurrentAudioSegment()
      expect(onEntryEnd).toHaveBeenCalledTimes(1)
      expect(onEntryEnd).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'n1' }))

      await endCurrentAudioSegment()
      expect(onEntryEnd).toHaveBeenCalledTimes(2)
      expect(onEntryEnd).toHaveBeenLastCalledWith(expect.objectContaining({ id: 'n2' }))
    })
  })

  describe('browser-путь', () => {
    it('9. utterance.onstart НЕ помечает; utterance.onend последнего сегмента помечает один раз', async () => {
      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'browser' }))

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })

      const u = utterances[utterances.length - 1]
      expect(u).toBeTruthy()

      await act(async () => {
        u.onstart?.()
      })
      expect(onEntryEnd).not.toHaveBeenCalled()

      await act(async () => {
        u.onend?.()
        await Promise.resolve()
      })
      await flushAll()

      expect(onEntryEnd).toHaveBeenCalledTimes(1)
      expect(onEntryEnd).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }))
    })

    it('10. browser speakCustom (isCustom) доигрывает → onEntryEnd НЕ вызван', async () => {
      const onComplete = vi.fn()
      const { result } = renderHook(() => useSpeech({ onEntryEnd, provider: 'browser' }))

      await act(async () => {
        result.current.speakCustom('Саммари рынка', [makeSegment('Обзор рынка')], onComplete)
      })
      const u = utterances[utterances.length - 1]

      await act(async () => {
        u.onstart?.()
        u.onend?.()
        await Promise.resolve()
      })
      await flushAll()

      expect(onComplete).toHaveBeenCalledTimes(1)
      expect(onEntryEnd).not.toHaveBeenCalled()
    })
  })
})
