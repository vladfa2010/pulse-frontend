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
import { CheckCircle, XCircle, Loader2, Zap, ChevronDown, ChevronRight, Copy, FileText } from 'lucide-react'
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

// ТЗ-253: каталог методов
interface LlmMethod {
  id: string
  task: string
  title: string
  contour: 'content' | 'factcheck' | 'admin'
  file: string
  params: { temperature?: number | string; maxTokens: string; timeoutMs: number; retry: string }
  promptKind: 'template' | 'dynamic' | 'none'
  prompt: string
}

export default function ProvidersTab() {
  const { toast } = useToast()
  const [data, setData] = useState<ProvidersData | null>(null)
  const [loading, setLoading] = useState(true)
  const [switching, setSwitching] = useState<string | null>(null)
  const [testing, setTesting] = useState<string | null>(null)
  const [testResults, setTestResults] = useState<Record<string, TestResult>>({})
  // ТЗ-253: каталог методов
  const [methods, setMethods] = useState<LlmMethod[]>([])
  const [methodsLoading, setMethodsLoading] = useState(true)
  const [expandedMethod, setExpandedMethod] = useState<string | null>(null)
  const [expandedContour, setExpandedContour] = useState<Record<string, boolean>>({ content: true, factcheck: true, admin: true })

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

  // ТЗ-253: загрузка каталога методов
  useEffect(() => {
    adminApi.get('/api/admin/llm/methods')
      .then((res: any) => setMethods(res.methods || []))
      .catch((err: any) => toast(`Ошибка загрузки методов: ${err.message}`))
      .finally(() => setMethodsLoading(false))
  }, [toast])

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

      {/* ─── ТЗ-253: Методы и промпты ─── */}
      <section>
        <h3 style={{ color: C.text, fontSize: 16, fontWeight: 600, marginBottom: 12, display: 'flex', alignItems: 'center', gap: 8 }}>
          <FileText size={16} />
          Методы и промпты
          <span style={{ fontSize: 12, color: C.muted, fontWeight: 400 }}>({methods.length})</span>
        </h3>
        {methodsLoading ? (
          <div style={{ color: C.muted, padding: 12 }}>Загрузка методов…</div>
        ) : (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
            {(['content', 'factcheck', 'admin'] as const).map((contour) => {
              const contourMethods = methods.filter((m) => m.contour === contour)
              if (contourMethods.length === 0) return null
              const contourLabel = contour === 'content' ? 'Контент-контур' : contour === 'factcheck' ? 'Фактчек-контур' : 'Админ'
              const isOpen = expandedContour[contour]
              return (
                <div key={contour} style={{ background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 10, overflow: 'hidden' }}>
                  <button
                    onClick={() => setExpandedContour((prev) => ({ ...prev, [contour]: !prev[contour] }))}
                    style={{
                      width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '10px 14px',
                      background: 'transparent', border: 'none', cursor: 'pointer', color: C.text,
                      fontSize: 13, fontWeight: 600, textAlign: 'left',
                    }}
                  >
                    {isOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    {contourLabel}
                    <span style={{ fontSize: 11, color: C.muted, fontWeight: 400 }}>({contourMethods.length})</span>
                  </button>
                  {isOpen && (
                    <div style={{ borderTop: `1px solid ${C.border}` }}>
                      {contourMethods.map((m) => (
                        <div key={m.id} style={{ borderBottom: `1px solid ${C.border}` }}>
                          <button
                            onClick={() => setExpandedMethod(expandedMethod === m.id ? null : m.id)}
                            style={{
                              width: '100%', display: 'flex', alignItems: 'center', gap: 8, padding: '8px 14px',
                              background: 'transparent', border: 'none', cursor: 'pointer', color: C.text,
                              fontSize: 12, textAlign: 'left',
                            }}
                          >
                            {expandedMethod === m.id ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                            <span style={{ fontWeight: 600, color: C.accent, minWidth: 32 }}>{m.id}</span>
                            <span style={{ flex: 1 }}>{m.title}</span>
                            <span style={{ fontSize: 10, color: C.muted, display: 'flex', gap: 6 }}>
                              {m.params.temperature !== undefined && m.params.temperature !== 'default' && (
                                <span>temp {m.params.temperature}</span>
                              )}
                              <span>max {m.params.maxTokens}</span>
                              <span>{m.params.timeoutMs / 1000}с</span>
                              {m.params.retry !== 'нет' && <span>retry {m.params.retry}</span>}
                            </span>
                          </button>
                          {expandedMethod === m.id && (
                            <div style={{ padding: '0 14px 12px' }}>
                              <div style={{ fontSize: 10, color: C.muted, marginBottom: 6 }}>{m.file}</div>
                              {m.promptKind === 'none' ? (
                                <div style={{ fontSize: 12, color: C.amber, padding: 8, background: 'rgba(251,191,36,.08)', borderRadius: 6 }}>
                                  промпт отсутствует (не LLM-текст)
                                </div>
                              ) : (
                                <>
                                  {m.promptKind === 'dynamic' && (
                                    <div style={{ fontSize: 10, color: C.amber, marginBottom: 4 }}>динамический</div>
                                  )}
                                  <div style={{ position: 'relative' }}>
                                    <pre style={{
                                      fontSize: 11, lineHeight: 1.5, color: C.text, background: '#0a0a0a',
                                      border: `1px solid ${C.border}`, borderRadius: 8, padding: 12,
                                      maxHeight: 300, overflow: 'auto', whiteSpace: 'pre-wrap', wordBreak: 'break-word',
                                      fontFamily: 'monospace', margin: 0,
                                    }}>
                                      {m.prompt}
                                    </pre>
                                    <button
                                      onClick={() => {
                                        navigator.clipboard?.writeText(m.prompt).catch(() => {})
                                        toast('Промпт скопирован')
                                      }}
                                      style={{
                                        position: 'absolute', top: 8, right: 8, padding: '4px 8px',
                                        background: C.bgCard, border: `1px solid ${C.border}`, borderRadius: 6,
                                        color: C.muted, fontSize: 10, cursor: 'pointer', display: 'flex', alignItems: 'center', gap: 4,
                                      }}
                                    >
                                      <Copy size={10} /> Копировать
                                    </button>
                                  </div>
                                </>
                              )}
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )
            })}
          </div>
        )}
      </section>
    </div>
  )
}
