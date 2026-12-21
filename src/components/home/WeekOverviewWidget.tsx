/**
 * =============================================================================
 * PULSE — Виджет «Неделя сверху» на главной (ТЗ-198)
 * =============================================================================
 *
 * Миниатюра недельного отчёта после блока «Пульс рынка». Четыре состояния:
 *   guest      — платформенная сводка (/reports/weekly/platform-summary), CTA → AuthModal;
 *   user-live  — live-неделя портфеля (/reports/weekly/current), CTA → отчёт ?src=widget;
 *   user-done  — воскресный снапшот ({snapshot_id} → архив), без live-пилюли, CTA → итоги;
 *   upsell     — 403 (нет тарифа), CTA → /pricing, данные не догружаются.
 *
 * Вёрстка — 1:1 по мокапу мокап-home-widget/index.html (WeekOverviewWidget.css).
 * LLM при загрузке не вызывается: AI-строки — из существующих кэшей
 * (/api/user/summary у залогиненного, marketPulse из globalSummary у гостя).
 */

import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router'
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  BarChart3,
  Brain,
  Lock,
  TrendingDown,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react'
import { useAuth } from '@/hooks/useAuth'
import { useAuthModal } from '@/contexts/AuthModalContext'
import { logAnalyticsEvent } from '@/lib/analytics'
import {
  isSnapshotRedirect,
  usePlatformWeeklySummary,
  useUserDailySummary,
  useWeeklyArchive,
  useWeeklyCurrent,
  type WeeklyMood,
  type WeeklyStatsDayTonRow,
} from '@/lib/reportsApi'
import {
  WEEK_DAY_LETTERS,
  alignPerDay7,
  alignPerDayTon7,
  buildMoodSvg,
  buildWeekTriggers,
  sortActiveTags,
  weekdayIndex,
  type WeekWidgetTag,
} from '@/lib/weekWidget'
import './WeekOverviewWidget.css'

type WidgetState = 'guest' | 'user-live' | 'user-done' | 'upsell'
type BlockKind = 'days' | 'mood' | 'ton' | 'tag' | 'cta'

const TAG_COLORS: Record<string, string> = {
  company: 'var(--tag-company, #00D4FF)',
  sector: 'var(--tag-sector, #A78BFA)',
  person: 'var(--tag-person, #FBBF24)',
  trend: 'var(--tag-trend, #34D399)',
}
const TAG_BORDERS: Record<string, string> = {
  company: 'rgba(0,212,255,0.4)',
  sector: 'rgba(167,139,250,0.4)',
  person: 'rgba(251,191,36,0.4)',
  trend: 'rgba(52,211,153,0.4)',
}

interface WidgetView {
  state: Exclude<WidgetState, 'upsell'>
  title: string
  liveDay: number | null
  kpis: { total: number; pos: number; neg: number; leader: string | null } | null
  triggers: string[]
  ai: string | null
  days: { label: string; count: number }[]
  daysNote: string | null
  mood: WeeklyMood | null
  weekStart: string
  ton: WeeklyStatsDayTonRow[] | null
  tags: WeekWidgetTag[]
  moreCount: number
  ctaLabel: string
  reportUrl: string | null
}

function cutAi(text: string | null | undefined, max = 200): { text: string; cut: boolean } | null {
  const clean = (text || '').replace(/\s+/g, ' ').trim()
  if (!clean) return null
  if (clean.length <= max) return { text: clean, cut: false }
  const slice = clean.slice(0, max)
  const lastSpace = slice.lastIndexOf(' ')
  return { text: slice.slice(0, lastSpace > max * 0.6 ? lastSpace : max).trim(), cut: true }
}

function MoodSpark({ mood, weekStart }: { mood: WeeklyMood; weekStart: string }) {
  const svg = useMemo(() => buildMoodSvg(mood, weekStart), [mood, weekStart])
  return (
    <svg viewBox={`0 0 ${svg.width} ${svg.height}`} preserveAspectRatio="none" aria-hidden="true">
      <line x1={0} y1={svg.zeroY} x2={svg.width} y2={svg.zeroY} stroke="#2A2A2E" strokeDasharray="3 4" />
      <path d={svg.path} fill="none" stroke="#6B7280" strokeWidth={1.5} />
      {svg.dots.map((d, i) =>
        d.delta !== 0 ? (
          <circle key={i} cx={d.x} cy={svg.y(d.cum)} r={2} fill={d.delta > 0 ? '#34D399' : '#EF4444'} />
        ) : null,
      )}
    </svg>
  )
}

export default function WeekOverviewWidget({ hideGuestAi = false }: { hideGuestAi?: boolean }) {
  const navigate = useNavigate()
  const { isLoggedIn, isLoading: isAuthLoading, portfolio } = useAuth()
  const { open: openAuthModal } = useAuthModal()

  const liveQ = useWeeklyCurrent(isLoggedIn && !isAuthLoading)
  const guestQ = usePlatformWeeklySummary(!isLoggedIn && !isAuthLoading)
  const snapshotId =
    isLoggedIn && liveQ.data && isSnapshotRedirect(liveQ.data) ? liveQ.data.snapshot_id : null
  const archiveQ = useWeeklyArchive(snapshotId, null, Boolean(snapshotId))
  const dailyQ = useUserDailySummary(isLoggedIn && !isAuthLoading && !snapshotId)

  const rootRef = useRef<HTMLDivElement>(null)
  const [animate] = useState(() => {
    try { return !sessionStorage.getItem('pulse:week-widget-animated') } catch { return false }
  })

  const view: WidgetView | null = useMemo(() => {
    if (!isLoggedIn) {
      const d = guestQ.data
      if (!d) return null
      const tags = sortActiveTags(
        d.topTags.map((t) => ({ tag_id: t.tag_id, name: t.name, type: t.type, current: t.current, prev: t.prev })),
      ).slice(0, 5)
      const total = d.perDay.reduce((s, x) => s + x.count, 0)
      return {
        state: 'guest',
        title: 'Неделя на PULSE — взгляд сверху',
        liveDay: d.elapsedDays,
        kpis: null,
        triggers: buildWeekTriggers(tags, true),
        ai: d.marketPulse,
        days: d.perDay.map((x) => ({ label: WEEK_DAY_LETTERS[weekdayIndex(x.date)], count: x.count })),
        daysNote: `${total.toLocaleString('ru-RU')} новостей за неделю`,
        mood: d.mood,
        weekStart: d.perDay[0]?.date ?? '',
        ton: d.perDayTon,
        tags,
        moreCount: 0,
        ctaLabel: 'Получать такой отчёт по своим акциям',
        reportUrl: null,
      }
    }

    if (snapshotId) {
      const d = archiveQ.data
      if (!d) return null
      const stats = d.content.stats
      const tags = sortActiveTags(
        (stats?.perTag ?? []).map((t) => ({ tag_id: t.tagId, name: t.tagName, type: 'company', current: t.current, prev: t.prevWeek })),
      ).slice(0, 5)
      const leader = stats?.kpis.topTagId
        ? tags.find((t) => t.tag_id === stats.kpis.topTagId)?.name ?? tags[0]?.name ?? null
        : tags[0]?.name ?? null
      const total = stats
        ? stats.sentiment.positive + stats.sentiment.negative + stats.sentiment.neutral
        : d.content.totalArticles
      const weekStart = d.week_start
      return {
        state: 'user-done',
        title: 'Ваша неделя — итоги',
        liveDay: null,
        kpis: stats
          ? { total, pos: stats.sentiment.positive, neg: stats.sentiment.negative, leader }
          : null,
        triggers: buildWeekTriggers(tags, false),
        ai: d.ai?.overall ?? null,
        days: (stats?.perDay ?? []).map((x) => ({ label: WEEK_DAY_LETTERS[weekdayIndex(x.date)], count: x.count })),
        daysNote: null,
        mood: null,
        weekStart,
        ton: null,
        tags,
        moreCount: Math.max(0, (stats?.perTag.length ?? portfolio.length) - 5),
        ctaLabel: 'Смотреть итоги недели',
        reportUrl: `/reports/weekly/${encodeURIComponent(snapshotId)}?src=widget`,
      }
    }

    const d = liveQ.data
    if (!d || isSnapshotRedirect(d) || !d.content) return null
    const stats = d.content.stats
    const tagTypeById = new Map(portfolio.map((t) => [t.tag_id, t.tag_type || 'company']))
    const tags = sortActiveTags(
      (stats?.perTag ?? []).map((t) => ({
        tag_id: t.tagId,
        name: t.tagName,
        type: tagTypeById.get(t.tagId) || 'company',
        current: t.current,
        prev: t.prevWeek,
      })),
    ).slice(0, 5)
    const leader = stats?.kpis.topTagId
      ? tags.find((t) => t.tag_id === stats.kpis.topTagId)?.name ?? tags[0]?.name ?? null
      : tags[0]?.name ?? null
    const days = (stats?.perDay ?? []).map((x) => ({
      label: WEEK_DAY_LETTERS[weekdayIndex(x.date)],
      count: x.count,
    }))
    return {
      state: 'user-live',
      title: 'Ваша неделя — взгляд сверху',
      liveDay: d.elapsed_days,
      kpis: stats
        ? {
            total: stats.sentiment.positive + stats.sentiment.negative + stats.sentiment.neutral,
            pos: stats.sentiment.positive,
            neg: stats.sentiment.negative,
            leader,
          }
        : null,
      triggers: buildWeekTriggers(tags, false),
      ai: dailyQ.data?.summary ?? null,
      days,
      daysNote: null,
      mood: d.mood ?? stats?.mood ?? null,
      weekStart: d.week_start,
      ton: d.perDayTon ?? stats?.perDayTon ?? null,
      tags,
      moreCount: Math.max(0, (stats?.perTag.length ?? portfolio.length) - 5),
      ctaLabel: 'Открыть полный разбор',
      reportUrl: '/reports/weekly?src=widget',
    }
  }, [isLoggedIn, guestQ.data, snapshotId, archiveQ.data, liveQ.data, dailyQ.data, portfolio])

  const isUpsell = Boolean(
    isLoggedIn && !isAuthLoading && (liveQ.error as any)?.status === 403,
  )
  const state: WidgetState | null = isUpsell ? 'upsell' : view?.state ?? null

  // Аналитика показа: ≥50% viewport, один раз за маунт
  const viewFiredRef = useRef(false)
  useEffect(() => {
    if (!state || !rootRef.current || typeof IntersectionObserver === 'undefined') return
    const el = rootRef.current
    const observer = new IntersectionObserver((entries) => {
      if (viewFiredRef.current) return
      if (entries.some((e) => e.isIntersecting && e.intersectionRatio >= 0.5)) {
        viewFiredRef.current = true
        logAnalyticsEvent('week_widget_view', { state })
        observer.disconnect()
      }
    }, { threshold: 0.5 })
    observer.observe(el)
    return () => observer.disconnect()
  }, [state])

  // Анимация роста — только первый показ за сессию
  useEffect(() => {
    if (!animate || !view) return
    try { sessionStorage.setItem('pulse:week-widget-animated', '1') } catch { /* ignore */ }
  }, [animate, view])

  const handleBlockClick = (block: BlockKind, anchor?: string, tagName?: string) => {
    if (!state) return
    logAnalyticsEvent('week_widget_block_click', {
      block,
      state,
      ...(tagName ? { tag_name: tagName } : {}),
    })
    if (state === 'guest') {
      openAuthModal('register')
      return
    }
    if (state === 'upsell') {
      navigate('/pricing')
      return
    }
    if (!view?.reportUrl) return
    navigate(anchor ? `${view.reportUrl}#${encodeURIComponent(anchor)}` : view.reportUrl)
  }

  if (isAuthLoading) return <div className="wk-skeleton" aria-hidden="true" />

  if (isUpsell) {
    return (
      <div ref={rootRef} className="wk-widget">
        <div className="wk-head">
          <BarChart3 size={16} className="wk-ic" style={{ color: 'var(--accent-primary)' }} />
          <span className="wk-title">Ваша неделя — взгляд сверху</span>
          <span className="wk-upsell-lock"><Lock size={12} /> Тариф с отчётами</span>
        </div>
        <div className="wk-ai">
          <Brain size={14} className="wk-ic" />
          <span>Динамика по дням, настроение рынка и активность каждого тега вашего портфеля — в еженедельном разборе PULSE.</span>
        </div>
        {/* Декоративный каркас триптиха (без данных) — превью того, что откроется */}
        <div className="wk-pair wk-preview" aria-hidden="true">
          {['Дни недели', 'Настроение недели', 'Тональность недели'].map((label) => (
            <div key={label} className="wk-preview-panel">
              <div className="wk-preview-title">{label}</div>
              <div className="wk-preview-bars">
                {[40, 70, 55, 90, 65, 45, 75].map((h, i) => (
                  <span key={i} style={{ height: `${h}%` }} />
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="wk-cta-row">
          <button type="button" className="wk-btn primary focusable" onClick={() => handleBlockClick('cta')}>
            Смотреть тарифы <ArrowRight size={14} />
          </button>
        </div>
      </div>
    )
  }

  if (!view) {
    const failed = isLoggedIn ? liveQ.isError || archiveQ.isError : guestQ.isError
    if (failed) return null
    return <div className="wk-skeleton" aria-hidden="true" />
  }

  const days7 = alignPerDay7(view.days)
  const ton7 = alignPerDayTon7(view.ton ?? [])
  const maxDay = Math.max(1, ...days7.map((d) => d.count))
  const tonTotals = ton7.map((d) => d.positive + d.neutral + d.negative)
  const maxTon = Math.max(1, ...tonTotals)
  const sortedTags = sortActiveTags(view.tags)
  const maxTag = Math.max(1, ...sortedTags.map((t) => Math.max(t.current, t.prev)))
  // Ревью ТЗ-198: у гостя не дублируем AI-строку, если «Пульс рынка» уже виден выше
  const ai = cutAi(view.state === 'guest' && hideGuestAi ? null : view.ai)
  const showMood = Boolean(view.mood && view.mood.points.length >= 2 && view.weekStart)
  const showTon = Boolean(view.ton && view.ton.length > 0)
  const totSign = view.mood && view.mood.final >= 0 ? '+' : ''
  const panelCount = (view.days.length > 0 ? 1 : 0) + (showMood ? 1 : 0) + (showTon ? 1 : 0)

  return (
    <div ref={rootRef} className={`wk-widget${animate ? ' wk-animating' : ''}`} data-testid="week-overview-widget">
      <div className="wk-head">
        {view.state === 'guest' ? (
          <Users size={16} className="wk-ic" style={{ color: 'var(--accent-primary)' }} />
        ) : (
          <BarChart3 size={16} className="wk-ic" style={{ color: 'var(--accent-primary)' }} />
        )}
        <span className="wk-title">{view.title}</span>
        {view.liveDay !== null && (
          <span className="wk-live">
            <span className="ld" />
            идёт, {view.liveDay} из 7 дней
          </span>
        )}
      </div>

      {view.kpis && (
        <div className="wk-kpis">
          <span className="wk-kpi"><b>{view.kpis.total}</b> <span className="lbl">новостей</span></span>
          <span className="sep">·</span>
          <span className="wk-kpi" style={{ color: 'var(--text-success)' }}>
            <TrendingUp size={13} /> <b>{view.kpis.pos}</b>
          </span>
          <span className="wk-kpi" style={{ color: 'var(--text-error)' }}>
            <TrendingDown size={13} /> <b>{view.kpis.neg}</b>
          </span>
          {view.kpis.leader && (
            <>
              <span className="sep">·</span>
              <span className="wk-kpi"><span className="lbl">лидер:</span> <b>{view.kpis.leader}</b></span>
            </>
          )}
        </div>
      )}

      {view.triggers.length > 0 && (
        <div className="wk-trigger">
          <Zap size={14} className="wk-ic" />
          <span>
            {view.triggers.map((t, i) => {
              const colon = t.indexOf(':')
              return (
                <span key={i}>
                  {i > 0 && ' · '}
                  <b>{t.slice(0, colon)}:</b>
                  {t.slice(colon + 1)}
                </span>
              )
            })}
          </span>
        </div>
      )}

      {ai && (
        <div className="wk-ai">
          <Brain size={14} className="wk-ic" />
          <span>
            {ai.text}
            {ai.cut && <span className="cut"> …</span>}
          </span>
        </div>
      )}

      {(view.days.length > 0 || showMood || showTon) && (
        <div className={`wk-pair${panelCount === 1 ? ' single' : ''}`}>
          {view.days.length > 0 && (
            <div className="wk-days focusable" role="button" tabIndex={0} title="Динамика по дням"
              onClick={() => handleBlockClick('days', 'days')}
              onKeyDown={(e) => { if (e.key === 'Enter') handleBlockClick('days', 'days') }}>
              <div className="d-head">
                <span>Дни недели</span>
                {view.daysNote && <span>{view.daysNote}</span>}
              </div>
              {days7.map((d, i) => (
                <div key={i} className={`dcol${d.count === maxDay && d.count > 0 ? ' peak' : ''}`}>
                  <div className="dval">{d.count.toLocaleString('ru-RU')}</div>
                  <div className="dbar" style={{ height: `${Math.max(3, (d.count / maxDay) * 40)}px` }} />
                  <div className="dl">{d.label}</div>
                </div>
              ))}
            </div>
          )}

          {showMood && view.mood && (
            <div className="wk-mood focusable" role="button" tabIndex={0} title="Настроение недели"
              onClick={() => handleBlockClick('mood', 'mood')}
              onKeyDown={(e) => { if (e.key === 'Enter') handleBlockClick('mood', 'mood') }}>
              <div className="m-head">
                <span>Настроение недели · накопительно</span>
                <span className="tot" style={{ color: view.mood.final >= 0 ? '#34D399' : '#EF4444' }}>
                  итог: {totSign}{view.mood.final}
                </span>
              </div>
              <MoodSpark mood={view.mood} weekStart={view.weekStart} />
            </div>
          )}

          {showTon && view.ton && (
            <div className="wk-ton focusable" role="button" tabIndex={0} title="Тональность недели"
              onClick={() => handleBlockClick('ton', 'tonality')}
              onKeyDown={(e) => { if (e.key === 'Enter') handleBlockClick('ton', 'tonality') }}>
              <div className="t-head">
                <span>Тональность недели</span>
                <span className="legend">
                  <span><i style={{ background: '#34D399' }} />Позитив</span>
                  <span><i style={{ background: 'rgba(255,255,255,0.35)' }} />Нейтр</span>
                  <span><i style={{ background: '#EF4444' }} />Негатив</span>
                </span>
              </div>
              <div className="tcols">
                {ton7.map((s, i) => {
                  const tot = tonTotals[i] || 1
                  return (
                    <div key={s.label} className="tcol">
                      <div className="tstack" style={{ height: `${Math.max(4, (tonTotals[i] / maxTon) * 40)}px` }}>
                        <div className="seg" style={{ height: `${(s.positive / tot) * 100}%`, background: 'rgba(52,211,153,0.8)' }} />
                        <div className="seg" style={{ height: `${(s.neutral / tot) * 100}%`, background: 'rgba(255,255,255,0.18)' }} />
                        <div className="seg" style={{ height: `${(s.negative / tot) * 100}%`, background: 'rgba(239,68,68,0.8)' }} />
                      </div>
                      <div className="dl">{s.label}</div>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {sortedTags.length >= 2 && (
        <>
          <div className="wk-subhead">Самые активные</div>
          {sortedTags.map((t) => {
            const dd = t.current - t.prev
            return (
              <div key={t.tag_id} className="wk-row focusable" role="button" tabIndex={0}
                onClick={() => handleBlockClick('tag', t.tag_id, t.name)}
                onKeyDown={(e) => { if (e.key === 'Enter') handleBlockClick('tag', t.tag_id, t.name) }}>
                <span className="wk-tag" style={{ borderColor: TAG_BORDERS[t.type] || TAG_BORDERS.company }}>
                  <span className="dot" style={{ background: TAG_COLORS[t.type] || TAG_COLORS.company }} />
                  <span className="name">{t.name}</span>
                </span>
                <div className="wk-bars">
                  <div><div className="wk-bar cur" style={{ width: `${(t.current / maxTag) * 100}%` }} /></div>
                  <div><div className="wk-bar prev" style={{ width: `${(t.prev / maxTag) * 100}%` }} /></div>
                </div>
                <div className="wk-count">
                  {t.current} <span className="prev-n">/ {t.prev}</span>
                  {dd !== 0 && (
                    <span className={`dd ${dd > 0 ? 'up' : 'down'}`}>
                      {dd > 0 ? <ArrowUp size={11} /> : <ArrowDown size={11} />}
                      {Math.abs(dd)}
                    </span>
                  )}
                </div>
              </div>
            )
          })}
        </>
      )}

      {view.moreCount > 0 && (
        <div className="wk-more">…и ещё {view.moreCount} тегов вашего портфеля</div>
      )}

      <div className="wk-cta-row">
        <button type="button" className="wk-btn primary focusable" onClick={() => handleBlockClick('cta')}>
          {view.ctaLabel} <ArrowRight size={14} />
        </button>
      </div>
    </div>
  )
}
