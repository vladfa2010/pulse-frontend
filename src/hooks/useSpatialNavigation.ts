/**
 * =============================================================================
 * PULSE — Собственный JS-движок пространственной навигации D-pad (ТЗ-272)
 * =============================================================================
 *
 * Работает ТОЛЬКО в нативном Android TV (Capacitor.isNativePlatform() &&
 * detectTV() && document.body.classList.contains('is-tv')). На вебе, телефоне
 * и планшете обработчик keydown вообще не регистрируется.
 *
 * Ключевые решения (ревью ТЗ-272):
 *  - Слушаем keydown на document в BUBBLE-фазе и выходим при e.defaultPrevented:
 *    React-обработчики инпутов (например, автокомплит поиска Home.tsx при
 *    открытом dropdown подсказок) успевают вызвать preventDefault первыми,
 *    и движок не уводит фокус из открытого списка.
 *  - Кандидат не найден → preventDefault НЕ вызывается: край страницы скроллится
 *    штатно.
 *  - Пул кандидатов ограничивается контейнером верхней модалки (modalStack) или
 *    видимым [data-spatial-scope] (оверлей бургер-меню).
 *  - Горизонтальные треки каруселей дотягивает существующий useFocusScroll.
 */

import { useEffect } from 'react'
import { Capacitor } from '@capacitor/core'
import { detectTV } from '@/lib/platform'
import { getTopModalContainer } from '@/lib/modalStack'

export type SpatialDirection = 'up' | 'down' | 'left' | 'right'

export interface RectLike {
  left: number
  top: number
  right: number
  bottom: number
  width: number
  height: number
}

export interface SpatialCandidate<T> {
  item: T
  rect: RectLike
}

// ТЗ-273: единственный проход с мягким гейтом 2px — strict 20px отбрасывал
// соседа с зазором 12–16px и перепрыгивал через пункт меню.
const SOFT_GATE_PX = 2
const SECONDARY_WEIGHT = 1.2
// Ревью UX ТЗ-272: бонус 200 за overlap позволял далёкому элементу через весь
// экран побеждать ближайшего соседа. Сначала отбираем ближайших по base в окне
// NEARBY_WINDOW_PX от лучшего, и уже среди них предпочитаем пересечение по оси.
const NEARBY_WINDOW_PX = 60

const KEY_DIRECTIONS: Record<string, SpatialDirection | undefined> = {
  ArrowUp: 'up',
  ArrowDown: 'down',
  ArrowLeft: 'left',
  ArrowRight: 'right',
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v))
}

function overlapRatio(aMin: number, aMax: number, bMin: number, bMax: number): number {
  const inter = Math.max(0, Math.min(aMax, bMax) - Math.max(aMin, bMin))
  const minSpan = Math.min(aMax - aMin, bMax - bMin)
  return minSpan > 0 ? inter / minSpan : 0
}

/**
 * Выбор кандидата по геометрии (ТЗ-272 + ревью UX + ТЗ-273):
 *  - один проход с gate = SOFT_GATE_PX (2px) — отсекает элементы «вспять»;
 *  - primary — выступ за край текущего элемента в сторону движения;
 *  - secondary — расстояние от центра кандидата до точки, зажатой (clamp) в спан
 *    текущего элемента по поперечной оси (не от центра широкого элемента);
 *  - base = primary + secondary * 1.2; среди кандидатов с base ≤ minBase + 60px
 *    выбираем максимальный overlap (0..1), при равенстве — меньший base.
 */
export function pickSpatialCandidate<T>(
  current: RectLike,
  candidates: SpatialCandidate<T>[],
  direction: SpatialDirection,
  gatePx: number,
): T | null {
  const horizontal = direction === 'left' || direction === 'right'
  const scored: { item: T; base: number; overlap: number }[] = []

  for (const cand of candidates) {
    const r = cand.rect
    const primary = horizontal
      ? direction === 'right'
        ? r.left - current.right
        : current.left - r.right
      : direction === 'down'
        ? r.top - current.bottom
        : current.top - r.bottom

    if (primary < gatePx) continue

    const secondary = horizontal
      ? Math.abs(r.top + r.height / 2 - clamp(r.top + r.height / 2, current.top, current.bottom))
      : Math.abs(r.left + r.width / 2 - clamp(r.left + r.width / 2, current.left, current.right))

    const overlap = horizontal
      ? overlapRatio(current.top, current.bottom, r.top, r.bottom)
      : overlapRatio(current.left, current.right, r.left, r.right)

    scored.push({ item: cand.item, base: primary + secondary * SECONDARY_WEIGHT, overlap })
  }
  if (scored.length === 0) return null

  const minBase = Math.min(...scored.map((s) => s.base))
  let best: { item: T; base: number; overlap: number } | null = null
  for (const s of scored) {
    if (s.base > minBase + NEARBY_WINDOW_PX) continue
    if (
      !best ||
      s.overlap > best.overlap + 1e-6 ||
      (Math.abs(s.overlap - best.overlap) <= 1e-6 && s.base < best.base)
    ) {
      best = s
    }
  }
  return best ? best.item : null
}

function isNativelyFocusable(el: HTMLElement): boolean {
  const tag = el.tagName
  if (tag === 'BUTTON' || tag === 'INPUT' || tag === 'SELECT' || tag === 'TEXTAREA') {
    return !(el as HTMLButtonElement).disabled
  }
  if (tag === 'A') return el.hasAttribute('href')
  return el.hasAttribute('tabindex')
}

function isVisible(el: HTMLElement): boolean {
  if (el.offsetWidth <= 0 || el.offsetHeight <= 0) return false
  if ((el as HTMLButtonElement).disabled || el.getAttribute('aria-disabled') === 'true') return false
  if (el.closest('[aria-hidden="true"]')) return false
  const style = window.getComputedStyle(el)
  return style.display !== 'none' && style.visibility !== 'hidden'
}

/** Видимый декларативный скоуп (например, оверлей бургер-меню). */
function getActiveSpatialScope(): HTMLElement {
  const modal = getTopModalContainer()
  if (modal) return modal
  const scopes = Array.from(document.querySelectorAll<HTMLElement>('[data-spatial-scope]'))
  for (let i = scopes.length - 1; i >= 0; i--) {
    if (isVisible(scopes[i])) return scopes[i]
  }
  return document.body
}

function collectFocusables(scope: HTMLElement): HTMLElement[] {
  const all = Array.from(scope.querySelectorAll<HTMLElement>('.focusable'))
  const list = scope.classList.contains('focusable') ? [scope, ...all] : all
  // Ревью ТЗ-272: при открытом бургер-меню кнопка «Закрыть» (X) находится в шапке
  // вне оверлея — включаем её в пул, чтобы фокус не запирался внутри меню.
  if (scope.getAttribute('data-spatial-scope') === 'burger-menu') {
    document.querySelectorAll<HTMLElement>('[data-spatial-burger].focusable').forEach((el) => {
      if (!list.includes(el)) list.push(el)
    })
  }
  return list.filter(isVisible)
}

function toRect(r: DOMRect): RectLike {
  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom, width: r.width, height: r.height }
}

export function useSpatialNavigation(): void {
  useEffect(() => {
    // Жёсткий гейт: веб отсекается синхронно, ни одного listener'а
    if (!Capacitor.isNativePlatform()) return

    let disposed = false
    let detachListener: (() => void) | null = null
    let classObserver: MutationObserver | null = null

    const detach = () => {
      detachListener?.()
      detachListener = null
    }

    const attach = () => {
      if (disposed || detachListener || !document.body.classList.contains('is-tv')) return

      const onKeyDown = (e: KeyboardEvent) => {
        // React-обработчик инпута (автокомплит с открытым dropdown) уже
        // обработал стрелку на bubble-фазе — фокус не трогаем.
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return
        const direction = KEY_DIRECTIONS[e.key]
        if (!direction) return

        const scope = getActiveSpatialScope()
        const pool = collectFocusables(scope)
        if (pool.length === 0) return

        const active = document.activeElement as HTMLElement | null
        const currentIdx = active ? pool.indexOf(active) : -1

        if (currentIdx === -1) {
          // Фокус вне пула (старт приложения / body): забираем фокус в пул
          // только на движение «вперёд/вниз», не мешая скроллу страницы вверх.
          if (direction !== 'down' && direction !== 'right') return
          const first = pool[0]
          e.preventDefault()
          first.focus({ preventScroll: false })
          return
        }

        const currentEl = pool[currentIdx]
        const currentRect = toRect(currentEl.getBoundingClientRect())
        const candidates = pool
          .filter((_, i) => i !== currentIdx)
          .map((el) => ({ item: el, rect: toRect(el.getBoundingClientRect()) }))

        const next = pickSpatialCandidate(currentRect, candidates, direction, SOFT_GATE_PX)

        // Кандидата нет — не блокируем: страница скроллится на краю.
        if (!next) return

        e.preventDefault()
        if (!isNativelyFocusable(next)) {
          // div.focusable без tabindex: делаем программно фокусируемым,
          // не добавляя в Tab-порядок.
          next.tabIndex = -1
        }
        next.focus({ preventScroll: false })
      }

      document.addEventListener('keydown', onKeyDown)
      detachListener = () => document.removeEventListener('keydown', onKeyDown)
    }

    void detectTV().then((isTv) => {
      if (disposed || !isTv) return
      attach()
      // applyPlatformClasses() асинхронен: если body.is-tv появится позже —
      // подключаемся по мутации класса; при снятии is-tv — отключаемся.
      classObserver = new MutationObserver(() => {
        if (document.body.classList.contains('is-tv')) attach()
        else detach()
      })
      classObserver.observe(document.body, { attributes: true, attributeFilter: ['class'] })
    })

    return () => {
      disposed = true
      classObserver?.disconnect()
      detach()
    }
  }, [])
}
