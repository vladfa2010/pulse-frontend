// ТЗ-247 — Ctrl/Cmd+Click по ссылке в редакторе урока открывает URL в новой вкладке.
// Plain-клик оставляет курсор (поведение ProseMirror без изменений).
// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest'
import { StrictMode } from 'react'
import { render, waitFor, fireEvent, cleanup } from '@testing-library/react'
import RichTextField from '../RichTextField'

afterEach(cleanup)

const LINK_HTML = '<p>Перед <a href="https://example.com/test">текст ссылки</a> после</p>'

const mount = async (value: string, onChange: (html: string) => void = () => {}) => {
  const view = render(
    <StrictMode>
      <RichTextField value={value} onChange={onChange} />
    </StrictMode>,
  )
  await waitFor(() => {
    expect(view.container.querySelector('.ProseMirror')).toBeTruthy()
  }, { timeout: 3000 })
  return view
}

describe('ТЗ-247 — открытие ссылок в редакторе урока', () => {
  it('Ctrl+Клик по тексту внутри ссылки открывает href в новой вкладке', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { container } = await mount(LINK_HTML)
    const anchor = container.querySelector('.ProseMirror a[href]')
    expect(anchor).toBeTruthy()

    // Клик по Text-ноде внутри <a> — именно этот случай ломался из-за отсутствия closest().
    const textNode = anchor!.firstChild
    expect(textNode).toBeTruthy()
    fireEvent.click(textNode!, { ctrlKey: true, button: 0 })

    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledTimes(1)
      expect(openSpy).toHaveBeenCalledWith('https://example.com/test', '_blank', 'noopener,noreferrer')
    })
    openSpy.mockRestore()
  })

  it('Cmd+Клик по ссылке тоже открывает URL (macOS)', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { container } = await mount(LINK_HTML)
    const anchor = container.querySelector('.ProseMirror a[href]')!
    fireEvent.click(anchor, { metaKey: true, button: 0 })

    await waitFor(() => {
      expect(openSpy).toHaveBeenCalledTimes(1)
      expect(openSpy).toHaveBeenCalledWith('https://example.com/test', '_blank', 'noopener,noreferrer')
    })
    openSpy.mockRestore()
  })

  it('Обычный клик по ссылке не открывает URL (ставит курсор)', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { container } = await mount(LINK_HTML)
    const anchor = container.querySelector('.ProseMirror a[href]')!
    fireEvent.click(anchor, { button: 0 })

    // Небольшая задержка, чтобы TipTap успел отработать handleClick.
    await new Promise((r) => setTimeout(r, 50))
    expect(openSpy).not.toHaveBeenCalled()
    openSpy.mockRestore()
  })

  it('Ctrl+Клик вне ссылки не открывает ничего', async () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const { container } = await mount(LINK_HTML)
    const paragraph = container.querySelector('.ProseMirror p')!
    fireEvent.click(paragraph, { ctrlKey: true, button: 0 })

    await new Promise((r) => setTimeout(r, 50))
    expect(openSpy).not.toHaveBeenCalled()
    openSpy.mockRestore()
  })
})

describe('ТЗ-247 — popover добавления/редактирования ссылки', () => {
  const linkButton = (container: HTMLElement) =>
    container.querySelector('button[title="Ссылка (https://…)"]') as HTMLButtonElement

  it('по клику на «Ссылка» открывается popover с пустым полем', async () => {
    const { container, getByText } = await mount('<p>Текст</p>')
    fireEvent.click(linkButton(container))
    await waitFor(() => {
      expect(getByText('Добавить ссылку')).toBeTruthy()
      expect(container.querySelector('input[type="url"]')).toBeTruthy()
    })
  })

  it('на существующей ссылке popover предзаполнен и показывает «Отвязать»', async () => {
    const { container, getByText, getByDisplayValue } = await mount(LINK_HTML)
    const anchor = container.querySelector('.ProseMirror a[href]')!
    fireEvent.click(anchor, { button: 0 }) // ставим курсор внутрь ссылки
    fireEvent.click(linkButton(container))
    await waitFor(() => {
      expect(getByText('Редактировать ссылку')).toBeTruthy()
      expect(getByDisplayValue('https://example.com/test')).toBeTruthy()
      expect(getByText('Отвязать')).toBeTruthy()
    })
  })

  it('невалидный URL показывает ошибку, popover не закрывается', async () => {
    const { container, getByText, queryByText } = await mount('<p>Текст</p>')
    fireEvent.click(linkButton(container))
    const input = container.querySelector('input[type="url"]') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'http://example.com' } })
    fireEvent.click(getByText('Добавить'))
    await waitFor(() => {
      expect(getByText('Ссылка должна начинаться с https://')).toBeTruthy()
      expect(queryByText('Добавить ссылку')).toBeTruthy()
    })
  })

  it('Enter применяет ссылку и закрывает popover', async () => {
    const changes: string[] = []
    const { container, queryByText } = await mount('<p>Текст</p>', (h) => changes.push(h))
    fireEvent.click(linkButton(container))
    const input = container.querySelector('input[type="url"]') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/new' } })
    fireEvent.keyDown(input, { key: 'Enter' })
    await waitFor(() => {
      expect(queryByText('Добавить ссылку')).toBeNull()
      expect(changes.some((h) => h.includes('href="https://example.com/new"'))).toBe(true)
    })
  })

  it('«Отвязать» удаляет ссылку', async () => {
    const changes: string[] = []
    const { container, getByText } = await mount(LINK_HTML, (h) => changes.push(h))
    const anchor = container.querySelector('.ProseMirror a[href]')!
    fireEvent.click(anchor, { button: 0 })
    fireEvent.click(linkButton(container))
    await waitFor(() => getByText('Отвязать'))
    fireEvent.click(getByText('Отвязать'))
    await waitFor(() => {
      expect(changes.some((h) => !h.includes('<a href='))).toBe(true)
    })
  })
})
