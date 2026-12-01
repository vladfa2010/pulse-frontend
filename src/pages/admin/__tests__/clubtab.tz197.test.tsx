// TZ-197-club Задача 6 (v2) + ТЗ-241: админ-таба «Клуб» — счётчики, таблица,
// поиск юзера для ручной выдачи, карточка-подтверждение, модалка уведомления.
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import ClubTab from '../ClubTab'

// ─── Моки ────────────────────────────────────────────────────────────────────
const adminApiMocks = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn() }))
const toastMocks = vi.hoisted(() => ({ toast: vi.fn(), toastError: vi.fn() }))

vi.mock('@/lib/api', () => ({
  adminApi: adminApiMocks,
  notifyClub: vi.fn(),
}))

vi.mock('@/hooks/useToast', () => ({
  useToast: () => ({ toast: toastMocks.toast, toastError: toastMocks.toastError }),
}))

// ─── Фикстуры ────────────────────────────────────────────────────────────────
const MEMBERS = [
  {
    user_id: 'u1', email: 'member@test.ru', username: 'ivan',
    subscription_plan: 'club', subscription_expires_at: '2027-01-01T00:00:00.000Z',
    status: 'member', is_manual: false, manual_revoked_at: null,
    tg_user_id: '777001', invited_at: '2026-10-19T10:00:00.000Z',
    joined_at: '2026-10-20T12:00:00.000Z', kicked_at: null, kick_reason: null,
  },
  {
    user_id: 'u2', email: 'invited@test.ru', username: 'petr',
    subscription_plan: 'plus', subscription_expires_at: '2026-11-01T00:00:00.000Z',
    status: 'invited', is_manual: false, manual_revoked_at: null,
    tg_user_id: null, invited_at: '2026-10-25T10:00:00.000Z',
    joined_at: null, kicked_at: null, kick_reason: null,
  },
  {
    user_id: 'u3', email: 'kicked@test.ru', username: 'anna',
    subscription_plan: 'club', subscription_expires_at: '2026-09-01T00:00:00.000Z',
    status: 'kicked', is_manual: false, manual_revoked_at: null,
    tg_user_id: '777003', invited_at: '2026-08-01T10:00:00.000Z',
    joined_at: '2026-08-02T12:00:00.000Z', kicked_at: '2026-10-01T10:00:00.000Z',
    kick_reason: 'subscription_expired',
  },
  {
    user_id: 'u4', email: 'manual@test.ru', username: 'boss',
    subscription_plan: 'free', subscription_expires_at: null,
    status: 'invited', is_manual: true, manual_revoked_at: null,
    tg_user_id: null, invited_at: '2026-10-26T10:00:00.000Z',
    joined_at: null, kicked_at: null, kick_reason: null,
  },
]

const COUNTERS = { members: 1, invited: 2, kicked: 1, manual: 1 }
const MEMBERS_RESPONSE = { members: MEMBERS, counters: COUNTERS }

const SEARCH_USER = { id: 'u-new', email: 'new@test.ru', username: 'New User' }

const err404 = Object.assign(new Error('user_not_found'), { status: 404, data: { error: 'user_not_found' } })

function mockGet(path: string) {
  if (path === '/api/admin/club/members') return Promise.resolve(MEMBERS_RESPONSE)
  if (path.startsWith('/api/admin/education/users-search')) return Promise.resolve([SEARCH_USER])
  if (path === '/api/admin/club/precheck?user_id=u-new') {
    return Promise.resolve({ userId: 'u-new', status: null, manualActive: false, tariffHasClub: false })
  }
  return Promise.reject(new Error(`unexpected GET ${path}`))
}

beforeEach(() => {
  vi.clearAllMocks()
  adminApiMocks.get.mockImplementation(mockGet)
  adminApiMocks.post.mockResolvedValue({ ok: true })
})

afterEach(() => {
  cleanup()
})

async function typeAndPickUser() {
  const input = screen.getByLabelText('Поиск пользователя') as HTMLInputElement
  await userEvent.type(input, 'new')
  await waitFor(() => expect(screen.getByText('new@test.ru')).toBeTruthy(), { timeout: 3000 })
  fireEvent.click(screen.getByText('new@test.ru'))
}

describe('TZ-197-club + ТЗ-241: админ-таба «Клуб»', () => {
  it('таблица: строки членов + счётчики в шапке', async () => {
    render(<ClubTab />)
    await waitFor(() => expect(screen.getByText('member@test.ru')).toBeTruthy())
    expect(screen.getByText('invited@test.ru')).toBeTruthy()
    expect(screen.getByText('kicked@test.ru')).toBeTruthy()
    expect(screen.getByTestId('manual-badge')).toBeTruthy()
    expect(screen.getByText('В канале', { selector: 'p' })).toBeTruthy()
    expect(screen.getByText(/Ручная выдача не снимается аудитом/)).toBeTruthy()
  })

  it('чипы-фильтры: «В канале» показывает только member', async () => {
    render(<ClubTab />)
    await waitFor(() => expect(screen.getByText('member@test.ru')).toBeTruthy())
    fireEvent.click(screen.getByRole('button', { name: 'В канале' }))
    expect(screen.getByText('member@test.ru')).toBeTruthy()
    expect(screen.queryByText('invited@test.ru')).toBeNull()
    expect(screen.queryByText('kicked@test.ru')).toBeNull()
  })

  it('чип «Ручные»: только активные ручные выдачи', async () => {
    render(<ClubTab />)
    await waitFor(() => expect(screen.getByText('manual@test.ru')).toBeTruthy())
    fireEvent.click(screen.getByText('Ручные'))
    expect(screen.getByText('manual@test.ru')).toBeTruthy()
    expect(screen.queryByText('member@test.ru')).toBeNull()
  })

  it('ТЗ-241: поиск и выбор юзера, затем grant', async () => {
    adminApiMocks.post.mockResolvedValue({
      ok: true,
      userId: 'u-new',
      alreadyMember: false,
      notify_channels: { email: true, push: false, telegram: true },
      tariffHasClub: false,
    })
    render(<ClubTab />)
    await waitFor(() => expect(screen.getByText('member@test.ru')).toBeTruthy())

    await typeAndPickUser()

    expect(screen.getByText('New User')).toBeTruthy()
    await waitFor(() => expect(adminApiMocks.get).toHaveBeenCalledWith('/api/admin/club/precheck?user_id=u-new'))

    fireEvent.click(screen.getByText('Выдать доступ'))
    await waitFor(() => expect(adminApiMocks.post).toHaveBeenCalledWith('/api/admin/club/grant', { email: 'new@test.ru' }))
    await waitFor(() => expect(screen.getByText('Доступ выдан. Уведомить?')).toBeTruthy())
  })

  it('ТЗ-241: если нет доступных каналов — модалка не открывается', async () => {
    adminApiMocks.post.mockResolvedValue({
      ok: true,
      userId: 'u-new',
      alreadyMember: false,
      notify_channels: { email: false, push: false, telegram: false },
      tariffHasClub: false,
    })
    render(<ClubTab />)
    await waitFor(() => expect(screen.getByText('member@test.ru')).toBeTruthy())

    await typeAndPickUser()
    fireEvent.click(screen.getByText('Выдать доступ'))

    await waitFor(() => expect(adminApiMocks.post).toHaveBeenCalledWith('/api/admin/club/grant', { email: 'new@test.ru' }))
    expect(screen.queryByText('Доступ выдан. Уведомить?')).toBeNull()
  })

  it('ТЗ-241: предупреждения при выборе юзера с тарифом/статусом', async () => {
    adminApiMocks.get.mockImplementation((path: string) => {
      if (path === '/api/admin/club/members') return Promise.resolve(MEMBERS_RESPONSE)
      if (path.startsWith('/api/admin/education/users-search')) return Promise.resolve([SEARCH_USER])
      if (path === '/api/admin/club/precheck?user_id=u-new') {
        return Promise.resolve({ userId: 'u-new', status: 'member', manualActive: false, tariffHasClub: true })
      }
      return Promise.reject(new Error('unknown'))
    })
    render(<ClubTab />)
    await waitFor(() => expect(screen.getByText('member@test.ru')).toBeTruthy())

    await typeAndPickUser()

    await waitFor(() => expect(screen.getByText(/У пользователя активен тариф с клубом/)).toBeTruthy())
    expect(screen.getByText(/Доступ уже есть/)).toBeTruthy()
  })

  it('grant 404 user_not_found → toastError', async () => {
    adminApiMocks.post.mockRejectedValue(err404)
    render(<ClubTab />)
    await waitFor(() => expect(screen.getByText('member@test.ru')).toBeTruthy())

    await typeAndPickUser()
    fireEvent.click(screen.getByText('Выдать доступ'))

    await waitFor(() => expect(toastMocks.toastError).toHaveBeenCalledWith('Пользователь с таким email не найден'))
  })

  it('kick: danger-confirm → POST /members/:userId/kick', async () => {
    render(<ClubTab />)
    await waitFor(() => expect(screen.getByText('member@test.ru')).toBeTruthy())

    const row = screen.getByText('member@test.ru').closest('tr') as HTMLElement
    fireEvent.click(within(row).getByText('Исключить'))

    const dialog = screen.getByRole('dialog')
    expect(dialog.textContent).toContain('Исключить из канала?')
    expect(adminApiMocks.post).not.toHaveBeenCalled()

    fireEvent.click(within(dialog).getByText('Исключить'))
    await waitFor(() =>
      expect(adminApiMocks.post).toHaveBeenCalledWith('/api/admin/club/members/u1/kick', {}),
    )
    await waitFor(() => expect(toastMocks.toast).toHaveBeenCalledWith('member@test.ru исключён из канала'))
  })

  it('revoke-manual: confirm → POST /members/:userId/revoke-manual', async () => {
    render(<ClubTab />)
    await waitFor(() => expect(screen.getByText('manual@test.ru')).toBeTruthy())
    fireEvent.click(screen.getByText('Отозвать ручную выдачу'))
    const dialog = screen.getByRole('dialog')
    fireEvent.click(within(dialog).getByText('Отозвать'))
    await waitFor(() =>
      expect(adminApiMocks.post).toHaveBeenCalledWith('/api/admin/club/members/u4/revoke-manual', {}),
    )
  })
})
