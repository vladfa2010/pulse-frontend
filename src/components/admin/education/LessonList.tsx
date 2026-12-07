import { useState } from 'react'
import { Download } from 'lucide-react'
import ImportMdModal from './ImportMdModal'
import LessonForm from './LessonForm'
import { exportCourseMd, fetchCourse, fetchLessons, reorderLessons, updateLesson } from './api'
import { Btn, C, IconBtn, OpenPill } from './ui'
import type { CourseCard, Lesson } from './types'
import { KIND_LABEL } from './types'

// Вкладка «Уроки»: список со стрелками ↑↓ (dnd намеренно не вводим — ТЗ-101),
// счётчик «Открыто: N из M», пресет «Равномерно: каждые N дней после первых двух».

// ТЗ-251 Задача 12: плюрализация бейджа дел — «1 дело / 2 дела / 5 дел»
// (как pluralLessons в CourseEditor).
function pluralDeals(n: number): string {
  const m = n % 10
  const h = n % 100
  return m === 1 && h !== 11 ? 'дело' : m >= 2 && m <= 4 && (h < 10 || h >= 20) ? 'дела' : 'дел'
}

export default function LessonList({
  course,
  onUpdated,
  toast,
}: {
  course: CourseCard
  onUpdated: (card: CourseCard) => void
  toast: (msg: string, type?: 'info' | 'error' | 'success') => void
}) {
  const [formOpen, setFormOpen] = useState(false)
  const [editing, setEditing] = useState<Lesson | null>(null)
  const [importOpen, setImportOpen] = useState(false)
  const [presetN, setPresetN] = useState('30')
  const [busy, setBusy] = useState(false)
  // ТЗ-191: экспорт в MD — ключ = id урока или 'course'; null — не качаем.
  const [exporting, setExporting] = useState<string | null>(null)

  // ТЗ-191: blob → a[download] (прямой <a href> не подходит — нужен Bearer).
  const downloadMd = async (lessonId?: string) => {
    if (exporting) return
    setExporting(lessonId ?? 'course')
    try {
      const { blob, filename } = await exportCourseMd(course.id, lessonId)
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = filename
      document.body.appendChild(a)
      a.click()
      a.remove()
      URL.revokeObjectURL(url)
      toast(
        lessonId
          ? `Урок сохранён: ${filename}`
          : `Курс сохранён: ${filename}. Материалы в файл не входят`,
        'success',
      )
    } catch (err: any) {
      toast(err?.message || 'Не удалось экспортировать', 'error')
    } finally {
      setExporting(null)
    }
  }

  const lessons = course.lessons
  const openCount = lessons.filter(l => l.is_free_preview).length
  const drip = course.subscription_unlock_mode === 'drip'

  // ТЗ-162: обновляем только список уроков (лёгкий GET), а не всю карточку
  // курса — иначе перерендер всех вкладок выглядит как «полная перезагрузка».
  const reloadLessons = async () => {
    try {
      const lessons = await fetchLessons(course.id)
      onUpdated({ ...course, lessons })
    } catch (err: any) {
      toast(err?.message || 'Список уроков обновлён', 'success')
    }
  }

  const move = async (index: number, dir: -1 | 1) => {
    const j = index + dir
    if (j < 0 || j >= lessons.length) return
    const ids = lessons.map(l => l.id)
    ;[ids[index], ids[j]] = [ids[j], ids[index]]
    setBusy(true)
    try {
      await reorderLessons(course.id, ids)
      await reloadLessons()
      toast('Порядок уроков обновлён')
    } catch (err: any) {
      toast(err?.message || 'Не удалось изменить порядок', 'error')
    } finally {
      setBusy(false)
    }
  }

  // Пресет «Равномерно: каждые N дней после первых двух» — 0, 0, N, 2N, 3N…
  // Перезаписывает ручные значения, поэтому confirm (ТЗ-101 v16).
  const applyPreset = async () => {
    const n = parseInt(presetN, 10)
    if (!Number.isInteger(n) || n < 1) {
      toast('Укажите шаг N — целое число дней ≥ 1', 'error')
      return
    }
    if (lessons.length === 0) return
    const ok = window.confirm(
      `Пресет перезапишет «день открытия» всех уроков: 0, 0, ${n}, ${2 * n}, ${3 * n}… Отмены нет. Продолжить?`,
    )
    if (!ok) return
    setBusy(true)
    try {
      await Promise.all(
        lessons.map((l, i) =>
          updateLesson(l.id, { unlock_after_days: i < 2 ? 0 : (i - 1) * n }),
        ),
      )
      await reloadLessons()
      toast(`Дни открытия проставлены: каждые ${n} дней после первых двух`, 'success')
    } catch (err: any) {
      toast(err?.message || 'Не удалось применить пресет', 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div>
      <div
        style={{
          display: 'flex',
          gap: 12,
          alignItems: 'center',
          marginBottom: 14,
          flexWrap: 'wrap',
        }}
      >
        <span
          style={{
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: '.06em',
            textTransform: 'uppercase',
            color: C.textSecondary,
          }}
        >
          Открыто: {openCount} из {lessons.length}
        </span>
        <span style={{ fontSize: 11, color: C.textMuted }}>
          Ориентир редакции: первые 1–3 урока открыты (рекомендация, не валидация).
        </span>
        <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <Btn sm disabled={!!exporting} onClick={() => downloadMd()}>
            {exporting === 'course' ? 'Экспорт…' : 'Экспорт MD'}
          </Btn>
          <Btn sm disabled={!!exporting} onClick={() => setImportOpen(true)}>
            Импорт из MD
          </Btn>
        </span>
      </div>

      {/* Пресет «Равномерно» — виден при дрипе (смысл имеет только там). */}
      {drip && (
        <div
          style={{
            display: 'flex',
            gap: 8,
            alignItems: 'center',
            marginBottom: 14,
            flexWrap: 'wrap',
          }}
        >
          <Btn sm disabled={busy} onClick={applyPreset}>
            Равномерно: каждые
          </Btn>
          <input
            type="number"
            value={presetN}
            min={1}
            onChange={e => setPresetN(e.target.value)}
            style={{
              width: 70,
              background: C.bgHover,
              border: `1px solid ${C.border}`,
              borderRadius: 8,
              color: '#fff',
              padding: '6px 10px',
              fontSize: 12,
              outline: 'none',
            }}
          />
          <span style={{ fontSize: 12, color: C.textMuted }}>дней после первых двух</span>
        </div>
      )}

      {lessons.length === 0 && !formOpen && (
        <div style={{ fontSize: 13, color: C.textMuted, marginBottom: 12 }}>
          Уроков пока нет — без урока курс нельзя опубликовать.
        </div>
      )}

      {/* Список уроков (мокап .lesson-row). */}
      {lessons.map((l, i) => (
        <div
          key={l.id}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 12,
            padding: '12px 14px',
            borderRadius: '.5rem',
            background: C.bgHover,
            border: `1px solid ${C.border}`,
            marginBottom: 8,
          }}
        >
          <span
            style={{
              width: 26,
              height: 26,
              borderRadius: 999,
              background: '#1c1c1c',
              display: 'grid',
              placeItems: 'center',
              fontSize: 11,
              fontWeight: 700,
              flex: 'none',
            }}
          >
            {i + 1}
          </span>
          <span
            style={{
              flex: 1,
              minWidth: 0,
              fontSize: 13,
              fontWeight: 500,
              lineHeight: 1.35,
              display: '-webkit-box',
              WebkitBoxOrient: 'vertical',
              WebkitLineClamp: 2,
              overflow: 'hidden',
            }}
          >
            {l.title}
          </span>
          {l.is_free_preview && <OpenPill>Открыт</OpenPill>}
          {/* ТЗ-141: маркеры содержимого урока. Полный payload несёт test: {...},
              лёгкий — has_test/test_is_blocking; берём что есть. Blocking — «·!». */}
          {(l.has_test ?? !!l.test) && (
            <OpenPill color={C.violet}>
              Тест{(l.test_is_blocking ?? l.test?.is_blocking) ? ' ·!' : ''}
            </OpenPill>
          )}
          {(l.buttons?.length ?? 0) > 0 && (
            <OpenPill color={C.accent}>{l.buttons!.length} CTA</OpenPill>
          )}
          {(l.materials_count ?? 0) > 0 && (
            <OpenPill color={C.textSecondary}>{l.materials_count} мат.</OpenPill>
          )}
          {/* ТЗ-251 Задача 12: бейдж наполненности делами (todo_count из
              summary-ответа курса). null — старый бэк: бейдж не рисуем. */}
          {l.todo_count != null &&
            (l.todo_count > 0 ? (
              <OpenPill color={C.accent}>{l.todo_count} {pluralDeals(l.todo_count)}</OpenPill>
            ) : (
              <OpenPill color="#4B5563">без дел</OpenPill>
            ))}
          {(l.unlock_after_days || 0) > 0 && (
            <span
              style={{
                fontSize: 11,
                color: C.warning,
                fontWeight: 600,
                flex: 'none',
              }}
            >
              день {l.unlock_after_days}
            </span>
          )}
          <span style={{ fontSize: 11, color: C.textMuted, flex: 'none' }}>
            {KIND_LABEL[l.kind] || l.kind}
            {l.duration_min ? ` · ${l.duration_min} мин` : ''}
          </span>
          <IconBtn title="Урок выше" disabled={busy || i === 0} onClick={() => move(i, -1)}>
            ↑
          </IconBtn>
          <IconBtn title="Урок ниже" disabled={busy || i === lessons.length - 1} onClick={() => move(i, 1)}>
            ↓
          </IconBtn>
          <IconBtn title="Скачать урок в MD (ТЗ-191)" disabled={!!exporting} onClick={() => downloadMd(l.id)}>
            <Download size={14} />
          </IconBtn>
          <IconBtn
            title="Редактировать урок"
            onClick={() => {
              // ТЗ-175: переключение на другой урок поверх открытой формы
              // без подтверждения затирало бы несохранённые правки (key-перемонт).
              // ТЗ-183: это единственный confirm на пути переключения — форма при
              // key-перемонте просто размонтируется, второго диалога не будет.
              if (formOpen && editing?.id !== l.id) {
                if (!window.confirm('Закрыть текущую форму без сохранения?')) return
              }
              setEditing(l)
              setFormOpen(true)
            }}
          >
            ✎
          </IconBtn>
        </div>
      ))}

      {!formOpen && (
        <Btn
          sm
          onClick={() => {
            setEditing(null)
            setFormOpen(true)
          }}
        >
          + Урок
        </Btn>
      )}

      {formOpen && (
        <LessonForm
          // ТЗ-175: перемонт при смене урока — иначе React переиспользует
          // инстанс формы и поля остаются от предыдущего урока (затирание
          // урока B данными урока A при сохранении).
          key={editing?.id ?? 'new'}
          course={course}
          lesson={editing}
          toast={toast}
          onMaterialsChanged={onUpdated}
          onClose={() => {
            setFormOpen(false)
            setEditing(null)
          }}
          onSaved={(saved) => {
            setFormOpen(false)
            setEditing(null)
            if (saved) {
              // ТЗ-162: точечная замена из ответа PUT — без перезапроса, моргания нет
              onUpdated({
                ...course,
                lessons: course.lessons.map(l => (l.id === saved.id ? { ...l, ...saved } : l)),
              })
            } else {
              // создание/удаление: структура списка изменилась → лёгкий refetch
              void reloadLessons()
            }
          }}
          onTestSaved={(lessonId, test) => {
            // ТЗ-183: быстрое сохранение теста — точечный patch маркера по id
            // (паттерн ТЗ-162), без закрытия формы и без refetch.
            onUpdated({
              ...course,
              lessons: course.lessons.map(l =>
                l.id === lessonId
                  ? { ...l, test, has_test: true, test_is_blocking: test.is_blocking }
                  : l,
              ),
            })
          }}
          onTestDeleted={(lessonId) => {
            onUpdated({
              ...course,
              lessons: course.lessons.map(l =>
                l.id === lessonId ? { ...l, test: null, has_test: false, test_is_blocking: false } : l,
              ),
            })
          }}
          onLessonPatched={(saved) => {
            // ТЗ-183: частичный успех единого «Сохранить» (урок записан, тест —
            // нет): список патчим точечно, форма остаётся открытой.
            onUpdated({
              ...course,
              lessons: course.lessons.some(l => l.id === saved.id)
                ? course.lessons.map(l => (l.id === saved.id ? { ...l, ...saved } : l))
                : [...course.lessons, saved],
            })
          }}
          onTodoChanged={(lessonId, count) => {
            // ТЗ-251 Задача 12: бейдж «N дел» обновлён точечно (без refetch).
            onUpdated({
              ...course,
              lessons: course.lessons.map(l =>
                l.id === lessonId ? { ...l, todo_count: count } : l,
              ),
            })
          }}
        />
      )}

      <ImportMdModal
        courseId={course.id}
        open={importOpen}
        onClose={() => setImportOpen(false)}
        onSaved={async () => {
          try {
            const [lessons, card] = await Promise.all([
              fetchLessons(course.id),
              fetchCourse(course.id),
            ])
            onUpdated({ ...course, ...card, lessons })
          } catch (err: any) {
            toast(err?.message || 'Не удалось обновить курс после импорта', 'error')
          }
        }}
        toast={toast}
      />
    </div>
  )
}
