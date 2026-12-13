/**
 * =============================================================================
 * PULSE — ТЗ-259 задача 3: кнопка «◉ моё саммари» видна и кликабельна у гостя
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/__tests__/summaryBar.tz259.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, screen, fireEvent, cleanup } from '@testing-library/react'
import { MemoryRouter } from 'react-router'
import { SummaryBar } from '@/components/radio/SummaryBar'

function renderBar(isLoggedIn: boolean, onReadPersonal = vi.fn()) {
  return {
    onReadPersonal,
    ...render(
      <MemoryRouter>
        <SummaryBar
          freshCount={0}
          threshold={20}
          setThreshold={() => {}}
          marketCached={null}
          marketFresh={null}
          onReadPersonal={onReadPersonal}
          onReadMarketCached={() => {}}
          onReadMarketFresh={() => {}}
          onReadCalendar={() => {}}
          onReadQuotes={() => {}}
          onDismissMarketCached={() => {}}
          onDismissMarketFresh={() => {}}
          isLoggedIn={isLoggedIn}
        />
      </MemoryRouter>,
    ),
  }
}

describe('SummaryBar — ТЗ-259', () => {
  afterEach(() => cleanup())

  it('гость видит кнопку «◉ моё саммари» и клик вызывает onReadPersonal', () => {
    const { onReadPersonal } = renderBar(false)
    const btn = screen.getByRole('button', { name: '◉ моё саммари' })
    expect(btn).toBeTruthy()
    fireEvent.click(btn)
    expect(onReadPersonal).toHaveBeenCalledTimes(1)
  })

  it('авторизованный видит кнопку с прежним title', () => {
    renderBar(true)
    expect(screen.getByRole('button', { name: '◉ моё саммари' }).getAttribute('title')).toBe('Прочитать, что важного вы пропустили')
  })
})
