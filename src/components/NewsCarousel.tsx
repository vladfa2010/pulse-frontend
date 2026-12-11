/**
 * =============================================================================
 * PULSE — Универсальная карусель новостей
 * =============================================================================
 *
 * Компактная, центрированная карусель без видимого скроллбара.
 * Карточки фиксированной ширины, контент центрирован.
 */

import { useRef, useState, useEffect, forwardRef, type ReactNode, type Ref } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import CascadeExpandProvider from '@/components/CascadeExpandProvider'
import CascadeExpandContainer from '@/components/cascades/CascadeExpandContainer'
import { useFocusScroll } from '@/hooks/useFocusScroll'

interface NewsCarouselProps {
  title: string
  subtitle?: string
  count?: number
  accentColor?: string
  headerAction?: ReactNode      // слот под кнопку в правой части шапки (например, «Прочитать всё»)
  hideArrowsOnMobile?: boolean  // скрыть стрелки пагинации на <sm (на таче — свайп)
  trackClassName?: string       // ТЗ-271: вертикальные отступы трека под внешнее свечение (дефолт 'pb-1')
  children: ReactNode
}

export default forwardRef<HTMLDivElement, NewsCarouselProps>(function NewsCarousel(
  { title, subtitle, count, accentColor = '#00D4FF', headerAction, hideArrowsOnMobile = false, trackClassName = 'pb-1', children }: NewsCarouselProps,
  forwardedRef: Ref<HTMLDivElement>
) {
  const localScrollRef = useRef<HTMLDivElement>(null)
  const scrollRef = (forwardedRef as React.RefObject<HTMLDivElement | null>) || localScrollRef
  // ТЗ-123 (Android TV): фокус карточки дотягивает трек (scrollIntoView)
  const focusScrollRef = useFocusScroll<HTMLDivElement>()
  const setTrackRef = (el: HTMLDivElement | null) => {
    scrollRef.current = el
    focusScrollRef.current = el
    if (typeof forwardedRef === 'function') forwardedRef(el)
  }
  const [canScrollLeft, setCanScrollLeft] = useState(false)
  const [canScrollRight, setCanScrollRight] = useState(true)

  const checkScroll = () => {
    const el = scrollRef.current
    if (!el) return
    setCanScrollLeft(el.scrollLeft > 10)
    setCanScrollRight(el.scrollLeft < el.scrollWidth - el.clientWidth - 10)
  }

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return

    el.addEventListener('scroll', checkScroll, { passive: true })
    checkScroll()

    // Пересчитываем стрелки при изменении размера контента (бесконечный скролл)
    const resizeObserver = new ResizeObserver(checkScroll)
    resizeObserver.observe(el)

    return () => {
      el.removeEventListener('scroll', checkScroll)
      resizeObserver.disconnect()
    }
  }, [])

  const scroll = (dir: 'left' | 'right') => {
    const el = scrollRef.current
    if (!el) return
    const amount = dir === 'left' ? -450 : 450
    el.scrollBy({ left: amount, behavior: 'smooth' })
  }

  return (
    <CascadeExpandProvider>
      <section className="w-full py-5">
      {/* Header */}
      <div className="max-w-[1200px] mx-auto px-6 mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2">
          <h2 className="text-2xl font-semibold" style={{ color: accentColor }}>
            {title}
          </h2>
          {count !== undefined && (
            <span className="text-[10px] text-text-muted ml-1">({count})</span>
          )}
        </div>
        <div className="flex items-center gap-1">
          {headerAction}
          {subtitle && <span className="text-[10px] text-text-muted mr-2 hidden sm:inline">{subtitle}</span>}
          <div className={`items-center gap-1 ${hideArrowsOnMobile ? 'hidden sm:flex' : 'flex'}`}>
            <button
              onClick={() => scroll('left')}
              disabled={!canScrollLeft}
              className={`focusable w-6 h-6 rounded-full flex items-center justify-center transition-all
                ${canScrollLeft ? 'bg-white/10 hover:bg-white/20 cursor-pointer' : 'bg-white/5 cursor-default opacity-30'}`}
            >
              <ChevronLeft size={16} className="text-text-muted" />
            </button>
            <button
              onClick={() => scroll('right')}
              disabled={!canScrollRight}
              className={`focusable w-6 h-6 rounded-full flex items-center justify-center transition-all
                ${canScrollRight ? 'bg-white/10 hover:bg-white/20 cursor-pointer' : 'bg-white/5 cursor-default opacity-30'}`}
            >
              <ChevronRight size={16} className="text-text-muted" />
            </button>
          </div>
        </div>
      </div>

      {/* Carousel track */}
      <div className="max-w-[1200px] mx-auto relative">
        {/* Left fade — hidden on mobile */}
        {canScrollLeft && (
          <div className="absolute left-0 top-0 bottom-0 w-8 z-10 pointer-events-none hidden sm:block"
            style={{ background: 'linear-gradient(to right, #000000, transparent)' }} />
        )}
        {/* Right fade — hidden on mobile */}
        {canScrollRight && (
          <div className="absolute right-0 top-0 bottom-0 w-8 z-10 pointer-events-none hidden sm:block"
            style={{ background: 'linear-gradient(to left, #000000, transparent)' }} />
        )}

        <div
          ref={setTrackRef}
          className={`flex gap-3 overflow-x-auto px-6 scrollbar-hide scroll-container gpu-layer ${trackClassName}`}
          style={{
            scrollbarWidth: 'none',
            msOverflowStyle: 'none',
            WebkitOverflowScrolling: 'touch',
          }}
        >
          {children}
        </div>
      </div>

      {/* ТЗ-101: панель каскада разворачивается под треком. Контейнер ВНЕ трека —
          FLIP (data-flip-id) не конфликтует; контент страницы сдвигается осознанно. */}
      <div className="max-w-[1200px] mx-auto px-6">
        <CascadeExpandContainer />
      </div>
      </section>
    </CascadeExpandProvider>
  )
})
