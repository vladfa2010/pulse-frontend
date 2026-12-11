/**
 * =============================================================================
 * PULSE — TZ-271_TV_PERF_PROFILE: CSS/JSX-инварианты ТВ-профиля рендеринга
 * =============================================================================
 *
 * Прогон: npx vitest run src/__tests__/tvPerfProfile.tz271.test.ts
 */

import { describe, it, expect } from 'vitest'
import { readFileSync } from 'fs'
import { join } from 'path'

const css = readFileSync(join(__dirname, '../index.css'), 'utf8')
const pulseLineTsx = readFileSync(join(__dirname, '../components/PulseLine.tsx'), 'utf8')

describe('TZ-271_TV_PERF_PROFILE: инварианты ТВ-профиля', () => {
  it('базовый кегль ТВ снижен до 18px (22px не осталось)', () => {
    const htmlTv = css.match(/html:has\(body\.is-tv\)\s*\{[^}]*\}/)
    const bodyTv = css.match(/(?:^|\n)body\.is-tv\s*\{[^}]*\}/)
    expect(htmlTv?.[0]).toContain('font-size: 18px')
    expect(bodyTv?.[0]).toContain('font-size: 18px')
    expect(htmlTv?.[0]).not.toContain('22px')
    expect(bodyTv?.[0]).not.toContain('22px')
  })

  it('transform: scale(1.04) на фокусе с пульта полностью убран', () => {
    expect(css).not.toMatch(/body\.is-tv[^{]*:focus-visible[^{]*\{[^}]*scale\(/)
    expect(css).not.toContain('body.is-tv .focusable:focus-visible')
    // Cyan-кольцо фокуса при этом сохранено
    const focusRule = css.match(/body\.is-tv \.focusable:focus\s*\{[^}]*\}/)
    expect(focusRule?.[0]).toContain('rgba(0, 212, 255, 0.9)')
  })

  it('backdrop-filter отключён на ТВ для inline-стилей, стекла и навбара (!important)', () => {
    const blurOff = css.match(/body\.is-tv \[style\*="backdrop-filter"\][^{]*\{[^}]*\}/)
    expect(blurOff, 'правило отключения blur на ТВ существует').toBeTruthy()
    const rule = blurOff![0]
    for (const sel of ['.liquid-glass', '.cascade-stack-layer', '.news-frost-layer', 'body.is-tv nav']) {
      expect(rule).toContain(sel)
    }
    expect(rule).toContain('backdrop-filter: none !important')
    expect(rule).toContain('-webkit-backdrop-filter: none !important')
  })

  it('навбар на ТВ получает плотный фон rgba(6, 6, 6, 0.85)', () => {
    const navBg = css.match(/body\.is-tv nav\s*\{\s*background:\s*rgba\(6, 6, 6, 0\.85\) !important;\s*\}/)
    expect(navBg).toBeTruthy()
  })

  it('фоновые анимации .ambient и .pulse-line остановлены на ТВ, в PulseLine добавлен класс', () => {
    const animOff = css.match(/body\.is-tv \.ambient,\s*body\.is-tv \.pulse-line\s*\{[^}]*\}/)
    expect(animOff?.[0]).toContain('display: none !important')
    expect(pulseLineTsx).toContain('className="pulse-line ')
  })

  it('изоляция веба/телефона: все новые правила производительности строго под body.is-tv', () => {
    const start = css.indexOf('/* ─── TZ-271_TV_PERF_PROFILE: упрощение рендеринга')
    const end = css.indexOf('\n/* ───', start + 10)
    const perfBlock = css
      .slice(start, end === -1 ? undefined : end)
      .replace(/\/\*[\s\S]*?\*\//g, '')
    const selectors = perfBlock
      .split('}')
      .map((chunk) => chunk.split('{')[0])
      .filter((s) => s.includes('backdrop-filter') || s.includes('.ambient') || s.includes('.pulse-line') || s.includes('nav'))
    expect(selectors.length).toBeGreaterThanOrEqual(3)
    for (const sel of selectors) {
      for (const part of sel.split(',')) {
        const trimmed = part.trim()
        if (!trimmed) continue
        expect(trimmed.startsWith('body.is-tv'), `селектор «${trimmed}» должен начинаться с body.is-tv`).toBe(true)
      }
    }
  })
})
