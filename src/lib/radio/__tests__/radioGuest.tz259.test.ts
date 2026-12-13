/**
 * =============================================================================
 * PULSE — ТЗ-259: качество речи в гостевом режиме радио
 * =============================================================================
 *
 * Прогон: npx vitest run src/lib/radio/__tests__/radioGuest.tz259.test.ts
 */

import { describe, it, expect } from 'vitest'
import { buildGreeting } from '@/lib/radio/greeting'
import { buildGuestPersonalSummary, buildQuotesSegments } from '@/lib/radio/summary'
import { sanitizeForTts } from '@/lib/radio/ttsSanitizer'
import type { RadioNewsItem } from '@/types/radio'

const D = new Date(2026, 11, 11, 12, 0, 0)
const MOOD = 'Тестовый настрой.'

const item = (over: Partial<RadioNewsItem> = {}): RadioNewsItem => ({
  id: 'n1',
  title: 'Заголовок',
  text: 'Текст новости',
  source: 'РБК',
  sources: ['РБК'],
  publishedAt: D.toISOString(),
  score: 8,
  tags: ['нефть'],
  sentiment: 'neutral',
  reprint: false,
  ...over,
} as RadioNewsItem)

describe('ТЗ-259 задача 1: гостевое приветствие', () => {
  it('N = 0: своя фраза состояния без счётчика и без «можно расслабиться»', () => {
    const g = buildGreeting(0, 0, D, false, MOOD)
    expect(g).toContain('Смотрю без персонализации — расскажу, что происходит на рынке в целом.')
    expect(g).not.toContain('можно расслабиться')
    expect(g).not.toContain('непрочитанн')
    expect(g).not.toContain('У вас')
  })

  it('N > 0: «Собрал N главную новость / главные новости / главных новостей» с плюрализацией', () => {
    expect(buildGreeting(1, 1, D, false, MOOD)).toContain('Собрал 1 главную новость — начну с самого важного.')
    expect(buildGreeting(3, 3, D, false, MOOD)).toContain('Собрал 3 главные новости — начну с самого важного.')
    expect(buildGreeting(5, 5, D, false, MOOD)).toContain('Собрал 5 главных новостей — начну с самого важного.')
    expect(buildGreeting(12, 5, D, false, MOOD)).toContain('Собрал 5 главных новостей — начну с самого важного.')
    expect(buildGreeting(21, 21, D, false, MOOD)).toContain('Собрал 21 главную новость — начну с самого важного.')
  })

  it('авторизованный пользователь: формулировки не изменились', () => {
    expect(buildGreeting(0, 0, D, true, MOOD)).toContain('Нового для вас пока нет — можно расслабиться.')
    expect(buildGreeting(1, 1, D, true, MOOD)).toContain('У вас 1 непрочитанная — зачитаю все.')
    expect(buildGreeting(12, 5, D, true, MOOD)).toContain('Собрал для вас 5 главных из ваших 12 непрочитанных.')
    expect(buildGreeting(3, 3, D, true, MOOD)).not.toContain('Войдите в аккаунт')
  })
})

describe('ТЗ-259 задача 2: CTA гостя и санитайзер', () => {
  it('точный текст CTA с тегом <#0.5#>, sanitizeForTts сохраняет паузу и тире', () => {
    const g = buildGreeting(0, 0, D, false, MOOD)
    expect(g).toContain(
      'Войдите в аккаунт — будет персональная подборка под ваши интересы. ' +
      'Так мы сэкономим ваше время, <#0.5#> а время — это деньги. ' +
      'Без входа тоже послушаем: разберу главное по рынку в целом.'
    )
    const clean = sanitizeForTts(g)
    expect(clean).toContain('<#0.5#>')
    expect(clean).not.toContain('А нет — не страшно')
  })
})

describe('ТЗ-259 задача 3: персональное саммари гостя', () => {
  it('пустая лента → CTA после входа, а не «Вы всё прочитали»', () => {
    const res = buildGuestPersonalSummary([], new Set(), [], 4)
    expect(res.segments).toHaveLength(1)
    expect(res.segments[0].text).toBe('Персональное саммари доступно после входа. Тогда я соберу эфир под ваши интересы.')
    expect(res.segments[0].text).not.toContain('Вы всё прочитали')
    expect(res.pickedIds.size).toBe(0)
  })

  it('непустая лента → no-interests режим «Ваши интересы пока не заданы…», финал — CTA входа', () => {
    const res = buildGuestPersonalSummary([item()], new Set(), [], 4)
    expect(res.segments[0].text).toContain('Ваши интересы пока не заданы')
    expect(res.segments[0].text).not.toContain('Вы всё прочитали')
    const last = res.segments[res.segments.length - 1].text
    expect(last).toBe('Это общая картина. Войдите в аккаунт — и я начну саммари с того, что важно именно вам.')
    expect(last).not.toContain('Отметьте свои темы в портфеле')
    expect(res.pickedIds.has('n1')).toBe(true)
  })
})

describe('ТЗ-259 задача 4: пустое наблюдение', () => {
  it('гость слышит CTA после входа, авторизованный — прежний текст', () => {
    expect(buildQuotesSegments([], false)[0].text).toBe(
      'Наблюдение за активами — после входа. Добавите интересные инструменты, и я буду следить за ними в каждом эфире.'
    )
    expect(buildQuotesSegments([])[0].text).toBe('Наблюдение пусто — добавьте активы, и я буду следить за ними.')
    expect(buildQuotesSegments([], true)[0].text).toBe('Наблюдение пусто — добавьте активы, и я буду следить за ними.')
  })
})
