// ТЗ-251 Задача 9: карточка-мотиватор «Следующий шаг» в блоке «Продолжить
// обучение» (HomeCoursesSection). Проверяем: карточка первой в рельсе при
// открытых делах, kick «· просрочен» красный, CTA «К делу →» ведёт на урок
// владельца с аналитикой home_todo_click, без todo_next карточки нет,
// pill «Продолжить» у соседней карточки — нейтральный (Задача 9.2).
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import HomeCoursesSection from '../HomeCoursesSection'
import type { MyCourse } from '@/lib/educationApi'

const navigateMock = vi.fn()
const logEventMock = vi.fn()

const courseWith = (over: Partial<MyCourse>): MyCourse => ({
  id: 'c1',
  slug: 'kurs',
  title: 'Инвестиции с нуля',
  cover_url: null,
  price: 0,
  enrollment_source: 'free',
  enrolled_at: '2026-11-01T00:00:00Z',
  progress: { completed_lessons: 2, total_lessons: 3, percent: 66 },
  next_lesson_id: 'les3',
  last_activity: '2026-12-06T00:00:00Z',
  ...over,
} as MyCourse)

vi.mock('react-router', async importOriginal => {
  const actual = await importOriginal<typeof import('react-router')>()
  return { ...actual, useNavigate: () => navigateMock }
})

vi.mock('@/lib/analytics', () => ({
  logAnalyticsEvent: (...args: unknown[]) => logEventMock(...args),
}))

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ portfolio: [], isLoggedIn: true }),
}))

vi.mock('@/lib/educationApi', () => ({
  fetchMyCourses: vi.fn(),
  fetchHomeTodayCourses: vi.fn().mockRejectedValue(new Error('404')),
  fetchCalendarToday: vi.fn().mockRejectedValue(new Error('404')),
  fetchVitrine: vi.fn().mockRejectedValue(new Error('404')),
}))

import { fetchMyCourses } from '@/lib/educationApi'

const fetchMyCoursesMock = vi.mocked(fetchMyCourses)

const renderSection = () =>
  render(
    <MemoryRouter>
      <HomeCoursesSection variant="auth" />
    </MemoryRouter>,
  )

beforeEach(() => {
  fetchMyCoursesMock.mockResolvedValue({ courses: [], paths: [] })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ТЗ-251 Задача 9: карточка «Следующий шаг» на главной', () => {
  it('todo_next есть — карточка первой, кик/текст/мета/CTA по §6.3', async () => {
    fetchMyCoursesMock.mockResolvedValue({
      paths: [],
      courses: [
        courseWith({
          todo_next: {
            id: 'i3',
            text: 'Купить акцию Сбера (SBER)',
            course_slug: 'kurs',
            course_title: 'Инвестиции с нуля',
            lesson_slug: 'les2',
            done: 3,
            total: 5,
            status: 'overdue',
            overdue_days: 3,
          },
        }),
      ],
    })
    renderSection()
    await waitFor(() => expect(screen.getByText('Следующий шаг · просрочен')).toBeTruthy())
    expect(screen.getByText('Купить акцию Сбера (SBER)')).toBeTruthy()
    expect(screen.getAllByText('Инвестиции с нуля').length).toBeGreaterThanOrEqual(2) // мета карточки + карточка курса
    expect(screen.getByText('3 из 5 дел')).toBeTruthy()
    expect(screen.getByText('просрочено на 3 дня')).toBeTruthy()
    // Первой в рельсе: карточка «Следующий шаг» идёт до карточки курса.
    const rail = screen.getByText('Следующий шаг · просрочен').closest('.row-scroll')!
    expect(rail.firstElementChild?.textContent).toContain('Следующий шаг')
    // CTA «К делу →» — уводит на урок-владелец, логирует home_todo_click.
    fireEvent.click(screen.getByText('К делу →'))
    expect(navigateMock).toHaveBeenCalledWith('/education/lesson/les2')
    expect(logEventMock).toHaveBeenCalledWith('home_todo_click', { slug: 'kurs' })
  })

  it('непросроченное дело — акцентный кик без «просрочен»', async () => {
    fetchMyCoursesMock.mockResolvedValue({
      paths: [],
      courses: [
        courseWith({
          todo_next: {
            id: 'i7', text: 'Настроить ИИС', course_slug: 'kurs', course_title: 'Налоги',
            lesson_slug: 'les1', done: 1, total: 4, status: 'running', days_left: 5,
          },
        }),
      ],
    })
    renderSection()
    await waitFor(() => expect(screen.getByText('Следующий шаг')).toBeTruthy())
    expect(screen.queryByText(/просрочен/)).toBeNull()
    expect(screen.getByText('осталось 5 дней')).toBeTruthy()
  })

  it('todo_next == null — карточки нет, курсовая карточка на месте', async () => {
    fetchMyCoursesMock.mockResolvedValue({ paths: [], courses: [courseWith({ todo_next: null })] })
    renderSection()
    await waitFor(() => expect(screen.getByText('Инвестиции с нуля')).toBeTruthy())
    expect(screen.queryByText(/Следующий шаг/)).toBeNull()
  })

  it('самое горячее дело выбирается между курсами (просроченное раньше running)', async () => {
    fetchMyCoursesMock.mockResolvedValue({
      paths: [],
      courses: [
        courseWith({
          slug: 'kurs-a', title: 'Курс A',
          todo_next: {
            id: 'a1', text: 'Дело курса A', course_slug: 'kurs-a', course_title: 'Курс A',
            lesson_slug: 'la', done: 0, total: 2, status: 'running', days_left: 1,
          },
        }),
        courseWith({
          slug: 'kurs-b', title: 'Курс B',
          last_activity: '2026-12-07T00:00:00Z', // свежее — первый в списке курсов
          todo_next: {
            id: 'b1', text: 'Просроченное дело B', course_slug: 'kurs-b', course_title: 'Курс B',
            lesson_slug: 'lb', done: 0, total: 2, status: 'overdue', overdue_days: 1,
          },
        }),
      ],
    })
    renderSection()
    await waitFor(() => expect(screen.getByText('Просроченное дело B')).toBeTruthy())
    expect(screen.queryByText('Дело курса A')).toBeNull()
  })

  it('Задача 9.2: pill «Продолжить» нейтральный (bg rgba(255,255,255,.08), текст #E5E7EB)', async () => {
    fetchMyCoursesMock.mockResolvedValue({
      paths: [],
      courses: [
        courseWith({
          todo_next: {
            id: 'i3', text: 'Купить акцию Сбера (SBER)', course_slug: 'kurs',
            course_title: 'Инвестиции с нуля', lesson_slug: 'les2', done: 3, total: 5,
            status: 'overdue', overdue_days: 3,
          },
        }),
      ],
    })
    renderSection()
    const continuePill = (await screen.findByText('Продолжить')).closest('button')!
    expect(continuePill.style.background).toBe('rgba(255, 255, 255, 0.08)')
    expect(continuePill.style.color).toBe('rgb(229, 231, 235)')
    // Акцентный pill — только у «Следующий шаг».
    const todoPill = screen.getByText('К делу →').closest('button')!
    expect(todoPill.style.background).toContain('0, 212, 255')
  })
})
