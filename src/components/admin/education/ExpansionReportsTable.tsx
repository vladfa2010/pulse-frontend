import { useEffect, useState } from 'react'
import { Loader2, Eye, ArrowRight } from 'lucide-react'
import { api } from '@/lib/api'
import { saveAdminExpansion } from '@/lib/educationApi'
import { Btn, C } from './ui'

export interface ExpansionReportRow {
  report_id: string
  reason: string | null
  created_at: string
  reporter_email: string | null
  expansion_id: string
  expansion_title: string
  exact_text: string
  expansion_status: string
  lesson_id: string
  lesson_title: string
  lesson_position: number
  course_id: string
  course_title: string
}

// ТЗ-263 Задача 3: витрина жалоб — глобальная таба админки «Образование»
// и таба внутри курса. Разбан — «Показать» (PATCH status=ready);
// переход в курс — на вкладку «Заказанные материалы».
export default function ExpansionReportsTable({ courseId, onOpenCourse }: {
  courseId?: string
  onOpenCourse?: (courseId: string) => void
}) {
  const [items, setItems] = useState<ExpansionReportRow[] | null>(null)
  const [busyId, setBusyId] = useState<string | null>(null)

  const reload = () => {
    const qs = courseId ? `?course_id=${encodeURIComponent(courseId)}` : ''
    api.get(`/admin/education/expansion-reports${qs}`)
      .then((d: any) => setItems(Array.isArray(d?.items) ? d.items : []))
      .catch(() => setItems([]))
  }
  useEffect(reload, [courseId]) // eslint-disable-line react-hooks/exhaustive-deps

  const unhide = (expansionId: string) => {
    setBusyId(expansionId)
    saveAdminExpansion(expansionId, { status: 'ready' })
      .then(reload)
      .catch(() => undefined)
      .finally(() => setBusyId(null))
  }

  if (items === null) {
    return <div style={{ padding: 24, color: C.textMuted, display: 'flex', alignItems: 'center', gap: 8 }}><Loader2 size={14} className="animate-spin" /> Загрузка…</div>
  }
  if (items.length === 0) {
    return <div style={{ padding: 24, color: C.textMuted }}>Жалоб нет.</div>
  }

  const chip = (status: string) => {
    const map: Record<string, string> = { ready: '#34D399', generating: '#c8ff00', hidden: '#9CA3AF', failed: '#F87171' }
    return <span style={{ color: map[status] ?? '#9CA3AF', fontWeight: 700 }}>{status}</span>
  }

  return (
    <div>
      {items.map(r => (
        <div key={r.report_id} style={{ borderBottom: `1px solid ${C.border}`, padding: '12px 0', fontSize: 12 }}>
          <div style={{ display: 'grid', gridTemplateColumns: '1.6fr 1.8fr 1fr 1fr 1.4fr', gap: 12, alignItems: 'center' }}>
            <div>
              <div style={{ color: C.textPrimary }}>{r.reason || '«без причины»'}</div>
              <div style={{ color: C.textMuted, fontSize: 11, marginTop: 2 }}>
                {new Date(r.created_at).toLocaleString('ru-RU')} · {r.reporter_email ?? 'аноним'}
              </div>
            </div>
            <div>
              <div style={{ color: C.textMuted, fontStyle: 'italic' }}>«{r.exact_text.slice(0, 50)}{r.exact_text.length > 50 ? '…' : ''}»</div>
              <div style={{ color: C.textPrimary, marginTop: 2 }}>{r.expansion_title} {chip(r.expansion_status)}</div>
            </div>
            <div style={{ color: C.textMuted }}>{r.course_title}</div>
            <div style={{ color: C.textMuted }}>Урок {r.lesson_position} · {r.lesson_title}</div>
            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
              {r.expansion_status === 'hidden' && (
                <Btn disabled={busyId === r.expansion_id} onClick={() => unhide(r.expansion_id)}><Eye size={11} /> Показать</Btn>
              )}
              <Btn onClick={() => onOpenCourse?.(r.course_id)}><ArrowRight size={11} /> К курсу</Btn>
            </div>
          </div>
        </div>
      ))}
    </div>
  )
}
