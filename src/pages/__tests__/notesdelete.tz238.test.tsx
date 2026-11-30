// ТЗ-240: удаление заметок — undo-тост 5 сек (курс, «Все заметки», поповер урока).
// Карточка тает на месте (.dying), DELETE отложен на 5000 мс, «Отменить» отменяет;
// из списка убирается только после фактически успешного DELETE.
// Моки fetchHighlights/deleteHighlight ОБЯЗАТЕЛЬНЫ (spread-actual: незамоканные —
// реальные функции, e2e-ревью). Реальный ToastProvider — тосты проверяем в DOM.
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent, act } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router'
import { useState } from 'react'
import CoursePage from '@/pages/CoursePage'
import ReviewPage from '@/pages/ReviewPage'
import HighlightLayer from '@/components/education/HighlightLayer'
import { ToastProvider } from '@/components/Toast'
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
// Страницы берут тосты через обёртку hooks/useToast — мок; хук useUndoableDelete
// работает с реальным ToastProvider (components/Toast) — тосты видны в DOM.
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

const renderCourse = () => render(
  <ToastProvider>
    <MemoryRouter initialEntries={['/education/course']}>
      <Routes><Route path="/education/:slug" element={<CoursePage />} /></Routes>
    </MemoryRouter>
  </ToastProvider>,
)

const renderReviewAll = () => render(
  <ToastProvider>
    <MemoryRouter initialEntries={['/education/review?tab=all']}>
      <Routes><Route path="/education/review" element={<ReviewPage />} /></Routes>
    </MemoryRouter>
  </ToastProvider>,
)

const advance = async (ms: number) => { await act(async () => { await vi.advanceTimersByTimeAsync(ms) }) }

beforeEach(() => {
  cleanup()
  vi.clearAllMocks()
  fetchPublicCourseMock.mockResolvedValue(enrolledCard)
  fetchReviewTodayMock.mockResolvedValue({ cards: [] })
})

afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('ТЗ-240: undo-удаление заметок', () => {
  it('Курс: корзина → карточка dying и остаётся в DOM, DELETE не вызван; через 5 сек DELETE ушёл, карточка исчезла', async () => {
    fetchHighlightsMock.mockResolvedValue({
      items: [note('n1', 'l1', 'Первая цитата'), note('n2', 'l2', 'Вторая цитата')],
      total: 2,
    })
    deleteHighlightMock.mockResolvedValue(undefined)
    renderCourse()
    await waitFor(() => expect(screen.getByText('Первая цитата')).toBeTruthy())

    vi.useFakeTimers()
    fireEvent.click(screen.getAllByLabelText('Удалить заметку')[0])

    // окно undo: карточка тает на месте, DELETE ещё не ушёл, тост 1:1 по §2.0
    expect(deleteHighlightMock).not.toHaveBeenCalled()
    expect(screen.getByText('Первая цитата')).toBeTruthy()
    expect(screen.getByText('Первая цитата').closest('.hl-note-item')!.className).toContain('dying')
    expect(screen.getByText('Выделение удалено')).toBeTruthy()
    expect(screen.getByText('Можно вернуть в течение 5 сек')).toBeTruthy()
    expect(screen.getByText('Отменить')).toBeTruthy()

    await advance(5000)
    expect(deleteHighlightMock).toHaveBeenCalledWith('n1')
    expect(screen.queryByText('Первая цитата')).toBeNull()
    expect(screen.getByText('Вторая цитата')).toBeTruthy()
  })

  it('«Отменить» в окне → DELETE не вызван и после 10 сек, карточка без dying, тост «Удаление отменено»', async () => {
    fetchHighlightsMock.mockResolvedValue({ items: [note('n1', 'l1', 'Отменяемая цитата')], total: 1 })
    renderCourse()
    await waitFor(() => expect(screen.getByText('Отменяемая цитата')).toBeTruthy())

    vi.useFakeTimers()
    fireEvent.click(screen.getByLabelText('Удалить заметку'))
    expect(screen.getByText('Отменяемая цитата').closest('.hl-note-item')!.className).toContain('dying')

    fireEvent.click(screen.getByText('Отменить'))
    const card = screen.getByText('Отменяемая цитата').closest('.hl-note-item')!
    expect(card.className).not.toContain('dying')
    expect(card.className).toContain('hl-restored') // transient-подсветка §2.1
    expect(screen.getByText('Удаление отменено')).toBeTruthy()
    expect(screen.getByText('Заметка вернулась на месте')).toBeTruthy()

    await advance(10000)
    expect(deleteHighlightMock).not.toHaveBeenCalled()
    expect(screen.getByText('Отменяемая цитата')).toBeTruthy()
  })

  it('Удаление A, затем B до истечения таймера A → DELETE(A) ушёл немедленно, тост один', async () => {
    fetchHighlightsMock.mockResolvedValue({
      items: [note('n1', 'l1', 'Цитата A'), note('n2', 'l2', 'Цитата B')],
      total: 2,
    })
    deleteHighlightMock.mockResolvedValue(undefined)
    renderCourse()
    await waitFor(() => expect(screen.getByText('Цитата A')).toBeTruthy())

    vi.useFakeTimers()
    fireEvent.click(screen.getAllByLabelText('Удалить заметку')[0])
    await advance(1000)
    expect(deleteHighlightMock).not.toHaveBeenCalled()

    fireEvent.click(screen.getAllByLabelText('Удалить заметку')[1])
    // flush: DELETE(A) ушёл немедленно, не дожидаясь таймера
    expect(deleteHighlightMock).toHaveBeenCalledTimes(1)
    expect(deleteHighlightMock).toHaveBeenCalledWith('n1')
    // тост всегда один
    expect(screen.getAllByText('Выделение удалено').length).toBe(1)

    await advance(5000)
    expect(deleteHighlightMock).toHaveBeenCalledWith('n2')
    expect(screen.queryByText('Цитата A')).toBeNull()
    expect(screen.queryByText('Цитата B')).toBeNull()
  })

  it('Повторный тап по корзине той же dying-карточки игнорируется — DELETE один (ревью Б1)', async () => {
    fetchHighlightsMock.mockResolvedValue({
      items: [note('n1', 'l1', 'Цитата'), note('n2', 'l2', 'Вторая')],
      total: 2,
    })
    deleteHighlightMock.mockResolvedValue(undefined)
    renderCourse()
    await waitFor(() => expect(screen.getByText('Цитата')).toBeTruthy())

    vi.useFakeTimers()
    fireEvent.click(screen.getAllByLabelText('Удалить заметку')[0])
    await advance(1000)
    // повторный тап по той же корзине в окне undo
    fireEvent.click(screen.getAllByLabelText('Удалить заметку')[0])
    expect(deleteHighlightMock).not.toHaveBeenCalled() // flush на самого себя не сработал
    expect(screen.getAllByText('Выделение удалено').length).toBe(1)

    await advance(5000)
    expect(deleteHighlightMock).toHaveBeenCalledTimes(1) // один DELETE, без 404-ложного тоста
    expect(deleteHighlightMock).toHaveBeenCalledWith('n1')
    expect(screen.queryByText('Цитата')).toBeNull()
    expect(screen.queryByText('Не удалось удалить')).toBeNull()
  })

  it('Unmount с pending таймером → DELETE уходит прямым fetch с keepalive:true', async () => {
    const fetchSpy = vi.fn().mockResolvedValue({ ok: true })
    vi.stubGlobal('fetch', fetchSpy)
    fetchHighlightsMock.mockResolvedValue({ items: [note('n1', 'l1', 'Уходящая цитата')], total: 1 })
    const view = renderCourse()
    await waitFor(() => expect(screen.getByText('Уходящая цитата')).toBeTruthy())

    vi.useFakeTimers()
    fireEvent.click(screen.getByLabelText('Удалить заметку'))
    expect(deleteHighlightMock).not.toHaveBeenCalled()

    view.unmount()
    expect(fetchSpy).toHaveBeenCalledWith(
      'https://pulse.inside-trade.ru/api/education/highlights/n1',
      expect.objectContaining({ method: 'DELETE', keepalive: true }),
    )
    expect(deleteHighlightMock).not.toHaveBeenCalled() // штатный путь не использовался
  })

  it('DELETE упал после таймера → карточка осталась без dying, тост «Не удалось удалить»', async () => {
    fetchHighlightsMock.mockResolvedValue({ items: [note('n1', 'l1', 'Несгибаемая цитата')], total: 1 })
    deleteHighlightMock.mockRejectedValue(new Error('network'))
    renderCourse()
    await waitFor(() => expect(screen.getByText('Несгибаемая цитата')).toBeTruthy())

    vi.useFakeTimers()
    fireEvent.click(screen.getByLabelText('Удалить заметку'))
    await advance(5000)

    expect(deleteHighlightMock).toHaveBeenCalledWith('n1')
    const card = screen.getByText('Несгибаемая цитата').closest('.hl-note-item')!
    expect(card.className).not.toContain('dying')
    expect(screen.getByText('Не удалось удалить')).toBeTruthy()
    expect(screen.getByText('Заметка на месте — повторите позже')).toBeTruthy()
  })

  it('ReviewPage ?tab=all: удаление с таймером — фильтр по курсу и список пересчитываются без ошибок', async () => {
    fetchHighlightsMock.mockResolvedValue({
      items: [
        note('n1', 'l1', 'Цитата курса А', 'course-a', 'Курс А'),
        note('n2', 'l9', 'Цитата курса Б', 'course-b', 'Курс Б'),
      ],
      total: 2,
    })
    deleteHighlightMock.mockResolvedValue(undefined)
    renderReviewAll()
    await waitFor(() => expect(screen.getByText('Цитата курса А')).toBeTruthy())
    const before = screen.getAllByRole('option').map(o => o.textContent)
    expect(before).toContain('Курс А')
    expect(before).toContain('Курс Б')

    vi.useFakeTimers()
    fireEvent.click(screen.getAllByLabelText('Удалить заметку')[0])
    // в окне undo список и фильтр не меняются
    expect(screen.getByText('Цитата курса А')).toBeTruthy()
    await advance(5000)

    expect(deleteHighlightMock).toHaveBeenCalledWith('n1')
    expect(screen.queryByText('Цитата курса А')).toBeNull()
    expect(screen.getByText('Цитата курса Б')).toBeTruthy()
    // после удаления остался 1 курс → селект фильтра скрыт (courses.length > 1) — без ошибок
    expect(screen.queryByRole('option')).toBeNull()
  })

  it('HighlightLayer: «Удалить» из поповера → mark ушёл оптимистично; «Отменить» → mark снова в DOM', async () => {
    function Host() {
      const [hl, setHl] = useState<Highlight[]>([note('n1', 'l1', 'Выделенная мысль')])
      const [el, setEl] = useState<HTMLElement | null>(null)
      return (
        <ToastProvider>
          <MemoryRouter>
            <div ref={setEl}><p>Текст урока с Выделенная мысль внутри абзаца</p></div>
            {el && (
              <HighlightLayer
                container={el}
                lessonId="l1"
                courseSlug="course"
                courseTitle="Тестовый курс"
                canHighlight
                isLoggedIn
                highlights={hl}
                onCreated={(h) => setHl(prev => [...prev, h])}
                onUpdated={(h) => setHl(prev => prev.map(x => x.id === h.id ? h : x))}
                onDeleted={(id) => setHl(prev => prev.filter(x => x.id !== id))}
                onRestored={(h) => setHl(prev => prev.some(x => x.id === h.id) ? prev : [...prev, h])}
                onToast={() => {}}
                onLogin={() => {}}
              />
            )}
          </MemoryRouter>
        </ToastProvider>
      )
    }
    render(<Host />)
    // painting: mark.edu-hl появился в контейнере
    await waitFor(() => expect(document.querySelector('mark.edu-hl')).toBeTruthy())

    vi.useFakeTimers()
    fireEvent.click(document.querySelector('mark.edu-hl')!)
    fireEvent.click(screen.getByText('Удалить')) // поповер
    // mark убран оптимистично, DELETE отложен
    expect(document.querySelector('mark.edu-hl')).toBeNull()
    expect(deleteHighlightMock).not.toHaveBeenCalled()
    expect(screen.getByText('Выделение удалено')).toBeTruthy()

    fireEvent.click(screen.getByText('Отменить'))
    expect(document.querySelector('mark.edu-hl')).toBeTruthy() // mark вернулся
    expect(screen.getByText('Удаление отменено')).toBeTruthy()

    await advance(10000)
    expect(deleteHighlightMock).not.toHaveBeenCalled()
  })
})
