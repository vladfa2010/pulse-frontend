import { useEffect, useState, useCallback } from 'react'
import { adminApi } from '@/lib/api'
import { RefreshCw, Tag, TrendingUp, TrendingDown, Minus, Trash2, ScanSearch, BadgeCheck, Eye, EyeOff, HelpCircle } from 'lucide-react'
import DeleteConfirmModal from '@/components/admin/DeleteConfirmModal'
import { Hint } from '@/components/admin/Hint'

interface TagRow {
  tag_id: string
  tag_name: string
  tag_type: string
  keywords: string[]
  created_at: string
  is_verified: boolean
  /** TZ-286: тег создан фабрикой (маркер _auto) — бейдж «auto» в общей табе */
  is_auto?: boolean
  subscriber_count: number
  articles_24h: number
  articles_7d: number
  articles_30d: number
  avg_sentiment: number
  llm_success: number
  llm_failed: number
  last_article_at: string
  backfill?: {
    version?: string
    started_at?: string
    completed_at?: string
    matched_count?: number
    status?: 'running' | 'completed' | 'failed'
    error?: string
  } | null
}

// TZ-286 Задача 8: строка подтабы «Автотеги» (GET /api/admin/tags/auto)
interface AutoTagRow {
  tag_id: string
  tag_name: string
  tag_type: string
  created_at: string
  is_verified: boolean
  ticker: string | null
  sources: string[]
  hidden: boolean
  llm_enriched: boolean
  backfill_matched: number | null
  backfill_status: string | null
  subscriber_count: number
  articles_24h: number
  articles_7d: number
  last_article_at: string
}

const SOURCE_LABEL: Record<string, string> = {
  leaders: 'leaders',
  volumeDay: 'vol D',
  volumeHour: 'vol H',
  volume15m: 'vol 15m',
  level2monsters: 'L2',
}

function formatDate(iso: string): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

interface TagsTabProps {
  onSelectTag: (tagId: string) => void
}

export default function TagsTab({ onSelectTag }: TagsTabProps) {
  const [tags, setTags] = useState<TagRow[]>([])
  const [loading, setLoading] = useState(true)
  const [lastRefresh, setLastRefresh] = useState<Date | null>(null)
  const [search, setSearch] = useState('')
  const [sortBy, setSortBy] = useState<'24h' | '7d' | '30d' | 'subscribers' | 'name'>('24h')
  const [deletingTag, setDeletingTag] = useState<TagRow | null>(null)
  const [deleteSuccess, setDeleteSuccess] = useState<{ tagId: string; tagName: string } | null>(null)
  // TZ-286 Задача 8: подтаба «Автотеги»
  const [view, setView] = useState<'all' | 'auto'>('all')
  const [autoTags, setAutoTags] = useState<AutoTagRow[]>([])
  const [autoLoading, setAutoLoading] = useState(false)

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const data = await adminApi.get('/api/admin/tags')
      setTags(data.tags || [])
      setLastRefresh(new Date())
    } catch (err) {
      console.error('Tags load error:', err)
    } finally {
      setLoading(false)
    }
  }, [])

  const loadAuto = useCallback(async () => {
    setAutoLoading(true)
    try {
      const data = await adminApi.get('/api/admin/tags/auto')
      setAutoTags(data.tags || [])
    } catch (err) {
      console.error('Auto tags load error:', err)
    } finally {
      setAutoLoading(false)
    }
  }, [])

  useEffect(() => { load() }, [load])
  useEffect(() => {
    if (view !== 'auto') return
    loadAuto()
    const interval = setInterval(loadAuto, 60000)
    return () => clearInterval(interval)
  }, [view, loadAuto])

  const toggleAutoHide = async (row: AutoTagRow) => {
    try {
      await adminApi.patch(`/api/admin/tags/${encodeURIComponent(row.tag_id)}/auto-hide`, { hidden: !row.hidden })
      setAutoTags(prev => prev.map(t => t.tag_id === row.tag_id ? { ...t, hidden: !row.hidden } : t))
    } catch (err) {
      console.error('auto-hide error:', err)
    }
  }
  useEffect(() => {
    const interval = setInterval(load, 60000)
    return () => clearInterval(interval)
  }, [load])
  useEffect(() => {
    const handler = (e: any) => {
      const deletedTagId = e.detail?.tagId
      const deletedTagName = e.detail?.tagName
      setTags(prev => {
        const removed = prev.find(t => t.tag_id === deletedTagId)
        setDeleteSuccess({ tagId: deletedTagId, tagName: deletedTagName || removed?.tag_name || deletedTagId })
        return prev.filter(t => t.tag_id !== deletedTagId)
      })
      setAutoTags(prev => prev.filter(t => t.tag_id !== deletedTagId))
    }
    window.addEventListener('tag:deleted', handler)
    return () => window.removeEventListener('tag:deleted', handler)
  }, [])

  useEffect(() => {
    const handler = (e: any) => {
      const { tagId, isVerified } = e.detail || {}
      setTags(prev => prev.map(t => t.tag_id === tagId ? { ...t, is_verified: !!isVerified } : t))
    }
    window.addEventListener('tag:verified', handler)
    return () => window.removeEventListener('tag:verified', handler)
  }, [])

  useEffect(() => {
    if (!deleteSuccess) return
    const timeout = setTimeout(() => setDeleteSuccess(null), 3000)
    return () => clearTimeout(timeout)
  }, [deleteSuccess])

  const filtered = tags
    .filter(t =>
      !search ||
      t.tag_name.toLowerCase().includes(search.toLowerCase()) ||
      t.tag_id.toLowerCase().includes(search.toLowerCase())
    )
    .sort((a, b) => {
      if (sortBy === '24h') return b.articles_24h - a.articles_24h
      if (sortBy === '7d') return b.articles_7d - a.articles_7d
      if (sortBy === '30d') return b.articles_30d - a.articles_30d
      if (sortBy === 'subscribers') return b.subscriber_count - a.subscriber_count
      return a.tag_name.localeCompare(b.tag_name)
    })

  const total24h = tags.reduce((s, t) => s + t.articles_24h, 0)
  const totalSubs = tags.reduce((s, t) => s + t.subscriber_count, 0)
  const inactiveCount = tags.filter(t => t.articles_24h === 0 && t.articles_7d === 0).length

  return (
    <div>
      {/* Summary + controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-4">
        <div className="flex items-center gap-4">
          <span className="text-sm" style={{ color: '#9CA3AF' }}>{tags.length} tags</span>
          <span className="text-sm" style={{ color: '#6B7280' }}>{total24h} articles (24h)</span>
          <span className="text-sm" style={{ color: '#6B7280' }}>{totalSubs} subscribers</span>
          {inactiveCount > 0 && (
            <span className="text-sm" style={{ color: '#FBBF24' }}>{inactiveCount} inactive</span>
          )}
        </div>
        <div className="flex items-center gap-3">
          {/* TZ-286 Задача 8: переключатель «Все | Автотеги» */}
          <div className="flex items-center gap-1 rounded-lg border p-0.5" style={{ borderColor: '#222222', backgroundColor: '#0A0A0A' }}>
            {(['all', 'auto'] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setView(v)}
                className="px-3 py-1 rounded-md text-xs font-semibold transition-colors"
                style={{
                  backgroundColor: view === v ? '#1F2937' : 'transparent',
                  color: view === v ? '#FFFFFF' : '#6B7280',
                }}
              >
                {v === 'all' ? 'Все' : `Автотеги${autoTags.length ? ` (${autoTags.length})` : ''}`}
              </button>
            ))}
          </div>
          {view === 'all' && (
            <input
              type="text"
              placeholder="Search tags..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="px-3 py-1.5 rounded-lg text-sm border focus:outline-none focus:border-[#444444]"
              style={{ backgroundColor: '#0A0A0A', borderColor: '#222222', color: '#FFFFFF', width: 160 }}
            />
          )}
          {view === 'all' && (
          <select
            value={sortBy}
            onChange={e => setSortBy(e.target.value as any)}
            className="px-3 py-1.5 rounded-lg text-sm border focus:outline-none"
            style={{ backgroundColor: '#0A0A0A', borderColor: '#222222', color: '#FFFFFF' }}
          >
            <option value="24h">Sort: 24h</option>
            <option value="7d">Sort: 7d</option>
            <option value="30d">Sort: 30d</option>
            <option value="subscribers">Sort: Subs</option>
            <option value="name">Sort: Name</option>
          </select>
          )}
          {lastRefresh && (
            <span className="text-xs hidden sm:inline" style={{ color: '#6B7280' }}>
              {formatDate(lastRefresh.toISOString())}
            </span>
          )}
          <button
            onClick={view === 'auto' ? loadAuto : load}
            disabled={loading || autoLoading}
            className="flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm border transition-all hover:border-[#333333] disabled:opacity-50"
            style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#9CA3AF' }}
          >
            <RefreshCw size={14} className={loading || autoLoading ? 'animate-spin' : ''} />
          </button>
        </div>
      </div>

      {/* Success banner */}
      {deleteSuccess && (
        <div
          className="mb-3 px-4 py-2 rounded-lg text-sm flex items-center gap-2"
          style={{ backgroundColor: '#10B98122', color: '#34D399', border: '1px solid #10B98144' }}
        >
          <span>Тег <strong>{deleteSuccess.tagName}</strong> удалён</span>
        </div>
      )}

      {/* TZ-286 Задача 8: подтаба «Автотеги» — оценка качества фабричных тегов */}
      {view === 'auto' && (
        <div className="rounded-xl border overflow-hidden" style={{ backgroundColor: '#111111', borderColor: '#222222' }}>
          <div className="overflow-x-auto">
            <table className="w-full">
              <thead>
                <tr style={{ backgroundColor: '#0A0A0A' }}>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider" style={{ color: '#6B7280' }}>Tag</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider w-24" style={{ color: '#6B7280' }}>Ticker</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider w-40" style={{ color: '#6B7280' }}>Sources</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider w-28" style={{ color: '#6B7280' }}>Created</th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-16" style={{ color: '#6B7280' }}>LLM</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider w-24" style={{ color: '#6B7280' }}>
                    <span className="inline-flex items-center gap-1">Scan <Hint text="— скан не запускался; running — активен; N matched — ретроскан новостей завершён и привязал N статей (подсказка по времени — в общей табе)." /></span>
                  </th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-16" style={{ color: '#6B7280' }}>24h</th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-16" style={{ color: '#6B7280' }}>7d</th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-16" style={{ color: '#6B7280' }}>Subs</th>
                  <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider w-32" style={{ color: '#6B7280' }}>Last</th>
                  <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-20" style={{ color: '#6B7280' }}>Actions</th>
                </tr>
              </thead>
              <tbody>
                {autoTags.length === 0 && (
                  <tr>
                    <td colSpan={10} className="px-4 py-8 text-center text-sm" style={{ color: '#6B7280' }}>
                      {autoLoading ? 'Загрузка…' : 'Автотегов пока нет — фабрика создаст их из потоков аномалий (скан раз в 10 минут)'}
                    </td>
                  </tr>
                )}
                {autoTags.map((t) => (
                  <tr
                    key={t.tag_id}
                    className="transition-colors hover:bg-[#161616] cursor-pointer"
                    style={{ borderTop: '1px solid #1a1a1a', opacity: t.hidden ? 0.5 : 1 }}
                    onClick={() => onSelectTag(t.tag_id)}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Tag size={13} style={{ color: '#60A5FA' }} />
                        <span className="text-sm font-medium" style={{ color: '#FFFFFF' }}>{t.tag_name}</span>
                        {t.is_verified && <BadgeCheck size={14} style={{ color: '#34D399', flexShrink: 0 }} />}
                        <span className="text-[9px] font-bold px-1.5 py-0.5 rounded" style={{ backgroundColor: 'rgba(96,165,250,.12)', color: '#60A5FA' }}>auto</span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs font-mono" style={{ color: '#9CA3AF' }}>{t.ticker || '—'}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-1 flex-wrap">
                        {t.sources.map((s) => (
                          <span key={s} className="text-[9px] px-1.5 py-0.5 rounded" style={{ backgroundColor: '#1a1a1a', color: '#6B7280' }}>
                            {SOURCE_LABEL[s] || s}
                          </span>
                        ))}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs" style={{ color: '#6B7280' }}>{formatDate(t.created_at)}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {t.llm_enriched
                        ? <span style={{ color: '#34D399' }} title="LLM-обогащение отработало">✓</span>
                        : <span style={{ color: '#6B7280' }} title="Обогащение не доехало — откройте карточку для ручного Enrich">—</span>}
                    </td>
                    <td className="px-4 py-3">
                      {t.backfill_status === 'running' ? (
                        <span className="inline-flex items-center gap-1 text-xs" style={{ color: '#60A5FA' }} title="Ретроскан новостей по keywords активен">
                          <ScanSearch size={12} /> running
                        </span>
                      ) : t.backfill_matched != null ? (
                        <span
                          className="text-xs font-mono"
                          style={{ color: '#9CA3AF' }}
                          title={`Ретроскан завершён: ${t.backfill_matched} новостей привязано к тегу`}
                        >
                          {t.backfill_matched} matched
                        </span>
                      ) : (
                        <span className="text-xs" style={{ color: '#6B7280' }} title="Ретроскан не запускался или ещё не завершён">—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-sm font-medium" style={{ color: t.articles_24h > 0 ? '#FFFFFF' : '#6B7280' }}>{t.articles_24h}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-sm" style={{ color: '#9CA3AF' }}>{t.articles_7d}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-sm" style={{ color: t.subscriber_count > 0 ? '#60A5FA' : '#6B7280' }}>{t.subscriber_count}</span>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs" style={{ color: '#6B7280' }}>{t.last_article_at ? formatDate(t.last_article_at) : '—'}</span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end gap-1">
                        <button
                          onClick={(e) => { e.stopPropagation(); toggleAutoHide(t) }}
                          className="p-1.5 rounded-lg transition-colors hover:bg-white/5"
                          style={{ color: t.hidden ? '#F59E0B' : '#6B7280' }}
                          title={t.hidden ? 'Показать на карте' : 'Скрыть с карты (тег останется в реестре)'}
                        >
                          {t.hidden ? <EyeOff size={14} /> : <Eye size={14} />}
                        </button>
                        <span
                          className="p-1.5 inline-flex cursor-help"
                          style={{ color: '#4B5563' }}
                          title={'Скрытие автотега с публичной витрины (карта рынка на главной и на странице «Карта рынка»). Тег остаётся в реестре: новости по нему продолжают собираться и матчиться, подписанные пользователи видят его ленту как раньше. Удаление не требуется. Подходит для тестовых, дублирующих или нежелательных для витрины тегов.'}
                        >
                          <HelpCircle size={13} />
                        </span>
                        <button
                          onClick={(e) => {
                            e.stopPropagation()
                            setDeletingTag({ tag_id: t.tag_id, tag_name: t.tag_name } as TagRow)
                          }}
                          className="p-1.5 rounded-lg transition-colors hover:bg-red-500/10"
                          style={{ color: '#EF4444' }}
                          title="Delete tag"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Tags table */}
      {view === 'all' && (
      <div className="rounded-xl border overflow-hidden" style={{ backgroundColor: '#111111', borderColor: '#222222' }}>
        <div className="overflow-x-auto">
          <table className="w-full">
            <thead>
              <tr style={{ backgroundColor: '#0A0A0A' }}>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider" style={{ color: '#6B7280' }}>Tag</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider w-24" style={{ color: '#6B7280' }}>Type</th>
                <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-20" style={{ color: '#6B7280' }}>24h</th>
                <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-20" style={{ color: '#6B7280' }}>7d</th>
                <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-20" style={{ color: '#6B7280' }}>30d</th>
                <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-20" style={{ color: '#6B7280' }}>Subs</th>
                <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-24" style={{ color: '#6B7280' }}>LLM</th>
                <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-24" style={{ color: '#6B7280' }}>Sent</th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider w-32" style={{ color: '#6B7280' }}>
                  <span className="inline-flex items-center gap-1">Scan <Hint text="never — не запускался; running — активен; stale — висит >1ч; failed — ошибка; N matched — завершён." /></span>
                </th>
                <th className="px-4 py-3 text-left text-xs font-medium uppercase tracking-wider w-32" style={{ color: '#6B7280' }}>Last</th>
                <th className="px-4 py-3 text-right text-xs font-medium uppercase tracking-wider w-16" style={{ color: '#6B7280' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((t) => {
                const llmTotal = t.llm_success + t.llm_failed
                const llmRate = llmTotal > 0 ? Math.round((t.llm_success / llmTotal) * 100) : 0
                const SentIcon = t.avg_sentiment > 0 ? TrendingUp : t.avg_sentiment < 0 ? TrendingDown : Minus
                const sentColor = t.avg_sentiment > 0 ? '#34D399' : t.avg_sentiment < 0 ? '#EF4444' : '#6B7280'
                const isInactive = t.articles_24h === 0 && t.articles_7d === 0

                return (
                  <tr
                    key={t.tag_id}
                    className="transition-colors hover:bg-[#161616] cursor-pointer"
                    style={{ borderTop: '1px solid #1a1a1a', opacity: isInactive ? 0.5 : 1 }}
                    onClick={() => onSelectTag(t.tag_id)}
                  >
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-2">
                        <Tag size={13} style={{ color: '#60A5FA' }} />
                        <span className="text-sm font-medium" style={{ color: '#FFFFFF' }}>{t.tag_name}</span>
                        {t.is_verified && (
                          <span title="Тег верифицирован админом">
                            <BadgeCheck
                              size={14}
                              style={{ color: '#34D399', flexShrink: 0 }}
                            />
                          </span>
                        )}
                        {/* TZ-286: фабричный тег — бейдж «auto» */}
                        {t.is_auto && (
                          <span
                            className="text-[9px] font-bold px-1.5 py-0.5 rounded"
                            style={{ backgroundColor: 'rgba(96,165,250,.12)', color: '#60A5FA' }}
                            title="Создан фабрикой автотегов (TZ-286)"
                          >
                            auto
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs px-1.5 py-0.5 rounded" style={{ backgroundColor: '#1a1a1a', color: '#9CA3AF' }}>
                        {t.tag_type}
                      </span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-sm font-medium" style={{ color: t.articles_24h > 0 ? '#FFFFFF' : '#6B7280' }}>{t.articles_24h}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-sm" style={{ color: '#9CA3AF' }}>{t.articles_7d}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-sm" style={{ color: '#9CA3AF' }}>{t.articles_30d}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <span className="text-sm" style={{ color: t.subscriber_count > 0 ? '#60A5FA' : '#6B7280' }}>{t.subscriber_count}</span>
                    </td>
                    <td className="px-4 py-3 text-right">
                      {llmTotal > 0 ? (
                        <div className="flex items-center justify-end gap-2">
                          <div className="w-8 h-1.5 rounded-full overflow-hidden" style={{ backgroundColor: '#222222' }}>
                            <div className="h-full rounded-full" style={{ width: `${llmRate}%`, backgroundColor: llmRate >= 80 ? '#34D399' : llmRate >= 50 ? '#FBBF24' : '#EF4444' }} />
                          </div>
                          <span className="text-xs font-mono" style={{ color: '#9CA3AF' }}>{llmRate}%</span>
                        </div>
                      ) : (
                        <span className="text-xs" style={{ color: '#6B7280' }}>—</span>
                      )}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <div className="flex items-center justify-end gap-1">
                        <SentIcon size={12} style={{ color: sentColor }} />
                        <span className="text-xs font-mono" style={{ color: sentColor }}>
                          {t.avg_sentiment > 0 ? '+' : ''}{t.avg_sentiment}
                        </span>
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <ScanBadge backfill={t.backfill} />
                    </td>
                    <td className="px-4 py-3">
                      <span className="text-xs" style={{ color: '#6B7280' }}>
                        {t.last_article_at ? formatDate(t.last_article_at) : '—'}
                      </span>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex items-center justify-end">
                        <button
                          onClick={(e) => { e.stopPropagation(); setDeletingTag(t) }}
                          className="p-1.5 rounded-lg transition-colors hover:bg-red-500/10"
                          style={{ color: '#EF4444' }}
                          title="Delete tag"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      </div>
      )}

      {deletingTag && (
        <DeleteConfirmModal
          tagId={deletingTag.tag_id}
          tagName={deletingTag.tag_name}
          onClose={() => setDeletingTag(null)}
          onDeleted={() => {
            window.dispatchEvent(new CustomEvent('tag:deleted', { detail: { tagId: deletingTag.tag_id, tagName: deletingTag.tag_name } }))
            setDeletingTag(null)
          }}
        />
      )}
    </div>
  )
}

function ScanBadge({ backfill }: { backfill?: TagRow['backfill'] }) {
  if (!backfill) {
    return (
      <span className="inline-flex items-center gap-1 text-xs" style={{ color: '#6B7280' }}>
        <ScanSearch size={12} /> never
      </span>
    )
  }
  if (backfill.status === 'running') {
    const startedAt = backfill.started_at ? new Date(backfill.started_at).getTime() : 0
    const isStale = Date.now() - startedAt > 60 * 60 * 1000
    if (isStale) {
      return (
        <span className="inline-flex items-center gap-1 text-xs" style={{ color: '#FBBF24' }} title="Scan started >1h ago and may be stuck. Retry or check logs.">
          <RefreshCw size={12} /> stale
        </span>
      )
    }
    return (
      <span className="inline-flex items-center gap-1 text-xs" style={{ color: '#FBBF24' }}>
        <RefreshCw size={12} className="animate-spin" /> running
      </span>
    )
  }
  if (backfill.status === 'failed') {
    return (
      <span className="inline-flex items-center gap-1 text-xs" style={{ color: '#EF4444' }} title={backfill.error || 'Scan failed'}>
        <ScanSearch size={12} /> failed
      </span>
    )
  }
  const matched = typeof backfill.matched_count === 'number' ? backfill.matched_count : 0
  const completed = backfill.completed_at || backfill.started_at
  return (
    <span className="inline-flex items-center gap-1 text-xs" style={{ color: '#34D399' }} title={completed ? `Last scan: ${formatDate(completed)}` : ''}>
      <ScanSearch size={12} /> {matched} matched
    </span>
  )
}
