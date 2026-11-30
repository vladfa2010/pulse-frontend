import { useCallback, useEffect, useRef, useState } from 'react'
import { useToast } from '@/components/Toast'
import { deleteHighlight } from '@/lib/educationApi'
import { API_BASE, getToken } from '@/lib/api'
import { logAnalyticsEvent } from '@/lib/analytics'

/**
 * ТЗ-240: undo-удаление заметок. Тап по корзине НЕ шлёт DELETE сразу:
 * карточка тает на месте (`deletingIds` → класс .dying), DELETE откладывается
 * на 5 сек, тост даёт «Отменить». Из списка карточка уходит только после
 * фактически успешного DELETE (`onDeleted`); undo и ошибка — один путь
 * (`onRestored` + transient-подсветка `restoredIds` ~1 сек).
 *
 * Очередь — один тост: новый scheduleDelete вытесняет предыдущий, его DELETE
 * уходит немедленно. Уход со страницы/сворачивание вкладки (unmount,
 * beforeunload, visibilitychange→hidden) — flush всех pending через прямой
 * fetch keepalive (штатная deleteHighlight keepalive не использует).
 *
 * Хук — единственное место, где живут таймеры; компоненты только вызывают
 * scheduleDelete и передают колбэки.
 */

export type UndoSurface = 'course_tab' | 'profile' | 'review_all' | 'lesson_popover'

export interface UndoableDeleteOptions {
  surface: UndoSurface
  /** DELETE подтверждён сервером — убрать карточку из списка */
  onDeleted?: () => void
  /** undo или ошибка DELETE — карточка остаётся (хук сам снимает .dying и даёт подсветку) */
  onRestored?: () => void
}

interface Pending {
  id: string
  surface: UndoSurface
  timer: number
  toastId: string
  onDeleted?: () => void
  onRestored?: () => void
}

const UNDO_WINDOW_MS = 5000

export function useUndoableDelete() {
  const { push, remove } = useToast()
  const [deletingIds, setDeletingIds] = useState<Set<string>>(new Set())
  const [restoredIds, setRestoredIds] = useState<Set<string>>(new Set())
  const pendingRef = useRef<Pending | null>(null)
  const mountedRef = useRef(true)
  // ревью ТЗ-240 (минор 1): таймеры подсветки per-id — общий таймер залипал
  // cyan-border первой карточки при двух undo подряд в пределах 1 сек
  const restoreTimersRef = useRef<Map<string, number>>(new Map())

  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const markDeleting = useCallback((id: string) => {
    setDeletingIds(prev => new Set(prev).add(id))
  }, [])

  const markRestored = useCallback((id: string) => {
    setDeletingIds(prev => { const s = new Set(prev); s.delete(id); return s })
    setRestoredIds(prev => new Set(prev).add(id))
    const prevTimer = restoreTimersRef.current.get(id)
    if (prevTimer) window.clearTimeout(prevTimer)
    restoreTimersRef.current.set(id, window.setTimeout(() => {
      restoreTimersRef.current.delete(id)
      if (!mountedRef.current) return
      setRestoredIds(prev => { const s = new Set(prev); s.delete(id); return s })
    }, 1000))
  }, [])

  const fireDelete = useCallback((p: Pending) => {
    deleteHighlight(p.id).then(() => {
      if (!mountedRef.current) return
      setDeletingIds(prev => { const s = new Set(prev); s.delete(p.id); return s })
      p.onDeleted?.()
      logAnalyticsEvent('hl_deleted', { surface: p.surface })
    }).catch(() => {
      if (!mountedRef.current) return
      markRestored(p.id)
      p.onRestored?.()
      push({ title: 'Не удалось удалить', subtitle: 'Заметка на месте — повторите позже', iconKind: 'alert', type: 'error' })
    })
  }, [markRestored, push])

  /** Немедленная отправка pending DELETE (вытеснение новым тостом) */
  const flushPending = useCallback(() => {
    const p = pendingRef.current
    if (!p) return
    pendingRef.current = null
    window.clearTimeout(p.timer)
    remove(p.toastId)
    fireDelete(p)
  }, [remove, fireDelete])

  /** Flush при уходе: keepalive-fetch переживает выгрузку страницы */
  const flushKeepalive = useCallback(() => {
    const p = pendingRef.current
    if (!p) return
    pendingRef.current = null
    window.clearTimeout(p.timer)
    remove(p.toastId) // ревью ТЗ-240 (минор 2): мёртвая «Отменить» не висит после возврата на вкладку
    try {
      const headers: Record<string, string> = {}
      const token = getToken()
      if (token) headers.Authorization = `Bearer ${token}`
      void fetch(`${API_BASE}/education/highlights/${p.id}`, { method: 'DELETE', headers, keepalive: true })
        .then(() => {
          // ревью ТЗ-240 (минор 3): событие логируем до guard'а — при
          // SPA-unmount аналитика жива (при выгрузке страницы — best effort)
          logAnalyticsEvent('hl_deleted', { surface: p.surface })
          if (!mountedRef.current) return
          setDeletingIds(prev => { const s = new Set(prev); s.delete(p.id); return s })
          p.onDeleted?.()
        })
        .catch(() => {
          if (!mountedRef.current) return
          markRestored(p.id)
          p.onRestored?.()
        })
    } catch { /* страница выгружается — безопасная деградация: заметка просто останется */ }
  }, [markRestored, remove])

  useEffect(() => {
    const onVisibility = () => { if (document.visibilityState === 'hidden') flushKeepalive() }
    window.addEventListener('beforeunload', flushKeepalive)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('beforeunload', flushKeepalive)
      document.removeEventListener('visibilitychange', onVisibility)
      restoreTimersRef.current.forEach(t => window.clearTimeout(t))
      restoreTimersRef.current.clear()
      flushKeepalive() // unmount с pending таймером
    }
  }, [flushKeepalive])

  const scheduleDelete = useCallback((id: string, opts: UndoableDeleteOptions) => {
    // ревью ТЗ-240 (блокер Б1): повторный тап по корзине той же dying-карточки
    // игнорируем — иначе flush + новый таймер на тот же id давали двойной
    // DELETE и ложный тост «Не удалось удалить» после успешного удаления
    if (pendingRef.current?.id === id) return
    flushPending() // очередь — один тост: прежний DELETE уходит немедленно
    markDeleting(id)

    const undo = () => {
      const p = pendingRef.current
      if (!p || p.id !== id) return
      pendingRef.current = null
      window.clearTimeout(p.timer)
      remove(p.toastId)
      markRestored(id)
      p.onRestored?.()
      push({ title: 'Удаление отменено', subtitle: 'Заметка вернулась на месте', iconKind: 'check' })
      logAnalyticsEvent('hl_delete_undone', { surface: p.surface })
    }

    const toastId = push({
      title: 'Выделение удалено',
      subtitle: 'Можно вернуть в течение 5 сек',
      iconKind: 'trash',
      actionLabel: 'Отменить',
      onAction: undo,
      duration: UNDO_WINDOW_MS,
      timerBar: true,
    })

    const timer = window.setTimeout(() => {
      const p = pendingRef.current
      if (!p || p.id !== id) return
      pendingRef.current = null
      remove(p.toastId) // окно закрыто — мёртвая кнопка «Отменить» не висит
      fireDelete(p)
    }, UNDO_WINDOW_MS)

    pendingRef.current = { id, surface: opts.surface, timer, toastId, onDeleted: opts.onDeleted, onRestored: opts.onRestored }
  }, [flushPending, markDeleting, markRestored, push, remove, fireDelete])

  return { scheduleDelete, deletingIds, restoredIds }
}
