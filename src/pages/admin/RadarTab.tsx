import { Fragment, useEffect, useState, useCallback, useRef } from 'react'
import { adminApi } from '@/lib/api'
import { useToast } from '@/hooks/useToast'
import { Pencil, Play, RefreshCw, Search, AlertTriangle, X } from 'lucide-react'
import NewsDetailModal from '@/components/NewsDetailModal'

interface ProactiveSettings {
  tagsPerRun: number
  intervalMin: number
  scoreThreshold: number
  blockedDomains: string[]
  queryTemplate: string
  resultsPerQuery: number
  maxResultAgeDays: number
}

interface ProactiveTagStat {
  tag_id: string
  tag_name: string
  ticker: string | null
  proactive_enabled: boolean
  proactive_last_run_at: string | null
  proactive_last_found_at: string | null
  subscribers_count: number
  findings_7d: number
  accepted_7d: number
  accept_rate_7d: number | null
  avg_score_7d: number | null
  skipped_7d: number
}

interface ProactiveLogEntry {
  created_at: string
  tag_id: string
  provider: string
  query: string | null
  found_url: string | null
  found_title: string | null
  decision: string
  score: number | null
  news_id: string | null
  error: string | null
  run_id: string
}

interface ProactiveStatus {
  running: boolean
  started_at: string | null
  run_id: string | null
  last_result: { scanned: number; accepted: number; rejected: number } | null
  last_error: string | null
}

const DECISION_LABELS: Record<string, string> = {
  accepted: 'Принята',
  rejected_duplicate: 'Дубликат',
  rejected_low_score: 'Ниже порога',
  rejected_unreachable: 'Сайт недоступен',
  rejected_fetch_fail: 'Ошибка обработки',
  rss_not_found: 'RSS не найден',
  rss_fetch_fail: 'Ошибка RSS',
  skipped_empty_query: 'Пустой запрос',
  tag_error: 'Ошибка тега',
}

function decisionStyle(decision: string): { backgroundColor: string; borderColor: string; color: string } {
  if (decision === 'accepted') return { backgroundColor: 'rgba(52,211,153,.1)', borderColor: 'rgba(52,211,153,.35)', color: '#34D399' }
  if (decision === 'rejected_duplicate' || decision === 'rejected_low_score') return { backgroundColor: 'rgba(245,158,11,.08)', borderColor: 'rgba(245,158,11,.3)', color: '#F59E0B' }
  if (decision === 'rejected_unreachable' || decision === 'rejected_fetch_fail') return { backgroundColor: 'rgba(239,68,68,.1)', borderColor: 'rgba(239,68,68,.35)', color: '#EF4444' }
  return { backgroundColor: 'rgba(107,114,128,.12)', borderColor: 'rgba(107,114,128,.4)', color: '#9CA3AF' }
}

function formatDate(iso: string | null): string {
  if (!iso) return '—'
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return '—'
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function truncate(s: string, max = 80): string {
  return s.length > max ? `${s.slice(0, max)}…` : s
}

function Switch({ on, disabled, onClick }: { on: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onClick() }}
      className="relative inline-block w-10 h-[22px] rounded-full transition-colors disabled:opacity-50"
      style={{ backgroundColor: on ? 'rgba(0,212,255,.15)' : '#161616', border: `1px solid ${on ? '#00D4FF' : '#333333'}` }}
      aria-pressed={on}
    >
      <span
        className="absolute top-[2px] w-4 h-4 rounded-full transition-all"
        style={{ left: on ? 20 : 2, backgroundColor: on ? '#00D4FF' : '#6B7280' }}
      />
    </button>
  )
}

interface RadarTabProps {
  onSelectTag: (tagId: string) => void
  /** Инкрементируется родителем при закрытии карточки тега — перечитываем таблицу */
  refreshKey?: number
}

export default function RadarTab({ onSelectTag, refreshKey = 0 }: RadarTabProps) {
  const { toast, toastError } = useToast()
  const [settings, setSettings] = useState<ProactiveSettings | null>(null)
  const [tags, setTags] = useState<ProactiveTagStat[]>([])
  const [entries, setEntries] = useState<ProactiveLogEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [status, setStatus] = useState<ProactiveStatus | null>(null)

  const [editingSettings, setEditingSettings] = useState(false)
  const [draft, setDraft] = useState<Record<string, string>>({})
  const [fieldError, setFieldError] = useState<string | null>(null)
  const [savingSettings, setSavingSettings] = useState(false)

  const [addSearch, setAddSearch] = useState('')
  const [addOpen, setAddOpen] = useState(false)
  const [togglingTag, setTogglingTag] = useState<string | null>(null)
  const addBoxRef = useRef<HTMLDivElement>(null)

  const [logTag, setLogTag] = useState('')
  const [logDecision, setLogDecision] = useState('')
  const logFiltersRef = useRef({ tag: '', decision: '' })
  const [logLoading, setLogLoading] = useState(false)
  const [openNewsId, setOpenNewsId] = useState<string | null>(null)
  const [expandedErrorKey, setExpandedErrorKey] = useState<string | null>(null)

  const wasRunningRef = useRef(false)
  const pollTimerRef = useRef<ReturnType<typeof setInterval> | null>(null)

  const loadStats = useCallback(async () => {
    const data = await adminApi.get('/api/admin/proactive/stats')
    setTags(data.tags || [])
  }, [])

  const loadLog = useCallback(async (tagFilter?: string, decisionFilter?: string) => {
    const tf = tagFilter ?? logFiltersRef.current.tag
    const df = decisionFilter ?? logFiltersRef.current.decision
    setLogLoading(true)
    try {
      const params = new URLSearchParams({ limit: '50' })
      if (tf) params.set('tag_id', tf)
      if (df) params.set('decision', df)
      const data = await adminApi.get(`/api/admin/proactive/log?${params.toString()}`)
      setEntries(data.entries || [])
    } catch (err: any) {
      toastError(err?.message || 'Не удалось загрузить журнал радара')
    } finally {
      setLogLoading(false)
    }
  }, [toastError])

  const loadSettings = useCallback(async () => {
    const data = await adminApi.get('/api/admin/proactive/settings')
    setSettings(data.settings)
  }, [])

  const loadAll = useCallback(async () => {
    setLoading(true)
    try {
      await Promise.all([loadSettings(), loadStats(), loadLog('', '')])
    } catch (err: any) {
      toastError(err?.message || 'Не удалось загрузить данные радара')
    } finally {
      setLoading(false)
    }
  }, [loadSettings, loadStats, loadLog, toastError])

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current) {
      clearInterval(pollTimerRef.current)
      pollTimerRef.current = null
    }
  }, [])

  const pollStatus = useCallback(async () => {
    try {
      const s: ProactiveStatus = await adminApi.get('/api/admin/proactive/status')
      setStatus(s)
      if (wasRunningRef.current && !s.running) {
        stopPolling()
        if (s.last_error) {
          toastError(`Ошибка забега: ${s.last_error}`)
        } else if (s.last_result) {
          toast(`Забег завершён: сканировано ${s.last_result.scanned} · принято ${s.last_result.accepted} · отклонено ${s.last_result.rejected}`)
        }
        await Promise.all([loadStats(), loadLog()])
      }
      wasRunningRef.current = s.running
    } catch {
      // временный сбой polling — следующий тик повторит
    }
  }, [loadStats, loadLog, stopPolling, toast, toastError])

  const startPolling = useCallback(() => {
    if (pollTimerRef.current) return
    void pollStatus()
    pollTimerRef.current = setInterval(pollStatus, 5000)
  }, [pollStatus])

  useEffect(() => {
    loadAll()
    adminApi.get('/api/admin/proactive/status')
      .then((s: ProactiveStatus) => {
        // Если админ уже нажал «Запустить сейчас» до ответа mount-запроса — не затираем running
        if (pollTimerRef.current) return
        setStatus(s)
        wasRunningRef.current = s.running
        if (s.running) startPolling()
      })
      .catch(() => {})
    return () => stopPolling()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  useEffect(() => {
    if (refreshKey > 0) loadStats().catch(() => {})
  }, [refreshKey, loadStats])

  useEffect(() => {
    if (!addOpen) return
    const onPointerDown = (e: MouseEvent) => {
      if (addBoxRef.current && !addBoxRef.current.contains(e.target as Node)) setAddOpen(false)
    }
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setAddOpen(false)
    }
    document.addEventListener('mousedown', onPointerDown)
    document.addEventListener('keydown', onKeyDown)
    return () => {
      document.removeEventListener('mousedown', onPointerDown)
      document.removeEventListener('keydown', onKeyDown)
    }
  }, [addOpen])

  const startEditSettings = () => {
    if (!settings || editingSettings) return
    setDraft({
      tags_per_run: String(settings.tagsPerRun),
      interval_min: String(settings.intervalMin),
      score_threshold: String(settings.scoreThreshold),
      query_template: settings.queryTemplate,
      results_per_query: String(settings.resultsPerQuery),
      max_result_age_days: String(settings.maxResultAgeDays),
      blocked_domains: settings.blockedDomains.join(', '),
    })
    setFieldError(null)
    setEditingSettings(true)
  }

  const updateDraft = (field: string, value: string) => {
    setDraft((prev) => ({ ...prev, [field]: value }))
    setFieldError((prev) => (prev === field ? null : prev))
  }

  const saveSettings = async () => {
    const intRanges: Array<[string, number, number]> = [
      ['tags_per_run', 1, 50],
      ['interval_min', 5, 10080],
      ['score_threshold', 0, 100],
      ['results_per_query', 1, 20],
      ['max_result_age_days', 0, 90],
    ]
    for (const [field, min, max] of intRanges) {
      const raw = (draft[field] ?? '').trim()
      const n = raw === '' ? NaN : Number(raw)
      if (!Number.isInteger(n) || n < min || n > max) {
        setFieldError(field)
        toastError(`${field}: целое число от ${min} до ${max}`)
        return
      }
    }

    setSavingSettings(true)
    setFieldError(null)
    try {
      const payload = {
        tags_per_run: Number(draft.tags_per_run),
        interval_min: Number(draft.interval_min),
        score_threshold: Number(draft.score_threshold),
        query_template: draft.query_template,
        results_per_query: Number(draft.results_per_query),
        max_result_age_days: Number(draft.max_result_age_days),
        blocked_domains: draft.blocked_domains,
      }
      const res = await adminApi.put('/api/admin/proactive/settings', payload)
      setSettings(res.settings)
      setEditingSettings(false)
      toast('Настройки сохранены — применятся на следующем забеге (≤ 30 с)')
    } catch (err: any) {
      const field = err?.data?.field || null
      setFieldError(field)
      toastError(err?.message || 'Не удалось сохранить настройки')
    } finally {
      setSavingSettings(false)
    }
  }

  const handleRun = async () => {
    try {
      await adminApi.post('/api/admin/proactive/run', {})
      wasRunningRef.current = true
      setStatus((prev) => ({ running: true, started_at: new Date().toISOString(), run_id: prev?.run_id ?? null, last_result: null, last_error: null }))
      toast('Забег запущен — статистика и журнал обновятся по завершении')
      startPolling()
    } catch (err: any) {
      if (err?.status === 409) {
        toast('Забег уже выполняется — дождёмся завершения')
        wasRunningRef.current = true
        const srvStatus = err?.data?.status as ProactiveStatus | undefined
        setStatus(srvStatus ?? { running: true, started_at: null, run_id: null, last_result: null, last_error: null })
        startPolling()
      } else {
        toastError(err?.message || 'Не удалось запустить забег')
      }
    }
  }

  const toggleTag = async (tag: ProactiveTagStat) => {
    setTogglingTag(tag.tag_id)
    try {
      await adminApi.put(`/api/admin/tags/${encodeURIComponent(tag.tag_id)}`, { proactive_enabled: !tag.proactive_enabled })
      if (!tag.proactive_enabled) {
        setAddSearch('')
        setAddOpen(false)
      }
      await loadStats()
      toast(tag.proactive_enabled ? `Радар выключен: ${tag.tag_name}` : `Радар включён: ${tag.tag_name} — тег в очереди`)
    } catch (err: any) {
      toastError(err?.message || 'Не удалось переключить радар')
    } finally {
      setTogglingTag(null)
    }
  }

  const running = status?.running === true
  const enabledTags = tags.filter((t) => t.proactive_enabled)
  const addCandidates = addSearch.trim()
    ? tags.filter((t) => {
        if (t.proactive_enabled) return false
        const q = addSearch.trim().toLowerCase()
        return t.tag_name.toLowerCase().includes(q) || t.tag_id.toLowerCase().includes(q) || (t.ticker || '').toLowerCase().includes(q)
      }).slice(0, 8)
    : []

  const inputStyle = (field: string) => ({
    backgroundColor: '#060606',
    border: `1px solid ${fieldError === field ? '#EF4444' : '#222222'}`,
    color: '#E5E7EB',
  })

  const rateColor = (rate: number | null) => {
    if (rate === null) return '#6B7280'
    if (rate >= 50) return '#34D399'
    if (rate >= 25) return '#F59E0B'
    return '#EF4444'
  }

  if (loading) {
    return <div className="text-center py-12 text-sm" style={{ color: '#6B7280' }}>Загрузка радара…</div>
  }

  return (
    <div className="space-y-4">
      {/* ─── Настройки радара ─────────────────────────────────────────── */}
      <div className="rounded-lg border p-4" style={{ backgroundColor: '#0A0A0A', borderColor: fieldError ? '#EF4444' : '#222222' }}>
        <div className="flex items-center gap-2 mb-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: '#9CA3AF' }}>Настройки радара</span>
          {!editingSettings && (
            <button type="button" onClick={startEditSettings} className="hover:opacity-80" title="Редактировать настройки">
              <Pencil size={13} style={{ color: '#6B7280' }} />
            </button>
          )}
          <span className="ml-auto text-[11px]" style={{ color: '#6B7280' }}>_llm_settings · применяется ≤ 30 с, без редеплоя</span>
        </div>

        {settings && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-2.5">
            <div className="rounded-lg p-3 border" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
              <div className="text-[11px] mb-1" style={{ color: '#6B7280' }}>Тегов за забег</div>
              <div className="text-sm font-semibold">{settings.tagsPerRun}</div>
            </div>
            <div className="rounded-lg p-3 border" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
              <div className="text-[11px] mb-1" style={{ color: '#6B7280' }}>Интервал забега, мин</div>
              <div className="text-sm font-semibold">{settings.intervalMin} <span className="text-[11px] font-normal" style={{ color: '#6B7280' }}>· раз в {Math.round(settings.intervalMin / 60 * 10) / 10} ч</span></div>
            </div>
            <div className="rounded-lg p-3 border" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
              <div className="text-[11px] mb-1" style={{ color: '#6B7280' }}>Порог гейта</div>
              <div className="text-sm font-semibold">{settings.scoreThreshold} <span className="text-[11px] font-normal" style={{ color: '#6B7280' }}>из 100</span></div>
            </div>
            <div className="rounded-lg p-3 border sm:col-span-2" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
              <div className="text-[11px] mb-1" style={{ color: '#6B7280' }}>Шаблон запроса вебсерча</div>
              <div className="text-[12px] font-mono break-all" style={{ color: '#00D4FF' }}>{settings.queryTemplate}</div>
              <div className="text-[10px] mt-1" style={{ color: '#6B7280' }}>плейсхолдеры: {'{tag_name} {ticker} {synonyms} {prompt}'}</div>
            </div>
            <div className="rounded-lg p-3 border" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
              <div className="text-[11px] mb-1" style={{ color: '#6B7280' }}>Результатов на запрос</div>
              <div className="text-sm font-semibold">{settings.resultsPerQuery} <span className="text-[11px] font-normal" style={{ color: '#6B7280' }}>из 20</span></div>
            </div>
            <div className="rounded-lg p-3 border" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
              <div className="text-[11px] mb-1" style={{ color: '#6B7280' }}>Макс. возраст находки</div>
              <div className="text-sm font-semibold">{settings.maxResultAgeDays} <span className="text-[11px] font-normal" style={{ color: '#6B7280' }}>дней · 0 = выкл</span></div>
            </div>
            <div className="rounded-lg p-3 border sm:col-span-2 lg:col-span-3" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
              <div className="text-[11px] mb-1" style={{ color: '#6B7280' }}>Чёрный список доменов</div>
              <div className="text-[12px] break-all" style={{ color: '#D1D5DB' }}>{settings.blockedDomains.join(', ') || '—'}</div>
            </div>
          </div>
        )}

        {editingSettings && (
          <div className="mt-3 pt-3 border-t flex flex-wrap gap-3" style={{ borderColor: '#222222' }}>
            <div className="flex-1 min-w-[140px]">
              <label className="block text-[11px] mb-1" style={{ color: '#6B7280' }}>Тегов за забег (1–50)</label>
              <input type="number" min={1} max={50} value={draft.tags_per_run || ''} onChange={(e) => updateDraft('tags_per_run', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm border outline-none" style={inputStyle('tags_per_run')} />
            </div>
            <div className="flex-1 min-w-[140px]">
              <label className="block text-[11px] mb-1" style={{ color: '#6B7280' }}>Интервал забега, мин (5–10080)</label>
              <input type="number" min={5} max={10080} value={draft.interval_min || ''} onChange={(e) => updateDraft('interval_min', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm border outline-none" style={inputStyle('interval_min')} />
            </div>
            <div className="flex-1 min-w-[140px]">
              <label className="block text-[11px] mb-1" style={{ color: '#6B7280' }}>Порог гейта (0–100)</label>
              <input type="number" min={0} max={100} value={draft.score_threshold || ''} onChange={(e) => updateDraft('score_threshold', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm border outline-none" style={inputStyle('score_threshold')} />
            </div>
            <div className="w-full">
              <label className="block text-[11px] mb-1" style={{ color: '#6B7280' }}>Шаблон запроса — {'{tag_name} {ticker} {synonyms} {prompt}'}</label>
              <input value={draft.query_template || ''} onChange={(e) => updateDraft('query_template', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm border outline-none font-mono" style={inputStyle('query_template')} />
            </div>
            <div className="flex-1 min-w-[140px]">
              <label className="block text-[11px] mb-1" style={{ color: '#6B7280' }}>Результатов на запрос (1–20)</label>
              <input type="number" min={1} max={20} value={draft.results_per_query || ''} onChange={(e) => updateDraft('results_per_query', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm border outline-none" style={inputStyle('results_per_query')} />
            </div>
            <div className="flex-1 min-w-[140px]">
              <label className="block text-[11px] mb-1" style={{ color: '#6B7280' }}>Макс. возраст, дней (0–90, 0 = выкл)</label>
              <input type="number" min={0} max={90} value={draft.max_result_age_days || ''} onChange={(e) => updateDraft('max_result_age_days', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm border outline-none" style={inputStyle('max_result_age_days')} />
            </div>
            <div className="w-full">
              <label className="block text-[11px] mb-1" style={{ color: '#6B7280' }}>Чёрный список доменов (через запятую, ≤ 20)</label>
              <input value={draft.blocked_domains || ''} onChange={(e) => updateDraft('blocked_domains', e.target.value)} className="w-full px-3 py-2 rounded-lg text-sm border outline-none" style={inputStyle('blocked_domains')} />
            </div>
            <div className="w-full flex gap-2">
              <button type="button" disabled={savingSettings} onClick={saveSettings} className="px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50" style={{ backgroundColor: '#00D4FF', color: '#062530' }}>
                {savingSettings ? 'Сохранение…' : 'Сохранить настройки'}
              </button>
              <button type="button" onClick={() => { setEditingSettings(false); setFieldError(null) }} className="px-4 py-2 rounded-lg text-sm border" style={{ borderColor: '#333333', color: '#9CA3AF' }}>
                Отмена
              </button>
            </div>
          </div>
        )}
      </div>

      {/* ─── Заголовок + Запустить сейчас ─────────────────────────────── */}
      <div className="flex flex-wrap items-center gap-3">
        <h2 className="text-lg font-semibold" style={{ color: '#E5E7EB' }}>Радар</h2>
        <p className="text-xs flex-1 min-w-[240px]" style={{ color: '#6B7280' }}>
          Единый интервал для всех тегов. Очередь берёт самые просроченные; при переполнении теги ротируются автоматически.
        </p>
        {running && (
          <span className="text-xs" style={{ color: '#00D4FF' }}>
            Сканирование… {status?.started_at ? `с ${formatDate(status.started_at)}` : ''}
          </span>
        )}
        <button
          type="button"
          disabled={running}
          onClick={handleRun}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg text-sm font-semibold disabled:opacity-50"
          style={{ backgroundColor: '#00D4FF', color: '#062530' }}
        >
          <Play size={13} /> {running ? 'Сканирую…' : 'Запустить сейчас'}
        </button>
      </div>

      {/* ─── Добавить тег в радар ─────────────────────────────────────── */}
      <div className="relative" ref={addBoxRef}>
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg border" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
          <Search size={14} style={{ color: '#6B7280' }} />
          <input
            value={addSearch}
            onFocus={() => setAddOpen(true)}
            onChange={(e) => { setAddSearch(e.target.value); setAddOpen(true) }}
            placeholder="+ Добавить тег в радар (поиск по названию, tag_id или тикеру)"
            className="flex-1 bg-transparent outline-none text-sm"
            style={{ color: '#E5E7EB' }}
          />
          {addSearch && (
            <button type="button" onClick={() => { setAddSearch(''); setAddOpen(false) }}><X size={14} style={{ color: '#6B7280' }} /></button>
          )}
        </div>
        {addOpen && addSearch.trim() && (
          <div className="absolute z-20 left-0 right-0 mt-1 rounded-lg border overflow-hidden" style={{ backgroundColor: '#0E0E0E', borderColor: '#333333' }}>
            {addCandidates.length === 0 ? (
              <div className="px-4 py-3 text-xs" style={{ color: '#6B7280' }}>Ничего не найдено среди выключенных тегов</div>
            ) : addCandidates.map((t) => (
              <div key={t.tag_id} className="flex items-center gap-3 px-4 py-2.5 border-b last:border-b-0 hover:bg-white/5" style={{ borderColor: '#1a1a1a' }}>
                <div className="flex-1 min-w-0">
                  <span className="text-sm font-medium" style={{ color: '#E5E7EB' }}>{t.tag_name}</span>
                  {t.ticker && <span className="ml-2 text-xs" style={{ color: '#6B7280' }}>{t.ticker}</span>}
                  <div className="text-[11px]" style={{ color: t.subscribers_count === 0 ? '#F59E0B' : '#6B7280' }}>
                    {t.subscribers_count === 0 ? '0 подписчиков — в ленте клиентов не появится' : `${t.subscribers_count} подписчиков`}
                  </div>
                </div>
                <button type="button" disabled={togglingTag === t.tag_id} onClick={() => toggleTag(t)} className="px-3 py-1.5 rounded-lg text-xs border disabled:opacity-50" style={{ borderColor: '#00D4FF', color: '#00D4FF' }}>
                  Включить
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* ─── Таблица тегов ────────────────────────────────────────────── */}
      <div className="rounded-xl overflow-x-auto border" style={{ borderColor: '#1a1a1a', backgroundColor: '#0A0A0A' }}>
        <table className="w-full min-w-[760px]">
          <thead>
            <tr style={{ borderBottom: '1px solid #1a1a1a' }}>
              {['Тег', 'Подписчиков', 'Последний забег', 'Находок 7д', 'Accept rate', 'Avg score', 'Пропуски', 'Радар'].map((h) => (
                <th key={h} className="text-left px-4 py-3 text-[11px] font-semibold uppercase tracking-wider" style={{ color: '#6B7280' }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {enabledTags.length === 0 ? (
              <tr>
                <td colSpan={8} className="text-center py-8 text-sm" style={{ color: '#6B7280' }}>
                  Радар пока не включён ни для одного тега — добавьте тег через поиск выше или в карточке тега
                </td>
              </tr>
            ) : enabledTags.map((t) => (
              <tr key={t.tag_id} className="hover:bg-white/5 cursor-pointer" style={{ borderBottom: '1px solid #0f0f0f' }} onClick={() => onSelectTag(t.tag_id)}>
                <td className="px-4 py-3">
                  <span className="text-sm font-semibold hover:underline" style={{ color: '#E5E7EB' }}>{t.tag_name}</span>
                  {t.ticker && <span className="ml-2 text-xs" style={{ color: '#6B7280' }}>{t.ticker}</span>}
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: t.subscribers_count === 0 ? '#F59E0B' : '#9CA3AF' }}>
                  <span className="inline-flex items-center gap-1" title={t.subscribers_count === 0 ? 'Тег ни у кого не в портфеле — в ленте клиентов (/feed) не появится' : undefined}>
                    {t.subscribers_count === 0 && <AlertTriangle size={12} />}
                    {t.subscribers_count}
                  </span>
                </td>
                <td className="px-4 py-3 text-xs" style={{ color: '#9CA3AF' }}>{formatDate(t.proactive_last_run_at)}</td>
                <td className="px-4 py-3 text-sm" style={{ color: '#E5E7EB' }}>{t.findings_7d}</td>
                <td className="px-4 py-3 text-sm font-bold" style={{ color: rateColor(t.accept_rate_7d) }}>
                  {t.accept_rate_7d === null ? '—' : `${t.accept_rate_7d}%`}
                </td>
                <td className="px-4 py-3 text-sm" style={{ color: '#9CA3AF' }}>{t.avg_score_7d ?? '—'}</td>
                <td className="px-4 py-3 text-sm" style={{ color: '#9CA3AF' }} title="Пропуски из-за пустого раскрытого шаблона за 7 дней">{t.skipped_7d}</td>
                <td className="px-4 py-3">
                  <Switch on={t.proactive_enabled} disabled={togglingTag === t.tag_id} onClick={() => toggleTag(t)} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-[11px]" style={{ color: '#6B7280' }}>
        Accept rate = принятые / находки за 7 дней (без служебных записей) · клик по строке открывает карточку тега.
      </p>

      {/* ─── Журнал находок ───────────────────────────────────────────── */}
      <div className="rounded-lg border p-4" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
        <div className="flex flex-wrap items-center gap-2 mb-3">
          <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: '#9CA3AF' }}>Журнал находок</span>
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <select
              value={logTag}
              onChange={(e) => {
                setLogTag(e.target.value)
                logFiltersRef.current = { tag: e.target.value, decision: logDecision }
                loadLog(e.target.value, logDecision)
              }}
              className="px-2.5 py-1.5 rounded-lg text-xs border outline-none"
              style={{ backgroundColor: '#060606', borderColor: '#222222', color: '#E5E7EB' }}
            >
              <option value="">Все теги</option>
              {tags.map((t) => <option key={t.tag_id} value={t.tag_id}>{t.tag_name}</option>)}
            </select>
            <select
              value={logDecision}
              onChange={(e) => {
                setLogDecision(e.target.value)
                logFiltersRef.current = { tag: logTag, decision: e.target.value }
                loadLog(logTag, e.target.value)
              }}
              className="px-2.5 py-1.5 rounded-lg text-xs border outline-none"
              style={{ backgroundColor: '#060606', borderColor: '#222222', color: '#E5E7EB' }}
            >
              <option value="">Все решения</option>
              {Object.entries(DECISION_LABELS).map(([code, label]) => (
                <option key={code} value={code}>{label} ({code})</option>
              ))}
            </select>
            <button
              type="button"
              onClick={() => loadLog()}
              disabled={logLoading}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs border disabled:opacity-50"
              style={{ borderColor: '#333333', color: '#9CA3AF' }}
            >
              <RefreshCw size={12} /> Обновить
            </button>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px]">
            <thead>
              <tr style={{ borderBottom: '1px solid #1a1a1a' }}>
                {['Время', 'Тег', 'Провайдер', 'Находка', 'Решение', 'Score', 'Новость'].map((h) => (
                  <th key={h} className="text-left px-3 py-2.5 text-[11px] font-semibold uppercase tracking-wider" style={{ color: '#6B7280' }}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {entries.length === 0 ? (
                <tr>
                  <td colSpan={7} className="text-center py-6 text-sm" style={{ color: '#6B7280' }}>
                    {logLoading ? 'Загрузка…' : 'Записей нет'}
                  </td>
                </tr>
              ) : entries.map((e, idx) => {
                const rowKey = `${e.run_id}-${idx}`
                const tagName = tags.find((t) => t.tag_id === e.tag_id)?.tag_name || e.tag_id
                const title = e.found_title || (e.found_url ? truncate(e.found_url) : '—')
                const isExpanded = expandedErrorKey === rowKey
                return (
                  <Fragment key={rowKey}>
                    <tr style={{ borderBottom: isExpanded ? 'none' : '1px solid #0f0f0f' }}>
                      <td className="px-3 py-2.5 text-xs whitespace-nowrap" style={{ color: '#6B7280' }}>{formatDate(e.created_at)}</td>
                      <td className="px-3 py-2.5 text-xs font-semibold" style={{ color: '#E5E7EB' }}>{tagName}</td>
                      <td className="px-3 py-2.5 text-xs" style={{ color: '#6B7280' }}>{e.provider}</td>
                      <td className="px-3 py-2.5 max-w-[320px]">
                        <div className="text-xs truncate" style={{ color: '#D1D5DB' }} title={e.found_url || title}>{title}</div>
                        {e.query && <div className="text-[10px] truncate" style={{ color: '#6B7280' }} title={e.query}>{e.query}</div>}
                      </td>
                      <td className="px-3 py-2.5">
                        {e.error ? (
                          <button
                            type="button"
                            onClick={() => setExpandedErrorKey(isExpanded ? null : rowKey)}
                            className="inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap"
                            style={decisionStyle(e.decision)}
                            title="Нажмите, чтобы увидеть текст ошибки"
                            aria-expanded={isExpanded}
                          >
                            {DECISION_LABELS[e.decision] || e.decision}
                          </button>
                        ) : (
                          <span
                            className="inline-block px-2 py-0.5 rounded-md text-[11px] font-semibold border whitespace-nowrap"
                            style={decisionStyle(e.decision)}
                          >
                            {DECISION_LABELS[e.decision] || e.decision}
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-2.5 text-xs" style={{ color: '#D1D5DB' }}>{e.score ?? '—'}</td>
                      <td className="px-3 py-2.5 text-xs">
                        {e.news_id ? (
                          <button type="button" onClick={() => setOpenNewsId(e.news_id)} className="hover:underline" style={{ color: '#00D4FF' }}>
                            открыть
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                    {isExpanded && e.error && (
                      <tr style={{ borderBottom: '1px solid #0f0f0f' }}>
                        <td colSpan={7} className="px-3 pb-3 pt-0">
                          <div className="rounded-lg px-3 py-2 text-xs break-all" style={{ backgroundColor: '#060606', border: '1px solid #222222', color: '#F87171' }}>
                            <span style={{ color: '#6B7280' }}>{e.decision}: </span>{e.error}
                            {e.found_url && (
                              <a href={e.found_url} target="_blank" rel="noopener noreferrer" className="block mt-1 hover:underline" style={{ color: '#00D4FF' }}>
                                {e.found_url} ↗
                              </a>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="text-[11px] mt-2" style={{ color: '#6B7280' }}>
          Показаны последние 50 записей · нажмите на цветной бейдж решения, чтобы увидеть текст ошибки.
        </p>
      </div>

      {openNewsId && (
        <NewsDetailModal slugOrId={openNewsId} onClose={() => setOpenNewsId(null)} />
      )}
    </div>
  )
}
