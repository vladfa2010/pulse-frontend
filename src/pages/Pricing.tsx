/**
 * =============================================================================
 * PULSE — Страница тарифов (Pricing) v3
 * =============================================================================
 *
 * Динамические тарифы из /api/plans + фичи из /api/features.
 * Поддержка промокодов и trial-периодов.
 */

import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { useAuth } from '@/hooks/useAuth'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { api } from '@/lib/api'
import { logAnalyticsEvent } from '@/lib/analytics'
import { getEffectivePlanId, isInGrace, isExpiredPaidPlan } from '@/lib/subscription'
import { Check, X, ArrowLeft, Zap, Shield, Crown, Rocket, Loader2, Sparkles, Star, Percent, Gift } from 'lucide-react'

interface Plan {
  id: string
  name: string
  price: number
  billingFrequency: 'weekly' | 'monthly' | 'quarterly' | 'yearly'
  yearlyDiscount: number
  tagLimit: number
  planLevel: number
  features: Record<string, boolean | string | number>
  isActive: boolean
  isPopular: boolean
  comingSoonLabel?: string | null
  displayOrder: number
  legacy?: boolean
}

interface FeatureDef {
  id: string
  label: string
}

interface AppliedPromo {
  code: string
  discount_type: 'percent' | 'trial'
  discount_value: number
  final_price: number
  final_price_yearly?: number
  description?: string
}

const PROMO_REASON_MESSAGES: Record<string, string> = {
  not_found: 'Промокод не найден. Проверьте правильность ввода.',
  inactive: 'Промокод деактивирован.',
  not_started: 'Промокод ещё не действует.',
  expired: 'Срок действия промокода истёк.',
  exhausted: 'Лимит активаций исчерпан.',
  not_applicable: 'Промокод не применим к выбранному тарифу.',
  plan_not_available: 'Выбранный тариф недоступен для промокода.',
}

const WARNING_REASONS = ['not_applicable', 'not_started']

const PLAN_ICONS: Record<string, React.ReactNode> = {
  free: <Shield size={20} className="text-text-secondary" />,
  base: <Zap size={20} className="text-emerald-400" />,
  premium: <Sparkles size={20} className="text-[#00D4FF]" />,
  club: <Crown size={20} className="text-amber-400" />,
  pro: <Rocket size={20} className="text-purple-400" />,
}

function formatPrice(n: number): string {
  if (!isFinite(n)) return '0'
  return Math.round(n).toLocaleString('ru-RU')
}

function formatDateOnly(iso: string | null | undefined): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (isNaN(d.getTime())) return ''
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit', year: 'numeric' })
}

function periodLabel(freq: string): string {
  if (freq === 'yearly') return '/год'
  if (freq === 'quarterly') return '/кв'
  if (freq === 'weekly') return '/нед'
  return '/мес'
}

function computedYearlyPrice(plan: Plan): number {
  if (plan.billingFrequency !== 'monthly' || plan.yearlyDiscount <= 0) return plan.price
  return Math.round(plan.price * 12 * (1 - plan.yearlyDiscount / 100))
}

export default function Pricing() {
  const { isLoggedIn, user, refreshUser } = useAuth()
  const { open: openAuthModal } = useAuthModal()
  const navigate = useNavigate()

  const [billing, setBilling] = useState<'monthly' | 'yearly'>('monthly')
  const [plans, setPlans] = useState<Plan[]>([])
  const [featureDefs, setFeatureDefs] = useState<FeatureDef[]>([])
  const [loading, setLoading] = useState(true)
  const [payingPlan, setPayingPlan] = useState<string | null>(null)

  const [selectedPlanId, setSelectedPlanId] = useState<string | null>(null)
  const [promoInput, setPromoInput] = useState('')
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromo | null>(null)
  const [promoError, setPromoError] = useState<string | null>(null)
  const [promoErrorReason, setPromoErrorReason] = useState<string | null>(null)
  const [promoLoading, setPromoLoading] = useState(false)

  // AUDIT 2026-10-13: возврат со страницы ЮKassa кнопкой «назад» восстанавливает
  // страницу из bfcache с payingPlan в памяти → кнопка вечно «Создание платежа…».
  // Сбрасываем при восстановлении страницы.
  useEffect(() => {
    const onPageShow = (e: PageTransitionEvent) => {
      if (e.persisted) setPayingPlan(null)
    }
    window.addEventListener('pageshow', onPageShow)
    return () => window.removeEventListener('pageshow', onPageShow)
  }, [])

  useEffect(() => {
    Promise.all([
      api.get('/plans'),
      api.get('/features'),
    ])
      .then(([plansData, featuresData]) => {
        const list: Plan[] = (plansData.plans || []).sort((a: Plan, b: Plan) => a.displayOrder - b.displayOrder)
        setPlans(list)
        setFeatureDefs(featuresData.features || [])
      })
      .catch(() => {
        setPlans([])
        setFeatureDefs([])
      })
      .finally(() => setLoading(false))
  }, [])

  // Log page view for authenticated users
  useEffect(() => {
    if (!isLoggedIn) return
    api.post('/events/page-view', { page: 'plans' }).catch(() => {})
  }, [isLoggedIn])

  const effectivePlanId = getEffectivePlanId(user)
  // RENEW-1: в грейсе и после грейса тариф из БД сохраняется — его и продлеваем
  const rawPlanId = user?.subscription?.plan
  const renewState = (isInGrace(user) || isExpiredPaidPlan(user)) && !!rawPlanId && rawPlanId !== 'free'
  const badgePlanId = renewState ? rawPlanId : effectivePlanId
  const currentIsActive = user?.subscription?.active ?? false
  const daysLeft = user?.subscription?.daysLeft ?? 0
  const cardRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const didAutoScrollRef = useRef(false)
  const myPlanRequestedForRef = useRef<string | null>(null)
  const [cancellingDowngrade, setCancellingDowngrade] = useState(false)

  // Load current plan if missing from public catalog
  useEffect(() => {
    if (!isLoggedIn || loading || plans.length === 0) return
    if (plans.find(p => p.id === badgePlanId)) return
    // Одна попытка на badgePlanId — не долбим /user/my-plan при гонке с кроном (RENEW-1 ревью NIT-1)
    if (myPlanRequestedForRef.current === badgePlanId) return
    myPlanRequestedForRef.current = badgePlanId
    api.get('/user/my-plan')
      .then(data => {
        const mp = data.plan
        if (!mp) return
        // Бэкенд /user/my-plan отдаёт camelCase (user.ts) — читаем его с fallback на snake_case
        const legacy: Plan = {
          id: mp.id,
          name: mp.name,
          price: mp.price ?? mp.price_monthly ?? 0,
          billingFrequency: mp.billingFrequency ?? mp.billing_frequency ?? 'monthly',
          yearlyDiscount: mp.yearlyDiscount ?? mp.yearly_discount ?? 0,
          tagLimit: mp.tagLimit ?? mp.tag_limit ?? -1,
          planLevel: mp.planLevel ?? mp.plan_level ?? 0,
          features: mp.features || {},
          isActive: mp.isActive ?? mp.is_active ?? true,
          isPopular: false,
          comingSoonLabel: null,
          displayOrder: 999,
          legacy: true,
        }
        setPlans(prev => prev.some(p => p.id === legacy.id) ? prev : [...prev, legacy].sort((a, b) => a.displayOrder - b.displayOrder))
      })
      .catch(() => {})
  }, [isLoggedIn, loading, plans, badgePlanId])

  // TZ_AUTO_SELECT_PLAN2 (+ RENEW-1): auto-select current plan so promo field is active
  useEffect(() => {
    if (isLoggedIn && !selectedPlanId) {
      setSelectedPlanId(renewState ? badgePlanId : effectivePlanId)
    }
  }, [isLoggedIn, effectivePlanId, renewState, badgePlanId, selectedPlanId])

  // RENEW-1 §2.5: автоскролл к своей карточке только в renewState и только один раз
  useEffect(() => {
    if (loading || !renewState || !badgePlanId || didAutoScrollRef.current) return
    const el = cardRefs.current[badgePlanId]
    if (!el) return
    didAutoScrollRef.current = true
    el.scrollIntoView({ block: 'center', behavior: 'smooth' })
  }, [loading, renewState, badgePlanId, plans])

  const currentPlan = plans.find(p => p.id === badgePlanId)
  const currentPlanLevel = currentPlan?.planLevel ?? 0

  const selectedPlan = plans.find(p => p.id === selectedPlanId)
  const isUpgradeTarget = !!selectedPlan && effectivePlanId !== 'free' && currentIsActive && selectedPlan.planLevel > currentPlanLevel

  // Clear applied promo when selecting an upgrade target
  useEffect(() => {
    if (isUpgradeTarget && appliedPromo) {
      setAppliedPromo(null)
      setPromoError('Промокоды не применяются при апгрейде')
      setPromoErrorReason('warning')
    }
  }, [isUpgradeTarget, appliedPromo])

  const handleSelectPlan = (plan: Plan) => {
    setSelectedPlanId(plan.id)
    setPromoError(null)
    setPromoErrorReason(null)
    // clear promo when switching target plan
    if (appliedPromo && selectedPlanId && selectedPlanId !== plan.id) {
      setAppliedPromo(null)
    }
  }

  const handleValidatePromo = async () => {
    if (!selectedPlanId) {
      setPromoError('Выберите тариф')
      setPromoErrorReason(null)
      return
    }
    const code = promoInput.trim()
    if (!code) return
    setPromoLoading(true)
    setPromoError(null)
    setPromoErrorReason(null)
    try {
      const data = await api.get(`/promo/validate?code=${encodeURIComponent(code)}&planId=${encodeURIComponent(selectedPlanId)}`)
      if (data.valid) {
        setAppliedPromo(data)
      } else {
        setAppliedPromo(null)
        let message = PROMO_REASON_MESSAGES[data.reason] || 'Промокод не действителен'
        if (data.reason === 'not_started' && data.starts_at) {
          const date = new Date(data.starts_at).toLocaleDateString('ru-RU')
          message = `Промокод ещё не действует. Начало: ${date}.`
        }
        setPromoError(message)
        setPromoErrorReason(data.reason || null)
      }
    } catch (err: any) {
      setAppliedPromo(null)
      setPromoError(err.message || 'Ошибка проверки промокода')
      setPromoErrorReason(null)
    } finally {
      setPromoLoading(false)
    }
  }

  const handleAction = async (plan: Plan) => {
    if (payingPlan) return
    if (selectedPlanId !== plan.id) {
      setPromoError(null)
      setPromoErrorReason(null)
    }
    setSelectedPlanId(plan.id)
    if (!isLoggedIn) {
      openAuthModal()
      return
    }

    // RENEW-1 §2.2 + ревью MAJOR-1: продление своего тарифа и даунгрейд (в т.ч. «Снизить до Free» после грейса) не блокируем
    const isRenew = renewState && plan.id === rawPlanId
    const isDowngrade = plan.planLevel < currentPlanLevel
    if (plan.id === effectivePlanId && !isRenew && !isDowngrade) return

    // Downgrade → schedule or immediate, depending on subscription state
    if (isDowngrade) {
      const inGrace = isInGrace(user)
      const expiredPaid = isExpiredPaidPlan(user)
      let message =
        `Текущий тариф продолжит работать до окончания оплаченного периода. ` +
        `После этого тариф снизится до ${plan.name}, а теги сверх лимита будут заморожены. Продолжить?`
      if (inGrace) {
        message =
          `Оплаченный период завершён. Тариф снизится до ${plan.name} сейчас, ` +
          `теги сверх лимита будут заморожены. Продолжить?`
      } else if (expiredPaid) {
        message =
          `Подписка уже истекла. Тариф снизится до ${plan.name} сейчас, ` +
          `теги сверх лимита будут заморожены. Продолжить?`
      }
      const confirmed = window.confirm(message)
      if (!confirmed) return
      try {
        const data = await api.post('/user/downgrade', { targetPlan: plan.id })
        if (data.mode === 'immediate') {
          // DEFSUB-14: сразу обновляем пользователя, не перезагружаем страницу
          await refreshUser()
        } else {
          // DEFSUB-7: scheduled — показываем плашку через обновлённый user
          await refreshUser()
        }
      } catch {
        alert('Ошибка при планировании понижения тарифа')
      }
      return
    }

    // Upgrade / purchase
    setPayingPlan(plan.id)
    try {
      // RENEW-1 §2.2: продление — покупка своего тарифа без апгрейд-скидки (isUpgrade=false)
      const isUpgrade = !isRenew && effectivePlanId !== 'free' && currentIsActive
      const billingCycle = plan.billingFrequency === 'monthly' ? billing : plan.billingFrequency
      const body: any = {
        planId: plan.id,
        billingCycle,
        isUpgrade,
      }
      if (appliedPromo && selectedPlanId === plan.id) {
        body.promoCode = appliedPromo.code
      }
      const payment = await api.post('/payment/create', body)

      if (payment.activated) {
        navigate('/profile')
        return
      }

      if (payment.confirmation_url) {
        logAnalyticsEvent('begin_checkout', {
          currency: 'RUB',
          value: payment.payment?.amount || 0,
          subscription: billingCycle,
        })
        setPayingPlan(null)
        window.location.href = payment.confirmation_url
      } else {
        throw new Error('No confirmation URL')
      }
    } catch {
      alert('Ошибка создания платежа. Попробуйте позже.')
      setPayingPlan(null)
    }
  }

  const displayPrice = (plan: Plan): { price: number; period: string; basePrice?: number; isYearlyComputed: boolean } => {
    const isYearlyComputed = billing === 'yearly' && plan.billingFrequency === 'monthly' && plan.yearlyDiscount > 0
    if (isYearlyComputed) {
      return { price: computedYearlyPrice(plan), period: '/год', basePrice: plan.price * 12, isYearlyComputed: true }
    }
    return { price: plan.price, period: periodLabel(plan.billingFrequency), isYearlyComputed: false }
  }

  const buttonState = (plan: Plan): { text: string; disabled: boolean; showPrice?: boolean } => {
    if (plan.comingSoonLabel) return { text: plan.comingSoonLabel, disabled: true }
    // RENEW-1: своей карточке в грейсе/после грейса — «Продлить», а не disabled-бейдж
    if (renewState && plan.id === rawPlanId) return { text: 'Продлить', disabled: false, showPrice: true }
    // В renewState после грейса effective='free' — free не «текущий», а доступен для даунгрейда (§2.1)
    if (!renewState && plan.id === effectivePlanId) return { text: '✓ Ваш текущий тариф', disabled: true }

    if (plan.planLevel < currentPlanLevel) {
      return { text: `Снизить до ${plan.name}`, disabled: false }
    }

    if (effectivePlanId !== 'free' && currentIsActive && daysLeft > 0) {
      return { text: `Перейти на ${plan.name}`, disabled: false, showPrice: true }
    }

    return { text: 'Оплатить', disabled: false, showPrice: true }
  }

  const activeFeatureDefs = featureDefs

  if (loading) {
    return (
      <div className="min-h-screen bg-[#060606] text-white flex items-center justify-center">
        <Loader2 size={32} className="animate-spin text-[#00D4FF]" />
      </div>
    )
  }

  return (
    <div className="min-h-screen bg-[#060606] text-white">
      <div className="max-w-6xl mx-auto px-4 py-8">
        <div className="flex items-center gap-4 mb-8">
          <Link to="/" className="focusable flex items-center gap-2 text-text-secondary hover:text-white transition-colors">
            <ArrowLeft size={20} />
            <span>Назад</span>
          </Link>
          <h1 className="text-2xl font-bold">Тарифы</h1>
        </div>

        <div className="flex flex-col items-center gap-4 mb-8">
          <div className="inline-flex rounded-xl bg-[#161616] border border-[#222222] p-1">
            <button
              type="button"
              aria-pressed={billing === 'monthly'}
              onClick={() => setBilling('monthly')}
              className="focusable px-5 py-2 rounded-lg text-sm font-medium transition-all"
              style={{
                backgroundColor: billing === 'monthly' ? '#222222' : 'transparent',
                color: billing === 'monthly' ? '#fff' : '#6B7280',
              }}
            >
              Ежемесячно
            </button>
            <button
              type="button"
              aria-pressed={billing === 'yearly'}
              onClick={() => setBilling('yearly')}
              className="focusable px-5 py-2 rounded-lg text-sm font-medium transition-all"
              style={{
                backgroundColor: billing === 'yearly' ? '#222222' : 'transparent',
                color: billing === 'yearly' ? '#fff' : '#6B7280',
              }}
            >
              Ежегодно {selectedPlan?.yearlyDiscount ? <span className="text-emerald-400">-{selectedPlan.yearlyDiscount}%</span> : <span className="text-emerald-400">-20%</span>}
            </button>
          </div>

          {/* Promo code input */}
          <div className="w-full max-w-md rounded-xl border p-4" style={{ backgroundColor: '#111111', borderColor: '#222222' }}>
            <div className="flex items-center gap-2 mb-2">
              {appliedPromo?.discount_type === 'trial' ? <Gift size={16} className="text-[#60A5FA]" /> : <Percent size={16} className="text-[#34D399]" />}
              <span className="text-sm font-medium" style={{ color: '#D1D5DB' }}>Промокод</span>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                value={promoInput}
                onChange={e => { setPromoInput(e.target.value.toUpperCase()); setPromoError(null); setPromoErrorReason(null) }}
                onKeyDown={e => { if (e.key === 'Enter') handleValidatePromo() }}
                disabled={!selectedPlanId || isUpgradeTarget || promoLoading}
                placeholder={isUpgradeTarget ? 'Недоступно при апгрейде' : selectedPlanId ? 'Введите код' : 'Выберите тариф'}
                className="focusable flex-1 min-w-0 px-4 py-2 rounded-lg text-sm border focus:outline-none focus:border-[#444444] disabled:opacity-50"
                style={{ backgroundColor: '#0A0A0A', borderColor: '#222222', color: '#FFFFFF' }}
              />
              <button
                type="button"
                onClick={handleValidatePromo}
                disabled={!selectedPlanId || isUpgradeTarget || promoLoading || !promoInput.trim()}
                className="focusable px-4 py-2 rounded-lg text-sm font-medium transition-all hover:opacity-90 disabled:opacity-50"
                style={{ backgroundColor: '#2563EB', color: '#FFFFFF' }}
              >
                {promoLoading ? <Loader2 size={14} className="animate-spin" /> : 'Применить'}
              </button>
            </div>
            {promoError && <p className="text-xs mt-2" style={{ color: (promoErrorReason && WARNING_REASONS.includes(promoErrorReason)) || promoErrorReason === 'warning' ? '#FBBF24' : '#EF4444' }}>{promoError}</p>}
            {isUpgradeTarget && <p className="text-xs mt-2" style={{ color: '#9CA3AF' }}>Промокоды не применяются при апгрейде на более высокий тариф.</p>}
            {appliedPromo && selectedPlan && (
              <div className="mt-3 p-2 rounded-lg border flex items-center justify-between" style={{ backgroundColor: '#0A0A0A', borderColor: appliedPromo.discount_type === 'trial' ? '#2563EB44' : '#10B98144' }}>
                <div>
                  <span className="text-xs px-2 py-0.5 rounded-full" style={{ backgroundColor: appliedPromo.discount_type === 'trial' ? '#2563EB22' : '#10B98122', color: appliedPromo.discount_type === 'trial' ? '#60A5FA' : '#34D399' }}>
                    {appliedPromo.code}
                  </span>
                  <p className="text-xs mt-1" style={{ color: '#34D399' }}>
                    {appliedPromo.discount_type === 'trial'
                      ? `${appliedPromo.discount_value} дней бесплатно! Списание 1 ₽ для проверки карты — вернём сразу.`
                      : `Скидка ${appliedPromo.discount_value}% применена! Цена: ${formatPrice(billing === 'yearly' && appliedPromo.final_price_yearly ? appliedPromo.final_price_yearly : appliedPromo.final_price)} ₽`}
                  </p>
                </div>
                <button type="button" aria-label="Снять промокод" onClick={() => { setAppliedPromo(null); setPromoInput(''); setPromoErrorReason(null) }} className="focusable p-1 rounded hover:bg-[#222222]" style={{ color: '#6B7280' }}><X size={14} /></button>
              </div>
            )}
          </div>
        </div>

        {/* ТЗ-166: flex-wrap + justify-center — сетка центрируется при любом
            числе планов (3/4/5), пустые колонки grid уходят в прошлое. */}
        <div className="flex flex-wrap justify-center gap-4">
          {plans.map((plan) => {
            const state = buttonState(plan)
            const isCurrent = plan.id === badgePlanId
            const isComingSoon = !!plan.comingSoonLabel
            const isRenew = renewState && plan.id === rawPlanId && !isComingSoon
            const isCurrentDisabled = isCurrent && state.disabled
            const isSelected = selectedPlanId === plan.id
            const { price, period, basePrice } = displayPrice(plan)

            const promo = (appliedPromo && isSelected) ? appliedPromo : null
            const finalPrice = promo
              ? (billing === 'yearly' && promo.final_price_yearly ? promo.final_price_yearly : promo.final_price)
              : price

            return (
              <div
                key={plan.id}
                ref={(el) => { cardRefs.current[plan.id] = el }}
                role="button"
                tabIndex={0}
                aria-pressed={isSelected}
                aria-label={`Тариф ${plan.name}`}
                onClick={() => handleSelectPlan(plan)}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault()
                    e.stopPropagation()
                    handleSelectPlan(plan)
                  }
                }}
                className={`focusable relative rounded-2xl border p-5 flex flex-col cursor-pointer transition-all w-full sm:w-[calc(50%-0.5rem)] lg:w-[calc(20%-0.7rem)] max-w-[270px] ${isComingSoon ? 'opacity-60' : ''} ${isSelected ? (isCurrent ? 'ring-2 ring-[#34D399]' : 'ring-2 ring-[#00D4FF]') : ''}`}
                style={{
                  borderColor: isCurrent ? '#34D399' : plan.isPopular ? 'rgba(0, 212, 255, 0.3)' : '#222222',
                  background: isCurrent
                    ? 'linear-gradient(135deg, rgba(52, 211, 153, 0.06) 0%, rgba(52, 211, 153, 0.03) 100%)'
                    : plan.isPopular
                      ? 'linear-gradient(135deg, rgba(0, 212, 255, 0.06) 0%, rgba(0, 153, 204, 0.03) 100%)'
                      : 'rgba(255,255,255,0.02)',
                }}
              >
                {isCurrent && !isComingSoon && (
                  <div className="absolute -top-3 right-4 px-3 py-1 rounded-full text-xs font-semibold" style={{ backgroundColor: '#34D399', color: '#060606' }}>
                    Ваш тариф
                  </div>
                )}
                {!isCurrent && plan.isPopular && !isComingSoon && (
                  <div className="absolute -top-3 right-4 px-3 py-1 rounded-full text-xs font-semibold" style={{ backgroundColor: '#00D4FF', color: '#060606' }}>
                    Популярный
                  </div>
                )}
                {plan.legacy && (
                  <div className="absolute -top-3 left-4 px-3 py-1 rounded-full text-xs font-semibold" style={{ backgroundColor: '#6B7280', color: '#060606' }}>
                    Устаревший
                  </div>
                )}
                <div className="flex items-center gap-2 mb-2">
                  {PLAN_ICONS[plan.id] || <Star size={20} className="text-[#FBBF24]" />}
                  <h2 className="text-lg font-bold">{plan.name}</h2>
                </div>
                <p className="text-text-muted text-xs mb-4 h-8">
                  {plan.tagLimit < 0 ? 'Безлимит тегов' : `До ${plan.tagLimit} тегов`}
                </p>
                <div className="text-2xl font-bold mb-4">
                  {price === 0 ? (
                    <>0 <span className="text-sm text-text-muted">₽</span></>
                  ) : (
                    <>
                      {promo && finalPrice !== price ? (
                        <>
                          <span className="text-lg line-through text-text-muted mr-2">{formatPrice(basePrice ?? price)} ₽</span>
                          {formatPrice(finalPrice)}
                        </>
                      ) : (
                        formatPrice(price)
                      )}
                      <span className="text-sm text-text-muted">{period}</span>
                    </>
                  )}
                </div>

                {isCurrent && user?.subscription?.expiresAt && !isExpiredPaidPlan(user) && (
                  <p className="text-xs mb-4" style={{ color: isInGrace(user) ? '#FBBF24' : '#34D399' }}>
                    {isInGrace(user) ? 'Оплаченный период до ' : 'Действует до '}{formatDateOnly(user.subscription.expiresAt)}
                  </p>
                )}

                {isCurrent && isInGrace(user) && (
                  <div className="mb-3 p-2 rounded-lg border text-xs" style={{ backgroundColor: '#111111', borderColor: '#F59E0B33', color: '#FBBF24' }}>
                    ⚠️ Грейс-период: осталось {user?.subscription?.daysLeft} дн. Оплатите тариф, чтобы избежать заморозки тегов.
                  </div>
                )}

                {isCurrent && isExpiredPaidPlan(user) && (
                  <div className="mb-3 p-2 rounded-lg border text-xs" style={{ backgroundColor: '#111111', borderColor: '#EF444433', color: '#F87171' }}>
                    Подписка истекла. Продлите тариф, чтобы восстановить доступ.
                  </div>
                )}

                {isCurrent && user?.subscription?.scheduledDowngrade && (
                  <div className="mb-3 p-2 rounded-lg border text-xs flex items-center justify-between" style={{ backgroundColor: '#111111', borderColor: '#F59E0B33', color: '#FBBF24' }}>
                    <span>После окончания периода → {user.subscription.scheduledDowngrade}</span>
                    <button
                      type="button"
                      disabled={cancellingDowngrade}
                      onKeyDown={(e) => e.stopPropagation()}
                      onClick={async (e) => {
                        e.stopPropagation()
                        if (cancellingDowngrade) return
                        setCancellingDowngrade(true)
                        try {
                          await api.post('/user/downgrade/cancel', {})
                          await refreshUser()
                        } catch {
                          alert('Не удалось отменить понижение')
                        } finally {
                          setCancellingDowngrade(false)
                        }
                      }}
                      className="focusable ml-2 underline hover:text-white disabled:opacity-50"
                    >
                      {cancellingDowngrade ? 'Отменяю…' : 'Отменить'}
                    </button>
                  </div>
                )}

                {promo && promo.discount_type === 'trial' && (
                  <div className="mb-3 p-2 rounded-lg border text-xs" style={{ backgroundColor: '#2563EB11', borderColor: '#2563EB33', color: '#60A5FA' }}>
                    <Gift size={12} className="inline mr-1" />
                    {promo.discount_value} дней бесплатно
                    <p className="mt-1" style={{ color: '#9CA3AF' }}>Списание 1 ₽ для проверки карты — вернём сразу</p>
                  </div>
                )}

                <ul className="space-y-2 mb-6 flex-1">
                  {activeFeatureDefs.map((f) => {
                    const has = plan.features?.[f.id] === true
                    return (
                      <li key={f.id} className={`flex items-start gap-2 text-xs ${has ? 'text-text-secondary' : 'text-text-muted'}`}>
                        {has ? <Check size={14} className="text-emerald-400 flex-shrink-0 mt-0.5" /> : <X size={14} className="flex-shrink-0 mt-0.5" />}
                        <span>{f.label}</span>
                      </li>
                    )
                  })}
                </ul>

                <button
                  type="button"
                  onKeyDown={(e) => e.stopPropagation()}
                  onClick={(e) => { e.stopPropagation(); handleAction(plan) }}
                  disabled={state.disabled || !!payingPlan}
                  className={`focusable flex items-center justify-center w-full h-11 rounded-xl text-sm font-semibold transition-all hover:brightness-115 disabled:opacity-70 ${
                    isCurrentDisabled
                      ? 'border border-[#34D399] text-[#34D399] cursor-default'
                      : payingPlan === plan.id
                        ? 'cursor-wait'
                        : isRenew
                          ? 'text-[#060606] cursor-pointer'
                          : plan.isPopular && !isComingSoon
                            ? 'text-[#060606]'
                            : 'border border-[#222222] text-white hover:bg-[#222222]'
                  }`}
                  style={
                    isCurrentDisabled
                      ? { backgroundColor: 'rgba(52, 211, 153, 0.08)' }
                      : isRenew
                        ? { background: 'linear-gradient(135deg, #34D399, #10B981)' }
                        : isComingSoon || !plan.isPopular
                          ? {}
                          : { background: 'linear-gradient(135deg, #00D4FF, #0099CC)' }
                  }
                >
                  {payingPlan === plan.id && <Loader2 size={16} className="animate-spin mr-2" />}
                  {payingPlan === plan.id
                    ? 'Создание платежа...'
                    : state.showPrice
                      ? (
                        <>
                          {state.text}{' '}
                          {promo && finalPrice < (basePrice ?? price) && (
                            <span className="line-through opacity-60 mr-1">{formatPrice(basePrice ?? price)} ₽</span>
                          )}
                          {formatPrice(finalPrice)} ₽
                        </>
                      )
                      : state.text}
                </button>
                {isInGrace(user) && !isCurrent && !isComingSoon && plan.planLevel > currentPlanLevel && (
                  <p className="text-[11px] mt-2 text-center" style={{ color: '#9CA3AF' }}>
                    В грейсе новый тариф оформляется по полной цене
                  </p>
                )}
              </div>
            )
          })}
        </div>
      </div>
    </div>
  )
}
