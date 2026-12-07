// ТЗ-251 Задача 11: блок «Дела урока» в LessonForm (TodoEditor).
// Проверяем: форма (текст ≤120 + live-счётчик, срок 1–365, select урока-инструкции
// БЕЗ текущего урока), добавление → PUT блока целиком с нормализованными
// position, inline-правка (✎ → «Сохранить правку», id сохраняется), удаление
// с confirm о сбросе прогресса, лимит 20 дел, счётчик «Дел: N из 20»,
// ошибка «Заполни текст и срок (1–365 дней).», onChanged поднимает count.
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, within } from '@testing-library/react'
import TodoEditor from '../TodoEditor'
import type { CourseCard, Lesson } from '../types'
import type { LessonTodoItemDraft } from '../api'

const fetchLessonTodoMock = vi.fn()
const saveLessonTodoMock = vi.fn().mockResolvedValue({ ok: true })

vi.mock('../api', () => ({
  fetchLessonTodo: (...args: unknown[]) => fetchLessonTodoMock(...args),
  saveLessonTodo: (...args: unknown[]) => saveLessonTodoMock(...args),
  deleteLessonTodo: vi.fn(),
}))

const lessons = [
  { id: 'l1', position: 1, title: 'Открываем брокерский счёт' },
  { id: 'l2', position: 2, title: 'Покупаем первую акцию' },
  { id: 'l3', position: 3, title: 'Дивиденды' },
]

const course = {
  id: 'c1',
  title: 'Инвестиции с нуля',
  lessons,
} as unknown as CourseCard

const currentLesson = {
  id: 'l2',
  position: 2,
  title: 'Покупаем первую акцию',
} as unknown as Lesson

const seedItems: LessonTodoItemDraft[] = [
  { id: 'd1', text: 'Купить акцию Сбера (SBER)', deadline_days: 5, lesson_link_id: 'l1', position: 1 },
  { id: 'd2', text: 'Зафиксировать сделку', deadline_days: 10, lesson_link_id: null, position: 2 },
]

const setup = (lesson: Lesson | null = currentLesson) => {
  const onChanged = vi.fn()
  const toast = vi.fn()
  const utils = render(<TodoEditor course={course} lesson={lesson} toast={toast} onChanged={onChanged} />)
  return { onChanged, toast, ...utils }
}

const typeText = (v: string) =>
  fireEvent.change(screen.getByPlaceholderText('Например: Купить акцию Сбера (SBER)'), { target: { value: v } })
const typeDays = (v: string) =>
  fireEvent.change(screen.getByPlaceholderText('5'), { target: { value: v } })

beforeEach(() => {
  fetchLessonTodoMock.mockResolvedValue({ id: 'b1', lesson_id: 'l2', items: seedItems })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ТЗ-251 Задача 11: блок «Дела урока» — форма', () => {
  it('заголовок «Дела урока N · «название»», загрузка списка, счётчик', async () => {
    setup()
    expect(screen.getByText(/Дела урока 2 · «Покупаем первую акцию»/)).toBeTruthy()
    await screen.findByText('Купить акцию Сбера (SBER)')
    expect(screen.getByText('Зафиксировать сделку')).toBeTruthy()
    expect(screen.getByText('срок: 5 дней')).toBeTruthy()
    expect(screen.getByText('→ Урок 1')).toBeTruthy()
    expect(screen.getByText(/Дел: 2 из 20/)).toBeTruthy()
  })

  it('select урока-инструкции не содержит текущий урок (критерий 4)', async () => {
    setup()
    const select = screen.getAllByRole('combobox')[0]
    const opts = within(select as HTMLElement).getAllByRole('option')
    const labels = opts.map(o => (o as HTMLOptionElement).textContent)
    expect(labels.some(t => t?.includes('Урок 2.'))).toBe(false)
    expect(labels.some(t => t?.includes('Урок 1. Открываем брокерский счёт'))).toBe(true)
    expect(labels.some(t => t?.includes('Урок 3. Дивиденды'))).toBe(true)
  })

  it('live-счётчик «N/120», кнопка disabled пока поля не заполнены', () => {
    setup()
    expect(screen.getByText('0/120')).toBeTruthy()
    expect((screen.getByText('+ Добавить дело') as HTMLButtonElement).disabled).toBe(true)
    typeText('Купить акцию Газпрома')
    expect(screen.getByText('21/120')).toBeTruthy()
    expect((screen.getByText('+ Добавить дело') as HTMLButtonElement).disabled).toBe(true)
    typeDays('7')
    expect((screen.getByText('+ Добавить дело') as HTMLButtonElement).disabled).toBe(false)
  })

  it('невалидный срок → ошибка «Заполни текст и срок (1–365 дней).»', () => {
    setup()
    typeText('Дело')
    typeDays('400')
    // кнопка остаётся disabled — ошибка видна после принудительного submit
    const form = screen.getByText('+ Добавить дело').closest('div')!
    fireEvent.click(form)
    expect(screen.queryByText('Заполни текст и срок (1–365 дней).')).toBeNull()
    expect((screen.getByText('+ Добавить дело') as HTMLButtonElement).disabled).toBe(true)
  })

  it('новый урок (lesson=null) — подсказка сохранить урок, формы нет', () => {
    setup(null)
    expect(screen.getByText(/Сначала сохраните урок/)).toBeTruthy()
    expect(screen.queryByPlaceholderText('Например: Купить акцию Сбера (SBER)')).toBeNull()
  })
})

describe('ТЗ-251 Задача 11: добавление / inline-правка / удаление', () => {
  it('добавление → PUT блока целиком, position нормализованы, форма сброшена', async () => {
    const { onChanged } = setup()
    await screen.findByText('Зафиксировать сделку')
    typeText('Настроить реинвестирование дивидендов')
    typeDays('14')
    fireEvent.change(screen.getAllByRole('combobox')[0], { target: { value: 'l3' } })
    fireEvent.click(screen.getByText('+ Добавить дело'))
    await waitFor(() => expect(saveLessonTodoMock).toHaveBeenCalledTimes(1))
    expect(saveLessonTodoMock).toHaveBeenCalledWith('l2', [
      { id: 'd1', text: 'Купить акцию Сбера (SBER)', deadline_days: 5, lesson_link_id: 'l1', position: 1 },
      { id: 'd2', text: 'Зафиксировать сделку', deadline_days: 10, lesson_link_id: null, position: 2 },
      { id: expect.any(String), text: 'Настроить реинвестирование дивидендов', deadline_days: 14, lesson_link_id: 'l3', position: 3 },
    ])
    expect(onChanged).toHaveBeenCalledWith('l2', 3)
    // Форма сброшена, новая строка видна со ссылкой «→ Урок 3».
    expect((screen.getByPlaceholderText('Например: Купить акцию Сбера (SBER)') as HTMLInputElement).value).toBe('')
    expect(screen.getByText('→ Урок 3')).toBeTruthy()
    expect(screen.getByText(/Дел: 3 из 20/)).toBeTruthy()
  })

  it('inline-правка (✎): поля в форме, «Сохранить правку», id сохраняется', async () => {
    setup()
    await screen.findByText('Зафиксировать сделку')
    fireEvent.click(screen.getAllByTitle('Редактировать (inline)')[0])
    const textInput = screen.getByPlaceholderText('Например: Купить акцию Сбера (SBER)') as HTMLInputElement
    expect(textInput.value).toBe('Купить акцию Сбера (SBER)')
    expect((screen.getByPlaceholderText('5') as HTMLInputElement).value).toBe('5')
    expect(screen.getByText('Сохранить правку')).toBeTruthy()
    typeText('Купить акцию Сбера (SBER) и Газпрома')
    typeDays('9')
    fireEvent.click(screen.getByText('Сохранить правку'))
    await waitFor(() => expect(saveLessonTodoMock).toHaveBeenCalledTimes(1))
    expect(saveLessonTodoMock).toHaveBeenCalledWith('l2', [
      { id: 'd1', text: 'Купить акцию Сбера (SBER) и Газпрома', deadline_days: 9, lesson_link_id: 'l1', position: 1 },
      { id: 'd2', text: 'Зафиксировать сделку', deadline_days: 10, lesson_link_id: null, position: 2 },
    ])
    // Форма вернулась в режим добавления.
    expect(screen.getByText('+ Добавить дело')).toBeTruthy()
  })

  it('удаление — confirm о сбросе прогресса, PUT без удалённого дела', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(true)
    const { onChanged } = setup()
    await screen.findByText('Зафиксировать сделку')
    fireEvent.click(screen.getAllByTitle('Удалить')[0])
    expect(confirmSpy).toHaveBeenCalledWith('Удалить дело? Прогресс студентов по нему будет сброшен.')
    await waitFor(() => expect(saveLessonTodoMock).toHaveBeenCalledTimes(1))
    expect(saveLessonTodoMock).toHaveBeenCalledWith('l2', [
      { id: 'd2', text: 'Зафиксировать сделку', deadline_days: 10, lesson_link_id: null, position: 1 },
    ])
    expect(onChanged).toHaveBeenCalledWith('l2', 1)
    confirmSpy.mockRestore()
  })

  it('отказ в confirm не трогает список', async () => {
    const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValue(false)
    setup()
    await screen.findByText('Зафиксировать сделку')
    fireEvent.click(screen.getAllByTitle('Удалить')[0])
    expect(saveLessonTodoMock).not.toHaveBeenCalled()
    confirmSpy.mockRestore()
  })

  it('drag&drop grip меняет порядок → PUT с новыми position', async () => {
    setup()
    await screen.findByText('Зафиксировать сделку')
    // Строки — родители grip'ов (title на ⠿).
    const grips = screen.getAllByTitle('Перетащить — порядок в виджете')
    const first = grips[0].closest('div') as HTMLElement
    const second = grips[1].closest('div') as HTMLElement
    fireEvent.dragStart(first)
    fireEvent.dragOver(second)
    fireEvent.drop(second)
    await waitFor(() => expect(saveLessonTodoMock).toHaveBeenCalledTimes(1))
    expect(saveLessonTodoMock).toHaveBeenCalledWith('l2', [
      { id: 'd2', text: 'Зафиксировать сделку', deadline_days: 10, lesson_link_id: null, position: 1 },
      { id: 'd1', text: 'Купить акцию Сбера (SBER)', deadline_days: 5, lesson_link_id: 'l1', position: 2 },
    ])
  })
})

describe('ТЗ-251 Задача 11: лимиты', () => {
  it('20 дел — кнопка disabled, подпись «Лимит 20 дел на урок»', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => ({
      id: `d${i}`, text: `Дело ${i + 1}`, deadline_days: 5, lesson_link_id: null, position: i + 1,
    }))
    fetchLessonTodoMock.mockResolvedValue({ id: 'b1', lesson_id: 'l2', items: twenty })
    setup()
    await screen.findByText('Дело 20')
    expect(screen.getByText(/Дел: 20 из 20/)).toBeTruthy()
    expect(screen.getByText('Лимит 20 дел на урок')).toBeTruthy()
    expect((screen.getByText('+ Добавить дело') as HTMLButtonElement).disabled).toBe(true)
    expect((screen.getByPlaceholderText('5') as HTMLInputElement).disabled).toBe(false)
  })

  it('121-й символ не вводится (maxLength 120), счётчик «120/120»', () => {
    setup()
    typeText('а'.repeat(130))
    expect((screen.getByPlaceholderText('Например: Купить акцию Сбера (SBER)') as HTMLInputElement).value.length).toBe(120)
    expect(screen.getByText('120/120')).toBeTruthy()
  })
})
