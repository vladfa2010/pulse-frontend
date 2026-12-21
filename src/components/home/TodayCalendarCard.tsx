import { useMemo } from 'react'
import { useNavigate } from 'react-router'
import { useQuery } from '@tanstack/react-query'
import { ArrowRight, CheckCircle2 } from 'lucide-react'
import { getCalendar } from '@/lib/calendarApi'
import { matchPortfolio } from '@/lib/calendarMatch'
import type { PortfolioTag } from '@/hooks/useAuth'
import type { CalendarEventGroup, CalendarResponse } from '@/types/calendar'

/* =============================================================================
   TodayCalendarCard — мини-виджет «Сегодня» на главной (ТЗ-246)

   Заменяет тяжёлый CalendarBlock на главной: только события текущего дня,
   без стрипа дней и фильтров. Общий React Query-кэш ['calendar'] с /calendar.
   ============================================================================= */

interface TodayCalendarCardProps {
  portfolio: PortfolioTag[]
}

const RU_MONTHS_SHORT = [
  'янв', 'фев', 'мар', 'апр', 'мая', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
]
const RU_MONTHS_LONG = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
]
const RU_WEEKDAYS_LONG = [
  'воскресенье', 'понедельник', 'вторник', 'среда',
  'четверг', 'пятница', 'суббота',
]
const RU_WEEKDAYS_SHORT = ['вс', 'пн', 'вт', 'ср', 'чт', 'пт', 'сб']

function parseLocalDate(date: string): Date {
  return new Date(`${date.slice(0, 10)}T12:00:00`)
}

function formatTodayTitle(serverDate: string): string {
  const d = parseLocalDate(serverDate)
  const weekday = RU_WEEKDAYS_LONG[d.getDay()]
  const day = d.getDate()
  const month = RU_MONTHS_LONG[d.getMonth()]
  return `Сегодня · ${weekday}, ${day} ${month}`
}

function pluralEvents(n: number): string {
  const mod10 = n % 10
  const mod100 = n % 100
  if (mod10 === 1 && mod100 !== 11) return 'событие'
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'события'
  return 'событий'
}

function formatNextEventDate(date: string): string {
  const d = parseLocalDate(date)
  const weekday = RU_WEEKDAYS_SHORT[d.getDay()]
  const day = d.getDate()
  const month = RU_MONTHS_SHORT[d.getMonth()]
  return `${weekday} ${day} ${month}`
}

interface MatchedGroup {
  group: CalendarEventGroup
  matchedTickers: Set<string>
}

function getMatchedGroups(groups: CalendarEventGroup[], portfolio: PortfolioTag[]): MatchedGroup[] {
  return groups
    .map((group) => ({ group, matchedTickers: matchPortfolio(group.companies, portfolio) }))
    .filter((item) => item.matchedTickers.size > 0)
}

function getNextMatchedEvent(
  days: CalendarResponse['days'],
  serverDate: string,
  portfolio: PortfolioTag[],
): { date: string; group: CalendarEventGroup; matchedTickers: Set<string> } | null {
  for (const day of days) {
    if (day.date <= serverDate) continue
    const matched = getMatchedGroups(day.groups, portfolio)
    if (matched.length > 0) {
      return { date: day.date, group: matched[0].group, matchedTickers: matched[0].matchedTickers }
    }
  }
  return null
}

function EventRow({ group, matchedTickers }: { group: CalendarEventGroup; matchedTickers?: Set<string> }) {
  const companies = group.companies.filter((c) => !matchedTickers || matchedTickers.has(c.ticker))
  const shown = companies.slice(0, 3)
  const rest = companies.length - shown.length

  return (
    <div className="flex items-start gap-3 py-2.5 border-b border-white/[0.04] last:border-0">
      <div className="mt-1.5 h-1.5 w-1.5 rounded-full bg-[#00D4FF] flex-shrink-0" />
      <div className="min-w-0 flex-1">
        <div className="text-sm font-medium text-text-primary leading-snug">{group.title}</div>
        <div className="text-xs text-text-muted mt-0.5 truncate">
          {shown.map((c) => c.ticker || c.name).join(' · ')}
          {rest > 0 && ` · ещё ${rest}`}
        </div>
      </div>
    </div>
  )
}

export default function TodayCalendarCard({ portfolio }: TodayCalendarCardProps) {
  const navigate = useNavigate()
  const { data, isLoading, isError } = useQuery<CalendarResponse, Error>({
    queryKey: ['calendar'],
    queryFn: getCalendar,
    staleTime: 5 * 60 * 1000,
    gcTime: 30 * 60 * 1000,
  })

  const isGuest = portfolio.length === 0

  const todayGroups = useMemo(() => {
    if (!data?.server_date) return []
    const day = data.days.find((d) => d.date === data.server_date)
    return day?.groups ?? []
  }, [data])

  const matchedToday = useMemo(
    () => (isGuest ? [] : getMatchedGroups(todayGroups, portfolio)),
    [todayGroups, portfolio, isGuest],
  )

  const nextEvent = useMemo(
    () => (data && !isGuest && matchedToday.length === 0
      ? getNextMatchedEvent(data.days, data.server_date, portfolio)
      : null),
    [data, portfolio, isGuest, matchedToday.length],
  )

  const handleOpenCalendar = () => navigate('/calendar')

  // ТЗ-246: при ошибке/503 блок скрываем, как MarketPulseMini.
  if (isError) return null

  if (isLoading || !data) {
    return (
      <section id="investor-calendar" className="px-6 py-8 max-w-[1200px] mx-auto scroll-mt-[88px]">
        <div className="rounded-2xl p-6 bg-white/[0.03] border border-white/[0.06]">
          <div className="h-6 w-2/5 rounded bg-white/5 animate-pulse mb-4" />
          <div className="space-y-3">
            <div className="h-10 rounded bg-white/5 animate-pulse" />
            <div className="h-10 rounded bg-white/5 animate-pulse" />
            <div className="h-10 rounded bg-white/5 animate-pulse" />
          </div>
        </div>
      </section>
    )
  }

  const todayCount = isGuest ? todayGroups.length : matchedToday.length
  const nextMatchedCompany = nextEvent
    ? nextEvent.group.companies.find((c) => nextEvent.matchedTickers.has(c.ticker))
    : null

  return (
    <section id="investor-calendar" className="px-6 py-8 max-w-[1200px] mx-auto scroll-mt-[88px]">
      <div className="rounded-2xl p-6 bg-white/[0.03] border border-white/[0.06]">
        {/* Заголовок — паттерн NewsCarousel (ТЗ-257, Правка №1) */}
        <div className="flex items-center justify-between gap-4 mb-4">
          <h2 className="text-2xl font-semibold" style={{ color: '#6B7280' }}>
            {isGuest
              ? `Сегодня на рынке · ${formatTodayTitle(data.server_date).replace('Сегодня · ', '')}`
              : formatTodayTitle(data.server_date)}
          </h2>
          <div className="flex items-center gap-3">
            <span className="text-[10px] text-text-muted hidden sm:inline">
              {isGuest
                ? 'главные события дня'
                : todayCount > 0
                  ? `${todayCount} ${pluralEvents(todayCount)} по вашим бумагам`
                  : 'по вашим бумагам событий нет'}
            </span>
            <button
              onClick={handleOpenCalendar}
              className="inline-flex items-center gap-1.5 px-3 py-[7px] rounded-[10px] bg-[#00D4FF]/10 hover:bg-[#00D4FF]/15 border border-[#00D4FF]/20 text-[#00D4FF] text-xs font-semibold whitespace-nowrap transition-colors"
            >
              <span>Полный календарь</span>
              <ArrowRight size={12} />
            </button>
          </div>
        </div>

        {/* Состояние 2: авторизован, сегодня нет событий по портфелю */}
        {!isGuest && todayCount === 0 && (
          <div className="py-2">
            <div className="flex items-center gap-2 text-[#34D399] mb-3">
              <CheckCircle2 size={18} />
              <span className="text-sm font-medium">Спокойный день — можно не следить за лентой</span>
            </div>
            {nextEvent && (
              <div className="text-xs text-text-muted">
                Ближайшее: {formatNextEventDate(nextEvent.date)} · {nextEvent.group.title}
                {nextMatchedCompany && ` — ${nextMatchedCompany.ticker || nextMatchedCompany.name}`}
              </div>
            )}
          </div>
        )}

        {/* Список событий */}
        {todayCount > 0 && (
          <div className="mb-4">
            {isGuest
              ? todayGroups.slice(0, 4).map((group, idx) => (
                  <EventRow
                    key={`${group.kind}:${group.title}:${idx}`}
                    group={group}
                  />
                ))
              : matchedToday.map(({ group, matchedTickers }, idx) => (
                  <EventRow
                    key={`${group.kind}:${group.title}:${idx}`}
                    group={group}
                    matchedTickers={matchedTickers}
                  />
                ))}
          </div>
        )}

        {/* Приглашение для гостя */}
        {isGuest && (
          <p className="text-xs text-text-muted text-center mt-3">
            Войдите и добавьте портфель — покажем события ваших бумаг
          </p>
        )}
      </div>
    </section>
  )
}
