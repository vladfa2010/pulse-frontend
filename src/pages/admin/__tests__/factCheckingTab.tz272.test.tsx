/**
 * =============================================================================
 * PULSE — ТЗ-272: тесты админ-табы «Фактчекинг» (структурные ошибки)
 * =============================================================================
 * Прогон: npx vitest run src/pages/admin/__tests__/factCheckingTab.tz272.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import FactCheckingTab from '@/pages/admin/FactCheckingTab'
import {
  formatErrorBadgeCode,
  formatErrorSummaryLabel,
  categoryLabel,
  stageLabel,
  buildFactCheckCsv,
} from '@/lib/admin/factCheckErrorFormat'

const { getMock, toastMock, toastErrorMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  toastMock: vi.fn(),
  toastErrorMock: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  adminApi: { get: getMock, delete: vi.fn() },
}))
vi.mock('@/hooks/useToast', () => ({
  useToast: () => ({ toast: toastMock, toastError: toastErrorMock }),
}))
vi.mock('recharts', () => ({
  BarChart: () => null, Bar: () => null, LineChart: () => null, Line: () => null,
  XAxis: () => null, YAxis: () => null, Tooltip: () => null, ResponsiveContainer: () => null,
  CartesianGrid: () => null, Legend: () => null,
}))

const LONG_ERR = 'Сырой текст ошибки 503 node-17 '.repeat(20).trim()

const STATS = {
  period_days: 30,
  totals: {
    checks: 20, completed: 5, failed: 15, cached: 0, success_rate: 0.25, cache_rate: 0,
    tokens_input: 1000, tokens_output: 200, cost_llm_usd: 0.5, cost_total_usd: 1.2,
    avg_tokens_input: 50, avg_tokens_output: 10, avg_duration_sec: 12, retried_share: 0.5,
  },
  stage_avgs: {},
  daily: [],
  top_users: [],
  errors: [
    { category: 'provider_down', engine: 'kimi', http_code: 503, count: 12, sample_message: 'Полный сырой текст 503 с id 998877', last_at: '2026-12-21T10:00:00Z' },
    { category: 'unknown', engine: null, http_code: null, count: 3, sample_message: 'Старая ошибка legacy', last_at: '2026-12-20T10:00:00Z' },
  ],
}

const ROW_503 = {
  session_id: 's-503', started_at: '2026-12-21T10:00:00Z', completed_at: '2026-12-21T10:01:00Z', status: 'failed',
  user_email: 'u@t.ru', user_username: null, news_title: 'Новость один', news_id: 'n-1', news_url: 'https://example.com/1',
  cached: false, tokens_input: 100, tokens_output: 50, error_message: LONG_ERR,
  error_category: 'provider_down', error_engine: 'kimi', error_http_code: 503, error_retryable: true,
  attempts: 2, duration_sec: 12, cost_usd: 0.0123, model: 'kimi-k2.6',
}

const ROW_LEGACY = {
  ...ROW_503,
  session_id: 's-legacy', news_title: 'Старая новость',
  error_message: 'Старая ошибка legacy', error_category: 'unknown',
  error_engine: null, error_http_code: null, error_retryable: null,
}

const DETAIL_503 = {
  ...ROW_503,
  sources_count: 0, final_verdict: null, final_confidence: null, final_reasoning: null,
  tokens_breakdown: null, sources: [],
  error_info: {
    stage: 'analysis', engine: 'kimi', http_code: 503, retryable: true, category: 'provider_down',
    message: LONG_ERR,
    engines: [
      { engine: 'kimi', status: 'error', sources: 0, error: '503 upstream unavailable' },
      { engine: 'yandex_ru', status: 'ok', sources: 5 },
    ],
  },
}

const DETAIL_LEGACY = {
  ...ROW_LEGACY,
  sources_count: 0, final_verdict: null, final_confidence: null, final_reasoning: null,
  tokens_breakdown: null, sources: [], error_info: null,
}

function mockApi(detailOverride?: any) {
  getMock.mockImplementation((url: string) => {
    if (url.startsWith('/api/admin/fact-checking/stats')) return Promise.resolve(STATS)
    if (url.startsWith('/api/admin/fact-checking/list')) {
      return Promise.resolve({ rows: [ROW_503, ROW_LEGACY], total: 2, page: 1, page_size: 50 })
    }
    if (url === '/api/admin/fact-checking/s-503') return Promise.resolve(detailOverride || DETAIL_503)
    if (url === '/api/admin/fact-checking/s-legacy') return Promise.resolve(DETAIL_LEGACY)
    return Promise.reject(new Error(`unexpected url ${url}`))
  })
}

describe('ТЗ-272: FactCheckingTab структурные ошибки', () => {
  beforeEach(() => {
    getMock.mockReset()
    mockApi()
  })
  afterEach(() => {
    cleanup()
    vi.restoreAllMocks()
  })

  it('чистые форматтеры не выводят null/undefined и дают нужные подписи', () => {
    expect(formatErrorSummaryLabel({ category: 'provider_down', engine: 'kimi', http_code: 503 })).toBe('Провайдер недоступен · kimi, HTTP 503')
    expect(formatErrorSummaryLabel({ category: 'unknown', engine: null, http_code: null })).toBe('Прочее')
    expect(formatErrorSummaryLabel({})).toBe('Прочее')
    expect(formatErrorSummaryLabel({ category: 'timeout', engine: null, http_code: 504 })).toBe('Таймаут, HTTP 504')
    expect(formatErrorBadgeCode({ category: 'provider_down', engine: 'kimi', http_code: 503 })).toBe('provider_down · kimi · 503')
    expect(formatErrorBadgeCode({})).toBe('unknown')
    expect(categoryLabel('rate_limited')).toBe('Лимит запросов')
    expect(stageLabel('preflight')).toBe('Проверка текста')
    expect(stageLabel('analysis')).toBe('Анализ')
  })

  it('buildFactCheckCsv: новые 3 колонки в конце, старые сохранены', () => {
    const { head, lines } = buildFactCheckCsv([ROW_503])
    expect(head.slice(0, 11)).toEqual(['Дата', 'Пользователь', 'Новость', 'Статус', 'Кэш', 'Токены in', 'Токены out', '$', 'Длительность, с', 'Попытки', 'Ошибка'])
    expect(head.slice(11)).toEqual(['error_category', 'error_engine', 'error_http_code'])
    expect(lines[0].endsWith(',provider_down,kimi,503')).toBe(true)
  })

  it('сводка ошибок и бейджи в колонке «Статус» без новой колонки и без null', async () => {
    const { container } = render(<FactCheckingTab />)
    await screen.findByText('Провайдер недоступен · kimi, HTTP 503')
    expect(screen.getByText('Провайдер недоступен · kimi, HTTP 503').parentElement?.getAttribute('title')).toBe('Полный сырой текст 503 с id 998877')

    const prichoe = screen.getByText('Прочее')
    expect(prichoe.textContent).not.toContain('null')
    expect(screen.queryByText(/null/i)).toBeNull()

    expect(container.querySelectorAll('thead tr:first-child th')).toHaveLength(9)
    expect(screen.getByText('provider_down · kimi · 503')).toBeTruthy()
    expect(screen.getByText('unknown')).toBeTruthy()
  })

  it('детальная модалка: бейджи этап/движок/HTTP/Retry LLM + полный текст + Движки до падения', async () => {
    render(<FactCheckingTab />)
    await screen.findByText('Новость один')
    fireEvent.click(screen.getByText('Новость один').closest('tr')!)

    await screen.findByText('Движки до падения')
    expect(screen.getByText('Этап: Анализ')).toBeTruthy()
    expect(screen.getByText('Движок: kimi')).toBeTruthy()
    expect(screen.getByText('HTTP: 503')).toBeTruthy()
    expect(screen.getByText('Retry LLM: да')).toBeTruthy()
    expect(screen.getByText(LONG_ERR)).toBeTruthy()
    expect(screen.getByText('503 upstream unavailable')).toBeTruthy()
    expect(screen.getByText('yandex_ru')).toBeTruthy()
  })

  it('legacy detail (error_info=null) не падает и показывает «Прочее» без «Retry LLM: да»', async () => {
    render(<FactCheckingTab />)
    await screen.findByText('Старая новость')
    fireEvent.click(screen.getByText('Старая новость').closest('tr')!)

    await screen.findByText('Retry LLM: —')
    expect(screen.getByText('Этап: Неизвестный этап')).toBeTruthy()
    expect(screen.getByText('HTTP: —')).toBeTruthy()
    expect(screen.getByText('Старая ошибка legacy', { selector: 'div' })).toBeTruthy()
    expect(screen.queryByText('Движки до падения')).toBeNull()
  })

  it('CSV кнопка выгружает файл с новыми колонками', async () => {
    const blobParts: string[] = []
    const origCreate = URL.createObjectURL
    const origRevoke = URL.revokeObjectURL
    ;(URL as any).createObjectURL = (blob: Blob) => {
      blobParts.push('captured')
      ;(blob as any).__captured = true
      return 'blob:test'
    }
    ;(URL as any).revokeObjectURL = () => {}
    const clicks: string[] = []
    const origClick = HTMLAnchorElement.prototype.click
    HTMLAnchorElement.prototype.click = function () { clicks.push(this.download) }
    try {
      render(<FactCheckingTab />)
      await screen.findByText('CSV')
      // Захватываем Blob конструктором через spy
      const origBlob = globalThis.Blob
      let savedBlob: Blob | null = null
      ;(globalThis as any).Blob = class extends origBlob {
        constructor(parts?: BlobPart[], opts?: BlobPropertyBag) {
          super(parts, opts)
          savedBlob = this
        }
      }
      try {
        fireEvent.click(screen.getByText('CSV'))
        await waitFor(() => expect(clicks.length).toBe(1))
      } finally {
        ;(globalThis as any).Blob = origBlob
      }
      expect(savedBlob).not.toBeNull()
      const text = await savedBlob!.text()
      expect(text).toContain('error_category,error_engine,error_http_code')
      expect(text).toContain('provider_down,kimi,503')
      expect(text).toContain('Дата,Пользователь')
    } finally {
      ;(URL as any).createObjectURL = origCreate
      ;(URL as any).revokeObjectURL = origRevoke
      HTMLAnchorElement.prototype.click = origClick
      void blobParts
    }
  })
})
