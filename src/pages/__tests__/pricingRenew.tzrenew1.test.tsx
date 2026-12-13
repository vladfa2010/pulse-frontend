/**
 * =============================================================================
 * PULSE — ТЗ RENEW-1: продление тарифа на /pricing (грейс и после грейса)
 * =============================================================================
 *
 * Прогон: npx vitest run src/pages/__tests__/pricingRenew.tzrenew1.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import Pricing from '@/pages/Pricing'

const { getMock, postMock, authState, scrollMock, refreshMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
  authState: { user: null as any, isLoggedIn: false },
  scrollMock: vi.fn(),
  refreshMock: vi.fn(async () => {}),
}))

vi.mock('@/lib/api', () => ({
  API_BASE: 'https://test',
  api: { get: getMock, post: postMock },
}))
vi.mock('@/lib/analytics', () => ({ logAnalyticsEvent: vi.fn() }))
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => ({
    user: authState.user,
    isLoggedIn: authState.isLoggedIn,
    refreshUser: refreshMock,
  }),
}))
vi.mock('@/contexts/AuthModalContext', () => ({
  useAuthModal: () => ({ open: vi.fn() }),
}))

const PLANS = [
  { id: 'free', name: 'Free', price: 0, billingFrequency: 'monthly', yearlyDiscount: 0, tagLimit: 3, planLevel: 0, features: {}, isActive: true, isPopular: false, displayOrder: 1 },
  { id: 'base', name: 'Base', price: 100, billingFrequency: 'monthly', yearlyDiscount: 20, tagLimit: 10, planLevel: 1, features: {}, isActive: true, isPopular: false, displayOrder: 2 },
  { id: 'premium', name: 'Premium', price: 990, billingFrequency: 'monthly', yearlyDiscount: 20, tagLimit: 25, planLevel: 2, features: {}, isActive: true, isPopular: true, displayOrder: 3 },
  { id: 'club', name: 'Club', price: 2500, billingFrequency: 'monthly', yearlyDiscount: 20, tagLimit: -1, planLevel: 3, features: {}, isActive: true, isPopular: false, displayOrder: 4 },
]

function makeUser(plan: string, active: boolean, inGracePeriod: boolean, daysLeft: number, expiresAt: string) {
  return {
    id: 'u1', username: 'test', email: 't@t.ru', isVerified: true, isAdmin: false, ai_file_consent: false,
    subscription: { plan, active, expiresAt, autoRenew: false, daysLeft, inGracePeriod, scheduledDowngrade: null },
  }
}

function setupApi() {
  getMock.mockImplementation(async (url: string) => {
    if (url === '/plans') return { plans: PLANS }
    if (url === '/features') return { features: [{ id: 'f1', label: 'Фича 1' }] }
    return {}
  })
  postMock.mockImplementation(async (url: string) => {
    if (url === '/payment/create') return { confirmation_url: 'https://yookassa.test/pay', payment: { amount: 990 } }
    return {}
  })
}

describe('Pricing — RENEW-1 (продление тарифа)', () => {
  let hrefs: string[]
  beforeEach(() => {
    vi.clearAllMocks()
    hrefs = []
    setupApi()
    Element.prototype.scrollIntoView = scrollMock
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: {
        ...window.location,
        set href(v: string) { hrefs.push(v) },
        get href() { return 'https://test/pricing' },
      },
    })
  })
  afterEach(() => cleanup())

  it('юзер в грейсе: своя карточка с бейджем и активной «Продлить 990 ₽», auto-select premium, автоскролл, оплата с isUpgrade=false', async () => {
    authState.isLoggedIn = true
    authState.user = makeUser('premium', true, true, 2, '2026-12-11T00:00:00Z')
    render(<MemoryRouter><Pricing /></MemoryRouter>)

    const renewBtn = await screen.findByRole('button', { name: /Продлить 990 ₽/ })
    expect((renewBtn as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getAllByText('Ваш тариф')).toHaveLength(1)
    expect(screen.getByText(/⚠️ Грейс-период: осталось 2 дн\./)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Снизить до Free' })).toBeTruthy()
    // NIT-1: подсказка о полной цене — только на карточке апгрейда (Club)
    expect(screen.getByRole('button', { name: 'Тариф Club' }).textContent).toContain('В грейсе новый тариф оформляется по полной цене')
    expect(screen.getByRole('button', { name: 'Тариф Premium' }).textContent).not.toContain('В грейсе новый тариф оформляется по полной цене')
    expect(screen.getByRole('button', { name: 'Тариф Free' }).textContent).not.toContain('В грейсе новый тариф оформляется по полной цене')

    // Промокод активен для авто-выбранного premium
    expect((screen.getByPlaceholderText('Введите код') as HTMLInputElement).disabled).toBe(false)
    await waitFor(() => expect(scrollMock).toHaveBeenCalledWith({ block: 'center', behavior: 'smooth' }))

    fireEvent.click(renewBtn)
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/payment/create', {
        planId: 'premium', billingCycle: 'monthly', isUpgrade: false,
      })
      expect(hrefs).toContain('https://yookassa.test/pay')
    })
  })

  it('после грейса: free БЕЗ бейджа «Ваш тариф», своя платная — бейдж + «Продлить» + «Подписка истекла», auto-select premium', async () => {
    authState.isLoggedIn = true
    authState.user = makeUser('premium', false, false, 0, '2026-12-08T00:00:00Z')
    render(<MemoryRouter><Pricing /></MemoryRouter>)

    const renewBtn = await screen.findByRole('button', { name: /Продлить 990 ₽/ })
    expect((renewBtn as HTMLButtonElement).disabled).toBe(false)
    expect(screen.getAllByText('Ваш тариф')).toHaveLength(1)
    expect(screen.getByText('Подписка истекла. Продлите тариф, чтобы восстановить доступ.')).toBeTruthy()
    expect(screen.queryByText(/Действует до/)).toBeNull()
    expect(screen.getByRole('button', { name: 'Снизить до Free' })).toBeTruthy()
    expect((screen.getByPlaceholderText('Введите код') as HTMLInputElement).disabled).toBe(false)
    await waitFor(() => expect(scrollMock).toHaveBeenCalled())

    fireEvent.click(renewBtn)
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/payment/create', expect.objectContaining({ planId: 'premium', isUpgrade: false }))
    })
  })

  it('активная подписка без грейса: поведение прежнее — disabled «✓ Ваш текущий тариф», без автоскролла', async () => {
    authState.isLoggedIn = true
    authState.user = makeUser('premium', true, false, 12, '2026-12-25T00:00:00Z')
    render(<MemoryRouter><Pricing /></MemoryRouter>)

    const currentBtn = await screen.findByRole('button', { name: '✓ Ваш текущий тариф' })
    expect((currentBtn as HTMLButtonElement).disabled).toBe(true)
    expect(screen.getByRole('button', { name: 'Снизить до Base' })).toBeTruthy()
    expect(screen.getByRole('button', { name: /Перейти на Club/ })).toBeTruthy()
    expect(screen.getByText(/Действует до 25\.12\.2026/)).toBeTruthy()
    expect(screen.queryByText('В грейсе новый тариф оформляется по полной цене')).toBeNull()
    expect(scrollMock).not.toHaveBeenCalled()

    fireEvent.click(currentBtn)
    expect(postMock).not.toHaveBeenCalledWith('/payment/create', expect.anything())
  })

  it('гость: «Оплатить» на платных тарифах, без автоскролла', async () => {
    authState.isLoggedIn = false
    authState.user = null
    render(<MemoryRouter><Pricing /></MemoryRouter>)

    const payBtns = await screen.findAllByRole('button', { name: /Оплатить/ })
    expect(payBtns.length).toBeGreaterThanOrEqual(3)
    expect(scrollMock).not.toHaveBeenCalled()
  })

  it('ревью MAJOR-1: после грейса клик «Снизить до Free» вызывает /user/downgrade (не глотается ранним выходом)', async () => {
    authState.isLoggedIn = true
    authState.user = makeUser('premium', false, false, 0, '2026-12-08T00:00:00Z')
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    postMock.mockImplementation(async (url: string) => {
      if (url === '/user/downgrade') return { mode: 'immediate' }
      return {}
    })
    render(<MemoryRouter><Pricing /></MemoryRouter>)

    const freeBtn = await screen.findByRole('button', { name: 'Снизить до Free' })
    fireEvent.click(freeBtn)
    await waitFor(() => {
      expect(confirmSpy).toHaveBeenCalled()
      expect(postMock).toHaveBeenCalledWith('/user/downgrade', { targetPlan: 'free' })
      expect(refreshMock).toHaveBeenCalled()
    })
    confirmSpy.mockRestore()
  })

  it('ревью MAJOR-2: legacy-тариф из /user/my-plan (camelCase) корректно маппит planLevel/tagLimit и даёт «Продлить» + даунгрейды', async () => {
    authState.isLoggedIn = true
    authState.user = makeUser('legacy_gold', true, true, 3, '2026-12-11T00:00:00Z')
    getMock.mockImplementation(async (url: string) => {
      if (url === '/plans') return { plans: PLANS }
      if (url === '/features') return { features: [] }
      if (url === '/user/my-plan') {
        return {
          plan: {
            id: 'legacy_gold', name: 'Gold', price: 500, billingFrequency: 'monthly',
            yearlyDiscount: 10, tagLimit: 10, planLevel: 4, isActive: true, features: {},
          },
        }
      }
      return {}
    })
    render(<MemoryRouter><Pricing /></MemoryRouter>)

    const renewBtn = await screen.findByRole('button', { name: /Продлить 500 ₽/ })
    const goldCard = screen.getByRole('button', { name: 'Тариф Gold' })
    expect(goldCard.textContent).toContain('До 10 тегов')
    expect(goldCard.textContent).not.toContain('Безлимит тегов')
    for (const name of ['Снизить до Free', 'Снизить до Base', 'Снизить до Premium', 'Снизить до Club']) {
      expect(screen.getByRole('button', { name })).toBeTruthy()
    }
    expect(screen.getByText(/Оплаченный период до 11\.12\.2026/)).toBeTruthy()

    fireEvent.click(renewBtn)
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/payment/create', {
        planId: 'legacy_gold', billingCycle: 'monthly', isUpgrade: false,
      })
    })
  })

  it('ревью UX: карточки доступны с клавиатуры (role/tabIndex/focusable, Enter выбирает карточку под промокод)', async () => {
    authState.isLoggedIn = true
    authState.user = makeUser('premium', false, false, 0, '2026-12-08T00:00:00Z')
    render(<MemoryRouter><Pricing /></MemoryRouter>)

    await screen.findByRole('button', { name: /Продлить 990 ₽/ })
    const baseCard = screen.getByRole('button', { name: 'Тариф Base' })
    expect(baseCard.getAttribute('tabindex')).toBe('0')
    expect(baseCard.className).toContain('focusable')
    expect(baseCard.getAttribute('aria-pressed')).toBe('false')

    fireEvent.keyDown(baseCard, { key: 'Enter' })
    await waitFor(() => expect(baseCard.getAttribute('aria-pressed')).toBe('true'))
    fireEvent.change(screen.getByPlaceholderText('Введите код'), { target: { value: 'SALE20' } })
    expect((screen.getByPlaceholderText('Введите код') as HTMLInputElement).value).toBe('SALE20')
  })
})
