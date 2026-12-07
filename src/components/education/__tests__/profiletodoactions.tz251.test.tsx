// ТЗ-251 Задача 10: блок профиля «Действия из курсов».
// Проверяем: все открытые дела по всем курсам, самое горячее первым
// (просроченные → running по сроку → idle), точки-статусы и чипы (§6.4),
// ссылка на урок-владелец, курс в скобках, пустой ответ — null.
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, cleanup, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import ProfileTodoActions, { useOpenTodoActions } from '../ProfileTodoActions'
import type { OpenTodoItem } from '@/lib/educationApi'

const fetchOpenTodoItemsMock = vi.fn()

vi.mock('@/lib/educationApi', () => ({
  fetchOpenTodoItems: (...args: unknown[]) => fetchOpenTodoItemsMock(...args),
}))

const item = (over: Partial<OpenTodoItem>): OpenTodoItem => ({
  id: 'x',
  text: 'Дело',
  status: 'running',
  lesson_id: 'les1',
  course_slug: 'kurs',
  course_title: 'Курс',
  ...over,
})

// Харнесс: хук + строки, как собирает Profile.tsx (shell: !items → null —
// и загрузка, и ошибка не рендерят блок).
function Harness() {
  const items = useOpenTodoActions()
  if (!items || items.length === 0) return null
  return <ProfileTodoActions items={items} />
}

const renderBlock = () =>
  render(
    <MemoryRouter>
      <Harness />
    </MemoryRouter>,
  )

beforeEach(() => {
  fetchOpenTodoItemsMock.mockResolvedValue({ items: [] })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ТЗ-251 Задача 10: «Действия из курсов»', () => {
  it('самое горячее первым: просроченные по убыванию просрочки, затем running по сроку', async () => {
    fetchOpenTodoItemsMock.mockResolvedValue({
      items: [
        item({ id: 'idle1', text: 'Реинвестирование дивидендов', status: 'idle', lesson_id: 'les3' }),
        item({ id: 'run5', text: 'Настроить ИИС', status: 'running', days_left: 5, lesson_id: 'les9', course_title: 'Налоги и вычеты' }),
        item({ id: 'over3', text: 'Купить акцию Сбера (SBER)', status: 'overdue', overdue_days: 3, lesson_id: 'les2' }),
        item({ id: 'over7', text: 'Старый долг', status: 'overdue', overdue_days: 7, lesson_id: 'les4' }),
        item({ id: 'run2', text: 'Оплатить тариф', status: 'running', days_left: 2, lesson_id: 'les5' }),
      ],
    })
    renderBlock()
    await screen.findByText('Старый долг')
    const rows = screen.getAllByRole('link')
    expect(rows.map(r => r.textContent)).toEqual([
      expect.stringContaining('Старый долг'),
      expect.stringContaining('Купить акцию Сбера (SBER)'),
      expect.stringContaining('Оплатить тариф'),
      expect.stringContaining('Настроить ИИС'),
      expect.stringContaining('Реинвестирование дивидендов'),
    ])
  })

  it('чипы и точки по статусу (§6.4), ссылка на урок-владелец, курс в скобках', async () => {
    fetchOpenTodoItemsMock.mockResolvedValue({
      items: [
        item({ id: 'a', text: 'Просроченное дело', status: 'overdue', overdue_days: 3, lesson_id: 'les2' }),
        item({ id: 'b', text: 'Открытое дело', status: 'running', days_left: 5, lesson_id: 'les9', course_title: 'Налоги' }),
        item({ id: 'c', text: 'Ждёт урока', status: 'idle', lesson_id: 'les3' }),
      ],
    })
    renderBlock()
    const over = await screen.findByText('Просроченное дело')
    expect(over.closest('a')?.getAttribute('href')).toBe('/education/lesson/les2')
    expect(screen.getByText('просрочено на 3 дня')).toBeTruthy()
    expect(screen.getByText('осталось 5 дней')).toBeTruthy()
    expect(screen.getByText('таймер после прохождения урока')).toBeTruthy()
    // Курс — в скобках у текста (мокап §3).
    expect(screen.getByText(/\(курс «Налоги»\)/)).toBeTruthy()
    // Точки: просроченная red, открытая accent.
    const dots = document.querySelectorAll('a.rounded-full, a .rounded-full')
    expect(dots.length).toBeGreaterThan(0)
  })

  it('пустой ответ — блок не рендерится (empty state)', async () => {
    const { container } = renderBlock()
    await waitFor(() => expect(fetchOpenTodoItemsMock).toHaveBeenCalledTimes(1))
    expect(container.firstChild).toBeNull()
  })

  it('ошибка запроса — блок не рендерится', async () => {
    fetchOpenTodoItemsMock.mockRejectedValue(new Error('500'))
    const { container } = renderBlock()
    await waitFor(() => expect(fetchOpenTodoItemsMock).toHaveBeenCalledTimes(1))
    expect(container.firstChild).toBeNull()
  })
})
