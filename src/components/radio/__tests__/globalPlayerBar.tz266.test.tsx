/**
 * ТЗ-266 — unit-тесты GlobalPlayerBar: единый статус речи и фоновой музыки,
 * управление активным контуром (⏸/▶, ⏭, ■, ♪).
 */
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router'

const mocks = vi.hoisted(() => ({
  speech: {
    isSpeaking: false,
    paused: false,
    current: null as any,
    currentSpeaker: null as string | null,
    queue: [] as any[],
    togglePause: vi.fn(),
    skip: vi.fn(),
    stopAll: vi.fn(),
  },
  music: {
    isPlaying: false,
    paused: false,
    currentTrack: null as any,
    togglePause: vi.fn(),
    skip: vi.fn(),
  },
}))

vi.mock('@/contexts/SpeechContext', () => ({
  useSpeechContext: () => mocks.speech,
}))

vi.mock('@/contexts/MusicContext', () => ({
  useMusic: () => mocks.music,
}))

vi.mock('@/contexts/AudioContextContext', () => ({
  useAudioContext: () => ({ ready: true }),
}))

vi.mock('@/services/audioContext', () => ({
  resumeAudio: vi.fn(),
}))

vi.mock('@/lib/radio/share', () => ({
  shareText: vi.fn(async () => 'copied'),
}))

import { GlobalPlayerBar } from '../GlobalPlayerBar'

function renderBar(props: React.ComponentProps<typeof GlobalPlayerBar> = { visible: true }) {
  return render(
    <MemoryRouter initialEntries={['/feed']}>
      <GlobalPlayerBar visible {...props} />
    </MemoryRouter>
  )
}

describe('GlobalPlayerBar (ТЗ-266)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.speech = {
      isSpeaking: false,
      paused: false,
      current: null,
      currentSpeaker: null,
      queue: [],
      togglePause: vi.fn(),
      skip: vi.fn(),
      stopAll: vi.fn(),
    }
    mocks.music = {
      isPlaying: false,
      paused: false,
      currentTrack: null,
      togglePause: vi.fn(),
      skip: vi.fn(),
    }
  })

  afterEach(() => {
    cleanup()
    document.body.style.paddingBottom = ''
  })

  it('играет музыка, речь молчит → ON AIR, бейдж ♪ МУЗЫКА, название с жанром/годом, живой эквалайзер', () => {
    mocks.music = {
      ...mocks.music,
      isPlaying: true,
      currentTrack: { title: 'Night Drive', genre: 'synthwave', year: 2021, tempo: 'medium' },
    }
    const { container } = renderBar()

    expect(screen.getByText('ON AIR')).toBeTruthy()
    expect(screen.getByText('♪ МУЗЫКА')).toBeTruthy()
    expect(screen.queryByText('IDLE')).toBeNull()
    expect(screen.getByText('Night Drive')).toBeTruthy()
    expect(screen.getByText('· synthwave, 2021')).toBeTruthy()

    const bars = container.querySelectorAll('.radio-eq-bar')
    expect(bars.length).toBe(5)
    bars.forEach((bar) => {
      expect((bar as HTMLElement).style.animationPlayState).toBe('running')
    })
  })

  it('кнопки во время музыки: ⏸ → music.togglePause, ⏭ → music.skip, ♪ → music.togglePause, ■ → speech.stopAll', () => {
    mocks.music = {
      ...mocks.music,
      isPlaying: true,
      currentTrack: { title: 'Night Drive', genre: 'synthwave', year: 2021 },
    }
    renderBar()

    fireEvent.click(screen.getByTitle('Пауза музыки'))
    expect(mocks.music.togglePause).toHaveBeenCalledTimes(1)
    expect(mocks.speech.togglePause).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTitle('Следующий трек'))
    expect(mocks.music.skip).toHaveBeenCalledTimes(1)
    expect(mocks.speech.skip).not.toHaveBeenCalled()

    const setItemSpy = vi.spyOn(Storage.prototype, 'setItem')
    fireEvent.click(screen.getByTitle('Пауза трека'))
    expect(mocks.music.togglePause).toHaveBeenCalledTimes(2)
    expect(setItemSpy).not.toHaveBeenCalled()
    setItemSpy.mockRestore()

    const stopBtn = screen.getByTitle('Остановить эфир') as HTMLButtonElement
    expect(stopBtn.disabled).toBe(false)
    fireEvent.click(stopBtn)
    expect(mocks.speech.stopAll).toHaveBeenCalledTimes(1)
  })

  it('музыка на паузе → жёлтый ПАУЗА, эквалайзер paused, ▶ и ♪ продолжают трек', () => {
    mocks.music = {
      ...mocks.music,
      isPlaying: true,
      paused: true,
      currentTrack: { title: 'Night Drive' },
    }
    const { container } = renderBar()

    expect(screen.getByText('ПАУЗА')).toBeTruthy()
    expect(screen.queryByText('ON AIR')).toBeNull()
    expect(screen.getByText('♪ МУЗЫКА')).toBeTruthy()
    container.querySelectorAll('.radio-eq-bar').forEach((bar) => {
      expect((bar as HTMLElement).style.animationPlayState).toBe('paused')
    })

    fireEvent.click(screen.getByTitle('Продолжить музыку'))
    fireEvent.click(screen.getByTitle('Продолжить трек'))
    expect(mocks.music.togglePause).toHaveBeenCalledTimes(2)
  })

  it('приоритет речи над музыкой: заголовок карточки, спикер, ⏸/⏭ управляют речью', () => {
    mocks.speech = {
      ...mocks.speech,
      isSpeaking: true,
      current: { item: { title: 'ЦБ поднял ставку' }, label: 'СВЕЖЕЕ' },
      currentSpeaker: 'host',
    }
    mocks.music = {
      ...mocks.music,
      isPlaying: true,
      currentTrack: { title: 'Night Drive' },
    }
    renderBar()

    expect(screen.getByText('ЦБ поднял ставку')).toBeTruthy()
    expect(screen.queryByText('Night Drive')).toBeNull()
    expect(screen.queryByText('♪ МУЗЫКА')).toBeNull()
    expect(screen.getByText('ВЕДУЩИЙ')).toBeTruthy()

    fireEvent.click(screen.getByTitle('Пауза'))
    expect(mocks.speech.togglePause).toHaveBeenCalledTimes(1)
    expect(mocks.music.togglePause).not.toHaveBeenCalled()

    fireEvent.click(screen.getByTitle('Следующая'))
    expect(mocks.speech.skip).toHaveBeenCalledTimes(1)
    expect(mocks.music.skip).not.toHaveBeenCalled()
  })

  it('тишина обоих контуров → IDLE, ⏭ / ■ / ♪ disabled, ▶ запускает эфир', () => {
    const onStartBroadcast = vi.fn()
    renderBar({ radioMode: true, visible: true, unreadCount: 3, onStartBroadcast })

    expect(screen.getByText('IDLE')).toBeTruthy()
    expect(screen.getByText('Эфир свободен · непрочитано 3')).toBeTruthy()
    expect((screen.getByTitle('Следующая') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTitle('Остановить эфир') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByTitle(/Фоновая музыка не играет/) as HTMLButtonElement).disabled).toBe(true)

    fireEvent.click(screen.getByTitle('Запустить эфир · 3'))
    expect(onStartBroadcast).toHaveBeenCalledTimes(1)
    expect(mocks.music.togglePause).not.toHaveBeenCalled()
  })
})
