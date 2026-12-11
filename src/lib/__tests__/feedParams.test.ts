import { describe, it, expect } from 'vitest'
import { buildFeedParams, parseFeedParams } from '../feedParams'

describe('feedParams', () => {
  describe('buildFeedParams', () => {
    it('returns empty params when both are empty', () => {
      const params = buildFeedParams(null, null)
      expect(params.toString()).toBe('')
    })

    it('returns empty params for whitespace-only values', () => {
      const params = buildFeedParams('   ', '  ')
      expect(params.toString()).toBe('')
    })

    it('builds tag-only params', () => {
      const params = buildFeedParams('Сбербанк', null)
      expect(params.toString()).toBe('tag=%D0%A1%D0%B1%D0%B5%D1%80%D0%B1%D0%B0%D0%BD%D0%BA')
    })

    it('builds q-only params', () => {
      const params = buildFeedParams(null, 'дивиденды')
      expect(params.toString()).toBe('q=%D0%B4%D0%B8%D0%B2%D0%B8%D0%B4%D0%B5%D0%BD%D0%B4%D1%8B')
    })

    it('builds tag + q params with tag first', () => {
      const params = buildFeedParams('Сбербанк', 'дивиденды')
      expect(params.toString()).toBe(
        'tag=%D0%A1%D0%B1%D0%B5%D1%80%D0%B1%D0%B0%D0%BD%D0%BA&q=%D0%B4%D0%B8%D0%B2%D0%B8%D0%B4%D0%B5%D0%BD%D0%B4%D1%8B'
      )
    })

    it('trims whitespace', () => {
      const params = buildFeedParams('  Сбербанк  ', '  дивиденды  ')
      expect(params.get('tag')).toBe('Сбербанк')
      expect(params.get('q')).toBe('дивиденды')
    })

    // ТЗ-260 Задача 5: режим «только непрочитанные»
    it('builds unread flag last (ТЗ-260)', () => {
      const params = buildFeedParams('Сбербанк', null, true)
      expect(params.toString()).toBe(
        'tag=%D0%A1%D0%B1%D0%B5%D1%80%D0%B1%D0%B0%D0%BD%D0%BA&unread=1'
      )
    })

    it('omits unread by default (back-compat)', () => {
      expect(buildFeedParams('Сбербанк', null).get('unread')).toBeNull()
    })

    // ТЗ-256: фильтр «Радар» — четвёртый параметр после unread
    it('builds source=proactive after unread (ТЗ-256)', () => {
      const params = buildFeedParams('Селигдар', null, true, 'proactive')
      expect(params.toString()).toBe(
        'tag=%D0%A1%D0%B5%D0%BB%D0%B8%D0%B3%D0%B4%D0%B0%D1%80&unread=1&source=proactive'
      )
    })

    it('omits source when null/whitespace', () => {
      expect(buildFeedParams(null, null, false, null).get('source')).toBeNull()
      expect(buildFeedParams(null, null, false, '  ').get('source')).toBeNull()
    })
  })

  describe('parseFeedParams', () => {
    it('parses empty params', () => {
      expect(parseFeedParams(new URLSearchParams())).toEqual({ tag: null, q: null, unread: false, source: null })
    })

    it('parses tag and q', () => {
      const sp = new URLSearchParams('tag=Сбербанк&q=дивиденды')
      expect(parseFeedParams(sp)).toEqual({ tag: 'Сбербанк', q: 'дивиденды', unread: false, source: null })
    })

    it('normalizes empty strings to null', () => {
      const sp = new URLSearchParams('tag=&q=')
      expect(parseFeedParams(sp)).toEqual({ tag: null, q: null, unread: false, source: null })
    })

    it('trims whitespace', () => {
      const sp = new URLSearchParams('tag=  Сбербанк  &q=  дивиденды  ')
      expect(parseFeedParams(sp)).toEqual({ tag: 'Сбербанк', q: 'дивиденды', unread: false, source: null })
    })

    it('parses unread=1 (ТЗ-260)', () => {
      const sp = new URLSearchParams('tag=Сбербанк&unread=1')
      expect(parseFeedParams(sp)).toEqual({ tag: 'Сбербанк', q: null, unread: true, source: null })
    })

    it('unread absent → false', () => {
      const sp = new URLSearchParams('tag=Сбербанк')
      expect(parseFeedParams(sp).unread).toBe(false)
    })

    it('parses source=proactive with tag and unread (ТЗ-256)', () => {
      const sp = new URLSearchParams('tag=Селигдар&unread=1&source=proactive')
      expect(parseFeedParams(sp)).toEqual({ tag: 'Селигдар', q: null, unread: true, source: 'proactive' })
    })
  })
})
