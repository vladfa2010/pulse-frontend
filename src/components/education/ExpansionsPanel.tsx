import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Loader2, Flag, Highlighter, StickyNote, Share2, HelpCircle, ArrowLeft } from 'lucide-react'
import {
  reportExpansion, trackExpansionOpen, requestChildExpansion,
  fetchExpansionHighlights, createHighlight, type LessonExpansion, type Highlight,
} from '@/lib/educationApi'
import { computeSelectionToolbarPos, type SelectionEdges } from '@/lib/selectionToolbar'

// ─── Мини markdown-рендер (без зависимостей; эскейп первым — XSS невозможен) ─

function escapeHtml(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
}

export function renderExpansionMd(md: string): string {
  const lines = escapeHtml(md).split(/\r?\n/)
  const out: string[] = []
  let inList = false
  const closeList = () => { if (inList) { out.push('</ul>'); inList = false } }
  for (const raw of lines) {
    const line = raw.trimEnd()
    if (!line.trim()) { closeList(); continue }
    const h = /^(#{1,4})\s+(.*)$/.exec(line)
    if (h) { closeList(); const lvl = Math.min(4, h[1].length + 1); out.push(`<h${lvl}>${inline(h[2])}</h${lvl}>`); continue }
    const li = /^[-*]\s+(.*)$/.exec(line)
    if (li) { if (!inList) { out.push('<ul>'); inList = true } out.push(`<li>${inline(li[1])}</li>`); continue }
    closeList()
    out.push(`<p>${inline(line)}</p>`)
  }
  closeList()
  return out.join('\n')
}

function inline(s: string): string {
  return s
    .replace(/\[(\d+)\]/g, '<sup style="color:#c8ff00;font-weight:700">[$1]</sup>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g, '<a href="$2" target="_blank" rel="noopener noreferrer" style="color:#00D4FF">$1</a>')
}

function factcheckLabel(e: LessonExpansion): { text: string; color: string } {
  const n = e.factcheck_refs.length
  if (e.factcheck_status === 'verified') return { text: `проверено по ${n} источникам`, color: '#34D399' }
  if (e.factcheck_status === 'partial') return { text: `частично проверено · ${n} источников`, color: '#FBBF24' }
  return { text: 'не подтверждено источниками', color: '#F87171' }
}


// ─── Модал материала (мокап экран 3) ─────────────────────────────────────────

// ТЗ-264: навигация по дереву — стек открытых материалов; под-материал
// открывается в том же модале с «← Назад» и крошкой родителя.
export function ExpansionModal({ expansion, stack, onBack, onClose, onToast, onChildRequested }: {
  expansion: LessonExpansion | null
  stack?: LessonExpansion[]
  onBack?: () => void
  onClose: () => void
  onToast?: (m: string) => void
  onChildRequested?: (e: LessonExpansion) => void
}) {
  const [reportOpen, setReportOpen] = useState(false)
  const [reportSent, setReportSent] = useState(false)
  const [reason, setReason] = useState('')
  const onToastRef = useRef(onToast)
  onToastRef.current = onToast
  // ─── ТЗ-264: выделения внутри материала (лёгкий контур, не HighlightLayer) ───
  const bodyRef = useRef<HTMLDivElement | null>(null)
  const [hlItems, setHlItems] = useState<Highlight[]>([])
  const [miniToolbar, setMiniToolbar] = useState<{ x: number; y: number; exact: string; prefix: string; suffix: string; posHint: number } | null>(null)
  const miniToolbarRef = useRef<HTMLDivElement | null>(null)
  const lastMiniEdgesRef = useRef<SelectionEdges | null>(null)

  // ТЗ-264 фикс ревью (Д-2): тот же класс бага, что блокер F1 ТЗ-237 —
  // splitText первой обёртки протухает карту нод. Резолвим ВСЕ позиции
  // ДО обёртки и оборачиваем с КОНЦА (по убыванию idx); вхождение ищем
  // с учётом pos_hint/prefix как на уроке.
  const paintModalHighlights = useCallback((root: HTMLElement, items: Highlight[]) => {
    root.querySelectorAll('mark.edu-hl-modal').forEach(m => {
      const parent = m.parentNode
      if (!parent) return
      while (m.firstChild) parent.insertBefore(m.firstChild, m)
      parent.removeChild(m)
      parent.normalize()
    })
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
    const nodes: Text[] = []
    let n: Node | null
    while ((n = walker.nextNode())) nodes.push(n as Text)
    const full = nodes.map(x => x.nodeValue).join('')
    let base = 0
    const spans: { node: Text; start: number; len: number }[] = []
    for (const node of nodes) {
      spans.push({ node, start: base, len: node.nodeValue!.length })
      base += node.nodeValue!.length
    }
    const resolveIdx = (h: Highlight): number => {
      let from = 0
      let occurrence = 0
      for (;;) {
        const idx = full.indexOf(h.exact_text, from)
        if (idx === -1) return -1
        if (h.pos_hint != null && occurrence !== h.pos_hint) { occurrence++; from = idx + 1; continue }
        if (h.prefix) {
          const before = full.slice(Math.max(0, idx - h.prefix.length), idx)
          if (before !== h.prefix.slice(-before.length)) { occurrence++; from = idx + 1; continue }
        }
        return idx
      }
    }
    const resolved = items
      .map(h => ({ h, idx: resolveIdx(h) }))
      .filter((x): x is { h: Highlight; idx: number } => x.idx !== -1)
      .sort((a, b) => b.idx - a.idx)
    for (const { h, idx } of resolved) {
      const end = idx + h.exact_text.length
      for (const sp of spans) {
        if (sp.start >= end) break
        if (sp.start + sp.len <= idx) continue
        const localFrom = Math.max(0, idx - sp.start)
        const localTo = Math.min(sp.len, end - sp.start)
        if (localTo <= localFrom) continue
        let target: Text = sp.node
        if (localFrom > 0) target = target.splitText(localFrom)
        const to = localTo - localFrom
        if (to < target.nodeValue!.length) target.splitText(to)
        const mark = document.createElement('mark')
        mark.className = 'edu-hl-modal'
        mark.dataset.hlId = h.id
        target.parentNode?.replaceChild(mark, target)
        mark.appendChild(target)
      }
    }
  }, [])

  useEffect(() => {
    if (!expansion) return
    setReportOpen(false)
    setReportSent(false)
    setReason('')
    setMiniToolbar(null)
    trackExpansionOpen(expansion.id).catch(() => undefined)
    fetchExpansionHighlights(expansion.id)
      .then(d => {
        const items = Array.isArray(d?.items) ? d.items : []
        setHlItems(items)
        if (bodyRef.current && items.length > 0) paintModalHighlights(bodyRef.current, items)
      })
      .catch(() => setHlItems([]))
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expansion, onClose, paintModalHighlights])

  // selectionchange внутри тела модала → мини-тулбар
  useEffect(() => {
    if (!expansion) return
    let t: number | undefined
    const onChange = () => {
      window.clearTimeout(t)
      t = window.setTimeout(() => {
        const sel = window.getSelection()
        const body = bodyRef.current
        if (!sel || sel.isCollapsed || !body || !body.contains(sel.anchorNode)) {
          lastMiniEdgesRef.current = null
          setMiniToolbar(null)
          return
        }
        const text = sel.toString().trim()
        if (!text) { lastMiniEdgesRef.current = null; setMiniToolbar(null); return }
        const range = sel.getRangeAt(0)
        const pre = document.createRange()
        pre.selectNodeContents(body)
        pre.setEnd(range.startContainer, range.startOffset)
        const rect = range.getBoundingClientRect()
        // ТЗ-275 v2: резерв 120px под каллаут iOS + кламп по реальным размерам (fallback 300×46)
        const edges: SelectionEdges = { firstTop: rect.top, lastBottom: rect.bottom, anchorLeft: rect.left }
        lastMiniEdgesRef.current = edges
        const { x, y } = computeSelectionToolbarPos(
          edges,
          { width: window.innerWidth, height: window.innerHeight },
          miniToolbarRef.current?.offsetWidth || null,
          miniToolbarRef.current?.offsetHeight || null,
          300,
        )
        setMiniToolbar({
          x,
          y,
          exact: text,
          prefix: pre.toString().slice(-64),
          suffix: '',
          posHint: pre.toString().split(text).length - 1,
        })
      }, 150)
    }
    document.addEventListener('selectionchange', onChange)
    return () => { document.removeEventListener('selectionchange', onChange); window.clearTimeout(t) }
  }, [expansion])

  // ТЗ-275 v2: однократный пересчёт позиции мини-тулбара по реальным offsetWidth/offsetHeight
  useLayoutEffect(() => {
    const el = miniToolbarRef.current
    const edges = lastMiniEdgesRef.current
    if (!miniToolbar || !el || !edges) return
    const pos = computeSelectionToolbarPos(
      edges,
      { width: window.innerWidth, height: window.innerHeight },
      el.offsetWidth || null,
      el.offsetHeight || null,
      300,
    )
    if (pos.x !== miniToolbar.x || pos.y !== miniToolbar.y) {
      setMiniToolbar(prev => (prev ? { ...prev, x: pos.x, y: pos.y } : prev))
    }
  }, [miniToolbar])

  const doHighlight = (withNote: boolean) => {
    if (!expansion || !miniToolbar) return
    createHighlight({
      lesson_id: '', expansion_id: expansion.id,
      exact_text: miniToolbar.exact, prefix: miniToolbar.prefix, suffix: miniToolbar.suffix, pos_hint: miniToolbar.posHint,
      note: withNote ? ' ' : null,
    })
      .then(h => {
        const next = [...hlItems, h]
        setHlItems(next)
        if (bodyRef.current) paintModalHighlights(bodyRef.current, next)
        onToastRef.current?.(withNote ? 'Заметка сохранена' : 'Выделение сохранено')
      })
      .catch(() => onToastRef.current?.('Не удалось сохранить'))
      .finally(() => setMiniToolbar(null))
  }

  const doChildRequest = () => {
    if (!expansion || !miniToolbar) return
    const t = miniToolbar
    setMiniToolbar(null)
    requestChildExpansion(expansion.id, { exact_text: t.exact, prefix: t.prefix, suffix: t.suffix, pos_hint: t.posHint })
      .then(({ expansion: child }) => {
        onChildRequested?.(child)
        onToastRef.current?.('Материал собирается — пришлём уведомление')
      })
      .catch((err: any) => {
        if (err?.status === 403) onToastRef.current?.('Дальше не копаем')
        else if (err?.status === 400) onToastRef.current?.('Фрагмент не найден в материале')
        else if (err?.status === 429) onToastRef.current?.('Лимит: на бесплатном тарифе — один запрос в сутки')
        else onToastRef.current?.('Не удалось создать запрос')
      })
  }

  if (!expansion) return null
  const fc = factcheckLabel(expansion)
  const bodyMd = expansion.body_md
  const parent = stack && stack.length > 0 ? stack[stack.length - 1] : null
  const canDig = expansion.depth < 2

  return createPortal(
    <div className="exp-modal-overlay" onClick={onClose}>
      <div className="exp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="exp-modal-head">
          <span className="exp-modal-kicker">
            {parent ? `‹ ${parent.title.slice(0, 40)}${parent.title.length > 40 ? '…' : ''}` : 'Детальнее по выделению'}
          </span>
          <span style={{ display: 'flex', gap: 8 }}>
            {parent && (
              <button type="button" className="exp-modal-close" onClick={onBack} aria-label="Назад" title="Назад к родителю">
                <ArrowLeft size={18} />
              </button>
            )}
            <button type="button" className="exp-modal-close" onClick={onClose} aria-label="Закрыть"><X size={18} /></button>
          </span>
        </div>
        <h2 className="exp-modal-title">{expansion.title || 'Материал собирается…'}</h2>
        {expansion.status === 'generating' ? (
          <div className="exp-generating">
            <Loader2 size={20} className="animate-spin" style={{ color: '#c8ff00' }} />
            <span>обычно 5–15 минут — проверка не бывает мгновенной</span>
          </div>
        ) : (
          <>
            {bodyMd && (
              <div className="exp-modal-body" ref={bodyRef} dangerouslySetInnerHTML={{ __html: renderExpansionMd(bodyMd) }} />
            )}
            {expansion.factcheck_refs.length > 0 && (
              <div className="exp-sources">
                <div className="exp-sources-title">Источники</div>
                {expansion.factcheck_refs.map((r, i) => (
                  <a key={i} href={r.url} target="_blank" rel="noopener noreferrer" className="exp-source">
                    {i + 1}. {r.title}
                  </a>
                ))}
              </div>
            )}
          </>
        )}
        <div className="exp-disclaimer">
          Материал собран ИИ-агентом и проверен по первоисточникам. Проверяйте цифры по ссылкам перед торговыми решениями.
        </div>
        {/* ТЗ-267 Задача 3: постоянный дисклеймер (осознанное дублирование со
            строкой в body_md по ТЗ-263 ред.2 — гарантия даже при правке тела) */}
        <div style={{ marginTop: 6, fontSize: 10.5, color: '#6B7280', textAlign: 'center' }}>
          Материал не является инвестиционной рекомендацией.
        </div>
        <div className="exp-modal-foot">
          <span style={{ color: fc.color, fontSize: 12, fontWeight: 600 }}>Фактчек: {fc.text}</span>
          {reportSent ? (
            <span style={{ color: '#9CA3AF', fontSize: 12 }}>Жалоба отправлена — материал скрыт до проверки</span>
          ) : reportOpen ? (
            <span className="exp-report-form">
              <input
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                placeholder="Причина (необязательно)"
                maxLength={300}
              />
              <button
                type="button"
                onClick={() => {
                  const r = reason.trim() || undefined
                  reportExpansion(expansion.id, r)
                    .then(() => setReportSent(true))
                    .catch((err: any) => {
                      if (err?.status === 409) setReportSent(true)
                      else onToastRef.current?.('Не удалось отправить — попробуйте позже')
                    })
                }}
              >
                Отправить
              </button>
            </span>
          ) : (
            <button type="button" className="exp-report-btn" onClick={() => setReportOpen(true)}>
              <Flag size={12} /> Пожаловаться
            </button>
          )}
        </div>
      </div>
      {miniToolbar && createPortal(
        <div
          ref={miniToolbarRef}
          className="exp-mini-toolbar"
          style={{
            position: 'fixed',
            left: miniToolbar.x,
            top: miniToolbar.y,
            zIndex: 420,
            maxWidth: 'calc(100vw - 16px)',
            flexWrap: 'wrap',
          }}
        >
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => doHighlight(false)}>
            <Highlighter size={12} /> Выделить
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => doHighlight(true)}>
            <StickyNote size={12} /> Заметка
          </button>
          <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => {
            const url = `${window.location.origin}/education/lesson/${expansion.lesson_id ?? new URLSearchParams(window.location.search).get('lesson') ?? ''}?expansion=${expansion.id}`
            navigator.clipboard?.writeText(url).catch(() => undefined)
            onToastRef.current?.('Ссылка на материал скопирована')
            setMiniToolbar(null)
          }}>
            <Share2 size={12} /> Поделиться
          </button>
          {canDig && miniToolbar.exact.length >= 20 && (
            <button type="button" className="exp-dig" onMouseDown={(e) => e.preventDefault()} onClick={doChildRequest}>
              <HelpCircle size={12} /> Детальнее<span className="exp-ai">ИИ</span>
            </button>
          )}
        </div>,
        document.body,
      )}
    </div>,
    document.body,
  )
}

function ExpCard({ e, onOpen }: { e: LessonExpansion; onOpen: (e: LessonExpansion) => void }) {
  const fc = factcheckLabel(e)
  if (e.status === 'generating') {
    return (
      <div className="exp-card exp-card-generating">
        <div className="exp-card-title">{e.title || 'Собирается…'}</div>
        <div className="exp-card-quote">«{e.exact_text.slice(0, 80)}{e.exact_text.length > 80 ? '…' : ''}»</div>
        <div className="exp-card-meta">
          <Loader2 size={12} className="animate-spin" style={{ color: '#c8ff00' }} />
          <span>фактчек идёт · обычно 5–15 минут</span>
        </div>
      </div>
    )
  }
  return (
    <button type="button" className="exp-card" onClick={() => onOpen(e)}>
      <div className="exp-card-title">{e.title}</div>
      <div className="exp-card-quote">«{e.exact_text.slice(0, 80)}{e.exact_text.length > 80 ? '…' : ''}»</div>
      <div className="exp-card-meta">
        <span style={{ color: fc.color }}>{fc.text}</span>
        <span>открыли {e.opens_count} раз</span>
      </div>
    </button>
  )
}

// ─── Вкладка «Детальнее (N)» под уроком (мокап экран 2) ─────────────────────

export function ExpansionsPanel({
  items, onOpen,
}: { items: LessonExpansion[]; onOpen: (e: LessonExpansion) => void }) {
  const rootsReady = useMemo(() => items.filter(i => i.status === 'ready' && !i.parent_expansion_id), [items])
  const rootsGen = useMemo(() => items.filter(i => i.status === 'generating' && !i.parent_expansion_id), [items])
  const childrenOf = useMemo(() => {
    const map = new Map<string, LessonExpansion[]>()
    for (const i of items) {
      if (!i.parent_expansion_id) continue
      const list = map.get(i.parent_expansion_id) ?? []
      list.push(i)
      map.set(i.parent_expansion_id, list)
    }
    return map
  }, [items])
  const total = items.length

  return (
    <section className="exp-panel">
      <div className="exp-panel-head">Детальнее <span className="exp-count">{total}</span></div>
      {total === 0 ? (
        <div className="exp-empty">
          Выделите непонятный фрагмент в тексте урока и нажмите «Детальнее» — платформа напишет
          мини-урок и проверит его по первоисточникам.
        </div>
      ) : (
        <div className="exp-list">
          {rootsReady.map(e => (
            <div key={e.id}>
              <ExpCard e={e} onOpen={onOpen} />
              {(childrenOf.get(e.id) ?? []).map(c => (
                <div key={c.id} className="exp-child">
                  <ExpCard e={c} onOpen={onOpen} />
                </div>
              ))}
            </div>
          ))}
          {rootsGen.map(e => (
            <div key={e.id}>
              <ExpCard e={e} onOpen={onOpen} />
              {(childrenOf.get(e.id) ?? []).map(c => (
                <div key={c.id} className="exp-child">
                  <ExpCard e={c} onOpen={onOpen} />
                </div>
              ))}
            </div>
          ))}
        </div>
      )}
      <div className="exp-note">
        Материал общий для всех учеников курса: если кто-то уже заказывал это выделение — ответ появляется мгновенно.
      </div>
    </section>
  )
}
