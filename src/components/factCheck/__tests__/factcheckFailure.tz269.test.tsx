/**
 * =============================================================================
 * PULSE — ТЗ-269: провалившиеся фактчеки — бейдж, диагноз в модалке, notFound
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/factCheck/__tests__/factcheckFailure.tz269.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, waitFor, cleanup } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import { FactCheckDetailModal } from '@/components/factCheck/FactCheckDetailModal'
import { FactCheckRequestCard } from '@/components/factCheck/FactCheckRequestCard'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'
import type { FactCheckListItem, FactCheckResultV4 } from '@/types/factCheck'

function renderModal(item: FactCheckListItem, onClose: () => void = () => {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter>
        <FactCheckDetailModal item={item} onClose={onClose} />
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

vi.mock('@/lib/api', () => ({
  api: { get: vi.fn(), post: vi.fn() },
  adminApi: { delete: vi.fn() },
}))

vi.mock('@/hooks/useAuth', () => ({ useAuth: vi.fn() }))
vi.mock('@/hooks/useToast', () => ({
  useToast: () => ({ toast: vi.fn(), toastError: vi.fn() }),
}))
vi.mock('@/components/factCheck/ShareFactCheckButton', () => ({ default: () => null }))
vi.mock('@/components/factCheck/ResultTabs', () => ({
  ResultTabs: ({ result }: { result: FactCheckResultV4 }) => (
    <div data-testid="result-tabs">Вердикт: {result.assessment.credibility_label}</div>
  ),
}))

const checkedResult: FactCheckResultV4 = {
  version: 4,
  analysis: 'Анализ',
  sources: [],
  assessment: {
    credibility_score: 85,
    credibility_label: 'Высокая',
    tone: 'нейтральная',
    facts_verified: 'да',
    has_opinion_bias: false,
    missing_context: '',
    manipulation_risks: '',
    verdict: 'Вердикт',
  },
  checked_at: '2026-12-10T10:00:00.000Z',
  model: 'kimi',
  error: null,
}

function makeItem(overrides: Partial<FactCheckListItem> = {}): FactCheckListItem {
  return {
    id: 'n1',
    kind: 'news',
    title: 'Тестовая новость',
    status: 'failed',
    result: null,
    created_at: '2026-12-10T10:00:00.000Z',
    ...overrides,
  }
}

describe('ТЗ-269: модалка провалившейся проверки', () => {
  beforeEach(() => {
    vi.mocked(useAuth).mockReturnValue({ isLoggedIn: true, user: { isAdmin: false } } as any)
    vi.mocked(api.post).mockResolvedValue({ ok: true })
  })
  afterEach(() => {
    cleanup()
    vi.clearAllMocks()
  })

  it('новость failed + техническая ошибка → диагноз без сырого env в основном тексте, без замка', async () => {
    const item = makeItem({ status: 'failed', error_message: 'KIMI_API_KEY not configured' })
    vi.mocked(api.get).mockResolvedValue(item)

    renderModal(item)

    await waitFor(() => expect(screen.getByText('Проверка не удалась')).toBeTruthy())
    expect(screen.getByText('Технический сбой сервиса проверки. Попробуйте повторить позже.')).toBeTruthy()
    expect(screen.queryByText('Результат недоступен.')).toBeNull()
    expect(screen.queryByText(/Частная проверка/)).toBeNull()
    expect(screen.queryByText('Проверка не найдена или ссылка устарела')).toBeNull()
    expect(screen.getByText('KIMI_API_KEY not configured')).toBeTruthy()
  })

  it('своя ad-hoc failed → русская причина + замок «Частная проверка» сохраняется', async () => {
    const item = makeItem({
      id: 'r1',
      kind: 'request',
      input_type: 'url',
      status: 'failed',
      error_message: 'Не удалось извлечь текст со страницы (меньше 100 символов)',
    })
    vi.mocked(api.get).mockResolvedValue(item)

    renderModal(item)

    await waitFor(() => expect(screen.getByText('Проверка не удалась')).toBeTruthy())
    expect(screen.getByText('Не удалось извлечь текст со страницы (меньше 100 символов)')).toBeTruthy()
    expect(screen.getByText('Частная проверка — видна только вам')).toBeTruthy()
    expect(screen.queryByText('Результат недоступен.')).toBeNull()
  })

  it('404 + результат в карточке → показывается результат, а не «не найдена»', async () => {
    const item = makeItem({ status: 'checked', result: checkedResult })
    vi.mocked(api.get).mockRejectedValue({ status: 404 })

    renderModal(item)

    await waitFor(() => expect(screen.getByTestId('result-tabs')).toBeTruthy())
    expect(screen.getByText('Вердикт: Высокая')).toBeTruthy()
    expect(screen.queryByText('Проверка не найдена или ссылка устарела')).toBeNull()
  })

  it('404 + пустая карточка (deeplink) → «Проверка не найдена или ссылка устарела»', async () => {
    const item = makeItem({ status: 'queued', result: null })
    vi.mocked(api.get).mockRejectedValue({ status: 404 })

    renderModal(item)

    await waitFor(() => expect(screen.getByText('Проверка не найдена или ссылка устарела')).toBeTruthy())
    expect(screen.queryByTestId('result-tabs')).toBeNull()
  })

  it('in_progress без результата → «ещё выполняется», без блока ошибки', async () => {
    const item = makeItem({ status: 'in_progress' })
    vi.mocked(api.get).mockResolvedValue(item)

    renderModal(item)

    await waitFor(() =>
      expect(screen.getByText(/Проверка ещё выполняется/)).toBeTruthy(),
    )
    expect(screen.queryByText('Проверка не удалась')).toBeNull()
  })
})

describe('ТЗ-269: бейдж карточки проверки', () => {
  afterEach(() => cleanup())

  it('status failed без результата → бейдж «Не удалось»', () => {
    render(<FactCheckRequestCard item={makeItem()} onClick={() => {}} />)
    expect(screen.getByText('Не удалось')).toBeTruthy()
  })

  it('checked с вердиктом → бейджа «Не удалось» нет, показан score', () => {
    render(
      <FactCheckRequestCard
        item={makeItem({ status: 'checked', result: checkedResult })}
        onClick={() => {}}
      />,
    )
    expect(screen.queryByText('Не удалось')).toBeNull()
    expect(screen.getByText('85/100')).toBeTruthy()
  })

  it('in_progress → «Проверяется», бейджа «Не удалось» нет', () => {
    render(<FactCheckRequestCard item={makeItem({ status: 'in_progress' })} onClick={() => {}} />)
    expect(screen.getByText('Проверяется')).toBeTruthy()
    expect(screen.queryByText('Не удалось')).toBeNull()
  })
})
