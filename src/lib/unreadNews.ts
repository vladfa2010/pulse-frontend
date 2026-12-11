import { api } from './api'
import type { NewsArticle, BucketPayload } from '@/types/news'

export interface PendingFactCheck {
  kind: 'factcheck'
  news_id: string
  title: string
  slug: string | null
  status: 'checked' | 'failed'
  score?: number | null
  label?: string | null
  ordered_at: string
}

export interface HistoryPage {
  articles: NewsArticle[]
  page: number
  hasMore: boolean
  /** ТЗ-218: бакеты «Пока вас не было» — только у первой страницы. */
  buckets?: BucketPayload[]
  /** ТЗ-271: готовые проверки заказавшего пользователя — только unread, стр. 1. */
  factcheck_pending?: PendingFactCheck[]
}

export async function fetchUnreadNews({ pageParam = 1 }: { pageParam?: number } = {}): Promise<HistoryPage> {
  const data = await api.get(`/news?limit=20&page=${pageParam}`)
  return {
    articles: data.articles || [],
    page: pageParam,
    hasMore: !!data.hasMore,
    buckets: pageParam === 1 ? (data.buckets || []) : [],
    factcheck_pending: pageParam === 1 ? (data.factcheck_pending || []) : [],
  }
}
