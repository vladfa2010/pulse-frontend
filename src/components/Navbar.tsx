import { Link, useLocation } from 'react-router'
import { useEffect, useRef, useState } from 'react'
import { useAuth } from '@/hooks/useAuth'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { LogOut, Lock, Menu, X, Volume2, VolumeX } from 'lucide-react'
import { useSoundToggle } from '@/hooks/useSoundToggle'
import { audioCtx } from '@/lib/sound'
import { pushModal, popModal } from '@/lib/modalStack'
import { safeStorage } from '@/lib/safeStorage'

const navLinks = [
  { href: '/', label: 'Главная' },
  { href: '/radio', label: 'Радио' },
  { href: '/feed', label: 'Лента' },
  // ТЗ-295: лента экспертов (TG-посты брокеров/аналитиков, эпик ТЗ-182 этап 2)
  { href: '/experts', label: 'Эксперты' },
  // ТЗ-284: «Где активность» — публичная страница (гейт только монстров).
  { href: '/market-map', label: 'Где активность' },
  // Короткие подписи в меню (решение владельца 2026-12-24): «Фактчек» и
  // «Сентимент» — полные названия страниц не менялись.
  { href: '/factcheck', label: 'Фактчек' },
  { href: '/cascades', label: 'Каскады' },
  { href: '/calendar', label: 'Календарь' },
  { href: '/portfolio', label: 'Портфель' },
  // ТЗ-191: гость по клику получает AuthModal (защищённая страница),
  // авторизованный — сразу live-вид текущей недели
  { href: '/reports/weekly', label: 'Репорты', auth: true },
  { href: '/activity-map', label: 'Сентимент' },
  { href: '/sentiment', label: 'Индекс настроения' },
  { href: '/education', label: 'Знания' },
  { href: '/pricing', label: 'Тарифы' },
] as { href: string; label: string; auth?: boolean }[]

const adminLink = { href: '/admin', label: 'Админ' }

// ТЗ-293: «ИИ хедж-фонд» (TradingAgents) — выгруженный SPA за пределами
// React Router: пункт обязан быть НЕ <Link> (роутер перехватил бы клик и
// показал catch-all), а обычной <a href="/ai-fund"> с полной перезагрузкой.
// Бейдж Premium/Клуб подтягиваем по /api/ai-fund/access (тихо, при 401 —
// без бейджа). Гостю пункт виден без бейджа — gate отдаст апселл-страницу.
const aiFundLink = { href: '/ai-fund', label: 'ИИ хедж-фонд' }

// ТЗ-182 v15: клиентские портфели — пилот виден только админу (v10;
// прецедент админ-видимости ниже, переключение на энтитлмент — backlog)
const adviserLink = { href: '/adviser', label: 'Adviser' }

// ТЗ-88: «Android-приложение» жило только в футере, а футер на гостевой главной
// убран — пункт перенесён в бургер-меню (мобильный оверлей ниже). Десктоп-нав
// сверху не меняем. Массив один для гостя и авторизованного (оверлей общий).
const burgerExtraLinks: { href: string; label: string; auth?: boolean }[] = [{ href: '/download', label: 'Android-приложение' }]

function SoundToggleButton({ isMuted, toggle }: { isMuted: boolean; toggle: () => void }) {
  const [isHover, setIsHover] = useState(false)
  const [pulseKey, setPulseKey] = useState(0)

  const handleClick = () => {
    // Try to unlock AudioContext on user gesture (needed on iOS Safari)
    if (audioCtx.state === 'suspended') {
      audioCtx.resume().catch(() => {})
    }
    toggle()
    setPulseKey((k) => k + 1)
  }

  const buttonStyle: Record<string, any> = {
    background: 'rgba(255,255,255,0.01)',
    backgroundBlendMode: 'luminosity',
    backdropFilter: 'blur(6px) saturate(140%)',
    WebkitBackdropFilter: 'blur(6px) saturate(140%)',
    boxShadow: isMuted
      ? 'inset 0 1px 1px rgba(255,255,255,0.08), 0 4px 16px rgba(0,0,0,0.12)'
      : 'inset 0 1px 1px rgba(0,212,255,0.15), 0 0 16px rgba(0,212,255,0.2), 0 4px 16px rgba(0,0,0,0.15)',
    transform: isHover ? 'scale(1.08)' : 'scale(1)',
    transition: 'transform 0.3s cubic-bezier(0.16,1,0.3,1), color 0.9s ease, box-shadow 0.9s ease, background 0.3s ease',
  }

  const beforeStyle: Record<string, any> = {
    padding: '1.4px',
    background: isMuted
      ? 'linear-gradient(180deg, rgba(255,255,255,0.5) 0%, rgba(255,255,255,0.15) 20%, rgba(255,255,255,0) 40%, rgba(255,255,255,0) 60%, rgba(255,255,255,0.15) 80%, rgba(255,255,255,0.5) 100%)'
      : 'linear-gradient(180deg, rgba(0,212,255,0.5) 0%, rgba(0,212,255,0.15) 20%, rgba(0,212,255,0) 40%, rgba(0,212,255,0) 60%, rgba(0,212,255,0.15) 80%, rgba(0,212,255,0.5) 100%)',
    webkitMask: 'linear-gradient(#fff 0 0) content-box, linear-gradient(#fff 0 0)',
    WebkitMaskComposite: 'xor',
    maskComposite: 'exclude',
    mixBlendMode: 'screen',
    opacity: isHover ? 0.4 : 0.25,
    transition: 'opacity 0.3s ease',
  }

  const afterStyle: Record<string, any> = {
    background: `
      radial-gradient(ellipse 90% 40% at 50% 0%, rgba(255,255,255,0.18) 0%, transparent 55%),
      radial-gradient(ellipse 60% 35% at 65% 10%, rgba(255,255,255,0.08) 0%, transparent 50%)
    `,
    mixBlendMode: 'overlay',
    opacity: isMuted ? (isHover ? 0.5 : 0.3) : (isHover ? 0.7 : 0.5),
    transition: 'opacity 0.3s ease',
  }

  return (
    <>
      <style>{`
        @keyframes pulseRingCyan {
          0% { box-shadow: 0 0 0 0 rgba(0,212,255,0.4); }
          70% { box-shadow: 0 0 0 10px rgba(0,212,255,0); }
          100% { box-shadow: 0 0 0 0 rgba(0,212,255,0); }
        }
        @keyframes pulseRingMuted {
          0% { box-shadow: 0 0 0 0 rgba(239,68,68,0.35); }
          70% { box-shadow: 0 0 0 10px rgba(239,68,68,0); }
          100% { box-shadow: 0 0 0 0 rgba(239,68,68,0); }
        }
        @keyframes soundWave {
          0%, 100% { opacity: 0.5; transform: scaleY(1); }
          50% { opacity: 1; transform: scaleY(1.3); }
        }
        .wave-line {
          transform-origin: center;
        }
        .waves-active .wave-line:nth-child(1) {
          animation: soundWave 0.9s ease-in-out 3;
          animation-fill-mode: forwards;
        }
        .waves-active .wave-line:nth-child(2) {
          animation: soundWave 1.3s ease-in-out 3;
          animation-delay: 0.15s;
          animation-fill-mode: forwards;
        }
        .waves-active .wave-line:nth-child(3) {
          animation: soundWave 1.7s ease-in-out 3;
          animation-delay: 0.3s;
          animation-fill-mode: forwards;
        }
      `}</style>
      <button
        onClick={handleClick}
        onMouseEnter={() => setIsHover(true)}
        onMouseLeave={() => setIsHover(false)}
        className={`
          focusable relative flex items-center justify-center
          h-[38px] w-[38px] rounded-full
          overflow-hidden
          ${isMuted ? 'text-gray-500' : 'text-[#00D4FF]'}
        `}
        style={buttonStyle as React.CSSProperties}
        title={isMuted ? 'Включить звук' : 'Выключить звук'}
        aria-label={isMuted ? 'Включить звук' : 'Выключить звук'}
      >
        {/* Liquid glass ::before — gradient border */}
        <span
          className="absolute inset-0 rounded-full pointer-events-none"
          style={beforeStyle as React.CSSProperties}
        />
        {/* Liquid glass ::after — specular highlights */}
        <span
          className="absolute inset-0 rounded-full pointer-events-none"
          style={afterStyle as React.CSSProperties}
        />
        {/* Pulse ring */}
        <span
          key={`pulse-${pulseKey}`}
          className="absolute inset-0 rounded-full pointer-events-none"
          style={{
            animation: isMuted
              ? 'pulseRingMuted 0.8s ease-out'
              : 'pulseRingCyan 0.8s ease-out',
          }}
        />
        {/* Icon wrapper with animation */}
        <span className="relative z-10" style={{ width: 20, height: 20 }}>
          <span
            className={`
              absolute top-0 left-0
              transition-all duration-[250ms]
              ${isMuted ? 'opacity-0 scale-[0.4] -rotate-45' : 'opacity-100 scale-100 rotate-0'}
            `}
            style={{ transitionTimingFunction: 'cubic-bezier(0.16,1,0.3,1)' }}
          >
            {!isMuted ? (
              <svg
                width="20"
                height="20"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                className="waves-active"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" />
                <path className="wave-line" d="M15.54 8.46a5 5 0 0 1 0 7.07" />
                <path className="wave-line" d="M19.07 4.93a10 10 0 0 1 0 14.14" />
              </svg>
            ) : (
              <Volume2 size={20} />
            )}
          </span>
          <span
            className={`
              absolute top-0 left-0
              transition-all duration-[250ms]
              ${isMuted ? 'opacity-100 scale-100 rotate-0' : 'opacity-0 scale-[0.4] -rotate-45'}
            `}
            style={{ transitionTimingFunction: 'cubic-bezier(0.16,1,0.3,1)' }}
          >
            <VolumeX size={20} />
          </span>
        </span>
      </button>
    </>
  )
}

export default function Navbar() {
  const { isLoggedIn, user, logout } = useAuth()
  const { open } = useAuthModal()
  const { isMuted, toggle } = useSoundToggle()
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const location = useLocation()
  const burgerBtnRef = useRef<HTMLButtonElement>(null)
  const menuOverlayRef = useRef<HTMLDivElement>(null)

  // Блокируем скролл страницы под открытым мобильным меню: без этого жест
  // прокручивал контент ПОД оверлеем (overflow-y-auto у самого меню есть,
  // но touch-scroll «протекал» на body).
  useEffect(() => {
    if (!isMenuOpen) return
    const prev = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = prev
    }
  }, [isMenuOpen])

  // ТЗ-272 (только Android TV): при открытии бургер-меню фокус уходит на первый
  // пункт оверлея, при закрытии — возвращается на кнопку бургера. Меню
  // регистрируется в modalStack, поэтому кнопка Back на пульте (useBackButton)
  // диспатчит Escape и закрывает меню, а не уходит назад по истории / в фон.
  // На вебе и телефоне оверлей остаётся немодальным, фокус не двигается.
  useEffect(() => {
    if (!isMenuOpen || !document.body.classList.contains('is-tv')) return
    const menuId = Symbol('burger-menu')
    pushModal(menuId, menuOverlayRef.current)
    const onEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation()
        setIsMenuOpen(false)
      }
    }
    window.addEventListener('keydown', onEscape)
    const raf = requestAnimationFrame(() => {
      menuOverlayRef.current?.querySelector<HTMLElement>('.focusable')?.focus({ preventScroll: true })
    })
    return () => {
      cancelAnimationFrame(raf)
      window.removeEventListener('keydown', onEscape)
      popModal(menuId)
      if (document.body.classList.contains('is-tv')) {
        burgerBtnRef.current?.focus({ preventScroll: true })
      }
    }
  }, [isMenuOpen])

  // Ревью ТЗ-272: закрываем меню при смене страницы и при переходе viewport в
  // десктопную ширину (≥1280px), где xl:hidden прячет и кнопку, и оверлей —
  // иначе body.overflow='hidden' остался бы без видимого меню.
  useEffect(() => {
    setIsMenuOpen(false)
  }, [location.pathname])
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia('(min-width: 1280px)')
    const onChange = () => { if (mq.matches) setIsMenuOpen(false) }
    mq.addEventListener?.('change', onChange)
    return () => mq.removeEventListener?.('change', onChange)
  }, [])

  const isActive = (href: string) => {
    if (href === '/') return location.pathname === '/'
    if (href.startsWith('/#')) return location.hash === href.slice(1)
    return location.pathname === href || location.pathname.startsWith(`${href}/`)
  }

  // ТЗ-293: бейдж Premium/Клуб для «ИИ хедж-фонда» — по /api/ai-fund/access.
  // allowed:false у авторизованного → иконка замка (раздел виден, gate отдаст
  // апселл). Тихо при любой ошибке/401: гость видит пункт без бейджа.
  const [aiFundBadge, setAiFundBadge] = useState<null | 'Premium' | 'Клуб' | 'Pro' | 'locked'>(null)
  useEffect(() => {
    if (!isLoggedIn) {
      setAiFundBadge(null)
      return
    }
    let cancelled = false
    fetch('/api/ai-fund/access', {
      headers: { Authorization: `Bearer ${safeStorage.get('pulse_token') || ''}` },
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        if (cancelled || !data) return
        // Ярлык по реальному плану (pro-владелец видит «Pro», не «Premium»):
        // клубное плечо (тариф или ручная выдача) → «Клуб», иначе plan.
        const label =
          data.reason === 'club' || data.plan === 'club' ? 'Клуб'
            : data.plan === 'pro' ? 'Pro'
              : 'Premium'
        setAiFundBadge(data.allowed ? label : 'locked')
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [isLoggedIn])

  const navHeight = 'calc(4rem + env(safe-area-inset-top))'

  return (
    <>
      <nav
        className="fixed top-0 left-0 right-0 z-50 flex items-center px-6 md:px-12 overflow-hidden"
        style={{
          background: 'linear-gradient(180deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0.01) 100%)',
          backdropFilter: 'blur(20px) saturate(160%)',
          WebkitBackdropFilter: 'blur(20px) saturate(160%)',
          borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          boxShadow: '0 4px 30px rgba(0,0,0,0.1)',
          paddingTop: 'env(safe-area-inset-top)',
          height: navHeight,
          contain: 'layout style paint',
        }}
      >
        {/* Liquid glass top highlight */}
        <div
          className="absolute top-0 left-0 right-0 h-px pointer-events-none"
          style={{ background: 'linear-gradient(90deg, transparent, rgba(255,255,255,0.2), transparent)' }}
        />
        <div className="max-w-[1400px] w-full mx-auto flex items-center justify-between">
          {/* Logo */}
          <Link to="/" className="focusable flex items-center gap-2 z-10">
            <span className="text-xl font-bold tracking-tight">
              <span className="text-white">PULSE</span>
            </span>
          </Link>

          {/* Center nav links — desktop; gap ≈ ×0.67 (ТЗ-293: новый пункт
              «ИИ хедж-фонд»+бейдж — без сжатия на 1280px обрезались бы
              последние пункты, xl:hidden прячет меню целиком) */}
          <div className="hidden xl:flex items-center gap-[0.66rem] z-10">
            {navLinks.map(link => {
              const active = isActive(link.href)
              // ТЗ-191: защищённый пункт для гостя — AuthModal вместо перехода
              if (link.auth && !isLoggedIn) {
                return (
                  <button
                    key={link.href}
                    onClick={() => open('login', { returnUrl: link.href })}
                    className="focusable relative text-sm transition-colors duration-200 text-text-secondary hover:text-text-primary"
                  >
                    {link.label}
                  </button>
                )
              }
              return (
                <Link
                  key={link.href}
                  to={link.href}
                  className={`focusable relative text-sm transition-colors duration-200 ${
                    active ? 'text-white font-semibold' : 'text-text-secondary hover:text-text-primary'
                  }`}
                >
                  {link.label}
                  {active && (
                    <span
                      className="absolute left-0 right-0 -bottom-1 h-0.5 rounded-full"
                      style={{ background: 'linear-gradient(90deg, #00D4FF, #0099CC)' }}
                    />
                  )}
                </Link>
              )
            })}
            {/* ТЗ-293: «ИИ хедж-фонд» — внешний SPA (полная перезагрузка,
                НЕ <Link>): React Router обслуживает только свои роуты. */}
            <a
              href={aiFundLink.href}
              className="focusable relative text-sm transition-colors duration-200 text-text-secondary hover:text-text-primary"
            >
              {aiFundLink.label}
              {aiFundBadge === 'locked' ? (
                <Lock size={12} className="inline ml-1.5 align-middle" style={{ color: 'rgba(255,255,255,0.35)' }} aria-label="Доступ по подписке" />
              ) : aiFundBadge ? (
                <span
                  className="ml-1.5 align-middle text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                  style={{
                    color: '#00D4FF',
                    border: '1px solid rgba(0,212,255,0.4)',
                    background: 'rgba(0,212,255,0.08)',
                  }}
                >
                  {aiFundBadge}
                </span>
              ) : null}
            </a>
            {/* Admin link — only for admins */}
            {user?.isAdmin && (
              <Link
                to={adminLink.href}
                className="focusable relative text-sm font-medium text-red-400 hover:text-red-300 transition-colors duration-200"
              >
                {adminLink.label}
              </Link>
            )}
            {/* ТЗ-182 v15: Adviser — пилот, только админ */}
            {user?.isAdmin && (
              <Link
                to={adviserLink.href}
                className={`focusable relative text-sm transition-colors duration-200 ${
                  isActive(adviserLink.href) ? 'text-white font-semibold' : 'text-text-secondary hover:text-text-primary'
                }`}
              >
                {adviserLink.label}
                {isActive(adviserLink.href) && (
                  <span
                    className="absolute left-0 right-0 -bottom-1 h-0.5 rounded-full"
                    style={{ background: 'linear-gradient(90deg, #00D4FF, #0099CC)' }}
                  />
                )}
              </Link>
            )}
          </div>

          {/* Auth buttons + mobile menu toggle */}
          <div className="flex items-center gap-3 z-10">
            {isLoggedIn ? (
              <>
                <SoundToggleButton isMuted={isMuted} toggle={toggle} />
                <Link
                  to="/profile"
                  className="focusable text-sm text-text-secondary hover:text-text-primary transition-colors"
                >
                  {user?.username || 'Профиль'}
                </Link>
                <button
                  onClick={logout}
                  className="focusable flex items-center gap-1.5 text-sm text-text-muted hover:text-text-error transition-colors"
                >
                  <LogOut size={16} />
                  <span className="hidden sm:inline">Выйти</span>
                </button>
              </>
            ) : (
              <>
                <button
                  onClick={() => open('login')}
                  className="focusable hidden sm:block text-sm text-text-secondary hover:text-text-primary transition-colors px-4 py-2"
                >
                  Войти
                </button>
                <button
                  onClick={() => open('register')}
                  className="focusable text-sm font-medium px-5 py-2 rounded-pill transition-all duration-200 hover:brightness-115"
                  style={{
                    background: 'linear-gradient(135deg, #00D4FF, #0099CC)',
                    color: '#060606',
                  }}
                >
                  Начать
                </button>
              </>
            )}

            {/* Mobile menu button */}
            <button
              ref={burgerBtnRef}
              onClick={() => setIsMenuOpen(prev => !prev)}
              className="focusable xl:hidden p-2 text-text-secondary hover:text-text-primary transition-colors"
              data-spatial-burger=""
              aria-label={isMenuOpen ? 'Закрыть меню' : 'Открыть меню'}
            >
              {isMenuOpen ? <X size={24} /> : <Menu size={24} />}
            </button>
          </div>
        </div>
      </nav>

      {/* Mobile menu overlay */}
      {isMenuOpen && (
        <div
          ref={menuOverlayRef}
          data-spatial-scope="burger-menu"
          className="xl:hidden fixed inset-x-0 bottom-0 z-40 flex flex-col px-6 py-6 overflow-y-auto overscroll-contain"
          style={{
            top: navHeight,
            backgroundColor: 'rgba(6, 6, 6, 0.97)',
            backdropFilter: 'blur(24px) saturate(180%)',
            WebkitBackdropFilter: 'blur(24px) saturate(180%)',
            borderBottom: '1px solid rgba(255, 255, 255, 0.08)',
          }}
        >
          <div className="flex flex-col gap-1">
            {[...navLinks, ...burgerExtraLinks].map(link => {
              const active = isActive(link.href)
              // ТЗ-191: защищённый пункт для гостя — AuthModal вместо перехода
              if (link.auth && !isLoggedIn) {
                return (
                  <button
                    key={link.href}
                    onClick={() => {
                      setIsMenuOpen(false)
                      open('login', { returnUrl: link.href })
                    }}
                    className="focusable text-base rounded-xl px-4 py-[3px] text-left transition-colors text-text-secondary hover:text-text-primary hover:bg-white/5"
                  >
                    {link.label}
                  </button>
                )
              }
              return (
                <Link
                  key={link.href}
                  to={link.href}
                  onClick={() => setIsMenuOpen(false)}
                  className={`focusable text-base rounded-xl px-4 py-[3px] transition-colors ${
                    active
                      ? 'text-white font-semibold bg-white/5'
                      : 'text-text-secondary hover:text-text-primary hover:bg-white/5'
                  }`}
                >
                  {link.label}
                </Link>
              )
            })}
            {/* ТЗ-293: «ИИ хедж-фонд» — внешний SPA (<a>, полная перезагрузка) */}
            <a
              href={aiFundLink.href}
              onClick={() => setIsMenuOpen(false)}
              className="focusable text-base rounded-xl px-4 py-[3px] transition-colors text-text-secondary hover:text-text-primary hover:bg-white/5"
            >
              {aiFundLink.label}
              {aiFundBadge === 'locked' ? (
                <Lock size={12} className="inline ml-1.5 align-middle" style={{ color: 'rgba(255,255,255,0.35)' }} aria-label="Доступ по подписке" />
              ) : aiFundBadge ? (
                <span
                  className="ml-1.5 align-middle text-[10px] font-semibold px-1.5 py-0.5 rounded-full"
                  style={{
                    color: '#00D4FF',
                    border: '1px solid rgba(0,212,255,0.4)',
                    background: 'rgba(0,212,255,0.08)',
                  }}
                >
                  {aiFundBadge}
                </span>
              ) : null}
            </a>
            {user?.isAdmin && (
              <Link
                to={adminLink.href}
                onClick={() => setIsMenuOpen(false)}
                className="focusable text-base font-medium text-red-400 hover:text-red-300 hover:bg-white/5 rounded-xl px-4 py-[3px] transition-colors"
              >
                {adminLink.label}
              </Link>
            )}
            {/* ТЗ-182 v15: Adviser — пилот, только админ */}
            {user?.isAdmin && (
              <Link
                to={adviserLink.href}
                onClick={() => setIsMenuOpen(false)}
                className={`focusable text-base rounded-xl px-4 py-[3px] transition-colors ${
                  isActive(adviserLink.href)
                    ? 'text-white font-semibold bg-white/5'
                    : 'text-text-secondary hover:text-text-primary hover:bg-white/5'
                }`}
              >
                {adviserLink.label}
              </Link>
            )}
          </div>

          {/* Mobile sound toggle — only for logged-in users */}
          {isLoggedIn && (
            <div className="mt-6 pt-6 flex items-center gap-3 sm:hidden" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
              <button
                onClick={() => {
                  if (audioCtx.state === 'suspended') {
                    audioCtx.resume().catch(() => {})
                  }
                  toggle()
                  setIsMenuOpen(false)
                }}
                className="focusable flex items-center gap-3 text-text-muted hover:text-text-primary transition-colors py-2"
              >
                {isMuted ? <VolumeX size={20} /> : <Volume2 size={20} />}
                <span className="text-sm">{isMuted ? 'Включить звук' : 'Выключить звук'}</span>
              </button>
            </div>
          )}

          {/* Mobile auth fallback for anonymous */}
          {!isLoggedIn && (
            <div className="mt-6 pt-6 flex flex-col gap-3 sm:hidden" style={{ borderTop: '1px solid rgba(255,255,255,0.08)' }}>
              <button
                onClick={() => {
                  setIsMenuOpen(false)
                  open('login')
                }}
                className="focusable w-full text-center text-sm text-text-secondary hover:text-text-primary transition-colors py-2"
              >
                Войти
              </button>
              <button
                onClick={() => {
                  setIsMenuOpen(false)
                  open('register')
                }}
                className="focusable w-full text-center text-sm font-medium px-5 py-2.5 rounded-pill transition-all duration-200 hover:brightness-115"
                style={{
                  background: 'linear-gradient(135deg, #00D4FF, #0099CC)',
                  color: '#060606',
                }}
              >
                Начать
              </button>
            </div>
          )}
        </div>
      )}
    </>
  )
}
