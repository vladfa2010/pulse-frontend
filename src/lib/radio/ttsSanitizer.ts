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
 *   - годы 19xx/20xx и целые ≥ 100 (в т.ч. «3 152» с NBSP/пробелом) — прописью;
 *   - дробные — прописью в женском роде («152,7» → «сто пятьдесят две целых
 *     семь десятых», «0,54» → «ноль целых пятьдесят четыре сотых»);
 *   - счётчики 1–99 оставляем цифрами (MiniMax склоняет их корректно, без
 *     риска «двадцать один новость»);
 *   - markdown-ссылки [текст](url) → текст, голые URL удаляем, висячие
 *     предлоги/союзы/тире в конце сегмента срезаем.
 */
import { pluralRu } from './plural'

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
