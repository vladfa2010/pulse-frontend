// ТЗ-243: автодлительность чтения урока.
// Проверяем: авто-режим по тексту, ручной режим, переключатели под инпутом,
// payload сохранения (duration_min + duration_manual).
// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import LessonForm from '../LessonForm'
import type { CourseCard, Lesson } from '../types'

const updateLessonMock = vi.fn()
const createLessonMock = vi.fn()

vi.mock('../api', () => ({
  updateLesson: (...args: unknown[]) => updateLessonMock(...args),
  createLesson: (...args: unknown[]) => createLessonMock(...args),
  saveTest: vi.fn(),
  deleteTest: vi.fn(),
  deleteLesson: vi.fn(),
  // ТЗ-251: TodoEditor в дереве LessonForm — GET блока при редактировании.
  fetchLessonTodo: vi.fn().mockResolvedValue(null),
  saveLessonTodo: vi.fn(),
  deleteLessonTodo: vi.fn(),
}))

vi.mock('../RichTextField', () => ({
  default: ({ value, onChange }: { value: string; onChange: (v: string) => void }) => (
    <textarea aria-label="Текст урока" value={value} onChange={e => onChange(e.target.value)} />
  ),
}))

vi.mock('../MaterialsEditor', () => ({ default: () => null }))

const makeLesson = (overrides: Partial<Lesson> = {}): Lesson => ({
  id: 'l1',
  position: 1,
  title: 'Урок 1',
  kind: 'text',
  text_content: '<p>Один два три четыре пять</p>',
  video_source: null,
  video_embed_url: null,
  video_file_url: null,
  duration_min: null,
  duration_manual: false,
  is_free_preview: false,
  unlock_after_days: 0,
  buttons: [],
  test: null,
  ...overrides,
} as unknown as Lesson)

const course = {
  id: 1, title: 'Курс', subscription_unlock_mode: 'all', lessons: [],
} as unknown as CourseCard

const setupEdit = (lesson: Lesson) => {
  const props = {
    onSaved: vi.fn(),
    onClose: vi.fn(),
    onTestSaved: vi.fn(),
    onTestDeleted: vi.fn(),
    onLessonPatched: vi.fn(),
    toast: vi.fn(),
  }
  const utils = render(<LessonForm course={course} lesson={lesson} {...props} />)
  const durationInput = screen.getByPlaceholderText('1') as HTMLInputElement
  return { ...props, ...utils, durationInput }
}

const setupCreate = () => {
  const props = {
    onSaved: vi.fn(),
    onClose: vi.fn(),
    onTestSaved: vi.fn(),
    onTestDeleted: vi.fn(),
    onLessonPatched: vi.fn(),
    toast: vi.fn(),
  }
  const utils = render(<LessonForm course={course} lesson={null} {...props} />)
  const durationInput = screen.getByPlaceholderText('1') as HTMLInputElement
  return { ...props, ...utils, durationInput }
}

const save = () => fireEvent.click(screen.getByText('Сохранить'))

beforeEach(() => {
  vi.clearAllMocks()
  vi.stubGlobal('crypto', { randomUUID: () => 'uuid-test' })
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('ТЗ-243: авто-длительность и подсказки', () => {
  it('при авто-режиме показывает «по тексту: X мин» и кнопку «применить»', () => {
    setupEdit(makeLesson())
    expect(screen.getByText('по тексту: 1 мин')).toBeTruthy()
    expect(screen.getByText('применить')).toBeTruthy()
  })

  it('«применить» ставит авто-значение и остаётся в авто-режиме', () => {
    const { durationInput } = setupEdit(makeLesson())
    fireEvent.click(screen.getByText('применить'))
    expect(durationInput.value).toBe('1')
    expect(screen.getByText('по тексту: 1 мин')).toBeTruthy()
  })

  it('«применить» скрывается, когда поле уже равно авто', () => {
    setupEdit(makeLesson({ duration_min: 1, duration_manual: false }))
    expect(screen.queryByText('применить')).toBeNull()
  })

  it('ручной ввод переключает в ручной режим и показывает «вернуть авто»', () => {
    const { durationInput } = setupEdit(makeLesson())
    fireEvent.change(durationInput, { target: { value: '12' } })
    expect(durationInput.value).toBe('12')
    expect(screen.getByText('авто: 1 мин')).toBeTruthy()
    expect(screen.getByText('вернуть авто')).toBeTruthy()
  })

  it('кнопка «вернуть авто» ставит авто-значение и возвращает авто-режим', () => {
    const { durationInput } = setupEdit(makeLesson({ duration_min: 12, duration_manual: true }))
    expect(durationInput.value).toBe('12')
    fireEvent.click(screen.getByText('вернуть авто'))
    expect(durationInput.value).toBe('1')
    expect(screen.getByText('по тексту: 1 мин')).toBeTruthy()
  })

  it('при редактировании с ручным значением показывает его и «вернуть авто»', () => {
    const { durationInput } = setupEdit(makeLesson({ duration_min: 12, duration_manual: true }))
    expect(durationInput.value).toBe('12')
    expect(screen.getByText('авто: 1 мин')).toBeTruthy()
    expect(screen.getByText('вернуть авто')).toBeTruthy()
  })
})

describe('ТЗ-243: payload сохранения', () => {
  it('пустое поле → duration_min: null, duration_manual: 0', async () => {
    updateLessonMock.mockResolvedValue({ id: 'l1', title: 'Урок 1' })
    const { durationInput, onSaved } = setupEdit(makeLesson({ duration_min: 12, duration_manual: true }))
    fireEvent.change(durationInput, { target: { value: '' } })
    expect(durationInput.value).toBe('')
    expect(screen.getByText('по тексту: 1 мин')).toBeTruthy()
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(updateLessonMock).toHaveBeenCalledWith('l1',
      expect.objectContaining({ duration_min: null, duration_manual: 0 }))
  })

  it('ручной ввод → duration_min: число, duration_manual: 1', async () => {
    updateLessonMock.mockResolvedValue({ id: 'l1', title: 'Урок 1' })
    const { durationInput, onSaved } = setupEdit(makeLesson())
    fireEvent.change(durationInput, { target: { value: '25' } })
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(updateLessonMock).toHaveBeenCalledWith('l1',
      expect.objectContaining({ duration_min: 25, duration_manual: 1 }))
  })

  it('ручной 0 → duration_min: 0, duration_manual: 1', async () => {
    updateLessonMock.mockResolvedValue({ id: 'l1', title: 'Урок 1' })
    const { durationInput, onSaved } = setupEdit(makeLesson())
    fireEvent.change(durationInput, { target: { value: '0' } })
    save()
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(updateLessonMock).toHaveBeenCalledWith('l1',
      expect.objectContaining({ duration_min: 0, duration_manual: 1 }))
  })

  it('при создании тоже шлёт duration_manual', async () => {
    createLessonMock.mockResolvedValue({ id: 'l2', position: 2, already_created: false })
    const { durationInput, onSaved } = setupCreate()
    // ТЗ-268: без названия handleSave уходит в тост валидации и createLesson
    // не вызывается — тест был влит красным 02.12 (8 дней маскировался)
    fireEvent.change(screen.getByPlaceholderText('Например: Дивидендные ловушки'), { target: { value: 'Новый урок' } })
    fireEvent.change(durationInput, { target: { value: '30' } })
    fireEvent.click(screen.getByText('Добавить урок'))
    await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1))
    expect(createLessonMock).toHaveBeenCalledWith(1,
      expect.objectContaining({ duration_min: 30, duration_manual: 1 }))
  })
})
