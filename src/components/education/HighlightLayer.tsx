/**
 * =============================================================================
 * PULSE — Выделения и заметки в уроках: слой поверх контента (ТЗ-237, этап 1)
 * =============================================================================
 *
 * Painting: один проход TreeWalker с картой текстовых нод (исключая
 * .chart-block — хосты React-порталов, table, существующие mark.edu-hl);
 * якорь — W3C TextQuoteSelector (exact + prefix/suffix + pos_hint), каскад:
 * полное совпадение контекста → ближайший к pos_hint → orphan (молча пропуск,
 * автоудаление запрещено §1 ТЗ).
 *
 * Тулбар: selectionchange (debounce 150 мс), pointerdown+preventDefault на
 * кнопках (иначе тап схлопывает selection до click — ловушка iOS, техлид),
 * позиция через computeSelectionToolbarPos (ТЗ-275 v2: резерв 120px под
 * нативный каллаут iOS с обеих сторон без порогов, кламп по реальным
 * offsetWidth/offsetHeight), z-index 320 (читалка — 200).
 *
 * Роли (§0): A (can_highlight) — «Выделить»/«Заметка»; B (залогинен без
 * записи) — те же → апселл §2.4; C (гость) — «Войдите…» → логин-модалка.
 * «Поделиться» — этап 2 (в этапе 1 скрыто, план после тимлид-ревью).
 *
 * Вёрстка 1:1 — §2.1-2.5 (классы в index.css).
 */

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'
import { Highlighter, StickyNote, Copy, Trash2, LogIn, Share2, HelpCircle } from 'lucide-react'
import {
  createHighlight,
  updateHighlightNote,
  shareHighlight,
  createQuoteShare,
  type Highlight,
} from '@/lib/educationApi'
import { requestExpansion, type LessonExpansion } from '@/lib/educationApi' // ТЗ-259
import QuoteShareSheet from './QuoteShare' // ТЗ-237 этап 2
import { logAnalyticsEvent } from '@/lib/analytics'
import { useUndoableDelete } from '@/hooks/useUndoableDelete' // ТЗ-240
import { computeSelectionToolbarPos, type SelectionEdges } from '@/lib/selectionToolbar' // ТЗ-275 v2

// ─── Painting ────────────────────────────────────────────────────────────────

interface TextMap {
  full: string
  nodes: { node: Text; start: number }[]
}

function collectText(root: HTMLElement): TextMap {
  const nodes: { node: Text; start: number }[] = []
  let full = ''
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const p = node.parentElement
      if (!p) return NodeFilter.FILTER_REJECT
      // chart-блоки — хосты React-порталов (убьём портал), таблицы — ломает вёрстку,
      // уже нарисованные mark — идемпотентность повторного прохода
      if (p.closest('.chart-block, table, mark.edu-hl, .hl-ignore')) return NodeFilter.FILTER_REJECT
      return node.nodeValue && node.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT
    },
  })
  let n: Node | null
  while ((n = walker.nextNode())) {
    nodes.push({ node: n as Text, start: full.length })
    full += (n as Text).nodeValue
  }
  return { full, nodes }
}

/** Выбрать вхождение exact: полное совпадение prefix+suffix → ближайший к pos_hint. */
function resolveOccurrence(full: string, h: Highlight): number {
  const idxs: number[] = []
  let i = full.indexOf(h.exact_text)
  while (i !== -1) { idxs.push(i); i = full.indexOf(h.exact_text, i + 1) }
  if (idxs.length === 0) return -1
  if (idxs.length === 1) return idxs[0]
  const ctx = idxs.filter(idx => {
    const pre = h.prefix ? full.slice(Math.max(0, idx - h.prefix.length), idx) === h.prefix : true
    const suf = h.suffix ? full.slice(idx + h.exact_text.length, idx + h.exact_text.length + h.suffix.length) === h.suffix : true
    return pre && suf
  })
  if (ctx.length === 1) return ctx[0]
  const pool = ctx.length > 0 ? ctx : idxs
  const hint = h.pos_hint ?? 0
  return pool.reduce((best, idx) => {
    const bestN = full.slice(0, best).split(h.exact_text).length - 1
    const idxN = full.slice(0, idx).split(h.exact_text).length - 1
    return Math.abs(idxN - hint) < Math.abs(bestN - hint) ? idx : best
  }, pool[0])
}

/** Обёртка диапазона [start, start+len) объединённого текста в <mark> (через границы нод). */
function wrapRange(map: TextMap, start: number, len: number, hlId: string): HTMLElement[] {
  const end = start + len
  const marks: HTMLElement[] = []
  for (const { node, start: ns } of map.nodes) {
    const ne = ns + (node.nodeValue?.length ?? 0)
    if (ne <= start || ns >= end) continue
    const from = Math.max(0, start - ns)
    const to = Math.min(node.nodeValue!.length, end - ns)
    // разрезаем ноду и оборачиваем [from, to)
    const target = node.splitText(from)
    target.splitText(to - from)
    const mark = document.createElement('mark')
    mark.className = 'edu-hl'
    mark.dataset.hlId = hlId
    target.parentNode?.replaceChild(mark, target)
    mark.appendChild(target)
    marks.push(mark)
  }
  return marks
}

function unpaint(root: HTMLElement) {
  root.querySelectorAll('mark.edu-hl').forEach(m => {
    const parent = m.parentNode
    if (!parent) return
    while (m.firstChild) parent.insertBefore(m.firstChild, m)
    parent.removeChild(m)
    parent.normalize()
  })
}

export function paintHighlights(root: HTMLElement, highlights: Highlight[]): void {
  unpaint(root)
  if (highlights.length === 0) return
  const map = collectText(root)
  // Приёмка ТЗ-237 (блокер F1): splitText первого хайлайта протухает карту
  // нод — второй хайлайт в той же текстовой ноде молча не рисовался.
  // Резолвим ВСЕ позиции до обёртки и оборачиваем с КОНЦА (по убыванию idx):
  // splitText сохраняет префикс в исходной ноде, поэтому нижележащие
  // диапазоны остаются валидными с той же картой.
  const resolved = highlights
    .map(h => ({ h, idx: resolveOccurrence(map.full, h) }))
    .filter((x): x is { h: Highlight; idx: number } => x.idx !== -1) // orphan — молча (§1 ТЗ)
    .sort((a, b) => b.idx - a.idx)
  for (const { h, idx } of resolved) {
    wrapRange(map, idx, h.exact_text.length, h.id)
  }
}

// ─── ТЗ-259: инлайн-маркеры «Детальнее» на фрагментах с готовым материалом ──
// Пунктирное подчёркивание лайм (#c8ff00), курсор pointer (мокап экран 1).
// Оборачиваем ПОСЛЕ хайлайтов (paintHighlights), т.к. splitText хайлайтов
// меняет DOM; собственные маркеры идут по той же текстовой карте.

function unpaintExpansions(root: HTMLElement) {
  root.querySelectorAll('mark.edu-exp').forEach(m => {
    const parent = m.parentNode
    if (!parent) return
    while (m.firstChild) parent.insertBefore(m.firstChild, m)
    parent.removeChild(m)
    parent.normalize()
  })
}

function wrapExpansionRange(map: TextMap, from: number, len: number, expId: string, exact: string, pending: boolean) {
  let remaining = len
  for (const node of map.nodes) {
    if (remaining <= 0) break
    const nodeStart = node.start
    const nodeEnd = node.start + node.node.nodeValue!.length
    if (nodeEnd <= from) continue
    const localFrom = Math.max(0, from - nodeStart)
    const localTo = Math.min(node.node.nodeValue!.length, nodeEnd - from)
    if (localTo <= localFrom) continue
    let target: Text = node.node
    if (localFrom > 0) target = target.splitText(localFrom)
    const to = Math.min(localTo - localFrom, remaining)
    if (to < target.nodeValue!.length) target.splitText(to)
    const mark = document.createElement('mark')
    mark.className = pending ? 'edu-exp edu-exp-pending' : 'edu-exp'
    mark.dataset.expId = expId
    mark.title = exact
    target.parentNode?.replaceChild(mark, target)
    mark.appendChild(target)
    remaining -= to
  }
}

export function paintExpansionMarks(root: HTMLElement, expansions: LessonExpansion[]): void {
  unpaintExpansions(root)
  // ТЗ-263 (решение 3): маркеры и для «собирается» — класс-модификатор
  // edu-exp-pending (полупрозрачный + pulse в CSS)
  const ready = expansions.filter(e => (e.status === 'ready' || e.status === 'generating') && e.exact_text)
  if (ready.length === 0) return
  const map = collectText(root)
  const resolved = ready
    .map(e => ({ e, idx: resolveOccurrence(map.full, { exact_text: e.exact_text, prefix: e.prefix, suffix: e.suffix, pos_hint: e.pos_hint } as Highlight) }))
    .filter((x): x is { e: LessonExpansion; idx: number } => x.idx !== -1)
    .sort((a, b) => b.idx - a.idx)
  for (const { e, idx } of resolved) {
    wrapExpansionRange(map, idx, e.exact_text.length, e.id, e.exact_text, e.status === 'generating')
  }
}

// ─── Компонент ───────────────────────────────────────────────────────────────

export type HlVariant = 'A' | 'B' | 'C'

interface ToolbarState {
  x: number
  y: number
  exact: string
  prefix: string
  suffix: string
  posHint: number
}

interface PopoverState {
  x: number
  y: number
  highlight: Highlight
}

interface NoteEditorState {
  x: number
  y: number
  /** Существующий хайлайт (редактирование) или null (создание из выделения). */
  highlight: Highlight | null
  selection?: Omit<ToolbarState, 'x' | 'y'>
  note: string
}

interface Props {
  container: HTMLElement | null
  lessonId: string
  courseSlug: string
  /** ТЗ-237 этап 2: название курса — на карточку-цитату. */
  courseTitle: string
  canHighlight: boolean
  isLoggedIn: boolean
  highlights: Highlight[]
  onCreated: (h: Highlight) => void
  onUpdated: (h: Highlight) => void
  onDeleted: (id: string) => void
  /** ТЗ-240: undo удаления из поповера — вернуть mark в стейт хоста */
  onRestored?: (h: Highlight) => void
  /** Тост «Скопировано»/«Сохранено» — паттерн хоста. */
  onToast: (msg: string) => void
  /** Первое сохранение за сессию фичи — для тоста «Сохранено в Заметки». */
  onFirstSaved?: () => void
  /** Гостевой CTA «Войдите…» — логин-модалка хоста (return на урок автоматический). */
  onLogin: () => void
  // ─── ТЗ-259 «Детальнее» ───
  /** Готовые материалы урока — инлайн-маркеры на фрагментах (пунктир лайм). */
  expansions?: LessonExpansion[]
  /** Клик по инлайн-маркеру / по готовому материалу из тулбара. */
  onOpenExpansion?: (e: LessonExpansion) => void
  /** ТЗ-263: материал только запрошен (201) — оптимистично в state хоста. */
  onRequested?: (e: LessonExpansion) => void
}

export default function HighlightLayer({
  container, lessonId, courseSlug, courseTitle, canHighlight, isLoggedIn,
  highlights, onCreated, onUpdated, onDeleted, onRestored, onToast, onFirstSaved, onLogin,
  expansions, onOpenExpansion, onRequested,
}: Props) {
  const navigate = useNavigate()
  // ТЗ-240: удаление из поповера — undo-паттерн (mark уходит оптимистично,
  // DELETE отложен на 5 сек, «Отменить» возвращает mark через onRestored)
  const { scheduleDelete } = useUndoableDelete()
  const variant: HlVariant = !isLoggedIn ? 'C' : canHighlight ? 'A' : 'B'
  const [toolbar, setToolbar] = useState<ToolbarState | null>(null)
  const [popover, setPopover] = useState<PopoverState | null>(null)
  const [noteEditor, setNoteEditor] = useState<NoteEditorState | null>(null)
  const [upsell, setUpsell] = useState(false)
  const [shareTarget, setShareTarget] = useState<{ quote: string; shareUrl: string; note?: string | null } | null>(null)
  const busyRef = useRef(false)
  const toolbarShownRef = useRef(false)
  const toolbarRef = useRef<HTMLDivElement | null>(null)
  const lastSelEdgesRef = useRef<SelectionEdges | null>(null)

  // ─── Painting: по контенту и списку хайлайтов ───
  useEffect(() => {
    if (!container) return
    paintHighlights(container, highlights)
    // ТЗ-259: маркеры «Детальнее» поверх (после хайлайтов — их splitText меняет DOM)
    if (expansions && expansions.length > 0) paintExpansionMarks(container, expansions)
    return () => {
      if (!container.isConnected) return
      unpaint(container)
      unpaintExpansions(container)
    }
  }, [container, highlights, lessonId, expansions])

  // ТЗ-259: клик по инлайн-маркеру → открыть материал (делегирование)
  useEffect(() => {
    if (!container || !onOpenExpansion || !expansions?.length) return
    const onClick = (ev: MouseEvent) => {
      const mark = (ev.target as HTMLElement).closest?.('mark.edu-exp')
      if (!mark) return
      const exp = expansions.find(e => e.id === (mark as HTMLElement).dataset.expId)
      if (exp && onOpenExpansion) { ev.preventDefault(); onOpenExpansion(exp) }
    }
    container.addEventListener('click', onClick)
    return () => container.removeEventListener('click', onClick)
  }, [container, expansions, onOpenExpansion])

  // ─── Selection → тулбар (debounce 150 мс) ───
  useEffect(() => {
    if (!container) return
    let t: number | undefined
    const onChange = () => {
      window.clearTimeout(t)
      t = window.setTimeout(() => {
        const sel = window.getSelection()
        if (!sel || sel.isCollapsed || !container.contains(sel.anchorNode)) {
          lastSelEdgesRef.current = null
          setToolbar(null)
          toolbarShownRef.current = false
          return
        }
        const text = sel.toString().trim()
        if (!text || text.length > 2000) { lastSelEdgesRef.current = null; setToolbar(null); return }
        const range = sel.getRangeAt(0)
        // prefix/suffix/pos_hint — по тексту контейнера (W3C TextQuoteSelector)
        const pre = document.createRange()
        pre.selectNodeContents(container)
        pre.setEnd(range.startContainer, range.startOffset)
        const before = pre.toString()
        const post = document.createRange()
        post.selectNodeContents(container)
        post.setStart(range.endContainer, range.endOffset)
        const after = post.toString()
        const exact = text
        const posHint = before.split(exact).length - 1
        // ТЗ-275 v2: фиксированный резерв 120px под нативный каллаут iOS (без порогов
        // переворота); низ — по последнему rect, верх — по первому. Кламп X/Y —
        // по реальным размерам плашки (fallback 260×46 до первого замера).
        const rects = range.getClientRects()
        const last = rects[rects.length - 1] || range.getBoundingClientRect()
        const first = rects[0] || last
        const edges: SelectionEdges = { firstTop: first.top, lastBottom: last.bottom, anchorLeft: last.left }
        lastSelEdgesRef.current = edges
        const { x, y } = computeSelectionToolbarPos(
          edges,
          { width: window.innerWidth, height: window.innerHeight },
          toolbarRef.current?.offsetWidth || null,
          toolbarRef.current?.offsetHeight || null,
          260,
        )
        setToolbar({ x, y, exact, prefix: before.slice(-64), suffix: after.slice(0, 64), posHint })
        if (!toolbarShownRef.current) {
          toolbarShownRef.current = true
          logAnalyticsEvent('hl_toolbar_shown', { variant })
        }
      }, 150)
    }
    document.addEventListener('selectionchange', onChange)
    return () => { document.removeEventListener('selectionchange', onChange); window.clearTimeout(t) }
  }, [container, variant])

  // ТЗ-275 v2: после рендера замеряем реальные offsetWidth/offsetHeight плашки и один раз
  // доклампливаем позицию (повторный проход с теми же размерами позицию не меняет — цикла нет).
  useLayoutEffect(() => {
    const el = toolbarRef.current
    const edges = lastSelEdgesRef.current
    if (!toolbar || !el || !edges) return
    const pos = computeSelectionToolbarPos(
      edges,
      { width: window.innerWidth, height: window.innerHeight },
      el.offsetWidth || null,
      el.offsetHeight || null,
      260,
    )
    if (pos.x !== toolbar.x || pos.y !== toolbar.y) {
      setToolbar(prev => (prev ? { ...prev, x: pos.x, y: pos.y } : prev))
    }
  }, [toolbar])

  // ─── Тап по <mark> → поповер (залогинен) ───
  useEffect(() => {
    if (!container) return
    const onClick = (e: MouseEvent) => {
      const mark = (e.target as HTMLElement).closest?.('mark.edu-hl') as HTMLElement | null
      if (!mark) { setPopover(null); return }
      if (!isLoggedIn) return // гостю поповер не показывается (5.1 п.6)
      const h = highlights.find(x => x.id === mark.dataset.hlId)
      if (!h) return
      const r = mark.getBoundingClientRect()
      setToolbar(null)
      setPopover({
        x: Math.min(Math.max(8, r.left), window.innerWidth - 8 - 220),
        y: Math.min(r.bottom + 6, window.innerHeight - 200),
        highlight: h,
      })
    }
    container.addEventListener('click', onClick)
    return () => container.removeEventListener('click', onClick)
  }, [container, highlights, isLoggedIn])

  // Закрытие поповера/тулбара по скроллу/ресайзу
  useEffect(() => {
    const close = () => { setPopover(null) }
    window.addEventListener('scroll', close, { passive: true })
    window.addEventListener('resize', close)
    return () => { window.removeEventListener('scroll', close); window.removeEventListener('resize', close) }
  }, [])

  // ─── Действия ───

  const requireEnrolled = useCallback((): boolean => {
    if (variant === 'B') { setUpsell(true); return false }
    return true
  }, [variant])

  const doCreate = useCallback(async (note: string | null, sel: Omit<ToolbarState, 'x' | 'y'>) => {
    if (busyRef.current) return
    busyRef.current = true
    try {
      const h = await createHighlight({
        lesson_id: lessonId,
        exact_text: sel.exact,
        prefix: sel.prefix || null,
        suffix: sel.suffix || null,
        pos_hint: sel.posHint,
        note,
      })
      onCreated(h)
      window.getSelection()?.removeAllRanges()
      setToolbar(null)
      setNoteEditor(null)
      logAnalyticsEvent('hl_created', { variant })
      if (note) logAnalyticsEvent('hl_note_saved', { variant })
      if (!note) onToast('Выделение сохранено')
      onFirstSaved?.()
    } catch (err: any) {
      // fallback §0.2: DTO устарел — сервер сказал not_enrolled → апселл
      if (err?.status === 403 && err?.data?.error === 'not_enrolled') setUpsell(true)
      else onToast('Не удалось сохранить выделение')
    } finally {
      busyRef.current = false
    }
  }, [lessonId, onCreated, onToast, onFirstSaved, variant])

  const handleHighlightClick = useCallback(() => {
    logAnalyticsEvent('hl_create_click', { variant })
    if (!toolbar) return
    if (variant === 'C') return // у C своя кнопка
    if (!requireEnrolled()) return
    void doCreate(null, toolbar)
  }, [toolbar, variant, requireEnrolled, doCreate])

  const handleNoteClick = useCallback(() => {
    logAnalyticsEvent('hl_create_click', { variant })
    if (!toolbar) return
    if (!requireEnrolled()) return
    const { x, y, ...sel } = toolbar
    setToolbar(null)
    setNoteEditor({ x, y, highlight: null, selection: sel, note: '' })
  }, [toolbar, variant, requireEnrolled])

  const handleShareFromToolbar = useCallback(async () => {
    if (!toolbar || busyRef.current) return
    logAnalyticsEvent('hl_create_click', { variant, action: 'share' })
    const sel = { ...toolbar }
    setToolbar(null)
    busyRef.current = true
    try {
      // Если выделение внутри существующего хайлайта — шерим его, не создаём дубль.
      const selection = typeof window !== 'undefined' ? window.getSelection() : null
      const range = selection && selection.rangeCount > 0 ? selection.getRangeAt(0) : null
      const anchorEl = range?.commonAncestorContainer
        ? (range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
            ? (range.commonAncestorContainer as Element)
            : range.commonAncestorContainer.parentElement)
        : null
      const existingMark = anchorEl?.closest('mark.edu-hl') as HTMLElement | null
      const existingId = existingMark?.dataset.hlId
      if (existingId) {
        const existing = highlights.find(h => h.id === existingId)
        if (existing) {
          const r = await shareHighlight(existing.id)
          window.getSelection()?.removeAllRanges()
          setShareTarget({ quote: existing.exact_text, shareUrl: r.share_url, note: existing.note })
          onFirstSaved?.()
          return
        }
      }
      let url: string
      if (variant === 'A') {
        // из нового выделения: POST /highlights (токен в ответе) — хайлайт сохраняется
        const h = await createHighlight({
          lesson_id: lessonId, exact_text: sel.exact,
          prefix: sel.prefix || null, suffix: sel.suffix || null, pos_hint: sel.posHint,
        })
        onCreated(h)
        const r = await shareHighlight(h.id)
        url = r.share_url
        onFirstSaved?.()
      } else {
        // вариант B: quote-shares — без сохранения заметки (виральность, 3.2)
        const r = await createQuoteShare({
          lesson_id: lessonId, exact_text: sel.exact,
          prefix: sel.prefix || null, suffix: sel.suffix || null, pos_hint: sel.posHint,
        })
        url = r.share_url
      }
      window.getSelection()?.removeAllRanges()
      setShareTarget({ quote: sel.exact, shareUrl: url, note: null })
    } catch (err: any) {
      if (err?.status === 403 && err?.data?.error === 'not_enrolled') setUpsell(true)
      else onToast('Не удалось подготовить шеринг')
    } finally {
      busyRef.current = false
    }
  }, [toolbar, variant, lessonId, highlights, onCreated, onFirstSaved, onToast])

  const handleShareExisting = useCallback(async (h: Highlight) => {
    if (busyRef.current) return
    busyRef.current = true
    setPopover(null)
    try {
      const r = await shareHighlight(h.id)
      setShareTarget({ quote: h.exact_text, shareUrl: r.share_url, note: h.note })
    } catch {
      onToast('Не удалось подготовить шеринг')
    } finally {
      busyRef.current = false
    }
  }, [onToast])

  const handleGuestLogin = useCallback(() => {
    logAnalyticsEvent('hl_login_click', {})
    setToolbar(null)
    onLogin()
  }, [onLogin])

  const handleCopyQuote = useCallback((h: Highlight) => {
    navigator.clipboard?.writeText(h.exact_text).then(
      () => onToast('Цитата скопирована'),
      () => onToast('Не удалось скопировать'),
    )
    setPopover(null)
  }, [onToast])

  const handleEditNote = useCallback((h: Highlight) => {
    const mark = container?.querySelector(`mark[data-hl-id="${h.id}"]`)
    const r = mark?.getBoundingClientRect()
    setPopover(null)
    setNoteEditor({
      x: r ? Math.min(Math.max(8, r.left), window.innerWidth - 340) : 12,
      y: r ? Math.min(r.bottom + 6, window.innerHeight - 220) : 80,
      highlight: h,
      note: h.note ?? '',
    })
  }, [container])

  const handleSaveNote = useCallback(async () => {
    if (!noteEditor) return
    const note = noteEditor.note.trim() || null
    if (noteEditor.highlight) {
      try {
        const updated = await updateHighlightNote(noteEditor.highlight.id, note)
        onUpdated(updated)
        logAnalyticsEvent('hl_note_saved', { variant })
        onToast(note ? 'Заметка сохранена' : 'Заметка удалена')
      } catch {
        onToast('Не удалось сохранить заметку')
      }
      setNoteEditor(null)
    } else if (noteEditor.selection) {
      void doCreate(note, noteEditor.selection)
    }
  }, [noteEditor, onUpdated, onToast, doCreate, variant])

  // ТЗ-240: undo-паттерн. Mark убирается из DOM сразу (оптимистично),
  // DELETE уходит через 5 сек, если юзер не нажал «Отменить» в тосте.
  // Поповер закрывается сразу, тост живёт на странице урока (глобальный ToastProvider).
  const handleDelete = useCallback((h: Highlight) => {
    onDeleted(h.id)
    setPopover(null)
    scheduleDelete(h.id, {
      surface: 'lesson_popover',
      onRestored: () => onRestored?.(h),
    })
  }, [onDeleted, onRestored, scheduleDelete])

  // ─── Рендер (порталы в body, z-index 320/400 — над читалкой 200) ───

  return (
    <>
      {toolbar && createPortal(
        <div
          ref={toolbarRef}
          className="hl-toolbar"
          style={{
            position: 'fixed',
            left: toolbar.x,
            top: toolbar.y,
            zIndex: 320,
            // ТЗ-275: на экране 390px 4 кнопки шире вьюпорта — переносим, а не обрезаем «Детальнее»
            maxWidth: 'calc(100vw - 16px)',
            flexWrap: 'wrap',
          }}
          // pointerdown+preventDefault: тап не схлопывает selection до click (iOS)
          onPointerDown={(e) => e.preventDefault()}
        >
          {variant === 'C' ? (
            <button type="button" className="primary" onClick={handleGuestLogin}>
              <LogIn size={13} /> Войдите, чтобы сохранять выделения
            </button>
          ) : (
            <>
              <button type="button" className="primary" onClick={handleHighlightClick}>
                <Highlighter size={13} /> Выделить
              </button>
              <button type="button" onClick={handleNoteClick}>
                <StickyNote size={13} /> Заметка
              </button>
              <button type="button" onClick={() => void handleShareFromToolbar()}>
                <Share2 size={13} /> Поделиться
              </button>
              {/* ТЗ-259: «Детальнее» — общий ИИ-слой раскрытия фрагмента.
                  Дизайн-мокап: акцент лайм, бейдж «ИИ». Больше пары
                  предложений (>300) — disabled с подсказкой. */}
              <button
                type="button"
                className="exp-btn"
                disabled={!toolbar || toolbar.exact.length > 300}
                title={!toolbar ? undefined : toolbar.exact.length > 300 ? 'Не более пары предложений' : 'Заказать мини-урок по фрагменту'}
                onClick={() => {
                  if (!toolbar) return
                  const t = toolbar
                  setToolbar(null)
                  toolbarShownRef.current = false
                  requestExpansion(lessonId, { exact_text: t.exact, prefix: t.prefix, suffix: t.suffix, pos_hint: t.posHint })
                    .then(({ expansion }) => {
                      onRequested?.(expansion) // ТЗ-263: «собирается» сразу в панели
                      if (expansion.status === 'ready' && onOpenExpansion) {
                        onOpenExpansion(expansion)
                      } else if (expansion.status === 'generating' && !expansion.title) {
                        onToast('Материал собирается — пришлём уведомление')
                      } else {
                        onOpenExpansion?.(expansion)
                      }
                    })
                    .catch((err: any) => {
                      const msg = err?.status === 429
                        ? 'Лимит: на бесплатном тарифе — один запрос в сутки'
                        : err?.status === 422
                          ? (err?.message || 'Выделите фрагмент от 20 до 300 символов')
                          : 'Не удалось создать запрос — попробуйте позже'
                      onToast(msg)
                    })
                }}
              >
                <HelpCircle size={13} /> Детальнее<span className="exp-ai">ИИ</span>
              </button>
            </>
          )}
        </div>,
        document.body,
      )}

      {popover && createPortal(
        <div className="hl-popover" style={{ position: 'fixed', left: popover.x, top: popover.y, zIndex: 320 }}>
          <button type="button" onClick={() => handleCopyQuote(popover.highlight)}>
            <Copy size={14} /> Копировать цитату
          </button>
          <button type="button" onClick={() => void handleShareExisting(popover.highlight)}>
            <Share2 size={14} /> Поделиться
          </button>
          {canHighlight && (
            <button type="button" onClick={() => handleEditNote(popover.highlight)}>
              <StickyNote size={14} /> {popover.highlight.note ? 'Изменить заметку' : 'Заметка'}
            </button>
          )}
          {canHighlight && (
            <>
              <div className="sep" />
              <button type="button" className="danger" onClick={() => handleDelete(popover.highlight)}>
                <Trash2 size={14} /> Удалить
              </button>
            </>
          )}
        </div>,
        document.body,
      )}

      {noteEditor && createPortal(
        <div className="hl-note-editor" style={{ position: 'fixed', left: noteEditor.x, top: noteEditor.y, zIndex: 320 }}>
          <textarea
            autoFocus
            placeholder="Заметка к выделению…"
            value={noteEditor.note}
            onChange={(e) => setNoteEditor({ ...noteEditor, note: e.target.value })}
            onKeyDown={(e) => {
              if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') void handleSaveNote()
              if (e.key === 'Escape') setNoteEditor(null)
            }}
          />
          <div className="row">
            <button type="button" className="hl-popover-btn ghost" style={{ background: 'none', border: '1px solid #222222', borderRadius: 8, color: '#9CA3AF', font: '600 12.5px Inter', padding: '7px 12px', cursor: 'pointer' }} onClick={() => setNoteEditor(null)}>
              Отмена
            </button>
            <button type="button" style={{ background: '#00D4FF', border: 'none', borderRadius: 8, color: '#060606', font: '600 12.5px Inter', padding: '7px 12px', cursor: 'pointer' }} onClick={() => void handleSaveNote()}>
              Сохранить
            </button>
          </div>
        </div>,
        document.body,
      )}

      {shareTarget && (
        <QuoteShareSheet
          quote={shareTarget.quote}
          note={shareTarget.note}
          courseTitle={courseTitle}
          shareUrl={shareTarget.shareUrl}
          onClose={() => setShareTarget(null)}
          onToast={onToast}
        />
      )}

      {upsell && createPortal(
        <>
          <div className="hl-upsell-dim" onClick={() => setUpsell(false)} />
          <div className="hl-upsell">
            <h3>Запишитесь на курс</h3>
            <p>Запишитесь на курс, чтобы сохранять выделения и заметки — они будут ждать вас в любом уроке.</p>
            <div className="row">
              <button
                type="button"
                className="primary"
                onClick={() => {
                  logAnalyticsEvent('hl_upsell_click', {})
                  navigate(`/education/${courseSlug}`)
                }}
              >
                Перейти к курсу
              </button>
              <button type="button" className="ghost" onClick={() => setUpsell(false)}>Отмена</button>
            </div>
          </div>
        </>,
        document.body,
      )}
    </>
  )
}
