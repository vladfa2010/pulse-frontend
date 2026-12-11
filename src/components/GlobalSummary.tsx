import { useState, useEffect, useCallback, useRef } from 'react'
import { motion, AnimatePresence } from 'framer-motion'
import { RefreshCw, FileText, Sparkles } from 'lucide-react'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'

/* =============================================================================
   GlobalSummary — AI саммари всей новостной ленты за последние 6 часов
   =============================================================================
   Режимы:
   - обычный (авторизованный): /user/summary-global, кнопка «Обновить», ошибки видны;
   - isPublic (гостевая главная): /public/summary-global, только свежий кэш,
     без кнопки обновления; 404/ошибка → блок молча скрыт (как PublicInfoVolume). */

interface SummaryData {
  summary: string
  cached: boolean
  generated_at: string
  articles_count: number
}

export default function GlobalSummary({ isPublic = false, onVisibilityChange }: {
  isPublic?: boolean
  /** ТЗ-198: сообщает родителю, реально ли блок виден (чтобы виджет «Неделя сверху»
   *  не дублировал ту же AI-строку у гостя) */
  onVisibilityChange?: (visible: boolean) => void
}) {
  const { isLoggedIn } = useAuth()
  const [data, setData] = useState<SummaryData | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [hidden, setHidden] = useState(false)
  // Реф на data для проверки в catch без добавления data в deps fetchSummary
  // (иначе пересоздание колбэка на каждый setData уводило бы эффект в цикл)
  const dataRef = useRef<SummaryData | null>(null)
  dataRef.current = data

  const fetchSummary = useCallback(async (refresh = false) => {
    if (isPublic ? isLoggedIn : !isLoggedIn) return
    setLoading(true)
    setError('')
    try {
      const params = !isPublic && refresh ? '?refresh=1' : ''
      const url = isPublic ? '/public/summary-global' : `/user/summary-global${params}`
      const result = await api.get(url)
      setData(result)
    } catch (err: any) {
      if (isPublic) {
        // Гостям блок скрываем молча — свежего кэша нет или сервер недоступен.
        // ТЗ-266 (минор ревью): только без показанного контента — ошибка
        // рефетча не должна прятать блок при живом кэше (дух критерия 8)
        if (!dataRef.current) setHidden(true)
      } else if (err?.status === 429) {
        setError('Обновить обзор можно раз в 5 минут')
      } else {
        setError('Не удалось загрузить обзор рынка')
      }
      console.error('[GlobalSummary]', err)
    } finally {
      setLoading(false)
    }
  }, [isLoggedIn, isPublic])

  useEffect(() => {
    if (isPublic ? !isLoggedIn : isLoggedIn) fetchSummary()
  }, [isLoggedIn, isPublic, fetchSummary])

  const visible = Boolean((isPublic ? !isLoggedIn : isLoggedIn) && !hidden && data)
  useEffect(() => {
    onVisibilityChange?.(visible)
  }, [visible, onVisibilityChange])

  if (isPublic ? isLoggedIn || hidden : !isLoggedIn) return null

  return (
    <section className={`${isPublic ? 'px-6' : 'px-6 md:px-12'} pb-10 max-w-[1200px] mx-auto`}>
      <motion.div
        initial={{ opacity: 0, y: 24 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.6, ease: [0.16, 1, 0.3, 1] }}
      >
        {/* ── Header ── */}
        <div className="flex items-center justify-between mb-4">
          <div className="flex items-center gap-3">
            <div
              className="w-8 h-8 rounded-lg flex items-center justify-center"
              style={{
                background: 'linear-gradient(135deg, rgba(0, 212, 255, 0.15), rgba(52, 211, 153, 0.1))',
                border: '1px solid rgba(0, 212, 255, 0.2)',
              }}
            >
              <Sparkles size={16} style={{ color: '#00D4FF' }} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white tracking-tight">
                Пульс рынка
              </h2>
              <p className="text-xs text-[#6B7280]">
                {data?.generated_at
                  ? `Обновлено ${new Date(data.generated_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}`
                  : 'AI-аналитика всей ленты'}
              </p>
            </div>
          </div>

          {!isPublic && (
            <button
              onClick={() => fetchSummary(true)}
              disabled={loading}
              className="flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-medium transition-all duration-200 hover:brightness-110 disabled:opacity-40"
              style={{
                background: 'rgba(0, 212, 255, 0.08)',
                border: '1px solid rgba(0, 212, 255, 0.15)',
                color: '#00D4FF',
              }}
            >
              <RefreshCw size={14} className={loading ? 'animate-spin' : ''} />
              Обновить
            </button>
          )}
        </div>

        {/* ── Card ── */}
        <div
          className="rounded-2xl p-6 md:p-8 relative overflow-hidden"
          style={{
            background: 'rgba(255, 255, 255, 0.02)',
            backdropFilter: 'blur(12px) saturate(180%)',
            WebkitBackdropFilter: 'blur(12px) saturate(180%)',
            border: '1px solid rgba(255, 255, 255, 0.06)',
          }}
        >
          {/* Subtle gradient glow */}
          <div
            className="absolute -top-20 -right-20 w-40 h-40 rounded-full opacity-20 pointer-events-none"
            style={{
              background: 'radial-gradient(circle, rgba(0, 212, 255, 0.3), transparent)',
            }}
          />

          <AnimatePresence mode="wait">
            {loading && !data ? (
              <motion.div
                key="loading"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="space-y-3"
              >
                <SkeletonLine width="100%" />
                <SkeletonLine width="92%" />
                <SkeletonLine width="85%" />
                <SkeletonLine width="60%" />
              </motion.div>
            ) : error && !data ? (
              <motion.div
                key="error"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="flex items-center gap-3 text-[#EF4444] text-sm"
              >
                <FileText size={18} />
                {error}
              </motion.div>
            ) : data?.summary ? (
              <motion.div
                key="content"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.4 }}
              >
                <p className="text-[#D1D5DB] text-[15px] leading-[1.75] whitespace-pre-wrap">
                  {data.summary}
                </p>
                {/* ТЗ-266 stale-while-revalidate: при живом data повторный запрос
                    не прячет контент — только индикаторы (D1/D2/D3) */}
                {!isPublic && loading && (
                  <p className="text-xs text-[#6B7280] mt-3 flex items-center gap-1.5">
                    <RefreshCw size={11} className="animate-spin" style={{ color: '#00D4FF' }} />
                    Обновляем…
                  </p>
                )}
                {!isPublic && error && (
                  <p className="text-xs mt-3" style={{ color: '#EF4444' }}>{error}</p>
                )}
                {data.articles_count > 0 && (
                  <p className="text-xs text-[#4B5563] mt-4">
                    Основано на {data.articles_count} новостях за последние 6 часов. Сгенерировано ИИ. Не ИИС.
                  </p>
                )}
              </motion.div>
            ) : (
              <motion.div
                key="empty"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                className="text-sm text-[#6B7280]"
              >
                Пока нет данных для обзора. Попробуйте обновить позже.
              </motion.div>
            )}
          </AnimatePresence>
        </div>
      </motion.div>
    </section>
  )
}

/* ── Skeleton loader ── */
function SkeletonLine({ width }: { width: string }) {
  return (
    <div
      className="h-4 rounded animate-pulse"
      style={{
        width,
        backgroundColor: 'rgba(255, 255, 255, 0.06)',
      }}
    />
  )
}
