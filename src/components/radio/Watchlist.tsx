/**
 * PULSE — Радио: котировки наблюдения (ТЗ-56; ТЗ-55 v2 — стиль).
 * Источник: /api/market/watchlist-quotes (Finam, тикеры из активных тегов портфеля).
 * Фейковый sparkline (Math.sin) убран — никаких симуляций в радио.
 */
import type { RadioQuote } from '@/types/radio'
import { formatPrice } from '@/lib/format'
import type { WatchlistState } from '@/hooks/useFinamWatchlist'

export function Watchlist({ state }: { state: WatchlistState }) {
  const { quotes, offline, empty, lastUpdate, error } = state

  if (empty) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="border-b border-[#222222] px-3 py-2 text-[9px] font-semibold uppercase tracking-[0.07em] text-[#6B7280]">
          Наблюдение
        </div>
        <div className="flex min-h-0 flex-1 items-center justify-center px-3 py-6 text-center">
          <p className="text-[11px] leading-relaxed text-[#6B7280]">
            Добавьте теги в портфеле,<br /> чтобы видеть котировки в наблюдении.
          </p>
        </div>
      </div>
    )
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="border-b border-[#222222] px-3 py-2 text-[9px] font-semibold uppercase tracking-[0.07em] text-[#6B7280]">
        Наблюдение
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto">
        {quotes.map((q: RadioQuote) => {
          const up = q.changePct >= 0
          return (
            <div
              key={q.symbol}
              className="border-b border-[#222222] px-3 py-2.5 transition-colors hover:bg-[#161616]/50"
            >
              <div className="flex items-baseline justify-between">
                <span className="text-[11px] font-bold text-white">{q.name}</span>
                <span className="text-[9px] text-[#6B7280]">{q.symbol}</span>
              </div>
              <div className="mt-1 flex items-baseline justify-between">
                <span className="text-[13px] tabular-nums text-white">
                  {formatPrice(q.price)}
                </span>
                <span
                  className="text-[11px] tabular-nums font-bold"
                  style={{ color: up ? '#34d399' : '#f87171' }}
                >
                  {up ? '▲' : '▼'} {Math.abs(q.changePct).toFixed(2)}%
                </span>
              </div>
            </div>
          )
        })}
      </div>
      {offline && (
        <div className="border-t border-orange-400/40 bg-orange-400/10 px-3 py-2 text-[9px] uppercase tracking-[0.07em] text-orange-400">
          офлайн{lastUpdate && ` с ${new Date(lastUpdate).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`}
          {error && ` · ${error}`}
        </div>
      )}
    </div>
  )
}
