// ТЗ-251 Задача 7–8: кумулятивный виджет «Дела урока» (мокап v5, §6.2).
// Монтируется после контента урока, перед навигацией (LessonPage). Данные —
// поле todo в ответе урока; состояние (status/дни) считает бэк, фронт рисует
// чип как есть. Интерактив: done (POST/DELETE), snooze, mute (undo), сворачи-
// вание (localStorage, на устройстве), CTA → урок-инструкция. Конфетти —
// динамический import('canvas-confetti'), только в момент перехода «не все →
// все сделаны» (сервер гарантирует todo_completed один раз на пользователя);
// prefers-reduced-motion — только баннер, без частиц.

import { useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router'
import { logAnalyticsEvent } from '@/lib/analytics'
import {
  markTodoDone,
  muteTodoItem,
  snoozeTodoItem,
  unmarkTodoDone,
  type LessonTodo,
  type LessonTodoItem,
} from '@/lib/educationApi'

// Плюрализация «N день/дня/дней» (копирайтинг §6.8: «осталось 1 день» и т.д.).
function pluralDays(n: number): string {
  const m = Math.abs(n) % 10
  const h = Math.abs(n) % 100
  if (m === 1 && h !== 11) return 'день'
  if (m >= 2 && m <= 4 && (h < 10 || h >= 20)) return 'дня'
  return 'дней'
}

const COLLAPSE_KEY = (courseSlug: string) => `lms_todo_collapsed:${courseSlug}`

// Чип дедлайна по серверному статусу (§6.2, таблица чипов). muted чип не
// меняет — гаснет только индикатор зависания (лестница выхода §1).
function deadlineChip(item: LessonTodoItem): { text: string; cls: 'ok' | 'hot' | 'over' | 'idle' | 'neu' } {
  switch (item.status) {
    case 'done':
      return { text: 'закрыто · в срок', cls: 'ok' }
    case 'overdue':
    case 'muted': {
      const od = item.overdue_days ?? 0
      return od > 0
        ? { text: `просрочено на ${od} ${pluralDays(od)}`, cls: 'over' }
        : { text: `осталось ${item.days_left ?? 0} ${pluralDays(item.days_left ?? 0)}`, cls: 'neu' }
    }
    case 'snoozed':
      return { text: 'отложено · срок реальный не отменён', cls: 'idle' }
    case 'idle':
      return { text: `срок: ${item.deadline_days} ${pluralDays(item.deadline_days)} · после прохождения урока`, cls: 'idle' }
    case 'running':
    default: {
      const d = item.days_left ?? 0
      // «горячее» ≤3 дней — лайм; больше — нейтральный чип (спека покрывает
      // только hot, нейтральный вариант — прямое продолжение таблицы §6.2).
      return { text: `осталось ${d} ${pluralDays(d)}`, cls: d <= 3 ? 'hot' : 'neu' }
    }
  }
}

interface LessonProgramEntry {
  id: string
  position: number
  title: string
}

export default function LessonTodoWidget({
  todo,
  courseSlug,
  program,
  currentLessonPosition,
}: {
  todo: LessonTodo
  courseSlug: string
  /** Программа курса из ответа урока — резолвим CTA «↩ К уроку K» по lesson_link_id. */
  program: LessonProgramEntry[]
  /** Позиция текущего урока — суффикс его группы «— этот урок · ещё не пройден». */
  currentLessonPosition: number
}) {
  const [items, setItems] = useState<LessonTodoItem[]>(todo.items)
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem(COLLAPSE_KEY(courseSlug)) === '1'
    } catch {
      return false
    }
  })

  const total = items.length
  const done = useMemo(() => items.filter(i => i.status === 'done').length, [items])
  const allDone = total > 0 && done === total
  // Первое открытое дело — подсветка «next» (акцентная рамка шага).
  const nextId = useMemo(() => items.find(i => i.status !== 'done')?.id ?? null, [items])

  // Группы по урокам-владельцам (уроки 1..N, ORDER BY position — на бэке).
  const groups = useMemo(() => {
    const map = new Map<number, { title: string; items: LessonTodoItem[] }>()
    for (const it of items) {
      const pos = it.lesson_position ?? 0
      const g = map.get(pos) || { title: it.lesson_title || `Урок ${pos}`, items: [] }
      g.items.push(it)
      map.set(pos, g)
    }
    return Array.from(map.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([position, g]) => ({ position, ...g }))
  }, [items])

  // ─── ТЗ-251 Задача 8: конфетти на переходе «не все → все сделаны». ───
  // Появление при первом рендере (уже всё закрыто) — НЕ праздник: перехода
  // не было. Один раз на пользователя на курс гарантирует сервер (событие
  // todo_completed), фронт дополнительно не дедуплицирует.
  const prevAllDoneRef = useRef(allDone)
  useEffect(() => {
    const was = prevAllDoneRef.current
    prevAllDoneRef.current = allDone
    if (!allDone || was) return
    // prefers-reduced-motion — только баннер, без частиц (§6.7).
    if (window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return
    // Параметры — §6.7 (мокап): 160 частиц, палитра, старт верхняя треть.
    import('canvas-confetti')
      .then(m => m.default({
        particleCount: 160,
        spread: 80,
        origin: { x: 0.5, y: 0.35 },
        startVelocity: 14,
        gravity: 0.45,
        ticks: 170,
        decay: 0.94,
        scalar: 0.9,
        colors: ['#00D4FF', '#c8ff00', '#ffffff', '#F87171', '#FBBF24'],
        disableForReducedMotion: true,
        zIndex: 100,
      }))
      .catch(() => { /* конфетти — необязательная милашка, не ломаем фичу */ })
  }, [allDone])

  const patchItem = (id: string, patch: Partial<LessonTodoItem>) =>
    setItems(prev => prev.map(it => (it.id === id ? { ...it, ...patch } : it)))

  // Статус до перехода в done — для корректного undo (snoozed/muted не
  // восстановишь из полей дней; UX-ревью ТЗ-251 №6).
  const prevStatusRef = useRef(new Map<string, LessonTodoItem['status']>())

  // Открытое состояние по серверным полям дней (фолбэк undo, когда prev неизвестен).
  const openStatus = (it: LessonTodoItem): LessonTodoItem['status'] =>
    (it.overdue_days ?? 0) > 0 ? 'overdue' : it.days_left != null ? 'running' : 'idle'

  const toggleDone = (it: LessonTodoItem) => {
    const isDone = it.status === 'done'
    if (!isDone) {
      prevStatusRef.current.set(it.id, it.status)
      patchItem(it.id, { status: 'done' })
    } else {
      const prev = prevStatusRef.current.get(it.id) ?? openStatus(it)
      prevStatusRef.current.delete(it.id)
      patchItem(it.id, { status: prev })
    }
    logAnalyticsEvent(isDone ? 'todo_undone' : 'lesson_todo_done', {
      slug: courseSlug,
      lesson_id: it.lesson_id ?? undefined,
      position: it.position,
    })
    const req = isDone ? unmarkTodoDone(it.id) : markTodoDone(it.id)
    req.catch(() => setItems(prev => prev.map(x => (x.id === it.id ? it : x))))
  }

  const snooze = (it: LessonTodoItem) => {
    if (it.status === 'snoozed' || it.status === 'muted') return
    patchItem(it.id, { status: 'snoozed' })
    logAnalyticsEvent('todo_snoozed', { slug: courseSlug, item_id: it.id })
    snoozeTodoItem(it.id)
      .catch(() => setItems(prev => prev.map(x => (x.id === it.id ? it : x))))
  }

  // Toggle mute; клик по «Напоминания выключены» снимает mute (undo, UX-1).
  // При активном snooze кнопка визуально выключена (.off) — и не кликабельна
  // (иначе ложный affordance: выглядит disabled, но мьютит — UX-ревью №7).
  const toggleMute = (it: LessonTodoItem) => {
    if (it.status === 'snoozed') return
    const isMuted = it.status === 'muted'
    patchItem(it.id, { status: isMuted ? openStatus(it) : 'muted' })
    logAnalyticsEvent('todo_muted', { slug: courseSlug, item_id: it.id })
    muteTodoItem(it.id)
      .catch(() => setItems(prev => prev.map(x => (x.id === it.id ? it : x))))
  }

  const toggleCollapse = () => {
    setCollapsed(prev => {
      const next = !prev
      try {
        localStorage.setItem(COLLAPSE_KEY(courseSlug), next ? '1' : '0')
      } catch { /* приватный режим — сворачивание живёт до перезагрузки */ }
      return next
    })
  }

  if (total === 0) return null

  return (
    <section
      className={`todo-widget${collapsed ? ' collapsed' : ''}`}
      aria-label="Список действий курса"
    >
      <div className="todo-head">
        <span className="ic">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="#00D4FF" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M9 11l3 3L22 4" />
            <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
          </svg>
        </span>
        <h4>Список действий курса</h4>
        <span className="todo-count">{done} / {total}</span>
        <button
          type="button"
          className="todo-chev"
          title="Свернуть / развернуть список"
          aria-expanded={!collapsed}
          aria-label="Свернуть / развернуть список"
          onClick={toggleCollapse}
        >
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round">
            <path d="M6 9l6 6 6-6" />
          </svg>
        </button>
      </div>

      {/* Плавный collapse: grid-template-rows 1fr↔0fr (§6.7), тело — всё
          кроме шапки. */}
      <div className="todo-body">
        <div className="todo-inner">
          <div className="todo-bar" role="progressbar" aria-valuenow={done} aria-valuemax={total}>
            <i style={{ width: `${Math.round((done / total) * 100)}%` }} />
          </div>
          <div className="todo-hint">
            Дела накапливаются от урока к уроку. Срок каждого — в днях с момента прохождения его урока.
          </div>

          {groups.map(g => {
            const gDone = g.items.filter(i => i.status === 'done').length
            const gAllDone = gDone === g.items.length
            const passed = g.items[0]?.lesson_passed_days ?? null
            // Суффикс заголовка группы (мокап v5): закрыта → «— закрыт · пройден
            // N дней назад»; текущий непройденный → «— этот урок · ещё не пройден».
            let suffix: string | null = null
            const isCurrent = g.position === currentLessonPosition
            if (gAllDone && passed != null) suffix = `— закрыт · пройден ${passed} ${pluralDays(passed)} назад`
            else if (gAllDone) suffix = '— закрыт'
            else if (isCurrent && passed == null) suffix = '— этот урок · ещё не пройден'
            else if (isCurrent && passed != null) suffix = `— этот урок · пройден ${passed} ${pluralDays(passed)} назад`
            else if (passed != null) suffix = `— пройден ${passed} ${pluralDays(passed)} назад`
            return (
              <div className="todo-grp" key={g.position}>
                <div className="todo-grph">
                  <span className="gt">
                    {gAllDone && (
                      <span className="done-ic">
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20 6L9 17l-5-5" />
                        </svg>
                      </span>
                    )}
                    Урок {g.position}. {g.title}
                  </span>
                  {suffix && <span className="dead">{suffix}</span>}
                </div>
                {g.items.map(it => {
                  const isDone = it.status === 'done'
                  const chip = deadlineChip(it)
                  const isNext = it.id === nextId
                  const nudge =
                    (it.status === 'overdue') && (it.overdue_days ?? 0) > 2
                      ? `завис на ${it.overdue_days} ${pluralDays(it.overdue_days ?? 0)}`
                      : null
                  const linkLesson = it.lesson_link_id
                    ? program.find(p => p.id === it.lesson_link_id)
                    : null
                  const actionable = it.status === 'running' || it.status === 'overdue'
                    || it.status === 'snoozed' || it.status === 'muted'
                  return (
                    <div key={it.id} className={`todo-step${isNext && !isDone ? ' next' : ''}${isDone ? ' done' : ''}`}>
                      <button
                        type="button"
                        className={`todo-chk${isDone ? ' on' : ''}`}
                        role="checkbox"
                        aria-checked={isDone}
                        aria-label={isDone ? 'Снять отметку' : 'Отметить сделанным'}
                        onClick={() => toggleDone(it)}
                      >
                        <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#07090C" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round">
                          <path d="M20 6L9 17l-5-5" />
                        </svg>
                      </button>
                      <div className="body">
                        <div className="t">{it.text}</div>
                        {it.status === 'idle' && (
                          <div className="d">Таймер срока стартует, когда урок будет пройден.</div>
                        )}
                        {linkLesson && (
                          <Link className="todo-cta" to={`/education/lesson/${linkLesson.id}`}>
                            ↩ К уроку {linkLesson.position} — «{linkLesson.title}»
                          </Link>
                        )}
                        {actionable && (
                          <div className="todo-acts">
                            <button
                              type="button"
                              className={it.status === 'snoozed' || it.status === 'muted' ? 'off' : ''}
                              title="Пауза дожима на 3 дня"
                              onClick={() => snooze(it)}
                            >
                              {it.status === 'snoozed' ? '↷ Отложено · напомним через 3 дня' : '↷ Отложить на 3 дня'}
                            </button>
                            <button
                              type="button"
                              className={it.status === 'snoozed' ? 'off' : ''}
                              title={it.status === 'muted' ? 'Вернуть напоминания' : 'Пуши и главная больше не напоминают'}
                              onClick={() => toggleMute(it)}
                            >
                              {it.status === 'muted' ? 'Напоминания выключены' : 'Не напоминать'}
                            </button>
                          </div>
                        )}
                      </div>
                      {nudge && <span className="todo-tag nudge">{nudge}</span>}
                      <span className={`todo-dl ${chip.cls}`}>{chip.text}</span>
                    </div>
                  )
                })}
              </div>
            )
          })}

          {allDone && (
            <div className="todo-fin">
              <div className="big">Все действия выполнены 🎉</div>
              <div className="sm">
                Курс пройден не только на словах. Возвращайтесь к портфелю — или заберите следующий курс.
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  )
}
