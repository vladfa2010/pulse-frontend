/**
 * =============================================================================
 * PULSE — ТЗ-270: стрелки на поисковом инпуте не блокируют SpatNav без подсказок
 * =============================================================================
 *
 * preventDefault на ArrowUp/ArrowDown допускается только при непустом списке
 * подсказок; при пустом default-action события должен оставаться доступен
 * нативному Spatial Navigation Android TV.
 *
 * Прогон: npx vitest run src/pages/__tests__/home.tz270.test.tsx
 */

// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { MemoryRouter } from 'react-router'
import Home from '@/pages/Home'
import { ToastProvider } from '@/components/Toast'

const searchMock = vi.hoisted(() => vi.fn())

vi.mock('@/lib/api', () => ({
  api: {
    get: (url: string) => (url.includes('/tags/search') ? searchMock(url) : Promise.resolve({})),
    post: vi.fn(async () => ({})),
  },
}))

vi.mock('@/lib/seo', () => ({
  BASE: 'https://test',
  HOME_DESCRIPTION: 'desc',
  HOME_TITLE: 'title',
  OG_DEFAULT_IMAGE: 'og.png',
}))
vi.mock('@/lib/analytics', () => ({ logAnalyticsEvent: vi.fn() }))
vi.mock('@/lib/subscription', () => ({ getEffectiveTagLimit: () => null }))

const AUTH_VALUE = {
  isLoggedIn: true,
  user: { id: 'u1', email: 't@t.ru' },
  portfolio: [{ tag_id: 't1', tag_name: 'Яндекс' }],
  tagVersion: 0,
  addTag: async () => ({}),
  removeTag: () => {},
  hasToken: true,
}
vi.mock('@/hooks/useAuth', () => ({
  useAuth: () => AUTH_VALUE,
}))
vi.mock('@/contexts/AuthModalContext', () => ({
  useAuthModal: () => ({ open: vi.fn() }),
}))
vi.mock('@/contexts/UnreadCountContext', () => ({
  useUnreadCount: () => ({ reset: vi.fn() }),
}))

vi.mock('react-helmet-async', () => ({ Helmet: ({ children }: any) => <>{children}</> }))
vi.mock('framer-motion', () => {
  // Стабильные ссылки компонентов: новая функция на каждый get заставляла бы
  // React размонтировать всё поддерево (включая input) при каждом setState.
  const cache = new Map<string, any>()
  const motion = new Proxy({}, {
    get: (_t, k: string) => {
      if (k === 'then') return undefined
      if (!cache.has(k)) cache.set(k, (props: any) => <>{props.children}</>)
      return cache.get(k)
    },
  })
  return { motion, AnimatePresence: ({ children }: any) => <>{children}</> }
})
vi.mock('lucide-react', () => {
  const icon = () => null
  return {
    Search: icon,
    X: icon,
    ArrowRight: icon,
    Sparkles: icon,
    Plus: icon,
    Loader2: icon,
    AlertCircle: icon,
  }
})

vi.mock('@/components/Tag', () => ({ default: () => null }))
vi.mock('@/components/PulseLine', () => ({ default: () => null }))
vi.mock('@/components/PremiumPromptModal', () => ({ default: () => null }))
vi.mock('@/components/UnreadNewsCarousel', () => ({ default: () => null }))
vi.mock('@/components/BucketDigestBlock', () => ({ default: () => null }))
vi.mock('@/components/AllNewsCarousel', () => ({ default: () => null }))
vi.mock('@/components/GlobalNewsCarousel', () => ({ default: () => null }))
vi.mock('@/components/FactCheckHomeBlock', () => ({ default: () => null }))
vi.mock('@/components/TelegramConnectBanner', () => ({ default: () => null }))
vi.mock('@/components/DailySummary', () => ({ default: () => null }))
vi.mock('@/components/GlobalSummary', () => ({ default: () => null }))
vi.mock('@/components/PopularTagsSlider', () => ({ default: () => null }))
vi.mock('@/components/education/HomeCoursesSection', () => ({ default: () => null }))
vi.mock('@/components/HomeTileReveal', () => ({ default: () => null }))
vi.mock('@/components/home/HomeScrollStack', () => ({ default: () => null }))
vi.mock('@/components/home/TodayCalendarCard', () => ({ default: () => null }))
vi.mock('@/components/HeroAnimation', () => ({ default: () => null }))
vi.mock('@/components/FreezeTagsBanner', () => ({ default: () => null }))
vi.mock('@/components/heatmap/MarketPulseMini', () => ({ default: () => null }))
vi.mock('@/components/home/FeaturesCarousel', () => ({ default: () => null }))
vi.mock('@/components/home/SuperpowerVideoBanner', () => ({ default: () => null }))
vi.mock('@/components/home/PublicInfoVolume', () => ({ default: () => null }))
vi.mock('@/components/CascadeTestBanner', () => ({ default: () => null }))
vi.mock('@/components/BorderGlow', () => ({ default: () => null }))
vi.mock('@/components/home/DemoTagsRow', () => ({ default: () => null }))
vi.mock('@/components/home/DemoFeedCarousel', () => ({ default: () => null }))
vi.mock('@/components/TextType', () => ({ default: () => null }))
vi.mock('@/components/react-bits/blur-highlight', () => ({ default: () => null }))
vi.mock('@/components/SentimentChartCard', () => ({ default: () => null }))
vi.mock('@/components/LazyRender', () => ({ default: ({ children }: any) => <>{children}</> }))

class IntersectionObserverStub {
  observe() {}
  unobserve() {}
  disconnect() {}
}

function pressKey(el: HTMLElement, key: string): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })
  fireEvent(el, event)
  return event
}

function getSearchInput(): HTMLInputElement {
  return screen.getByLabelText('Поиск: компания, сектор, личность или тренд') as HTMLInputElement
}

async function focusSearchInput(): Promise<HTMLInputElement> {
  // После начальных запросов Home пересоздаёт узел инпута — ждём стабилизации
  await act(async () => { await new Promise(r => setTimeout(r, 150)) })
  const input = getSearchInput()
  act(() => { input.focus() })
  return input
}

function renderHome() {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: Infinity } },
  })
  render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ToastProvider>
          <Home />
        </ToastProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  )
}

describe('ТЗ-270: handleKeyDown поискового инпута на главной', () => {
  beforeEach(() => {
    vi.stubGlobal('IntersectionObserver', IntersectionObserverStub)
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addListener: () => {},
      removeListener: () => {},
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => false,
    }))
    vi.stubGlobal('ResizeObserver', class {
      observe() {}
      unobserve() {}
      disconnect() {}
    })
  })
  afterEach(() => {
    cleanup()
    document.body.classList.remove('is-tv')
    vi.unstubAllGlobals()
    vi.clearAllMocks()
  })

  it('пустые подсказки → ArrowDown/ArrowUp НЕ вызывают preventDefault (SpatNav свободен)', async () => {
    searchMock.mockResolvedValue({ tags: [] })
    renderHome()
    const input = await focusSearchInput()
    fireEvent.change(input, { target: { value: 'несуществующийтег' } })
    expect(input.value).toBe('несуществующийтег')
    await waitFor(() => expect(searchMock).toHaveBeenCalled())
    await screen.findByText(/Создать тег/)

    expect(pressKey(getSearchInput(), 'ArrowDown').defaultPrevented).toBe(false)
    expect(pressKey(getSearchInput(), 'ArrowUp').defaultPrevented).toBe(false)
  })

  it('открытые подсказки → стрелки вызывают preventDefault и ходят по списку', async () => {
    searchMock.mockResolvedValue({
      tags: [
        { tag_id: 't9', tag_name: 'Сбербанк', tag_type: 'company' },
        { tag_id: 't10', tag_name: 'Сбербанк Привилегированные', tag_type: 'company' },
      ],
    })
    renderHome()
    const input = await focusSearchInput()
    fireEvent.change(input, { target: { value: 'сбер' } })
    const first = await screen.findByText('Сбербанк')
    const second = screen.getByText('Сбербанк Привилегированные')
    const firstBtn = first.closest('button')!
    const secondBtn = second.closest('button')!

    const down1 = pressKey(getSearchInput(), 'ArrowDown')
    expect(down1.defaultPrevented).toBe(true)
    await waitFor(() => expect(firstBtn.style.backgroundColor).toBe('rgb(26, 26, 26)'))

    const down2 = pressKey(getSearchInput(), 'ArrowDown')
    expect(down2.defaultPrevented).toBe(true)
    await waitFor(() => expect(secondBtn.style.backgroundColor).toBe('rgb(26, 26, 26)'))

    const up1 = pressKey(getSearchInput(), 'ArrowUp')
    expect(up1.defaultPrevented).toBe(true)
    await waitFor(() => expect(firstBtn.style.backgroundColor).toBe('rgb(26, 26, 26)'))
  })

  it('Escape по-прежнему закрывает выпадающий список', async () => {
    searchMock.mockResolvedValue({ tags: [{ tag_id: 't9', tag_name: 'Сбербанк', tag_type: 'company' }] })
    renderHome()
    const input = await focusSearchInput()
    fireEvent.change(input, { target: { value: 'сбер' } })
    await screen.findByText('Сбербанк')

    fireEvent.keyDown(getSearchInput(), { key: 'Escape' })
    await waitFor(() => expect(screen.queryByText('Сбербанк')).toBeNull())
  })

  it('TV (is-tv) + пустой инпут в фокусе (popularTags скрыты) → стрелки НЕ вызывают preventDefault', async () => {
    document.body.classList.add('is-tv')
    searchMock.mockResolvedValue({ tags: [] })
    renderHome()
    await focusSearchInput()
    // Поле пустое — dropdown не рендерится, хотя popularTags непуст
    expect(getSearchInput().value).toBe('')

    expect(pressKey(getSearchInput(), 'ArrowDown').defaultPrevented).toBe(false)
    expect(pressKey(getSearchInput(), 'ArrowUp').defaultPrevented).toBe(false)
  })

  it('TV (is-tv) + 1–2 символа (список popularTags открыт) → стрелки листают список (preventDefault)', async () => {
    document.body.classList.add('is-tv')
    searchMock.mockResolvedValue({ tags: [] })
    renderHome()
    const input = await focusSearchInput()
    fireEvent.change(input, { target: { value: 'sb' } })
    const first = await screen.findByText('Сбербанк')
    const firstBtn = first.closest('button')!

    const down = pressKey(getSearchInput(), 'ArrowDown')
    expect(down.defaultPrevented).toBe(true)
    await waitFor(() => expect(firstBtn.style.backgroundColor).toBe('rgb(26, 26, 26)'))
  })

  it('не-TV (веб) + 1–2 символа → поведение прежнее, preventDefault вызывается', async () => {
    searchMock.mockResolvedValue({ tags: [] })
    renderHome()
    const input = await focusSearchInput()
    fireEvent.change(input, { target: { value: 'sb' } })
    await screen.findByText('Сбербанк')

    expect(pressKey(getSearchInput(), 'ArrowDown').defaultPrevented).toBe(true)
    expect(pressKey(getSearchInput(), 'ArrowUp').defaultPrevented).toBe(true)
  })
})
