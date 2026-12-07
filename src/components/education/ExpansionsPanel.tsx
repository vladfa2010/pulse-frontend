import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { X, Loader2, Flag } from 'lucide-react'
import { reportExpansion, trackExpansionOpen, type LessonExpansion } from '@/lib/educationApi'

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

export function ExpansionModal({ expansion, onClose, onToast }: { expansion: LessonExpansion | null; onClose: () => void; onToast?: (m: string) => void }) {
  const [reportOpen, setReportOpen] = useState(false)
  const onToastRef = useRef(onToast)
  onToastRef.current = onToast
  const [reportSent, setReportSent] = useState(false)
  const [reason, setReason] = useState('')

  useEffect(() => {
    if (!expansion) return
    setReportOpen(false)
    setReportSent(false)
    setReason('')
    trackExpansionOpen(expansion.id).catch(() => undefined)
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [expansion, onClose])

  if (!expansion) return null
  const fc = factcheckLabel(expansion)
  const bodyMd = expansion.body_md

  return createPortal(
    <div className="exp-modal-overlay" onClick={onClose}>
      <div className="exp-modal" onClick={(e) => e.stopPropagation()}>
        <div className="exp-modal-head">
          <span className="exp-modal-kicker">Детальнее по выделению</span>
          <button type="button" className="exp-modal-close" onClick={onClose} aria-label="Закрыть"><X size={18} /></button>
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
              <div className="exp-modal-body" dangerouslySetInnerHTML={{ __html: renderExpansionMd(bodyMd) }} />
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
                      // Правка-1 ТЗ-259/2: сетевой сбой != «отправлено»;
                      // 409 (уже жаловались) — семантически «отправлена»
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
    </div>,
    document.body,
  )
}

// ─── Вкладка «Детальнее (N)» под уроком (мокап экран 2) ─────────────────────

export function ExpansionsPanel({
  items, onOpen,
}: { items: LessonExpansion[]; onOpen: (e: LessonExpansion) => void }) {
  const ready = useMemo(() => items.filter(i => i.status === 'ready'), [items])
  const generating = useMemo(() => items.filter(i => i.status === 'generating'), [items])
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
          {ready.map(e => {
            const fc = factcheckLabel(e)
            return (
              <button key={e.id} type="button" className="exp-card" onClick={() => onOpen(e)}>
                <div className="exp-card-title">{e.title}</div>
                <div className="exp-card-quote">«{e.exact_text.slice(0, 80)}{e.exact_text.length > 80 ? '…' : ''}»</div>
                <div className="exp-card-meta">
                  <span style={{ color: fc.color }}>{fc.text}</span>
                  <span>открыли {e.opens_count} раз</span>
                </div>
              </button>
            )
          })}
          {generating.map(e => (
            <div key={e.id} className="exp-card exp-card-generating">
              <div className="exp-card-title">{e.title || 'Собирается…'}</div>
              <div className="exp-card-quote">«{e.exact_text.slice(0, 80)}{e.exact_text.length > 80 ? '…' : ''}»</div>
              <div className="exp-card-meta">
                <Loader2 size={12} className="animate-spin" style={{ color: '#c8ff00' }} />
                <span>фактчек идёт · обычно 5–15 минут</span>
              </div>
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
