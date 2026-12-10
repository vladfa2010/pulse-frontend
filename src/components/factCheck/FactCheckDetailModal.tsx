/**
 * PULSE — Модалка детали ad-hoc проверки / проверенной новости
 *
 * Порт модалки из мокапа de3adad: бейджи вердикта (+ «Новость PULSE»),
 * заголовок, ссылка (url), «Проверяемый текст», заметка с замком для своих
 * частных проверок, ResultTabs (Анализ / Источники / Оценка).
 *
 * Данные: полная запись тянется GET /api/fact-check/:id (owner; для новостей
 * из ленты — по id новости). При недоступности endpoint'а показываем то,
 * что уже есть в карточке.
 */

import { useEffect, useState, useRef } from 'react'
import { X, Link2, Lock, ShieldCheck, ShieldAlert, ShieldOff, Trash2, AlertCircle } from 'lucide-react'
import { api, adminApi } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'
import { useToast } from '@/hooks/useToast'
import { ResultTabs } from './ResultTabs'
import ShareFactCheckButton from './ShareFactCheckButton'
import DeleteFactCheckConfirmModal from '@/components/admin/DeleteFactCheckConfirmModal'
import type { FactCheckListItem, FactCheckResultV4 } from '@/types/factCheck'
import { verdictColor, friendlyFactCheckJobError } from '@/lib/factCheckInput'

interface Props {
  item: FactCheckListItem | null
  onClose: () => void
  // Правка-1 к ТЗ-210: после удаления убираем новость из списка «Мои проверки»
  onDeleted?: (newsId: string) => void
}

const VerdictIcon = ({ label }: { label?: string }) => {
  const Icon = label === 'Высокая' ? ShieldCheck : label === 'Критическая' ? ShieldOff : ShieldAlert
  return <Icon size={13} />
}

export function FactCheckDetailModal({ item, onClose, onDeleted }: Props) {
  const { isLoggedIn, user } = useAuth()
  const { toast, toastError } = useToast()
  const isAdmin = user?.isAdmin === true
  const [detail, setDetail] = useState<FactCheckListItem | null>(null)
  const [extractedText, setExtractedText] = useState<string | null>(null)
  const [showDeleteConfirm, setShowDeleteConfirm] = useState(false)
  const [deleteLoading, setDeleteLoading] = useState(false)
  const [notFound, setNotFound] = useState(false)
  const overlayRef = useRef<HTMLDivElement>(null)

  // При смене карточки сбрасываем и подгружаем полную запись
  useEffect(() => {
    setDetail(item)
    setExtractedText(item?.extracted_text ?? null)
    setNotFound(false)
    if (!item) return

    let cancelled = false
    api
      .get(`/fact-check/${encodeURIComponent(item.id)}`)
      .then((data) => {
        if (cancelled || !data) return
        // ТЗ-245: перенимаем kind с сервера — заглушка карточки могла быть request
        setDetail((prev) =>
          prev ? { ...prev, ...data, kind: data.kind ?? prev.kind, result: data.result || prev.result } : prev
        )
        if (typeof data.extracted_text === 'string' && data.extracted_text) {
          setExtractedText(data.extracted_text)
        }
      })
      .catch((err) => {
        if (cancelled) return
        // ТЗ-245: 404 — показываем «не найдено», а не заглушку «ещё выполняется»
        if (err?.status === 404) {
          setNotFound(true)
          return
        }
        // 403 у чужих частных / сетевые ошибки — показываем то, что есть в карточке
      })
    return () => {
      cancelled = true
    }
  }, [item])

  useEffect(() => {
    if (!item) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [item, onClose])

  if (!item) return null

  // ТЗ-245/ТЗ-269: экран «не найдена» — только если показывать нечего;
  // при наличии результата в карточке (устаревший deeplink) рендерим его.
  if (notFound && !item?.result) {
    return (
      <div
        ref={overlayRef}
        onClick={e => {
          if (e.target === overlayRef.current) onClose()
        }}
        className="fixed inset-0 z-[100] flex items-center justify-center px-4"
        style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }}
      >
        <div
          className="w-full max-w-[420px] rounded-[20px] p-6 relative text-center"
          style={{ background: '#0E0E0E', border: '1px solid #222' }}
        >
          <p className="text-sm mb-4" style={{ color: '#9CA3AF' }}>
            Проверка не найдена или ссылка устарела
          </p>
          <button
            onClick={onClose}
            className="px-4 py-2 rounded-full text-sm font-semibold"
            style={{ background: '#00D4FF', color: '#060606' }}
          >
            Закрыть
          </button>
        </div>
      </div>
    )
  }

  if (!detail) return null

  const result: FactCheckResultV4 | null = detail.result || item.result || null
  const label = result?.assessment?.credibility_label
  const score = result?.assessment?.credibility_score
  const color = verdictColor(label, score)
  const url = detail.url
  const inputRaw = (detail as any).input_raw as string | undefined
  const link = url || (detail.input_type === 'url' ? inputRaw : undefined)

  // Правка-1 к ТЗ-210: удаление результата новости (копия поведения FactCheckSection)
  const handleDeleteConfirm = async () => {
    setDeleteLoading(true)
    try {
      await adminApi.delete(`/api/admin/news/${detail.id}/fact-check`)
      setShowDeleteConfirm(false)
      onDeleted?.(detail.id)
      onClose()
      toast('Фактчек удалён')
    } catch (err: any) {
      if (err.status === 404) {
        setShowDeleteConfirm(false)
        onDeleted?.(detail.id)
        onClose()
        toast('У новости нет фактчека')
      } else {
        toastError(err?.message || 'Не удалось удалить фактчек')
      }
    } finally {
      setDeleteLoading(false)
    }
  }

  return (
    <div
      ref={overlayRef}
      onClick={e => {
        if (e.target === overlayRef.current) onClose()
      }}
      className="fixed inset-0 z-[100] flex items-center justify-center px-4"
      style={{ background: 'rgba(0,0,0,0.72)', backdropFilter: 'blur(6px)', WebkitBackdropFilter: 'blur(6px)' }}
    >
      <div
        className="w-full max-w-[720px] max-h-[85vh] overflow-y-auto rounded-[20px] p-6 relative"
        style={{ background: '#0E0E0E', border: '1px solid #222' }}
      >
        {/* Шапка */}
        <div className="flex items-start justify-between gap-4 mb-4">
          <div className="flex-1 min-w-0">
            <div className="flex items-center gap-2 mb-1.5 flex-wrap">
              {result?.assessment && (
                <span
                  className="flex items-center gap-1.5 text-xs font-semibold px-2.5 py-1 rounded-full"
                  style={{ color, background: `${color}1F` }}
                >
                  <VerdictIcon label={label} />
                  {label} · {score}/100
                </span>
              )}
              {detail.kind === 'news' && (
                <span
                  className="text-xs px-2.5 py-1 rounded-full font-normal"
                  style={{ color: '#6B7280', background: 'rgba(255,255,255,0.06)' }}
                >
                  Новость PULSE
                </span>
              )}
            </div>
            <h3 className="text-lg font-semibold leading-snug" style={{ color: '#FFFFFF' }}>
              {detail.title}
            </h3>
            {link && /^https?:\/\//.test(link) && (
              <a
                href={link}
                target="_blank"
                rel="noopener noreferrer"
                className="flex items-center gap-1 text-xs mt-1 hover:opacity-80"
                style={{ color: '#60A5FA' }}
              >
                <Link2 size={12} />
                <span className="truncate">{link}</span>
              </a>
            )}
          </div>
          <div className="flex items-center gap-2 shrink-0">
            {/* Правка-1 к ТЗ-210: удаление результата — только админ, только новости
                PULSE с валидным результатом (частные проверки не рендерим) */}
            {isAdmin && detail.kind === 'news' && result && !result.error && (
              <button
                onClick={() => setShowDeleteConfirm(true)}
                className="flex p-1 transition-colors shrink-0"
                style={{ color: '#6B7280' }}
                onMouseEnter={e => (e.currentTarget.style.color = '#EF4444')}
                onMouseLeave={e => (e.currentTarget.style.color = '#6B7280')}
                aria-label="Удалить фактчек"
              >
                <Trash2 size={18} />
              </button>
            )}
            {/* ТЗ-211: шеринг — только новости PULSE с валидным результатом, у частных проверок не рендерим */}
            {detail.kind === 'news' && result && !result.error && isLoggedIn && (
              <ShareFactCheckButton newsId={detail.id} variant="icon" />
            )}
            <button
              onClick={onClose}
              className="flex p-1 transition-colors shrink-0"
              style={{ color: '#6B7280' }}
              onMouseEnter={e => (e.currentTarget.style.color = '#FFFFFF')}
              onMouseLeave={e => (e.currentTarget.style.color = '#6B7280')}
              aria-label="Закрыть"
            >
              <X size={20} />
            </button>
          </div>
        </div>

        {/* Проверяемый текст */}
        {(extractedText || detail.snippet) && (
          <details
            className="mb-4 rounded-xl px-4 py-3"
            style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)' }}
          >
            <summary className="text-xs cursor-pointer select-none" style={{ color: '#6B7280' }}>
              Проверяемый текст
            </summary>
            <p
              className="text-sm mt-2 whitespace-pre-wrap leading-relaxed"
              style={{ color: '#9CA3AF' }}
            >
              {extractedText || detail.snippet}
            </p>
          </details>
        )}

        {/* Частная проверка — заметка с замком (свои ad-hoc; v1 все частные) */}
        {detail.kind === 'request' && (
          <div
            className="flex items-center gap-2 text-xs px-3 py-2 rounded-lg mb-2"
            style={{ background: 'rgba(255,255,255,0.03)', border: '1px solid rgba(255,255,255,0.06)', color: '#6B7280' }}
          >
            <Lock size={13} />
            Частная проверка — видна только вам
          </div>
        )}

        {/* Результат / состояние выполнения / диагноз провала (ТЗ-269) */}
        {result ? (
          <ResultTabs result={result} />
        ) : detail.status === 'queued' || detail.status === 'in_progress' ? (
          <p className="text-sm py-4" style={{ color: '#6B7280' }}>
            Проверка ещё выполняется — результат появится в «Моих проверках».
          </p>
        ) : detail.status === 'failed' || detail.error_message ? (
          <div
            className="rounded-xl p-4 mb-2"
            style={{ background: 'rgba(239,68,68,0.06)', border: '1px solid rgba(239,68,68,0.18)' }}
          >
            <div className="flex items-center gap-2 mb-1.5">
              <AlertCircle size={15} style={{ color: '#EF4444' }} />
              <p className="text-sm font-semibold" style={{ color: '#F87171' }}>
                Проверка не удалась
              </p>
            </div>
            <p className="text-[13px] leading-relaxed" style={{ color: '#9CA3AF' }}>
              {friendlyFactCheckJobError(detail.error_message)}
            </p>
            {detail.error_message &&
              friendlyFactCheckJobError(detail.error_message) !== detail.error_message.trim() && (
                <details className="mt-2">
                  <summary className="text-[11px] cursor-pointer select-none" style={{ color: '#6B7280' }}>
                    Технические детали
                  </summary>
                  <p className="text-[11px] mt-1 break-words" style={{ color: '#6B7280' }}>
                    {detail.error_message.slice(0, 500)}
                  </p>
                </details>
              )}
          </div>
        ) : (
          <p className="text-sm py-4" style={{ color: '#6B7280' }}>
            Результат недоступен.
          </p>
        )}
      </div>

      {/* Правка-1 к ТЗ-210: подтверждение удаления (z-[110] — над этой модалкой) */}
      {showDeleteConfirm && (
        <DeleteFactCheckConfirmModal
          onConfirm={handleDeleteConfirm}
          onCancel={() => setShowDeleteConfirm(false)}
          isLoading={deleteLoading}
          error={null}
        />
      )}
    </div>
  )
}
