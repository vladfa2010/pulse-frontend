/**
 * PULSE — Страница «ИИ хедж-фонд» (ТЗ-280, задачи 7–9; ТЗ-284, задача 4)
 *
 * Гейт: гость → AuthModal (returnUrl сюда); Free/Pro → PremiumPromptModal,
 * после закрытия — постоянная карточка с CTA в тарифы.
 * Premium/Club (ТЗ-284): статус активной сессии, история отчётов терминала
 * (GET /api/hedge-fund/reports), кнопка «Открыть терминал» — SSO: запрашиваем
 * короткоживущий launch-токен (GET /api/hedge-fund/launch-token) и открываем
 * терминал с ним (автологин без отдельного пароля). Пустое состояние:
 * «Сессий пока не было — запустите первую в терминале».
 * Стили — по дизайн-аудиту: токены статусов (#34D399/#FBBF24/#EF4444), primary-CTA
 * градиентом как AdviserPage, pill-статус и hover как AdviserPage, fade-in motion.
 */

import { useEffect, useState } from 'react'
import { ExternalLink, Loader2, CircleDashed, CheckCircle2, XCircle, ArrowRight, History, Lock, TrendingUp } from 'lucide-react'
import { motion } from 'framer-motion'
import { useAuth } from '@/hooks/useAuth'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { isFeatureAccessible } from '@/lib/subscription'
import { API_BASE, getToken } from '@/lib/api'
import PremiumPromptModal from '@/components/PremiumPromptModal'

interface HedgeFundReport {
  session_id: string
  status: 'running' | 'completed' | 'failed'
  summary: string
  payload: unknown
  created_at: string
  updated_at: string
}

function getTerminalUrl(): string {
  return ((import.meta.env as any).VITE_HEDGE_FUND_URL as string | undefined) ?? ''
}

async function fetchReports(): Promise<HedgeFundReport[]> {
  const res = await fetch(`${API_BASE}/hedge-fund/reports`, {
    headers: { Authorization: `Bearer ${getToken()}` },
  })
  if (!res.ok) throw new Error(`reports ${res.status}`)
  const data = await res.json()
  return Array.isArray(data.reports) ? data.reports : []
}

async function fetchLaunchUrl(): Promise<string> {
  const res = await fetch(`${API_BASE}/hedge-fund/launch-token`, {
    headers: { Authorization: `Bearer ${getToken()}` },
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.url) throw new Error(data.error || `launch-token ${res.status}`)
  return data.url as string
}

function formatDate(value: string): string {
  const d = new Date(value)
  if (Number.isNaN(d.getTime())) return value
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' })
}

/** Primary-CTA в каноне продукта (эталон — AdviserPage). */
const primaryCtaClass =
  'focusable inline-flex items-center justify-center gap-2 h-11 px-6 rounded-xl text-[13px] font-bold transition-all hover:brightness-115 disabled:opacity-60'
const primaryCtaStyle = { background: 'linear-gradient(135deg, #00D4FF, #0099CC)', color: '#060606' }

export default function HedgeFundPage() {
  const { isLoggedIn, isLoading: isAuthLoading, user } = useAuth()
  const { open: openAuthModal } = useAuthModal()
  const hasAccess = isLoggedIn && isFeatureAccessible(user, 'ai_fund')
  const terminalUrl = getTerminalUrl()
  const [paywallDismissed, setPaywallDismissed] = useState(false)
  const [reports, setReports] = useState<HedgeFundReport[] | null>(null)
  const [launching, setLaunching] = useState(false)
  const [launchError, setLaunchError] = useState('')

  useEffect(() => {
    if (isAuthLoading) return
    if (!isLoggedIn) openAuthModal('login', { returnUrl: '/hedge-fund' })
  }, [isAuthLoading, isLoggedIn, openAuthModal])

  useEffect(() => {
    if (!hasAccess) return
    let cancelled = false
    fetchReports()
      .then((rows) => { if (!cancelled) setReports(rows) })
      .catch(() => { if (!cancelled) setReports([]) })
    return () => { cancelled = true }
  }, [hasAccess])

  const openTerminal = async () => {
    if (!terminalUrl) return
    setLaunching(true)
    setLaunchError('')
    try {
      // ТЗ-284: SSO — url уже содержит launch-токен (автологин в терминале)
      const url = await fetchLaunchUrl()
      window.open(url, '_blank', 'noopener')
    } catch (err: any) {
      setLaunchError(err?.message || 'Не удалось получить доступ к терминалу')
    } finally {
      setLaunching(false)
    }
  }

  const running = reports?.filter((r) => r.status === 'running') ?? []
  const finished = reports?.filter((r) => r.status !== 'running') ?? []

  return (
    <div className="min-h-screen px-4 md:px-6 pt-24 pb-16 max-w-[760px] mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-text-primary mb-1 flex items-center gap-2">
          <TrendingUp size={24} style={{ color: '#00D4FF' }} />
          ИИ хедж-фонд
        </h1>
        <p className="text-sm text-text-muted">
          Терминал автономного фонда: ИИ-агенты исследуют рынок, принимают решения и проходят риск-ревью.
        </p>
      </header>

      {isAuthLoading ? (
        <div className="flex items-center gap-2 text-sm text-text-muted">
          <Loader2 size={16} className="animate-spin" />
          Загрузка…
        </div>
      ) : !isLoggedIn ? (
        <motion.div
          initial={{ opacity: 0, y: 8 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: 'easeOut' }}
          className="rounded-xl border p-6 text-center"
          style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }}
        >
          <p className="text-sm text-text-secondary mb-4">Войдите, чтобы получить доступ к терминалу.</p>
          <button
            onClick={() => openAuthModal('login', { returnUrl: '/hedge-fund' })}
            className={primaryCtaClass}
            style={primaryCtaStyle}
          >
            Войти
            <ArrowRight size={15} />
          </button>
        </motion.div>
      ) : !hasAccess ? (
        paywallDismissed ? (
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="rounded-xl border p-6 text-center"
            style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }}
          >
            <div
              className="mx-auto mb-4 flex items-center justify-center rounded-full"
              style={{ width: 48, height: 48, background: 'rgba(0,212,255,0.1)', border: '1px solid rgba(0,212,255,0.2)' }}
            >
              <Lock size={20} style={{ color: '#00D4FF' }} />
            </div>
            <p className="text-sm text-text-secondary mb-4">
              Терминал «ИИ хедж-фонд» доступен на тарифах Premium и Club.
            </p>
            <a href="/pricing" className={`${primaryCtaClass} w-full sm:w-auto`} style={primaryCtaStyle}>
              Смотреть тарифы
              <ArrowRight size={15} />
            </a>
          </motion.div>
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
        <div className="space-y-6">
          <motion.div
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: 'easeOut' }}
            className="rounded-xl border p-6 text-center"
            style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }}
          >
            <p className="text-sm text-text-secondary mb-4">
              Терминал откроется в новой вкладке — вход произойдёт автоматически.
            </p>
            <button onClick={openTerminal} disabled={launching} className={primaryCtaClass} style={primaryCtaStyle}>
              {launching ? <Loader2 size={15} className="animate-spin" /> : <ExternalLink size={15} />}
              {launching ? 'Открываем…' : 'Открыть терминал'}
            </button>
            {launchError ? <p className="text-xs mt-3" style={{ color: '#FBBF24' }}>{launchError}</p> : null}
          </motion.div>

          {reports === null ? (
            <div className="flex items-center gap-2 text-sm text-text-muted">
              <Loader2 size={16} className="animate-spin" />
              Загрузка истории…
            </div>
          ) : reports.length === 0 ? (
            <div className="text-center py-14">
              <History size={32} className="mx-auto mb-3 text-[#4B5563]" />
              <p className="text-sm text-[#9CA3AF]">Сессий пока не было — запустите первую в терминале.</p>
            </div>
          ) : (
            <motion.section
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.35, ease: 'easeOut', delay: 0.08 }}
            >
              {running.length > 0 ? (
                <div className="mb-4 space-y-2">
                  {running.map((r) => (
                    <div
                      key={r.session_id}
                      className="flex flex-wrap items-center gap-2 rounded-xl border px-4 py-3 text-sm min-w-0"
                      style={{ borderColor: 'rgba(0,212,255,0.25)', background: 'rgba(0,212,255,0.06)', color: '#00D4FF' }}
                    >
                      <CircleDashed size={14} className="animate-spin shrink-0" />
                      <span>Сессия выполняется…</span>
                      <span className="ml-auto text-xs opacity-80">запущена {formatDate(r.created_at)}</span>
                    </div>
                  ))}
                </div>
              ) : null}

              <h2 className="text-sm font-semibold text-text-primary mb-3">История сессий</h2>
              <ul className="space-y-2">
                {finished.map((r) => {
                  const ok = r.status === 'completed'
                  return (
                    <li
                      key={r.session_id}
                      className="rounded-xl border px-4 py-3 transition-colors hover:border-[#2e2e2e]"
                      style={{ borderColor: 'rgba(255,255,255,0.08)', background: 'rgba(255,255,255,0.02)' }}
                    >
                      <div className="flex items-center gap-2 mb-1">
                        {ok ? <CheckCircle2 size={16} style={{ color: '#34D399' }} /> : <XCircle size={16} style={{ color: '#EF4444' }} />}
                        <span
                          className="px-2 py-0.5 rounded-full text-[11px] font-semibold"
                          style={
                            ok
                              ? { backgroundColor: 'rgba(52,211,153,0.08)', color: '#34D399', border: '1px solid rgba(52,211,153,0.2)' }
                              : { backgroundColor: 'rgba(239,68,68,0.08)', color: '#EF4444', border: '1px solid rgba(239,68,68,0.2)' }
                          }
                        >
                          {ok ? 'Завершена' : 'Ошибка'}
                        </span>
                        <span className="text-xs text-text-muted ml-auto">{formatDate(r.updated_at)}</span>
                      </div>
                      {r.summary ? <p className="text-sm text-text-secondary whitespace-pre-wrap">{r.summary}</p> : null}
                    </li>
                  )
                })}
              </ul>
            </motion.section>
          )}
        </div>
      )}
    </div>
  )
}
