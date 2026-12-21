/**
 * PULSE — Форматирование структурных ошибок фактчека в админке (ТЗ-272).
 * Чистые функции и константы без React — покрываются unit-тестами напрямую.
 */

export type ErrorCategory =
  | 'provider_down' | 'rate_limited' | 'timeout' | 'parse'
  | 'config' | 'content' | 'unknown'

export interface ErrorEngineStatus {
  engine: string
  status: string
  sources: number
  error?: string
}

export interface ErrorInfo {
  stage: string
  engine: string | null
  http_code: number | null
  retryable: boolean
  category: ErrorCategory
  message: string
  engines: ErrorEngineStatus[]
}

export interface ErrorGroup {
  category: string
  engine: string | null
  http_code: number | null
  count: number
  sample_message: string
  last_at: string | null
}

export const ERROR_CATEGORY_LABEL: Record<string, string> = {
  provider_down: 'Провайдер недоступен',
  rate_limited: 'Лимит запросов',
  timeout: 'Таймаут',
  parse: 'Парсинг ответа',
  config: 'Конфигурация',
  content: 'Нет контента',
  unknown: 'Прочее',
}

export const ERROR_CATEGORY_COLOR: Record<string, string> = {
  provider_down: '#EF4444',
  rate_limited: '#EF4444',
  timeout: '#FBBF24',
  config: '#A78BFA',
  parse: '#A78BFA',
  content: '#9CA3AF',
  unknown: '#9CA3AF',
}

export const STAGE_LABEL: Record<string, string> = {
  preflight: 'Проверка текста',
  search: 'Поиск',
  analysis: 'Анализ',
  sources: 'Источники',
  assessment: 'Оценка',
  unknown: 'Неизвестный этап',
}

export function categoryLabel(category: string | null | undefined): string {
  return (category && ERROR_CATEGORY_LABEL[category]) || ERROR_CATEGORY_LABEL.unknown
}

export function categoryColor(category: string | null | undefined): string {
  return (category && ERROR_CATEGORY_COLOR[category]) || ERROR_CATEGORY_COLOR.unknown
}

export function stageLabel(stage: string | null | undefined): string {
  return (stage && STAGE_LABEL[stage]) || STAGE_LABEL.unknown
}

/** «Провайдер недоступен · kimi, HTTP 503»; для unknown|null|null — просто «Прочее». */
export function formatErrorSummaryLabel(row: { category?: string | null; engine?: string | null; http_code?: number | null }): string {
  const label = categoryLabel(row.category)
  const engine = row.engine ? ` · ${row.engine}` : ''
  const code = row.http_code !== null && row.http_code !== undefined ? `, HTTP ${row.http_code}` : ''
  return `${label}${engine}${code}`
}

/** Компактный код для бейджа в «Статусе»: provider_down · kimi · 503 / unknown. */
export function formatErrorBadgeCode(row: { category?: string | null; engine?: string | null; http_code?: number | null }): string {
  const category = row.category || 'unknown'
  const engine = row.engine ? ` · ${row.engine}` : ''
  const code = row.http_code !== null && row.http_code !== undefined ? ` · ${row.http_code}` : ''
  return `${category}${engine}${code}`
}

export interface FactCheckCsvRow {
  started_at: string
  user_email: string
  news_title: string
  status: string
  cached: boolean
  tokens_input: number
  tokens_output: number
  cost_usd: number
  duration_sec: number | null
  attempts: number | null
  error_message: string | null
  error_category?: string | null
  error_engine?: string | null
  error_http_code?: number | null
}

export function buildFactCheckCsv(rows: FactCheckCsvRow[]): { head: string[]; lines: string[] } {
  const head = [
    'Дата', 'Пользователь', 'Новость', 'Статус', 'Кэш', 'Токены in', 'Токены out', '$',
    'Длительность, с', 'Попытки', 'Ошибка', 'error_category', 'error_engine', 'error_http_code',
  ]
  const lines = rows.map((r) => [
    r.started_at, r.user_email, `"${(r.news_title || '').replace(/"/g, '""')}"`, r.status,
    r.cached ? 'да' : 'нет', r.tokens_input, r.tokens_output, Number(r.cost_usd || 0).toFixed(4),
    r.duration_sec ?? '', r.attempts ?? '', `"${(r.error_message || '').replace(/"/g, '""')}"`,
    r.error_category || '', r.error_engine || '', r.error_http_code ?? '',
  ].join(','))
  return { head, lines }
}
