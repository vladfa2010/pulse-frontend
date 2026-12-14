/**
 * PULSE — Радио: чистая сборка стартового блока эфира (ТЗ-258).
 *
 * Вынесена из RadioPage, чтобы прелоад (warm-start на маунте) и startBroadcast
 * использовали ОДИН И ТОТ ЖЕ код и один и тот же замороженный снэпшот текста —
 * иначе пересборка с новым счётчиком/случайным MOOD дала бы другой ключ mp3Cache.
 *
 * Чистая функция: НЕ вызывает new Date() и Math.random() — `now` и
 * `moodOverride` передаёт вызывающий код из снэпшота сессии.
 */
import type { BucketPayload } from '@/types/news'
import type { RadioCalendarEvent, RadioNewsItem, RadioSegment } from '@/types/radio'
import { buildGreeting } from './greeting'
import { nextEventLine } from './calendarAdapter'
import { buildIndexSegments, type IndexQuoteData } from './adapters/indexAdapter'
import { buildBucketStep, type BucketStep } from './adapters/bucketsAdapter'

export interface OpeningBlock {
  greeting: RadioSegment[]
  imoex?: RadioSegment[]
  calendarLine?: RadioSegment[]
  bucketStep: BucketStep | null
  /** Для loadMp3: приветствие + IMOEX? + календарная строка? + вводный сегмент бакетов (ТЗ-263, ≤ 4). */
  preloadSegments: RadioSegment[]
}

/**
 * Сворачивание перепечаток каскада + сортировка по max score + лимит эфира.
 * Точный перенос логики startBroadcast (ТЗ-251/ТЗ-53): pickedCount в приветствии
 * обязан совпадать с реальной очередью новостей (до вычитания pickedIds саммари).
 */
export function pickBroadcastNews(feed: RadioNewsItem[], broadcastLimit: number): RadioNewsItem[] {
  const unreadAll = [...feed].sort((a, b) => b.score - a.score)
  const byCluster = new Map<string, RadioNewsItem[]>()
  const singles: RadioNewsItem[] = []
  for (const n of unreadAll) {
    if (n.clusterId && (n.clusterSize ?? 0) > 1) {
      const arr = byCluster.get(n.clusterId) ?? []
      arr.push(n)
      byCluster.set(n.clusterId, arr)
    } else {
      singles.push(n)
    }
  }
  const collapsed: RadioNewsItem[] = [
    ...[...byCluster.values()].map((g) =>
      g.reduce((a, b) => ((a.clusterPosition ?? 99) <= (b.clusterPosition ?? 99) ? a : b))
    ),
    ...singles,
  ]
  const collapsedWithScore = collapsed.map((rep) => {
    const grp = rep.clusterId ? byCluster.get(rep.clusterId) : null
    const maxScore = grp ? Math.max(...grp.map((g) => g.score)) : rep.score
    return { ...rep, score: maxScore }
  })
  return collapsedWithScore.sort((a, b) => b.score - a.score).slice(0, broadcastLimit)
}

export function buildOpeningBlock(opts: {
  feed: RadioNewsItem[]
  broadcastLimit: number
  now: Date
  isLoggedIn: boolean
  moodOverride?: string
  indexQuote?: IndexQuoteData | null
  calendarEvents?: RadioCalendarEvent[]
  buckets?: BucketPayload[] | null
}): OpeningBlock {
  const {
    feed,
    broadcastLimit,
    now,
    isLoggedIn,
    moodOverride,
    indexQuote,
    calendarEvents = [],
    buckets,
  } = opts

  const unreadCount = feed.length
  const pickedCount = pickBroadcastNews(feed, broadcastLimit).length
  const greetingText = buildGreeting(unreadCount, pickedCount, now, isLoggedIn, moodOverride)
  const greeting: RadioSegment[] = [{ role: 'single', text: greetingText }]

  const imoex = indexQuote ? buildIndexSegments(indexQuote) : undefined
  const calLine = nextEventLine(calendarEvents, now)
  const calendarLine: RadioSegment[] | undefined = calLine
    ? [{ role: 'single', text: calLine }]
    : undefined
  const bucketStep = buildBucketStep(buckets)

  const preloadSegments: RadioSegment[] = [
    ...greeting,
    ...(imoex ?? []),
    ...(calendarLine ?? []),
    ...(bucketStep?.segments.slice(0, 1) ?? []),
  ]

  return { greeting, imoex, calendarLine, bucketStep, preloadSegments }
}

/**
 * Прогрессивная догрузка опциональных шагов ДО клика (ТЗ-258, ревью тимлида):
 * заполняет только ещё отсутствующие IMOEX и календарную строку. Приветствие
 * (со случайным MOOD) и бакеты НЕ пересобираются — их mp3-ключи остаются прежними.
 */
export function withOpeningMeta(
  prev: OpeningBlock,
  opts: { indexQuote?: IndexQuoteData | null; calendarEvents?: RadioCalendarEvent[]; now: Date }
): OpeningBlock {
  const imoex = prev.imoex ?? (opts.indexQuote ? buildIndexSegments(opts.indexQuote) : undefined)
  let calendarLine = prev.calendarLine
  if (!calendarLine && opts.calendarEvents) {
    const line = nextEventLine(opts.calendarEvents, opts.now)
    if (line) calendarLine = [{ role: 'single', text: line }]
  }
  return {
    ...prev,
    imoex,
    calendarLine,
    preloadSegments: [
      ...prev.greeting,
      ...(imoex ?? []),
      ...(calendarLine ?? []),
      ...(prev.bucketStep?.segments.slice(0, 1) ?? []),
    ],
  }
}
