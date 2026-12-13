/**
 * PULSE — Радио: панель саммари (ТЗ-44, задача 3; ТЗ-55 — два источника;
 * ТЗ-55 v2 — единый корпоративный стиль: #00D4FF, нейтральные токены, pill).
 *
 * ТЗ-55: «саммари рынка» (жёлтая) — read-only кэш крона, 0 LLM, доступна с
 * первого крона (~3 мин после boot VDS); «свежий обзор» (#00D4FF) —
 * LLM-обзор, формируется при накоплении порога свежих. Эфир (ТЗ-53 шаг 2)
 * использует только кэш крона. Кнопки «моё саммари»/«что сегодня»/«котировки»
 * — как раньше.
 *
 * ТЗ-53 (мобильная адаптация) сохранена: на <sm панель свёрнута в чип
 * «◉ саммари · N/threshold ▾», открывается тапом.
 */
import { useState } from 'react'
import { Link } from 'react-router'
import type { MarketSummary } from '@/lib/radio/summary'
import type { ViralTopItem } from '@/lib/radio/viralAdapter'
import { pluralSources } from '@/lib/radio/scripts'

function formatHM(ts: number): string {
  return new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
}

const STALE_MIN = 6 * 60 // ТЗ-50: старше 6ч = устарело

interface SummaryCardProps {
  market: MarketSummary
  color: 'yellow' | 'cyan'
  label: string
  onRead: () => void
  onCopy: () => void
  onDismiss: () => void
}

/** ТЗ-55: единая карточка саммари (кэш крона или свежий обзор) */
function SummaryCard({ market, color, label, onRead, onCopy, onDismiss }: SummaryCardProps) {
  const ageMin = Math.round((Date.now() - market.createdAt) / 60_000)
  const isStale = ageMin > STALE_MIN
  const border = color === 'yellow' ? 'border-yellow-400/40' : 'border-[#00D4FF]/40'
  const text = color === 'yellow' ? 'text-yellow-400' : 'text-[#00D4FF]'
  return (
    <div className={`border-t border-dashed ${border} bg-[#161616]/40 px-4 py-3`}>
      <div className="flex flex-wrap items-center gap-2.5">
        <span className={`rounded-full border px-2 py-px text-[9px] font-semibold tracking-[0.07em] ${text} ${border}`}>
          {label}
        </span>
        <span className="text-[9px] tabular-nums text-[#6B7280]">
          {formatHM(market.createdAt)} · {market.freshCount} свежих
          {isStale && (
            <span className="ml-1 text-orange-400">· устарело на {ageMin - STALE_MIN} мин</span>
          )}
        </span>
        <div className="ml-auto flex gap-1.5">
          <button
            onClick={onRead}
            className="rounded-full border border-[#222222] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.07em] text-white hover:border-[#00D4FF] hover:text-[#00D4FF]"
          >
            ▶ читать
          </button>
          <button
            onClick={onCopy}
            className="rounded-full border border-[#222222] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.07em] text-white hover:border-[#00D4FF] hover:text-[#00D4FF]"
          >
            ⧉ копировать
          </button>
          <button
            onClick={onDismiss}
            className="rounded-full border border-[#222222] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.07em] text-[#6B7280] hover:border-red-400 hover:text-red-400"
          >
            ✕
          </button>
        </div>
      </div>
      <p className="mt-2 max-w-4xl text-[12px] leading-relaxed text-white">{market.text}</p>
    </div>
  )
}

interface Props {
  freshCount: number
  threshold: number
  setThreshold: (v: number) => void
  /** ТЗ-55: кэш крона (бесплатно, 0 LLM) */
  marketCached: MarketSummary | null
  /** ТЗ-55: свежий обзор от LLM (1 Kimi-запрос при накоплении порога) */
  marketFresh: MarketSummary | null
  onReadPersonal: () => void
  onReadMarketCached: () => void
  onReadMarketFresh: () => void
  onReadCalendar: () => void
  onReadQuotes: () => void
  onDismissMarketCached: () => void
  onDismissMarketFresh: () => void
  /** ТЗ-259: кнопка «моё саммари» видна и гостю (он слышит ценность персонализации) */
  isLoggedIn?: boolean
  /** ТЗ-251: топ виральных каскадов для чипа */
  viralTop?: ViralTopItem[] | null
  /** ТЗ-251: блок виральности включён */
  viralEnabled?: boolean
}

export function SummaryBar({
  freshCount,
  threshold,
  setThreshold,
  marketCached,
  marketFresh,
  onReadPersonal,
  onReadMarketCached,
  onReadMarketFresh,
  onReadCalendar,
  onReadQuotes,
  onDismissMarketCached,
  onDismissMarketFresh,
  isLoggedIn = true,
  viralTop,
  viralEnabled = true,
}: Props) {
  const [openCached, setOpenCached] = useState(false)
  const [openFresh, setOpenFresh] = useState(false)
  // ТЗ-53: на <sm панель свёрнута в чип «◉ саммари · N/threshold ▾»
  const [mobileOpen, setMobileOpen] = useState(false)
  const pct = Math.min(100, (freshCount / threshold) * 100)
  const cachedReady = marketCached !== null
  const freshReady = marketFresh !== null

  const copyCached = () => {
    if (marketCached) void navigator.clipboard?.writeText(marketCached.text).catch(() => {})
  }
  const copyFresh = () => {
    if (marketFresh) void navigator.clipboard?.writeText(marketFresh.text).catch(() => {})
  }

  return (
    <div className="border-b border-[#222222] bg-[#0E0E0E]/60">
      {/* ТЗ-53: мобильный чип — панель свёрнута, открывается тапом */}
      <button
        onClick={() => setMobileOpen((v) => !v)}
        className="flex w-full items-center justify-between px-4 py-2 sm:hidden"
      >
        <span className="text-[10px] font-semibold uppercase tracking-[0.07em] text-[#9CA3AF]">
          ◉ саммари
          <span className="ml-2 tabular-nums text-[#6B7280]">
            до свежего {freshCount}/{threshold}
          </span>
        </span>
        <span className="text-[#6B7280]">{mobileOpen ? '▴' : '▾'}</span>
      </button>
      <div
        className={`${
          mobileOpen ? 'flex' : 'hidden'
        } flex-col items-stretch gap-2 px-4 py-2 sm:flex sm:flex-row sm:flex-wrap sm:items-center sm:gap-x-4 sm:gap-y-1.5 sm:py-1.5`}
      >
        <button
          type="button"
          onClick={onReadPersonal}
          className="focusable rounded-full border border-[#00D4FF]/50 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.07em] text-[#00D4FF] transition-colors hover:bg-[#00D4FF]/10"
          title={isLoggedIn ? 'Прочитать, что важного вы пропустили' : 'Персональная подборка после входа — нажмите, чтобы услышать'}
        >
          ◉ моё саммари
        </button>

        {/* ТЗ-55: кэш крона — бесплатно, 0 LLM; спиннер пока кэш не пришёл */}
        <button
          onClick={onReadMarketCached}
          disabled={!cachedReady}
          className={`rounded-full border px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.07em] transition-colors ${
            cachedReady
              ? 'border-yellow-400 text-yellow-400 hover:bg-yellow-400/10'
              : 'border-[#222222] text-[#6B7280] opacity-50'
          }`}
          title={
            cachedReady
              ? `Кэш крона · обновлено ${formatHM(marketCached!.createdAt)}`
              : 'Кэш обновляется — станет доступен после первого прогона крона'
          }
        >
          ◉ саммари рынка
          {!cachedReady && (
            <span className="ml-1.5 inline-block animate-spin" role="status" aria-label="Обновляется">
              ⟳
            </span>
          )}
        </button>

        {/* ТЗ-55: свежий обзор — LLM, формируется при накоплении порога свежих */}
        <button
          onClick={onReadMarketFresh}
          disabled={!freshReady}
          className={`rounded-full border px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.07em] transition-colors ${
            freshReady
              ? 'border-[#00D4FF] text-[#00D4FF] hover:bg-[#00D4FF]/10'
              : 'border-[#222222] text-[#6B7280] opacity-50'
          }`}
          title={
            freshReady
              ? `Свежий обзор · сформирован при ${threshold} свежих`
              : `Свежий обзор сформируется после ${threshold} свежих новостей`
          }
        >
          ◉ свежий обзор
        </button>

        <button
          onClick={onReadCalendar}
          className="rounded-full border border-[#222222] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.07em] text-white transition-colors hover:border-[#00D4FF] hover:text-[#00D4FF]"
          title="Зачитать, что сегодня в календаре"
        >
          ◉ что сегодня
        </button>

        <button
          onClick={onReadQuotes}
          className="rounded-full border border-[#222222] px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.07em] text-white transition-colors hover:border-[#00D4FF] hover:text-[#00D4FF]"
          title="Зачитать котировки наблюдения"
        >
          ◉ котировки
        </button>

        {/* ТЗ-251: чип «◉ виральное» — переход на /cascades (вкладка «Сюжеты»,
            фильтр по story_id первого топа, если есть). Только если блок включён
            и есть данные. */}
        {viralEnabled && viralTop && viralTop.length > 0 && (
          <Link
            to={viralTop[0].storyId ? `/cascades?tab=stories&story=${viralTop[0].storyId}` : '/cascades'}
            className="rounded-full border border-[#00D4FF]/50 px-2.5 py-1 text-[9px] font-semibold uppercase tracking-[0.07em] text-[#00D4FF] transition-colors hover:bg-[#00D4FF]/10"
            title={`Самое обсуждаемое: ${viralTop[0].title} — ${viralTop[0].size} ${pluralSources(viralTop[0].size)}`}
          >
            ◉ виральное · {viralTop[0].size} {pluralSources(viralTop[0].size)}
          </Link>
        )}

        {/* прогресс накопления свежих (для свежего обзора) */}
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:min-w-[180px]">
          <span className="whitespace-nowrap text-[9px] uppercase tracking-[0.07em] text-[#6B7280]">
            до свежего {freshCount}/{threshold}
          </span>
          <div className="h-[3px] flex-1 bg-[#222222]">
            <div
              className="h-full transition-all duration-700"
              style={{
                width: `${pct}%`,
                background: freshReady ? '#00D4FF' : '#6B7280',
              }}
            />
          </div>
          {freshReady && (
            <span className="radio-live-dot inline-block h-1.5 w-1.5 rounded-full bg-[#00D4FF]" />
          )}
        </div>

        <div className="flex items-center gap-1 text-[9px] uppercase tracking-[0.07em] text-[#6B7280]">
          порог:
          {[25, 50, 100].map((v) => (
            <button
              key={v}
              onClick={() => setThreshold(v)}
              className={`rounded-full border px-1.5 py-0.5 tabular-nums transition-colors ${
                threshold === v
                  ? 'border-[#00D4FF] text-[#00D4FF]'
                  : 'border-[#222222] hover:text-white'
              }`}
            >
              {v}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          {cachedReady && (
            <button
              onClick={() => setOpenCached(!openCached)}
              className="text-[9px] uppercase tracking-[0.07em] text-yellow-400 underline decoration-dotted underline-offset-2"
            >
              {openCached ? 'скрыть кэш' : 'показать кэш'}
            </button>
          )}
          {freshReady && (
            <button
              onClick={() => setOpenFresh(!openFresh)}
              className="text-[9px] uppercase tracking-[0.07em] text-[#00D4FF] underline decoration-dotted underline-offset-2"
            >
              {openFresh ? 'скрыть свежее' : 'показать свежее'}
            </button>
          )}
        </div>
      </div>

      {/* ТЗ-55: раздельные карточки кэша крона и свежего обзора */}
      {cachedReady && openCached && marketCached && (
        <SummaryCard
          market={marketCached}
          color="yellow"
          label="САММАРИ РЫНКА · КЭШ КРОНА"
          onRead={onReadMarketCached}
          onCopy={copyCached}
          onDismiss={onDismissMarketCached}
        />
      )}
      {freshReady && openFresh && marketFresh && (
        <SummaryCard
          market={marketFresh}
          color="cyan"
          label="СВЕЖИЙ ОБЗОР · LLM"
          onRead={onReadMarketFresh}
          onCopy={copyFresh}
          onDismiss={onDismissMarketFresh}
        />
      )}
    </div>
  )
}
