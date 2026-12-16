/**
 * =============================================================================
 * PULSE — ТЗ-278: тесты админ-табы «TimeMachine» (включая правки UX/TL-ревью)
 * =============================================================================
 *
 * Прогон: npx vitest run src/pages/admin/__tests__/timemachine.tz278.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import TimeMachineTab from '@/pages/admin/TimeMachineTab'

const { getMock, toastMock, toastErrorMock } = vi.hoisted(() => ({
  getMock: vi.fn(),
  toastMock: vi.fn(),
  toastErrorMock: vi.fn(),
}))

vi.mock('@/lib/api', () => ({
  adminApi: { get: getMock },
}))
vi.mock('@/hooks/useToast', () => ({
  useToast: () => ({ toast: toastMock, toastError: toastErrorMock }),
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
  disconnected_at: null,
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

  it('обзор: статус online, маска ключа без полного ключа, задержка, seq потоков и склонение', async () => {
    mockApi()
    const { container } = render(<TimeMachineTab />)

    await waitFor(() => expect(screen.getByText(/Подключено · 2 потока/)).toBeTruthy())
    expect(screen.getByText('wp9xud…26-g')).toBeTruthy()
    expect(container.innerHTML).not.toContain(FULL_KEY)
    expect(screen.getByText('42 мс')).toBeTruthy()
    expect(screen.getByText('level2monsters')).toBeTruthy()
    expect(screen.getByText('leaders')).toBeTruthy()
    expect(screen.getByText('seq 101')).toBeTruthy()
    expect(screen.getByText('seq 95')).toBeTruthy()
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

  it('auth_error → красный баннер 401 на всех суб-табах, таблицы скрыты и не запрашиваются', async () => {
    mockApi({ status: { ...ONLINE_STATUS, status: 'auth_error' } })
    render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getByText(/Ключ фабрики отклонён \(401\)/)).toBeTruthy())

    fireEvent.click(screen.getByRole('tab', { name: /Монстры стакана/ }))
    fireEvent.click(screen.getByRole('tab', { name: /Лидеры рынка/ }))
    expect(screen.queryByText('STSBP')).toBeNull()
    expect(screen.queryByText('GTRK')).toBeNull()
    expect(getMock.mock.calls.some(([p]) => p === '/api/admin/timemachine/monsters')).toBe(false)
    expect(getMock.mock.calls.some(([p]) => p === '/api/admin/timemachine/leaders')).toBe(false)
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

  it('монстры: ожидание снапшота → строки, первый снапшот без вспышки, затем вспышки update/add/remove', async () => {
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

    fireEvent.click(screen.getByRole('tab', { name: /Монстры стакана/ }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText('Ожидание первого снапшота…')).toBeTruthy()

    snapshotReady = true
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(screen.getByText('STSBP')).toBeTruthy()
    expect(screen.getAllByText('MISX').length).toBe(2)
    expect(screen.getByText(/10\s722/)).toBeTruthy()
    expect(screen.getByText('×15,09')).toBeTruthy()
    expect(container.querySelector('tr[style*="rgba(52, 211, 153"]')).toBeNull()

    // update у STSBP + add UPRO + remove GTRK
    getMock.mockImplementation(async (path: string) => {
      if (path === '/api/admin/timemachine/status') return ONLINE_STATUS
      if (path === '/api/admin/timemachine/monsters') {
        return {
          ...MONSTERS,
          rows: [
            { ...MONSTERS.rows[0], size: '12000' },
            { symbol: 'UPRO@MISX', side: 'ask', price: '1.0', size: '500', mult: 14.0 },
          ],
        }
      }
      return LEADERS
    })
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    const greenRows = container.querySelectorAll('tr[style*="rgba(52, 211, 153"]')
    expect(greenRows.length).toBe(2)
    const ghost = container.querySelector('tr[style*="rgba(248, 113, 113"]')
    expect(ghost?.textContent).toContain('GTRK')

    await act(async () => { await vi.advanceTimersByTimeAsync(1600) })
    expect(screen.queryByText('GTRK')).toBeNull()
    expect(container.querySelector('tr[style*="rgba(52, 211, 153"]')).toBeNull()
  })

  it('возврат на суб-таб монстров сбрасывает базу вспышек (нет вспышки всей таблицы)', async () => {
    vi.useFakeTimers()
    mockApi()
    const { container } = render(<TimeMachineTab />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    fireEvent.click(screen.getByRole('tab', { name: /Монстры стакана/ }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })

    fireEvent.click(screen.getByRole('tab', { name: /Обзор и ключи/ }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    fireEvent.click(screen.getByRole('tab', { name: /Монстры стакана/ }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(container.querySelector('tr[style*="rgba(52, 211, 153"]')).toBeNull()
    expect(container.querySelector('tr[style*="rgba(248, 113, 113"]')).toBeNull()
  })

  it('reconnecting → последние данные видны с пометкой «на момент обрыва»', async () => {
    mockApi({ status: { ...ONLINE_STATUS, status: 'reconnecting', backoff_ms: 4000, disconnected_at: new Date().toISOString() } })
    render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getAllByText(/Переподключение…/).length).toBeGreaterThan(0))
    expect(screen.getByText('4.0 с')).toBeTruthy()

    fireEvent.click(screen.getByRole('tab', { name: /Монстры стакана/ }))
    await waitFor(() => expect(screen.getByText(/данные на момент обрыва/)).toBeTruthy())
    expect(screen.getByText('STSBP')).toBeTruthy()
  })

  it('пустой снапшот при online (updated_at задан, rows=[]) → «крупных заявок нет», а не ожидание', async () => {
    mockApi({ monsters: { rows: [], updated_at: new Date().toISOString() } })
    render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getByText(/Подключено · 2 потока/)).toBeTruthy())
    fireEvent.click(screen.getByRole('tab', { name: /Монстры стакана/ }))
    await waitFor(() => expect(screen.getByText(/Сейчас крупных заявок нет/)).toBeTruthy())
    expect(screen.queryByText('Ожидание первого снапшота…')).toBeNull()
  })

  it('429 → плашка лимита, опрос продолжается, после успеха плашка скрывается', async () => {
    vi.useFakeTimers()
    let limited = true
    getMock.mockImplementation(async (path: string) => {
      if (path === '/api/admin/timemachine/status') {
        if (limited) throw Object.assign(new Error('429'), { status: 429 })
        return ONLINE_STATUS
      }
      return MONSTERS
    })
    render(<TimeMachineTab />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getByText(/Превышен лимит запросов/)).toBeTruthy()

    limited = false
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.queryByText(/Превышен лимит запросов/)).toBeNull()
  })

  it('сетевой обрыв/таймаут → плашка «Нет связи с сервером» вместо вечного спиннера, восстановление', async () => {
    vi.useFakeTimers()
    let offline = true
    getMock.mockImplementation(async () => {
      if (offline) throw Object.assign(new Error('Сервер не отвечает'), { isTransportError: true })
      return ONLINE_STATUS
    })
    render(<TimeMachineTab />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(screen.getAllByText(/Нет связи с сервером/).length).toBeGreaterThan(0)
    expect(screen.getByText(/Не удалось загрузить статус/)).toBeTruthy()

    offline = false
    await act(async () => { await vi.advanceTimersByTimeAsync(5000) })
    expect(screen.queryByText(/Нет связи с сервером/)).toBeNull()
    expect(screen.getByText(/Подключено · 2 потока/)).toBeTruthy()
  })

  it('лидеры: секции, нейтральный ноль/-0, миллиарды оборота, скрытие пустой секции, дубли symbol', async () => {
    mockApi({
      leaders: {
        updated_at: new Date().toISOString(),
        rows: [
          { symbol: 'DUP@MISX', pct: 5, last: 10, change: 0.5, turnover: 50_000_000_000, volume: 100 },
          { symbol: 'DUP@MISX', pct: -0, last: 10, change: 0, turnover: 1000, volume: 100 },
          { symbol: 'ZERO@MISX', pct: 0, last: 10, change: 0, turnover: null, volume: 100 },
        ],
      },
    })
    render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getByText(/Подключено · 2 потока/)).toBeTruthy())
    fireEvent.click(screen.getByRole('tab', { name: /Лидеры рынка/ }))

    await waitFor(() => expect(screen.getByText('Победители (3)')).toBeTruthy())
    expect(screen.queryByText(/Проигравшие/)).toBeNull()
    expect(screen.getAllByText('DUP').length).toBe(2)
    expect(screen.getAllByText('0%').length).toBe(2)
    expect(screen.getByText('50 млрд ₽')).toBeTruthy()
    expect(screen.getByText('—')).toBeTruthy()
  })

  it('копирование маски: clipboard API и fallback на execCommand', async () => {
    const writeText = vi.fn(async () => {})
    Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
    mockApi()
    const { unmount } = render(<TimeMachineTab />)
    await waitFor(() => expect(screen.getByText('wp9xud…26-g')).toBeTruthy())

    fireEvent.click(screen.getByRole('button', { name: /Копировать маску/ }))
    await waitFor(() => expect(writeText).toHaveBeenCalledWith('wp9xud…26-g'))
    expect(toastMock).toHaveBeenCalledWith('Маска ключа скопирована')

    Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true })
    const execMock = vi.fn().mockReturnValue(true)
    ;(document as any).execCommand = execMock
    fireEvent.click(screen.getByRole('button', { name: /Копировать маску/ }))
    await waitFor(() => expect(execMock).toHaveBeenCalledWith('copy'))
    delete (document as any).execCommand
    unmount()
  })

  it('быстрое hidden→visible во время летящего запроса не создаёт параллельных цепочек', async () => {
    vi.useFakeTimers()
    let resolveFirst!: (v: any) => void
    let statusCalls = 0
    getMock.mockImplementation((path: string) => {
      if (path === '/api/admin/timemachine/status') {
        statusCalls++
        if (statusCalls === 1) return new Promise((r) => { resolveFirst = r })
        return Promise.resolve(ONLINE_STATUS)
      }
      return Promise.resolve(MONSTERS)
    })
    render(<TimeMachineTab />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(statusCalls).toBe(1)

    Object.defineProperty(document, 'visibilityState', { value: 'hidden', writable: true, configurable: true })
    fireEvent(document, new Event('visibilitychange'))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', writable: true, configurable: true })
    await act(async () => {
      fireEvent(document, new Event('visibilitychange'))
      await vi.advanceTimersByTimeAsync(100)
    })
    expect(statusCalls).toBe(1)

    await act(async () => {
      resolveFirst(ONLINE_STATUS)
      await vi.advanceTimersByTimeAsync(5000)
    })
    expect(statusCalls).toBe(2)
  })

  it('polling останавливается на скрытой вкладке, размонтировании и переключает интервал по суб-табу', async () => {
    vi.useFakeTimers()
    mockApi()
    const { unmount } = render(<TimeMachineTab />)
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    expect(getMock.mock.calls.some(([p]) => p === '/api/admin/timemachine/monsters')).toBe(false)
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

    fireEvent.click(screen.getByRole('tab', { name: /Лидеры рынка/ }))
    await act(async () => { await vi.advanceTimersByTimeAsync(0) })
    const leadersCalls = getMock.mock.calls.filter(([p]) => p === '/api/admin/timemachine/leaders').length
    await act(async () => { await vi.advanceTimersByTimeAsync(2000) })
    expect(getMock.mock.calls.filter(([p]) => p === '/api/admin/timemachine/leaders').length).toBe(leadersCalls)
    await act(async () => { await vi.advanceTimersByTimeAsync(8000) })
    expect(getMock.mock.calls.filter(([p]) => p === '/api/admin/timemachine/leaders').length).toBe(leadersCalls + 1)

    unmount()
    const afterUnmount = getMock.mock.calls.length
    await act(async () => { await vi.advanceTimersByTimeAsync(30000) })
    expect(getMock.mock.calls.length).toBe(afterUnmount)
  })
})
