// ТЗ-123 (Android TV): глобальный стек открытых модалок.
// useModalFocusTrap пушит/попает id при открытии/закрытии; useBackButton
// смотрит hasOpenModal() — Back пульта закрывает верхнюю модалку вместо
// навигации назад. Модульный стек (не window.__openModals) — типобезопасно
// и не светится наружу.

const stack: { id: symbol; container: HTMLElement | null }[] = []

export function pushModal(id: symbol, container?: HTMLElement | null): void {
  stack.push({ id, container: container ?? null })
}

export function popModal(id: symbol): void {
  for (let i = stack.length - 1; i >= 0; i--) {
    if (stack[i].id === id) {
      stack.splice(i, 1)
      return
    }
  }
}

export function hasOpenModal(): boolean {
  return stack.length > 0
}

/** ТЗ-272: контейнер верхней модалки — граница пула кандидатов JS SpatNav. */
export function getTopModalContainer(): HTMLElement | null {
  for (let i = stack.length - 1; i >= 0; i--) {
    const c = stack[i].container
    if (c && c.isConnected) return c
  }
  return null
}
