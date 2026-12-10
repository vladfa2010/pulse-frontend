import { describe, it, expect } from 'vitest'
import {
  detectInputType,
  detectFileInputType,
  fileValidationError,
  verdictColor,
  formatFactCheckDate,
  friendlyFactCheckJobError,
  MAX_FILE_SIZE_BYTES,
} from '../factCheckInput'

describe('detectInputType', () => {
  it('http-ссылка → url', () => expect(detectInputType('https://example.com/a?b=1')).toBe('url'))
  it('http-ссылка без path → url', () => expect(detectInputType('http://example.com')).toBe('url'))
  it('обрезает пробелы по краям', () => expect(detectInputType('  https://example.com  ')).toBe('url'))
  it('plain-текст → text', () =>
    expect(detectInputType('ЦБ сохранил ключевую ставку 21%')).toBe('text'))
  it('текст со ссылкой внутри → text (regex — только целиком)', () =>
    expect(detectInputType('см. https://example.com')).toBe('text'))
  it('ссылка с пробелом → text', () =>
    expect(detectInputType('https://example.com/a b')).toBe('text'))
  it('ftp-ссылка → text', () => expect(detectInputType('ftp://example.com')).toBe('text'))
  it('пустая строка → text', () => expect(detectInputType('')).toBe('text'))
  // ТЗ-120: домен без схемы — url (бэк дописывает https://)
  it('домен без схемы → url', () =>
    expect(detectInputType('rbc.ru/story/6243222-muhu-nauchili.html')).toBe('url'))
  it('домен без схемы и без path → url', () => expect(detectInputType('66.ru')).toBe('url'))
  it('обычный текст → text', () =>
    expect(detectInputType('ЦБ сохранил ключевую ставку 21%')).toBe('text'))
  it('текст с точкой и пробелами («версия 1.2 вышла») → text', () =>
    expect(detectInputType('версия 1.2 вышла')).toBe('text'))
})

describe('detectFileInputType', () => {
  it('jpeg/png/webp/gif (регистр не важен) → image', () => {
    expect(detectFileInputType('фото.JPG', 'application/octet-stream')).toBe('image')
    expect(detectFileInputType('img.png', '')).toBe('image')
    expect(detectFileInputType('img.webp', '')).toBe('image')
    expect(detectFileInputType('img.gif', '')).toBe('image')
  })
  it('pdf/doc/docx/txt/md → file', () => {
    expect(detectFileInputType('отчёт.pdf', 'application/pdf')).toBe('file')
    expect(detectFileInputType('doc.docx', '')).toBe('file')
    expect(detectFileInputType('notes.md', '')).toBe('file')
    expect(detectFileInputType('a.txt', 'text/plain')).toBe('file')
  })
  it('image/* по MIME без расширения → image', () =>
    expect(detectFileInputType('blob', 'image/png')).toBe('image'))
  it('неподдерживаемое → null', () => {
    expect(detectFileInputType('archive.zip', 'application/zip')).toBeNull()
    expect(detectFileInputType('song.mp3', 'audio/mpeg')).toBeNull()
    expect(detectFileInputType('noext', '')).toBeNull()
  })
})

describe('fileValidationError', () => {
  it('превышение 8 МБ → сообщение о лимите', () => {
    const err = fileValidationError('big.pdf', MAX_FILE_SIZE_BYTES + 1, 'application/pdf')
    expect(err).toContain('8 МБ')
  })
  it('невалидный тип → сообщение о форматах', () => {
    expect(fileValidationError('a.zip', 100, 'application/zip')).toContain('PDF')
  })
  it('валидный файл → null', () =>
    expect(fileValidationError('a.pdf', 1000, 'application/pdf')).toBeNull())
})

describe('verdictColor', () => {
  it('по label', () => {
    expect(verdictColor('Высокая')).toBe('#34D399')
    expect(verdictColor('Средняя')).toBe('#FBBF24')
    expect(verdictColor('Низкая')).toBe('#F97316')
    expect(verdictColor('Критическая')).toBe('#EF4444')
  })
  it('fallback по score, если label нет', () => {
    expect(verdictColor(undefined, 91)).toBe('#34D399')
    expect(verdictColor(undefined, 58)).toBe('#FBBF24')
    expect(verdictColor(undefined, 34)).toBe('#F97316')
    expect(verdictColor(undefined, 12)).toBe('#EF4444')
  })
  it('нет ни label, ни score → muted', () => expect(verdictColor()).toBe('#6B7280'))
})

describe('formatFactCheckDate', () => {
  it('форматирует в «14 июн»', () =>
    expect(formatFactCheckDate('2026-06-14T12:00:00Z')).toContain('14'))
  it('невалидная дата → пустая строка', () =>
    expect(formatFactCheckDate('not-a-date')).toBe(''))
})

describe('ТЗ-269: friendlyFactCheckJobError', () => {
  it('пустая ошибка → дефолтный технический текст', () => {
    expect(friendlyFactCheckJobError(null)).toContain('технической ошибки')
    expect(friendlyFactCheckJobError('')).toContain('технической ошибки')
  })
  it('осмысленное русское сообщение пайплайна сохраняется', () => {
    expect(friendlyFactCheckJobError('По ссылке не статья (не HTML-страница)')).toBe(
      'По ссылке не статья (не HTML-страница)',
    )
  })
  it('env/401/403 → нейтральный технический сбой без раскрытия внутренних имён', () => {
    expect(friendlyFactCheckJobError('KIMI_API_KEY not configured')).toContain('Технический сбой')
    expect(friendlyFactCheckJobError('401 Invalid Authentication')).toContain('Технический сбой')
  })
  it('таймаут/сеть/429 → совет повторить через несколько минут', () => {
    expect(friendlyFactCheckJobError('Request timed out')).toContain('через несколько минут')
    expect(friendlyFactCheckJobError('429 Too Many Requests')).toContain('через несколько минут')
    expect(friendlyFactCheckJobError('fetch failed')).toContain('через несколько минут')
  })
  it('5xx/429 внутри других чисел не дают ложного «перегружен»', () => {
    expect(friendlyFactCheckJobError('1500ms elapsed')).toContain('Технический сбой')
    expect(friendlyFactCheckJobError('error 15429')).toContain('Технический сбой')
    expect(friendlyFactCheckJobError('code 5000')).toContain('Технический сбой')
    expect(friendlyFactCheckJobError('500 Internal Server Error')).toContain('через несколько минут')
  })
  it('DNS/socket-ошибки → повторить через несколько минут; русский текст с tech-хвостом → техсбой', () => {
    expect(friendlyFactCheckJobError('getaddrinfo ENOTFOUND api.kimi.com')).toContain('через несколько минут')
    expect(friendlyFactCheckJobError('connect ECONNREFUSED 127.0.0.1:443')).toContain('через несколько минут')
    expect(friendlyFactCheckJobError('EAI_AGAIN api.kimi.com')).toContain('через несколько минут')
    expect(friendlyFactCheckJobError('socket hang up')).toContain('через несколько минут')
    expect(friendlyFactCheckJobError('Ошибка Kimi: 401 Invalid Authentication')).toContain('Технический сбой')
  })
})
