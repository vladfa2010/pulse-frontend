/**
 * =============================================================================
 * PULSE — Радио: чистка эмодзи/markdown и дедуп префикса заголовка (ТЗ-264)
 * =============================================================================
 */

const EMOJI_RE =
  /[\p{Extended_Pictographic}\p{Regional_Indicator}\u{1F3FB}-\u{1F3FF}\uFE0E\uFE0F\u200D\u20E3]/gu
const FORMAT_CHARS_RE = /[\u200B-\u200D\uFE0E\uFE0F]/u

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
  // Парная markdown-разметка, включая TG-вариант с пробелами у маркеров («**Резаи: **»)
  s = s.replace(/(\*\*|__|~~|`)[ \t]*([^*\n]*?\S)[ \t]*\1/g, ' $2 ')
  // Незакрытые/лишние маркеры bold в TG-разметке
  s = s.replace(/\*\*|__/g, '')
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

interface NormChar {
  ch: string
  /** Индекс в исходной строке сразу после этого символа */
  end: number
}

/** Посимвольная нормализация с привязкой к позиции в исходной строке (единая для заголовка и текста). */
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
    if (/[\p{L}\p{N}]/u.test(char)) {
      if (spacePending) {
        out.push({ ch: ' ', end: i })
        spacePending = false
      }
      out.push({ ch: char.toLowerCase(), end: i + char.length })
    } else if (!FORMAT_CHARS_RE.test(char)) {
      // Пробелы, дефисы, пунктуация, эмодзи и markdown-символы — единая граница слова
      spacePending = out.length > 0
    }
    i += char.length
  }
  return out
}

/** Нормализация для сравнения — строго тем же проходом, что и сопоставление префикса. */
export function normalizeForCompare(input: string): string {
  return toNormChars(input ?? '')
    .map((c) => c.ch)
    .join('')
}

interface TitleSplit {
  title: string
  body: string
  /** '' — склейка вплотную (оборванное слово/запятая), ' ' — через пробел, null — обычное «Заголовок. Тело» */
  joiner: '' | ' ' | null
}

function splitTitleBody(title: string, text: string): TitleSplit {
  const t = (title ?? '').trim()
  const raw = (text ?? '').trim()
  if (!t) return { title: '', body: raw, joiner: null }
  if (!raw) return { title: t, body: '', joiner: null }

  const normTitle = normalizeForCompare(t)
  // Короткие заголовки (< 4 букв/цифр: «А», «12») не дедупим — высокий риск ложного префикса
  if (normTitle.length < 4) return { title: t, body: raw, joiner: null }

  const chars = toNormChars(raw)
  const normText = chars.map((c) => c.ch).join('')
  if (normText === normTitle) return { title: t, body: '', joiner: null }
  if (!normText.startsWith(normTitle)) return { title: t, body: raw, joiner: null }

  const rawEnd = chars[normTitle.length - 1].end
  const rest = raw.slice(rawEnd)

  // Заголовок закончился на границе предложения/абзаца — срезаем первое предложение/абзац.
  // Если дальше идёт текст без финальной точки (или «.Текст» без пробела), он сохраняется.
  if (/^[ \t]*[.!?…\n]/.test(rest)) {
    const firstBreak = rest.match(
      /\n+|(?:[.!?…]+["»)\]]*(?:\s+|$))|(?<=[.!?…])(?=[\p{Lu}\p{N}])/u
    )
    const tail = firstBreak ? rest.slice(firstBreak.index! + firstBreak[0].length) : rest
    const body = tail.replace(/^[\s.,:;—–\-*#»"“”']+/, '').trim()
    return { title: t, body, joiner: null }
  }

  // Заголовок перетекает в то же предложение (обрезан посреди фразы/слова либо короткая тема):
  // снимаем только повторённый префикс, не выбрасывая сказуемое первого предложения.
  // Mid-word продолжение у короткого заголовка («Сбер» → «Сбербанк») не считаем дублем.
  if (/[\p{L}\p{N}]/u.test(rest[0] ?? '')) {
    const wordCount = cleanRadioText(t).split(/\s+/).filter(Boolean).length
    if (wordCount < 5) return { title: t, body: raw, joiner: null }
    return { title: t, body: rest, joiner: '' }
  }
  const trimmed = rest.replace(/^[ \t]+/, '')
  return { title: t, body: trimmed, joiner: /^[,;:)\]»]/.test(trimmed) ? '' : ' ' }
}

/**
 * ТЗ-264, задача 3: собрать «Заголовок. Тело» без повтора заголовка в начале текста
 * и без двойной точки. Продолжение той же фразы склеивается без потери слов.
 */
export function formatTitleWithBody(title: string, text: string): string {
  const { title: t, body, joiner } = splitTitleBody(title, text)
  if (!t) return body
  if (!body) return t
  if (joiner !== null) return `${t}${joiner}${body}`
  const sep = /[.!?…]$/.test(t) ? ' ' : '. '
  return `${t}${sep}${body}`
}

/** Остаток текста после снятия префикса заголовка ('' — если текст сводится к заголовку). */
export function stripTitlePrefix(title: string, text: string): string {
  return splitTitleBody(title, text).body
}
