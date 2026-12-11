/**
 * =============================================================================
 * PULSE — ТЗ-271: BorderGlow — sweepDelay / sweepAngleEnd / sweepScale,
 * отмена при hover/unmount, гейт handlePointerMove во время пробега.
 * Стоковые вызовы (без новых пропсов) сохраняют прежнее поведение.
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/__tests__/borderglow.tz271.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, cleanup, fireEvent, act } from '@testing-library/react'
import BorderGlow from '@/components/BorderGlow'

class IOStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

describe('BorderGlow (ТЗ-271)', () => {
  let now = 0
  let rafSeq = 0
  let rafCallbacks = new Map<number, FrameRequestCallback>()

  function advance(ms: number) {
    let remaining = ms
    while (remaining > 0) {
      const dt = Math.min(16, remaining)
      now += dt
      remaining -= dt
      act(() => {
        vi.advanceTimersByTime(dt)
        const cbs = Array.from(rafCallbacks.entries())
        rafCallbacks.clear()
        cbs.forEach(([, cb]) => cb(now))
      })
    }
  }

  function getAngle(el: HTMLElement): number {
    const borderLayer = el.firstElementChild as HTMLElement
    const mask = borderLayer.style.maskImage || (borderLayer.style as any).webkitMaskImage || ''
    const m = mask.match(/from\s+([\d.]+)deg/)
    return m ? parseFloat(m[1]) : NaN
  }

  beforeEach(() => {
    now = 0
    rafSeq = 0
    rafCallbacks = new Map()
    vi.useFakeTimers()
    vi.spyOn(performance, 'now').mockImplementation(() => now)
    vi.stubGlobal('IntersectionObserver', IOStub)
    vi.stubGlobal('requestAnimationFrame', (cb: FrameRequestCallback) => {
      const id = ++rafSeq
      rafCallbacks.set(id, cb)
      return id
    })
    vi.stubGlobal('cancelAnimationFrame', (id: number) => {
      rafCallbacks.delete(id)
    })
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('кастомный пробег: пауза 1 с → onSweepStart → 1.75 круга (740°) → onSweepEnd на ~13.3 с', () => {
    const onSweepStart = vi.fn()
    const onSweepEnd = vi.fn()
    const utils = render(
      <BorderGlow
        animated
        sweepSignal={1}
        onSweepStart={onSweepStart}
        onSweepEnd={onSweepEnd}
        sweepDelay={1000}
        sweepAngleEnd={740}
        sweepScale={3.08}
      >
        <div>контент</div>
      </BorderGlow>,
    )
    const el = utils.container.firstElementChild as HTMLElement
    expect(onSweepStart).not.toHaveBeenCalled()

    advance(500)
    expect(onSweepStart).not.toHaveBeenCalled()

    advance(500) // t = 1000
    expect(onSweepStart).toHaveBeenCalledTimes(1)
    expect(getAngle(el)).toBeCloseTo(110, 0)

    // Во время пробега pointermove не перезаписывает угол
    fireEvent.pointerMove(el, { clientX: 9999, clientY: 9999 })
    expect(getAngle(el)).toBeCloseTo(110, 0)

    advance(11550) // t = 12550 — конец фазы 3 (110 + 630°)
    expect(getAngle(el)).toBeCloseTo(740, 0)
    expect(onSweepEnd).not.toHaveBeenCalled()

    advance(800) // t = 13350 — фаза 4 завершена на 13320
    expect(onSweepEnd).toHaveBeenCalledTimes(1)
  })

  it('pointerenter во время sweepDelay отменяет автопробег (onSweepStart не вызывается)', () => {
    const onSweepStart = vi.fn()
    const onSweepEnd = vi.fn()
    const { container } = render(
      <BorderGlow
        animated
        sweepSignal={1}
        onSweepStart={onSweepStart}
        onSweepEnd={onSweepEnd}
        sweepDelay={1000}
        sweepAngleEnd={740}
        sweepScale={3.08}
      >
        <div>контент</div>
      </BorderGlow>,
    )
    const card = container.firstElementChild as HTMLElement

    advance(300)
    fireEvent.pointerEnter(card)
    advance(20000)

    expect(onSweepStart).not.toHaveBeenCalled()
    expect(onSweepEnd).not.toHaveBeenCalled()
  })

  it('стоковый пробег (без новых пропсов): стартует сразу, 465°, завершается ~4 с', () => {
    const onSweepStart = vi.fn()
    const onSweepEnd = vi.fn()
    const { container } = render(
      <BorderGlow animated sweepSignal={1} onSweepStart={onSweepStart} onSweepEnd={onSweepEnd}>
        <div>контент</div>
      </BorderGlow>,
    )
    const el = container.firstElementChild as HTMLElement
    expect(onSweepStart).toHaveBeenCalledTimes(1)
    expect(getAngle(el)).toBeCloseTo(110, 0)

    advance(3750)
    expect(getAngle(el)).toBeCloseTo(465, 0)
    advance(300)
    expect(onSweepEnd).toHaveBeenCalledTimes(1)
  })

  it('unmount во время паузы и пробега отменяет таймеры и rAF без ошибок', () => {
    const onSweepStart = vi.fn()
    const first = render(
      <BorderGlow animated sweepSignal={1} onSweepStart={onSweepStart} sweepDelay={1000}>
        <div>контент</div>
      </BorderGlow>,
    )
    advance(200)
    first.unmount()
    advance(5000)
    expect(onSweepStart).not.toHaveBeenCalled()

    const second = render(
      <BorderGlow animated sweepSignal={1} onSweepStart={onSweepStart} sweepDelay={1000} sweepScale={3.08}>
        <div>контент</div>
      </BorderGlow>,
    )
    advance(1500)
    expect(onSweepStart).toHaveBeenCalledTimes(1)
    second.unmount()
    expect(() => advance(20000)).not.toThrow()
  })

  it('ре-рендер родителя с новым инлайн onSweepStart и тем же sweepSignal НЕ перезапускает пробег', () => {
    const calls: string[] = []
    const utils = render(
      <BorderGlow animated sweepSignal={1} onSweepStart={() => calls.push('start')} onSweepEnd={() => calls.push('end')}>
        <div>контент</div>
      </BorderGlow>,
    )
    advance(4500)
    expect(calls).toEqual(['start', 'end'])

    // Новые инлайн-ссылки колбэков на каждом рендере (как setMarkedIds в карусели)
    for (let i = 0; i < 3; i++) {
      utils.rerender(
        <BorderGlow animated sweepSignal={1} onSweepStart={() => calls.push('start')} onSweepEnd={() => calls.push('end')}>
          <div>контент {i}</div>
        </BorderGlow>,
      )
      advance(1000)
    }
    expect(calls).toEqual(['start', 'end'])
  })
})
