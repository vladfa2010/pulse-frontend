/**
 * =============================================================================
 * PULSE — ТЗ-233: мета-строка периода бакета («18:00 – 24:00 · вчера»)
 * =============================================================================
 *
 * Прогон: npx vitest run src/components/__tests__/bucketformat.tz233.test.ts
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { fmtRange, fmtDateTime } from '@/components/BucketDigestBlock'

describe('ТЗ-233: fmtRange / fmtDateTime', () => {
  beforeEach(() => {
    vi.useFakeTimers()
    // 08.12.2026 15:00 МСК
    vi.setSystemTime(new Date('2026-12-08T12:00:00.000Z'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('вчерашний вечер → «18:00 – 24:00 · вчера» (en-dash, полночь = 24:00)', () => {
    expect(fmtRange('2026-12-07T15:00:00.000Z', '2026-12-07T21:00:00.000Z')).toBe(
      '18:00 – 24:00 · вчера',
    )
  })

  it('сегодняшняя ночь → «00:00 – 06:00 · сегодня»', () => {
    expect(fmtRange('2026-12-07T21:00:00.000Z', '2026-12-08T03:00:00.000Z')).toBe(
      '00:00 – 06:00 · сегодня',
    )
  })

  it('метка дня считается по Europe/Moscow, а не по UTC', () => {
    // 07.12 23:59:59 МСК — окно ещё «сегодня»
    vi.setSystemTime(new Date('2026-12-07T20:59:59.000Z'))
    expect(fmtRange('2026-12-07T15:00:00.000Z', '2026-12-07T21:00:00.000Z')).toBe(
      '18:00 – 24:00 · сегодня',
    )
    // 08.12 00:00:01 МСК — то же окно уже «вчера»
    vi.setSystemTime(new Date('2026-12-07T21:00:01.000Z'))
    expect(fmtRange('2026-12-07T15:00:00.000Z', '2026-12-07T21:00:00.000Z')).toBe(
      '18:00 – 24:00 · вчера',
    )
  })

  it('fmtDateTime: dd.mm.yyyy, HH:MM в МСК, ведущие нули, без « г.»', () => {
    expect(fmtDateTime('2026-12-04T15:00:00.000Z')).toBe('04.12.2026, 18:00')
    expect(fmtDateTime('2026-01-05T06:05:00.000Z')).toBe('05.01.2026, 09:05')
  })
})
