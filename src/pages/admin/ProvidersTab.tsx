/**
 * Админ-таба «Провайдеры» — выбор LLM-провайдера и статус голосовых (ТЗ-217).
 *
 * Источники (adminMiddleware):
 *   GET /api/admin/llm/providers           — список LLM + voice провайдеров
 *   PUT /api/admin/llm/providers/active    — смена активного LLM
 *   PUT /api/admin/llm/factcheck-deepseek-search — тумблер deepseek в фактчеке
 *   POST /api/admin/llm/test               — проверка соединения
 */
import { useCallback, useEffect, useState } from 'react'
import { CheckCircle, XCircle, Loader2, Zap } from 'lucide-react'
import { adminApi } from '@/lib/api'
import { useToast } from '@/hooks/useToast'

const C = {
  bg: '#111111',
  bgCard: '#0E0E0E',
  border: '#222222',
  text: '#E5E7EB',
  muted: '#6B7280',
  accent: '#00D4FF',
  green: '#34D399',
  red: '#EF4444',
  amber: '#FBBF24',
}

interface LlmProvider {
  id: string
  label: string
  keyConfigured: boolean
  models: string[]
  defaultModel: string
  hasSearch: boolean
  pricing: { inputUsdPerM: number; outputUsdPerM: number; searchUsdPerCall: number }
}

interface VoiceProvider {
  id: string
  label: string
  keyConfigured: boolean
  ttsModel: string
  chatModel: string | null
  hasChat: boolean
}

interface ProvidersData {
  llm: {
    active: string
    factcheckDeepSeekSearch: boolean
    providers: LlmProvider[]
  }
  radio: {
    active: string
    selectable: boolean
    providers: VoiceProvider[]
  }
}

interface TestResult {
  available: boolean
  provider?: string
  model?: string
  response?: string
  error?: string
}

export default function ProvidersTab() {
  const { toast } = useToast()
  const [data, setData] = useState<ProvidersData | null>(null)
  const [loading, setLoading] = useState(true)
  const [switching, setSwitching] = useState<string | null>(null)
  const [testing, setTesting] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({})

  const load = useCallback(async () => {
    try {
      const res = await adminApi.get('/api/admin/llm/providers')
      setData(res as ProvidersData)
    } catch (err: any) {
      toast(`Ошибка загрузки провайдеров: ${err.message}`)
    } finally {
      setLoading(false)
    }
  }, [toast])

  useEffect(() => { load() }, [load])

  const switchProvider = async (id: string) => {
    setSwitching(id)
    try {
      await adminApi.put('/api/admin/llm/providers/active', { provider: id })
      toast(`Активный провайдер: ${id}`)
      await load()
    } catch (err: any) {
      toast(`Ошибка переключения: ${err.message}`)
    } finally {
      setSwitching(null)
    }
  }

  const toggleDeepseekSearch = async (enabled: boolean) => {
    try {
      await adminApi.put('/api/admin/llm/factcheck-deepseek-search', { enabled })
      toast(`DeepSeek-поиск в фактчеке: ${enabled ? 'вкл' : 'выкл'}`)
      await load()
    } catch (err: any) {
      toast(`Ошибка: ${err.message}`)
    }
  }

  const testProvider = async (id: string) => {
    setTesting(id)
    try {
      const res = await adminApi.post('/api/admin/llm/test', { provider: id }) as TestResult
      setTestResults((prev) => ({ ...prev, [id]: res }))
    } catch (err: any) {
      setTestResults((prev) => ({ ...prev, [id]: { available: false, error: err.message } }))
    } finally {
      setTesting(null)
    }
  }

  if (loading) {
    return <div style={{ color: C.muted, padding: 24 }}>Загрузка…</div>
  }
  if (!data) {
    return <div style={{ color: C.red, padding: 24 }}>Не удалось загрузить данные</div>
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 24 }}>
      {/* ─── LLM-секция ─── */}
      <section>
        <h3 style={{ color: C.text, fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
          LLM-провайдеры
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 12 }}>
          {data.llm.providers.map((p) => {
            const isActive = data.llm.active === p.id
            const test = testResults[p.id]
            return (
              <div
                key={p.id}
                style={{
                  background: C.bgCard,
                  border: `1px solid ${isActive ? C.accent : C.border}`,
                  borderRadius: 12,
                  padding: 16,
                  position: 'relative',
                }}
              >
                {isActive && (
                  <span style={{
                    position: 'absolute', top: 8, right: 8,
                    fontSize: 10, fontWeight: 600, color: C.accent,
                    background: 'rgba(0,212,255,.1)', borderRadius: 999,
                    padding: '2px 8px', textTransform: 'uppercase', letterSpacing: '0.07em',
                  }}>
                    Активен
                  </span>
                )}
                <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                  <span style={{ fontSize: 15, fontWeight: 600, color: C.text }}>{p.label}</span>
                  {p.keyConfigured
                    ? <CheckCircle size={14} color={C.green} />
                    : <XCircle size={14} color={C.red} />}
                </div>
                <div style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>
                  Модель: {p.defaultModel}
                </div>
                <div style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>
                  Поиск: {p.hasSearch ? 'да' : 'нет'}
                </div>
                <div style={{ fontSize: 11, color: C.muted, marginBottom: 12 }}>
                  ${p.pricing.inputUsdPerM}/M in · ${p.pricing.outputUsdPerM}/M out · ${p.pricing.searchUsdPerCall}/search
                </div>

                {/* Результат теста */}
                {test && (
                  <div style={{
                    fontSize: 12, marginBottom: 8, padding: '6px 8px', borderRadius: 6,
                    background: test.available ? 'rgba(52,211,153,.1)' : 'rgba(239,68,68,.1)',
                    color: test.available ? C.green : C.red,
                  }}>
                    {test.available
                      ? `✓ ${test.model}: ${test.response}`
                      : `✗ ${test.error}`}
                  </div>
                )}

                <div style={{ display: 'flex', gap: 8 }}>
                  {!isActive && (
                    <button
                      onClick={() => switchProvider(p.id)}
                      disabled={switching === p.id || !p.keyConfigured}
                      style={{
                        flex: 1, height: 32, borderRadius: 8, border: 'none',
                        background: p.keyConfigured ? C.accent : C.border,
                        color: p.keyConfigured ? '#060606' : C.muted,
                        fontSize: 12, fontWeight: 600, cursor: p.keyConfigured ? 'pointer' : 'not-allowed',
                        display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4,
                      }}
                    >
                      {switching === p.id ? <Loader2 size={12} className="spin" /> : <Zap size={12} />}
                      Сделать активным
                    </button>
                  )}
                  <button
                    onClick={() => testProvider(p.id)}
                    disabled={testing === p.id || !p.keyConfigured}
                    style={{
                      height: 32, padding: '0 12px', borderRadius: 8,
                      border: `1px solid ${C.border}`, background: 'transparent',
                      color: C.text, fontSize: 12, cursor: p.keyConfigured ? 'pointer' : 'not-allowed',
                      opacity: p.keyConfigured ? 1 : 0.5,
                      display: 'flex', alignItems: 'center', gap: 4,
                    }}
                  >
                    {testing === p.id ? <Loader2 size={12} className="spin" /> : null}
                    Проверить
                  </button>
                </div>
              </div>
            )
          })}
        </div>

        {/* Тумблер deepseek в фактчеке */}
        <div style={{
          marginTop: 16, padding: 12, background: C.bgCard, border: `1px solid ${C.border}`,
          borderRadius: 10, display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        }}>
          <div>
            <div style={{ fontSize: 13, fontWeight: 600, color: C.text }}>DeepSeek-поиск в фактчеке</div>
            <div style={{ fontSize: 11, color: C.muted, marginTop: 2 }}>
              Выкл. по умолчанию; включать после A/B сравнения качества
            </div>
          </div>
          <button
            onClick={() => toggleDeepseekSearch(!data.llm.factcheckDeepSeekSearch)}
            style={{
              width: 44, height: 24, borderRadius: 12, border: 'none', cursor: 'pointer',
              background: data.llm.factcheckDeepSeekSearch ? C.accent : C.border,
              position: 'relative', transition: 'background .2s',
            }}
          >
            <span style={{
              position: 'absolute', top: 2, left: data.llm.factcheckDeepSeekSearch ? 22 : 2,
              width: 20, height: 20, borderRadius: '50%', background: '#fff',
              transition: 'left .2s',
            }} />
          </button>
        </div>
      </section>

      {/* ─── Радио (голос) секция ─── */}
      <section>
        <h3 style={{ color: C.text, fontSize: 16, fontWeight: 600, marginBottom: 12 }}>
          Радио (голос)
        </h3>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(320px, 1fr))', gap: 12 }}>
          {data.radio.providers.map((p) => (
            <div
              key={p.id}
              style={{
                background: C.bgCard,
                border: `1px solid ${C.border}`,
                borderRadius: 12,
                padding: 16,
              }}
            >
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 8 }}>
                <span style={{ fontSize: 15, fontWeight: 600, color: C.text }}>{p.label}</span>
                {p.keyConfigured
                  ? <CheckCircle size={14} color={C.green} />
                  : <XCircle size={14} color={C.red} />}
              </div>
              <div style={{ fontSize: 12, color: C.muted, marginBottom: 4 }}>
                TTS-модель: {p.ttsModel}
              </div>
              <div style={{ fontSize: 12, color: C.muted }}>
                Чат подкаста: {p.hasChat ? p.chatModel : 'нет'}
              </div>
              {!data.radio.selectable && (
                <div style={{ fontSize: 11, color: C.amber, marginTop: 8 }}>
                  Единственный голосовой провайдер — выбор недоступен
                </div>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  )
}
