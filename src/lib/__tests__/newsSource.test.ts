import { describe, it, expect } from 'vitest'
import { displayNewsSource } from '../newsSource'

describe('displayNewsSource (ТЗ-256)', () => {
  it('обычный источник возвращается как есть', () => {
    expect(displayNewsSource({ source: 'Reuters', all_sources: ['reuters.com'] })).toBe('Reuters')
  })

  it('proactive с all_sources показывает «Радар · домен»', () => {
    expect(displayNewsSource({ source: 'proactive', all_sources: ['seligdar.ru'], url: 'https://seligdar.ru/news/1' }))
      .toBe('Радар · seligdar.ru')
  })

  it('proactive без all_sources берёт host из url без www', () => {
    expect(displayNewsSource({ source: 'proactive', all_sources: [], url: 'https://www.polyus.com/press/1' }))
      .toBe('Радар · polyus.com')
  })

  it('proactive без all_sources и с битым url → «Радар»', () => {
    expect(displayNewsSource({ source: 'proactive', all_sources: [], url: 'not-url' })).toBe('Радар')
  })

  it('пустой source → пустая строка', () => {
    expect(displayNewsSource({ source: null })).toBe('')
  })
})
