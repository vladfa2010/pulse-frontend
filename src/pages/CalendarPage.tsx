/**
 * =============================================================================
 * PULSE — Страница «Календарь» (ТЗ-194 + ТЗ «нативная встройка» + ТЗ-212 v2)
 * =============================================================================
 *
 * Двухблоковая страница: виджет «Ритм рынков» (нативный React-компонент,
 * `src/components/market-rhythm/`, порт эталона ТЗ-194) + копия блока
 * «Календарь инвестора» с главной (ТЗ-212 v2 — копия, не перенос: на главной
 * блок сохраняется). Компонент CalendarBlock общий с главной; общий queryKey
 * ['calendar'] React Query — переход главная ↔ /calendar без дубля запроса.
 * ТЗ-281: сегмент-контрол «Все события / Только моё» в CalendarBlock — список и стрип дней переключаются на «свои» события, ближайший день помечается.
 */

import { useAuth } from '@/hooks/useAuth'
import CalendarBlock from '@/components/CalendarBlock'
import LazyRender from '@/components/LazyRender'
import MarketRhythm from '@/components/market-rhythm/MarketRhythm'

export default function CalendarPage() {
  const { portfolio, user } = useAuth()

  return (
    <div className="min-h-screen px-4 md:px-6 pt-24 pb-16 max-w-[1280px] mx-auto">
      <header className="mb-6">
        <h1 className="text-2xl font-bold text-text-primary mb-1">Календарь</h1>
        <p className="text-sm text-text-muted">
          Ритм рынков и события: торговые сессии мировых бирж, отчётности, дивиденды и собрания.
        </p>
        {/* ТЗ-194 «Как читать» — подзаголовком шапки (решение владельца 30.11:
            было caption'ом под виджетом) */}
        <p className="text-xs text-text-muted leading-relaxed mt-2 max-w-[900px]">
          Как читать: линия на шкале — текущее время, зелёные строки — открытые сейчас биржи
          (скоро закрывающиеся сверху), приглушённая строка — выбранная биржа, если она закрыта.
          Клик по строке подсвечивает биржу на карте. Яркость символов — реальный день и ночь:
          светлая зона — там, где сейчас день.
        </p>
      </header>

      {/* ТЗ-239: виджет + caption в колонке календаря — вровень с CalendarBlock.
          Зеркалим его классы ПОЛНОСТЬЮ (max-w-[1200px] + px-6, CalendarBlock.tsx:223):
          у блока внутри 1200-бокса есть собственный px-6 — карточка 1152px;
          обёртка без px-6 давала виджету 1200 → края расходились на 24px с каждой
          стороны (первый фикс сравнивал боксы, а не края контента). */}
      <div className="max-w-[1200px] mx-auto w-full px-6 mb-10">
        <MarketRhythm />

      </div>

      {/* ==================== INVESTOR CALENDAR ==================== */}
      {/* ТЗ-212 v2: копия блока с главной, компонент без изменений.
          LazyRender — запрос /api/calendar уходит только при скролле к блоку */}
      <LazyRender>
        <CalendarBlock portfolio={portfolio} isAdmin={user?.isAdmin ?? false} />
      </LazyRender>
    </div>
  )
}
