/**
 * =============================================================================
 * PULSE — ТЗ-256: таба «Радар» в админке (настройки, запуск, теги, журнал)
 * =============================================================================
 *
 * Прогон: npx vitest run src/pages/admin/__tests__/radartab.tz256.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import RadarTab from '@/pages/admin/RadarTab'

const { getMock, postMock, putMock, toastMock, toastErrorMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  postMock: vi.fn(),
  putMock: vi.fn(),
  toastMock: vi.fn(),
  toastErrorMock: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  adminApi: { get: getMock, post: postMock, put: putMock },
}))
vi.mock('@/hooks/useToast', () => ({
  useToast: () => ({ toast: toastMock, toastError: toastErrorMock }),
}))
vi.mock('@/components/NewsDetailModal', () => ({
  default: ({ slugOrId, onClose }: any) => (
    <div data-testid="news-modal">
      news:{slugOrId}
      <button onClick={onClose}>close</button>
    </div>
  ),
}))

const SETTINGS = {
  tagsPerRun: 10,
  intervalMin: 240,
  scoreThreshold: 60,
  blockedDomains: ['youtube.com'],
  queryTemplate: '{tag_name} {synonyms} {prompt}',
  resultsPerQuery: 10,
  maxResultAgeDays: 7,
}

const TAGS = [
  {
    tag_id: 'seligdar', tag_name: 'Селигдар', ticker: 'SELG', proactive_enabled: true,
    proactive_last_run_at: '2026-12-11T10:00:00Z', proactive_last_found_at: null,
    subscribers_count: 3, findings_7d: 10, accepted_7d: 4, accept_rate_7d: 40, avg_score_7d: 71, skipped_7d: 1,
  },
  {
    tag_id: 'tcs', tag_name: 'Т-Банк', ticker: 'TCSG', proactive_enabled: false,
    proactive_last_run_at: null, proactive_last_found_at: null,
    subscribers_count: 0, findings_7d: 0, accepted_7d: 0, accept_rate_7d: null, avg_score_7d: null, skipped_7d: 0,
  },
]

const LOG = [
  {
    created_at: '2026-12-11T10:05:00Z', tag_id: 'seligdar', provider: 'deepseek',
    query: 'Селигдар SELG', found_url: 'https://seligdar.ru/news/1', found_title: 'Селигдар нарастил добычу',
    decision: 'accepted', score: 82, news_id: 'news-uuid-1', error: null, run_id: 'r1',
  },
  {
    created_at: '2026-12-11T10:04:00Z', tag_id: 'seligdar', provider: 'rss',
    query: 'https://seligdar.ru/feed', found_url: 'https://seligdar.ru/feed', found_title: null,
    decision: 'rss_not_found', score: null, news_id: null, error: 'HTTP 404', run_id: 'r1',
  },
]

function setupApi(overrides?: { putSettingsError?: any; runError?: any }) {
  getMock.mockImplementation(async (url: string) => {
    if (url.includes('/proactive/settings')) return { settings: SETTINGS }
    if (url.includes('/proactive/stats')) return { tags: TAGS }
    if (url.includes('/proactive/log')) return { entries: LOG }
    if (url.includes('/proactive/status')) return { running: false, started_at: null, run_id: null, last_result: null, last_error: null }
    return {}
  })
  putMock.mockImplementation(async (url: string) => {
    if (url.includes('/proactive/settings') && overrides?.putSettingsError) throw overrides.putSettingsError
    return { ok: true, settings: SETTINGS, tag: {} }
  })
  postMock.mockImplementation(async () => {
    if (overrides?.runError) throw overrides.runError
    return { started: true }
  })
}

describe('RadarTab (ТЗ-256)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })
  afterEach(() => cleanup())

  it('загружает настройки, активные теги и журнал; enabled-only в таблице + поиск для добавления', async () => {
    setupApi()
    render(<MemoryRouter><RadarTab onSelectTag={() => {}} /></MemoryRouter>)

    await screen.findAllByText('Селигдар')
    expect(screen.getByText('40%')).toBeTruthy()
    expect(screen.getByText('Принята')).toBeTruthy()
    expect(screen.getByText('RSS не найден')).toBeTruthy()
    // Выключенный Т-Банк не в основной таблице (есть только в option фильтра журнала)
    expect(screen.queryByText(/0 подписчиков — в ленте клиентов не появится/)).toBeNull()

    // Поиск находит выключенный тег и предупреждает о 0 подписчиков
    fireEvent.change(screen.getByPlaceholderText(/Добавить тег в радар/), { target: { value: 'Т-Банк' } })
    await screen.findAllByText('Т-Банк')
    expect(screen.getByText(/0 подписчиков — в ленте клиентов не появится/)).toBeTruthy()

    fireEvent.click(screen.getByText('Включить'))
    await waitFor(() => {
      expect(putMock).toHaveBeenCalledWith('/api/admin/tags/tcs', { proactive_enabled: true })
    })
  })

  it('клик «открыть» в журнале открывает NewsDetailModal локально по news_id', async () => {
    setupApi()
    render(<MemoryRouter><RadarTab onSelectTag={() => {}} /></MemoryRouter>)

    await screen.findByText('Принята')
    fireEvent.click(screen.getByText('открыть'))
    const modal = await screen.findByTestId('news-modal')
    expect(modal.textContent).toContain('news:news-uuid-1')
    fireEvent.click(screen.getByText('close'))
    expect(screen.queryByTestId('news-modal')).toBeNull()
  })

  it('«Запустить сейчас» шлёт POST /run и показывает тост запуска', async () => {
    setupApi()
    render(<MemoryRouter><RadarTab onSelectTag={() => {}} /></MemoryRouter>)

    await screen.findByText('Запустить сейчас')
    fireEvent.click(screen.getByText('Запустить сейчас'))
    await waitFor(() => {
      expect(postMock).toHaveBeenCalledWith('/api/admin/proactive/run', {})
      expect(toastMock).toHaveBeenCalledWith(expect.stringContaining('Забег запущен'))
    })
  })

  it('409 на /run не считается ошибкой — показывает «Забег уже выполняется»', async () => {
    setupApi({ runError: Object.assign(new Error('already_running'), { status: 409 }) })
    render(<MemoryRouter><RadarTab onSelectTag={() => {}} /></MemoryRouter>)

    await screen.findByText('Запустить сейчас')
    fireEvent.click(screen.getByText('Запустить сейчас'))
    await waitFor(() => {
      expect(toastMock).toHaveBeenCalledWith(expect.stringContaining('уже выполняется'))
      expect(toastErrorMock).not.toHaveBeenCalled()
    })
  })

  it('400 на настройках подсвечивает проблемное поле и показывает toastError', async () => {
    setupApi({
      putSettingsError: Object.assign(new Error('interval_min: целое число от 5 до 10080'), {
        status: 400,
        data: { error: 'interval_min: целое число от 5 до 10080', field: 'interval_min' },
      }),
    })
    render(<MemoryRouter><RadarTab onSelectTag={() => {}} /></MemoryRouter>)

    await screen.findByText('Настройки радара')
    fireEvent.click(screen.getByTitle('Редактировать настройки'))
    const intervalInput = screen.getByDisplayValue('240')
    fireEvent.change(intervalInput, { target: { value: '3' } })
    fireEvent.click(screen.getByText('Сохранить настройки'))

    await waitFor(() => {
      expect(toastErrorMock).toHaveBeenCalledWith('interval_min: целое число от 5 до 10080')
      expect((intervalInput as HTMLInputElement).style.border).toContain('239, 68, 68')
      expect(putMock).not.toHaveBeenCalled()
    })
  })

  it('клик по бейджу с ошибкой раскрывает текст ошибки (доступно без hover)', async () => {
    setupApi()
    render(<MemoryRouter><RadarTab onSelectTag={() => {}} /></MemoryRouter>)

    const badge = await screen.findByRole('button', { name: 'RSS не найден' })
    expect(screen.queryByText(/rss_not_found:/)).toBeNull()
    fireEvent.click(badge)
    expect(await screen.findByText(/rss_not_found:/)).toBeTruthy()
    expect(screen.getByText('HTTP 404')).toBeTruthy()
  })

  it('при завершении забега last_error имеет приоритет над старым last_result', async () => {
    vi.useFakeTimers()
    try {
      setupApi()
      let statusCalls = 0
      getMock.mockImplementation(async (url: string) => {
        if (url.includes('/proactive/settings')) return { settings: SETTINGS }
        if (url.includes('/proactive/stats')) return { tags: TAGS }
        if (url.includes('/proactive/log')) return { entries: LOG }
        if (url.includes('/proactive/status')) {
          statusCalls++
          if (statusCalls <= 1) return { running: false, started_at: null, run_id: null, last_result: null, last_error: null }
          if (statusCalls === 2) return { running: true, started_at: '2026-12-13T10:00:00Z', run_id: 'r2', last_result: null, last_error: null }
          return {
            running: false, started_at: null, run_id: null,
            last_result: { scanned: 5, accepted: 1, rejected: 2 },
            last_error: 'DB connection lost',
          }
        }
        return {}
      })

      render(<MemoryRouter><RadarTab onSelectTag={() => {}} /></MemoryRouter>)
      await act(async () => { await vi.advanceTimersByTimeAsync(0) })
      await act(async () => { fireEvent.click(screen.getByText('Запустить сейчас')) })
      await act(async () => { await vi.advanceTimersByTimeAsync(5000) })

      expect(toastErrorMock).toHaveBeenCalledWith('Ошибка забега: DB connection lost')
      expect(toastMock).not.toHaveBeenCalledWith(expect.stringContaining('Забег завершён'))
    } finally {
      vi.useRealTimers()
    }
  })
})
