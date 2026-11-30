// ТЗ-238: удаление заметок из списков (курс, «Все заметки») — оптимистично
// с откатом, кросс-таб «Сегодня», счётчики. Моки fetchHighlights/deleteHighlight
// ОБЯЗАТЕЛЬНЫ (spread-actual: незамоканные — реальные функции, e2e-ревью).
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import CoursePage from '@/pages/CoursePage'
import ReviewPage from '@/pages/ReviewPage'
import type { PublicCourseCard, Highlight } from '@/lib/educationApi'

beforeAll(() => {
  class IO {
    observe() { setTimeout(() => this.cb([{ isIntersecting: true }], this), 0) }
    unobserve() {}
    disconnect() {}
    constructor(private cb: any, public opts?: any) {}
  }
  ;(globalThis as any).IntersectionObserver = IO
})

const fetchPublicCourseMock = vi.fn()
const fetchHighlightsMock = vi.fn()
const deleteHighlightMock = vi.fn()
const fetchReviewTodayMock = vi.fn()
const toastMock = vi.fn()
const toastErrorMock = vi.fn()

vi.mock('@/lib/educationApi', async () => {
  const actual = await vi.importActual<typeof import('@/lib/educationApi')>('@/lib/educationApi')
  return {
    ...actual,
    fetchPublicCourse: (...a: unknown[]) => fetchPublicCourseMock(...a),
    fetchHighlights: (...a: unknown[]) => fetchHighlightsMock(...a),
    deleteHighlight: (...a: unknown[]) => deleteHighlightMock(...a),
    fetchReviewToday: (...a: unknown[]) => fetchReviewTodayMock(...a),
    fetchCourseEvents: vi.fn().mockResolvedValue({ events: [] }),
    fetchMyCourses: vi.fn().mockResolvedValue([]),
    enrollCourse: vi.fn(),
    unenrollCourse: vi.fn(),
    materialDownloadPath: vi.fn(),
  }
})

vi.mock('@/lib/api', () => ({
  API_BASE: 'https://pulse.inside-trade.ru/api',
  api: { get: vi.fn().mockResolvedValue([]) },
  getToken: vi.fn(),
}))

vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({ isLoggedIn: true, user: { username: 'u' } }),
}))
vi.mock('@/hooks/useToast', () => ({ useToast: () => ({ toast: toastMock, toastError: toastErrorMock }) }))
vi.mock('@/contexts/AuthModalContext', () => ({ useAuthModal: () => ({ open: vi.fn() }) }))
vi.mock('@/components/education/SuggestMaterialModal', () => ({ default: () => null }))
vi.mock('@/components/education/CourseKnowledgeGraph', () => ({ default: () => null }))
vi.mock('@/components/education/LessonChartBlock', () => ({
  default: () => null,
  readChartBlockAttrs: () => ({}),
}))
vi.mock('@/components/education/SafeHtmlContent', () => ({ SafeHtmlContent: ({ html }: { html: string }) => <div>{html}</div> }))

const note = (id: string, lessonId: string, text: string, courseSlug = 'course', courseTitle = 'Тестовый курс'): Highlight => ({
  id, lesson_id: lessonId, lesson_title: `Урок ${lessonId}`, course_id: 'c1',
  course_slug: courseSlug, course_title: courseTitle, exact_text: text,
  prefix: null, suffix: null, pos_hint: 0, note: null, share_token: null, created_at: '',
})

const enrolledCard: PublicCourseCard = {
  id: 'c1', slug: 'course', title: 'Тестовый курс', description: '<p>Описание</p>',
  cover_url: null, type: 'course', size: 'standard', price: 0, badges: [],
  status: 'published', author: null, category: null, tags: [],
  is_expired: false, relevant_until: null,
  my_enrollment: { source: 'free', created_at: '' },
  access_via_subscription: false, progress: null,
  program: [
    { id: 'l1', position: 1, title: 'Урок l1', kind: 'text', duration_min: 10, is_free_preview: true, unlock_after_days: 0, locked_by_drip: false, unlock_in_days: null },
    { id: 'l2', position: 2, title: 'Урок l2', kind: 'text', duration_min: 10, is_free_preview: false, unlock_after_days: 0, locked_by_drip: false, unlock_in_days: null },
  ],
  materials: [], locked_materials_count: 0,
}

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  fetchPublicCourseMock.mockResolvedValue(enrolledCard)
  fetchReviewTodayMock.mockResolvedValue({ cards: [] })
})

describe('ТЗ-238: удаление заметок из списков', () => {
  it('Курс: корзина удаляет заметку — deleteHighlight с её id, исчезает из DOM, вторая остаётся', async () => {
    fetchHighlightsMock.mockResolvedValue({
      items: [note('n1', 'l1', 'Первая цитата'), note('n2', 'l2', 'Вторая цитата')],
      total: 2,
    })
    deleteHighlightMock.mockResolvedValue(undefined)
    render(
      <MemoryRouter initialEntries={['/education/course']}>
        <Routes><Route path="/education/:slug" element={<CoursePage />} /></Routes>
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Первая цитата')).toBeTruthy())
    const delButtons = screen.getAllByLabelText('Удалить заметку')
    expect(delButtons.length).toBe(2)
    fireEvent.click(delButtons[0])
    await waitFor(() => expect(deleteHighlightMock).toHaveBeenCalledWith('n1'))
    await waitFor(() => expect(screen.queryByText('Первая цитата')).toBeNull())
    expect(screen.getByText('Вторая цитата')).toBeTruthy()
    expect(toastMock).toHaveBeenCalledWith('Выделение удалено')
  })

  it('ReviewPage ?tab=all: удаление — фильтр по курсу и список пересчитываются без ошибок', async () => {
    fetchHighlightsMock.mockResolvedValue({
      items: [
        note('n1', 'l1', 'Цитата курса А', 'course-a', 'Курс А'),
        note('n2', 'l9', 'Цитата курса Б', 'course-b', 'Курс Б'),
      ],
      total: 2,
    })
    deleteHighlightMock.mockResolvedValue(undefined)
    render(
      <MemoryRouter initialEntries={['/education/review?tab=all']}>
        <Routes><Route path="/education/review" element={<ReviewPage />} /></Routes>
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Цитата курса А')).toBeTruthy())
    // до удаления фильтр виден (2 курса), обе опции на месте
    const before = screen.getAllByRole('option').map(o => o.textContent)
    expect(before).toContain('Курс А')
    expect(before).toContain('Курс Б')
    fireEvent.click(screen.getAllByLabelText('Удалить заметку')[0])
    await waitFor(() => expect(deleteHighlightMock).toHaveBeenCalledWith('n1'))
    await waitFor(() => expect(screen.queryByText('Цитата курса А')).toBeNull())
    expect(screen.getByText('Цитата курса Б')).toBeTruthy()
    // после удаления остался 1 курс → селект фильтра скрыт (courses.length > 1) — без ошибок
    expect(screen.queryByRole('option')).toBeNull()
  })

  it('Ошибка API: заметка остаётся (откат), показан error-тост', async () => {
    fetchHighlightsMock.mockResolvedValue({
      items: [note('n1', 'l1', 'Несгибаемая цитата')],
      total: 1,
    })
    deleteHighlightMock.mockRejectedValue(new Error('network'))
    render(
      <MemoryRouter initialEntries={['/education/course']}>
        <Routes><Route path="/education/:slug" element={<CoursePage />} /></Routes>
      </MemoryRouter>,
    )
    await waitFor(() => expect(screen.getByText('Несгибаемая цитата')).toBeTruthy())
    fireEvent.click(screen.getByLabelText('Удалить заметку'))
    await waitFor(() => expect(toastErrorMock).toHaveBeenCalledWith('Не удалось удалить'))
    expect(screen.getByText('Несгибаемая цитата')).toBeTruthy() // откат
  })
})
