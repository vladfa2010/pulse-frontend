/**
 * PULSE — Страница «ИИ хедж-фонд» (ТЗ-280, задачи 7–9)
 *
 * Страница-обёртка без собственного наполнения: гейт + выход на терминал.
 * Гость → AuthModal (returnUrl сюда); Free/Pro → PremiumPromptModal, после
 * закрытия — постоянная карточка с CTA в тарифы; Premium/Club → кнопка
 * «Открыть терминал» (новая вкладка; автопопап из useEffect не делаем —
 * браузеры блокируют нежестовый window.open). env не задан → «скоро откроется».
 */

import { useEffect, useState } from 'react'
import { ExternalLink, Loader2 } from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { isFeatureAccessible } from '@/lib/subscription'
import PremiumPromptModal from '@/components/PremiumPromptModal'

function getTerminalUrl(): string {
  return ((import.meta.env as any).VITE_HEDGE_FUND_URL as string | undefined) ?? ''
}

export default function HedgeFundPage() {
  const { isLoggedIn, isLoading: isAuthLoading, user } = useAuth()
  const { open: openAuthModal } = useAuthModal()
  const hasAccess = isLoggedIn && isFeatureAccessible(user, 'ai_fund')
  const terminalUrl = getTerminalUrl()
  const [paywallDismissed, setPaywallDismissed] = useState(false)

  useEffect(() => {
    if (isAuthLoading) return
    if (!isLoggedIn) openAuthModal('login', { returnUrl: '/hedge-fund' })
  }, [isAuthLoading, isLoggedIn, openAuthModal])

  const openTerminal = () => {
    if (terminalUrl) window.open(terminalUrl, '_blank', 'noopener')
  }

  return (
    <div className="min-h-screen px-4 md:px-6 pt-24 pb-16 max-w-[760px] mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-text-primary mb-1">ИИ хедж-фонд</h1>
        <p className="text-sm text-text-muted">
          Терминал автономного фонда: ИИ-агенты исследуют рынок, принимают решения и проходят риск-ревью.
        </p>
      </header>

      {isAuthLoading ? (
        <div className="flex items-center gap-2 text-sm text-text-muted">
          <Loader2 size={14} className="animate-spin" />
          Загрузка…
        </div>
      ) : !isLoggedIn ? (
        <div className="rounded-xl border p-6 text-center" style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }}>
          <p className="text-sm text-text-secondary mb-4">Войдите, чтобы получить доступ к терминалу.</p>
          <button
            onClick={() => openAuthModal('login', { returnUrl: '/hedge-fund' })}
            className="px-4 py-2 rounded-xl text-sm font-semibold"
            style={{ background: 'rgba(0,212,255,0.12)', color: '#00D4FF', border: '1px solid rgba(0,212,255,0.25)' }}
          >
            Войти
          </button>
        </div>
      ) : !hasAccess ? (
        paywallDismissed ? (
          <div className="rounded-xl border p-6 text-center" style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }}>
            <p className="text-sm text-text-secondary mb-4">
              Терминал «ИИ хедж-фонд» доступен на тарифах Premium и Club.
            </p>
            <a
              href="/pricing"
              className="inline-block px-4 py-2 rounded-xl text-sm font-semibold"
              style={{ background: 'rgba(0,212,255,0.12)', color: '#00D4FF', border: '1px solid rgba(0,212,255,0.25)' }}
            >
              Смотреть тарифы
            </a>
          </div>
        ) : (
          <PremiumPromptModal
            isOpen
            onClose={() => setPaywallDismissed(true)}
            title="ИИ хедж-фонд — на Premium и Club"
            description="Автономный терминал фонда с ИИ-агентами доступен на тарифах Premium и Club."
            cta="Оформить Premium"
            to="/pricing"
          />
        )
      ) : !terminalUrl ? (
        <div className="rounded-xl border p-6 text-center" style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }}>
          <p className="text-sm text-text-secondary">Блок скоро откроется.</p>
        </div>
      ) : (
        <div className="rounded-xl border p-6 text-center" style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }}>
          <p className="text-sm text-text-secondary mb-4">
            Терминал откроется в новой вкладке. Если этого не произошло — нажмите кнопку ниже.
          </p>
          <button
            onClick={openTerminal}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-semibold"
            style={{ background: 'rgba(0,212,255,0.12)', color: '#00D4FF', border: '1px solid rgba(0,212,255,0.25)' }}
          >
            <ExternalLink size={14} />
            Открыть терминал
          </button>
        </div>
      )}
    </div>
  )
}
