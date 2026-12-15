/**
 * =============================================================================
 * PULSE — Радио: чистка эмодзи/markdown и дедуп префикса заголовка (ТЗ-264)
 * =============================================================================
 */

const EMOJI_RE =
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\uFE0E\uFE0F\u200D\u20E3]/gu

/**
 * ТЗ-264, задача 5: снять эмодзи/ZWJ/Variation Selectors и markdown-разметку,
 * схлопнуть двойные пробелы. Хэштеги (#тег без пробела), тикеры и подчёркивания
 * внутри слов/тегов (тег_с_подчёркиванием) не трогаем.
 */
export function cleanRadioText(input: string): string {
  if (!input) return input
  let s = input.replace(EMOJI_RE, '')
  // Markdown-ссылки [текст](url) → текст
  s = s.replace(/\[([^\]]*)\]\(\s*(?:https?:\/\/|www\.)[^)]*\)/gi, '$1')
  // Парная markdown-разметка: **bold**, __bold__, ~~strike~~, `code`
  s = s.replace(/(\*\*|__|~~|`)(?=\S)([\s\S]*?\S)\1/g, '$2')
  // Одиночные *italic* / _italic_ — только не внутри слов/тикеров
  s = s.replace(/(?<![\p{L}\p{N}])\*(?=\S)([^*\n]*?\S)\*(?![\p{L}\p{N}])/gu, '$1')
  s = s.replace(/(?<![\p{L}\p{N}])_(?=\S)([^_\n]*?\S)_(?![\p{L}\p{N}])/gu, '$1')
  // Markdown-заголовок в начале строки («# Заголовок» → «Заголовок»), #тег остаётся
  s = s.replace(/^[ \t]*#{1,6}[ \t]+/gm, '')
  s = s
    .replace(/[ \t\u00A0\u202F]+/g, ' ')
    .replace(/ *\n+ */g, '\n')
    .replace(/\s+([,.;:!?])/g, '$1')
    .trim()
  return s
}

/** Нормализация для сравнения: только буквы/цифры Unicode и одиночные пробелы, lowercase. */
export function normalizeForCompare(input: string): string {
  return cleanRadioText(input)
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

interface NormChar {
  ch: string
  /** Индекс в исходной строке сразу после этого символа */
  end: number
}

/** Посимвольная нормализация с привязкой к позиции в исходной строке (для точного среза префикса). */
function toNormChars(raw: string): NormChar[] {
  const out: NormChar[] = []
  let i = 0
  let spacePending = false
  while (i < raw.length) {
    if (raw[i] === '[') {
      const close = raw.indexOf('](', i)
      if (close !== -1) {
        const endParen = raw.indexOf(')', close + 2)
        if (endParen !== -1) {
          const href = raw.slice(close + 2, endParen).trim()
          if (/^(?:https?:\/\/|www\.)/i.test(href)) {
            for (const sub of toNormChars(raw.slice(i + 1, close))) {
              out.push({ ch: sub.ch, end: i + 1 + sub.end })
            }
            i = endParen + 1
            continue
          }
        }
      }
    }
    const cp = raw.codePointAt(i)!
    const char = String.fromCodePoint(cp)
    if (/\s/.test(char)) {
      spacePending = out.length > 0
    } else if (/[\p{L}\p{N}]/u.test(char)) {
      if (spacePending) {
        out.push({ ch: ' ', end: i })
        spacePending = false
      }
      out.push({ ch: char.toLowerCase(), end: i + char.length })
    }
    i += char.length
  }
  return out
}

/**
 * ТЗ-264, задача 3: если текст начинается с заголовка (в т.ч. нормализованного —
 * без эмодзи/markdown/пунктуации), убирает повтор заголовка. Префикс срезается от
 * исходного текста до конца первого предложения/абзаца: обрезанный посреди слова
 * заголовок («…в Е» / «…в Европе, в самом разгаре. Далее…») не оставляет «в Е. вропе».
 * Возвращает остаток без висячей пунктуации в начале или '' (читается только заголовок).
 */
export function stripTitlePrefix(title: string, text: string): string {
  const rawTitle = (title ?? '').trim()
  const rawText = (text ?? '').trim()
  if (!rawTitle || !rawText) return rawText

  const normTitle = normalizeForCompare(rawTitle)
  if (!normTitle) return rawText

  const chars = toNormChars(rawText)
  const normText = chars.map((c) => c.ch).join('')
  if (normText === normTitle) return ''
  if (!normText.startsWith(normTitle)) return rawText

  const rawEnd = chars[normTitle.length - 1].end
  const rest = rawText.slice(rawEnd)
  const firstBreak = rest.match(/\n+|[.!?…]+["»)\]]*(?=\s|$)/)
  if (!firstBreak) return ''

  return rest
    .slice(firstBreak.index! + firstBreak[0].length)
    .replace(/^[\s.,:;—–\-*#»"“”']+/, '')
    .trim()
}
