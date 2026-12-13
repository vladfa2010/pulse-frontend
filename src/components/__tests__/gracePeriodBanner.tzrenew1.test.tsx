/**
 * =============================================================================
 * PULSE — ТЗ RENEW-1: GracePeriodBanner (прямая оплата + непрозрачный фон)
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/__tests__/gracePeriodBanner.tzrenew1.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import GracePeriodBanner from '@/components/GracePeriodBanner'

const { postMock, navMock, refreshMock, authState } = vi.hoisted(() => ({
  postMock: vi.fn(),
  navMock: vi.fn(),
  refreshMock: vi.fn(async () => {}),
  authState: { user: null as any, isLoggedIn: true },
}))

vi.mock('@/lib/api', () => ({
  API_BASE: 'https://test',
  api: { post: postMock },
}))
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: authState.user,
    isLoggedIn: authState.isLoggedIn,
    refreshUser: refreshMock,
  }),
}))
vi.mock('react-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('react-router')>()
  return { ...actual, useNavigate: () => navMock }
})
vi.mock('framer-motion', () => ({
  motion: new Proxy({}, {
    get: (_t, k) => (k === 'then' ? undefined : ({ children, className }: any) => <div className={className}>{children}</div>),
  }),
  AnimatePresence: ({ children }: any) => <>{children}</>,
}))

function graceUser(plan = 'premium') {
  return {
    id: 'u1',
    subscription: { plan, active: true, inGracePeriod: true, daysLeft: 2, expiresAt: '2026-12-11T00:00:00Z', autoRenew: false, scheduledDowngrade: null },
  }
}

describe('GracePeriodBanner — RENEW-1', () => {
  let hrefs: string[]
  beforeEach(() => {
    vi.clearAllMocks()
    sessionStorage.clear()
    hrefs = []
    authState.isLoggedIn = true
    authState.user = graceUser()
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...window.location,
        set href(v: string) { hrefs.push(v) },
        get href() { return 'https://test/' },
      },
    })
  })
  afterEach(() => cleanup())

  it('фон баннера непрозрачный bg-[#221a06], полупрозрачного bg-amber-500/10 нет', () => {
    const { container } = render(<MemoryRouter><GracePeriodBanner /></MemoryRouter>)
    const banner = container.querySelector('.sticky')
    expect(banner?.className).toContain('bg-[#221a06]')
    expect(banner?.className).not.toContain('bg-amber-500/10')
  })

  it('клик «Оплатить» создаёт платёж за текущий тариф (isUpgrade=false) и ведёт на ЮKassa; двойной клик — один запрос', async () => {
    let resolvePay: (v: any) => void = () => {}
    postMock.mockImplementation(() => new Promise((res) => { resolvePay = res }))
    render(<MemoryRouter><GracePeriodBanner /></MemoryRouter>)

    const btn = screen.getByRole('button', { name: 'Оплатить' })
    fireEvent.click(btn)
    fireEvent.click(btn)

    expect(postMock).toHaveBeenCalledTimes(1)
    expect(postMock).toHaveBeenCalledWith('/payment/create', { planId: 'premium', billingCycle: 'monthly', isUpgrade: false })
    expect((screen.getByRole('button', { name: /Создаём платёж/ }) as HTMLButtonElement).disabled).toBe(true)

    resolvePay({ confirmation_url: 'https://yookassa.test/banner-pay' })
    await waitFor(() => expect(hrefs).toContain('https://yookassa.test/banner-pay'))
  })

  it('ошибка API → фолбэк navigate(/pricing), кнопка оживает', async () => {
    postMock.mockRejectedValue(new Error('network'))
    render(<MemoryRouter><GracePeriodBanner /></MemoryRouter>)

    fireEvent.click(screen.getByRole('button', { name: 'Оплатить' }))
    await waitFor(() => expect(navMock).toHaveBeenCalledWith('/pricing'))
    expect((screen.getByRole('button', { name: 'Оплатить' }) as HTMLButtonElement).disabled).toBe(false)
  })

  it('payment.activated=true → refreshUser() без редиректа', async () => {
    postMock.mockResolvedValue({ activated: true })
    render(<MemoryRouter><GracePeriodBanner /></MemoryRouter>)

    fireEvent.click(screen.getByRole('button', { name: 'Оплатить' }))
    await waitFor(() => expect(refreshMock).toHaveBeenCalled())
    expect(hrefs).toHaveLength(0)
    expect(navMock).not.toHaveBeenCalled()
  })

  it('free-тариф в грейсе → сразу navigate(/pricing) без создания платежа', () => {
    authState.user = graceUser('free')
    render(<MemoryRouter><GracePeriodBanner /></MemoryRouter>)

    fireEvent.click(screen.getByRole('button', { name: 'Оплатить' }))
    expect(navMock).toHaveBeenCalledWith('/pricing')
    expect(postMock).not.toHaveBeenCalled()
  })

  it('вне грейса баннер не рендерится', () => {
    authState.user = { id: 'u1', subscription: { plan: 'premium', active: true, inGracePeriod: false } }
    const { container } = render(<MemoryRouter><GracePeriodBanner /></MemoryRouter>)
    expect(container.firstChild).toBeNull()
  })

  it('ревью UX: возврат из bfcache (pageshow persisted=true) сбрасывает paying и оживляет кнопку', async () => {
    let resolvePay: (v: any) => void = () => {}
    postMock.mockImplementation(() => new Promise((res) => { resolvePay = res }))
    render(<MemoryRouter><GracePeriodBanner /></MemoryRouter>)

    fireEvent.click(screen.getByRole('button', { name: 'Оплатить' }))
    expect((screen.getByRole('button', { name: /Создаём платёж/ }) as HTMLButtonElement).disabled).toBe(true)

    const ev = new Event('pageshow') as PageTransitionEvent
    Object.defineProperty(ev, 'persisted', { value: true })
    window.dispatchEvent(ev)

    await waitFor(() => {
      expect((screen.getByRole('button', { name: 'Оплатить' }) as HTMLButtonElement).disabled).toBe(false)
    })
    resolvePay({ confirmation_url: 'https://yookassa.test/late' })
  })

  it('ревью UX: мобильная раскладка, тач-цели h-10 / min-w-10 и safe-area отступ сверху', () => {
    const { container } = render(<MemoryRouter><GracePeriodBanner /></MemoryRouter>)
    const banner = container.querySelector('.sticky') as HTMLElement
    expect(banner.className).toContain('safe-area-inset-top')
    expect(screen.getByRole('button', { name: 'Оплатить' }).className).toContain('h-10')
    expect(screen.getByRole('button', { name: 'Скрыть' }).className).toContain('min-w-10')
  })
})
