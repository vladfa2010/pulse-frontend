/**
 * =============================================================================
 * PULSE Frontend — Feed URL params helpers
 * =============================================================================
 *
 * Чистые функции для построения и чтения query-параметров страницы /feed.
 * Цель: URL — единый источник истины для tag/q/unread/source, вся синхронизация лежит здесь.
 */

export interface FeedParams {
  tag: string | null
  q: string | null
  /** ТЗ-260 Задача 5: режим «только непрочитанные» по тегу (unread=1) */
  unread: boolean
  /** ТЗ-256: фильтр «Радар» (source=proactive) */
  source: string | null
}

/**
 * Собирает URLSearchParams для /feed.
 * Пустые значения не попадают в результат.
 * Порядок фиксирован: tag → q → unread → source.
 */
export function buildFeedParams(
  tag: string | null,
  q: string | null,
  unread = false,
  source: string | null = null,
): URLSearchParams {
  const params = new URLSearchParams()
  if (tag?.trim()) params.set('tag', tag.trim())
  if (q?.trim()) params.set('q', q.trim())
  if (unread) params.set('unread', '1')
  if (source?.trim()) params.set('source', source.trim())
  return params
}

/**
 * Извлекает tag/q/unread/source из URLSearchParams, нормализуя пустые строки в null.
 * Без tag параметр unread игнорируется (решает вызывающий код — главная
 * лента непрочитанным режим не меняет).
 */
export function parseFeedParams(searchParams: URLSearchParams): FeedParams {
  return {
    tag: searchParams.get('tag')?.trim() || null,
    q: searchParams.get('q')?.trim() || null,
    unread: searchParams.get('unread') === '1',
    source: searchParams.get('source')?.trim() || null,
  }
}
