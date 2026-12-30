/**
 * =============================================================================
 * PULSE — Радио: клиентские саммари-фолбэки (ТЗ-44, задача 2)
 * =============================================================================
 *
 * Порт radio-app/src/lib/summary.ts, адаптированный на Pulse-поля:
 *   - у RadioNewsItem нет storyKey: «сюжетность» = перепечатки (reprint),
 *     уникальные сюжеты = не-перепечатки;
 *   - severity → числовые пороги score (≥8.5 «срочное», ≥7 «на заметку»);
 *   - userTags — ИМЕНА тегов юзера (для сверки с item.tags, lowercase);
 *   - summary → item.text.
 *
 * Остаётся ФОЛБЭКОМ, когда LLM-эндпоинты (/api/user/summary,
 * /api/user/summary-global) недоступны — основной путь SummaryBar → API.
 */
import type { RadioNewsItem, RadioQuote, RadioSegment } from '@/types/radio'
import { formatPrice } from '@/lib/format'
import { pluralHours, percentToWords } from './plural'
import { formatTitleWithBody } from './textClean'

/** ТЗ-256 задача 7 + ТЗ-264 задача 3: короткая новость и префикс заголовка без дубля и «..» */
function titleWithText(n: Pick<RadioNewsItem, 'title' | 'text'>): string {
  return formatTitleWithBody(n.title ?? '', n.text ?? '')
}

/** ТЗ-256 задача 9: changePct Finam — от закрытия предыдущей сессии, не «за сутки».
 *  ТЗ-267 задача 6: проценты словами через percentToWords («плюс один и два
 *  процента»; «целых/сотых» в процентах не звучат). */
function quoteChangePhrase(q: RadioQuote, digits: 1 | 2): string {
  // digits оставлен в сигнатуре для совместимости вызовов; округление до
  // 1 знака делает percentToWords (для 2-знаковых котировок — осознанно).
  void digits
  return `${q.changePct >= 0 ? 'плюс ' : ''}${percentToWords(q.changePct)} процента к закрытию вчерашнего дня`
}

export interface MarketSummary {
  id: string
  text: string
  segments: RadioSegment[]
  createdAt: number
  freshCount: number
}

/** ТЗ-56: валюта для озвучки. RUB → «рублей», USD → «долларов», иначе без слова. */
export function currencyWord(q: RadioQuote): string {
  if (q.currency === 'RUB') return 'рублей'
  if (q.currency === 'USD') return 'долларов'
  return ''
}

/** уникальные сюжеты: перепечатки не считаются отдельными новостями */
function uniqueStories(items: RadioNewsItem[]): RadioNewsItem[] {
  return items.filter((n) => !n.reprint)
}

const ORDINALS = ['Во-первых', 'Во-вторых', 'В-третьих', 'И наконец']

/** главные темы ленты по частоте тегов */
function topThemes(stories: RadioNewsItem[], count: number): string[] {
  const freq = new Map<string, number>()
  for (const n of stories) for (const t of n.tags) freq.set(t, (freq.get(t) ?? 0) + 1)
  return [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, count).map(([t]) => t)
}

/** результат «своего саммари»: сегменты + id новостей, вошедших в подборку
 *  (ТЗ-53: исключаем их из топа новостей эфира, чтобы не дублировать) */
export interface PersonalSummaryResult {
  segments: RadioSegment[]
  pickedIds: Set<string>
}

/** «своё саммари»: что важного юзер пропустил + его наблюдение.
 *  Без интересов (userTagNames пуст) — общее саммари: главные сюжеты и темы дня. */
export function buildPersonalSummary(
  feed: RadioNewsItem[],
  readIds: ReadonlySet<string>,
  quotes: RadioQuote[],
  topN = 4,
  userTagNames: string[] = [],
  opts?: { isLoggedIn?: boolean; hasAnyItems?: boolean }
): PersonalSummaryResult {
  const unread = uniqueStories(feed.filter((n) => !readIds.has(n.id)))
  const segs: RadioSegment[] = []

  if (unread.length === 0) {
    // ТЗ-256 задача 6: различаем «всё прочитано», «нет тегов» и «гость без ленты»
    const hasAny = opts?.hasAnyItems ?? feed.length > 0
    const reason = hasAny
      ? 'Вы всё прочитали — непропущенных новостей нет. Рынок никуда не убежал.'
      : opts?.isLoggedIn === false
        ? 'Новостей по общим темам сегодня немного. Войдите — будет персональная подборка.'
        : userTagNames.length === 0
          ? 'Лента пуста, потому что интересы не заданы. Отметьте темы — и я соберу персональный эфир.'
          : 'Вы всё прочитали — непропущенных новостей нет. Рынок никуда не убежал.'
    segs.push({
      role: 'single',
      text: `Персональное саммари. ${reason}`,
    })
    return { segments: segs, pickedIds: new Set<string>() }
  }

  const reprintsHidden = feed.filter((n) => !readIds.has(n.id)).length - unread.length
  const hiddenLine =
    reprintsHidden > 0 ? `Ещё ${reprintsHidden} перепечаток скрыто, чтобы не повторяться. ` : ''

  // --- режим без интересов: общее саммари, сюжеты и темы ---
  if (userTagNames.length === 0) {
    const themes = topThemes(unread, 3)
    const top = [...unread].sort((a, b) => b.score - a.score).slice(0, topN)
    segs.push({
      role: 'single',
      // ТЗ-267 задача 2: «тема» не эхом, без двойного «сюжетов»
      text: `Ваши интересы пока не заданы, поэтому расскажу общую картину: главные сюжеты и темы дня. Непрочитанного: ${unread.length}. ${hiddenLine}`,
    })
    if (themes.length > 0) {
      segs.push({
        role: 'single',
        text: `Главные темы сейчас: ${themes.join(', ')}.`,
      })
    }
    top.forEach((n, i) => {
      segs.push({
        role: 'single',
        text: `${ORDINALS[Math.min(i, 3)]}: ${titleWithText(n)}`,
      })
    })
    segs.push({
      role: 'single',
      text: opts?.isLoggedIn === false
        ? 'Это общая картина. Войдите в аккаунт — и я начну саммари с того, что важно именно вам.'
        : 'Это общая картина. Отметьте свои темы в портфеле — и я начну саммари с того, что важно именно вам.',
    })
    return { segments: segs, pickedIds: new Set(top.map((n) => n.id)) }
  }

  // --- персональный режим: сначала ваши темы ---
  const tagSet = new Set(userTagNames.map((t) => t.toLowerCase()))
  const matches = (n: RadioNewsItem) => n.tags.some((t) => tagSet.has(t.toLowerCase()))
  const mine = unread.filter(matches).sort((a, b) => b.score - a.score)
  const rest = unread.filter((n) => !matches(n)).sort((a, b) => b.score - a.score)
  const minePicked = mine.slice(0, topN)
  const restPicked = rest.slice(0, Math.max(0, topN - minePicked.length))
  const picked = [...minePicked, ...restPicked]

  segs.push({
    role: 'single',
    // ТЗ-267 задача 2: «из них» вместо второго «сюжетов»; «Разбираю по порядку»
    text: `Персональное саммари. Непрочитанных сюжетов: ${unread.length}. ${hiddenLine}${
      mine.length > 0
        ? `По вашим темам — ${userTagNames.slice(0, 3).join(', ')} — ${mine.length} из них. Разбираю по порядку.`
        : 'По вашим темам сегодня тихо, расскажу главное в целом.'
    }`,
  })

  // ТЗ-256 задача 8: без смешанных ординалов по перемешанной выборке —
  // блок «ваши темы» без нумерации, затем «остальное ленты» без нумерации.
  // ТЗ-267 задача 2: «Первая:» вместо «Сначала ваша тема:»
  minePicked.forEach((n, i) => {
    segs.push({
      role: 'single',
      text: i === 0 ? `Первая: ${titleWithText(n)}` : titleWithText(n),
    })
  })
  restPicked.forEach((n, i) => {
    segs.push({
      role: 'single',
      text: i === 0 ? `Остальное в ленте: ${titleWithText(n)}` : titleWithText(n),
    })
  })

  if (mine.length > topN) {
    segs.push({
      role: 'single',
      // ТЗ-267 задача 2
      text: `Ещё ${mine.length - topN} сюжетов по вашим темам ждут в ленте.`,
    })
  }

  if (quotes.length > 0) {
    const parts = quotes
      .slice(0, 3)
      .map(
        (q) =>
          `${q.name} — ${formatPrice(q.price)}${currencyWord(q) ? ' ' + currencyWord(q) : ''}, ${quoteChangePhrase(q, 1)}`
      )
      .join('; ')
    // ТЗ-267 задача 4: «наблюдение» звучит один раз за эфир — в шаге котировок
    segs.push({ role: 'single', text: `В вашем списке: ${parts}.` })
  }

  segs.push({
    role: 'single',
    text: 'Это главное лично для вас. Подробности — в ленте, перепечатки помечены.',
  })
  return { segments: segs, pickedIds: new Set(picked.map((n) => n.id)) }
}

/** ТЗ-259 задача 3: on-demand саммари для гостя (без /user/summary).
 *  Есть лента → общая картина (no-interests); пусто → короткая CTA после входа. */
export function buildGuestPersonalSummary(
  feed: RadioNewsItem[],
  readIds: ReadonlySet<string>,
  quotes: RadioQuote[],
  topN = 4,
): PersonalSummaryResult {
  if (feed.length === 0) {
    return {
      segments: [{
        role: 'single',
        text: 'Персональное саммари доступно после входа. Тогда я соберу эфир под ваши интересы.',
      }],
      pickedIds: new Set<string>(),
    }
  }
  return buildPersonalSummary(feed, readIds, quotes, topN, [], { isLoggedIn: false, hasAnyItems: true })
}

/** зачитать котировки наблюдения голосом (ТЗ-259: гостю — CTA после входа) */
export function buildQuotesSegments(quotes: RadioQuote[], isLoggedIn = true): RadioSegment[] {
  if (quotes.length === 0) {
    return [{
      role: 'single',
      text: isLoggedIn
        ? 'Наблюдение пусто — добавьте активы, и я буду следить за ними.'
        : 'Наблюдение за активами — после входа. Добавите интересные инструменты, и я буду следить за ними в каждом эфире.',
    }]
  }
  const segs: RadioSegment[] = [{ role: 'single', text: 'Котировки вашего наблюдения на текущий момент.' }]
  for (const q of quotes) {
    segs.push({
      role: 'single',
      text: `${q.name}: ${formatPrice(q.price)}${currencyWord(q) ? ' ' + currencyWord(q) : ''}, ${quoteChangePhrase(q, 2)}.`,
    })
  }
  const sorted = [...quotes].sort((a, b) => a.changePct - b.changePct)
  if (sorted.length >= 2) {
    const leader = sorted[sorted.length - 1]
    const laggard = sorted[0]
    // ТЗ-56 edge 17: если изменения нет у всех — не называем случайных лидеров
    const allFlat = sorted.every((q) => q.changePct === 0)
    segs.push({
      role: 'single',
      text: allFlat
        ? 'Заметных колебаний к закрытию вчерашнего дня по вашему списку нет. Слежу за резкими движениями — если что-то дёрнется, скажу сразу.'
        : `Лидер дня в вашем списке — ${leader.name}. Слабее всех — ${laggard.name}. Слежу за резкими движениями — если что-то дёрнется, скажу сразу.`,
    })
  }
  return segs
}

/** «общее саммари рынка»: формируется, когда накопился порог свежих новостей.
 *  score ≥ 8.5 — «срочное», ≥7 — «на заметку» (бывшие critical/high).
 *  ТЗ-256 задача 10: accumulatedMs — длительность накопления freshCount для прогноза. */
export function buildMarketSummary(
  feed: RadioNewsItem[],
  quotes: RadioQuote[],
  freshCount: number,
  threshold: number,
  accumulatedMs?: number
): MarketSummary {
  const stories = uniqueStories(feed)
  const criticals = stories.filter((n) => n.score >= 8.5)
  const highs = stories.filter((n) => n.score >= 7 && n.score < 8.5)

  const tagFreq = new Map<string, number>()
  for (const n of stories) for (const t of n.tags) tagFreq.set(t, (tagFreq.get(t) ?? 0) + 1)
  const topTags = [...tagFreq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([t]) => t)

  const mood =
    criticals.length >= 3
      ? 'Тональность рынка — нервная: срочных сюжетов много, волатильность на входе.'
      : criticals.length >= 1
        ? 'Тональность рынка — напряжённая, но без паники.'
        : 'Тональность рынка — спокойная, срочных сюжетов не накопилось.'

  const quoteLine =
    quotes.length > 0
      ? 'Котировки сейчас: ' +
        quotes
          .slice(0, 4)
          .map((q) => `${q.name} ${formatPrice(q.price)} (${quoteChangePhrase(q, 1)})`)
          .join('; ') +
        '.'
      : ''

  // ТЗ-267 задача 9: «сводка» без металога пайплайна; клозер — единственная
  // строка про следующую сводку («закончено» не нужно)
  let nextSummaryLine = `Следующая сводка — когда накопится ещё ${threshold} свежих.`
  if (accumulatedMs && accumulatedMs > 0 && freshCount > 0) {
    const perHour = freshCount / (accumulatedMs / 3_600_000)
    const hours = Math.max(1, Math.round(threshold / perHour))
    nextSummaryLine = `Следующая сводка — примерно через ${hours} ${pluralHours(hours)} при текущем темпе ленты.`
  }

  const text = [
    `Сводка рынка. За период — ${freshCount} свежих новостей, повторы убрал.`,
    mood,
    topTags.length > 0 ? `Главные темы периода: ${topTags.join(', ')}.` : '',
    criticals.length > 0 ? `Срочное: ${criticals[0].title}.` : '',
    highs.length > 0 ? `На заметку: ${highs[0].title}.` : '',
    quoteLine,
    nextSummaryLine,
  ]
    .filter(Boolean)
    .join(' ')

  const segments: RadioSegment[] = [
    {
      role: 'single',
      text: `Сводка рынка. За период — ${freshCount} свежих новостей, повторы убрал.`,
    },
    { role: 'single', text: mood },
    ...(topTags.length > 0
      ? [{ role: 'single' as const, text: `Главные темы периода: ${topTags.join(', ')}.` }]
      : []),
    ...criticals.slice(0, 2).map((n) => ({
      role: 'single' as const,
      text: `Срочное: ${titleWithText(n)}`,
    })),
    ...highs.slice(0, 1).map((n) => ({
      role: 'single' as const,
      text: `На заметку: ${n.title}.`,
    })),
    ...(quoteLine ? [{ role: 'single' as const, text: quoteLine }] : []),
    {
      role: 'single',
      text: nextSummaryLine,
    },
  ]

  return {
    id: `ms-${Date.now()}`,
    text,
    segments,
    createdAt: Date.now(),
    freshCount,
  }
}
