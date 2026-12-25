/**
 * TZ-283 Задача 6.5 — «Итоги недели» по тегу (мокап v21 1:1).
 * Данные — GET /api/news/tags/:id/weekly-summary. 404 — блок не рендерится
 * (родитель монтирует компонент только при наличии данных: видит 404 и скрывает).
 * Буллиты — сплошной текст; ссылки-фразы из refs: dashed-подчёркивание акцентом.
 */

import { useEffect, useState, type ReactNode } from 'react'
import { Link } from 'react-router'
import { api } from '@/lib/api'

interface WeeklySummaryPayload {
  week_start: string
  week_end: string
  bullets: { text: string; links: { slug: string; title: string | null }[] }[]
}

function formatRange(start: string, end: string): string {
  // Мокап v21: «Нефть · 19–24 дек» (компактный диапазон; разворот на стыке месяцев)
  const s = new Date(`${start}T00:00:00Z`)
  const e = new Date(`${end}T00:00:00Z`)
  const fmtDay = (d: Date) => String(d.getUTCDate()).padStart(2, '0')
  const fmtMonth = (d: Date) => d.toLocaleDateString('ru-RU', { month: 'short', timeZone: 'UTC' }).replace('.', '')
  if (s.getUTCMonth() === e.getUTCMonth()) {
    return `${fmtDay(s)}–${fmtDay(e)} ${fmtMonth(e)}`
  }
  return `${fmtDay(s)} ${fmtMonth(s)} — ${fmtDay(e)} ${fmtMonth(e)}`
}

export default function TagWeeklySummary({ tagId, tagName }: { tagId: string; tagName: string }) {
  const [payload, setPayload] = useState<WeeklySummaryPayload | null>(null)
  const [open, setOpen] = useState(false)

  useEffect(() => {
    let cancelled = false
    api.get(`/news/tags/${encodeURIComponent(tagId)}/weekly-summary`)
      .then((data: WeeklySummaryPayload) => { if (!cancelled) setPayload(data) })
      .catch(() => { /* 404 — блок скрыт */ })
    return () => { cancelled = true }
  }, [tagId])

  if (!payload || payload.bullets.length === 0) return null

  const visible = open ? payload.bullets : payload.bullets.slice(0, 3)
  const hidden = open ? [] : payload.bullets.slice(3)

  return (
    <div className="tf-section">
      <div className={`wsum${open ? ' open' : ''}`}>
        <div className="wsum-head">
          <span className="wsum-label">Итоги недели</span>
          <span className="wsum-range">{tagName} · {formatRange(payload.week_start, payload.week_end)}</span>
          {payload.bullets.length > 3 && (
            <button type="button" className="wsum-toggle" onClick={() => setOpen(!open)}>
              {open ? 'Свернуть' : 'Развернуть'}
            </button>
          )}
        </div>
        <ul>
          {visible.map((b, i) => (
            <li key={i}>
              {b.text}
              {b.links.length > 0 && (
                <>
                  {' '}
                  {b.links.map((l, j) => (
                    <Link key={j} to={`/news/${l.slug}`}>{l.title || 'источник'}</Link>
                  )).reduce<ReactNode[]>((acc, el, j) => (j === 0 ? [el] : [...acc, ' · ', el]), [])}
                </>
              )}
            </li>
          ))}
        </ul>
        {hidden.length > 0 && (
          <ul className="wsum-more">
            {hidden.map((b, i) => (
              <li key={i}>
                {b.text}
                {b.links.length > 0 && (
                  <>
                    {' '}
                    {b.links.map((l, j) => (
                      <Link key={j} to={`/news/${l.slug}`}>{l.title || 'источник'}</Link>
                    )).reduce<ReactNode[]>((acc, el, j) => (j === 0 ? [el] : [...acc, ' · ', el]), [])}
                  </>
                )}
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  )
}
