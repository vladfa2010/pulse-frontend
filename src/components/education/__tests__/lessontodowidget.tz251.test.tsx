// ТЗ-251 Задача 7–8: виджет «Дела урока» внизу урока.
// Проверяем: группировку по урокам и чипы по серверным статусам, done
// (POST/DELETE done), snooze/mute (+undo), сворачивание (localStorage),
// empty state (не рендерится), финальный баннер и конфетти (только переход
// «не все → все», динамический import, reduced-motion — без частиц).
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import LessonTodoWidget from '../LessonTodoWidget'
import type { LessonTodo, LessonTodoItem } from '@/lib/educationApi'

const markTodoDoneMock = vi.fn().mockResolvedValue({ ok: true })
const unmarkTodoDoneMock = vi.fn().mockResolvedValue({ ok: true })
const snoozeTodoItemMock = vi.fn().mockResolvedValue({ ok: true })
const muteTodoItemMock = vi.fn().mockResolvedValue({ ok: true })
const logEventMock = vi.fn()
const confettiMock = vi.fn()

vi.mock('@/lib/educationApi', () => ({
  markTodoDone: (...args: unknown[]) => markTodoDoneMock(...args),
  unmarkTodoDone: (...args: unknown[]) => unmarkTodoDoneMock(...args),
  snoozeTodoItem: (...args: unknown[]) => snoozeTodoItemMock(...args),
  muteTodoItem: (...args: unknown[]) => muteTodoItemMock(...args),
}))

vi.mock('@/lib/analytics', () => ({
  logAnalyticsEvent: (...args: unknown[]) => logEventMock(...args),
}))

vi.mock('canvas-confetti', () => ({
  default: (...args: unknown[]) => confettiMock(...args),
}))

const PROGRAM = [
  { id: 'les1', position: 1, title: 'Открываем брокерский счёт' },
  { id: 'les2', position: 2, title: 'Покупаем первую акцию' },
  { id: 'les3', position: 3, title: 'Дивиденды' },
]

const item = (over: Partial<LessonTodoItem>): LessonTodoItem => ({
  id: 'x',
  text: 'Дело',
  deadline_days: 5,
  position: 1,
  status: 'running',
  lesson_position: 1,
  lesson_title: 'Урок',
  ...over,
})

// Курс из мокапа: урок 1 закрыт (пройден 12 дней назад), урок 2 просрочен
// (SBER на 3 дня), урок 3 текущий — дело неактивно (idle).
const MOCK_TODO: LessonTodo = {
  progress: { done: 3, total: 5 },
  items: [
    item({ id: 'i1', text: 'Открыть брокерский счёт', position: 1, status: 'done', lesson_position: 1, lesson_title: 'Открываем брокерский счёт', lesson_passed_days: 12 }),
    item({ id: 'i2', text: 'Пополнить счёт — любая сумма', position: 2, status: 'done', lesson_position: 1, lesson_title: 'Открываем брокерский счёт', lesson_passed_days: 12 }),
    item({ id: 'i3', text: 'Купить акцию Сбера (SBER)', position: 1, status: 'overdue', overdue_days: 3, lesson_position: 2, lesson_title: 'Покупаем первую акцию', lesson_link_id: 'les2', lesson_passed_days: 8, lesson_id: 'les2' }),
    item({ id: 'i4', text: 'Зафиксировать сделку', position: 2, status: 'done', lesson_position: 2, lesson_title: 'Покупаем первую акцию', lesson_passed_days: 8 }),
    item({ id: 'i5', text: 'Настроить реинвестирование дивидендов', deadline_days: 14, position: 1, status: 'idle', lesson_position: 3, lesson_title: 'Дивиденды', lesson_passed_days: null }),
  ],
}

const renderWidget = (todo: LessonTodo, currentLessonPosition = 3) =>
  render(
    <MemoryRouter>
      <LessonTodoWidget
        todo={todo}
        courseSlug="kurs"
        program={PROGRAM}
        currentLessonPosition={currentLessonPosition}
      />
    </MemoryRouter>,
  )

beforeEach(() => {
  localStorage.clear()
  // jsdom без matchMedia — ставим «без reduced-motion» по умолчанию.
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn().mockImplementation((q: string) => ({
      matches: false,
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    })),
  })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ТЗ-251: виджет «Дела урока» — рендер по §6.2', () => {
  it('шапка, счётчик, прогресс, группы и чипы по статусам', () => {
    renderWidget(MOCK_TODO)
    expect(screen.getByText('Список действий курса')).toBeTruthy()
    expect(screen.getByText('3 / 5')).toBeTruthy()
    // Группы с суффиксами (мокап): закрытая группа «— закрыт · пройден N дней назад».
    expect(screen.getByText(/Урок 1\. Открываем брокерский счёт/)).toBeTruthy()
    expect(screen.getByText('— закрыт · пройден 12 дней назад')).toBeTruthy()
    expect(screen.getByText('— пройден 8 дней назад')).toBeTruthy()
    // Текущий урок (позиция 3, не пройден) — суффикс «— этот урок · ещё не пройден».
    expect(screen.getByText('— этот урок · ещё не пройден')).toBeTruthy()
    // Чипы: done → «закрыто · в срок», overdue → «просрочено на 3 дня» + nudge,
    // idle → «срок: 14 дней · после прохождения урока».
    expect(screen.getAllByText('закрыто · в срок').length).toBe(3)
    expect(screen.getByText('просрочено на 3 дня')).toBeTruthy()
    expect(screen.getByText('завис на 3 дня')).toBeTruthy()
    expect(screen.getByText('срок: 14 дней · после прохождения урока')).toBeTruthy()
    // Описание idle-шага: таймер стартует после прохождения урока.
    expect(screen.getByText('Таймер срока стартует, когда урок будет пройден.')).toBeTruthy()
    // CTA урока-инструкции резолвится через program по lesson_link_id.
    const cta = screen.getByText('↩ К уроку 2 — «Покупаем первую акцию»')
    expect(cta.getAttribute('href')).toBe('/education/lesson/les2')
  })

  it('running ≤3 дней — горячий лаймовый чип, >3 — нейтральный', () => {
    const todo: LessonTodo = {
      progress: { done: 0, total: 2 },
      items: [
        item({ id: 'a', text: 'Горячее дело', status: 'running', days_left: 2 }),
        item({ id: 'b', text: 'Спокойное дело', status: 'running', days_left: 9, position: 2 }),
      ],
    }
    renderWidget(todo)
    expect(screen.getByText('осталось 2 дня')).toBeTruthy()
    expect(screen.getByText('осталось 9 дней')).toBeTruthy()
  })

  it('первое открытое дело подсвечено (next), сделанные — зачёркнуты', () => {
    renderWidget(MOCK_TODO)
    const step = screen.getByText('Купить акцию Сбера (SBER)').closest('.todo-step')
    expect(step?.className).toContain('next')
    const doneStep = screen.getByText('Открыть брокерский счёт').closest('.todo-step')
    expect(doneStep?.className).toContain('done')
  })

  it('пустой список дел — виджет не рендерится (UX-6)', () => {
    const { container } = renderWidget({ items: [], progress: { done: 0, total: 0 } })
    expect(container.firstChild).toBeNull()
  })
})

describe('ТЗ-251: виджет — интерактив', () => {
  it('чекбокс → POST done; повторный клик → DELETE done (UX-11)', () => {
    renderWidget(MOCK_TODO)
    const sberStep = screen.getByText('Купить акцию Сбера (SBER)').closest('.todo-step')!
    fireEvent.click(sberStep.querySelector('.todo-chk')!)
    expect(markTodoDoneMock).toHaveBeenCalledWith('i3')
    expect(logEventMock).toHaveBeenCalledWith('lesson_todo_done', expect.objectContaining({ slug: 'kurs', lesson_id: 'les2' }))
    // Оптимистично: чип закрыт, счётчик вырос.
    expect(screen.getAllByText('закрыто · в срок').length).toBe(4)
    expect(screen.getByText('4 / 5')).toBeTruthy()
    fireEvent.click(sberStep.querySelector('.todo-chk')!)
    expect(unmarkTodoDoneMock).toHaveBeenCalledWith('i3')
    expect(logEventMock).toHaveBeenCalledWith('todo_undone', expect.objectContaining({ slug: 'kurs', lesson_id: 'les2' }))
    expect(screen.getByText('просрочено на 3 дня')).toBeTruthy()
  })

  it('неактивное дело (урок не пройден) можно отметить (UX-4)', () => {
    renderWidget(MOCK_TODO)
    // idle-дело — единственное без чекбокса-группы running/overdue; чекбоксы
    // всех открытых доступны.
    const chk = screen.getAllByLabelText('Отметить сделанным')
      .find(el => el.closest('.todo-step')?.textContent?.includes('реинвестирование'))
    expect(chk).toBeTruthy()
    fireEvent.click(chk!)
    expect(markTodoDoneMock).toHaveBeenCalledWith('i5')
  })

  it('«Отложить на 3 дня» → snooze; чип «отложено», nudge гаснет', () => {
    renderWidget(MOCK_TODO)
    fireEvent.click(screen.getByText('↷ Отложить на 3 дня'))
    expect(snoozeTodoItemMock).toHaveBeenCalledWith('i3')
    expect(logEventMock).toHaveBeenCalledWith('todo_snoozed', expect.objectContaining({ item_id: 'i3' }))
    expect(screen.getByText('отложено · срок реальный не отменён')).toBeTruthy()
    expect(screen.queryByText('завис на 3 дня')).toBeNull()
    expect(screen.getByText('↷ Отложено · напомним через 3 дня')).toBeTruthy()
  })

  it('«Не напоминать» → mute; клик по «Напоминания выключены» снимает (undo, UX-1)', () => {
    renderWidget(MOCK_TODO)
    fireEvent.click(screen.getByText('Не напоминать'))
    expect(muteTodoItemMock).toHaveBeenCalledWith('i3')
    expect(logEventMock).toHaveBeenCalledWith('todo_muted', expect.objectContaining({ item_id: 'i3' }))
    expect(screen.getByText('Напоминания выключены')).toBeTruthy()
    expect(screen.queryByText('завис на 3 дня')).toBeNull()
    fireEvent.click(screen.getByText('Напоминания выключены'))
    expect(muteTodoItemMock).toHaveBeenCalledTimes(2)
    // undo — дело снова просрочено (серверные поля дней не менялись).
    expect(screen.getByText('просрочено на 3 дня')).toBeTruthy()
  })

  it('челвон сворачивает виджет и пишет localStorage (на устройстве)', () => {
    renderWidget(MOCK_TODO)
    const chev = screen.getByLabelText('Свернуть / развернуть список')
    expect(chev.getAttribute('aria-expanded')).toBe('true')
    fireEvent.click(chev)
    expect(chev.getAttribute('aria-expanded')).toBe('false')
    expect(localStorage.getItem('lms_todo_collapsed:kurs')).toBe('1')
    fireEvent.click(chev)
    expect(localStorage.getItem('lms_todo_collapsed:kurs')).toBe('0')
  })

  it('свёрнутое состояние восстанавливается из localStorage', () => {
    localStorage.setItem('lms_todo_collapsed:kurs', '1')
    renderWidget(MOCK_TODO)
    expect(screen.getByLabelText('Свернуть / развернуть список').getAttribute('aria-expanded')).toBe('false')
  })
})

describe('ТЗ-251 Задача 8: финальный баннер и конфетти', () => {
  it('баннер «Все действия выполнены» при done == total (всегда)', () => {
    const todo: LessonTodo = {
      progress: { done: 2, total: 2 },
      items: [
        item({ id: 'a', text: 'Одно', status: 'done' }),
        item({ id: 'b', text: 'Два', status: 'done', position: 2 }),
      ],
    }
    renderWidget(todo)
    expect(screen.getByText('Все действия выполнены 🎉')).toBeTruthy()
    expect(screen.getByText(/Курс пройден не только на словах/)).toBeTruthy()
  })

  it('конфетти — только на переходе «не все → все» (один раз)', async () => {
    const todo: LessonTodo = {
      progress: { done: 1, total: 2 },
      items: [
        item({ id: 'a', text: 'Одно', status: 'done' }),
        item({ id: 'b', text: 'Два', status: 'running', days_left: 4, position: 2 }),
      ],
    }
    renderWidget(todo)
    expect(confettiMock).not.toHaveBeenCalled()
    fireEvent.click(screen.getByLabelText('Отметить сделанным'))
    await screen.findByText('Все действия выполнены 🎉')
    expect(confettiMock).toHaveBeenCalledTimes(1)
    expect(confettiMock.mock.calls[0][0]).toEqual(expect.objectContaining({
      particleCount: 160,
      colors: ['#00D4FF', '#c8ff00', '#ffffff', '#F87171', '#FBBF24'],
      origin: { x: 0.5, y: 0.35 },
    }))
  })

  it('монт с уже закрытыми делами — конфетти НЕ стреляет (не переход)', () => {
    const todo: LessonTodo = {
      progress: { done: 1, total: 1 },
      items: [item({ id: 'a', text: 'Одно', status: 'done' })],
    }
    renderWidget(todo)
    expect(screen.getByText('Все действия выполнены 🎉')).toBeTruthy()
    expect(confettiMock).not.toHaveBeenCalled()
  })

  it('prefers-reduced-motion — баннер есть, частиц нет', async () => {
    window.matchMedia = vi.fn().mockImplementation((q: string) => ({
      matches: q.includes('prefers-reduced-motion'),
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }))
    const todo: LessonTodo = {
      progress: { done: 1, total: 2 },
      items: [
        item({ id: 'a', text: 'Одно', status: 'done' }),
        item({ id: 'b', text: 'Два', status: 'running', days_left: 4, position: 2 }),
      ],
    }
    renderWidget(todo)
    fireEvent.click(screen.getByLabelText('Отметить сделанным'))
    await screen.findByText('Все действия выполнены 🎉')
    expect(confettiMock).not.toHaveBeenCalled()
  })
})
