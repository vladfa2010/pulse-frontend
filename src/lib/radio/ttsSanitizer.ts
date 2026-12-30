/**
 * PULSE — Радио: текстовый санитайзер перед TTS (ТЗ-256, задачи 13 и 15).
 *
 * MiniMax speech-2.8-hd читает длинные цифровые последовательности по цифрам,
 * не склоняет годы и коверяет дробные цены; URL зачитывает по буквам. SSML
 * <say-as> не используем — только детерминированная текстовая подстановка.
 *
 * Порядок: raw → sanitizeForTts → makeKey (mp3Cache) → TTS (Minimax и browser).
 * Правила:
 *   - sound-теги пауз Minimax `<#0.5#>`, токены с латиницей (USD000UTSTOM,
 *     COVID-19, H100), номера с «№» и календарные даты DD.MM.YYYY не трогаем;
 *   - годы со словом «год/года/году/годе» — порядковые со склонением (ТЗ-264:
 *     «в 2027 году» → «в две тысячи двадцать седьмом году», «в 2000 году» →
 *     «в двухтысячном году»); без слова «год» и прочие целые ≥ 100 — кардинальные;
 *   - дробные — прописью в женском роде («152,7» → «сто пятьдесят две целых
 *     семь десятых», «0,54» → «ноль целых пятьдесят четыре сотых»);
 *   - счётчики 1–99 оставляем цифрами (MiniMax склоняет их корректно, без
 *     риска «двадцать один новость»);
 *   - markdown-ссылки [текст](url) → текст, голые URL удаляем, висячие
 *     предлоги/союзы/тире в конце сегмента срезаем.
 */
// pluralRu живёт здесь (и реэкспортируется из './plural' для совместимости):
// plural.ts берёт отсюда intToWords — импорт pluralRu из plural.ts создавал
// цикл plural ↔ ttsSanitizer, державшийся только на hoisting'е (ревью ТЗ-267).
export function pluralRu(n: number, one: string, few: string, many: string): string {
  const abs = Math.abs(Math.trunc(n))
  const mod10 = abs % 10
  const mod100 = abs % 100
  if (mod10 === 1 && mod100 !== 11) return one
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few
  return many
}

const ONES_M = ['ноль', 'один', 'два', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять']
const ONES_F = ['ноль', 'одна', 'две', 'три', 'четыре', 'пять', 'шесть', 'семь', 'восемь', 'девять']
const TEENS = [
  'десять', 'одиннадцать', 'двенадцать', 'тринадцать', 'четырнадцать',
  'пятнадцать', 'шестнадцать', 'семнадцать', 'восемнадцать', 'девятнадцать',
]
const TENS = ['', '', 'двадцать', 'тридцать', 'сорок', 'пятьдесят', 'шестьдесят', 'семьдесят', 'восемьдесят', 'девяносто']
const HUNDREDS = ['', 'сто', 'двести', 'триста', 'четыреста', 'пятьсот', 'шестьсот', 'семьсот', 'восемьсот', 'девятьсот']

function groupToWords(n: number, feminineLast: boolean): string {
  const parts: string[] = []
  const h = Math.floor(n / 100)
  const rem = n % 100
  if (h > 0) parts.push(HUNDREDS[h])
  if (rem >= 10 && rem < 20) {
    parts.push(TEENS[rem - 10])
  } else {
    const t = Math.floor(rem / 10)
    const o = rem % 10
    if (t >= 2) parts.push(TENS[t])
    if (o > 0 || (t === 0 && h === 0)) parts.push((feminineLast ? ONES_F : ONES_M)[o])
    else if (t === 1 && h === 0 && o === 0) parts.push(TEENS[0])
  }
  return parts.join(' ')
}

/** Целое число ≥ 0 прописью (именительный падеж). 1000 → «тысяча» без «одна». */
export function intToWords(n: number, feminineLast = false): string {
  const value = Math.trunc(Math.abs(n))
  if (value === 0) return 'ноль'

  const millions = Math.floor(value / 1_000_000)
  const thousands = Math.floor((value % 1_000_000) / 1000)
  const rest = value % 1000
  const parts: string[] = []

  if (millions > 0) {
    parts.push(`${intToWords(millions, false)} ${pluralRu(millions, 'миллион', 'миллиона', 'миллионов')}`)
  }
  if (thousands === 1) {
    parts.push('тысяча')
  } else if (thousands > 1) {
    parts.push(`${groupToWords(thousands, true)} ${pluralRu(thousands, 'тысяча', 'тысячи', 'тысяч')}`)
  }
  if (rest > 0) {
    parts.push(groupToWords(rest, feminineLast))
  }
  return parts.join(' ')
}

function decimalToWords(intRaw: string, fracRaw: string): string {
  const intDigits = intRaw.replace(/[ \u00A0\u202F]/g, '')
  const intVal = parseInt(intDigits, 10)
  const intPart = intVal === 0 ? 'ноль' : intVal >= 100 ? intToWords(intVal, true) : `${intVal}`
  if (/^0+$/.test(fracRaw)) return intPart

  // Без ведущих нулей разряд дробной части — по её длине (0,05 → «пять сотых»)
  const fracVal = parseInt(fracRaw, 10)
  const units: [string, string, string] =
    fracRaw.length === 1 ? ['десятая', 'десятых', 'десятых']
    : fracRaw.length === 2 ? ['сотая', 'сотых', 'сотых']
    : fracRaw.length === 3 ? ['тысячная', 'тысячных', 'тысячных']
    : ['десятитысячная', 'десятитысячных', 'десятитысячных']
  const fracWords = fracVal >= 100 ? intToWords(fracVal, true) : groupToWords(fracVal, true)
  return `${intPart} целых ${fracWords} ${pluralRu(fracVal, units[0], units[1], units[2])}`
}

const TRAILING_STOPWORDS =
  /\s+(?:и|а|но|или|либо|что|как|чтобы|если|когда|пока|в|во|на|с|со|к|ко|от|до|по|за|из|у|о|об|обо|при|для|без|про|над|под|между|через|после|перед|около|против|вместо|кроме)\.?$/i

const ORDINAL_ONES = [
  'ноль', 'первый', 'второй', 'третий', 'четвертый', 'пятый',
  'шестой', 'седьмой', 'восьмой', 'девятый',
]
const ORDINAL_TEENS = [
  'десятый', 'одиннадцатый', 'двенадцатый', 'тринадцатый', 'четырнадцатый',
  'пятнадцатый', 'шестнадцатый', 'семнадцатый', 'восемнадцатый', 'девятнадцатый',
]
const ORDINAL_TENS = [
  '', '', 'двадцатый', 'тридцатый', 'сороковой', 'пятидесятый',
  'шестидесятый', 'семидесятый', 'восьмидесятый', 'девяностый',
]
const ORDINAL_ROUND_HUNDREDS = [
  '', 'сотый', 'двухсотый', 'трехсотый', 'четырехсотый',
  'пятисотый', 'шестисотый', 'семисотый', 'восьмисотый', 'девятисотый',
]
const ORDINAL_ROUND_THOUSANDS: Record<number, string> = {
  1000: 'тысячный',
  2000: 'двухтысячный',
  3000: 'трехтысячный',
  4000: 'четырехтысячный',
  5000: 'пятитысячный',
  6000: 'шеститысячный',
  7000: 'семитысячный',
  8000: 'восьмитысячный',
  9000: 'девятитысячный',
}

type YearCase = 'nom' | 'gen' | 'dat' | 'prep'

function ordinalUnder100(n: number): string {
  if (n < 10) return ORDINAL_ONES[n]
  if (n < 20) return ORDINAL_TEENS[n - 10]
  const t = Math.floor(n / 10)
  const o = n % 10
  return o === 0 ? ORDINAL_TENS[t] : `${TENS[t]} ${ORDINAL_ONES[o]}`
}

function ordinalUnder1000(n: number): string {
  const h = Math.floor(n / 100)
  const rem = n % 100
  if (h === 0) return ordinalUnder100(rem)
  if (rem === 0) return ORDINAL_ROUND_HUNDREDS[h]
  return `${HUNDREDS[h]} ${ordinalUnder100(rem)}`
}

/** Склонение последнего слова года: им./вин. — как есть, род. — -ого/-ьего, дат. — -ому/-ьему, предл. — -ом/-ьем. */
function inflectOrdinalLastWord(ordinal: string, form: YearCase): string {
  if (form === 'nom') return ordinal
  const m = ordinal.match(/^(.*\s)?(.*?)(ый|ой|ий)$/)
  if (!m) return ordinal
  const soft = m[3] === 'ий'
  const suffix = form === 'gen'
    ? (soft ? 'ьего' : 'ого')
    : form === 'dat'
      ? (soft ? 'ьему' : 'ому')
      : (soft ? 'ьем' : 'ом')
  return `${m[1] ?? ''}${m[2]}${suffix}`
}

/** ТЗ-264, задача 1: год порядковым числительным (тысячи/сотни кардинальные, последний разряд — порядковый). */
export function yearToOrdinalWords(year: number, form: YearCase = 'nom'): string {
  const rem = year % 1000
  if (rem === 0) {
    const round = ORDINAL_ROUND_THOUSANDS[year] ?? `${intToWords(year, false)}ный`
    return inflectOrdinalLastWord(round, form)
  }
  const prefix = year >= 1000 ? `${intToWords(Math.floor(year / 1000) * 1000, false)} ` : ''
  return prefix + inflectOrdinalLastWord(ordinalUnder1000(rem), form)
}

function normalizeAfterUrlRemoval(text: string): string {
  let out = text.replace(/[ \t\u00A0\u202F]+/g, ' ').replace(/\s+([,.;:!?])/g, '$1').trim()
  let prev = ''
  while (out && out !== prev) {
    prev = out
    const before = out
    out = out.replace(/\s*[—–-]\s*$/, '').trim()
    out = out.replace(TRAILING_STOPWORDS, '').trim()
    // Если срезали хвост «, и» / « — в», запятая перед ним тоже не должна остаться
    if (out !== before) out = out.replace(/,\s*$/, '').trim()
    out = out.replace(/\s+([,.;:!?])/g, '$1').trim()
  }
  return out
}

export function sanitizeForTts(raw: string): string {
  if (!raw) return raw
  const saved: string[] = []
  const stash = (value: string): string => {
    saved.push(value)
    return `\x00${saved.length - 1}\x00`
  }

  let s = raw
  // 1. Sound-теги пауз Minimax (<#0.5#>) и даты DD.MM.YYYY — не числа для конвертера
  s = s.replace(/<#\d+(?:\.\d+)?#>/g, m => stash(m))
  s = s.replace(/\b\d{1,2}\.\d{1,2}\.\d{2,4}\b/g, m => stash(m))

  // 2. Markdown-ссылки [текст](url) → текст; голые URL — удалить (пунктуацию оставляем)
  s = s.replace(/\[([^\]]*)\]\(\s*(?:https?:\/\/|www\.)[^)]*\)/gi, '$1')
  s = s.replace(/(?:https?:\/\/|www\.)[^\s]*[^\s,.;:!?)\]}]/gi, '')

  // 3. Номера законов/параграфов с «№» и токены с латиницей (тикеры, коды)
  s = s.replace(/№\s*\d+(?:[-/]\w+)*/g, m => stash(m))
  s = s.replace(/[A-Za-z0-9_]+(?:[-./][A-Za-z0-9_]+)*/g, m => (/[A-Za-z]/.test(m) ? stash(m) : m))

  // 4. Дробные числа (включая разряды тысяч с пробелом/NBSP)
  s = s.replace(/\d(?:[\d \u00A0\u202F]*\d)?[,.]\d+/g, (m) => {
    const sepIdx = Math.max(m.lastIndexOf(','), m.lastIndexOf('.'))
    return decimalToWords(m.slice(0, sepIdx), m.slice(sepIdx + 1))
  })

  // 4.5. ТЗ-264: годы со словом «год» — порядковые со склонением («в 2027 году» →
  //      «в две тысячи двадцать седьмом году», «к 2026 году» → «к две тысячи двадцать шестому году»).
  //      Без «года/году/год» — шаг 5 (кардинальные).
  s = s.replace(
    /(^|[^\p{L}\p{N}])(?:(к|ко|по)[ \t]+)?(\d{4})\s+(год(?:а|у|е)?)(?![\p{L}\p{N}])/giu,
    (_m, lead: string, prep: string | undefined, yearStr: string, yearWord: string) => {
      const w = yearWord.toLowerCase()
      let form: YearCase = 'nom'
      if (w === 'года') form = 'gen'
      else if (w === 'году' || w === 'годе') form = prep ? 'dat' : 'prep'
      const prefix = prep ? `${lead}${prep} ` : lead
      return `${prefix}${yearToOrdinalWords(parseInt(yearStr, 10), form)} ${yearWord}`
    }
  )

  // 5. Целые ≥ 100 (включая 4-значные годы 19xx/20xx) и разряды «3 152»
  s = s.replace(/\d{1,3}(?:[ \u00A0\u202F]\d{3})+|\d{3,}/g, (m) => {
    const val = parseInt(m.replace(/[ \u00A0\u202F]/g, ''), 10)
    return intToWords(val, false)
  })

  // 6. Восстанавливаем защищённые токены
  s = s.replace(/\x00(\d+)\x00/g, (_m, i) => saved[Number(i)] ?? '')

  // 7. Нормализация пробелов, висячей пунктуации и предлогов/союзов в конце
  return normalizeAfterUrlRemoval(s)
}
