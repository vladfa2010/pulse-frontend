import { useEffect, useMemo, useRef, useState } from 'react'
import { fetchLessonTodo, saveLessonTodo, type LessonTodoItemDraft } from './api'
import { C } from './ui'
import type { CourseCard, Lesson } from './types'

// ТЗ-251 Задача 11: блок «Дела урока» в LessonForm (мокап v5 §6.6) — 0..1 блок
// на урок, опционально. Админ задаёт реальные действия студента: текст (≤120),
// срок в днях от прохождения урока (1–365), опциональный урок-инструкция
// (уроки того же курса, БЕЗ текущего). Сохранение — точечный PUT блока
// (паттерн ТЗ-183: sub-entity save не закрывает форму урока); порядок строк =
// порядок в виджете студента. Удаление — с confirm о сбросе прогресса студентов.

const MAX_ITEMS = 20
const MAX_TEXT = 120

function pluralDays(n: number): string {
  const m = Math.abs(n) % 10
  const h = Math.abs(n) % 100
  if (m === 1 && h !== 11) return 'день'
  if (m >= 2 && m <= 4 && (h < 10 || h >= 20)) return 'дня'
  return 'дней'
}

/** Строка дела (мокап .dealrow) — отдельный компонент: у строки свой drag-стейт. */
function TodoRow({
  item,
  linkLabel,
  onEdit,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: {
  item: LessonTodoItemDraft
  linkLabel: string | null
  onEdit: () => void
  onDelete: () => void
  onDragStart: () => void
  onDragOver: (e: React.DragEvent) => void
  onDrop: (e: React.DragEvent) => void
  onDragEnd: () => void
}) {
  return (
    <div
      draggable
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onDragEnd={onDragEnd}
      style={{
        display: 'flex',
        alignItems: 'center',
        gap: 10,
        background: 'rgba(255,255,255,.03)',
        border: `1px solid ${C.border}`,
        borderRadius: 10,
        padding: '10px 12px',
        marginTop: 8,
      }}
    >
      <span style={{ color: '#374151', cursor: 'grab', fontSize: 13, flex: 'none' }} title="Перетащить — порядок в виджете">
        ⠿
      </span>
      <span style={{ flex: 1, fontSize: 13, minWidth: 0, overflowWrap: 'anywhere' }}>{item.text}</span>
      <span style={{ fontSize: 11, color: C.textMuted, whiteSpace: 'nowrap' }}>
        срок: {item.deadline_days} {pluralDays(item.deadline_days)}
      </span>
      {linkLabel && (
        <span style={{ fontSize: 11, color: C.accent, whiteSpace: 'nowrap' }}>→ {linkLabel}</span>
      )}
      <button
        type="button"
        title="Редактировать (inline)"
        onClick={onEdit}
        style={{
          background: 'none', border: 'none', color: '#4B5563', cursor: 'pointer',
          fontSize: 13, flex: 'none', padding: '2px 4px', borderRadius: 6, fontFamily: 'inherit',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.color = C.accent
          e.currentTarget.style.background = 'rgba(0,212,255,.08)'
        }}
        onMouseLeave={e => {
          e.currentTarget.style.color = '#4B5563'
          e.currentTarget.style.background = 'none'
        }}
      >
        ✎
      </button>
      <button
        type="button"
        title="Удалить"
        onClick={onDelete}
        style={{
          background: 'none', border: 'none', color: '#4B5563', cursor: 'pointer',
          fontSize: 15, flex: 'none', padding: '2px 4px', borderRadius: 6, fontFamily: 'inherit',
        }}
        onMouseEnter={e => {
          e.currentTarget.style.color = C.error
          e.currentTarget.style.background = 'rgba(248,113,113,.08)'
        }}
        onMouseLeave={e => {
          e.currentTarget.style.color = '#4B5563'
          e.currentTarget.style.background = 'none'
        }}
      >
        ×
      </button>
    </div>
  )
}

export default function TodoEditor({
  course,
  lesson,
  toast,
  onChanged,
}: {
  course: CourseCard
  /** null — форма создания урока: блок привязывается к сохранённому уроку. */
  lesson: Lesson | null
  toast: (msg: string, type?: 'info' | 'error' | 'success') => void
  /** ТЗ-251 Задача 12: бейдж «N дел» в списке уроков обновлён точечно. */
  onChanged?: (lessonId: string, count: number) => void
}) {
  const [items, setItems] = useState<LessonTodoItemDraft[]>([])
  const [loaded, setLoaded] = useState(false)
  const [busy, setBusy] = useState(false)
  // Форма добавления/inline-правки (мокап .admform).
  const [text, setText] = useState('')
  const [days, setDays] = useState('')
  const [linkId, setLinkId] = useState('')
  const [editingId, setEditingId] = useState<string | null>(null)
  const [error, setError] = useState(false)
  const dragIndexRef = useRef<number | null>(null)

  const lessonId = lesson?.id ?? null

  // GET блока при открытии формы урока (блока нет — бэк вернёт null/404 → []).
  useEffect(() => {
    if (!lessonId) return
    let cancelled = false
    fetchLessonTodo(lessonId)
      .then(block => {
        if (cancelled) return
        setItems(Array.isArray(block?.items) ? block.items : [])
        setLoaded(true)
      })
      .catch((err: any) => {
        if (cancelled) return
        setItems([])
        setLoaded(true)
        toast(err?.message || 'Не удалось загрузить дела урока', 'error')
      })
    return () => { cancelled = true }
    // key-перемонт формы при смене урока (LessonList) — lessonId константа на жизнь инстанса
  }, [lessonId]) // eslint-disable-line react-hooks/exhaustive-deps

  // Опции урока-инструкции: уроки курса, БЕЗ текущего (ссылка на сам себя
  // бессмысленна — ТЗ-251 Задача 11, критерий 4).
  const linkOptions = useMemo(
    () => (course.lessons || [])
      .filter(l => l.id !== lessonId)
      .slice()
      .sort((a, b) => a.position - b.position),
    [course.lessons, lessonId],
  )

  const linkLabel = (id: string | null): string | null => {
    if (!id) return null
    const l = (course.lessons || []).find(x => x.id === id)
    return l ? `Урок ${l.position}` : null
  }

  const daysNum = parseInt(days, 10)
  const valid =
    text.trim().length > 0 &&
    Number.isInteger(daysNum) &&
    daysNum >= 1 &&
    daysNum <= 365 &&
    (editingId != null || items.length < MAX_ITEMS)

  // Единая точка записи: нормализуем position (1..N), PUT блока целиком,
  // точечно поднимаем count наружу. Откат локального стейта при ошибке.
  const persist = async (next: LessonTodoItemDraft[], prev: LessonTodoItemDraft[]) => {
    const normalized = next.map((it, i) => ({ ...it, position: i + 1 }))
    setItems(normalized)
    setBusy(true)
    try {
      await saveLessonTodo(lessonId!, normalized)
      onChanged?.(lessonId!, normalized.length)
    } catch (err: any) {
      setItems(prev)
      toast(err?.message || 'Не удалось сохранить дела урока', 'error')
    } finally {
      setBusy(false)
    }
  }

  const resetForm = () => {
    setEditingId(null)
    setText('')
    setDays('')
    setLinkId('')
    setError(false)
  }

  const handleAddOrSave = () => {
    if (!valid) {
      setError(true)
      return
    }
    const draft: LessonTodoItemDraft = {
      id: editingId ?? crypto.randomUUID(),
      text: text.trim(),
      deadline_days: daysNum,
      lesson_link_id: linkId || null,
      position: 0, // persist расставит по индексу
    }
    if (editingId) {
      const next = items.map(it => (it.id === editingId ? draft : it))
      void persist(next, items)
    } else {
      void persist([...items, draft], items)
    }
    resetForm()
  }

  const handleEdit = (item: LessonTodoItemDraft) => {
    // Inline-правка (UX-2 аудита ТЗ-251): строка подгружается в форму, кнопка
    // становится «Сохранить правку».
    setEditingId(item.id)
    setText(item.text)
    setDays(String(item.deadline_days))
    setLinkId(item.lesson_link_id || '')
    setError(false)
  }

  const handleDelete = (item: LessonTodoItemDraft) => {
    if (!window.confirm('Удалить дело? Прогресс студентов по нему будет сброшен.')) return
    void persist(
      items.filter(it => it.id !== item.id),
      items,
    )
    if (editingId === item.id) resetForm()
  }

  // HTML5 drag&drop по grip (порядок = порядок в виджете).
  const handleDrop = (index: number) => (e: React.DragEvent) => {
    e.preventDefault()
    const from = dragIndexRef.current
    dragIndexRef.current = null
    if (from == null || from === index) return
    const next = items.slice()
    const [moved] = next.splice(from, 1)
    next.splice(index, 0, moved)
    void persist(next, items)
  }

  const atLimit = items.length >= MAX_ITEMS && editingId == null

  return (
    <div style={{ marginTop: 20, borderTop: `1px solid ${C.border}`, paddingTop: 16 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 4 }}>
        <span
          style={{
            width: 26, height: 26, borderRadius: 8, background: 'rgba(251,191,36,.12)',
            display: 'flex', alignItems: 'center', justifyContent: 'center', flex: 'none',
          }}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#FBBF24" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M12 5v14" />
            <path d="M5 12h14" />
          </svg>
        </span>
        <div style={{ fontSize: 13, fontWeight: 700 }}>
          Дела урока {lesson ? lesson.position : ''} · «{lesson ? lesson.title : 'новый урок'}»
          <span style={{ fontSize: 11, fontWeight: 400, color: C.textMuted, marginLeft: 8 }}>
            опционально: 0..1 блок, до {MAX_ITEMS} дел
          </span>
        </div>
      </div>

      {!lesson ? (
        <div style={{ fontSize: 12, color: C.textMuted, marginTop: 10 }}>
          Сначала сохраните урок — дела добавляются к сохранённому уроку.
        </div>
      ) : (
        <>
          {/* Форма добавления / inline-правки (мокап .admform) */}
          <div
            style={{
              background: 'rgba(255,255,255,.03)',
              border: `1px solid ${C.border}`,
              borderRadius: 14,
              padding: 14,
              marginTop: 12,
            }}
          >
            <label
              style={{
                display: 'block', fontSize: 10.5, fontWeight: 700, letterSpacing: '.06em',
                textTransform: 'uppercase', color: C.textMuted, marginBottom: 5,
              }}
            >
              Текст дела
              <span
                style={{
                  float: 'right', fontSize: 11, fontWeight: 400, textTransform: 'none',
                  letterSpacing: 0, color: text.length >= MAX_TEXT ? '#FBBF24' : '#4B5563',
                }}
              >
                {text.length}/{MAX_TEXT}
              </span>
            </label>
            <input
              type="text"
              value={text}
              maxLength={MAX_TEXT}
              onChange={e => { setText(e.target.value.slice(0, MAX_TEXT)); setError(false) }}
              placeholder="Например: Купить акцию Сбера (SBER)"
              disabled={busy}
              style={{
                width: '100%', boxSizing: 'border-box',
                background: 'rgba(255,255,255,.04)', border: `1px solid ${C.border}`,
                borderRadius: 10, padding: '9px 12px', color: '#fff', fontSize: 13,
                fontFamily: 'inherit', outline: 'none',
              }}
              onFocus={e => { e.currentTarget.style.borderColor = 'rgba(0,212,255,.4)' }}
              onBlur={e => { e.currentTarget.style.borderColor = C.border }}
            />
            <div style={{ display: 'flex', gap: 8, marginTop: 10, flexWrap: 'wrap' }}>
              <div>
                <label
                  style={{
                    display: 'block', fontSize: 10.5, fontWeight: 700, letterSpacing: '.06em',
                    textTransform: 'uppercase', color: C.textMuted, marginBottom: 5,
                  }}
                >
                  Срок
                </label>
                <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                  <input
                    type="text"
                    inputMode="numeric"
                    pattern="[0-9]*"
                    value={days}
                    onChange={e => {
                      setDays(e.target.value.replace(/[^\d]/g, ''))
                      setError(false)
                    }}
                    placeholder="5"
                    disabled={busy}
                    style={{
                      width: 76, background: 'rgba(255,255,255,.04)', border: `1px solid ${C.border}`,
                      borderRadius: 10, padding: '9px 10px', color: '#fff', fontSize: 13,
                      fontFamily: 'inherit', outline: 'none',
                    }}
                    onFocus={e => { e.currentTarget.style.borderColor = 'rgba(0,212,255,.4)' }}
                    onBlur={e => { e.currentTarget.style.borderColor = C.border }}
                  />
                  <span style={{ fontSize: 11.5, color: C.textMuted }}>дней после прохождения урока</span>
                </div>
              </div>
              <div style={{ flex: 1, minWidth: 180 }}>
                <label
                  style={{
                    display: 'block', fontSize: 10.5, fontWeight: 700, letterSpacing: '.06em',
                    textTransform: 'uppercase', color: C.textMuted, marginBottom: 5,
                  }}
                >
                  Урок-инструкция (необязательно)
                </label>
                <select
                  value={linkId}
                  onChange={e => setLinkId(e.target.value)}
                  disabled={busy}
                  style={{
                    width: '100%', boxSizing: 'border-box',
                    background: 'rgba(20,24,30,.9)', border: `1px solid ${C.border}`,
                    borderRadius: 10, padding: '9px 10px', color: '#E5E7EB', fontSize: 12.5,
                    fontFamily: 'inherit', outline: 'none',
                  }}
                >
                  <option value="">— не прикреплён</option>
                  {linkOptions.map(l => (
                    <option key={l.id} value={l.id}>
                      Урок {l.position}. {l.title}
                    </option>
                  ))}
                </select>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 8, marginTop: 12, alignItems: 'center', flexWrap: 'wrap' }}>
              <button
                type="button"
                disabled={!valid || busy}
                onClick={handleAddOrSave}
                style={{
                  background: C.accent, border: 'none', color: '#000', borderRadius: 10,
                  padding: '10px 18px', fontSize: 13, fontWeight: 700, cursor: 'pointer',
                  fontFamily: 'inherit', opacity: !valid || busy ? 0.35 : 1,
                }}
              >
                {editingId ? 'Сохранить правку' : '+ Добавить дело'}
              </button>
              {editingId && (
                <button
                  type="button"
                  onClick={resetForm}
                  style={{
                    background: 'none', border: 'none', color: '#4B5563', fontSize: 11.5,
                    cursor: 'pointer', fontFamily: 'inherit', padding: 0,
                  }}
                >
                  Отмена
                </button>
              )}
              {atLimit && (
                <span style={{ fontSize: 11, color: C.textMuted }}>Лимит {MAX_ITEMS} дел на урок</span>
              )}
              <span style={{ fontSize: 11, color: '#4B5563', marginLeft: 'auto' }}>
                Студент увидит дело в виджете внизу урока
              </span>
            </div>
            {error && (
              <div style={{ fontSize: 11, color: C.error, marginTop: 6 }}>
                Заполни текст и срок (1–365 дней).
              </div>
            )}
          </div>

          {/* Список дел (порядок = порядок в виджете) */}
          {loaded && items.length === 0 && (
            <div style={{ fontSize: 12, color: '#4B5563', padding: '10px 2px' }}>
              Дел пока нет. Добавьте первое — студент увидит его в виджете урока.
            </div>
          )}
          {items.map((it, i) => (
            <TodoRow
              key={it.id}
              item={it}
              linkLabel={linkLabel(it.lesson_link_id)}
              onEdit={() => handleEdit(it)}
              onDelete={() => handleDelete(it)}
              onDragStart={() => { dragIndexRef.current = i }}
              onDragOver={e => e.preventDefault()}
              onDrop={handleDrop(i)}
              onDragEnd={() => { dragIndexRef.current = null }}
            />
          ))}
          <div style={{ fontSize: 11, color: C.textMuted, marginTop: 10 }}>
            Дел: {items.length} из {MAX_ITEMS} · порядок = порядок в виджете
          </div>
        </>
      )}
    </div>
  )
}
