// ТЗ-242: в программе курса отображаются пройденные уроки (✓) и текущий
// (подсветка + бейдж «сейчас»), привязанный к цели CTA «Продолжить».
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach } from 'vitest'
import { render, screen, waitFor, cleanup, within } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import CoursePage from '@/pages/CoursePage'
import type { PublicCourseCard } from '@/lib/educationApi'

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
const fetchMyCoursesMock = vi.fn()

vi.mock('@/lib/educationApi', async () => {
  const actual = await vi.importActual<typeof import('@/lib/educationApi')>('@/lib/educationApi')
  return {
    ...actual,
    fetchPublicCourse: (...args: unknown[]) => fetchPublicCourseMock(...args),
    fetchCourseEvents: vi.fn().mockResolvedValue({ events: [] }),
    fetchMyCourses: (...args: unknown[]) => fetchMyCoursesMock(...args),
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

let isLoggedInMock = true
vi.mock('@/hooks/useAuth', () => ({ useAuth: () => ({ isLoggedIn: isLoggedInMock }) }))
vi.mock('@/hooks/useToast', () => ({ useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }) }))
vi.mock('@/components/Toast', () => ({
  useToast: () => ({ push: vi.fn().mockReturnValue('t'), pushError: vi.fn(), remove: vi.fn() }),
  ToastProvider: ({ children }: { children: unknown }) => children,
}))
vi.mock('@/contexts/AuthModalContext', () => ({ useAuthModal: () => ({ open: vi.fn() }) }))
vi.mock('@/components/education/SuggestMaterialModal', () => ({ default: () => null }))
vi.mock('@/components/education/CourseKnowledgeGraph', () => ({ default: () => null }))
vi.mock('@/components/education/LessonChartBlock', () => ({
  default: () => null,
  readChartBlockAttrs: () => ({}),
}))
vi.mock('@/components/education/SafeHtmlContent', () => ({ SafeHtmlContent: ({ html }: { html: string }) => <div>{html}</div> }))

const lesson = (id: string, position: number, overrides: Partial<PublicCourseCard['program'][number]> = {}) => ({
  id,
  position,
  title: `Урок ${position}`,
  kind: 'video_text' as const,
  duration_min: 10,
  is_free_preview: false,
  unlock_after_days: 0,
  locked_by_drip: false,
  unlock_in_days: null,
  ...overrides,
})

const baseCard = (program: PublicCourseCard['program']): PublicCourseCard => ({
  id: 'c1',
  slug: 'course',
  title: 'Тестовый курс',
  description: '<p>Описание</p>',
  cover_url: null,
  type: 'course',
  size: 'standard',
  price: 0,
  badges: [],
  status: 'published',
  author: null,
  category: null,
  tags: [],
  is_expired: false,
  relevant_until: null,
  my_enrollment: { source: 'admin_grant', created_at: '2026-10-27T00:00:00Z' },
  access_via_subscription: false,
  progress: { completed_lessons: 0, total_lessons: program.length, percent: 0 },
  program,
  materials: [],
  locked_materials_count: 0,
})

const renderPage = (route: string) =>
  render(
    <MemoryRouter initialEntries={[route]}>
      <Routes>
        <Route path="/education/:slug" element={<CoursePage />} />
      </Routes>
    </MemoryRouter>,
  )

beforeEach(() => {
  vi.clearAllMocks()
  isLoggedInMock = true
  cleanup()
})

describe('CoursePage ТЗ-242: программа курса', () => {
  it('пройденные уроки показывают ✓ и текст «пройден»', async () => {
    fetchPublicCourseMock.mockResolvedValue(baseCard([
      lesson('l1', 1, { completed: true }),
      lesson('l2', 2),
    ]))
    fetchMyCoursesMock.mockResolvedValue({ courses: [] })
    renderPage('/education/course')
    await waitFor(() => expect(screen.getByText('Программа курса')).toBeTruthy(), { timeout: 3000 })
    const program = screen.getByText('Программа курса').closest('section')!
    expect(within(program).getByText('✓')).toBeTruthy()
    expect(within(program).getByText('пройден')).toBeTruthy()
    expect(within(program).queryByText(/^1$/)).toBeNull()
    expect(within(program).getByText(/^2$/)).toBeTruthy()
  })

  it('текущий урок подсвечен и имеет бейдж «сейчас»', async () => {
    fetchPublicCourseMock.mockResolvedValue({
      ...baseCard([
        lesson('l1', 1, { completed: true }),
        lesson('l2', 2),
        lesson('l3', 3),
      ]),
      progress: { completed_lessons: 1, total_lessons: 3, percent: 33 },
    })
    // ТЗ-234: resume_lesson_id — цель CTA «Продолжить».
    fetchMyCoursesMock.mockResolvedValue({ courses: [{ id: 'c1', resume_lesson_id: 'l3', next_lesson_id: 'l2' }] })
    renderPage('/education/course')
    await waitFor(() => expect(screen.getByText('сейчас')).toBeTruthy(), { timeout: 3000 })
    expect(screen.getByText('Продолжить')).toBeTruthy()
    // l3 подсвечен, l2 — нет (приоритет у resume_lesson_id).
    const l3Link = screen.getAllByText('Урок 3')[0]?.closest('a') as HTMLAnchorElement | null
    expect(l3Link).toBeTruthy()
    expect(l3Link?.getAttribute('href')).toBe('/education/lesson/l3')
  })

  it('при 100% прогрессе подсветки нет, CTA «Повторить курс»', async () => {
    fetchPublicCourseMock.mockResolvedValue({
      ...baseCard([lesson('l1', 1, { completed: true })]),
      progress: { completed_lessons: 1, total_lessons: 1, percent: 100 },
    })
    fetchMyCoursesMock.mockResolvedValue({ courses: [{ id: 'c1', resume_lesson_id: null, next_lesson_id: null }] })
    renderPage('/education/course')
    await waitFor(() => expect(screen.getByText('Повторить курс')).toBeTruthy(), { timeout: 3000 })
    expect(screen.queryByText('сейчас')).toBeNull()
    expect(screen.getByText('пройден')).toBeTruthy()
  })

  it('drip-замок не показывает ✓ и «сейчас» даже если урок пройден', async () => {
    fetchPublicCourseMock.mockResolvedValue(baseCard([
      lesson('l1', 1, { completed: true, locked_by_drip: true, unlock_in_days: 3 }),
    ]))
    fetchMyCoursesMock.mockResolvedValue({ courses: [{ id: 'c1', resume_lesson_id: 'l1', next_lesson_id: 'l1' }] })
    renderPage('/education/course')
    await waitFor(() => expect(screen.getByText(/откроется через/)).toBeTruthy(), { timeout: 3000 })
    expect(screen.queryByText('✓')).toBeNull()
    expect(screen.queryByText('сейчас')).toBeNull()
    expect(screen.queryByText('пройден')).toBeNull()
  })

  it('гость (авторизованный, но не записан) не видит ✓, «сейчас» и «пройден»', async () => {
    fetchPublicCourseMock.mockResolvedValue({
      ...baseCard([lesson('l1', 1)]),
      my_enrollment: null,
      progress: null,
    })
    fetchMyCoursesMock.mockResolvedValue({ courses: [] })
    renderPage('/education/course')
    await waitFor(() => expect(screen.getByText('Записаться')).toBeTruthy(), { timeout: 3000 })
    const program = screen.getByText('Программа курса').closest('section')!
    expect(within(program).queryByText('✓')).toBeNull()
    expect(within(program).queryByText('сейчас')).toBeNull()
    expect(within(program).queryByText('пройден')).toBeNull()
    expect(within(program).getByText(/^1$/)).toBeTruthy()
  })

  it('настоящий аноним (isLoggedIn=false) не видит ✓, «сейчас» и «пройден»', async () => {
    isLoggedInMock = false
    fetchPublicCourseMock.mockResolvedValue({
      ...baseCard([lesson('l1', 1)]),
      my_enrollment: null,
      progress: null,
    })
    fetchMyCoursesMock.mockResolvedValue({ courses: [] })
    renderPage('/education/course')
    await waitFor(() => expect(screen.getByText('Записаться')).toBeTruthy(), { timeout: 3000 })
    const program = screen.getByText('Программа курса').closest('section')!
    expect(within(program).queryByText('✓')).toBeNull()
    expect(within(program).queryByText('сейчас')).toBeNull()
    expect(within(program).queryByText('пройден')).toBeNull()
    expect(within(program).getByText(/^1$/)).toBeTruthy()
  })

  it('fallback на next_lesson_id, когда resume_lesson_id === null', async () => {
    fetchPublicCourseMock.mockResolvedValue({
      ...baseCard([
        lesson('l1', 1, { completed: true }),
        lesson('l2', 2),
        lesson('l3', 3),
      ]),
      progress: { completed_lessons: 1, total_lessons: 3, percent: 33 },
    })
    fetchMyCoursesMock.mockResolvedValue({ courses: [{ id: 'c1', resume_lesson_id: null, next_lesson_id: 'l3' }] })
    renderPage('/education/course')
    await waitFor(() => expect(screen.getByText('сейчас')).toBeTruthy(), { timeout: 3000 })
    expect(screen.getByText('Продолжить')).toBeTruthy()
    const l3Link = screen.getAllByText('Урок 3')[0]?.closest('a') as HTMLAnchorElement | null
    expect(l3Link).toBeTruthy()
    expect(l3Link?.getAttribute('href')).toBe('/education/lesson/l3')
  })

  it('targetLessonId, совпадающий с пройденным уроком, не подсвечивается', async () => {
    fetchPublicCourseMock.mockResolvedValue({
      ...baseCard([
        lesson('l1', 1, { completed: true }),
        lesson('l2', 2),
      ]),
      progress: { completed_lessons: 1, total_lessons: 2, percent: 50 },
    })
    // Бэк отдал l1 как completed, но /my почему-то указывает на него — подсветки быть не должно.
    fetchMyCoursesMock.mockResolvedValue({ courses: [{ id: 'c1', resume_lesson_id: 'l1', next_lesson_id: 'l2' }] })
    renderPage('/education/course')
    await waitFor(() => expect(screen.getByText('Продолжить')).toBeTruthy(), { timeout: 3000 })
    expect(screen.queryByText('сейчас')).toBeNull()
    expect(screen.getByText('пройден')).toBeTruthy()
  })

  it('админ без записи (admin_preview) не видит ✓, «сейчас» и «пройден»', async () => {
    fetchPublicCourseMock.mockResolvedValue({
      ...baseCard([lesson('l1', 1)]),
      my_enrollment: null,
      progress: null,
      admin_preview: true,
    })
    fetchMyCoursesMock.mockResolvedValue({ courses: [] })
    renderPage('/education/course?preview_token=abc123')
    await waitFor(() => expect(screen.getByText(/Вы смотрите как админ/)).toBeTruthy(), { timeout: 3000 })
    const program = screen.getByText('Программа курса').closest('section')!
    expect(within(program).queryByText('✓')).toBeNull()
    expect(within(program).queryByText('сейчас')).toBeNull()
    expect(within(program).queryByText('пройден')).toBeNull()
    expect(within(program).getByText(/^1$/)).toBeTruthy()
  })
})
