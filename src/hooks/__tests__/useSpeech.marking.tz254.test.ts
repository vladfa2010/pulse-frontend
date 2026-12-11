/**
 * ТЗ-254 — unit-тесты marking-логики useSpeech.
 *
 * Покрытие:
 *   1. play() отклонён → пауза, БЕЗ пометки
 *   2. retry play() после паузы → пометка срабатывает
 *   3. isCustom (speakCustom) → пометка НЕ срабатывает
 *   4. browser utterance.onstart → пометка срабатывает
 *   5. Пометка — один раз на запись (entryMarkedRef)
 *
 * Мокаем: loadMp3 (mp3Cache), getTtsElement (audioContext), speechSynthesis.
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { renderHook, act } from '@testing-library/react'

// ─── Моки ───────────────────────────────────────────────────────────────────

const mocks = vi.hoisted(() => {
  // Мок audio-элемента с управляемым play()
  const mockAudio = {
    src: '',
    paused: true,
    onended: null as any,
    onerror: null as any,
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

// Мок speechSynthesis на window
Object.defineProperty(window, 'speechSynthesis', {
  value: mocks.speechSynthesis,
  writable: true,
})

// Мок URL.createObjectURL — в jsdom не работает без мока
URL.createObjectURL = vi.fn(() => 'blob:mock-url')
URL.revokeObjectURL = vi.fn()

// Мок SpeechSynthesisUtterance — захватываем экземпляры для триггера onstart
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

// ─── Фабрики ────────────────────────────────────────────────────────────────

function makeItem(id: string): RadioNewsItem {
  return {
    id,
    time: '2026-12-06T10:00:00Z',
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

/** Flush всех микротасков + макротасков (loadMp3 → .then → play → .then) */
async function flushAll() {
  await act(async () => {
    await new Promise((r) => setTimeout(r, 50))
  })
}

// ─── Тесты ──────────────────────────────────────────────────────────────────

describe('ТЗ-254 — marking-логика useSpeech', () => {
  let onEntryStart: ReturnType<typeof vi.fn>

  beforeEach(() => {
    vi.clearAllMocks()
    utterances.length = 0
    onEntryStart = vi.fn()
    mocks.mockAudio.paused = true
    mocks.mockAudio.play.mockReset()
    mocks.mockAudio.pause.mockReset()
    mocks.speechSynthesis.speak.mockReset()
    mocks.speechSynthesis.cancel.mockReset()
  })

  // ─── Minimax-путь ──────────────────────────────────────────────────────

  describe('minimax-путь', () => {
    function setupMinimax() {
      const blob = new Blob(['fake-mp3'], { type: 'audio/mpeg' })
      mocks.loadMp3.mockResolvedValue(blob)
      // play() по умолчанию — успех
      mocks.mockAudio.play.mockResolvedValue(undefined)
    }

    it('1. play() отклонён → пауза, БЕЗ пометки', async () => {
      setupMinimax()
      mocks.mockAudio.play.mockRejectedValue(new DOMException('NotAllowedError'))

      const { result } = renderHook(() =>
        useSpeech({ onEntryStart, provider: 'minimax' })
      )

      // Enqueue новость — эфир стартует
      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })
      // Даём промисам loadMp3 + play() отработать
      await flushAll()

      // Пометка НЕ вызвана
      expect(onEntryStart).not.toHaveBeenCalled()
      // Движок встал на паузу
      expect(result.current.paused).toBe(true)
    })

    it('2. retry play() после паузы → пометка срабатывает', async () => {
      setupMinimax()
      // Первый play() — reject, второй — успех
      mocks.mockAudio.play
        .mockRejectedValueOnce(new DOMException('NotAllowedError'))
        .mockResolvedValueOnce(undefined)

      const { result } = renderHook(() =>
        useSpeech({ onEntryStart, provider: 'minimax' })
      )

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })
      await flushAll()

      // После reject — пауза, пометки нет
      expect(onEntryStart).not.toHaveBeenCalled()
      expect(result.current.paused).toBe(true)

      // Юзер жмёт ▶ (togglePause) — retry play()
      mocks.mockAudio.paused = true // audio в паузе
      await act(async () => {
        result.current.togglePause()
      })
      await flushAll()

      // Пометка сработала
      expect(onEntryStart).toHaveBeenCalledTimes(1)
      expect(onEntryStart).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }))
      expect(result.current.paused).toBe(false)
    })

    it('3. play() успех → пометка срабатывает один раз', async () => {
      setupMinimax()

      const { result } = renderHook(() =>
        useSpeech({ onEntryStart, provider: 'minimax' })
      )

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })
      await flushAll()

      expect(onEntryStart).toHaveBeenCalledTimes(1)
      expect(onEntryStart).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }))
    })

    it('4. isCustom (speakCustom) → пометка НЕ срабатывает', async () => {
      setupMinimax()

      const { result } = renderHook(() =>
        useSpeech({ onEntryStart, provider: 'minimax' })
      )

      // speakCustom — псевдозапись (саммари)
      await act(async () => {
        result.current.speakCustom('Персональное саммари', [makeSegment('Текст саммари')])
      })
      await flushAll()

      // Пометка НЕ вызвана — isCustom
      expect(onEntryStart).not.toHaveBeenCalled()
    })

    it('5. Пометка — один раз на запись (entryMarkedRef)', async () => {
      setupMinimax()

      const { result } = renderHook(() =>
        useSpeech({ onEntryStart, provider: 'minimax' })
      )

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })
      await flushAll()

      expect(onEntryStart).toHaveBeenCalledTimes(1)

      // Симулируем повторный вызов markEntryIfNeeded (например, через togglePause)
      // — не должно быть второй пометки
      mocks.mockAudio.paused = true
      await act(async () => {
        result.current.togglePause()
      })
      await flushAll()

      // Всё ещё 1 — entryMarkedRef не дал повторить
      expect(onEntryStart).toHaveBeenCalledTimes(1)
    })
  })

  // ─── Браузерный путь ───────────────────────────────────────────────────

  describe('browser-путь', () => {
    it('6. utterance.onstart → пометка срабатывает', async () => {
      const { result } = renderHook(() =>
        useSpeech({ onEntryStart, provider: 'browser' })
      )

      await act(async () => {
        result.current.enqueue(makeItem('n1'), 'эфир · 1 из 1', 'text')
      })

      // speechSynthesis.speak вызван — захватываем utterance
      expect(mocks.speechSynthesis.speak).toHaveBeenCalled()
      const u = utterances[utterances.length - 1]
      expect(u).toBeTruthy()

      // До onstart — пометки нет
      expect(onEntryStart).not.toHaveBeenCalled()

      // Триггерим onstart (звук пошёл)
      await act(async () => {
        u.onstart?.()
      })

      expect(onEntryStart).toHaveBeenCalledTimes(1)
      expect(onEntryStart).toHaveBeenCalledWith(expect.objectContaining({ id: 'n1' }))
    })

    it('7. browser isCustom → пометка НЕ срабатывает', async () => {
      const { result } = renderHook(() =>
        useSpeech({ onEntryStart, provider: 'browser' })
      )

      await act(async () => {
        result.current.speakCustom('Саммари рынка', [makeSegment('Обзор рынка')])
      })

      const u = utterances[utterances.length - 1]
      expect(u).toBeTruthy()

      await act(async () => {
        u.onstart?.()
      })

      // isCustom — пометки нет
      expect(onEntryStart).not.toHaveBeenCalled()
    })
  })
})
