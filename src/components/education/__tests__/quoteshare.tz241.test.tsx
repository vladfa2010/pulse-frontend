/**
 * =============================================================================
 * PULSE — ТЗ-241: QuoteShareSheet (десктоп-fallback, ссылка в тексте, заметка)
 * =============================================================================
 *
 * Прогон: npx -y node@22 node_modules/vitest/vitest.mjs run src/components/education/__tests__/quoteshare.tz241.test.tsx
 * @vitest-environment jsdom
 */

import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react'
import type { default as QuoteShareSheetType, buildShareText as BuildShareTextType, makeQuoteCardBlob as MakeQuoteCardBlobType } from '@/components/education/QuoteShare'

const logAnalyticsEvent = vi.fn()
vi.mock('@/lib/analytics', () => ({
  logAnalyticsEvent: (...args: unknown[]) => logAnalyticsEvent(...args),
}))

const baseProps = {
  quote: 'Цитата для шеринга',
  courseTitle: 'Тестовый курс',
  shareUrl: 'https://pulse.inside-trade.ru/q/abc123',
  onClose: vi.fn(),
  onToast: vi.fn(),
}

let QuoteShareSheet: typeof QuoteShareSheetType
let buildShareText: typeof BuildShareTextType
let makeQuoteCardBlob: typeof MakeQuoteCardBlobType

function mockPointer(coarse: boolean) {
  Object.defineProperty(window, 'matchMedia', {
    value: vi.fn().mockImplementation((q: string) => ({
      matches: q === '(pointer: coarse)' ? coarse : false,
      media: q,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      dispatchEvent: vi.fn(),
    })),
    configurable: true,
  })
}

function mockCanvas() {
  const fillTextCalls: string[] = []
  const measureText = vi.fn().mockImplementation((text: string) => ({ width: text.length * 12 }))
  HTMLCanvasElement.prototype.getContext = vi.fn().mockImplementation(() => ({
    createLinearGradient: vi.fn().mockReturnValue({ addColorStop: vi.fn() }),
    createRadialGradient: vi.fn().mockReturnValue({ addColorStop: vi.fn() }),
    fillRect: vi.fn(),
    strokeRect: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    stroke: vi.fn(),
    fillText: vi.fn().mockImplementation((text: string) => fillTextCalls.push(String(text))),
    measureText,
  })) as any
  HTMLCanvasElement.prototype.toBlob = vi.fn().mockImplementation((cb: (b: Blob | null) => void) => {
    cb(new Blob(['png'], { type: 'image/png' }))
  })
  return fillTextCalls
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

beforeEach(async () => {
  mockPointer(false)
  delete (navigator as any).share
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  })
  Object.defineProperty(document, 'fonts', {
    value: { ready: Promise.resolve(), load: vi.fn().mockResolvedValue(undefined) },
    configurable: true,
  })
  vi.resetModules()
  const mod = await import('@/components/education/QuoteShare')
  QuoteShareSheet = mod.default
  buildShareText = mod.buildShareText
  makeQuoteCardBlob = mod.makeQuoteCardBlob
})

describe('buildShareText (ТЗ-241)', () => {
  const url = 'https://pulse.inside-trade.ru/q/abc123'

  it('без заметки → quote\\n\\nurl', () => {
    expect(buildShareText('Цитата', null, false, url)).toBe('Цитата\n\n' + url)
  })

  it('с заметкой + тогл ON → quote\\n\\nnote\\n\\nurl', () => {
    expect(buildShareText('Цитата', 'Моя заметка', true, url)).toBe('Цитата\n\nМоя заметка\n\n' + url)
  })

  it('с заметкой + тогл OFF → quote\\n\\nurl', () => {
    expect(buildShareText('Цитата', 'Моя заметка', false, url)).toBe('Цитата\n\n' + url)
  })

  it('обрезка длинной цитаты >120 и заметки >300', () => {
    const longQuote = 'a'.repeat(150)
    const longNote = 'b'.repeat(350)
    const text = buildShareText(longQuote, longNote, true, url)
    expect(text).toContain('a'.repeat(120) + '…')
    expect(text).toContain('b'.repeat(300) + '…')
  })
})

describe('QuoteShareSheet десктоп (ТЗ-241)', () => {
  it('pointer:fine → нет кнопки "Поделиться", есть fallback, navigator.share не вызывается', () => {
    const share = vi.fn().mockResolvedValue(undefined)
    ;(navigator as any).share = share
    mockPointer(false)
    render(<QuoteShareSheet {...baseProps} />)
    expect(screen.queryByText('Поделиться')).toBeNull()
    expect(screen.getByText('копировать ссылку')).toBeTruthy()
    expect(screen.getByText('скачать PNG')).toBeTruthy()
    expect(share).not.toHaveBeenCalled()
  })

  it('copy_link логирует hl_shared с with_note=0', async () => {
    render(<QuoteShareSheet {...baseProps} />)
    fireEvent.click(screen.getByText('копировать ссылку'))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(baseProps.shareUrl))
    expect(logAnalyticsEvent).toHaveBeenCalledWith('hl_shared', { path: 'copy_link', with_note: 0 })
  })
})

describe('QuoteShareSheet заметка (ТЗ-241)', () => {
  it('с note → превью, тогл включён по умолчанию', () => {
    render(<QuoteShareSheet {...baseProps} note="Моя личная заметка" />)
    expect(screen.getByText('Моя личная заметка')).toBeTruthy()
    expect(screen.getByText('Включить мою заметку')).toBeTruthy()
    expect(screen.getByText('Цитата для шеринга')).toBeTruthy()
  })

  it('без note → нет превью и тогла', () => {
    render(<QuoteShareSheet {...baseProps} />)
    expect(screen.queryByText('Включить мою заметку')).toBeNull()
    expect(screen.queryByText('Моя личная заметка')).toBeNull()
  })

  it('клик по тоглу скрывает блок заметки в превью', () => {
    render(<QuoteShareSheet {...baseProps} note="Моя личная заметка" />)
    expect(screen.getByText('Моя личная заметка')).toBeTruthy()
    fireEvent.click(screen.getByText('Включить мою заметку'))
    expect(screen.queryByText('Моя личная заметка')).toBeNull()
  })

  it('наличие note меняет подзаголовок fallback', () => {
    const { rerender } = render(<QuoteShareSheet {...baseProps} note="Моя заметка" />)
    expect(screen.getByText('копировать ссылку · скачать PNG (карточка — с заметкой)')).toBeTruthy()
    rerender(<QuoteShareSheet {...baseProps} />)
    expect(screen.getByText('копировать ссылку · скачать PNG')).toBeTruthy()
  })
})

describe('QuoteShareSheet мобильный (ТЗ-241)', () => {
  it('navigator.share получает text с дублем url', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    const canShare = vi.fn().mockReturnValue(true)
    ;(navigator as any).share = share
    ;(navigator as any).canShare = canShare
    mockCanvas()
    mockPointer(true)
    vi.resetModules()
    const mod = await import('@/components/education/QuoteShare')
    const MobileSheet = mod.default
    render(<MobileSheet {...baseProps} />)
    fireEvent.click(screen.getByText('Поделиться'))
    await waitFor(() => expect(share).toHaveBeenCalled())
    const call = share.mock.calls[0][0]
    expect(call.text).toContain(baseProps.quote)
    expect(call.text).toContain(baseProps.shareUrl)
    expect(call.url).toBe(baseProps.shareUrl)
  })

  it('с note и тогл ON → text содержит заметку и hl_shared with_note=1', async () => {
    const share = vi.fn().mockResolvedValue(undefined)
    const canShare = vi.fn().mockReturnValue(true)
    ;(navigator as any).share = share
    ;(navigator as any).canShare = canShare
    mockCanvas()
    mockPointer(true)
    vi.resetModules()
    const mod = await import('@/components/education/QuoteShare')
    const MobileSheet = mod.default
    render(<MobileSheet {...baseProps} note="Моя заметка" />)
    fireEvent.click(screen.getByText('Поделиться'))
    await waitFor(() => expect(share).toHaveBeenCalled())
    expect(share.mock.calls[0][0].text).toContain('Моя заметка')
    expect(logAnalyticsEvent).toHaveBeenCalledWith('hl_shared', { path: 'files', with_note: 1 })
  })

  it('отмена нативного шита (AbortError) не логирует hl_shared', async () => {
    const share = vi.fn().mockRejectedValue(new DOMException('AbortError', 'AbortError'))
    const canShare = vi.fn().mockReturnValue(true)
    ;(navigator as any).share = share
    ;(navigator as any).canShare = canShare
    mockCanvas()
    mockPointer(true)
    vi.resetModules()
    const mod = await import('@/components/education/QuoteShare')
    const MobileSheet = mod.default
    render(<MobileSheet {...baseProps} />)
    logAnalyticsEvent.mockClear()
    fireEvent.click(screen.getByText('Поделиться'))
    await waitFor(() => expect(share).toHaveBeenCalled())
    expect(logAnalyticsEvent).not.toHaveBeenCalled()
  })
})

describe('makeQuoteCardBlob (ТЗ-241)', () => {
  it('с note рисует лейбл МОЯ ЗАМЕТКА', async () => {
    const calls = mockCanvas()
    const blob = await makeQuoteCardBlob('Цитата', 'Курс', 'Заметка')
    expect(blob).not.toBeNull()
    expect(calls).toContain('МОЯ ЗАМЕТКА')
  })

  it('без note не рисует лейбл', async () => {
    const calls = mockCanvas()
    const blob = await makeQuoteCardBlob('Цитата', 'Курс')
    expect(blob).not.toBeNull()
    expect(calls).not.toContain('МОЯ ЗАМЕТКА')
  })
})


