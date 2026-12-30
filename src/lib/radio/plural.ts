/**
 * PULSE — Радио: русская плюрализация (ТЗ-256).
 *
 * Единый модуль вместо разрозненных pluralSources/pluralCascades/pluralHours/
 * pluralMinutes в scripts.ts и viralAdapter.ts. Обратная совместимость:
 * scripts.ts реэкспортирует pluralSources.
 */
// ТЗ-267 задача 6: intToWords живёт в ttsSanitizer (цикл безопасен — оба
// модуля используют друг друга только на вызове функций, не на эвалюации).
import { intToWords } from './ttsSanitizer'

export function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n))
  const mod10 = abs % 10
  const mod100 = abs % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

export const pluralSources = (n: number): string => pluralRu(n, 'источник', 'источника', 'источников')
export const pluralCascades = (n: number): string => pluralRu(n, 'новый каскад', 'новых каскада', 'новых каскадов')
export const pluralCascadeCount = (n: number): string => pluralRu(n, 'каскад', 'каскада', 'каскадов')
export const pluralHours = (n: number): string => pluralRu(n, 'час', 'часа', 'часов')
export const pluralMinutes = (n: number): string => pluralRu(n, 'минута', 'минуты', 'минут')
export const pluralNews = (n: number): string => pluralRu(n, 'новость', 'новости', 'новостей')
/** ТЗ-259: согласование прилагательного для гостевого счётчика «Собрал N …» */
export const pluralMainNews = (n: number): string =>
  pluralRu(n, 'главную новость', 'главные новости', 'главных новостей')
export const pluralSlots = (n: number): string => pluralRu(n, 'слот', 'слота', 'слотов')
export const pluralEvents = (n: number): string => pluralRu(n, 'событие', 'события', 'событий')

/** ТЗ-256 задача 4: 1/21/31… (кроме 11) → «непрочитанная», остальные → «непрочитанных» */
export function unreadWord(n: number): string {
  const abs = Math.abs(Math.trunc(n))
  return abs % 10 === 1 && abs % 100 !== 11 ? 'непрочитанная' : 'непрочитанных'
}

/** ТЗ-256 задача 1: 0.1–0.4 → «процента», целые по правилу русского языка, иначе «процентов» */
export function percentWordForIndex(changePct: number): string {
  const abs = Math.abs(changePct)
  if (Number.isInteger(abs)) return pluralRu(abs, 'процент', 'процента', 'процентов')
  const tenths = Math.round((abs - Math.floor(abs)) * 10)
  return tenths >= 1 && tenths <= 4 ? 'процента' : 'процентов'
}

/** ТЗ-267 задача 6: проценты по-радио. Целое прописью, дробь — 1 знак цифрами
 *  через «и» («один и два», не «один целых двадцать сотых»); округление до
 *  1 знака перед конвертацией (2-знаковые котировки сознательно теряют
 *  точность — эфир не биржевой терминал). Знак: «минус …» для отрицательных. */
export function percentToWords(pct: number): string {
  const sign = pct < 0 ? 'минус ' : ''
  const abs = Math.abs(pct)
  const rounded = Math.round(abs * 10) / 10
  const intPart = Math.floor(rounded)
  const tenth = Math.round((rounded - intPart) * 10)
  if (tenth === 0) return `${sign}${intToWords(intPart)}`
  // дробная часть — 1 знак ПРОПИСЬЮ через «и» («один и два», не «один и 2»)
  return `${sign}${intToWords(intPart)} и ${intToWords(tenth)}`
}
