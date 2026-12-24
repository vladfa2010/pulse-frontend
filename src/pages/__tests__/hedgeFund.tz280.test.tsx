/**
 * =============================================================================
 * PULSE — ТЗ-280: страница «ИИ хедж-фонд» (гейт + редирект на терминал)
 * =============================================================================
 * Прогон: npx vitest run src/pages/__tests__/hedgeFund.tz280.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import fs from 'fs'
import path from 'path'
import HedgeFundPage from '@/pages/HedgeFundPage'

const { authState, openMock } = vi.hoisted(() => ({
  authState: { current: { isLoggedIn: false, isLoading: false, user: null as any } },
  openMock: vi.fn(),
}))

vi.mock('@/hooks/useAuth', () => ({ useAuth: () => authState.current }))
vi.mock('@/contexts/AuthModalContext', () => ({ useAuthModal: () => ({ open: openMock }) }))
vi.mock('@/components/PremiumPromptModal', () => ({
  default: ({ isOpen, title }: any) => (isOpen ? <div data-testid="paywall">{title}</div> : null),
}))

const TERMINAL_URL = 'https://terminal.pulse.inside-trade.ru'

describe('ТЗ-280: HedgeFundPage — гейт по тарифу', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(import.meta.env as any).VITE_HEDGE_FUND_URL = TERMINAL_URL
  })
  afterEach(() => cleanup())

  it('пункт меню «ИИ хедж-фонд» есть в navLinks Navbar (массив общий с бургером)', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/Navbar.tsx'), 'utf8')
    expect(src).toContain("{ href: '/hedge-fund', label: 'ИИ хедж-фонд' }")
  })

  it('загрузка авторизации → индикатор', () => {
    authState.current = { isLoggedIn: false, isLoading: true, user: null }
    render(<HedgeFundPage />)
    expect(screen.getByText('Загрузка…')).toBeTruthy()
    expect(openMock).not.toHaveBeenCalled()
  })

  it('гость → AuthModal, без открытия терминала', () => {
    authState.current = { isLoggedIn: false, isLoading: false, user: null }
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    render(<HedgeFundPage />)
    expect(openMock).toHaveBeenCalledWith('register')
    expect(openSpy).not.toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('Free → PremiumPromptModal «ИИ хедж-фонд — на Premium и Club», терминал не открывается', () => {
    authState.current = { isLoggedIn: true, isLoading: false, user: { subscription: { active: true, plan: 'free', features: { factcheck: true } } } }
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    render(<HedgeFundPage />)
    const paywall = screen.getByTestId('paywall')
    expect(paywall.textContent).toContain('ИИ хедж-фонд')
    expect(paywall.textContent).toContain('Premium')
    expect(openSpy).not.toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('Premium/Club без VITE_HEDGE_FUND_URL → «Блок скоро откроется», window.open не вызывается', () => {
    ;(import.meta.env as any).VITE_HEDGE_FUND_URL = ''
    authState.current = { isLoggedIn: true, isLoading: false, user: { subscription: { active: true, plan: 'premium', features: { ai_fund: true } } } }
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    render(<HedgeFundPage />)
    expect(screen.getByText('Блок скоро откроется.')).toBeTruthy()
    expect(openSpy).not.toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('Premium/Club с env → терминал открывается в новой вкладке + кнопка повторного открытия', () => {
    authState.current = { isLoggedIn: true, isLoading: false, user: { subscription: { active: true, plan: 'premium', features: { ai_fund: true } } } }
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    render(<HedgeFundPage />)
    expect(openSpy).toHaveBeenCalledWith(TERMINAL_URL, '_blank', 'noopener')
    expect(screen.getByText('Терминал открыт в новой вкладке.')).toBeTruthy()
    fireEvent.click(screen.getByText('Открыть терминал'))
    expect(openSpy).toHaveBeenCalledTimes(2)
    openSpy.mockRestore()
  })
})
