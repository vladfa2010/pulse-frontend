// ТЗ-296: монитор ключа Finam (фоновая проверка раз в 5 минут, статус из
// getFinamMonitorState). «Живой» бейдж finam (ручной пробник по открытию
// табы) не трогаем — это дополнительная строка рядом. Контур использования:
// админка (MarketDataTab), тег-лента не передаёт monitor — строка скрыта.
//
// Самодиагностика: monitor === null или lastCheckAt старше 15 минут →
// «нет данных > 15 мин — проверь крон» (мёртвую джобу диагностирует сам
// интерфейс).

export interface FinamMonitor {
  status: 'ok' | 'broken' | 'no_key' | 'maintenance'
  lastCheckAt: string | null
  lastError: string | null
  consecutiveFails: number
  alertSent: boolean
}

const STALE_MS = 15 * 60 * 1000

function checkedAtLabel(iso: string | null): string {
  if (!iso) return ''
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
}

export default function FinamMonitorBadge({ monitor }: { monitor: FinamMonitor | null | undefined }) {
  if (!monitor || !monitor.lastCheckAt) {
    return <span className="text-gray-500">● Мониторинг: нет данных &gt; 15 мин — проверь крон</span>
  }
  const stale = Date.now() - new Date(monitor.lastCheckAt).getTime() > STALE_MS
  if (stale) {
    return <span className="text-gray-500">● Мониторинг: нет данных &gt; 15 мин — проверь крон</span>
  }
  const at = `проверено ${checkedAtLabel(monitor.lastCheckAt)}`
  switch (monitor.status) {
    case 'ok':
      return <span className="text-green-500">● Мониторинг: ок · {at}</span>
    case 'broken':
      return (
        <span className="text-red-500" title={monitor.lastError ?? undefined}>
          ● Мониторинг: ключ протух · {at} · {monitor.consecutiveFails} провалов подряд
        </span>
      )
    case 'no_key':
      return <span className="text-gray-500">● Мониторинг: FINAM_MARKET_SECRET не задан</span>
    case 'maintenance':
      return <span className="text-yellow-500">● Мониторинг: техработы (05:00–06:15 МСК)</span>
    default:
      return null
  }
}
