/**
 * PULSE — Радио: русская плюрализация (ТЗ-256).
 *
 * Единый модуль вместо разрозненных pluralSources/pluralCascades/pluralHours/
 * pluralMinutes в scripts.ts и viralAdapter.ts. Обратная совместимость:
 * scripts.ts реэкспортирует pluralSources.
 */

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
