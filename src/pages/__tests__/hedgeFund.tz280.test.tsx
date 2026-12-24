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
  default: ({ isOpen, title, onClose }: any) =>
    isOpen ? (
      <div data-testid="paywall">
        <span>{title}</span>
        <button onClick={onClose}>close</button>
      </div>
    ) : null,
}))

const TERMINAL_URL = 'https://terminal.pulse.inside-trade.ru'

describe('ТЗ-280: HedgeFundPage — гейт по тарифу', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    ;(import.meta.env as any).VITE_HEDGE_FUND_URL = TERMINAL_URL
  })
  afterEach(() => cleanup())

  it('пункт меню «Хедж-фонд» есть в navLinks Navbar (массив общий с бургером)', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/components/Navbar.tsx'), 'utf8')
    expect(src).toContain("{ href: '/hedge-fund', label: 'Хедж-фонд' }")
  })

  it('загрузка авторизации → индикатор', () => {
    authState.current = { isLoggedIn: false, isLoading: true, user: null }
    render(<HedgeFundPage />)
    expect(screen.getByText('Загрузка…')).toBeTruthy()
    expect(openMock).not.toHaveBeenCalled()
  })

  it('гость → AuthModal с returnUrl, без открытия терминала', () => {
    authState.current = { isLoggedIn: false, isLoading: false, user: null }
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    render(<HedgeFundPage />)
    expect(openMock).toHaveBeenCalledWith('login', { returnUrl: '/hedge-fund' })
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

  it('Free: закрытие PremiumPromptModal → постоянная карточка с CTA «Смотреть тарифы» (/pricing)', () => {
    authState.current = { isLoggedIn: true, isLoading: false, user: { subscription: { active: true, plan: 'free', features: {} } } }
    const { container } = render(<HedgeFundPage />)
    expect(screen.getByTestId('paywall')).toBeTruthy()
    fireEvent.click(screen.getByText('close'))
    expect(screen.queryByTestId('paywall')).toBeNull()
    const cta = screen.getByText('Смотреть тарифы').closest('a') as HTMLAnchorElement
    expect(cta.getAttribute('href')).toBe('/pricing')
    expect(container.textContent).toContain('Premium и Club')
  })

  it('Premium/Club с env → НЕТ автопопапа (блокировщики); открытие по кнопке «Открыть терминал» (ТЗ-284: SSO launch-токен)', async () => {
    authState.current = { isLoggedIn: true, isLoading: false, user: { subscription: { active: true, plan: 'premium', features: { ai_fund: true } } } }
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const launchUrl = `${TERMINAL_URL}/?launch=sso-jwt`
    const fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({ url: launchUrl, expires_in: 600 }) })
    vi.stubGlobal('fetch', fetchMock)
    render(<HedgeFundPage />)
    expect(openSpy).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Открыть терминал'))
    await vi.waitFor(() => expect(openSpy).toHaveBeenCalledTimes(1))
    expect(openSpy).toHaveBeenCalledWith(launchUrl, '_blank', 'noopener')
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/hedge-fund/launch-token'),
      expect.objectContaining({ headers: expect.objectContaining({ Authorization: expect.stringMatching(/^Bearer /) }) })
    )
    expect(screen.getByText(/Терминал откроется в новой вкладке/)).toBeTruthy()
    openSpy.mockRestore()
    vi.unstubAllGlobals()
  })
})
