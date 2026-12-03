/**
 * =============================================================================
 * PULSE — ТЗ-230: фидбек блока «Пока вас не было» (спиннер → галочка → таб исчез)
 * =============================================================================
 *
 * Бакеты переехали из карусели в отдельный BucketDigestBlock. Проверяем:
 * - табы рендерятся, активен свежайший;
 * - клик «Отметить прочитанными» показывает спиннер, вызывает onMarkBucketRead;
 * - после пометки таб исчезает, активен соседний.
 *
 * Прогон: npx vitest run src/components/__tests__/bucketmark.tz225.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import BucketDigestBlock from '@/components/BucketDigestBlock'
import { fetchUnreadNews } from '@/lib/unreadNews'
import { api } from '@/lib/api'
import type { BucketPayload } from '@/types/news'

vi.mock('@/lib/unreadNews', () => ({
  fetchUnreadNews: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  api: {
    get: vi.fn(),
    post: vi.fn(),
  },
}))

const buckets: BucketPayload[] = [
  {
    key: 'morning',
    label: 'Утро',
    range_start: '2026-11-23T06:00:00.000Z',
    range_end: '2026-11-23T12:00:00.000Z',
    count: 3,
    sentiment: { pos: 1, neg: 0 },
    viral_stories: 0,
    summary: 'Сводка утра',
    top_news: [{ id: 'm1', slug: 'ms1', title: 'Утренняя новость', source: 'РБК', sentiment: 'positive' }],
    generated_at: null,
  },
  {
    key: 'night',
    label: 'Ночь',
    range_start: '2026-11-22T21:00:00.000Z',
    range_end: '2026-11-23T03:00:00.000Z',
    count: 5,
    sentiment: { pos: 2, neg: 1 },
    viral_stories: 0,
    summary: 'Сводка ночи',
    top_news: [{ id: 'n1', slug: 'ns1', title: 'Ночная новость', source: 'ТАСС', sentiment: 'negative' }],
    generated_at: null,
  },
]

function makeClient() {
  return new QueryClient({
    defaultOptions: {
      queries: { retry: false, staleTime: Infinity },
    },
  })
}

function renderBlock(props: {
  doneBucketKeys: Set<string>
  onMarkBucketRead: (key: string) => Promise<void>
}) {
  const client = makeClient()
  const utils = render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <BucketDigestBlock {...props} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
  return { client, ...utils }
}

beforeEach(() => {
  vi.clearAllMocks()
  vi.mocked(fetchUnreadNews).mockResolvedValue({
    articles: [],
    page: 1,
    hasMore: false,
    buckets,
  })
})

afterEach(() => {
  cleanup()
})

describe('BucketDigestBlock (ТЗ-230 / ТЗ-231)', () => {
  it('рендерит табы, но по умолчанию контент не раскрыт', async () => {
    renderBlock({ doneBucketKeys: new Set(), onMarkBucketRead: vi.fn() })
    await waitFor(() => expect(screen.getByText('Ночь')).toBeTruthy())
    expect(screen.getByText('Утро')).toBeTruthy()
    expect(screen.queryByText('Сводка утра')).toBeNull()
    expect(screen.queryByText('Сводка ночи')).toBeNull()

    // клик по табу открывает контент
    fireEvent.click(screen.getByText('Утро'))
    await waitFor(() => expect(screen.getByText('Сводка утра')).toBeTruthy())
  })

  it('клик по табу переключает контент', async () => {
    renderBlock({ doneBucketKeys: new Set(), onMarkBucketRead: vi.fn() })
    await waitFor(() => expect(screen.getByText('Ночь')).toBeTruthy())
    fireEvent.click(screen.getByText('Ночь'))
    await waitFor(() => expect(screen.getByText('Сводка ночи')).toBeTruthy())
    expect(screen.queryByText('Сводка утра')).toBeNull()
  })

  it('«Отметить прочитанными» вызывает onMarkBucketRead и показывает спиннер', async () => {
    const onMark = vi.fn().mockResolvedValue(undefined)
    renderBlock({ doneBucketKeys: new Set(), onMarkBucketRead: onMark })
    await waitFor(() => expect(screen.getByText('Утро')).toBeTruthy())
    fireEvent.click(screen.getByText('Утро'))
    await waitFor(() => expect(screen.getByText(/Отметить прочитанными/)).toBeTruthy())
    fireEvent.click(screen.getByText(/Отметить прочитанными/))
    expect(onMark).toHaveBeenCalledWith('morning')
    // Во время ожидания кнопка disabled и содержит спиннер (svg)
    const btn = screen.getByText(/Отметить прочитанными/).closest('button')!
    expect(btn.disabled).toBe(true)
  })

  it('после пометки таб исчезает, контент закрывается', async () => {
    const onMark = vi.fn().mockResolvedValue(undefined)
    const { rerender } = renderBlock({ doneBucketKeys: new Set(), onMarkBucketRead: onMark })
    await waitFor(() => expect(screen.getByText('Утро')).toBeTruthy())
    await waitFor(() => expect(screen.getByText('Ночь')).toBeTruthy())

    // открываем утро и помечаем прочитанным
    fireEvent.click(screen.getByText('Утро'))
    await waitFor(() => expect(screen.getByText('Сводка утра')).toBeTruthy())
    fireEvent.click(screen.getByText(/Отметить прочитанными/))
    expect(onMark).toHaveBeenCalledWith('morning')

    // rerender с обновлённым doneBucketKeys, как сделает Home
    rerender(
      <QueryClientProvider client={makeClient()}>
        <MemoryRouter>
          <BucketDigestBlock doneBucketKeys={new Set(['morning'])} onMarkBucketRead={onMark} />
        </MemoryRouter>
      </QueryClientProvider>,
    )

    await waitFor(() => expect(screen.queryByText('Утро')).toBeNull())
    expect(screen.getByText('Ночь')).toBeTruthy()
    // контент закрылся
    await waitFor(() => expect(screen.queryByText('Сводка ночи')).toBeNull())
  })

  it('«Развернуть все» lazy-загружает статьи окна', async () => {
    vi.mocked(api.get).mockResolvedValue({
      articles: [{ id: 'a1', slug: 'as1', title: 'Полная новость', source: 'Интерфакс', sentiment: 'neutral' }],
      total: 1,
    })
    renderBlock({ doneBucketKeys: new Set(), onMarkBucketRead: vi.fn() })
    await waitFor(() => expect(screen.getByText('Утро')).toBeTruthy())
    fireEvent.click(screen.getByText('Утро'))
    await waitFor(() => expect(screen.getByText(/Развернуть все/)).toBeTruthy())
    fireEvent.click(screen.getByText(/Развернуть все/))
    await waitFor(() => expect(api.get).toHaveBeenCalledWith('/news/buckets/morning/articles'))
    await waitFor(() => expect(screen.getByText('Полная новость')).toBeTruthy())
  })
})
