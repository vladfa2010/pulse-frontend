/**
 * PULSE — Радио: шаг «Пока вас не было» — бакеты непрочитанного (ТЗ-256, задача 16;
 * ТЗ-257: sentinel «Вчера» (older) исключён — эфир не открывается многодневным хвостом).
 *
 * Источник: поле buckets из GET /api/news (unread, стр. 1 — тот же запрос,
 * который уже делает RadioPage). Только закрытые непросмотренные 6-часовые
 * слоты night/morning/day/evening (бэкенд уже исключает user_bucket_reads).
 * Хронология — по range_start.
 *
 * До 3 слотов полными репликами; остаток сворачивается в «И ещё K слотов…»
 * и НЕ архивируется (полная сводка остаётся на главной). spokenKeys — ровно
 * те слоты, которые ушли в эфир; архивация — по завершении проигрывания шага.
 */
import type { BucketPayload } from '@/types/news'
import type { RadioSegment } from '@/types/radio'
import { pluralNews, pluralSlots } from '../plural'

type RadioSlotKey = Exclude<BucketPayload['key'], 'older'>

const SLOT_TITLE: Record<RadioSlotKey, string> = {
  night: 'Ночью',
  morning: 'Утром',
  day: 'Днём',
  evening: 'Вечером',
}

const MAX_FULL_SLOTS = 3
/** Выраженный перевес тональности: разница ≥ 3 новостей */
const TONE_DELTA_MIN = 3

export interface BucketStep {
  segments: RadioSegment[]
  spokenKeys: string[]
}

function tonePhrase(sentiment: BucketPayload['sentiment']): string {
  const pos = Number(sentiment?.pos ?? 0)
  const neg = Number(sentiment?.neg ?? 0)
  // ТЗ-267 задача 10: «настрой позитивный», не телеграфное «тона позитивный»
  if (pos - neg >= TONE_DELTA_MIN) return ', настрой позитивный'
  if (neg - pos >= TONE_DELTA_MIN) return ', настрой негативный'
  return ''
}

export function buildBucketStep(buckets: BucketPayload[] | null | undefined): BucketStep | null {
  if (!buckets || buckets.length === 0) return null

  const ordered = [...buckets]
    .filter((b): b is BucketPayload & { key: RadioSlotKey } => b.key !== 'older' && Number(b.count) > 0)
    .sort((a, b) => new Date(a.range_start ?? 0).getTime() - new Date(b.range_start ?? 0).getTime())

  if (ordered.length === 0) return null

  const spoken = ordered.slice(0, MAX_FULL_SLOTS)
  // ТЗ-263: вводная рамка шага + пометка периода отсутствия в каждом слоте
  const segments: RadioSegment[] = [
    { role: 'single', text: 'Пока вас не было — пройдусь по времени, что накопилось.' },
    ...spoken.map((b): RadioSegment => {
      const title = SLOT_TITLE[b.key] ?? b.label
      const count = Number(b.count)
      const head = `${title}, пока вас не было, — ${count} ${pluralNews(count)}${tonePhrase(b.sentiment)}`
      const summary = (b.summary ?? '').trim().replace(/[.\s]+$/, '')
      const viral = Number(b.viral_stories) > 0 ? ` Виральных сюжетов: ${Number(b.viral_stories)}.` : ''
      if (summary) {
        return { role: 'single', text: `${head}. ${summary}.${viral}` }
      }
      const topTitle = (b.top_news?.[0]?.title ?? '').trim()
      return {
        role: 'single',
        text: topTitle ? `${head}, главное: ${topTitle}.${viral}` : `${head}.${viral}`,
      }
    }),
  ]

  const rest = ordered.length - spoken.length
  if (rest > 0) {
    segments.push({
      role: 'single',
      text: `И ещё ${rest} ${pluralSlots(rest)} — полная сводка на главной.`,
    })
  }

  return { segments, spokenKeys: spoken.map((b) => b.key) }
}
