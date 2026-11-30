import { createContext, useContext, useCallback, useMemo, useState, useEffect } from 'react'
import { createPortal } from 'react-dom'
import { X, Trash2, Check, AlertTriangle } from 'lucide-react'

export type ToastType = 'info' | 'error' | 'success'

/** ТЗ-240: rich-вариант тоста (иконка, заголовок+подпись, action, полоса таймера).
 *  Простые вызовы push('текст', type) работают как раньше. */
export interface RichToastInput {
  title: string
  subtitle?: string
  iconKind?: 'trash' | 'check' | 'alert'
  actionLabel?: string
  onAction?: () => void
  /** мс; по умолчанию 3500 как у простого тоста */
  duration?: number
  /** полоса-таймер у нижней кромки, сгорает 100%→0 за duration */
  timerBar?: boolean
  type?: ToastType
}

export interface ToastMessage {
  id: string
  message: string
  type: ToastType
  title?: string
  subtitle?: string
  iconKind?: 'trash' | 'check' | 'alert'
  actionLabel?: string
  onAction?: () => void
  duration?: number
  timerBar?: boolean
}

interface ToastCtx {
  push(message: string | RichToastInput, type?: ToastType): string
  pushError(message: string): void
  remove(id: string): void
}

const ToastContext = createContext<ToastCtx | null>(null)

let toastId = 0

export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [toasts, setToasts] = useState<ToastMessage[]>([])

  const remove = useCallback((id: string) => {
    setToasts(prev => prev.filter(t => t.id !== id))
  }, [])

  const push = useCallback((input: string | RichToastInput, type: ToastType = 'info'): string => {
    const id = `${++toastId}-${Date.now()}`
    if (typeof input === 'string') {
      setToasts(prev => [...prev, { id, message: input, type }])
    } else {
      setToasts(prev => [...prev, {
        id,
        message: input.title,
        type: input.type ?? type,
        title: input.title,
        subtitle: input.subtitle,
        iconKind: input.iconKind,
        actionLabel: input.actionLabel,
        onAction: input.onAction,
        duration: input.duration,
        timerBar: input.timerBar,
      }])
    }
    return id
  }, [])

  const pushError = useCallback((message: string) => { push(message, 'error') }, [push])

  // ТЗ-167: мемоизация значения контекста — без неё каждый рендер провайдера
  // (показ/исчезновение тоста) давал новый объект контекста → useToast
  // пересоздавал toast/toastError → эффекты с этими зависимостями
  // перезапускались по всему приложению (затирали формы данными из БД).
  const value = useMemo(() => ({ push, pushError, remove }), [push, pushError, remove])

  return (
    <ToastContext.Provider value={value}>
      {children}
      {createPortal(<ToastStack toasts={toasts} onRemove={remove} />, document.body)}
    </ToastContext.Provider>
  )
}

export function useToast() {
  const ctx = useContext(ToastContext)
  if (!ctx) throw new Error('useToast must be inside ToastProvider')
  return ctx
}

function ToastStack({ toasts, onRemove }: { toasts: ToastMessage[]; onRemove: (id: string) => void }) {
  return (
    <div
      className="fixed bottom-6 right-6 z-[500] flex flex-col gap-3"
      aria-live="polite"
    >
      {toasts.map(t => (
        <ToastItem key={t.id} toast={t} onRemove={onRemove} />
      ))}
    </div>
  )
}

function ToastItem({ toast, onRemove }: { toast: ToastMessage; onRemove: (id: string) => void }) {
  const [exiting, setExiting] = useState(false)
  const duration = toast.duration ?? 3500

  useEffect(() => {
    const timer = setTimeout(() => setExiting(true), duration - 300)
    const cleanup = setTimeout(() => onRemove(toast.id), duration)
    return () => {
      clearTimeout(timer)
      clearTimeout(cleanup)
    }
  }, [toast.id, onRemove, duration])

  const fade = {
    opacity: exiting ? 0 : 1,
    transform: exiting ? 'translateY(8px)' : 'translateY(0)',
    transition: 'opacity 0.3s ease, transform 0.3s ease',
  } as const

  // ТЗ-240 §2.0–2.2: rich-вариант — иконка-круг, заголовок+подпись, action, полоса таймера
  if (toast.title) {
    const iconBg = toast.iconKind === 'trash'
      ? 'rgba(239,68,68,.14)'
      : toast.iconKind === 'check'
        ? '#00D4FF'
        : toast.iconKind === 'alert'
          ? '#EF4444'
          : 'rgba(0,212,255,.14)'
    const iconColor = toast.iconKind === 'trash'
      ? '#EF4444'
      : toast.iconKind === 'check'
        ? '#060606'
        : toast.iconKind === 'alert'
          ? '#FFFFFF'
          : '#00D4FF'
    const Icon = toast.iconKind === 'trash' ? Trash2 : toast.iconKind === 'check' ? Check : AlertTriangle
    return (
      <div
        className="text-sm text-white"
        style={{
          position: 'relative',
          background: 'var(--bg-hover)', // panel2 мокапа 6314bb2
          border: '1px solid #33383F',
          borderRadius: 13,
          padding: toast.timerBar ? '12px 14px 16px' : '12px 14px',
          display: 'flex',
          alignItems: 'center',
          gap: 11,
          boxShadow: '0 14px 40px rgba(0,0,0,.6)',
          overflow: toast.timerBar ? 'hidden' : undefined,
          maxWidth: 380,
          ...fade,
        }}
      >
        <span
          style={{
            width: 28, height: 28, borderRadius: '50%', flex: 'none',
            background: iconBg, color: iconColor,
            display: 'flex', alignItems: 'center', justifyContent: 'center',
          }}
        >
          <Icon size={14} />
        </span>
        <span style={{ flex: 1, minWidth: 0 }}>
          <span style={{ display: 'block', fontWeight: 700, fontSize: 13 }}>{toast.title}</span>
          {toast.subtitle && (
            <span style={{ display: 'block', fontSize: 12.5 }}>{toast.subtitle}</span>
          )}
        </span>
        {toast.actionLabel && (
          <button
            type="button"
            onClick={() => toast.onAction?.()}
            style={{
              color: '#00D4FF', fontSize: 12.5, fontWeight: 700,
              background: 'none', border: 'none', cursor: 'pointer', flex: 'none',
            }}
          >
            {toast.actionLabel}
          </button>
        )}
        {toast.timerBar && (
          <span style={{ position: 'absolute', left: 0, right: 0, bottom: 0, height: 2, background: 'rgba(0,212,255,.16)' }}>
            <span
              style={{
                display: 'block', height: '100%', background: '#00D4FF',
                animation: `hl-undo-bar ${duration}ms linear forwards`,
              }}
            />
          </span>
        )}
      </div>
    )
  }

  const borderColor = toast.type === 'error'
    ? 'rgba(239, 68, 68, 0.35)'
    : toast.type === 'success'
      ? 'rgba(52, 211, 153, 0.35)'
      : 'rgba(0, 212, 255, 0.3)'

  const shadowColor = toast.type === 'error'
    ? 'rgba(239, 68, 68, 0.25)'
    : toast.type === 'success'
      ? 'rgba(52, 211, 153, 0.25)'
      : 'rgba(0, 212, 255, 0.25)'

  return (
    <div
      className="flex items-center gap-3 rounded-[14px] px-4 py-3 text-sm text-white"
      style={{
        background: '#0E0E0E',
        border: `1px solid ${borderColor}`,
        boxShadow: `0 8px 32px -8px ${shadowColor}`,
        ...fade,
      }}
    >
      <span className="flex-1">{toast.message}</span>
      <button
        onClick={() => {
          setExiting(true)
          setTimeout(() => onRemove(toast.id), 300)
        }}
        className="text-[#6B7280] hover:text-white transition-colors"
        aria-label="Закрыть"
      >
        <X size={14} />
      </button>
    </div>
  )
}
