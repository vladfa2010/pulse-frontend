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
  const fmt = (iso: string) => {
    const [y, m, d] = iso.split('-')
    return `${d}.${m}.${y}`
  }
  return `${fmt(start)} — ${fmt(end)}`
}

export default function TagWeeklySummary({ tagId }: { tagId: string }) {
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
          <span className="wsum-range">{formatRange(payload.week_start, payload.week_end)}</span>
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
