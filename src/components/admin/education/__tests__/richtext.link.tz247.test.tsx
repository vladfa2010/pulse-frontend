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
