/**
 * =============================================================================
 * PULSE — Радио: локальный конфиг юзера (ТЗ-44, задача 2)
 * =============================================================================
 *
 * Порт radio-app/src/lib/config.ts по ТЗ-44: удалены minimaxKey, userTags,
 * voiceProvider, minimaxHostVoice, minimaxGuestVoice, readModeDefault,
 * autoReadDefault (провайдер/голоса/режим по умолчанию — серверные флаги,
 * ТЗ-42; интересы — реальные теги юзера; kill-switch авточтения — блок
 * blocks.autoRead). Ключ localStorage — pulse-radio-config-v1.
 *
 * Хранится в localStorage (useRadioLocalConfig), переживает reload,
 * «сбросить к заводским» — reset().
 */
import type { RadioReadMode } from '@/types/radio'

/** блоки, из которых собирается эфир */
export interface RadioBlocks {
  ticker: boolean
  watchlist: boolean
  calendar: boolean
  radio: boolean
  summary: boolean
  beep: boolean
  autoRead: boolean
  /** ТЗ-251: блок «Самое виральное за сегодня» в эфире */
  viral: boolean
}

export type RadioNewsPace = 'fast' | 'normal' | 'slow'

export interface RadioLocalConfig {
  blocks: RadioBlocks
  /** порог свежих новостей для саммари рынка */
  threshold: number
  /** как часто прилетают новости (скорость ленты) */
  newsPace: RadioNewsPace
  /** сколько непрочитанных читать при «запуске эфира» */
  broadcastLimit: number
  /** сколько сюжетов включать в персональное саммари */
  summaryTopN: number
}

export const DEFAULT_RADIO_LOCAL_CONFIG: RadioLocalConfig = {
  blocks: {
    ticker: true,
    watchlist: true,
    calendar: true,
    radio: true,
    summary: true,
    beep: true,
    // Дефолт включён (по решению владельца, 2026-09-23): каждая SSE-новость
    // автоматически встаёт в очередь озвучки. Защита от «нажал плей — прилетело
    // прямо много» — кулдаун 30 с после ▶ Эфир и лимит очереди 30 (ТЗ-47).
    // Юзер может выключить тумблером «Автоплей новых» в настройках эфира (ТЗ-49).
    autoRead: true,
    // ТЗ-251: блок «Самое виральное за сегодня» — дефолт включён.
    viral: true,
  },
  threshold: 50,
  newsPace: 'normal',
  broadcastLimit: 8,
  summaryTopN: 4,
}

/** диапазон задержки между новостями, мс */
export const PACE_MS: Record<RadioNewsPace, [number, number]> = {
  fast: [3500, 3000],
  normal: [8000, 7000],
  slow: [18000, 12000],
}

export const BLOCK_META: { key: keyof RadioBlocks; title: string; hint: string }[] = [
  { key: 'ticker', title: 'Бегущая строка', hint: 'марки с заголовками под шапкой' },
  { key: 'watchlist', title: 'Наблюдение', hint: 'котировки слева' },
  { key: 'calendar', title: 'Календарь', hint: 'события дня: ставки, CPI, отчётности, отсечки' },
  { key: 'radio', title: 'Панель эфира', hint: 'ON AIR, очередь, настройки голоса' },
  { key: 'summary', title: 'Панель саммари', hint: 'своё саммари + саммари рынка с порогом' },
  { key: 'beep', title: '«Пилик»', hint: 'звуковой сигнал о новой новости' },
  { key: 'viral', title: 'Виральное', hint: 'Топ самых обсуждаемых сюжетов за сегодня в эфире' },
]

export const RADIO_CONFIG_KEY = 'pulse-radio-config-v1'

/** режимы эфира — для сегментов-переключателей в настройках */
export const READ_MODES: [RadioReadMode, string][] = [
  ['text', 'текст'],
  ['reflect', 'мысли'],
  ['podcast', 'подкаст'],
]

// ═══ TZ70: фоновая музыка между блоками новостей ═══
/** Фраза ведущего (minimax_host_voice) перед первым треком idle-сессии.
 *  Между треками фразы нет; повтор — только после прерывания idle-сессии. */
export const MUSIC_INTRO_PHRASES = [
  'Отлично, всё прочитали. Пока ждём следующую новость — музыкальная пауза.',
  'Новости на сегодня закончились. Пока тишина — послушаем музыку.',
  // ТЗ-267 задача 5: «пауза/паузу» не эхом
  'Эфир на паузе — заполним её треком.',
] as const

/** Плавное затухание при прерывании: volume 1.0 → 0 за 30 шагов по 50 мс */
export const MUSIC_FADE_OUT_MS = 1500

// ═══ TZ71: WebAudio pipeline (music/sfx/tts в одном миксе) ═══
/** Default gain'ы каналов общего AudioContext. Музыка — тихо на фоне (0.3);
 *  SFX-cue и голос ведущего — полный уровень. */
export const PULSE_AUDIO_GAIN_MUSIC = 0.3
export const PULSE_AUDIO_GAIN_SFX = 1.0
export const PULSE_AUDIO_GAIN_TTS = 1.0
/** Возврат музыки после новости — мягче, чем затухание (радио-стиль). */
export const PULSE_AUDIO_MUSIC_FADE_IN_MS = 3000
