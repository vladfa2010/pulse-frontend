import React, { useEffect, useMemo, useRef } from 'react'
import type { ECharts } from 'echarts'
import { findNearestTimeIndex } from '@/lib/marketTime'

interface Props {
  times: string[]
  ohlc: number[][]
  volumes: number[]
  height?: number // TZ-283: без height — 100% родителя (слайд карусели тега 16:9)
  markTime?: string // TZ-3: ISO timestamp of the news publication; nearest candle gets an amber dot
  // TZ-283: множественные метки (график тега) — янтарные точки на хаях свечей,
  // клик открывает новость. markTime остаётся для совместимости (карточка новости).
  marks?: { time: string; title?: string; onClick?: () => void }[]
  timezone?: string // TZ-3.1: IANA timezone for axis labels (default Europe/Moscow for admin charts)
  interactive?: boolean // ТЗ-113: дефолт true (админка); false — статичная иллюстрация в карточке
}

function timeLabel(iso: string, tz: string): string {
  if (iso.length <= 10) return iso.slice(5, 10)
  return new Date(iso).toLocaleTimeString('ru-RU', { timeZone: tz, hour: '2-digit', minute: '2-digit' })
}

// ТЗ-3.6: кэшируем промис динамического импорта echarts, чтобы переключение табов
// инструментов не плодило микротаски и не загружало бандл повторно.
let echartsPromise: Promise<typeof import('echarts')> | null = null
function loadECharts() {
  if (!echartsPromise) echartsPromise = import('echarts')
  return echartsPromise
}

function CandleChart({ times, ohlc, volumes, height, markTime, marks, timezone = 'Europe/Moscow', interactive = true }: Props) {
  const ref = useRef<HTMLDivElement>(null)

  const labels = useMemo(() => times.map((t) => timeLabel(t, timezone)), [times, timezone])
  const markPoint = useMemo(() => {
    // TZ-283: множественные метки — массив точек (график тега)
    const marksList = marks && marks.length > 0
      ? marks
      : markTime
        ? [{ time: markTime }]
        : null
    if (!marksList) return undefined
    const data = marksList.map((m) => {
      const markIdx = findNearestTimeIndex(times, m.time)
      return { coord: [markIdx, ohlc[markIdx][3]] as [number, number] }
    })
    return {
      symbol: 'circle' as const,
      symbolSize: 9,
      itemStyle: { color: '#F59E0B', borderColor: '#0A0A0A', borderWidth: 1.5 },
      label: { show: false },
      // TZ-283: тултип метки — title новости (по dataIndex в массиве marks)
      tooltip: {
        formatter: (p: any) => {
          const title = marksList?.[p?.dataIndex]?.title
          return title ? `<div style="max-width:280px;white-space:normal">${title}</div>` : 'момент новости'
        },
      },
      data,
    }
  }, [times, ohlc, markTime, marks])

  useEffect(() => {
    if (!ref.current || times.length === 0) return
    let disposed = false
    let instance: ECharts | null = null
    let ro: ResizeObserver | null = null

    loadECharts().then((echarts) => {
      if (disposed || !ref.current) return
      instance = echarts.init(ref.current, 'dark')
      // TZ-283: клик по янтарной метке (график тега) → onClick соответствующей новости
      if (marks && marks.length > 0) {
        instance.on('click', (params: any) => {
          if (params?.componentType === 'markPoint' && typeof params?.dataIndex === 'number') {
            marks[params.dataIndex]?.onClick?.()
          }
        })
      }
      // NOTE: setOption в merge-режиме. Если появится анимация/переключение markTime
      // без пересоздания option — передавать notMerge: true, иначе markPoint залипнет.
      instance.setOption({
        backgroundColor: 'transparent',
        // ТЗ-113: тултип только в интерактивном режиме (админка). В карточке
        // новости график — статичная иллюстрация, всплывашка OHLC перекрывает
        // заголовок и не нужна.
        ...(interactive
          ? {
              tooltip: {
                trigger: 'axis',
                axisPointer: { type: 'cross' },
                backgroundColor: 'rgba(10,10,10,0.95)',
                borderColor: '#333',
                textStyle: { color: '#D1D5DB', fontSize: 11 },
              },
            }
          : {}),
        // ТЗ-3.8: компактные поля. Подписям оси Y (10px, ~27px) хватает 30px gutter,
        // справа ничего не выводится — 6px. Поле свечей в карточке: 171px → ~207px.
        grid: [
          { left: 30, right: 6, top: 16, height: '62%' },
          { left: 30, right: 6, top: '82%', height: '14%' },
        ],
        xAxis: [
          { type: 'category', data: labels, scale: true, boundaryGap: false,
            axisLine: { lineStyle: { color: '#333' } }, axisLabel: { color: '#6B7280', fontSize: 10 } },
          { type: 'category', gridIndex: 1, data: labels,
            axisLine: { lineStyle: { color: '#333' } }, axisLabel: { show: false } },
        ],
        yAxis: [
          { scale: true, splitLine: { lineStyle: { color: '#1F2937' } }, axisLabel: { color: '#6B7280', fontSize: 10 } },
          { gridIndex: 1, splitLine: { show: false }, axisLabel: { show: false } },
        ],
        series: [
          {
            type: 'candlestick',
            data: ohlc,
            // ТЗ-113: silent убирает hover/emphasis и реакцию на касания;
            // тултип markPoint при silent не срабатывает, конфиг оставлен.
            silent: !interactive,
            itemStyle: {
              color: '#16a34a', color0: '#dc2626',
              borderColor: '#16a34a', borderColor0: '#dc2626',
            },
            markPoint,
          },
          {
            type: 'bar', xAxisIndex: 1, yAxisIndex: 1, data: volumes,
            silent: !interactive,
            itemStyle: { color: '#374151' },
          },
        ],
      })

      ro = new ResizeObserver(() => instance?.resize())
      ro.observe(ref.current)
    })

    return () => {
      disposed = true
      ro?.disconnect()        // TZ-3.4: cleanup runs synchronously on unmount
      instance?.dispose()
    }
  }, [times, ohlc, volumes, labels, markPoint, timezone, marks])

  if (times.length === 0) return null
  // ТЗ-113: в неинтерактивном режиме касания проходят сквозь график в карточку —
  // тап по области графика открывает новость, свайп карусели не перехватывается zrender-ом.
  // TZ-283: height undefined → 100% (слайд карусели задаёт высоту через aspect-ratio 16/9).
  return <div ref={ref} style={{ width: '100%', height: height ?? '100%', pointerEvents: interactive ? 'auto' : 'none' }} />
}

export default React.memo(CandleChart)
