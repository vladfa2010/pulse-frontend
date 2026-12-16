/**
 * =============================================================================
 * PULSE — ТЗ-277: плашка «Клуб», «Открыто по клубу» и фильтр-пилюля «Клуб»
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/__tests__/courseclub.tz277.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup, fireEvent } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router'
import CourseCard, { type CourseCardData } from '@/components/CourseCard'
import Education from '@/pages/Education'
import { fetchVitrine, fetchPaths, fetchMyCourses } from '@/lib/educationApi'
import { useAuth } from '@/hooks/useAuth'

vi.mock('@/lib/educationApi', () => ({
  fetchVitrine: vi.fn(),
  fetchPaths: vi.fn(),
  fetchMyCourses: vi.fn(),
}))
vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }))
vi.mock('@/components/education/ShareCourseModal', () => ({ default: () => null }))
vi.mock('@/components/education/CalendarTodayBlock', () => ({ default: () => null }))
vi.mock('@/components/education/KnowledgeMap', () => ({ default: () => null }))
vi.mock('@/components/education/SharePathModal', () => ({ default: () => null }))
vi.mock('react-helmet-async', () => ({ Helmet: ({ children }: { children: React.ReactNode }) => <>{children}</> }))
vi.mock('framer-motion', () => {
  const cache = new Map<string, any>()
  return {
    motion: new Proxy({}, {
      get: (_t, prop: string) => {
        if (!cache.has(prop)) {
          cache.set(prop, ({ children, ...rest }: any) => {
            const { initial, animate, exit, transition, ...dom } = rest
            return <div {...dom}>{children}</div>
          })
        }
        return cache.get(prop)
      },
    }),
  }
})

function makeCourse(over: Partial<CourseCardData> = {}): CourseCardData {
  return {
    slug: 'club-course',
    title: 'Клубный курс',
    cover_url: null,
    type: 'course',
    size: 'standard',
    price: 4990,
    badges: [],
    category: null,
    lessons_count: 12,
    total_minutes: 90,
    students_count: 42,
    ...over,
  }
}

function LocationProbe() {
  const loc = useLocation()
  return <div data-testid="search">{loc.search}</div>
}

const EMPTY_VITRINE = { shelves: { hot: [], recommended: [], fresh: [] }, catalog: [] }

describe('ТЗ-277: CourseCard — плашка «Клуб» и «Открыто по клубу»', () => {
  afterEach(() => cleanup())

  it('гость на клубном курсе (в т.ч. «Клуб + Premium»): плашка «Клуб» вместо «или от тарифа», цена на месте', () => {
    const { container } = render(
      <MemoryRouter>
        <CourseCard course={makeCourse({ in_club: true, tariff_name: 'Premium' })} index={0} />
      </MemoryRouter>,
    )
    expect(container.querySelector('.card-club .badge.club')?.textContent).toContain('Клуб')
    expect(container.querySelector('.card-tariff')).toBeNull()
    expect(screen.queryByText(/или от тарифа/)).toBeNull()
    expect(container.querySelector('.card-price')?.textContent).toContain('4')
    expect(container.querySelector('.card-price')?.textContent).toContain('990 ₽')
  })

  it('клубник (club_unlocked=true): «Открыто по клубу» вместо цены, БЕЗ плашки «Клуб», прогресс сохраняется', () => {
    const { container } = render(
      <MemoryRouter>
        <CourseCard course={makeCourse({ in_club: true, club_unlocked: true, tariff_name: 'Premium' })} index={0} mine={40} />
      </MemoryRouter>,
    )
    expect(container.querySelector('.card-price.club')?.textContent).toBe('Открыто по клубу')
    expect(container.querySelector('.badge.club')).toBeNull()
    expect(screen.queryByText(/990 ₽/)).toBeNull()
    expect(screen.queryByText(/или от тарифа/)).toBeNull()
    expect(container.querySelector('.progress-line .pct')?.textContent).toBe('40%')
  })

  it('записанный отдельно (my_enrollment=true, не клубник): без плашки и без строки тарифа, цена как раньше', () => {
    const { container } = render(
      <MemoryRouter>
        <CourseCard course={makeCourse({ in_club: true, my_enrollment: true, tariff_name: 'Premium' })} index={0} mine={75} />
      </MemoryRouter>,
    )
    expect(container.querySelector('.badge.club')).toBeNull()
    expect(screen.queryByText(/или от тарифа/)).toBeNull()
    expect(container.querySelector('.card-price')?.textContent).toContain('990 ₽')
    expect(container.querySelector('.progress-line .pct')?.textContent).toBe('75%')
  })

  it('неклубный курс: строка «или от тарифа Premium» и «Бесплатно» работают как раньше', () => {
    const { container, rerender } = render(
      <MemoryRouter>
        <CourseCard course={makeCourse({ in_club: false, tariff_name: 'Premium' })} index={0} />
      </MemoryRouter>,
    )
    expect(container.querySelector('.card-tariff')?.textContent).toBe('или от тарифа Premium')
    expect(container.querySelector('.badge.club')).toBeNull()

    rerender(
      <MemoryRouter>
        <CourseCard course={makeCourse({ price: 0, in_club: false, tariff_name: null })} index={0} />
      </MemoryRouter>,
    )
    expect(container.querySelector('.card-price.free')?.textContent).toBe('Бесплатно')
  })

  it('плашка «Клуб» не конфликтует с бейджами «Новое»/«Популярное» в футере', () => {
    const { container } = render(
      <MemoryRouter>
        <CourseCard course={makeCourse({ in_club: true, badges: ['new', 'pop'] })} index={0} />
      </MemoryRouter>,
    )
    expect(container.querySelector('.card-club .badge.club')).toBeTruthy()
    expect(container.querySelector('.card-badges .badge.new')?.textContent).toContain('Новое')
    expect(container.querySelector('.card-badges .badge.pop')?.textContent).toContain('Популярное')
  })
})

describe('ТЗ-277: витрина Education — пилюля «Клуб»', () => {
  beforeEach(() => {
    Element.prototype.scrollIntoView = vi.fn()
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: false, user: null, isLoading: false } as any)
    vi.mocked(fetchPaths).mockResolvedValue([])
    vi.mocked(fetchMyCourses).mockResolvedValue({ courses: [], paths: [] } as any)
    vi.mocked(fetchVitrine).mockResolvedValue(EMPTY_VITRINE)
  })

  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('гость видит «Клуб» между «Платные» и «По горячим следам», без «Мои курсы»; клик ведёт на ?filter=club', async () => {
    render(
      <MemoryRouter initialEntries={['/education']}>
        <Education />
        <LocationProbe />
      </MemoryRouter>,
    )
    await waitFor(() => expect(fetchVitrine).toHaveBeenCalledWith('all'))
    expect(screen.queryByRole('button', { name: 'Мои курсы' })).toBeNull()

    const clubBtn = screen.getByRole('button', { name: 'Клуб' })
    const paidBtn = screen.getByRole('button', { name: 'Платные' })
    const hotBtn = screen.getByRole('button', { name: 'По горячим следам' })
    expect(paidBtn.compareDocumentPosition(clubBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(clubBtn.compareDocumentPosition(hotBtn) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    fireEvent.click(clubBtn)
    await waitFor(() => expect(fetchVitrine).toHaveBeenCalledWith('club'))
    await waitFor(() => expect(screen.getByTestId('search').textContent).toBe('?filter=club'))
    expect(clubBtn.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'center' })
  })

  it('прямой заход гостя по ?filter=club применяет фильтр клуба и прокручивает активную пилюлю в видимую зону', async () => {
    render(
      <MemoryRouter initialEntries={['/education?filter=club']}>
        <Education />
      </MemoryRouter>,
    )
    await waitFor(() => expect(fetchVitrine).toHaveBeenCalledWith('club'))
    const clubBtn = screen.getByRole('button', { name: 'Клуб' })
    await waitFor(() => expect(clubBtn.scrollIntoView).toHaveBeenCalledWith({ block: 'nearest', inline: 'center' }))
  })
})
