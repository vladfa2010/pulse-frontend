/**
 * =============================================================================
 * PULSE — ТЗ-278: тесты админ-табы «TimeMachine»
 * =============================================================================
 *
 * Прогон: npx vitest run src/pages/admin/__tests__/timemachine.tz278.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import TimeMachineTab from '@/pages/admin/TimeMachineTab'

const { getMock, toastMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  toastMock: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  adminApi: { get: getMock },
}))
vi.mock('@/hooks/useToast', () => ({
  useToast: () => ({ toast: toastMock, toastError: vi.fn() }),
}))

const FULL_KEY = 'wp9xudTESTKEY00000000000000000000000026-g'

const ONLINE_STATUS = {
  status: 'online',
  key_configured: true,
  key_mask: 'wp9xud…26-g',
  endpoint: 'wss://159.194.201.43.sslip.io/stream',
  transport: 'MessagePack · TLS',
  latency_ms: 42,
  connected_at: new Date(Date.now() - 65_000).toISOString(),
  last_reconnect_at: null,
  reconnect_count: 0,
  backoff_ms: 0,
  last_message_at: new Date().toISOString(),
  messages_total: 10,
  deltas_applied: 6,
  deltas_dropped_stale: 1,
  evictions_total: 0,
  streams: [
    { product: 'level2monsters', version: 1, partition: 'all', mode: 'snapshot + add/update/remove', last_seq: 101, updated_at: new Date().toISOString(), row_count: 2 },
    { product: 'leaders', version: 1, partition: 'all', mode: 'snapshot + replace / 10 min', last_seq: 95, updated_at: new Date().toISOString(), row_count: 3 },
  ],
}

const MONSTERS = {
  updated_at: new Date().toISOString(),
  rows: [
    { symbol: 'STSBP@MISX', side: 'bid', price: '3.985', size: '10722', mult: 15.09 },
    { symbol: 'GTRK@MISX', side: 'ask', price: '38.2', size: '8886', mult: 12.5 },
  ],
}

const LEADERS = {
  updated_at: new Date().toISOString(),
  rows: [
    { symbol: 'GTRK@MISX', pct: 9.77, last: 38.2, change: 3.4, turnover: 12090976, volume: 322800 },
    { symbol: 'UPRO@MISX', pct: 1.2, last: 1.0, change: 0.01, turnover: 50000, volume: 5000 },
    { symbol: 'SBER@MISX', pct: -2.35, last: 270.5, change: -6.5, turnover: 950000000, volume: 1200000 },
  ],
}

function mockApi(overrides: Record<string, any> = {}) {
  getMock.mockImplementation(async (path: string) => {
    if (path === '/api/admin/timemachine/status') {
      if (overrides.status instanceof Error) throw overrides.status
      return overrides.status ?? ONLINE_STATUS
    }
    if (path === '/api/admin/timemachine/monsters') {
      if (overrides.monstersError) throw overrides.monstersError
      return overrides.monsters ?? MONSTERS
    }
    if (path === '/api/admin/timemachine/leaders') return overrides.leaders ?? LEADERS
    throw new Error(`unexpected ${path}`)
  })
}

describe('TimeMachineTab (ТЗ-278)', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    Object.defineProperty(document, 'visibilityState', { value: 'visible', writable: true, configurable: true })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
  })

  it('обзор: статус online, маска ключа без полного ключа, задержка и потоки', async () => {
    mockApi()
    const { container } = render(<TimeMachineTab />)

    await waitFor(() => expect(screen.getByText(/Подключено · 2 потока/)).toBeTruthy())
    expect(screen.getByText('wp9xud…26-g')).toBeTruthy()
    expect(container.innerHTML).not.toContain(FULL_KEY)
    expect(screen.getByText('42 мс')).toBeTruthy()
    expect(screen.getByText('level2monsters')).toBeTruthy()
    expect(screen.getByText('leaders')).toBeTruthy()
    expect(screen.queryByRole('button', { name: /показать полный/i })).toBeNull()
  })

  it('задержка скрыта, пока latency_ms не пришла от бэкенда', async () => {
    const st = { ...ONLINE_STATUS } as any
    delete st.latency_ms
    mockApi({ status: st })
    render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getByText('Соединение')).toBeTruthy())
    expect(screen.queryByText(/Задержка/)).toBeNull()
  })

  it('disabled → «TimeMachine не настроен»', async () => {
    mockApi({ status: { ...ONLINE_STATUS, status: 'disabled', key_configured: false, key_mask: null } })
    render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getByText('TimeMachine не настроен')).toBeTruthy())
  })

  it('auth_error → красный баннер 401 на всех суб-табах, таблицы не рендерятся и не запрашиваются', async () => {
    mockApi({ status: { ...ONLINE_STATUS, status: 'auth_error' } })
    render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getByText(/Ключ фабрики отклонён \(401\)/)).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: /Монстры стакана/ }))
    expect(screen.queryByText('STSBP')).toBeNull()
    expect(getMock.mock.calls.some(([p]) => p === '/api/admin/timemachine/monsters')).toBe(false)
  })

  it('403 → «Нет доступа», опрос останавливается', async () => {
    vi.useFakeTimers()
    mockApi({ status: Object.assign(new Error('Admin access required'), { status: 403 }) })
    render(<TimeMachineTab />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('Нет доступа')).toBeTruthy()
    const calls = getMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(15000) })
    expect(getMock.mock.calls.length).toBe(calls)
  })

  it('монстры: ожидание снапшота → строки с форматированием строковых price/size и вспышкой update', async () => {
    vi.useFakeTimers()
    let snapshotReady = false
    getMock.mockImplementation(async (path: string) => {
      if (path === '/api/admin/timemachine/status') return ONLINE_STATUS
      if (path === '/api/admin/timemachine/monsters') {
        return snapshotReady ? MONSTERS : { rows: [], updated_at: null }
      }
      return LEADERS
    })
    const { container } = render(<TimeMachineTab />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    fireEvent.click(screen.getByRole('button', { name: /Монстры стакана/ }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('Ожидание первого снапшота…')).toBeTruthy()

    snapshotReady = true
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(screen.getByText('STSBP')).toBeTruthy()
    expect(screen.getAllByText('MISX').length).toBe(2)
    expect(screen.getByText(/10\s722/)).toBeTruthy()
    expect(screen.getByText('×15,09')).toBeTruthy()
    expect(screen.getByText('BID')).toBeTruthy()
    expect(screen.getByText('ASK')).toBeTruthy()

    // Вторая порция: у STSBP изменился size → вспышка update
    getMock.mockImplementation(async (path: string) => {
      if (path === '/api/admin/timemachine/status') return ONLINE_STATUS
      if (path === '/api/admin/timemachine/monsters') {
        return { ...MONSTERS, rows: [{ ...MONSTERS.rows[0], size: '12000' }, MONSTERS.rows[1]] }
      }
      return LEADERS
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    const highlighted = container.querySelector('tr[style*="rgba(52, 211, 153"]')
    expect(highlighted?.textContent).toContain('STSBP')
  })

  it('reconnecting → последние данные видны с пометкой «на момент обрыва»', async () => {
    mockApi({ status: { ...ONLINE_STATUS, status: 'reconnecting', backoff_ms: 4000 } })
    render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getAllByText(/Переподключение…/).length).toBeGreaterThan(0))

    fireEvent.click(screen.getByRole('button', { name: /Монстры стакана/ }))
    await waitFor(() => expect(screen.getByText(/данные на момент обрыва/)).toBeTruthy())
    expect(screen.getByText('STSBP')).toBeTruthy()
  })

  it('лидеры: секции «Победители» и «Проигравшие», знаки процентов', async () => {
    mockApi()
    render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getByText(/Подключено · 2 потока/)).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: /Лидеры рынка/ }))
    await waitFor(() => expect(screen.getByText('Победители (2)')).toBeTruthy())
    expect(screen.getByText('Проигравшие (1)')).toBeTruthy()
    expect(screen.getByText('+9,77%')).toBeTruthy()
    expect(screen.getByText('-2,35%')).toBeTruthy()
    expect(screen.getByText('12,09 млн ₽')).toBeTruthy()
  })

  it('polling останавливается на скрытой вкладке и возобновляется при возврате', async () => {
    vi.useFakeTimers()
    mockApi()
    render(<TimeMachineTab />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const initialCalls = getMock.mock.calls.length

    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(getMock.mock.calls.length).toBe(initialCalls + 1)

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', writable: true, configurable: true })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(20000)
    })
    expect(getMock.mock.calls.length).toBe(initialCalls + 1)

    Object.defineProperty(document, 'visibilityState', { value: 'visible', writable: true, configurable: true })
    await act(async () => {
      document.dispatchEvent(new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(0)
    })
    expect(getMock.mock.calls.length).toBe(initialCalls + 2)
  })
})
