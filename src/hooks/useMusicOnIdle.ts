/**
 * PULSE — Радио: фоновая музыка в «тишине» эфира (TZ70, WebAudio в TZ71).
 *
 * Триггер (все условия сразу):
 *   - enabled = adminFlag (radio_flags.music_enabled) && userFlag (localStorage)
 *   - !isSpeaking — нет активного TTS (эфир, интро-фраза, карточка)
 *   - queue.length === 0 — в очереди эфира ничего не висит (TZ-73: раньше
 *     смотрели на unreadCount, который никогда не сбрасывался после
 *     прослушивания → музыка не запускалась никогда)
 *   - !userStopped — юзер НЕ нажимал ■ стоп (TZ-75: «стоп значит стоп» —
 *     музыка играет только после ЕСТЕСТВЕННОГО окончания эфира; ручной стоп
 *     = тишина, пока юзер снова явно что-то не запустит)
 *
 * Сценарий: fetch /api/radio/music/next → { url: null } → тишина (БЕЗ фразы,
 * никаких следов функционала). Трек есть → один раз за idle-сессию фраза
 * ведущего (speakCustom, голос minimax_host_voice на бэке) → play().
 * Трек доиграл → следующий (без фразы). Прерывание (пришла новость / старт
 * эфира / флаг выключен) → fade-out gain 1.5 с (sample-precise, TZ71), pause.
 *
 * TZ71: единый WebAudio pipeline (services/audioContext.ts) — музыка идёт
 * через musicGain (default 0.3), а не через audio.volume. Прерывание НЕ
 * сбрасывает src/currentTime: возврат в idle → resume того же трека с того
 * же места (fade-in 3 с), новый fetch только при естественном окончании.
 *
 * ТЗ-266: currentTrack хранит метаданные трека (title/year/genre/tempo) для
 * GlobalPlayerBar и переживает interrupt→resume; skip() (⏭ плеера) гасит трек
 * быстрым fade-out 0.3 с и сразу запускает следующий без повтора интро-фразы.
 *
 * Прерывание на новой новости не запускает TTS — только глушит музыку.
 * Появление РЕАЛЬНЫХ новостей в queue (entry с item.id не 'custom-...') сбрасывает
 * introPlayedRef: после прочтения новостей idle-сессия музыки начнётся заново
 * с интро-фразы. Собственная интро-фраза (speakCustom, id 'custom-...') в
 * очереди лежит тоже — на неё сброс не реагирует, иначе фраза зацикливалась бы.
 *
 * Deps эффекта: enabled/isSpeaking/queue/userStopped/speakCustom/interrupt —
 * весь объект speech в deps перезапускал бы эффект на каждый рендер контекста
 * (аудит ревизии v1.1; TZ-73 добавил queue вместо unreadCount, TZ-75 — userStopped).
 */
import { useState, useEffect, useRef, useCallback } from 'react'
import { useSpeechContext } from '@/contexts/SpeechContext'
import { useRadioConfig } from '@/hooks/useRadioConfig'
import { useAudioContext } from '@/contexts/AudioContextContext'
import { useMusicUserFlag } from '@/lib/radio/musicUserFlag'
import { api } from '@/lib/api'
import {
  getMusicElement,
  fadeOutMusic,
  fadeInMusic,
  stopMusicGain,
} from '@/services/audioContext'
import { MUSIC_INTRO_PHRASES } from '@/lib/radio/config'

/** Быстрый fade-out при ручном переключении трека кнопкой ⏭ (ТЗ-266). */
const MUSIC_SKIP_FADE_OUT_MS = 300

interface MusicNextResponse {
  url: string | null
  title?: string
  year?: number
  tempo?: string
  genre?: string
}

export interface MusicTrackInfo {
  title: string | null
  year?: number
  genre?: string
  tempo?: string
}

export interface MusicOnIdleState {
  isPlaying: boolean
  /** ТЗ-51: ручная пауза музыки */
  paused: boolean
  /** ТЗ-266: метаданные текущего трека (null — трек не загружен) */
  currentTrack: MusicTrackInfo | null
  /** ТЗ-51: пауза/продолжить текущий трек */
  togglePause: () => void
  /** ТЗ-266: следующий трек немедленно (⏭ плеера). Интро-фраза не повторяется. */
  skip: () => void
}

export function useMusicOnIdle(): MusicOnIdleState {
  const speech = useSpeechContext()
  const radioConfig = useRadioConfig()
  const userFlag = useMusicUserFlag()
  const { ready: audioReady } = useAudioContext()

  const audioRef = useRef<HTMLAudioElement | null>(null)
  const [isPlaying, setIsPlaying] = useState(false)
  const [currentTrack, setCurrentTrack] = useState<MusicTrackInfo | null>(null)
  /** ТЗ-51: ручная пауза музыки. isPlaying при этом НЕ гасим —
   *  idle-эффект ниже спит по isPlaying, пауза его не будит. */
  const [paused, setPaused] = useState(false)
  /** Фраза ведущего звучит один раз за idle-сессию (не между треками и не при skip). */
  const introPlayedRef = useRef(false)
  /** Прерывание оставило src/currentTime нетронутыми — resume, а не новый fetch. */
  const resumePendingRef = useRef(false)
  /** ТЗ-266: идёт skip (fade-out + fetch) — idle-эффект не запускает параллельный fetch. */
  const skipInFlightRef = useRef(false)
  /** Поколение skip: инвалидирует отложенный fetch при interrupt/стопе/размонтировании. */
  const skipGenRef = useRef(0)

  const { isSpeaking, queue, speakCustom, userStopped } = speech
  const adminFlag = radioConfig.radio_music_enabled
  const enabled = adminFlag && userFlag

  // Единожды создаём <audio> канала music (подключён к musicGain в singleton).
  // preload='none' — не тянем файл до явного src.
  useEffect(() => {
    if (!audioReady) return
    const audio = getMusicElement()
    audio.onended = () => {
      resumePendingRef.current = false
      setIsPlaying(false)
      setPaused(false)
      setCurrentTrack(null)
    }
    audio.onerror = () => {
      resumePendingRef.current = false
      setIsPlaying(false)
      setPaused(false)
      setCurrentTrack(null)
    }
    audioRef.current = audio
    return () => {
      skipGenRef.current += 1
      skipInFlightRef.current = false
      audio.pause()
      audioRef.current = null
    }
  }, [audioReady])

  // Прерывание новостью (allowResume=true): fade-out gain → pause, src и
  // currentTime НЕ трём — resume того же треда с того же места при возврате
  // в idle (TZ71, решение #9/#10). Ручной ■ (allowResume=false, TZ-75/ТЗ-266):
  // музыкальная сессия завершается, трек не резюмится после следующего эфира.
  const interrupt = useCallback((resetIntro: boolean, allowResume = true) => {
    if (resetIntro) introPlayedRef.current = false
    const wasSkipping = skipInFlightRef.current
    skipGenRef.current += 1
    skipInFlightRef.current = false
    const audio = audioRef.current
    if (!audio || audio.paused) {
      // ТЗ-51: если юзер поставил музыку на паузу — сессия считается завершённой
      // (resumePending НЕ ставим): следующий idle начнёт новый трек с интро-фразой.
      stopMusicGain()
      resumePendingRef.current = false
      setIsPlaying(false)
      setPaused(false)
      setCurrentTrack(null)
      return
    }
    if (wasSkipping) {
      // ТЗ-266: скипнутый трек не возобновляем после новости/стопа
      stopMusicGain()
      resumePendingRef.current = false
      audio.pause()
      setIsPlaying(false)
      setPaused(false)
      setCurrentTrack(null)
      return
    }
    if (!allowResume) {
      resumePendingRef.current = false
      fadeOutMusic(() => {
        audio.pause()
        audio.removeAttribute('src')
        setIsPlaying(false)
        setPaused(false)
        setCurrentTrack(null)
      })
      return
    }
    resumePendingRef.current = true
    fadeOutMusic(() => {
      audio.pause()
      setIsPlaying(false)
      setPaused(false)
      // currentTrack сохраняем — при resume в idle трек продолжится с названием
    })
  }, [])

  // ТЗ-51: пауза/продолжить фоновой музыки. Gain не трогаем — только элемент.
  // Пока isPlaying=true, idle-эффект ниже не дёргается, поэтому ручная пауза
  // ничего не ломает в автоматике.
  const togglePause = useCallback(() => {
    if (skipInFlightRef.current) return
    const audio = audioRef.current
    if (!audio || !audio.src) return
    if (audio.paused) {
      audio
        .play()
        .then(() => setPaused(false))
        .catch((err: any) => {
          if (err?.name === 'NotAllowedError') {
            console.warn('[Music] resume blocked — autoplay policy. Нужен user gesture (клик/клавиша).')
          } else {
            console.error('[Music] resume failed:', err)
          }
        })
    } else {
      audio.pause()
      setPaused(true)
    }
  }, [])

  // ТЗ-266: ручной skip трека (⏭ в GlobalPlayerBar). Быстрый fade-out 0.3 с →
  // сброс src/метаданных → fetch следующего трека → обычный fade-in.
  // introPlayedRef НЕ сбрасываем: интро-фраза звучит раз за idle-сессию.
  const skip = useCallback(() => {
    const audio = audioRef.current
    if (!audio || !audio.src || skipInFlightRef.current) return
    if (!isPlaying && !paused) return

    const gen = ++skipGenRef.current
    skipInFlightRef.current = true
    resumePendingRef.current = false
    setPaused(false)
    setIsPlaying(false)

    fadeOutMusic(() => {
      if (skipGenRef.current !== gen) return
      audio.pause()
      audio.removeAttribute('src')
      setCurrentTrack(null)

      ;(async () => {
        try {
          const data = (await api.get('/radio/music/next')) as MusicNextResponse
          if (skipGenRef.current !== gen) return
          if (!data?.url) {
            console.warn('[Music] skip: /api/radio/music/next → url: null, следующий трек не найден.')
            return
          }

          fadeInMusic()
          audio.src = data.url
          let playFailed = false
          await audio.play().catch((err: any) => {
            playFailed = true
            if (err?.name === 'NotAllowedError') {
              console.warn('[Music] skip play() blocked — autoplay policy. Нужен user gesture.')
            } else {
              console.error('[Music] skip play() error:', err)
            }
          })
          if (skipGenRef.current !== gen) return
          if (playFailed) {
            stopMusicGain()
            audio.removeAttribute('src')
            return
          }
          setIsPlaying(true)
          setCurrentTrack({
            title: data.title || null,
            year: data.year,
            genre: data.genre,
            tempo: data.tempo,
          })
        } catch (err: any) {
          if (skipGenRef.current === gen) {
            console.error('[Music] skip не удался:', err?.message || err)
          }
        } finally {
          if (skipGenRef.current === gen) skipInFlightRef.current = false
        }
      })()
    }, MUSIC_SKIP_FADE_OUT_MS)
  }, [isPlaying, paused])

  // Главный эффект idle-детекции
  useEffect(() => {
    // TZ-73 S-1: idle = в эфире ничего не звучит и ничего не ждёт в очереди.
    // NB: собственная интро-фраза ТОЖЕ лежит в queue (speakCustom), поэтому
    // «новости в очереди» определяем по item.id, а не по длине queue —
    // иначе фраза сама себя перезапускала бы по кругу.
    // TZ-75: явный ■ стоп юзером — НЕ idle. «Стоп значит стоп»: музыка
    // играет только после ЕСТЕСТВЕННОГО окончания эфира, не после ручного стопа.
    const idle = !isSpeaking && queue.length === 0 && !userStopped
    const hasNews = queue.some((e) => !e.item.id.startsWith('custom-'))

    if (!enabled || !idle) {
      if (isPlaying || skipInFlightRef.current) interrupt(true, !userStopped)
      // Интро-флаг сбрасываем ТОЛЬКО когда в очереди появились РЕАЛЬНЫЕ новости
      // (hasNews) или музыка выключена. Сброс по !isSpeaking дал бы цикл:
      // фраза говорит → isSpeaking=true → сброс → фраза снова…
      if (!enabled || hasNews) introPlayedRef.current = false
      return
    }

    if (isPlaying || skipInFlightRef.current) return // трек звучит или уже переключается

    const audio = audioRef.current
    if (!audio) return

    // Resume после прерывания: тот же трек с того же места, fade-in 3 с
    if (resumePendingRef.current && audio.src) {
      resumePendingRef.current = false
      let cancelled = false
      fadeInMusic()
      audio.play()
        .then(() => {
          if (!cancelled) setIsPlaying(true)
        })
        .catch((err: any) => {
          // TZ-73 S-2: autoplay policy — предупреждаем в консоли, юзер увидит причину
          if (err?.name === 'NotAllowedError') {
            console.warn('[Music] resume blocked — autoplay policy. Нужен user gesture (клик/клавиша).')
          } else {
            console.error('[Music] resume failed:', err)
          }
        })
      return () => {
        cancelled = true
      }
    }

    let cancelled = false
    ;(async () => {
      try {
        const data = (await api.get('/radio/music/next')) as MusicNextResponse
        if (cancelled) return
        if (!data?.url) {
          // TZ-73 S-2: пустая папка — тишина, но с diagnóstикой в консоли
          console.warn(
            '[Music] /api/radio/music/next → url: null. ' +
            'Возможные причины: папка /opt/pulse/music/ пуста или admin flag = false. ' +
            'Проверьте: админ-таб Radio → Music Library.'
          )
          return
        }

        if (!introPlayedRef.current) {
          introPlayedRef.current = true
          // Голос фразы — minimax_host_voice (Михаил), как все speakCustom-блоки.
          // Эффект перезапустится, когда isSpeaking станет false после фразы;
          // интро-флаг НЕ сбрасываем (queue пуста — это не новости, а наша фраза).
          speakCustom('Музыкальная пауза', [
            { role: 'single', text: MUSIC_INTRO_PHRASES[Math.floor(Math.random() * MUSIC_INTRO_PHRASES.length)] },
          ])
          return
        }

        fadeInMusic() // gain мог остаться на 0 после жёсткой остановки
        audio.src = data.url
        let playFailed = false
        await audio.play().catch((err: any) => {
          playFailed = true
          if (err?.name === 'NotAllowedError') {
            console.warn(
              '[Music] audio.play() blocked — autoplay policy. ' +
              'Нужен user gesture (клик/клавиша/касание); музыка запустится после первого взаимодействия.'
            )
          } else {
            console.error('[Music] play() неожиданная ошибка:', err)
          }
        })
        if (playFailed) {
          stopMusicGain()
          if (!cancelled) audio.removeAttribute('src')
          return
        }
        if (!cancelled) {
          setIsPlaying(true)
          setCurrentTrack({
            title: data.title || null,
            year: data.year,
            genre: data.genre,
            tempo: data.tempo,
          })
        }
      } catch (err: any) {
        // TZ-73 S-2: сеть/бэк — логируем, эфир не ломаем
        console.error('[Music] idle-запуск музыки не удался:', err?.message || err)
      }
    })()

    return () => {
      cancelled = true
    }
  }, [enabled, isSpeaking, queue, userStopped, isPlaying, speakCustom, interrupt])

  return { isPlaying, paused, currentTrack, togglePause, skip }
}

export default useMusicOnIdle
