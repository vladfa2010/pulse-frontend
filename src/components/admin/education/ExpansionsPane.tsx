import { useCallback, useEffect, useState } from 'react'
import { Pencil, EyeOff, Eye, Trash2, Loader2, BookOpen, X } from 'lucide-react'
import { renderExpansionMd } from '@/components/education/ExpansionsPanel'
import {
  fetchAdminExpansions, fetchAdminExpansionsAll, markExpansionSeen,
  saveAdminExpansion, deleteAdminExpansion, fetchExpansionAnchors,
  type AdminExpansion,
} from '@/lib/educationApi'
import { Btn, C } from './ui'

const STATUS_LABEL: Record<string, { text: string; color: string }> = {
  ready: { text: 'готов', color: '#34D399' },
  generating: { text: 'собирается', color: '#c8ff00' },
  failed: { text: 'ошибка генерации', color: '#F87171' },
  hidden: { text: 'скрыт', color: '#9CA3AF' },
}

function statusOf(e: AdminExpansion): { text: string; color: string } {
  const base = STATUS_LABEL[e.status] ?? { text: e.status, color: '#9CA3AF' }
  if (e.status === 'ready' && e.edited_at) return { text: 'готов · правлено', color: '#c8ff00' }
  return base
}

// ТЗ-259 Задача 6 (фронт): вкладка «Заказанные материалы» (мокап экран 4).
// List+form дисциплина (ТЗ-175/183): редактор с key по id, сохранение
// под-сущности не закрывает список.
// ТЗ-269: courseId === null — глобальная витрина «Материалы» с колонкой «Курс»
// и per-admin меткой просмотра (● до открытия «Смотреть» или «Править»).
export default function ExpansionsPane({ courseId, onOpenCourse, onSeen, toast }: {
  courseId: string | null
  onOpenCourse?: (id: string) => void
  onSeen?: (id: string) => void
  toast: (m: string) => void
}) {
  const [items, setItems] = useState<AdminExpansion[] | null>(null)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [viewing, setViewing] = useState<AdminExpansion | null>(null)

  const reload = useCallback(() => {
    const req = courseId ? fetchAdminExpansions(courseId) : fetchAdminExpansionsAll()
    req
      .then(d => setItems(Array.isArray(d?.items) ? d.items : []))
      .catch(() => setItems([]))
  }, [courseId])

  useEffect(reload, [reload])

  // Отметка best-effort: только для ещё не просмотренных, чтобы повторное
  // открытие не спамило POST и не уменьшало счётчик дважды.
  const markSeen = (e: AdminExpansion) => {
    if (e.seen_at) return
    const seenAt = new Date().toISOString()
    setItems(prev => prev ? prev.map(x => (x.id === e.id ? { ...x, seen_at: seenAt } : x)) : prev)
    setViewing(prev => (prev && prev.id === e.id ? { ...prev, seen_at: seenAt } : prev))
    markExpansionSeen(e.id).catch(() => {})
    onSeen?.(e.id)
  }

  const patch = async (id: string, p: { title?: string; body_md?: string; status?: 'hidden' | 'ready' }) => {
    setBusy(true)
    try {
      await saveAdminExpansion(id, p)
      toast('Сохранено')
      reload()
    } catch {
      toast('Не удалось сохранить')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (id: string) => {
    setBusy(true)
    try {
      await deleteAdminExpansion(id)
      toast('Материал удалён')
      setConfirmDeleteId(null)
      if (editingId === id) setEditingId(null)
      reload()
    } catch {
      toast('Не удалось удалить')
    } finally {
      setBusy(false)
    }
  }

  if (items === null) {
    return <div style={{ padding: 24, color: C.textMuted, display: 'flex', alignItems: 'center', gap: 8 }}><Loader2 size={14} className="animate-spin" /> Загрузка…</div>
  }
  if (items.length === 0) {
    return <div style={{ padding: 24, color: C.textMuted }}>Материалов пока нет — ученики заказывают их кнопкой «Детальнее» в уроке.</div>
  }

  return (
    <div>
      {items.map(e => {
        const st = statusOf(e)
        const editing = editingId === e.id
        return (
          <div key={e.id} style={{ borderBottom: `1px solid ${C.border}`, padding: '12px 0' }}>
            <div style={{ display: 'grid', gridTemplateColumns: courseId ? '2fr 1.2fr 1fr .8fr .6fr .6fr 1.4fr' : '2fr 1.2fr 1fr 1.2fr .8fr .6fr .6fr 1.4fr', gap: 12, alignItems: 'center', fontSize: 12 }}>
              <div>
                <div style={{ color: C.textPrimary, fontStyle: 'italic' }}>
                  {!e.seen_at && <span title="Не просмотрено" style={{ color: C.accent, fontStyle: 'normal', marginRight: 6 }}>●</span>}
                  «{e.exact_text.slice(0, 60)}{e.exact_text.length > 60 ? '…' : ''}»
                </div>
                <div style={{ color: C.textMuted, fontSize: 11, marginTop: 2 }}>{e.title || '—'}</div>
              </div>
              <div style={{ color: C.textMuted }}>Урок {e.lesson_position} · {e.lesson_title}</div>
              <div style={{ color: C.textMuted, fontSize: 11 }} title={e.parent_exact_text ? `«${e.parent_exact_text}»` : undefined}>
                {e.parent_expansion_id
                  ? (e.parent_title || (e.parent_exact_text ? `«${e.parent_exact_text.slice(0, 60)}»` : '—'))
                  : '—'}
              </div>
              {!courseId && (
                <div style={{ fontSize: 11 }}>
                  {e.course_id ? (
                    <button
                      type="button"
                      onClick={() => onOpenCourse?.(e.course_id!)}
                      style={{ background: 'none', border: 'none', padding: 0, color: C.accent, cursor: 'pointer', textAlign: 'left', font: 'inherit' }}
                      title="Открыть редактор курса"
                    >
                      {e.course_title || '—'}
                    </button>
                  ) : (
                    <span style={{ color: C.textMuted }}>{e.course_title || '—'}</span>
                  )}
                </div>
              )}
              <div style={{ color: st.color, fontWeight: 700 }}>{st.text}</div>
              <div style={{ color: C.textMuted }}>{e.requests_count}</div>
              <div style={{ color: C.textMuted }}>{e.opens_count || '—'}</div>
              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                {e.status !== 'generating' && (
                  <Btn onClick={() => {
                    if (!editing) markSeen(e)
                    setEditingId(editing ? null : e.id)
                  }}><Pencil size={11} /> Править</Btn>
                )}
                {(e.status === 'ready' || e.status === 'hidden') && !!e.body_md && (
                  <Btn onClick={() => { markSeen(e); setViewing(e) }}><BookOpen size={11} /> Смотреть</Btn>
                )}
                {e.status === 'hidden'
                  ? <Btn onClick={() => patch(e.id, { status: 'ready' })} disabled={busy}><Eye size={11} /> Показать</Btn>
                  : e.status !== 'generating' && <Btn onClick={() => patch(e.id, { status: 'hidden' })} disabled={busy}><EyeOff size={11} /> Скрыть</Btn>}
                {confirmDeleteId === e.id ? (
                  <>
                    <Btn onClick={() => remove(e.id)} disabled={busy}>Точно удалить?</Btn>
                    <Btn onClick={() => setConfirmDeleteId(null)}>Отмена</Btn>
                  </>
                ) : (
                  <Btn onClick={() => setConfirmDeleteId(e.id)}><Trash2 size={11} /> Удалить</Btn>
                )}
              </div>
            </div>
            {editing && (
              <ExpansionEditor
                key={e.id}
                expansion={e}
                onSave={(title, body_md) => patch(e.id, { title, body_md })}
                onCancel={() => setEditingId(null)}
              />
            )}
          </div>
        )
      })}
      {viewing && <ViewModal expansion={viewing} onClose={() => setViewing(null)} />}
    </div>
  )
}

// ТЗ-267 Задача 1: read-only просмотр материала тем же рендерером, что у ученика
function ViewModal({ expansion, onClose }: { expansion: AdminExpansion; onClose: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose() }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])
  return (
    <div style={{ position: 'fixed', inset: 0, background: 'rgba(0,0,0,.7)', zIndex: 400, display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 16 }}
      onClick={onClose}>
      <div style={{ width: '100%', maxWidth: 640, maxHeight: '85vh', overflowY: 'auto', background: '#0d0f12', border: '1px solid rgba(255,255,255,.1)', borderRadius: 16, padding: '20px 24px' }}
        onClick={(e) => e.stopPropagation()}>
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
          <div style={{ fontSize: 16, fontWeight: 800, color: '#fff' }}>{expansion.title || 'Материал'}</div>
          <button type="button" onClick={onClose} style={{ background: 'none', border: 'none', color: '#9CA3AF', cursor: 'pointer' }} aria-label="Закрыть"><X size={18} /></button>
        </div>
        <div className="exp-modal-body" dangerouslySetInnerHTML={{ __html: renderExpansionMd(expansion.body_md || '') }} />
        <div style={{ marginTop: 12, fontSize: 10.5, color: '#6B7280', textAlign: 'center' }}>
          Материал не является инвестиционной рекомендацией.
        </div>
      </div>
    </div>
  )
}

function ExpansionEditor({ expansion, onSave, onCancel }: {
  expansion: AdminExpansion
  onSave: (title: string, body_md: string) => void
  onCancel: () => void
}) {
  const [title, setTitle] = useState(expansion.title)
  const [body, setBody] = useState(expansion.body_md || '')
  const dirty = title !== expansion.title || body !== (expansion.body_md || '')

  return (
    <div style={{ marginTop: 12, padding: 14, borderRadius: 10, background: 'rgba(255,255,255,.02)', border: `1px solid ${C.border}` }}>
      <div style={{ fontSize: 11, color: C.textMuted, marginBottom: 8 }}>
        Фрагмент: «{expansion.exact_text}» · Урок {expansion.lesson_position}
        {expansion.edited_at ? ` · правлено ${new Date(expansion.edited_at).toLocaleDateString('ru-RU')}` : ''}
      </div>
      <input
        value={title}
        onChange={(e) => setTitle(e.target.value)}
        placeholder="Заголовок"
        style={{ width: '100%', marginBottom: 8, background: '#16181d', border: `1px solid ${C.border}`, borderRadius: 8, color: '#eee', padding: '8px 10px', fontSize: 13 }}
      />
      <textarea
        value={body}
        onChange={(e) => setBody(e.target.value)}
        rows={8}
        placeholder="Текст материала (markdown)"
        style={{ width: '100%', background: '#16181d', border: `1px solid ${C.border}`, borderRadius: 8, color: '#eee', padding: '8px 10px', fontSize: 13, resize: 'vertical' }}
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 8 }}>
        <span style={{ fontSize: 11, color: body.length > 12000 ? '#F87171' : C.textMuted }}>{body.length}/12000</span>
        <div style={{ display: 'flex', gap: 6 }}>
          <Btn onClick={onCancel}>Отмена</Btn>
          <Btn sm variant="accent" disabled={!dirty || !title.trim() || body.length > 12000} onClick={() => onSave(title.trim(), body)}>
            Сохранить
          </Btn>
        </div>
      </div>
    </div>
  )
}

// ТЗ-259 (мокап экран 5): плашка маркеров в редакторе урока — сколько
// материалов привязано и предупреждение о каскадном удалении.
export function ExpansionAnchorsBanner({ lessonId }: { lessonId: string }) {
  const [anchors, setAnchors] = useState<{ expansion_id: string; exact_text: string; status: string; opens_count: number; title: string }[] | null>(null)
  useEffect(() => {
    let cancelled = false
    fetchExpansionAnchors(lessonId)
      .then(d => { if (!cancelled) setAnchors(Array.isArray(d?.anchors) ? d.anchors : []) })
      .catch(() => { if (!cancelled) setAnchors([]) })
    return () => { cancelled = true }
  }, [lessonId])

  if (!anchors || anchors.length === 0) return null
  const opens = anchors.reduce((s, a) => s + a.opens_count, 0)
  return (
    <div style={{ marginTop: 16, padding: '10px 14px', borderRadius: 10, background: 'rgba(200,255,0,.06)', border: '1px solid rgba(200,255,0,.25)', fontSize: 12, color: '#c8ff00' }}>
      📚 {anchors.length} материал{anchors.length === 1 ? '' : 'а'} «Детальнее» · {opens} открытий.
      Удаление фрагмента из текста урока удалит материал вместе со статистикой.
    </div>
  )
}
