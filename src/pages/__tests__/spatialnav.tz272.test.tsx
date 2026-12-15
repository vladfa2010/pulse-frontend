/**
 * =============================================================================
 * PULSE — ТЗ-272: JS-движок пространственной навигации Android TV (D-pad)
 * =============================================================================
 *
 * Прогон: npx vitest run src/pages/__tests__/spatialnav.tz272.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, act } from '@testing-library/react'
import { useRef } from 'react'
import { useSpatialNavigation } from '@/hooks/useSpatialNavigation'
import { useModalFocusTrap } from '@/hooks/useModalFocusTrap'
import { Capacitor } from '@capacitor/core'
import { detectTV } from '@/lib/platform'

vi.mock('@capacitor/core', () => ({
  Capacitor: { isNativePlatform: vi.fn() },
}))
vi.mock('@/lib/platform', () => ({
  detectTV: vi.fn(),
}))

interface Box { left: number; top: number; width: number; height: number }

function setBox(el: HTMLElement, b: Box) {
  const rect = {
    left: b.left,
    top: b.top,
    width: b.width,
    height: b.height,
    right: b.left + b.width,
    bottom: b.top + b.height,
    x: b.left,
    y: b.top,
    toJSON: () => ({}),
  } as DOMRect
  el.getBoundingClientRect = () => rect
  Object.defineProperty(el, 'offsetWidth', { configurable: true, value: b.width })
  Object.defineProperty(el, 'offsetHeight', { configurable: true, value: b.height })
}

function addFocusable(id: string, b: Box, parent: HTMLElement = document.body): HTMLButtonElement {
  const el = document.createElement('button')
  el.id = id
  el.className = 'focusable'
  el.textContent = id
  setBox(el, b)
  parent.appendChild(el)
  return el
}

function pressKey(key: string, target: HTMLElement = document.body): KeyboardEvent {
  const e = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  target.dispatchEvent(e)
  return e
}

function Harness() {
  useSpatialNavigation()
  return null
}

async function renderEngine() {
  const utils = render(<Harness />)
  await act(async () => { await Promise.resolve() })
  return utils
}

function ModalHarness({ open }: { open: boolean }) {
  const ref = useRef<HTMLDivElement>(null)
  useModalFocusTrap({ open, containerRef: ref })
  useSpatialNavigation()
  return open ? (
    <div ref={ref} role="dialog">
      <button id="m1" className="focusable">m1</button>
      <button id="m2" className="focusable">m2</button>
    </div>
  ) : null
}

describe('ТЗ-272: useSpatialNavigation', () => {
  beforeEach(() => {
    document.body.className = ''
    document.body.innerHTML = ''
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(true)
    vi.mocked(detectTV).mockResolvedValue(true)
  })
  afterEach(() => {
    cleanup()
    document.body.className = ''
    document.body.innerHTML = ''
    vi.clearAllMocks()
  })

  it('без body.is-tv обработчик не регистрируется: keydown проходит без preventDefault', async () => {
    const a = addFocusable('a', { left: 0, top: 0, width: 100, height: 40 })
    const b = addFocusable('b', { left: 0, top: 100, width: 100, height: 40 })
    await renderEngine()
    a.focus()

    const e = pressKey('ArrowDown', a)
    expect(e.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(a)
    expect(b).toBeTruthy()
  })

  it('на вебе (не native) даже с body.is-tv движок не активируется', async () => {
    vi.mocked(Capacitor.isNativePlatform).mockReturnValue(false)
    document.body.classList.add('is-tv')
    const a = addFocusable('a', { left: 0, top: 0, width: 100, height: 40 })
    addFocusable('b', { left: 0, top: 100, width: 100, height: 40 })
    await renderEngine()
    a.focus()

    const e = pressKey('ArrowDown', a)
    expect(e.defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(a)
  })

  it('на ТВ (native + detectTV + is-tv) фокус двигается Up/Down/Left/Right, preventDefault вызывается', async () => {
    document.body.classList.add('is-tv')
    const center = addFocusable('center', { left: 200, top: 200, width: 100, height: 40 })
    const up = addFocusable('up', { left: 200, top: 100, width: 100, height: 40 })
    const down = addFocusable('down', { left: 200, top: 300, width: 100, height: 40 })
    const left = addFocusable('left', { left: 50, top: 200, width: 100, height: 40 })
    const right = addFocusable('right', { left: 350, top: 200, width: 100, height: 40 })
    await renderEngine()

    center.focus()
    let e = pressKey('ArrowDown', center)
    expect(e.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(down)

    down.focus()
    e = pressKey('ArrowUp', down)
    expect(document.activeElement).toBe(center)

    center.focus()
    pressKey('ArrowLeft', center)
    expect(document.activeElement).toBe(left)

    center.focus()
    pressKey('ArrowRight', center)
    expect(document.activeElement).toBe(right)

    center.focus()
    pressKey('ArrowUp', center)
    expect(document.activeElement).toBe(up)
  })

  it('широкий → узкий и узкий → широкий: secondary считается от clamp-спана, overlap приоритетнее', async () => {
    document.body.classList.add('is-tv')
    // Широкий сверху: 0..400. Под ним узкий слева (0..60, центр 30 внутри спана → secondary=0)
    // и широкий справа (450..650, центр 550 вне спана → secondary=150, хотя по Y тот же ряд).
    const wideTop = addFocusable('wideTop', { left: 0, top: 0, width: 400, height: 50 })
    const narrowLeft = addFocusable('narrowLeft', { left: 0, top: 100, width: 60, height: 50 })
    addFocusable('wideRight', { left: 450, top: 100, width: 200, height: 50 })
    await renderEngine()

    wideTop.focus()
    pressKey('ArrowDown', wideTop)
    expect(document.activeElement).toBe(narrowLeft)

    // Узкий → широкий: narrowLeft (0..60) → wideTop (0..400) сверху
    pressKey('ArrowUp', narrowLeft)
    expect(document.activeElement).toBe(wideTop)
  })

  it('край страницы: кандидата в направлении нет → preventDefault НЕ вызывается (скролл разрешён)', async () => {
    document.body.classList.add('is-tv')
    const only = addFocusable('only', { left: 0, top: 0, width: 100, height: 40 })
    await renderEngine()
    only.focus()

    expect(pressKey('ArrowUp', only).defaultPrevented).toBe(false)
    expect(pressKey('ArrowDown', only).defaultPrevented).toBe(false)
    expect(document.activeElement).toBe(only)
  })

  it('soft-gate (2px): выступ меньше 20px, но ≥2px — кандидат находится одиночным проходом (ТЗ-273)', async () => {
    document.body.classList.add('is-tv')
    const a = addFocusable('a', { left: 0, top: 0, width: 100, height: 40 })
    const b = addFocusable('b', { left: 105, top: 0, width: 100, height: 40 }) // зазор 5px < 20px
    await renderEngine()
    a.focus()

    const e = pressKey('ArrowRight', a)
    expect(e.defaultPrevented).toBe(true)
    expect(document.activeElement).toBe(b)
  })

  it('при открытой модалке (useModalFocusTrap) пул кандидатов ограничен модалкой', async () => {
    document.body.classList.add('is-tv')
    const behind = addFocusable('behind', { left: 0, top: 500, width: 100, height: 40 })
    const view = render(<ModalHarness open={true} />)
    await act(async () => { await new Promise((r) => setTimeout(r, 30)) })

    const m1 = document.getElementById('m1')!
    const m2 = document.getElementById('m2')!
    setBox(m1, { left: 0, top: 0, width: 100, height: 40 })
    setBox(m2, { left: 0, top: 100, width: 100, height: 40 })
    m1.focus()

    pressKey('ArrowDown', m1)
    expect(document.activeElement).toBe(m2)

    // Внизу m2 кандидатов в модалке нет — фокус НЕ уходит на behind под модалкой
    pressKey('ArrowDown', m2)
    expect(document.activeElement).toBe(m2)
    expect(document.activeElement).not.toBe(behind)
    view.unmount()
  })

  it('при открытом [data-spatial-scope] (бургер-меню) пул ограничен оверлеем + кнопка бургера доступна', async () => {
    document.body.classList.add('is-tv')
    const behind = addFocusable('behind', { left: 0, top: 300, width: 100, height: 40 })
    const burger = addFocusable('burgerX', { left: 250, top: -80, width: 48, height: 48 })
    burger.setAttribute('data-spatial-burger', '')
    const overlay = document.createElement('div')
    overlay.setAttribute('data-spatial-scope', 'burger-menu')
    setBox(overlay, { left: 0, top: 0, width: 300, height: 300 })
    document.body.appendChild(overlay)
    const item1 = addFocusable('item1', { left: 0, top: 0, width: 200, height: 40 }, overlay)
    await renderEngine()
    item1.focus()

    pressKey('ArrowDown', item1)
    expect(document.activeElement).toBe(item1)
    expect(document.activeElement).not.toBe(behind)

    // Ревью ТЗ-272: стрелка Up вправо от первого пункта может вернуть фокус на «Закрыть»
    pressKey('ArrowRight', item1)
    expect(document.activeElement).toBe(burger)
  })

  it('далёкий элемент с overlap НЕ перепрыгивает ближайшего соседа без overlap (ревью UX)', async () => {
    document.body.classList.add('is-tv')
    const cur = addFocusable('cur', { left: 0, top: 100, width: 100, height: 40 })
    const near = addFocusable('near', { left: 0, top: 180, width: 20, height: 40 }) // base=40+96=136, overlap=0
    addFocusable('farAligned', { left: 0, top: 500, width: 100, height: 40 }) // base=360, overlap=1
    await renderEngine()
    cur.focus()

    pressKey('ArrowDown', cur)
    expect(document.activeElement).toBe(near)
  })

  it('совместимость с автокомплитом (ТЗ-270): если обработчик инпута вызвал preventDefault — движок не уводит фокус', async () => {
    document.body.classList.add('is-tv')
    const input = addFocusable('search', { left: 0, top: 100, width: 400, height: 50 })
    addFocusable('nav', { left: 0, top: 0, width: 400, height: 50 })
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowUp' || e.key === 'ArrowDown') e.preventDefault()
    })
    await renderEngine()
    input.focus()

    pressKey('ArrowUp', input)
    expect(document.activeElement).toBe(input)
  })

  it('div.focusable без tabindex получает программный фокус (tabIndex=-1)', async () => {
    document.body.classList.add('is-tv')
    const a = addFocusable('a', { left: 0, top: 0, width: 100, height: 40 })
    const div = document.createElement('div')
    div.id = 'divCard'
    div.className = 'focusable'
    setBox(div, { left: 0, top: 100, width: 100, height: 40 })
    document.body.appendChild(div)
    await renderEngine()
    a.focus()

    pressKey('ArrowDown', a)
    expect(document.activeElement).toBe(div)
    expect(div.tabIndex).toBe(-1)
  })

  // ─── ТЗ-273: один проход с SOFT_GATE_PX — сосед с зазором < 20px не пропускается ───

  it('ТЗ-273: три пункта меню в ряд с зазором 16px — Right и Left идут строго по одному пункту', async () => {
    document.body.classList.add('is-tv')
    const home = addFocusable('home', { left: 0, top: 0, width: 100, height: 40 })
    const radio = addFocusable('radio', { left: 116, top: 0, width: 100, height: 40 }) // зазор 16px
    const feed = addFocusable('feed', { left: 232, top: 0, width: 100, height: 40 }) // зазор 16px
    await renderEngine()

    home.focus()
    pressKey('ArrowRight', home)
    expect(document.activeElement).toBe(radio)
    pressKey('ArrowRight', radio)
    expect(document.activeElement).toBe(feed)
    pressKey('ArrowRight', feed)
    expect(document.activeElement).toBe(feed)

    pressKey('ArrowLeft', feed)
    expect(document.activeElement).toBe(radio)
    pressKey('ArrowLeft', radio)
    expect(document.activeElement).toBe(home)
    pressKey('ArrowLeft', home)
    expect(document.activeElement).toBe(home)
  })

  it('ТЗ-273: ряд с зазором 40px (≥ старого strict-гейта) не регрессирует', async () => {
    document.body.classList.add('is-tv')
    const a = addFocusable('a40', { left: 0, top: 0, width: 100, height: 40 })
    const b = addFocusable('b40', { left: 140, top: 0, width: 100, height: 40 })
    const c = addFocusable('c40', { left: 280, top: 0, width: 100, height: 40 })
    await renderEngine()

    a.focus()
    pressKey('ArrowRight', a)
    expect(document.activeElement).toBe(b)
    pressKey('ArrowRight', b)
    expect(document.activeElement).toBe(c)
    pressKey('ArrowLeft', c)
    expect(document.activeElement).toBe(b)
    pressKey('ArrowLeft', b)
    expect(document.activeElement).toBe(a)
  })

  it('ТЗ-273: вертикальный ряд с большими промежутками не регрессирует', async () => {
    document.body.classList.add('is-tv')
    const top = addFocusable('vTop', { left: 0, top: 0, width: 200, height: 50 })
    const mid = addFocusable('vMid', { left: 0, top: 120, width: 200, height: 50 })
    const bottom = addFocusable('vBottom', { left: 0, top: 260, width: 200, height: 50 })
    await renderEngine()

    top.focus()
    pressKey('ArrowDown', top)
    expect(document.activeElement).toBe(mid)
    pressKey('ArrowDown', mid)
    expect(document.activeElement).toBe(bottom)
    pressKey('ArrowUp', bottom)
    expect(document.activeElement).toBe(mid)
    pressKey('ArrowUp', mid)
    expect(document.activeElement).toBe(top)
  })

  it('ТЗ-273: перпендикулярный элемент с малым выступом < 2px («вспять») не побеждает выровненного соседа', async () => {
    document.body.classList.add('is-tv')
    const cur = addFocusable('cur273', { left: 100, top: 0, width: 100, height: 40 }) // 100..200, Y 0..40
    // Выступ вправо всего 1px (< SOFT_GATE_PX=2 отбрасывает), центр ниже cur → overlap=0
    const sliver = addFocusable('sliver', { left: 199, top: 44, width: 100, height: 40 })
    const neighbor = addFocusable('neighbor273', { left: 240, top: 0, width: 100, height: 40 }) // зазор 40px, overlap=1
    await renderEngine()

    cur.focus()
    pressKey('ArrowRight', cur)
    expect(document.activeElement).toBe(neighbor)
    expect(document.activeElement).not.toBe(sliver)
  })
})
