import { useEffect, useState, useCallback } from 'react'
import { adminApi } from '@/lib/api'
import { RefreshCw, ExternalLink, X } from 'lucide-react'

// ─── ТЗ-184 / ТЗ-294: общая основа вкладок «TG-каналы» и «TG-мнения» ─────────
// Оба контура идентичны по UX (форма добавления, таблица, статусы, архив
// постов) и различаются только API-базой и набором типов автора — вкладки
// TgChannelsTab/OpinionChannelsTab передают их пропсами. Over-абстракции нет:
// это один компонент, а не фабрика.

export interface ChannelIngestAuthorType {
  value: string   // значение в API: broker | company | blogger | gov | influencer
  label: string   // подпись бейджа: Брокер | Компания | ...
  color: string   // Feature Color бейджа (cyan/серый/фиолетовый/синий/янтарный)
}

interface ChannelRow {
  id: string
  rss_url: string
  title: string
  username: string | null
  author_type: string
  is_active: boolean
  post_count: number
  last_fetch_at: string | null
  last_post_at: string | null
  last_error: string | null
  error_streak: number
  health: 'ok' | 'error' | 'silent'
}

interface PostRow {
  id: string
  posted_at: string | null
  text_preview: string
  permalink: string | null
  edited: boolean
}

interface ChannelIngestTabProps {
  apiBase: string                      // '/api/admin/tg-channels' | '/api/admin/opinion-channels'
  title: string                        // заголовок h2
  description: string                  // мета-строка под заголовком
  authorTypes: ChannelIngestAuthorType[]
}

const CARD_STYLE = { backgroundColor: '#0a0a0a', border: '1px solid #1a1a1a', borderRadius: 12 } as const
const INPUT_STYLE = {
  backgroundColor: '#111111',
  border: '1px solid #222222',
  borderRadius: 8,
  color: '#E5E7EB',
} as const

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function truncateMiddle(url: string, max = 42): string {
  if (url.length <= max) return url
  const head = url.slice(0, Math.floor(max / 2) - 2)
  const tail = url.slice(url.length - Math.floor(max / 2) + 2)
  return `${head}…${tail}`
}

/** Статус канала: ок #34D399 / молчит янтарный #F59E0B / ошибка красный #EF4444 /
 *  «ожидает первого синка» — нейтральный (не тревога). */
function statusView(ch: ChannelRow): { text: string; color: string } {
  if (!ch.is_active) return { text: 'выключен · посты сохранены', color: '#6B7280' }
  if (!ch.last_fetch_at) return { text: 'ожидает первого синка', color: '#9CA3AF' }
  if (ch.health === 'error') return { text: 'ошибка', color: '#EF4444' }
  if (ch.health === 'silent') return { text: 'молчит > 24 ч', color: '#F59E0B' }
  return { text: 'ok', color: '#34D399' }
}

export default function ChannelIngestTab({ apiBase, title, description, authorTypes }: ChannelIngestTabProps) {
  const [channels, setChannels] = useState<ChannelRow[]>([])
  const [loading, setLoading] = useState(true)
  const [listError, setListError] = useState<string | null>(null)

  const [rssUrl, setRssUrl] = useState('')
  const [name, setName] = useState('')
  const [authorType, setAuthorType] = useState(authorTypes[0]?.value || '')
  const [username, setUsername] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [formError, setFormError] = useState<{ field: 'rss_url' | 'form'; message: string } | null>(null)

  const [postsChannel, setPostsChannel] = useState<ChannelRow | null>(null)
  const [posts, setPosts] = useState<PostRow[] | null>(null)
  const [postsLoading, setPostsLoading] = useState(false)

  const [confirmArchive, setConfirmArchive] = useState<ChannelRow | null>(null)
  const [archiving, setArchiving] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    setListError(null)
    try {
      const data = await adminApi.get(apiBase)
      setChannels(data.channels || [])
    } catch (err: any) {
      console.error(`${title} load error:`, err)
      setListError(err?.message || 'Не удалось загрузить список каналов')
    } finally {
      setLoading(false)
    }
  }, [apiBase, title])

  useEffect(() => { load() }, [load])

  const addChannel = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return
    setFormError(null)
    if (!rssUrl.trim() || !name.trim() || !authorType) {
      setFormError({ field: 'form', message: 'Заполните обязательные поля: RSS-URL, название, тип автора' })
      return
    }
    setSubmitting(true)
    try {
      await adminApi.post(apiBase, {
        rss_url: rssUrl.trim(),
        title: name.trim(),
        author_type: authorType,
        username: username.trim() || undefined,
      })
      setRssUrl('')
      setName('')
      setUsername('')
      await load()
    } catch (err: any) {
      // 409 (дубль rss_url) / 422 (фид не RSS/недоступен) — текстом под полями формы
      const status = err?.status
      if (status === 409 || status === 422) {
        setFormError({ field: 'rss_url', message: err.message || `Ошибка ${status}` })
      } else {
        setFormError({ field: 'form', message: err?.message || 'Ошибка добавления канала' })
      }
    } finally {
      setSubmitting(false)
    }
  }

  const toggleActive = async (ch: ChannelRow) => {
    try {
      const data = await adminApi.patch(`${apiBase}/${ch.id}`, { is_active: !ch.is_active })
      setChannels(prev => prev.map(c => (c.id === ch.id ? { ...c, is_active: data.is_active } : c)))
    } catch (err: any) {
      console.error('Toggle error:', err)
    }
  }

  const openPosts = async (ch: ChannelRow) => {
    setPostsChannel(ch)
    setPosts(null)
    setPostsLoading(true)
    try {
      const data = await adminApi.get(`${apiBase}/${ch.id}/posts?limit=50&offset=0`)
      setPosts(data.posts || [])
    } catch (err: any) {
      console.error('Posts load error:', err)
      setPosts([])
    } finally {
      setPostsLoading(false)
    }
  }

  const archiveChannel = async () => {
    if (!confirmArchive || archiving) return
    setArchiving(true)
    try {
      await adminApi.delete(`${apiBase}/${confirmArchive.id}`)
      setConfirmArchive(null)
      await load()
    } catch (err: any) {
      console.error('Archive error:', err)
    } finally {
      setArchiving(false)
    }
  }

  const activeCount = channels.filter(c => c.is_active).length
  const totalPosts = channels.reduce((sum, c) => sum + (c.post_count || 0), 0)

  return (
    <div>
      {/* Header */}
      <div className="flex items-center justify-between mb-4">
        <div>
          <h2 className="text-lg font-semibold" style={{ color: '#E5E7EB' }}>{title}</h2>
          <p className="text-xs mt-1" style={{ color: '#6B7280' }}>
            {description} Каналов: {channels.length} | Активно: {activeCount} | Постов в архиве: {totalPosts}
          </p>
        </div>
        <button
          onClick={load}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs transition-colors"
          style={{ backgroundColor: '#161616', border: '1px solid #222222', color: '#9CA3AF' }}
        >
          <RefreshCw size={12} /> Обновить
        </button>
      </div>

      {/* Форма добавления */}
      <form onSubmit={addChannel} className="p-4 mb-4" style={CARD_STYLE}>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs mb-1" style={{ color: '#6B7280' }}>RSS-URL *</label>
            <input
              type="url"
              value={rssUrl}
              onChange={(e) => setRssUrl(e.target.value)}
              placeholder="https://tgparsere.../feed/channel"
              className="w-full px-3 py-2 text-sm outline-none"
              style={INPUT_STYLE}
            />
          </div>
          <div>
            <label className="block text-xs mb-1" style={{ color: '#6B7280' }}>Название *</label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Finam Инвестиции"
              className="w-full px-3 py-2 text-sm outline-none"
              style={INPUT_STYLE}
            />
          </div>
          <div>
            <label className="block text-xs mb-1" style={{ color: '#6B7280' }}>Тип автора *</label>
            <select
              value={authorType}
              onChange={(e) => setAuthorType(e.target.value)}
              className="w-full px-3 py-2 text-sm outline-none"
              style={INPUT_STYLE}
            >
              {authorTypes.map((t) => (
                <option key={t.value} value={t.value} style={{ backgroundColor: '#111111' }}>{t.label}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-xs mb-1" style={{ color: '#6B7280' }}>@username (опционально)</label>
            <input
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              placeholder="channel_name"
              className="w-full px-3 py-2 text-sm outline-none"
              style={INPUT_STYLE}
            />
          </div>
        </div>
        {formError && (
          <p className="text-xs mt-2" style={{ color: '#EF4444' }}>
            {formError.field === 'rss_url' ? `RSS-URL: ${formError.message}` : formError.message}
          </p>
        )}
        <button
          type="submit"
          disabled={submitting}
          className="mt-3 px-4 py-2 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
          style={{ backgroundColor: '#00D4FF', color: '#060606' }}
        >
          {submitting ? 'Проверяю фид...' : 'Добавить и проверить фид'}
        </button>
      </form>

      {/* Таблица каналов */}
      {loading ? (
        <div className="text-center py-12 text-sm" style={{ color: '#6B7280' }}>Загрузка...</div>
      ) : listError ? (
        <div className="text-center py-12 text-sm" style={{ color: '#EF4444' }}>
          {listError}
          <button onClick={load} className="block mx-auto mt-2 text-xs underline" style={{ color: '#9CA3AF' }}>
            Повторить
          </button>
        </div>
      ) : channels.length === 0 ? (
        <div className="text-center py-12 text-sm" style={{ color: '#6B7280' }}>
          Каналов пока нет. Добавьте первый через форму выше — фид будет проверен автоматически.
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl" style={{ border: '1px solid #1a1a1a', backgroundColor: '#0a0a0a' }}>
          <table className="w-full" style={{ minWidth: 720 }}>
            <thead>
              <tr style={{ borderBottom: '1px solid #1a1a1a' }}>
                <th className="text-left px-4 py-3 text-xs font-medium" style={{ color: '#6B7280' }}>Канал</th>
                <th className="text-left px-4 py-3 text-xs font-medium" style={{ color: '#6B7280' }}>Тип</th>
                <th className="text-left px-4 py-3 text-xs font-medium" style={{ color: '#6B7280' }}>RSS-URL</th>
                <th className="text-center px-4 py-3 text-xs font-medium" style={{ color: '#6B7280' }}>Активен</th>
                <th className="text-right px-4 py-3 text-xs font-medium" style={{ color: '#6B7280' }}>Постов</th>
                <th className="text-left px-4 py-3 text-xs font-medium" style={{ color: '#6B7280' }}>Последний пост</th>
                <th className="text-left px-4 py-3 text-xs font-medium" style={{ color: '#6B7280' }}>Статус</th>
                <th className="text-center px-4 py-3 text-xs font-medium" style={{ color: '#6B7280' }}></th>
              </tr>
            </thead>
            <tbody>
              {channels.map((ch) => {
                const type = authorTypes.find((t) => t.value === ch.author_type)
                const status = statusView(ch)
                return (
                  <tr
                    key={ch.id}
                    className="transition-colors hover:bg-white/5"
                    style={{
                      borderBottom: '1px solid #0f0f0f',
                      opacity: ch.is_active ? 1 : 0.55,
                    }}
                  >
                    <td className="px-4 py-3">
                      <div className="text-sm" style={{ color: '#E5E7EB' }}>{ch.title}</div>
                      {ch.username && (
                        <div className="text-xs" style={{ color: '#6B7280' }}>@{ch.username}</div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className="text-xs px-2 py-0.5 rounded-full"
                        style={{
                          backgroundColor: type ? `${type.color}1A` : 'rgba(107,114,128,0.1)',
                          color: type ? type.color : '#6B7280',
                        }}
                      >
                        {type ? type.label : ch.author_type}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <span
                        className="text-xs font-mono"
                        style={{ color: '#9CA3AF' }}
                        title={ch.rss_url}
                      >
                        {truncateMiddle(ch.rss_url)}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-center">
                      <label className="relative inline-flex items-center cursor-pointer select-none">
                        <input
                          type="checkbox"
                          className="sr-only peer"
                          checked={ch.is_active}
                          onChange={() => toggleActive(ch)}
                        />
                        <div
                          className="w-9 h-5 rounded-full transition-colors"
                          style={{ backgroundColor: ch.is_active ? '#22C55E' : '#222222' }}
                        >
                          <div
                            className="absolute top-[2px] left-[2px] h-4 w-4 rounded-full bg-white transition-transform"
                            style={{ transform: ch.is_active ? 'translateX(16px)' : 'translateX(0)' }}
                          />
                        </div>
                      </label>
                    </td>
                    <td className="px-4 py-3 text-right text-xs" style={{ color: '#9CA3AF' }}>
                      {ch.post_count}
                    </td>
                    <td className="px-4 py-3 text-xs" style={{ color: '#9CA3AF' }}>
                      {formatDate(ch.last_post_at)}
                    </td>
                    <td className="px-4 py-3">
                      <div className="text-xs font-medium" style={{ color: status.color }}>{status.text}</div>
                      {ch.last_error && (
                        <div className="text-xs mt-0.5" style={{ color: '#6B7280' }} title={ch.last_error}>
                          {truncateMiddle(ch.last_error, 60)}
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3 text-center whitespace-nowrap">
                      <button
                        onClick={() => openPosts(ch)}
                        className="px-2.5 py-1 rounded-md text-xs transition-colors mr-1.5"
                        style={{ backgroundColor: '#161616', border: '1px solid #222222', color: '#9CA3AF' }}
                      >
                        Посты
                      </button>
                      <button
                        onClick={() => setConfirmArchive(ch)}
                        disabled={!ch.is_active}
                        className="px-2.5 py-1 rounded-md text-xs transition-colors disabled:opacity-40"
                        style={{ backgroundColor: '#161616', border: '1px solid #222222', color: '#EF4444' }}
                        title="Архивировать (посты сохранятся)"
                      >
                        Архив
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {/* Модалка: архив постов канала */}
      {postsChannel && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}
          onClick={() => setPostsChannel(null)}
        >
          <div
            className="w-full max-w-2xl max-h-[80vh] flex flex-col p-4"
            style={CARD_STYLE}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between mb-3">
              <div>
                <h3 className="text-sm font-semibold" style={{ color: '#E5E7EB' }}>{postsChannel.title}</h3>
                <p className="text-xs mt-0.5" style={{ color: '#6B7280' }}>
                  {postsChannel.post_count} постов в архиве · выжимка до 200 символов
                </p>
              </div>
              <button
                onClick={() => setPostsChannel(null)}
                className="p-1.5 rounded-md transition-colors"
                style={{ color: '#6B7280' }}
              >
                <X size={16} />
              </button>
            </div>
            <div className="overflow-y-auto flex-1 space-y-3">
              {postsLoading ? (
                <div className="text-center py-8 text-xs" style={{ color: '#6B7280' }}>Загрузка постов...</div>
              ) : !posts || posts.length === 0 ? (
                <div className="text-center py-8 text-xs" style={{ color: '#6B7280' }}>
                  Постов пока нет — канал ожидает первого синка.
                </div>
              ) : (
                posts.map((p) => (
                  <div key={p.id} className="p-3 rounded-lg" style={{ backgroundColor: '#111111', border: '1px solid #1a1a1a' }}>
                    <div className="flex items-center justify-between gap-2 mb-1.5">
                      <span className="text-xs" style={{ color: '#6B7280' }}>{formatDate(p.posted_at)}</span>
                      {p.permalink && (
                        <a
                          href={p.permalink}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="flex items-center gap-1 text-xs transition-colors"
                          style={{ color: '#00D4FF' }}
                        >
                          оригинал <ExternalLink size={11} />
                        </a>
                      )}
                    </div>
                    <p className="text-sm whitespace-pre-wrap" style={{ color: '#E5E7EB' }}>
                      {p.text_preview}
                      {p.text_preview.length >= 200 && (
                        <span className="block mt-1 text-xs" style={{ color: '#6B7280' }}>
                          выжимка 200 симв. — полный текст только в БД архива
                        </span>
                      )}
                    </p>
                    {p.edited && (
                      <p className="text-xs mt-1.5" style={{ color: '#F59E0B' }}>
                        изменён в TG · в архиве первая версия
                      </p>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* Лёгкая модалка-подтверждение архивации */}
      {confirmArchive && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          style={{ backgroundColor: 'rgba(0,0,0,0.6)' }}
          onClick={() => !archiving && setConfirmArchive(null)}
        >
          <div
            className="w-full max-w-sm p-4"
            style={CARD_STYLE}
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="text-sm font-semibold" style={{ color: '#E5E7EB' }}>Архивировать канал?</h3>
            <p className="text-xs mt-1.5" style={{ color: '#6B7280' }}>
              «{confirmArchive.title}» перестанет синхронизироваться. Посты сохранятся — архив и будущий
              рейтинг эксперта неприкосновенны.
            </p>
            <div className="flex justify-end gap-2 mt-4">
              <button
                onClick={() => setConfirmArchive(null)}
                disabled={archiving}
                className="px-3 py-1.5 rounded-lg text-xs transition-colors"
                style={{ backgroundColor: '#161616', border: '1px solid #222222', color: '#9CA3AF' }}
              >
                Отмена
              </button>
              <button
                onClick={archiveChannel}
                disabled={archiving}
                className="px-3 py-1.5 rounded-lg text-xs font-medium transition-colors disabled:opacity-50"
                style={{ backgroundColor: '#EF4444', color: '#060606' }}
              >
                {archiving ? 'Архивирую...' : 'Архивировать'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
