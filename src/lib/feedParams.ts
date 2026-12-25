/**
 * =============================================================================
 * PULSE Frontend — Feed URL params helpers
 * =============================================================================
 *
 * Чистые функции для построения и чтения query-параметров страницы /feed.
 * Цель: URL — единый источник истины для tag/q/source, вся синхронизация лежит здесь.
 * TZ-283 Задача 7: параметр unread удалён (чип ТЗ-260 заменён зонами
 * «Вы не видели»/«История»); старые ссылки ?unread=1 просто игнорируются.
 */

export interface FeedParams {
  tag: string | null
  q: string | null
  /** ТЗ-256: фильтр «Радар» (source=proactive) */
  source: string | null
}

/**
 * Собирает URLSearchParams для /feed.
 * Пустые значения не попадают в результат.
 * Порядок фиксирован: tag → q → source.
 */
export function buildFeedParams(
  tag: string | null,
  q: string | null,
  source: string | null = null,
): URLSearchParams {
  const params = new URLSearchParams()
  if (tag?.trim()) params.set('tag', tag.trim())
  if (q?.trim()) params.set('q', q.trim())
  if (source?.trim()) params.set('source', source.trim())
  return params
}

/**
 * Извлекает tag/q/source из URLSearchParams, нормализуя пустые строки в null.
 */
export function parseFeedParams(searchParams: URLSearchParams): FeedParams {
  return {
    tag: searchParams.get('tag')?.trim() || null,
    q: searchParams.get('q')?.trim() || null,
    source: searchParams.get('source')?.trim() || null,
  }
}
