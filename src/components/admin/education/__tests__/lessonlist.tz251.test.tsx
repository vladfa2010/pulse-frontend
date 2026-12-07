// ТЗ-251 Задача 12: бейдж наполненности «N дел» / «без дел» у каждого урока
// в списке (данные — todo_count из summary-ответа курса). Плюрализация
// «1 дело / 2 дела / 5 дел»; todo_count == null (старый бэк) — бейджа нет.
// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, cleanup } from '@testing-library/react'
import LessonList from '../LessonList'
import type { CourseCard, Lesson } from '../types'

vi.mock('../api', () => ({
  fetchLessons: vi.fn(),
  reorderLessons: vi.fn(),
  updateLesson: vi.fn(),
  exportCourseMd: vi.fn(),
}))

vi.mock('../LessonForm', () => ({ default: () => null }))
vi.mock('../ImportMdModal', () => ({ default: () => null }))

const lesson = (id: string, title: string, todo_count?: number | null): Lesson =>
  ({
    id,
    title,
    position: 1,
    kind: 'text',
    todo_count: todo_count as number | undefined,
  }) as unknown as Lesson

const course = (lessons: Lesson[]) =>
  ({
    id: 'c1',
    title: 'Курс',
    subscription_unlock_mode: 'all',
    lessons,
  }) as unknown as CourseCard

const toast = vi.fn()

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ТЗ-251 Задача 12: бейдж дел урока в списке', () => {
  it('«N дел» акцентный с плюрализацией: 1 дело / 2 дела / 5 дел', () => {
    render(
      <LessonList
        course={course([
          lesson('l1', 'Урок один', 1),
          lesson('l2', 'Урок два', 2),
          lesson('l3', 'Урок пять', 5),
        ])}
        onUpdated={() => {}}
        toast={toast}
      />,
    )
    expect(screen.getByText('1 дело')).toBeTruthy()
    expect(screen.getByText('2 дела')).toBeTruthy()
    expect(screen.getByText('5 дел')).toBeTruthy()
    expect(screen.queryByText('без дел')).toBeNull()
  })

  it('todo_count = 0 — приглушённый «без дел»', () => {
    render(
      <LessonList
        course={course([lesson('l1', 'Пустой урок', 0)])}
        onUpdated={() => {}}
        toast={toast}
      />,
    )
    expect(screen.getByText('без дел')).toBeTruthy()
  })

  it('todo_count отсутствует (старый бэк) — бейджа нет', () => {
    render(
      <LessonList
        course={course([lesson('l1', 'Легаси урок', null)])}
        onUpdated={() => {}}
        toast={toast}
      />,
    )
    expect(screen.queryByText('без дел')).toBeNull()
    expect(screen.queryByText(/дело|дела|дел$/)).toBeNull()
  })
})
