import { api } from './api'
import type { NewsArticle, BucketPayload } from '@/types/news'

export interface HistoryPage {
  articles: NewsArticle[]
  page: number
  hasMore: boolean
  /** ТЗ-218: бакеты «Пока вас не было» — только у первой страницы. */
  buckets?: BucketPayload[]
}

export async function fetchUnreadNews({ pageParam = 1 }: { pageParam?: number } = {}): Promise<HistoryPage> {
  const data = await api.get(`/news?limit=20&page=${pageParam}`)
  return {
    articles: data.articles || [],
    page: pageParam,
    hasMore: !!data.hasMore,
    buckets: pageParam === 1 ? (data.buckets || []) : [],
  }
}
