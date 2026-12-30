/**
 * =============================================================================
 * PULSE — ТЗ-264: качество речи эфира (годы, каскад, дубли заголовков, темы, эмодзи)
 * =============================================================================
 *
 * Прогон: npx vitest run src/lib/radio/__tests__/speechQuality.tz264.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, renderHook, act, cleanup } from '@testing-library/react'
import { sanitizeForTts, yearToOrdinalWords } from '@/lib/radio/ttsSanitizer'
import { stripTitlePrefix, cleanRadioText, formatTitleWithBody } from '@/lib/radio/textClean'
import { buildSegments } from '@/lib/radio/scripts'
import { buildPersonalSummary, buildMarketSummary } from '@/lib/radio/summary'
import { adaptPulseToNewsItem } from '@/lib/radio/newsAdapter'
import { buildReflectReasoning, getTopUserTheme } from '@/lib/radio/buildReflectReasoning'
import { buildTagMap } from '@/lib/radio/tagMap'
import { useSpeech } from '@/hooks/useSpeech'
import { QueuePanel } from '@/components/radio/QueuePanel'
import type { NewsArticle } from '@/types/news'
import type { RadioNewsItem } from '@/types/radio'

const mocks = vi.hoisted(() => {
  const mockAudio = {
    src: '',
    paused: false,
    onended: null as (() => void) | null,
    onerror: null as (() => void) | null,
    play: vi.fn().mockResolvedValue(undefined),
    pause: vi.fn(),
  }
  return {
    mockAudio,
    loadMp3: vi.fn().mockResolvedValue(new Blob(['mp3'])),
  }
})

vi.mock('@/lib/radio/mp3Cache', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/radio/mp3Cache')>()),
  loadMp3: (...args: any[]) => mocks.loadMp3(...args),
}))
vi.mock('@/services/audioContext', () => ({
  getTtsElement: () => mocks.mockAudio,
}))

URL.createObjectURL = vi.fn(() => 'blob:mock-url')
URL.revokeObjectURL = vi.fn()

function makeItem(over: Partial<RadioNewsItem> = {}): RadioNewsItem {
  return {
    id: 'n1',
    time: '2026-12-14T10:00:00Z',
    title: 'Заголовок',
    text: 'Текст новости',
    source: 'РБК',
    url: '',
    tags: [],
    score: 5,
    reprint: false,
    sources: ['РБК'],
    tagImpact: [],
    sentimentReasoning: '',
    clusterId: null,
    clusterSize: null,
    clusterPosition: null,
    clusterGrowing: null,
    ...over,
  }
}

describe('ТЗ-264 задача 1: ординальные годы со склонением', () => {
  it('дательный (предлог + YYYY + году), родительный (YYYY + года), именительный (YYYY + год)', () => {
    expect(sanitizeForTts('применение в 2027 году')).toBe('применение в две тысячи двадцать седьмом году')
    expect(sanitizeForTts('к 2026 году')).toBe('к две тысячи двадцать шестому году')
    expect(sanitizeForTts('конец 2026 года')).toBe('конец две тысячи двадцать шестого года')
    expect(sanitizeForTts('наступил 2027 год')).toBe('наступил две тысячи двадцать седьмой год')
    expect(sanitizeForTts('перенесли на 2027 год')).toBe('перенесли на две тысячи двадцать седьмой год')
    expect(sanitizeForTts('о 2027 годе')).toBe('о две тысячи двадцать седьмом годе')
  })

  it('без слова «год» — кардинальные, как раньше; № и даты DD.MM.YYYY не трогаем', () => {
    expect(sanitizeForTts('за 2027')).toBe('за две тысячи двадцать семь')
    expect(sanitizeForTts('отчётность 2026')).toBe('отчётность две тысячи двадцать шесть')
    expect(sanitizeForTts('выборы-2027')).toBe('выборы-две тысячи двадцать семь')
    expect(sanitizeForTts('№ 2026 и 11.12.2026')).toBe('№ 2026 и 11.12.2026')
  })

  it('круглые годы 2000 и разряды ≥ 100 (2100, 2005, 2030, 2003, 2021)', () => {
    expect(sanitizeForTts('в 2000 году')).toBe('в двухтысячном году')
    expect(sanitizeForTts('2000 года')).toBe('двухтысячного года')
    expect(sanitizeForTts('2000 год')).toBe('двухтысячный год')
    expect(sanitizeForTts('к 2100 году')).toBe('к две тысячи сотому году')
    expect(sanitizeForTts('2100 года')).toBe('две тысячи сотого года')
    expect(sanitizeForTts('2100 год')).toBe('две тысячи сотый год')
    expect(sanitizeForTts('в 2005 году')).toBe('в две тысячи пятом году')
    expect(sanitizeForTts('2030 год')).toBe('две тысячи тридцатый год')
    expect(sanitizeForTts('2030 года')).toBe('две тысячи тридцатого года')
    expect(sanitizeForTts('в 2003 году')).toBe('в две тысячи третьем году')
    expect(sanitizeForTts('2003 года')).toBe('две тысячи третьего года')
    expect(sanitizeForTts('в 2021 году')).toBe('в две тысячи двадцать первом году')
    expect(yearToOrdinalWords(2150, 'dat')).toBe('две тысячи сто пятидесятому')
    expect(yearToOrdinalWords(2150, 'prep')).toBe('две тысячи сто пятидесятом')
    expect(yearToOrdinalWords(1998, 'gen')).toBe('тысяча девятьсот девяносто восьмого')
  })

  it('идемпотентность sanitizeForTts для ключа mp3Cache (warm-start ТЗ-258)', () => {
    const once = sanitizeForTts('В 2027 году и к 2000 году, конец 2100 года')
    expect(sanitizeForTts(once)).toBe(once)
  })
})

describe('ТЗ-264 задача 2: каскад «источник подал / источники подали»', () => {
  it('первоисточник: clusterSize=2 → ед.ч., clusterSize=3 → мн.ч.', () => {
    const one = buildSegments(
      makeItem({ clusterId: 'c1', clusterSize: 2, clusterPosition: 1 }),
      'text',
      '',
    )[0].text
    expect(one).toContain('Сюжет подал ещё один источник. ')
    expect(one).not.toContain('подали')

    const two = buildSegments(
      makeItem({ clusterId: 'c1', clusterSize: 3, clusterPosition: 1 }),
      'text',
      '',
    )[0].text
    expect(two).toContain('Сюжет подали ещё 2 источника. ')
  })

  it('перепечатка: clusterSize=2 → «перепечатал ещё один источник», clusterSize=3 → «перепечатали ещё 2 источника»', () => {
    const one = buildSegments(
      makeItem({ clusterId: 'c1', clusterSize: 2, clusterPosition: 2, sources: ['РБК', 'ТАСС'] }),
      'text',
      '',
    )[0].text
    expect(one).toContain('Сюжет первым подал РБК, перепечатал ещё один источник. ')

    const two = buildSegments(
      makeItem({ clusterId: 'c1', clusterSize: 3, clusterPosition: 2, sources: ['РБК', 'ТАСС', 'Известия'] }),
      'text',
      '',
    )[0].text
    expect(two).toContain('Сюжет первым подал РБК, перепечатали ещё 2 источника. ')
  })

  it('живой каскад (clusterGrowing) — без двойного «Сюжет» (ТЗ-267)', () => {
    const segs = buildSegments(
      makeItem({ clusterId: 'c1', clusterSize: 2, clusterPosition: 1, clusterGrowing: true }),
      'text',
      '',
    )
    // ТЗ-267 задача 1: «Сюжет» один раз в предложении
    expect(segs[0].text).toContain('Сюжет развивается прямо сейчас — его подал ещё один источник. ')
    expect(segs[0].text).not.toContain('Сюжет развивается прямо сейчас: Сюжет')
  })
})

describe('ТЗ-264 задача 3: дедуп префикса заголовка в эфире и саммари', () => {
  it('точный дубль и префикс с точкой/абзацем читаются один раз', () => {
    expect(stripTitlePrefix('Нефть дорожает', 'Нефть дорожает')).toBe('')
    expect(buildSegments(makeItem({ title: 'Нефть дорожает', text: 'Нефть дорожает', score: 0 }), 'text', '')[0].text)
      .toBe('Нефть дорожает')
    expect(stripTitlePrefix('Нефть дорожает', 'Нефть дорожает. Цены выросли на 5%.'))
      .toBe('Цены выросли на 5%.')
    expect(stripTitlePrefix('Нефть дорожает', 'Нефть дорожает\n\nЦены выросли на 5%.'))
      .toBe('Цены выросли на 5%.')
  })

  it('заголовок с эмодзи и markdown совпадает с очищенным началом текста', () => {
    const title = '🚫 **ОПЕК+** сократила добычу'
    const text = 'ОПЕК+ сократила добычу. Решение принято. Детали встречи.'
    expect(formatTitleWithBody(title, text)).toBe('🚫 **ОПЕК+** сократила добычу. Решение принято. Детали встречи.')
  })

  it('обрезанный посреди слова/фразы заголовок Telegram склеивается без повтора и без потери слов (ревью)', () => {
    const t1 = 'Размышления о том, какой будет архитектура безопасности в Е'
    const s1 = 'Размышления о том, какой будет архитектура безопасности в Европе, в самом разгаре.\n\nЕвропейцы рвутся на переговоры.'
    expect(formatTitleWithBody(t1, s1)).toBe(s1)

    const t2 = 'Путин заявил советникам, что он уверен в том, что'
    const s2 = 'Путин заявил советникам, что он уверен в том, что войска возьмут контроль к июню. Далее переговоры.'
    expect(formatTitleWithBody(t2, s2)).toBe(s2)

    const t3 = 'Заголовок без продолжения'
    expect(formatTitleWithBody(t3, 'Заголовок без продолжения, уточнённый в первом же предложении.'))
      .toBe('Заголовок без продолжения, уточнённый в первом же предложении.')
  })

  it('текст без пересечения — без изменений; buildPersonalSummary и buildMarketSummary тоже без дубля', () => {
    expect(stripTitlePrefix('Нефть', 'Золото подешевело. Детали.').toString()).toBe('Золото подешевело. Детали.')
    const item = makeItem({ title: 'Нефть дорожает', text: 'Нефть дорожает. Цены выросли.' })
    const personal = buildPersonalSummary([item], new Set(), [], 4, [])
    expect(personal.segments.some((s) => s.text.includes('Нефть дорожает. Цены выросли.'))).toBe(true)
    expect(personal.segments.some((s) => s.text.includes('Нефть дорожает. Нефть дорожает'))).toBe(false)

    const market = buildMarketSummary([makeItem({ ...item, score: 9 })], [], 10, 50)
    expect(market.segments.some((s) => s.text.includes('Срочное: Нефть дорожает. Цены выросли.'))).toBe(true)
    expect(market.segments.some((s) => s.text.includes('Нефть дорожает. Нефть дорожает'))).toBe(false)
  })
})

describe('ТЗ-264 регрессии ревью тимлида (прод-карточки и краевые случаи)', () => {
  it('блокер: продолжение одним предложением без финальной точки и «.Текст» без пробела не теряются', () => {
    const t = '#украина #геополитика #прогноз\nВладимир Путин заявил своим советникам, что он уверен в том, что'
    const s = `${t} российские войска возьмут контроль над Донбассом к июню, и тогда он будет готов вести переговоры — BBG`
    expect(formatTitleWithBody(t, s)).toBe(s)
    expect(formatTitleWithBody('Нефть дорожает', 'Нефть дорожает. Цены выросли на 5%'))
      .toBe('Нефть дорожает. Цены выросли на 5%')
    expect(formatTitleWithBody('Нефть дорожает', 'Нефть дорожает.Цены выросли.'))
      .toBe('Нефть дорожает. Цены выросли.')
  })

  it('major: заголовок с дефисами («когда-то») дедуплицируется так же, как без дефисов', () => {
    const t = 'Когда-то популярный мемкоин'
    expect(formatTitleWithBody(t, 'Когда-то популярный мемкоин. Взлетел на 40%.'))
      .toBe('Когда-то популярный мемкоин. Взлетел на 40%.')
    expect(formatTitleWithBody(t, 'Когда-то популярный мемкоин взлетел на 40%.'))
      .toBe('Когда-то популярный мемкоин взлетел на 40%.')
  })

  it('major: TG-bold с пробелами у маркеров («**Резаи: **», «мемкоин** PNUT, **как») очищается', () => {
    expect(cleanRadioText('**Резаи: **предпринимаются **шаги**')).toBe('Резаи: предпринимаются шаги')
    expect(cleanRadioText('мемкоин** PNUT, **как')).toBe('мемкоин PNUT, как')
  })

  it('minor: короткие заголовки и mid-word совпадения не съедают первое предложение', () => {
    expect(formatTitleWithBody('Нефть', 'Нефть подорожала на 5%. Далее детали.'))
      .toBe('Нефть подорожала на 5%. Далее детали.')
    expect(formatTitleWithBody('А', 'Абрикосы подорожали. Урожай.'))
      .toBe('А. Абрикосы подорожали. Урожай.')
    expect(formatTitleWithBody('12', '125 человек пострадали. Детали.'))
      .toBe('12. 125 человек пострадали. Детали.')
    expect(formatTitleWithBody('Сбер', 'Сбербанк отчитался. Далее.'))
      .toBe('Сбер. Сбербанк отчитался. Далее.')
  })

  it('minor: HTML-сущности без тегов (<) декодируются в adaptPulseToNewsItem', () => {
    const item = adaptPulseToNewsItem(
      {
        id: 'ent1',
        title_ru: 'Kodiak: Win Doesn&#x27;t Address My&#xA0;Commercial Fears &amp; Risks',
        summary_ru: 'Цена выросла на&nbsp;5%.',
      } as any,
      new Set(),
      new Map(),
    )
    expect(item.title).toBe("Kodiak: Win Doesn't Address My Commercial Fears & Risks")
    expect(item.text).toBe('Цена выросла на 5%.')
  })

  it('nit: заголовок, уже заканчивающийся на точку, не даёт двойную точку «..»', () => {
    const t = 'Резаи: амбарная книга.'
    const s = 'Резаи: амбарная книга.\n\nВооруженным силам отданы приказы.'
    expect(formatTitleWithBody(t, s)).toBe('Резаи: амбарная книга. Вооруженным силам отданы приказы.')
    expect(buildSegments(makeItem({ title: t, text: s, score: 0 }), 'text', '')[0].text)
      .toBe('Резаи: амбарная книга. Вооруженным силам отданы приказы.')
  })
})

describe('ТЗ-264 задача 4: префикс «По вашей теме …» один раз на серию', () => {
  const tagMap = buildTagMap([{ tag_id: 't-oil', tag_name: 'нефть' }])
  const userTags = new Set(['t-oil'])

  function oilItem(id: string, reasoning: string, tag = 't-oil'): RadioNewsItem {
    return makeItem({
      id,
      tagImpact: [{ tag, score: 8, reasoning }],
    })
  }

  it('buildReflectReasoning: при совпадении с prevUserTheme префикс опускается, иначе добавляется', () => {
    const item = oilItem('a', 'Маржа вырастет')
    expect(getTopUserTheme(item, userTags)).toBe('t-oil')
    expect(buildReflectReasoning(item, userTags, tagMap)).toBe('По вашей теме нефть: Маржа вырастет')
    expect(buildReflectReasoning(item, userTags, tagMap, 't-oil')).toBe('Маржа вырастет')
    expect(buildReflectReasoning(item, userTags, tagMap, 't-other')).toBe('По вашей теме нефть: Маржа вырастет')
    expect(getTopUserTheme(makeItem(), userTags)).toBeNull()
  })

  it('useSpeech.enqueue: серия одной темы → префикс на первой; смена темы и stopAll → префикс возвращается', async () => {
    const { result } = renderHook(() =>
      useSpeech({ provider: 'minimax', userTagIds: userTags, tagMap }),
    )

    await act(async () => {
      result.current.enqueue(oilItem('n1', 'Причина 1'), 'эфир · 1 из 3', 'reflect')
      result.current.enqueue(oilItem('n2', 'Причина 2'), 'эфир · 2 из 3', 'reflect')
      result.current.enqueue(oilItem('n3', 'Причина 3'), 'эфир · 3 из 3', 'reflect')
      // Чужой тег сбрасывает серию
      result.current.enqueue(oilItem('n4', 'Чужая тема', 't-gas'), 'эфир', 'reflect')
      result.current.enqueue(oilItem('n5', 'Причина 5'), 'эфир', 'reflect')
    })

    const seg1 = (id: string) => result.current.queue.find((q) => q.item.id === id)!.segments[1].text
    expect(seg1('n1')).toBe('По вашей теме нефть: Причина 1')
    expect(seg1('n2')).toBe('Причина 2')
    expect(seg1('n3')).toBe('Причина 3')
    expect(seg1('n4')).toBe('Чужая тема')
    expect(seg1('n5')).toBe('По вашей теме нефть: Причина 5')

    await act(async () => {
      result.current.stopAll()
      result.current.enqueue(oilItem('n6', 'Причина 6'), 'эфир', 'reflect')
    })
    expect(result.current.queue[0].segments[1].text).toBe('По вашей теме нефть: Причина 6')
  })
})

describe('ТЗ-264 задача 5: чистка эмодзи и markdown в карточке радио и QueuePanel', () => {
  beforeEach(() => {
    mocks.mockAudio.play.mockClear()
  })
  afterEach(() => {
    cleanup()
  })

  it('cleanRadioText: эмодзи/ZWJ и markdown снимаются, хэштеги и подчёркивания в тегах остаются', () => {
    const raw = '🚫#telegram  **Важно:** [— Ъ](https://example.com)  новость 🚀\n# Заголовок\nтег_с_подчёркиванием и *курсив*'
    expect(cleanRadioText(raw)).toBe(
      '#telegram Важно: — Ъ новость\nЗаголовок\nтег_с_подчёркиванием и курсив',
    )
  })

  it('adaptPulseToNewsItem чистит title/text, QueuePanel показывает чистый текст без эмодзи и markdown', () => {
    const article: NewsArticle = {
      id: 'n-clean',
      slug: 'n-clean',
      title_ru: '🚀 **Сбер** отчитался  о прибыли 🚫',
      title_original: null,
      summary_ru: '**Сбер** отчитался о прибыли.\n\n[Читать далее](https://example.com)  детали отчёта 📊',
      summary_original: null,
      source: 'РБК',
      url: 'https://example.com',
      published_at: '2026-12-14T10:00:00Z',
      sentiment: 'positive',
      sentiment_score: 5,
      matched_tags: [],
      tag_impact: [],
      source_count: 1,
      all_sources: ['РБК'],
    }
    const item = adaptPulseToNewsItem(article, new Set(), new Map())
    expect(item.title).toBe('Сбер отчитался о прибыли')
    expect(item.text).toBe('Сбер отчитался о прибыли.\nЧитать далее детали отчёта')

    render(
      <QueuePanel
        speech={{
          current: { id: 'q1', item, label: 'эфир · 1 из 1', segments: [] },
          queue: [],
          isSpeaking: true,
          ready: true,
        } as any}
      />,
    )
    const panel = screen.getByText('Сейчас и далее').closest('aside')!
    expect(panel.textContent).toContain('Сбер отчитался о прибыли')
    expect(panel.textContent).not.toMatch(/[🚀🚫📊*]/)
    expect(panel.textContent).not.toContain('](')
  })
})
