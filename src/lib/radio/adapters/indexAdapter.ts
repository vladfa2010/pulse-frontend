/**
 * PULSE — Радио: шаг 1.5 «Ситуация на рынках» — индекс Мосбиржи (ТЗ-256, задача 1).
 *
 * Источник: GET /api/market/index-quote (MOEX ISS, кэш 60 с на бэке).
 * Недоступность MOEX → null (шаг молча пропускается, эфир не прерывается).
 */
import { api } from '@/lib/api'
import type { RadioSegment } from '@/types/radio'
import { percentWordForIndex, percentToWords } from '../plural'

export interface IndexQuoteData {
  value: number
  changePct: number
}

const TTL_MS = 60_000
let cache: { at: number; data: IndexQuoteData | null } | null = null

export function resetIndexQuoteCache(): void {
  cache = null
}

export async function fetchIndexQuote(force = false): Promise<IndexQuoteData | null> {
  const now = Date.now()
  if (!force && cache && now - cache.at < TTL_MS) return cache.data
  try {
    const data = (await api.get('/market/index-quote')) as Partial<IndexQuoteData>
    const value = Number(data?.value)
    const changePct = Number(data?.changePct)
    const quote = Number.isFinite(value) && Number.isFinite(changePct) ? { value, changePct } : null
    cache = { at: now, data: quote }
    return quote
  } catch {
    // Ошибку не кэшируем надолго — следующий запуск эфира попробует снова
    return null
  }
}

export function buildIndexSegments(quote: IndexQuoteData): RadioSegment[] {
  const value = Math.round(quote.value)
  // ТЗ-267 задача 6: «плюс ноль и четыре процента» — словами через percentToWords,
  // без «целых/десятых»; percentWordForIndex — для слова «процент/процента»
  const word = percentWordForIndex(quote.changePct)
  return [
    {
      role: 'single',
      text: `Ситуация на рынках. Индекс Мосбиржи — ${value}, ${quote.changePct >= 0 ? 'плюс ' : ''}${percentToWords(quote.changePct)} ${word}.`,
    },
  ]
}
