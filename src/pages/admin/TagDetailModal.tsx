import { useState, useEffect, useCallback } from 'react'
import { adminApi } from '@/lib/api'
import { createPortal } from 'react-dom'
import { X, Tag, RefreshCw, Users, FileText, RotateCcw, Trash2, Sparkles, CheckCircle2, ScanSearch, BadgeCheck, HelpCircle } from 'lucide-react'
import { EditableCard } from '@/components/admin/EditableCard'
import { TagChipsInput } from '@/components/admin/TagChipsInput'
import { SitesListInput } from '@/components/admin/SitesListInput'
import { Hint } from '@/components/admin/Hint'
import { TagTypeSelect } from '@/components/admin/TagTypeSelect'
import DeleteConfirmModal from '@/components/admin/DeleteConfirmModal'
import TagMarketTimeline from '@/components/admin/TagMarketTimeline'
import InstrumentSearchInput from '@/components/admin/InstrumentSearchInput'
import FinamStatusBadge from '@/components/admin/FinamStatusBadge'
import { useToast } from '@/hooks/useToast'

function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—'
  const d = new Date(iso)
  return d.toLocaleString('ru-RU', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })
}

function formatInterval(min: number): string {
  if (min >= 60 && min % 60 === 0) {
    const h = min / 60
    return `каждые ${h} ч`
  }
  return `каждые ${min} мин`
}

interface DailyStat {
  day: string
  count: number
  avg_sentiment: number
}

interface Article {
  id: string
  title: string
  published_at: string
  sentiment_score: number
  sentiment_source: string
  source: string
}

interface Subscriber {
  email: string
  username: string
  created_at: string
}

const MIC_TO_ALIAS: Record<string, string> = { MISX: 'MOEX', XNGS: 'NASDAQ', XNYS: 'NYSE' }

interface TagDetail {
  tag_id: string
  tag_name: string
  tag_type: string
  keywords: string[]
  created_at: string
  related_tags: string[]
  ticker: string | null
  symbol: string | null         // TICKER@MIC, authoritative instrument id
  website: string | null        // legacy, = websites[0]; not shown separately in UI
  websites: string[]            // NEW: list of sites, first = official
  wikipedia_url: string | null  // NEW: admin-only Wikipedia URL
  country: string | null        // NEW: country in Russian
  isin: string | null           // NEW: ISIN
  is_verified: boolean          // NEW: admin quality flag
  description: string | null
  key_products: string[]
  synonyms_ru: string[]
  synonyms_en: string[]
  exchange: string | null
  mic: string | null        // ISO 10383 / Finam MIC (MISX, XNGS)
  trend: string | null      // legacy, = trends[0]; not edited in UI
  sector: string | null     // legacy, = sectors[0]; not edited in UI
  sectors: string[]         // NEW: industry chips
  trends: string[]          // NEW: trend chips
  geo_countries: string[]   // NEW: countries of presence
  geo_regions: string[]     // NEW: regions of presence
  geo_cities: string[]      // NEW: cities of presence
  proactive_enabled: boolean
  proactive_prompt: string | null
  proactive_rss: string | null
  proactive_last_run_at: string | null
  proactive_last_found_at: string | null
  proactive_summary?: {
    interval_min: number
    findings_7d: number
    accept_rate_7d: number | null
  }
}

interface MarketBlock {
  symbol: string | null
  mic: string | null
  source: 'saved' | 'auto' | 'none'
  ambiguous: boolean
  candidates: { symbol: string; mic: string; name: string }[]
}

interface TagDetailResponse {
  tag: TagDetail
  market: MarketBlock | null
  daily_stats: DailyStat[]
  recent_articles: Article[]
  subscribers: Subscriber[]
  subscriber_count: number
}

interface Props {
  tagId: string
  onClose: () => void
}

function ActivityChart({ data }: { data: DailyStat[] }) {
  if (!data || data.length === 0) {
    return <div className="text-xs py-8 text-center" style={{ color: '#6B7280' }}>No activity data</div>
  }

  const maxCount = Math.max(...data.map(d => d.count), 1)
  const barWidth = Math.max(8, 340 / data.length - 2)
  const chartH = 100

  return (
    <svg width={data.length * (barWidth + 2)} height={chartH + 20} className="mx-auto">
      {data.map((d, i) => {
        const h = (d.count / maxCount) * chartH
        const date = new Date(d.day).getDate()
        return (
          <g key={d.day}>
            <rect
              x={i * (barWidth + 2)} y={chartH - h} width={barWidth} height={h} rx={2}
              fill={d.count > 0 ? '#60A5FA' : '#222222'} opacity={0.8}
            />
            <text x={i * (barWidth + 2) + barWidth / 2} y={chartH + 14} textAnchor="middle" fill="#6B7280" fontSize="9">
              {date}
            </text>
          </g>
        )
      })}
    </svg>
  )
}

export default function TagDetailModal({ tagId, onClose }: Props) {
  const { toast } = useToast()
  const [data, setData] = useState<TagDetailResponse | null>(null)
  const [loading, setLoading] = useState(true)
  const [backfillResult, setBackfillResult] = useState<string | null>(null)
  const [enrichLoading, setEnrichLoading] = useState(false)
  const [enrichSuccess, setEnrichSuccess] = useState(false)
  const [editingField, setEditingField] = useState<string | null>(null)
  const [editValues, setEditValues] = useState<Partial<TagDetail>>({})
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'success' | 'error'>('idle')
  const [saveError, setSaveError] = useState<string | null>(null)
  const [lastSavedField, setLastSavedField] = useState<string | null>(null)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [loadError, setLoadError] = useState<string | null>(null)
  const [scanLoading, setScanLoading] = useState(false)
  const [scanPreview, setScanPreview] = useState<{ matched: number; lastScan: string | null } | null>(null)
  const [scanMsg, setScanMsg] = useState<string | null>(null)
  const [radarToggling, setRadarToggling] = useState(false)
  const [autofillLoading, setAutofillLoading] = useState(false)

  // Market widget statuses
  interface ProviderStatus { checkedAt: string; finam: { ok: boolean; ms: number; error?: string } }
  const [providerStatus, setProviderStatus] = useState<ProviderStatus | null>(null)
  const [assetsStatus, setAssetsStatus] = useState<{ loaded: boolean; loadedAt: string | null; expiresAt: string | null; count: number } | null>(null)
  const [exchangeNames, setExchangeNames] = useState<Record<string, string>>({})

  const load = useCallback(async () => {
    setLoading(true)
    setLoadError(null)
    setData(null)
    try {
      const [res, ps, ast] = await Promise.all([
        adminApi.get(`/api/admin/tags/${tagId}`),
        adminApi.get('/api/admin/market/providers/status'),
        adminApi.get('/api/admin/market/assets/status'),
      ])
      setData(res)
      setProviderStatus(ps)
      setAssetsStatus(ast)
    } catch (err: any) {
      console.error('Tag detail load error:', err)
      setLoadError(err.message || 'Failed to load tag')
    } finally {
      setLoading(false)
    }
  }, [tagId])

  const handleDeleted = () => {
    // dispatchEvent FIRST — before onClose potentially unmounts parent
    window.dispatchEvent(new CustomEvent('tag:deleted', { detail: { tagId, tagName: data?.tag?.tag_name } }))
    setShowDeleteConfirm(false)
    onClose()
  }

  useEffect(() => {
    load()
    setEditingField(null)
    setSaveStatus('idle')
    setSaveError(null)
  }, [tagId])

  // Load exchange names once for MIC labels
  useEffect(() => {
    adminApi.get('/api/admin/market/exchanges')
      .then((d: any) => {
        const list = d.exchanges || []
        const map: Record<string, string> = {}
        for (const e of list) map[String(e.mic).toUpperCase()] = e.name
        setExchangeNames(map)
      })
      .catch(() => { /* ignore */ })
  }, [])

  const handleBackfill = async () => {
    try {
      setBackfillResult('Processing...')
      const res = await adminApi.post('/api/admin/backfill', { tag: tagId })
      setBackfillResult(`Processed: ${res.processed}, OK: ${res.succeeded}, Fail: ${res.failed}`)
    } catch (err: any) {
      setBackfillResult(err.message || 'Failed')
    }
  }

  const handleScanPreview = async () => {
    try {
      setScanLoading(true)
      setScanMsg(null)
      const res = await adminApi.post(`/api/admin/tags/${tagId}/backfill-matches`, { dryRun: true })
      setScanPreview({ matched: res.matched || 0, lastScan: null })
      setScanMsg(`Dry run: ${res.matched || 0} articles would be matched`)
    } catch (err: any) {
      setScanMsg(err.message || 'Preview failed')
    } finally {
      setScanLoading(false)
    }
  }

  const handleScanRun = async () => {
    if (!confirm('Run retro scan? This will match existing articles by tag keywords.')) return
    try {
      setScanLoading(true)
      setScanMsg(null)
      const res = await adminApi.post(`/api/admin/tags/${tagId}/backfill-matches`, { dryRun: false })
      if (res.skipped) {
        setScanMsg(res.message || 'Сканирование пропущено')
        return
      }
      if (res.error || res.success === false) {
        const msg = res.error || 'Scan failed'
        if (typeof msg === 'string' && msg.toLowerCase().includes('too many concurrent')) {
          setScanMsg('Сейчас идут 2 других скана. Подождите и попробуйте снова.')
        } else {
          setScanMsg(msg)
        }
      } else {
        setScanPreview({ matched: res.matched || 0, lastScan: new Date().toISOString() })
        setScanMsg(`Scan complete: ${res.matched || 0} articles matched in ${res.durationMs || '?'}ms`)
        await load()
      }
    } catch (err: any) {
      setScanMsg(err.message || 'Scan failed')
    } finally {
      setScanLoading(false)
    }
  }

  const handleEnrich = async () => {
    setEnrichLoading(true)
    setEnrichSuccess(false)
    try {
      const res = await adminApi.post(`/api/admin/tags/${tagId}/enrich`, {})
      if (res.success) {
        setEnrichSuccess(true)
        await load()
        setTimeout(() => setEnrichSuccess(false), 3000)
      }
    } catch (err: any) {
      console.error('Enrich failed:', err)
      alert(err.message || 'Enrichment failed')
    } finally {
      setEnrichLoading(false)
    }
  }

  const handleEdit = (field: string) => {
    if (!data) return
    setEditingField(field)
    setEditValues({
      ...data.tag,
      synonyms_ru: data.tag.synonyms_ru ?? [],
      synonyms_en: data.tag.synonyms_en ?? [],
      key_products: data.tag.key_products ?? [],
      related_tags: data.tag.related_tags ?? [],
      keywords: data.tag.keywords ?? [],
      websites: data.tag.websites ?? [],
      sectors: data.tag.sectors ?? [],
      trends: data.tag.trends ?? [],
      geo_countries: data.tag.geo_countries ?? [],
      geo_regions: data.tag.geo_regions ?? [],
      geo_cities: data.tag.geo_cities ?? [],
    })
    setSaveStatus('idle')
    setSaveError(null)
  }

  const handleCancel = () => {
    setEditingField(null)
    setEditValues({})
    setSaveStatus('idle')
    setSaveError(null)
  }

  const FIELD_MAP: Record<string, string> = {
    description: 'description_ru',
    synonyms_ru: 'synonyms_ru',
    synonyms_en: 'synonyms_en',
  }

  const handleSave = async (field: string) => {
    if (!data || !editValues) return
    setSaveStatus('saving')
    setSaveError(null)

    try {
      const payload: Record<string, any> = {}

      if (field === 'ticker') {
        // TZ-2.12: picked instrument vs free-text ticker
        const picked = !!editValues.symbol
        payload.ticker = (editValues.ticker || '').toUpperCase().trim() || null
        if (picked) {
          payload.symbol = editValues.symbol
          payload.exchange = editValues.exchange ?? null
          payload.mic = editValues.mic ?? null
          payload.isin = editValues.isin ?? null
        } else {
          // free-text ticker: clear instrument fields, backend does the same
          payload.symbol = null
          payload.exchange = null
          payload.mic = null
          payload.isin = null
        }
      } else {
        const apiField = FIELD_MAP[field] || field
        let value = editValues[field as keyof TagDetail]

        // Fallback: для array-полей берём актуальное значение из data.tag, если в editValues оно не задано
        const arrayFields = ['synonyms_ru', 'synonyms_en', 'key_products', 'related_tags', 'keywords', 'websites', 'sectors', 'trends', 'geo_countries', 'geo_regions', 'geo_cities']
        if (value === undefined && arrayFields.includes(field)) {
          value = (data.tag as any)[field] ?? []
        }

        if (value !== undefined) payload[apiField] = value
      }

      const res = await adminApi.put(`/api/admin/tags/${tagId}`, payload)

      // Only merge fields that were actually updated — don't overwrite others with null
      const updatedFields = res.updated_fields || []
      const tagUpdates: Partial<TagDetail> = {}
      for (const f of updatedFields) {
        const frontendField = f === 'description_ru' ? 'description' : f
        const value = res.tag?.[f as keyof typeof res.tag] ?? res.tag?.[frontendField as keyof typeof res.tag]
        if (value !== undefined && value !== null) {
          (tagUpdates as any)[frontendField] = value
        } else {
          // Поле очищено — явно ставим null, чтобы UI показал "Not set"
          (tagUpdates as any)[frontendField] = null
        }
      }
      setData(prev => prev ? { ...prev, tag: { ...prev.tag, ...tagUpdates } } : null)
      setSaveStatus('success')
      setLastSavedField(field)
      setEditingField(null)
      setEditValues({})

      setTimeout(() => {
        setSaveStatus('idle')
        setLastSavedField(null)
      }, 2000)
    } catch (err: any) {
      setSaveStatus('error')
      // Show detailed validation errors from backend
      if (err.errors) {
        const errorMessages = Object.entries(err.errors).map(([k, v]) => `${k}: ${v}`).join('; ')
        setSaveError(errorMessages)
      } else {
        setSaveError(err.message || 'Save failed')
      }
    }
  }

  const updateEditValue = (field: string, value: any) => {
    setEditValues(prev => ({ ...prev, [field]: value }))
    setSaveError(null)
  }

  const onInstrumentPick = (m: any) => {
    updateEditValue('ticker', m.ticker)
    updateEditValue('symbol', m.symbol)
    updateEditValue('exchange', MIC_TO_ALIAS[m.mic] ?? m.mic)
    updateEditValue('mic', m.mic)
    if (m.isin) updateEditValue('isin', m.isin)
  }

  const onTickerQueryChange = (q: string) => {
    updateEditValue('ticker', q)
    if (editValues.symbol && q !== editValues.symbol.split('@')[0]) {
      updateEditValue('symbol', null)
      updateEditValue('exchange', null)
      updateEditValue('mic', null)
      updateEditValue('isin', null)
    }
  }

  const clearInstrument = () => {
    updateEditValue('ticker', null)
    updateEditValue('symbol', null)
    updateEditValue('exchange', null)
    updateEditValue('mic', null)
    updateEditValue('isin', null)
  }

  const handleVerifiedToggle = async () => {
    if (!data) return
    const next = !data.tag.is_verified
    // Optimistic update
    setData(prev => prev ? { ...prev, tag: { ...prev.tag, is_verified: next } } : null)
    try {
      await adminApi.put(`/api/admin/tags/${tagId}`, { is_verified: next })
      window.dispatchEvent(new CustomEvent('tag:verified', { detail: { tagId, isVerified: next } }))
    } catch (err: any) {
      // Rollback
      setData(prev => prev ? { ...prev, tag: { ...prev.tag, is_verified: !next } } : null)
      alert(err.message || 'Failed to update Verified')
    }
  }

  const handleRadarToggle = async () => {
    if (!data || radarToggling) return
    const next = !data.tag.proactive_enabled
    setRadarToggling(true)
    setData(prev => prev ? { ...prev, tag: { ...prev.tag, proactive_enabled: next } } : null)
    try {
      await adminApi.put(`/api/admin/tags/${tagId}`, { proactive_enabled: next })
    } catch (err: any) {
      setData(prev => prev ? { ...prev, tag: { ...prev.tag, proactive_enabled: !next } } : null)
      alert(err.message || 'Failed to update Proactive radar')
    } finally {
      setRadarToggling(false)
    }
  }

  const handleAutofillPrompt = async () => {
    setAutofillLoading(true)
    setSaveError(null)
    try {
      const res = await adminApi.get(`/api/admin/tags/${tagId}/proactive-autofill`)
      updateEditValue('proactive_prompt', res.prompt || '')
      toast('Промпт собран в черновик — нажмите ✓ или «Сохранить»')
    } catch (err: any) {
      setSaveError(err.message || 'Failed to autofill prompt')
    } finally {
      setAutofillLoading(false)
    }
  }

  if (loadError) {
    return createPortal(
      <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
        <div className="text-center space-y-3">
          <p className="text-sm" style={{ color: '#EF4444' }}>{loadError}</p>
          <button
            onClick={load}
            className="px-4 py-2 rounded-lg text-sm border transition-colors hover:bg-[#222222]"
            style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#9CA3AF' }}
          >
            Retry
          </button>
          <button
            onClick={onClose}
            className="ml-2 px-4 py-2 rounded-lg text-sm"
            style={{ color: '#6B7280' }}
          >
            Close
          </button>
        </div>
      </div>,
      document.body
    )
  }

  if (loading || !data) {
    return createPortal(
      <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }}>
        <div className="flex items-center gap-2" style={{ color: '#9CA3AF' }}>
          <RefreshCw size={18} className="animate-spin" /> Loading...
        </div>
      </div>,
      document.body
    )
  }

  const t = data.tag

  return createPortal(
    <div className="fixed inset-0 z-50 flex items-center justify-center" style={{ backgroundColor: 'rgba(0,0,0,0.7)' }} onClick={onClose}>
      <div
        className="rounded-xl border w-full mx-4 overflow-hidden flex flex-col"
        style={{ backgroundColor: '#111111', borderColor: '#222222', maxWidth: 720, maxHeight: '90vh' }}
        onClick={e => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b" style={{ borderColor: '#222222' }}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full flex items-center justify-center" style={{ backgroundColor: '#2563EB22' }}>
              <Tag size={18} style={{ color: '#60A5FA' }} />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-semibold" style={{ color: '#FFFFFF' }}>{t.tag_name}</h2>
                {t.is_verified && (
                  <span title="Тег верифицирован админом">
                    <BadgeCheck
                      size={18}
                      style={{ color: '#34D399', flexShrink: 0 }}
                    />
                  </span>
                )}
              </div>
              <p className="text-xs" style={{ color: '#6B7280' }}>ID: {t.tag_id}</p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <label
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border cursor-pointer transition-all hover:border-[#333333]"
              style={{
                backgroundColor: '#111111',
                borderColor: data.tag.is_verified ? '#10B98144' : '#222222',
                color: data.tag.is_verified ? '#34D399' : '#6B7280',
              }}
              title="Отметить тег как качественно заполненный"
            >
              <input
                type="checkbox"
                checked={data.tag.is_verified}
                onChange={handleVerifiedToggle}
                className="accent-emerald-500"
              />
              Verified
              <Hint text="Админская отметка: тег проверен и заполнен качественно. Нигде не используется — ни на что не влияет. Хранится отдельной колонкой, поэтому не сбрасывается при повторном обогащении." />
            </label>
            <button
              onClick={handleEnrich}
              disabled={enrichLoading}
              title="Запустить LLM-обогащение тега (поиск в интернете + заполнение полей)"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-all"
              style={{
                backgroundColor: '#111111',
                borderColor: enrichLoading ? '#222222' : '#10B98144',
                color: enrichLoading ? '#6B7280' : '#34D399',
                opacity: enrichLoading ? 0.7 : 1,
              }}
            >
              {enrichLoading ? (
                <><RefreshCw size={12} className="animate-spin" /> Enriching...</>
              ) : enrichSuccess ? (
                <><CheckCircle2 size={12} /> Enriched!</>
              ) : (
                <><Sparkles size={12} /> Enrich Tag</>
              )}
            </button>
            <button
              onClick={handleBackfill}
              title="Пересчитает LLM-анализ для статей этого тега (до 100 шт). Очищает ошибки, обновляет sentiment и reasoning."
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-all hover:border-[#333333]"
              style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#9CA3AF' }}
            >
              <RotateCcw size={12} /> Backfill
            </button>
            <button
              onClick={scanLoading ? undefined : handleScanPreview}
              disabled={scanLoading}
              title="Найти и привязать существующие статьи по keywords тега (dry-run / apply)"
              className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border transition-all"
              style={{
                backgroundColor: '#111111',
                borderColor: scanLoading ? '#222222' : '#60A5FA44',
                color: scanLoading ? '#6B7280' : '#60A5FA',
                opacity: scanLoading ? 0.7 : 1,
              }}
            >
              {scanLoading ? (
                <><RefreshCw size={12} className="animate-spin" /> Scanning...</>
              ) : (
                <><ScanSearch size={12} /> Tag Scan</>
              )}
            </button>
            <button onClick={onClose} className="p-1.5 rounded-lg hover:bg-[#222222] ml-2" style={{ color: '#9CA3AF' }}>
              <X size={18} />
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-auto p-6 space-y-6">

          {/* Backfill result */}
          {backfillResult && (
            <div className="rounded-lg border px-4 py-2 text-xs" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222', color: backfillResult.includes('OK') ? '#34D399' : '#EF4444' }}>
              {backfillResult}
            </div>
          )}

          {/* Scan preview / result */}
          {(scanPreview || scanMsg) && (
            <div className="rounded-lg border px-4 py-3 space-y-2" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
              {scanPreview && (
                <div className="flex items-center justify-between text-xs">
                  <span style={{ color: '#6B7280' }}>Matched articles:</span>
                  <span className="font-semibold" style={{ color: '#60A5FA' }}>{scanPreview.matched}</span>
                </div>
              )}
              {scanMsg && (
                <div className="text-xs" style={{ color: scanMsg.includes('complete') ? '#34D399' : '#9CA3AF' }}>
                  {scanMsg}
                </div>
              )}
              {scanPreview && !scanLoading && (
                <button
                  onClick={handleScanRun}
                  className="w-full py-1.5 rounded text-xs border transition-all hover:border-[#333333]"
                  style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#FFFFFF' }}
                >
                  Apply Scan
                </button>
              )}
            </div>
          )}

          {/* Metrics */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            <div className="rounded-lg border p-3" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
              <p className="text-xs" style={{ color: '#6B7280' }}>Subscribers</p>
              <p className="text-sm font-semibold mt-1" style={{ color: '#60A5FA' }}>{data.subscriber_count}</p>
            </div>
            <div className="rounded-lg border p-3" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
              <p className="text-xs" style={{ color: '#6B7280' }}>30d Articles</p>
              <p className="text-sm font-semibold mt-1" style={{ color: '#FFFFFF' }}>{data.daily_stats.reduce((s, d) => s + d.count, 0)}</p>
            </div>
            <div className="rounded-lg border p-3" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
              <p className="text-xs" style={{ color: '#6B7280' }}>Keywords</p>
              <p className="text-sm font-semibold mt-1" style={{ color: '#FFFFFF' }}>{t.keywords.length}</p>
            </div>
            <div className="rounded-lg border p-3" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
              <p className="text-xs" style={{ color: '#6B7280' }}>Created</p>
              <p className="text-sm font-semibold mt-1" style={{ color: '#FFFFFF' }}>{formatDate(t.created_at).split(',')[0]}</p>
            </div>
          </div>

          {/* Type */}
          <EditableCard
            title="Type"
            hint="Тип тега: company, ticker, sector, trend, person, commodity, index, currency. Определяется эвристикой при создании, уточняется LLM при обогащении. Влияет на цвет тега в ленте."
            isEditing={editingField === 'tag_type'}
            onEdit={() => handleEdit('tag_type')}
            onSave={() => handleSave('tag_type')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'tag_type'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'tag_type'}
            saveError={editingField === 'tag_type' ? saveError : null}
            editChildren={
              <TagTypeSelect
                value={editValues.tag_type || t.tag_type}
                onChange={(v) => updateEditValue('tag_type', v)}
              />
            }
          >
            <p className="text-sm font-semibold" style={{ color: '#FFFFFF' }}>{t.tag_type}</p>
          </EditableCard>

          {/* Ticker */}
          <EditableCard
            title="Ticker"
            hint="Биржевой инструмент. Выбирайте из подсказок Finam — сохраняется однозначный symbol (TICKER@MIC), биржа и ISIN."
            isEditing={editingField === 'ticker'}
            onEdit={() => handleEdit('ticker')}
            onSave={() => handleSave('ticker')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'ticker'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'ticker'}
            saveError={editingField === 'ticker' ? saveError : null}
            editChildren={
              <div className="space-y-2">
                <InstrumentSearchInput
                  compact
                  initialQuery={editValues.ticker || ''}
                  onPick={onInstrumentPick}
                  onQueryChange={onTickerQueryChange}
                  placeholder="Тикер, название или ISIN"
                />
                {editValues.ticker && (
                  <button
                    type="button"
                    onClick={clearInstrument}
                    className="text-xs text-red-400 hover:text-red-300"
                  >
                    Сбросить инструмент
                  </button>
                )}
              </div>
            }
          >
            <div>
              {t.ticker && t.ticker !== 'null' && t.ticker !== '' ? (
                <>
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-semibold" style={{ color: '#60A5FA' }}>
                      {t.symbol || t.ticker}
                    </p>
                    <span className="group relative cursor-help text-gray-500 hover:text-gray-300">
                      <HelpCircle size={13} />
                      <span className="absolute left-4 top-0 z-20 hidden group-hover:block w-72 rounded-lg border border-[#222222] bg-[#111111] p-3 text-xs font-normal leading-relaxed text-gray-300 shadow-xl">
                        Symbol — каноничный идентификатор инструмента у Finam: <b>тикер@MIC</b> (SBER@MISX).
                        Голый тикер не однозначен (SBER есть и на MISX, и на RUSX), symbol точно указывает бумагу и биржу.
                        Заполняется автоматически при выборе инструмента из поиска; все запросы к Finam идут по нему.
                      </span>
                    </span>
                    <span className="group relative cursor-help text-gray-500 hover:text-gray-300">
                      <HelpCircle size={13} />
                      <span className="absolute left-4 top-0 z-20 hidden group-hover:block w-80 rounded-lg border border-[#222222] bg-[#111111] p-3 text-xs font-normal leading-relaxed text-gray-300 shadow-xl">
                        Тикер входит в keywords тега, поэтому после его смены запускается
                        <b> фоновый ретро-поиск</b>: существующие новости перепроверяются по обновлённым
                        keywords. Сканы выполняются по одному из общей очереди, с паузой 2 сек между
                        порциями — платформа при этом не замедляется. Свежие совпадения появляются
                        в ленте в течение нескольких минут; при серии сохранений подряд — по мере
                        прохождения очереди.
                      </span>
                    </span>
                  </div>
                  {(t.exchange || t.isin) && (
                    <p className="text-xs" style={{ color: '#6B7280' }}>
                      {t.exchange || ''}{t.exchange && t.isin ? ' · ' : ''}{t.isin || ''}
                    </p>
                  )}
                </>
              ) : (
                <span className="text-xs font-normal" style={{ color: '#6B7280' }}>Not set</span>
              )}
            </div>
          </EditableCard>

          {/* Sites */}
          <EditableCard
            title="Sites"
            hint="Сайты, связанные с тегом. Первый в списке — официальный: он автоматически дублируется в legacy-поле website, которое видят юзеры в публичной карточке тега. До 10 ссылок."
            isEditing={editingField === 'websites'}
            onEdit={() => handleEdit('websites')}
            onSave={() => handleSave('websites')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'websites'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'websites'}
            saveError={editingField === 'websites' ? saveError : null}
            editChildren={
              <SitesListInput
                value={editValues.websites || t.websites || []}
                onChange={(v) => updateEditValue('websites', v)}
              />
            }
          >
            <div className="space-y-1">
              {(t.websites || []).length > 0 ? (
                t.websites.map((site, i) => (
                  <div key={`${site}-${i}`} className="flex items-center gap-2">
                    <span
                      className="text-xs px-1.5 py-0.5 rounded"
                      style={{ backgroundColor: i === 0 ? '#2563EB22' : 'transparent', color: i === 0 ? '#60A5FA' : '#4B5563' }}
                    >
                      {i === 0 ? 'official' : `${i + 1}`}
                    </span>
                    <a href={site} target="_blank" rel="noopener" className="text-xs truncate hover:opacity-80" style={{ color: '#60A5FA' }}>
                      {site} ↗
                    </a>
                  </div>
                ))
              ) : (
                <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>
              )}
            </div>
          </EditableCard>

          {/* Proactive-радар (ТЗ-256) */}
          <div className="rounded-lg border p-4 space-y-4" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
            <div className="flex items-center gap-3">
              <div className="flex-1">
                <div className="flex items-center gap-2">
                  <span className="text-[11px] font-semibold uppercase tracking-wider" style={{ color: '#9CA3AF' }}>Proactive-радар</span>
                  <span
                    className="text-[10px] px-2 py-0.5 rounded-full border"
                    style={{
                      borderColor: t.proactive_enabled ? '#34D399' : '#4B5563',
                      color: t.proactive_enabled ? '#34D399' : '#6B7280',
                    }}
                  >
                    {t.proactive_enabled ? 'включён' : 'выключен'}
                  </span>
                </div>
                <p className="text-xs mt-1" style={{ color: '#6B7280' }}>
                  Сервис сам ищет новости по тегу (поисковые провайдеры + сайты карточки), отбирает через ИИ-фильтр и кладёт в общий пул.
                </p>
              </div>
              <button
                type="button"
                disabled={radarToggling}
                onClick={handleRadarToggle}
                className="relative inline-block w-10 h-[22px] rounded-full transition-colors disabled:opacity-50 shrink-0"
                style={{ backgroundColor: t.proactive_enabled ? 'rgba(0,212,255,.15)' : '#161616', border: `1px solid ${t.proactive_enabled ? '#00D4FF' : '#333333'}` }}
                aria-pressed={t.proactive_enabled}
                title={t.proactive_enabled ? 'Выключить радар для тега' : 'Включить радар для тега'}
              >
                <span
                  className="absolute top-[2px] w-4 h-4 rounded-full transition-all"
                  style={{ left: t.proactive_enabled ? 20 : 2, backgroundColor: t.proactive_enabled ? '#00D4FF' : '#6B7280' }}
                />
              </button>
            </div>

            <EditableCard
              title="Промпт радара"
              hint="Участвует в поисковом запросе ({prompt}) и в контексте ИИ-гейта. Если пусто — гейт использует описание тега, а в поисковом шаблоне {prompt} раскрывается пусто."
              isEditing={editingField === 'proactive_prompt'}
              onEdit={() => handleEdit('proactive_prompt')}
              onSave={() => handleSave('proactive_prompt')}
              onCancel={handleCancel}
              isSaving={saveStatus === 'saving' && editingField === 'proactive_prompt'}
              saveSuccess={saveStatus === 'success' && lastSavedField === 'proactive_prompt'}
              saveError={editingField === 'proactive_prompt' ? saveError : null}
              editChildren={
                <div className="space-y-2">
                  <textarea
                    value={editValues.proactive_prompt ?? ''}
                    onChange={(e) => updateEditValue('proactive_prompt', e.target.value)}
                    rows={5}
                    maxLength={2000}
                    placeholder="Например: ключевые события, финансовые результаты, M&A, регуляторика…"
                    className="w-full px-3 py-2 rounded-lg text-xs border outline-none resize-y"
                    style={{ backgroundColor: '#060606', borderColor: '#222222', color: '#E5E7EB' }}
                  />
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      disabled={autofillLoading}
                      onClick={handleAutofillPrompt}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs border disabled:opacity-50 hover:border-[#00D4FF]"
                      style={{ borderColor: '#333333', color: '#9CA3AF' }}
                    >
                      <Sparkles size={12} /> {autofillLoading ? 'Собираю…' : 'Собрать автоматически'}
                    </button>
                    <button
                      type="button"
                      disabled={saveStatus === 'saving'}
                      onClick={() => handleSave('proactive_prompt')}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold disabled:opacity-50"
                      style={{ backgroundColor: '#00D4FF', color: '#062530' }}
                    >
                      Сохранить
                    </button>
                  </div>
                </div>
              }
            >
              {t.proactive_prompt ? (
                <p className="text-xs whitespace-pre-wrap" style={{ color: '#D1D5DB' }}>{t.proactive_prompt}</p>
              ) : (
                <span className="text-xs" style={{ color: '#6B7280' }}>Не задан — в гейте используется описание тега</span>
              )}
            </EditableCard>

            <EditableCard
              title="RSS-лента"
              hint="Опционально. Если пусто — радар сам пробует /feed, /rss, /news/rss, /rss.xml на сайтах карточки и запоминает найденный фид. При ошибке фетча адрес не очищается."
              isEditing={editingField === 'proactive_rss'}
              onEdit={() => handleEdit('proactive_rss')}
              onSave={() => handleSave('proactive_rss')}
              onCancel={handleCancel}
              isSaving={saveStatus === 'saving' && editingField === 'proactive_rss'}
              saveSuccess={saveStatus === 'success' && lastSavedField === 'proactive_rss'}
              saveError={editingField === 'proactive_rss' ? saveError : null}
              editChildren={
                <input
                  type="text"
                  value={editValues.proactive_rss ?? ''}
                  onChange={(e) => updateEditValue('proactive_rss', e.target.value)}
                  placeholder="https://example.com/feed (пусто — автообнаружение)"
                  className="w-full px-3 py-2 rounded-lg text-xs border outline-none"
                  style={{ backgroundColor: '#060606', borderColor: '#222222', color: '#E5E7EB' }}
                />
              }
            >
              {t.proactive_rss ? (
                <a href={t.proactive_rss} target="_blank" rel="noopener" className="text-xs break-all hover:underline" style={{ color: '#60A5FA' }}>
                  {t.proactive_rss} ↗
                </a>
              ) : (
                <span className="text-xs" style={{ color: '#6B7280' }}>Автообнаружение по сайтам карточки</span>
              )}
            </EditableCard>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5 pt-1">
              <div className="rounded-lg border p-2.5" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
                <div className="text-[10px]" style={{ color: '#6B7280' }}>Последний забег</div>
                <div className="text-xs font-semibold mt-0.5" style={{ color: '#E5E7EB' }}>{formatDate(t.proactive_last_run_at)}</div>
              </div>
              <div className="rounded-lg border p-2.5" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
                <div className="text-[10px]" style={{ color: '#6B7280' }}>Последняя находка</div>
                <div className="text-xs font-semibold mt-0.5" style={{ color: '#E5E7EB' }}>{formatDate(t.proactive_last_found_at)}</div>
              </div>
              <div className="rounded-lg border p-2.5" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
                <div className="text-[10px]" style={{ color: '#6B7280' }}>Интервал</div>
                <div className="text-xs font-semibold mt-0.5" style={{ color: '#E5E7EB' }}>
                  {t.proactive_summary ? formatInterval(t.proactive_summary.interval_min) : '—'}
                </div>
              </div>
              <div className="rounded-lg border p-2.5" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
                <div className="text-[10px]" style={{ color: '#6B7280' }}>Находок 7д</div>
                <div className="text-xs font-semibold mt-0.5" style={{ color: '#E5E7EB' }}>
                  {t.proactive_summary ? t.proactive_summary.findings_7d : '—'}
                </div>
              </div>
              <div className="rounded-lg border p-2.5" style={{ backgroundColor: '#0E0E0E', borderColor: '#1a1a1a' }}>
                <div className="text-[10px]" style={{ color: '#6B7280' }}>Accept rate 7д</div>
                <div
                  className="text-xs font-semibold mt-0.5"
                  style={{
                    color: t.proactive_summary?.accept_rate_7d == null
                      ? '#6B7280'
                      : t.proactive_summary.accept_rate_7d >= 50
                        ? '#34D399'
                        : t.proactive_summary.accept_rate_7d >= 25
                          ? '#F59E0B'
                          : '#EF4444',
                  }}
                >
                  {t.proactive_summary?.accept_rate_7d != null ? `${t.proactive_summary.accept_rate_7d}%` : '—'}
                </div>
              </div>
            </div>
          </div>

          {/* Wikipedia */}
          <EditableCard
            title="Wikipedia"
            hint="Ссылка на статью Wikipedia. Только для админки — юзеру не показывается. Заполняется LLM при обогащении, можно править вручную."
            isEditing={editingField === 'wikipedia_url'}
            onEdit={() => handleEdit('wikipedia_url')}
            onSave={() => handleSave('wikipedia_url')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'wikipedia_url'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'wikipedia_url'}
            saveError={editingField === 'wikipedia_url' ? saveError : null}
            editChildren={
              <input
                type="text"
                value={editValues.wikipedia_url || ''}
                onChange={(e) => updateEditValue('wikipedia_url', e.target.value)}
                placeholder="https://ru.wikipedia.org/wiki/..."
                className="w-full text-xs px-2 py-1 rounded border bg-transparent outline-none focus:border-[#333333]"
                style={{ borderColor: '#222222', color: '#D1D5DB' }}
              />
            }
          >
            <p className="text-xs">
              {t.wikipedia_url ? (
                <a href={t.wikipedia_url} target="_blank" rel="noopener" style={{ color: '#60A5FA' }}>{t.wikipedia_url} ↗</a>
              ) : (
                <span style={{ color: '#6B7280' }}>Not set</span>
              )}
            </p>
          </EditableCard>

          {/* Country */}
          <EditableCard
            title="Country"
            hint="Страна тега (на русском: «Россия», «США»). Атрибут, а не тип тега. Не участвует в матчинге новостей — иначе были бы ложные срабатывания. При сохранении Geo Countries это поле синхронизируется с первым элементом массива."
            isEditing={editingField === 'country'}
            onEdit={() => handleEdit('country')}
            onSave={() => handleSave('country')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'country'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'country'}
            saveError={editingField === 'country' ? saveError : null}
            editChildren={
              <input
                type="text"
                value={editValues.country || ''}
                onChange={(e) => updateEditValue('country', e.target.value)}
                placeholder="Россия"
                className="w-full text-xs px-2 py-1 rounded border bg-transparent outline-none focus:border-[#333333]"
                style={{ borderColor: '#222222', color: '#D1D5DB' }}
              />
            }
          >
            <p className="text-sm font-semibold" style={{ color: '#FFFFFF' }}>
              {t.country || <span className="text-xs font-normal" style={{ color: '#6B7280' }}>Not set</span>}
            </p>
          </EditableCard>

          {/* Geo Countries */}
          <EditableCard
            title="Geo Countries"
            hint="Страны присутствия или регистрации (на русском). Первый чипс — основная страна, дублируется в поле Country. Участвует в поиске тегов, но не в матчинге новостей."
            isEditing={editingField === 'geo_countries'}
            onEdit={() => handleEdit('geo_countries')}
            onSave={() => handleSave('geo_countries')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'geo_countries'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'geo_countries'}
            saveError={editingField === 'geo_countries' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.geo_countries || t.geo_countries || []}
                onChange={(v) => updateEditValue('geo_countries', v)}
                maxItems={10}
                placeholder="Add country..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {(t.geo_countries || []).length > 0 ? (
                t.geo_countries.map((s, i) => (
                  <span key={`${s}-${i}`} className="text-xs px-2 py-0.5 rounded border" style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#D1D5DB' }}>
                    {s}
                  </span>
                ))
              ) : (
                <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>
              )}
            </div>
          </EditableCard>

          {/* Geo Regions */}
          <EditableCard
            title="Geo Regions"
            hint="Регионы/области/штаты присутствия (на русском). Участвует в поиске тегов, но не в матчинге новостей."
            isEditing={editingField === 'geo_regions'}
            onEdit={() => handleEdit('geo_regions')}
            onSave={() => handleSave('geo_regions')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'geo_regions'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'geo_regions'}
            saveError={editingField === 'geo_regions' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.geo_regions || t.geo_regions || []}
                onChange={(v) => updateEditValue('geo_regions', v)}
                maxItems={10}
                placeholder="Add region..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {(t.geo_regions || []).length > 0 ? (
                t.geo_regions.map((s, i) => (
                  <span key={`${s}-${i}`} className="text-xs px-2 py-0.5 rounded border" style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#D1D5DB' }}>
                    {s}
                  </span>
                ))
              ) : (
                <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>
              )}
            </div>
          </EditableCard>

          {/* Geo Cities */}
          <EditableCard
            title="Geo Cities"
            hint="Города присутствия (на русском). Первый чипс — город штаб-квартиры. Участвует в поиске тегов, но не в матчинге новостей."
            isEditing={editingField === 'geo_cities'}
            onEdit={() => handleEdit('geo_cities')}
            onSave={() => handleSave('geo_cities')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'geo_cities'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'geo_cities'}
            saveError={editingField === 'geo_cities' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.geo_cities || t.geo_cities || []}
                onChange={(v) => updateEditValue('geo_cities', v)}
                maxItems={10}
                placeholder="Add city..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {(t.geo_cities || []).length > 0 ? (
                t.geo_cities.map((s, i) => (
                  <span key={`${s}-${i}`} className="text-xs px-2 py-0.5 rounded border" style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#D1D5DB' }}>
                    {s}
                  </span>
                ))
              ) : (
                <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>
              )}
            </div>
          </EditableCard>

          {/* ISIN */}
          <EditableCard
            title="ISIN"
            hint="Международный код ценной бумаги, 12 символов (RU0009029540). Только для торгуемых инструментов. По ISIN тег находится через поиск тегов."
            isEditing={editingField === 'isin'}
            onEdit={() => handleEdit('isin')}
            onSave={() => handleSave('isin')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'isin'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'isin'}
            saveError={editingField === 'isin' ? saveError : null}
            editChildren={
              <input
                type="text"
                value={editValues.isin || ''}
                onChange={(e) => updateEditValue('isin', e.target.value.toUpperCase())}
                placeholder="RU0009029540"
                maxLength={12}
                className="w-full text-xs px-2 py-1 rounded border bg-transparent outline-none focus:border-[#333333]"
                style={{ borderColor: '#222222', color: '#D1D5DB', fontFamily: 'monospace' }}
              />
            }
          >
            <p className="text-sm font-semibold" style={{ color: '#FFFFFF', fontFamily: 'monospace' }}>
              {t.isin || <span className="text-xs font-normal" style={{ color: '#6B7280' }}>Not set</span>}
            </p>
          </EditableCard>

          {/* Description */}
          <EditableCard
            title="Description"
            hint="Описание тега на русском, 2 абзаца. Пишет LLM при обогащении по данным веб-поиска. Видно юзеру в публичной карточке тега."
            isEditing={editingField === 'description'}
            onEdit={() => handleEdit('description')}
            onSave={() => handleSave('description')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'description'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'description'}
            saveError={editingField === 'description' ? saveError : null}
            editChildren={
              <textarea
                value={editValues.description || ''}
                onChange={(e) => updateEditValue('description', e.target.value)}
                placeholder="Enter description..."
                rows={4}
                className="w-full text-xs px-2 py-1 rounded border bg-transparent outline-none focus:border-[#333333] resize-vertical"
                style={{ borderColor: '#222222', color: '#D1D5DB' }}
              />
            }
          >
            <p className="text-xs leading-relaxed" style={{ color: '#D1D5DB' }}>
              {t.description && t.description !== 'null' ? t.description : <span style={{ color: '#6B7280' }}>Not set</span>}
            </p>
          </EditableCard>

          {/* Exchange */}
          <EditableCard
            title="Exchange"
            hint="Биржа листинга (NASDAQ, MOEX). Одна на тег. Не участвует в keywords; используется в поиске тегов и в finnhub-интеграции (фильтр USA)."
            isEditing={editingField === 'exchange'}
            onEdit={() => handleEdit('exchange')}
            onSave={() => handleSave('exchange')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'exchange'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'exchange'}
            saveError={editingField === 'exchange' ? saveError : null}
            editChildren={
              <input
                type="text"
                value={editValues.exchange || ''}
                onChange={(e) => updateEditValue('exchange', e.target.value.toUpperCase())}
                placeholder="MOEX, NASDAQ, LSE..."
                className="w-full text-xs px-2 py-1 rounded border bg-transparent outline-none focus:border-[#333333]"
                style={{ borderColor: '#222222', color: '#D1D5DB' }}
              />
            }
          >
            <p className="text-xs" style={{ color: '#D1D5DB' }}>
              {t.exchange && t.exchange !== 'null' ? t.exchange : <span style={{ color: '#6B7280' }}>Not set</span>}
            </p>
          </EditableCard>

          {/* MIC */}
          <EditableCard
            title="MIC"
            hint="Код биржи ISO 10383 в формате Finam (MISX, XNGS). Заполняется автоматически при выборе инструмента; можно поправить вручную. Под ним — расшифровка из справочника бирж."
            isEditing={editingField === 'mic'}
            onEdit={() => handleEdit('mic')}
            onSave={() => handleSave('mic')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'mic'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'mic'}
            saveError={editingField === 'mic' ? saveError : null}
            editChildren={
              <div className="space-y-1">
                <input
                  type="text"
                  value={editValues.mic || ''}
                  onChange={(e) => updateEditValue('mic', e.target.value.toUpperCase())}
                  placeholder="e.g. MISX"
                  className="w-full text-sm px-2 py-1 rounded border bg-transparent outline-none focus:border-[#333333]"
                  style={{ borderColor: '#222222', color: '#D1D5DB' }}
                />
                {editValues.mic && !exchangeNames[editValues.mic.toUpperCase()] && (
                  <p className="text-xs text-yellow-500">Код не из справочника бирж Finam — сохранить можно, но запросы могут не сработать.</p>
                )}
              </div>
            }
          >
            <div>
              <div className="flex items-center gap-1.5">
                <p className="text-sm font-semibold" style={{ color: '#60A5FA' }}>
                  {t.mic || <span className="text-xs font-normal" style={{ color: '#6B7280' }}>Not set</span>}
                </p>
                <span className="group relative cursor-help text-gray-500 hover:text-gray-300">
                  <HelpCircle size={13} />
                  <span className="absolute left-4 top-0 z-20 hidden group-hover:block w-72 rounded-lg border border-[#222222] bg-[#111111] p-3 text-xs font-normal leading-relaxed text-gray-300 shadow-xl">
                    Код биржи ISO 10383 (MISX, XNGS). Используется для маркет-запросов; поле Exchange хранит привычный алиас (MOEX) для старых интеграций.
                  </span>
                </span>
              </div>
              {t.mic && exchangeNames[t.mic.toUpperCase()] && (
                <p className="text-xs font-normal" style={{ color: '#6B7280' }}>{exchangeNames[t.mic.toUpperCase()]}</p>
              )}
            </div>
          </EditableCard>

          {/* Sectors */}
          <EditableCard
            title="Sectors"
            hint="Индустрии/сектора тега — их может быть несколько. Первый чипс дублируется в legacy-поле sector для поиска. В keywords не попадают: иначе новости об индустрии матчились бы ко всем тегам этого сектора."
            isEditing={editingField === 'sectors'}
            onEdit={() => handleEdit('sectors')}
            onSave={() => handleSave('sectors')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'sectors'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'sectors'}
            saveError={editingField === 'sectors' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.sectors || t.sectors || []}
                onChange={(v) => updateEditValue('sectors', v)}
                maxItems={10}
                placeholder="Add sector..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {(t.sectors || []).length > 0 ? (
                t.sectors.map((s, i) => (
                  <span key={`${s}-${i}`} className="text-xs px-2 py-0.5 rounded border" style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#D1D5DB' }}>
                    {s}
                  </span>
                ))
              ) : (
                <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>
              )}
            </div>
          </EditableCard>

          {/* Trends */}
          <EditableCard
            title="Trends"
            hint="Тренды/темы, связанные с тегом, — их может быть несколько. Первый чипс дублируется в legacy-поле trend для поиска. В keywords не попадают."
            isEditing={editingField === 'trends'}
            onEdit={() => handleEdit('trends')}
            onSave={() => handleSave('trends')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'trends'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'trends'}
            saveError={editingField === 'trends' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.trends || t.trends || []}
                onChange={(v) => updateEditValue('trends', v)}
                maxItems={10}
                placeholder="Add trend..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {(t.trends || []).length > 0 ? (
                t.trends.map((s, i) => (
                  <span key={`${s}-${i}`} className="text-xs px-2 py-0.5 rounded border" style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#D1D5DB' }}>
                    {s}
                  </span>
                ))
              ) : (
                <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>
              )}
            </div>
          </EditableCard>

          {/* Key Products */}
          <EditableCard
            title="Key Products"
            hint="Ключевые продукты и сервисы (iPhone, СберБанк Онлайн). Попадают в keywords → напрямую влияют на матчинг новостей к тегу."
            isEditing={editingField === 'key_products'}
            onEdit={() => handleEdit('key_products')}
            onSave={() => handleSave('key_products')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'key_products'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'key_products'}
            saveError={editingField === 'key_products' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.key_products || []}
                onChange={(v) => updateEditValue('key_products', v)}
                maxItems={20}
                placeholder="Add product..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {t.key_products.length > 0 ? t.key_products.map(kp => (
                <span key={kp} className="text-xs px-2 py-0.5 rounded border" style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#D1D5DB' }}>
                  {kp}
                </span>
              )) : <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>}
            </div>
          </EditableCard>

          {/* Keywords */}
          <EditableCard
            title="Keywords"
            hint="Слова, по которым новости матчатся к тегу (Layer 1). Пересобираются автоматически из enriched-полей при любом сохранении — ручная правка отключает автосборку до следующего явного изменения."
            isEditing={editingField === 'keywords'}
            onEdit={() => handleEdit('keywords')}
            onSave={() => handleSave('keywords')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'keywords'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'keywords'}
            saveError={editingField === 'keywords' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.keywords || []}
                onChange={(v) => updateEditValue('keywords', v)}
                maxItems={50}
                placeholder="Add keyword..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {t.keywords.map(kw => (
                <span key={kw} className="text-xs px-2 py-0.5 rounded border" style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#D1D5DB' }}>
                  {kw}
                </span>
              ))}
            </div>
          </EditableCard>

          {/* Related Tags */}
          <EditableCard
            title="Related Tags"
            hint="Связанные теги/сущности. Показываются в UI и участвуют в поиске тегов, но НЕ в keywords — иначе чужие новости матчились бы к этому тегу."
            isEditing={editingField === 'related_tags'}
            onEdit={() => handleEdit('related_tags')}
            onSave={() => handleSave('related_tags')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'related_tags'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'related_tags'}
            saveError={editingField === 'related_tags' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.related_tags || []}
                onChange={(v) => updateEditValue('related_tags', v)}
                maxItems={20}
                placeholder="Add related tag..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {t.related_tags.length > 0 ? t.related_tags.map(rt => (
                <span key={rt} className="text-xs px-2 py-0.5 rounded" style={{ backgroundColor: '#1a1a1a', color: '#9CA3AF' }}>
                  {rt}
                </span>
              )) : <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>}
            </div>
          </EditableCard>

          {/* Synonyms RU */}
          <EditableCard
            title="Synonyms (RU)"
            hint="Русские синонимы и транслитерации («Сбер», «эппл»). Попадают в keywords → влияют на матчинг новостей."
            isEditing={editingField === 'synonyms_ru'}
            onEdit={() => handleEdit('synonyms_ru')}
            onSave={() => handleSave('synonyms_ru')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'synonyms_ru'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'synonyms_ru'}
            saveError={editingField === 'synonyms_ru' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.synonyms_ru || []}
                onChange={(v) => updateEditValue('synonyms_ru', v)}
                maxItems={20}
                placeholder="Add Russian synonym..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {t.synonyms_ru && t.synonyms_ru.length > 0 ? t.synonyms_ru.map(s => (
                <span key={s} className="text-xs px-2 py-0.5 rounded border" style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#D1D5DB' }}>
                  {s}
                </span>
              )) : <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>}
            </div>
          </EditableCard>

          {/* Synonyms EN */}
          <EditableCard
            title="Synonyms (EN)"
            hint="Английские синонимы и алиасы. Попадают в keywords → влияют на матчинг новостей."
            isEditing={editingField === 'synonyms_en'}
            onEdit={() => handleEdit('synonyms_en')}
            onSave={() => handleSave('synonyms_en')}
            onCancel={handleCancel}
            isSaving={saveStatus === 'saving' && editingField === 'synonyms_en'}
            saveSuccess={saveStatus === 'success' && lastSavedField === 'synonyms_en'}
            saveError={editingField === 'synonyms_en' ? saveError : null}
            editChildren={
              <TagChipsInput
                value={editValues.synonyms_en || []}
                onChange={(v) => updateEditValue('synonyms_en', v)}
                maxItems={20}
                placeholder="Add English synonym..."
              />
            }
          >
            <div className="flex flex-wrap gap-1.5">
              {t.synonyms_en && t.synonyms_en.length > 0 ? t.synonyms_en.map(s => (
                <span key={s} className="text-xs px-2 py-0.5 rounded border" style={{ backgroundColor: '#111111', borderColor: '#222222', color: '#D1D5DB' }}>
                  {s}
                </span>
              )) : <span className="text-xs" style={{ color: '#6B7280' }}>Not set</span>}
            </div>
          </EditableCard>

          {/* Activity Chart */}
          {data.daily_stats.length > 0 && (
            <div className="rounded-lg border p-4" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
              <div className="flex items-center gap-2 mb-3">
                <FileText size={14} style={{ color: '#9CA3AF' }} />
                <p className="text-xs font-medium" style={{ color: '#9CA3AF' }}>Articles (30 days)</p>
              </div>
              <ActivityChart data={data.daily_stats} />
            </div>
          )}

          {/* Market Timeline */}
          {data.market && (
            <div className="space-y-2">
              <div className="text-xs text-gray-500 flex flex-wrap items-center gap-3">
                <FinamStatusBadge finam={providerStatus?.finam} />
                {assetsStatus?.loaded
                  ? <span>Справочник: {assetsStatus.count.toLocaleString('ru-RU')} инстр., {assetsStatus.loadedAt ? new Date(assetsStatus.loadedAt).toLocaleTimeString('ru-RU') : '—'}</span>
                  : <span className="text-yellow-500">Справочник не загружен</span>}
                {data.market.source === 'auto' && (
                  <span className="text-yellow-500">Биржа определена автоматически: {data.market.mic}{data.market.ambiguous ? ' — уточните' : ''}</span>
                )}
                {data.market.source === 'none' && t.ticker && (
                  <span className="text-red-500">Тикер не найден у Finam</span>
                )}
              </div>
              {data.market.ambiguous && data.market.candidates.length > 0 && (
                <div className="flex flex-wrap gap-2">
                  {data.market.candidates.map((c) => (
                    <button
                      key={c.symbol}
                      onClick={async () => {
                        const payload = {
                          ticker: c.symbol.split('@')[0],
                          symbol: c.symbol,
                          exchange: MIC_TO_ALIAS[c.mic] ?? c.mic,
                          mic: c.mic,
                          isin: null,
                        }
                        try {
                          setSaveStatus('saving')
                          const res = await adminApi.put(`/api/admin/tags/${tagId}`, payload)
                          setData(prev => prev ? { ...prev, tag: { ...prev.tag, ...res.tag }, market: { ...prev.market!, symbol: c.symbol, mic: c.mic, source: 'saved', ambiguous: false, candidates: [] } } : null)
                          setSaveStatus('success')
                          setTimeout(() => setSaveStatus('idle'), 2000)
                        } catch (err: any) {
                          setSaveStatus('error')
                          setSaveError(err.message || 'Save failed')
                        }
                      }}
                      className="text-xs px-2 py-1 rounded border border-[#222222] bg-[#111111] text-gray-300 hover:bg-[#1a1a1a]"
                    >
                      {c.symbol} · {c.name}
                    </button>
                  ))}
                </div>
              )}
              <TagMarketTimeline
                tagId={tagId}
                ticker={t.ticker}
                market={data.market}
                dailyStats={data.daily_stats}
              />
            </div>
          )}

          {/* Recent articles */}
          {data.recent_articles.length > 0 && (
            <div className="rounded-lg border p-4" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
              <div className="flex items-center gap-2 mb-3">
                <FileText size={14} style={{ color: '#9CA3AF' }} />
                <p className="text-xs font-medium" style={{ color: '#9CA3AF' }}>Recent Articles ({data.recent_articles.length})</p>
              </div>
              <div className="space-y-2 max-h-64 overflow-auto">
                {data.recent_articles.map(a => (
                  <div key={a.id} className="flex items-center justify-between py-1.5" style={{ borderBottom: '1px solid #1a1a1a' }}>
                    <div className="flex-1 min-w-0 mr-3">
                      <p className="text-xs truncate" style={{ color: '#FFFFFF' }} title={a.title}>{a.title}</p>
                      <p className="text-xs" style={{ color: '#6B7280' }}>{a.source} · {formatDate(a.published_at)}</p>
                    </div>
                    {a.sentiment_score !== null && (
                      <span className="text-xs font-mono shrink-0" style={{
                        color: a.sentiment_score > 0 ? '#34D399' : a.sentiment_score < 0 ? '#EF4444' : '#9CA3AF'
                      }}>
                        {a.sentiment_score > 0 ? '+' : ''}{a.sentiment_score}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Subscribers */}
          {data.subscribers.length > 0 && (
            <div className="rounded-lg border p-4" style={{ backgroundColor: '#0A0A0A', borderColor: '#222222' }}>
              <div className="flex items-center gap-2 mb-3">
                <Users size={14} style={{ color: '#9CA3AF' }} />
                <p className="text-xs font-medium" style={{ color: '#9CA3AF' }}>Subscribers ({data.subscribers.length})</p>
              </div>
              <div className="space-y-1.5 max-h-48 overflow-auto">
                {data.subscribers.map((s, i) => (
                  <div key={i} className="flex items-center justify-between py-1" style={{ borderBottom: '1px solid #1a1a1a' }}>
                    <span className="text-xs" style={{ color: '#FFFFFF' }}>{s.username || s.email}</span>
                    <span className="text-xs" style={{ color: '#6B7280' }}>{formatDate(s.created_at)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Delete Section */}
          <div className="mt-6 pt-4" style={{ borderTop: '1px solid #EF4444' }}>
            <button
              onClick={() => setShowDeleteConfirm(true)}
              className="flex items-center gap-2 px-4 py-2 rounded transition-colors"
              style={{
                color: '#EF4444',
                border: '1px solid #EF4444',
                background: 'transparent',
              }}
              onMouseEnter={e => { e.currentTarget.style.background = '#EF444411' }}
              onMouseLeave={e => { e.currentTarget.style.background = 'transparent' }}
            >
              <Trash2 size={16} />
              <span className="text-sm">Delete Tag</span>
            </button>
          </div>

        </div>

        {showDeleteConfirm && (
          <DeleteConfirmModal
            tagId={tagId}
            tagName={t.tag_name}
            onClose={() => setShowDeleteConfirm(false)}
            onDeleted={handleDeleted}
          />
        )}

      </div>
    </div>,
    document.body
  )
}
