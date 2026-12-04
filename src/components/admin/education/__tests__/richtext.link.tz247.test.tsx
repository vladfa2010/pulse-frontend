// ТЗ-247 — ссылки в редакторе урока: Ctrl/Cmd+Click + popover добавления/редактирования.
// @vitest-environment jsdom
import { describe, it, expect, afterEach, vi } from 'vitest'
import { StrictMode } from 'react'
import { render, waitFor, fireEvent, cleanup } from '@testing-library/react'
import RichTextField, { handleLinkClick } from '../RichTextField'

afterEach(cleanup)

const LINK_HTML = '<p>Перед <a href="https://example.com/test">текст ссылки</a> после</p>'

const mount = async (
  value: string,
  onChange: (html: string) => void = () => {},
  onEditorReady?: (editor: any) => void,
) => {
  const view = render(
    <StrictMode>
      <RichTextField value={value} onChange={onChange} onEditorReady={onEditorReady} />
    </StrictMode>,
  )
  await waitFor(() => {
    expect(view.container.querySelector('.ProseMirror')).toBeTruthy()
  }, { timeout: 3000 })
  return view
}

// Хелпер: создать MouseEvent с composedPath, который включает anchor.
function makeClickEvent(anchor: HTMLAnchorElement, opts: { ctrlKey?: boolean; metaKey?: boolean } = {}) {
  const event = new MouseEvent('click', {
    bubbles: true,
    cancelable: true,
    ctrlKey: opts.ctrlKey ?? false,
    metaKey: opts.metaKey ?? false,
    button: 0,
  })
  // jsdom не всегда корректно заполняет composedPath — подменяем вручную.
  Object.defineProperty(event, 'composedPath', {
    value: () => [anchor, anchor.parentElement, document.body, document.documentElement, document, window],
  })
  return event
}

describe('ТЗ-247 — handleLinkClick (Ctrl/Cmd+Click)', () => {
  it('Ctrl+Click по anchor открывает href в новой вкладке', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const anchor = document.createElement('a')
    anchor.href = 'https://example.com/test'
    anchor.textContent = 'ссылка'
    document.body.appendChild(anchor)

    const result = handleLinkClick(makeClickEvent(anchor, { ctrlKey: true }))

    expect(result).toBe(true)
    expect(openSpy).toHaveBeenCalledTimes(1)
    expect(openSpy).toHaveBeenCalledWith('https://example.com/test', '_blank', 'noopener,noreferrer')
    openSpy.mockRestore()
    anchor.remove()
  })

  it('Cmd+Click по текстовой ноде внутри anchor тоже открывает', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const anchor = document.createElement('a')
    anchor.href = 'https://example.com/test'
    anchor.textContent = 'ссылка'
    document.body.appendChild(anchor)
    const textNode = anchor.firstChild!

    const event = new MouseEvent('click', { bubbles: true, cancelable: true, metaKey: true, button: 0 })
    Object.defineProperty(event, 'composedPath', {
      value: () => [textNode, anchor, anchor.parentElement, document.body, document.documentElement, document, window],
    })

    const result = handleLinkClick(event)

    expect(result).toBe(true)
    expect(openSpy).toHaveBeenCalledTimes(1)
    openSpy.mockRestore()
    anchor.remove()
  })

  it('без модификатора ничего не открывает', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const anchor = document.createElement('a')
    anchor.href = 'https://example.com/test'
    document.body.appendChild(anchor)

    const result = handleLinkClick(makeClickEvent(anchor, {}))

    expect(result).toBe(false)
    expect(openSpy).not.toHaveBeenCalled()
    openSpy.mockRestore()
    anchor.remove()
  })

  it('не-https ссылка не открывается', () => {
    const openSpy = vi.spyOn(window, 'open').mockImplementation(() => null)
    const anchor = document.createElement('a')
    anchor.href = 'http://example.com/test'
    document.body.appendChild(anchor)

    const result = handleLinkClick(makeClickEvent(anchor, { ctrlKey: true }))

    expect(result).toBe(false)
    expect(openSpy).not.toHaveBeenCalled()
    openSpy.mockRestore()
    anchor.remove()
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
    let editor: any = null
    const { container, getByText, getByDisplayValue } = await mount(LINK_HTML, () => {}, (e) => { editor = e })
    // Ставим курсор внутрь ссылки программно
    await waitFor(() => expect(editor).toBeTruthy())
    const doc = editor.state.doc
    let linkPos = -1
    doc.descendants((node: any, pos: number) => {
      if (node.isText && node.marks.some((m: any) => m.type.name === 'link')) {
        linkPos = pos
        return false
      }
      return true
    })
    expect(linkPos).toBeGreaterThanOrEqual(0)
    editor.commands.setTextSelection(linkPos + 1)

    fireEvent.click(linkButton(container))
    await waitFor(() => {
      expect(getByText('Редактировать ссылку')).toBeTruthy()
      expect(getByDisplayValue('https://example.com/test')).toBeTruthy()
      expect(getByText('Отвязать')).toBeTruthy()
    })
  })

  it('редактирование URL существующей ссылки применяется', async () => {
    let editor: any = null
    const changes: string[] = []
    const { container, getByText, getByDisplayValue } = await mount(LINK_HTML, (h) => changes.push(h), (e) => { editor = e })
    await waitFor(() => expect(editor).toBeTruthy())
    const doc = editor.state.doc
    let linkPos = -1
    doc.descendants((node: any, pos: number) => {
      if (node.isText && node.marks.some((m: any) => m.type.name === 'link')) {
        linkPos = pos
        return false
      }
      return true
    })
    editor.commands.setTextSelection(linkPos + 1)

    fireEvent.click(linkButton(container))
    await waitFor(() => getByDisplayValue('https://example.com/test'))
    const input = container.querySelector('input[type="url"]') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'https://example.com/new' } })
    fireEvent.click(getByText('Сохранить'))

    await waitFor(() => {
      expect(changes.some((h) => h.includes('href="https://example.com/new"'))).toBe(true)
      expect(changes.some((h) => h.includes('href="https://example.com/test"'))).toBe(false)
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

  it('Enter применяет ссылку к выделенному тексту и закрывает popover', async () => {
    let editor: any = null
    const changes: string[] = []
    const { container, queryByText } = await mount('<p>Выдели меня</p>', (h) => changes.push(h), (e) => { editor = e })
    await waitFor(() => expect(editor).toBeTruthy())
    // Выделяем текст «Выдели»
    editor.commands.setTextSelection({ from: 1, to: 7 })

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
    let editor: any = null
    const changes: string[] = []
    const { container, getByText } = await mount(LINK_HTML, (h) => changes.push(h), (e) => { editor = e })
    await waitFor(() => expect(editor).toBeTruthy())
    const doc = editor.state.doc
    let linkPos = -1
    doc.descendants((node: any, pos: number) => {
      if (node.isText && node.marks.some((m: any) => m.type.name === 'link')) {
        linkPos = pos
        return false
      }
      return true
    })
    editor.commands.setTextSelection(linkPos + 1)

    fireEvent.click(linkButton(container))
    await waitFor(() => getByText('Отвязать'))
    fireEvent.click(getByText('Отвязать'))

    await waitFor(() => {
      expect(changes.some((h) => !h.includes('href="https://example.com/test"'))).toBe(true)
    })
  })
})
