/**
 * =============================================================================
 * PULSE — Радио: виральность и каскады (ТЗ-251)
 * =============================================================================
 *
 * Адаптеры публичных эндпоинтов каскадов для эфира. Все запросы — read-only,
 * кэшированные на бэке, 0 LLM-токенов. Ошибки → null (фолбэк, эфир не падает).
 */
import { api } from '@/lib/api'
import type { RadioSegment } from '@/types/radio'
import { pluralSources, pluralCascades, pluralCascadeCount, pluralHours, pluralMinutes } from './plural'

/** Топ вирального каскада для эфира */
export interface ViralTopItem {
  clusterId: string
  size: number
  lifeMin: number
  title: string
  source: string
  tags: string[]
  storyId: string | null
}

interface RawCascade {
  cluster_id: string
  size: number
  life_min: number
  first_news?: { title?: string; source?: string; published_at?: string }
  tags?: string[]
  story_id?: string | null
}

/** Инструмент каскада из /market/cascade-chart (реальная схема бэкенда, ТЗ-253) */
interface CascadeInstrument {
  tag_id: string
  tag_name: string
  symbol: string | null
  exchange_name?: string
  times: string[]          // ISO UTC (m5)
  ohlc: number[][]         // [open, close, low, high]
}

/** Ответ /market/cascade-chart (нормализованный) */
interface CascadeChartData {
  instruments: CascadeInstrument[]
  news_markers?: Array<{ published_at: string; title: string }>
}

/** Общий кэш 60 с сырого окна /market/cascades?window=24h (ТЗ-256: топ + сводка в приветствии) */
let rawCascadesCache: { at: number; data: RawCascade[] | null } | null = null
const CASCADES_TTL_MS = 60_000

/** Кэш 15 мин для /market/cascade-chart (по clusterId) */
const chartCache = new Map<string, { at: number; data: CascadeChartData | null }>()
const CHART_TTL_MS = 15 * 60_000

/** Сброс модульных кэшей (для тестов) */
export function resetViralAdapterCaches(): void {
  rawCascadesCache = null
  chartCache.clear()
}

/** Полуночь МСК текущих суток (ms UTC) — независимо от локальной tz браузера */
function mskMidnightMs(nowMs = Date.now()): number {
  const MSK_OFFSET_MS = 3 * 60 * 60 * 1000
  const DAY_MS = 24 * 60 * 60 * 1000
  return Math.floor((nowMs + MSK_OFFSET_MS) / DAY_MS) * DAY_MS - MSK_OFFSET_MS
}

async function fetchCascades24hRaw(): Promise<RawCascade[] | null> {
  const now = Date.now()
  if (rawCascadesCache && now - rawCascadesCache.at < CASCADES_TTL_MS) {
    return rawCascadesCache.data
  }
  try {
    const data = (await api.get('/market/cascades?window=24h')) as { cascades?: RawCascade[] }
    const list = data.cascades ?? []
    rawCascadesCache = { at: now, data: list }
    return list
  } catch {
    return null
  }
}

/**
 * GET /api/market/cascades?window=24h → топ-3 по size.
 * Фильтры: life_min >= 30 (не мгновенный всплеск), size >= 3.
 */
export async function fetchViralTop(): Promise<ViralTopItem[] | null> {
  const list = await fetchCascades24hRaw()
  if (!list) return null
  return list
    .filter((c) => c.size >= 3 && c.life_min >= 30)
    .sort((a, b) => b.size - a.size)
    .slice(0, 3)
    .map((c) => ({
      clusterId: c.cluster_id,
      size: c.size,
      lifeMin: c.life_min,
      title: c.first_news?.title ?? 'Без названия',
      source: c.first_news?.source ?? '',
      tags: c.tags ?? [],
      storyId: c.story_id ?? null,
    }))
}

/**
 * GET /api/market/cascade-chart?cluster_id=...
 * v2: нормализация кэш-hit — бэкенд при hit отдаёт {at, payload} вместо payload.
 */
export async function fetchCascadeChart(clusterId: string): Promise<CascadeChartData | null> {
  const now = Date.now()
  const cached = chartCache.get(clusterId)
  if (cached && now - cached.at < CHART_TTL_MS) {
    return cached.data
  }
  try {
    const body = (await api.get(`/market/cascade-chart?cluster_id=${encodeURIComponent(clusterId)}`)) as
      | CascadeChartData
      | { at: number; payload: CascadeChartData }
    // Нормализация обёртки {at, payload} (дефект бэкенда, фикс отдельным ТЗ)
    const data = (body as { payload?: CascadeChartData }).payload?.instruments
      ? (body as { payload: CascadeChartData }).payload
      : (body as CascadeChartData)
    const result = data?.instruments ? data : null
    chartCache.set(clusterId, { at: now, data: result })
    return result
  } catch {
    chartCache.set(clusterId, { at: now, data: null })
    return null
  }
}

/** Форматирование длительности каскада для озвучки */
function formatLifeMin(min: number): string {
  if (min < 60) return `${min} ${pluralMinutes(min)}`
  const h = Math.floor(min / 60)
  const m = min % 60
  if (m === 0) return `${h} ${pluralHours(h)}`
  return `${h} ${pluralHours(h)} ${m} ${pluralMinutes(m)}`
}

/** Движение цены от первой свечи после published_at до последней закрытой.
 *  ТЗ-253: работаем по реальной схеме times[]+ohlc[] (не candles[]). */
function priceMovement(inst: CascadeInstrument, publishedAt: string): { pct: number; direction: 'вырос' | 'упал' } | null {
  if (!inst.ohlc || inst.ohlc.length < 2 || !inst.times || inst.times.length < 2) return null
  const pubTs = new Date(publishedAt).getTime()
  // Первая свеча после публикации
  const startIdx = inst.times.findIndex((t) => new Date(t).getTime() >= pubTs)
  if (startIdx === -1 || startIdx >= inst.ohlc.length - 1) return null
  const startPrice = inst.ohlc[startIdx][0] // open
  const endPrice = inst.ohlc[inst.ohlc.length - 1][1] // close
  if (startPrice === 0) return null
  const pct = ((endPrice - startPrice) / startPrice) * 100
  if (Math.abs(pct) < 0.3) return null // ниже порога — молчим
  return {
    pct: Math.abs(pct),
    direction: pct >= 0 ? 'вырос' : 'упал',
  }
}

/**
 * Билдер сегментов «Самое виральное».
 * Детерминированный текст, без LLM.
 * ТЗ-253: обёрнут в try/catch — любое исключение → минимальный сегмент или [],
 * блок виральности никогда не должен прерывать эфир.
 */
export async function buildViralSegments(top: ViralTopItem[]): Promise<RadioSegment[]> {
  if (top.length === 0) return []
  try {
    return await buildViralSegmentsInner(top)
  } catch (err: any) {
    // ТЗ-253: любое исключение → минимальный сегмент, эфир не прерывается
    console.warn(`[ViralAdapter] buildViralSegments failed: ${err?.message?.slice(0, 80)}`)
    return [{ role: 'single', text: 'Самое обсуждаемое за последние сутки.' }]
  }
}

async function buildViralSegmentsInner(top: ViralTopItem[]): Promise<RadioSegment[]> {
  const segments: RadioSegment[] = []

  // Вводная фраза (ТЗ-256 задача 14: окно API — 24ч)
  segments.push({
    role: 'single',
    text: 'Самое обсуждаемое за последние сутки.',
  })

  // По каждому топу — фраза с котировочной связкой
  for (let i = 0; i < top.length; i++) {
    const item = top[i]
    const parts: string[] = []
    if (i === 0) {
      parts.push(`Первое место — ${item.title}, ${item.size} ${pluralSources(item.size)} за ${formatLifeMin(item.lifeMin)}.`)
    } else {
      parts.push(`${item.title}, ${item.size} ${pluralSources(item.size)}.`)
    }
    if (item.tags.length > 0) {
      parts.push(`Темы: ${item.tags.slice(0, 2).join(', ')}.`)
    }

    // Котировочная связка (задача 4): максимум для топ-3.
    // ТЗ-253: try/catch — падение графика одного каскада не убивает эфир.
    if (i < 3) {
      try {
        const chart = await fetchCascadeChart(item.clusterId)
        if (chart && chart.instruments.length > 0) {
          // Берём первый инструмент с движением >= 0.3%
          for (const inst of chart.instruments) {
            if (!inst.ohlc || inst.ohlc.length < 2) continue // ТЗ-253: защита на входе
            const pubAt = chart.news_markers?.[0]?.published_at
            if (!pubAt) continue
            const move = priceMovement(inst, pubAt)
            if (move) {
              // ТЗ-267 задача 7: голосом русское имя тега; symbol (тикер) —
              // только если тега нет (TTS читает «SBER» буквами)
              const name = inst.tag_name || inst.symbol
              parts.push(`С момента публикации ${name} ${move.direction} на ${move.pct.toFixed(1)}%.`)
              break
            }
          }
        }
      } catch (err: any) {
        console.warn(`[ViralAdapter] cascade-chart failed for ${item.clusterId}: ${err?.message?.slice(0, 80)}`)
        // Продолжаем без котировки — фраза уже есть
      }
    }

    segments.push({ role: 'single', text: parts.join(' ') })
  }

  return segments
}

/**
 * Утренний бриф виральности (задача 5).
 * GET /api/market/virality → ночная сводка; фолбэк — /cascades за сегодня.
 * Реальный payload скоупа — LLM-отчёт с ключами top_topics / virality_triggers /
 * ignition / tempo / summary (viralityAnalytics.ts). Озвучиваем summary.
 */
export async function fetchMorningViralBrief(): Promise<RadioSegment[] | null> {
  try {
    const data = (await api.get('/market/virality')) as {
      scopes?: {
        cascades_24h?: {
          summary?: string
          top_topics?: Array<{ title?: string; takeaway?: string }>
        } | null
      }
    }
    const scope = data.scopes?.cascades_24h
    if (scope?.summary) {
      return [{ role: 'single', text: `Виральность за ночь. ${scope.summary}` }]
    }
    // Если summary нет, но есть top_topics — озвучиваем первую тему
    if (scope?.top_topics && scope.top_topics.length > 0) {
      const first = scope.top_topics[0]
      if (first?.title) {
        return [{ role: 'single', text: `Виральность за ночь. Главная тема — ${first.title}.` }]
      }
    }
    return null
  } catch {
    return null
  }
}

/** Фолбэк утреннего брифа: /cascades за сегодня с 00:00 МСК */
export async function fetchMorningViralFallback(): Promise<RadioSegment[] | null> {
  const list = await fetchCascades24hRaw()
  if (!list) return null
  const mskMidnight = mskMidnightMs()
  const today = list.filter((c) => {
    const pub = c.first_news?.published_at
    return pub && new Date(pub).getTime() >= mskMidnight
  })

  if (today.length === 0) return null
  const top = [...today].sort((a, b) => b.size - a.size)[0]
  const text = `За сегодня ${today.length} ${pluralCascades(today.length)}, крупнейший — ${top.first_news?.title ?? 'без названия'} (${top.size} ${pluralSources(top.size)}).`
  return [{ role: 'single', text }]
}

/**
 * ТЗ-256 задача 2: утренняя (5–12) / вечерняя (18–24) сводка каскадов с 00:00 МСК
 * вместо случайного MOOD в приветствии. Считается на фронте из уже кэшированного
 * окна /market/cascades?window=24h; пусто или другие часы → null (обычный MOOD).
 */
export async function fetchTodayCascadesGreeting(d = new Date()): Promise<string | null> {
  const h = d.getHours()
  const isMorning = h >= 5 && h < 12
  const isEvening = h >= 18 && h < 24
  if (!isMorning && !isEvening) return null

  const list = await fetchCascades24hRaw()
  if (!list) return null
  const mskMidnight = mskMidnightMs(d.getTime())
  const today = list.filter((c) => {
    const pub = c.first_news?.published_at
    return pub && new Date(pub).getTime() >= mskMidnight
  })
  if (today.length === 0) return null

  const top = [...today].sort((a, b) => b.size - a.size)[0]
  const title = top.first_news?.title ?? 'без названия'
  const countWord = pluralCascadeCount(today.length)
  if (isMorning) {
    return `Пока вы отдыхали, произошло: ${today.length} ${countWord}, крупнейший — ${title}, ${top.size} ${pluralSources(top.size)}.`
  }
  return `За день — ${today.length} ${countWord}, самый обсуждаемый — ${title}.`
}
