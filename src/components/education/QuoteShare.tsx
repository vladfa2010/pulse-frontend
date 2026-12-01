/**
 * =============================================================================
 * PULSE — Шеринг цитаты из урока: карточка-изображение + шит (ТЗ-237, этап 2; ТЗ-241)
 * =============================================================================
 *
 * Решение владельца 2026-11-27: одно действие — «ссылка равна карточке».
 * Мобильный путь: canvas-карточка 1080×1350 (эфемерный blob, нигде не
 * хранится) → navigator.share({files, text, url}) — в Telegram/WhatsApp уходят
 * PNG и ссылка одним сообщением (ссылка даёт OG-превью /q/:token).
 * Фолбэки: (а) нет canShare({files}) → share только ссылки; (б) десктоп
 * (pointer:fine) → в шите «копировать ссылку · скачать PNG».
 * Карточка — §2.7 (1:1), document.fonts.ready перед отрисовкой (техлид).
 */

import { useCallback, useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Share2 } from 'lucide-react'
import { logAnalyticsEvent } from '@/lib/analytics'

// ─── Карточка-цитата 1080×1350 (§2.7 + ТЗ-241 заметка) ───────────────────────

function wrapText(ctx: CanvasRenderingContext2D, text: string, maxW: number, maxLines: number): string[] {
  const words = text.split(/\s+/)
  const lines: string[] = []
  let cur = ''
  const pushCur = () => { if (cur) { lines.push(cur); cur = '' } }
  for (const w of words) {
    // Одно слово длиннее maxW — разбиваем посимвольно, чтобы не вылезать за карточку.
    if (ctx.measureText(w).width > maxW) {
      pushCur()
      let piece = ''
      for (const ch of w) {
        const next = piece + ch
        if (ctx.measureText(next).width > maxW && piece) {
          lines.push(piece)
          piece = ch
        } else {
          piece = next
        }
      }
      if (piece) lines.push(piece)
      continue
    }
    const t = cur ? `${cur} ${w}` : w
    if (ctx.measureText(t).width > maxW && cur) { lines.push(cur); cur = w }
    else cur = t
  }
  pushCur()
  const show = lines.slice(0, maxLines)
  if (lines.length > maxLines) {
    show[maxLines - 1] = `${show[maxLines - 1].slice(0, -1)}…`
  }
  return show
}

export async function makeQuoteCardBlob(quote: string, courseTitle: string, note?: string | null): Promise<Blob | null> {
  try {
    // шрифт обязан быть загружен ДО fillText, иначе fallback-шрифт (техлид-ревью)
    await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 1500))])
    await document.fonts.load('500 40px Inter').catch(() => undefined)
    await document.fonts.load('700 40px Inter').catch(() => undefined)
    await document.fonts.load('700 30px Inter').catch(() => undefined)
    await document.fonts.load('700 24px Inter').catch(() => undefined)
    await document.fonts.load('400 30px Inter').catch(() => undefined)

    const W = 1080, H = 1350, PAD = 90
    const cv = document.createElement('canvas')
    cv.width = W; cv.height = H
    const ctx = cv.getContext('2d')
    if (!ctx) return null

    // фон: градиент #0A1A22 → #060606 (160°)
    const g = ctx.createLinearGradient(0, 0, W * 0.4, H)
    g.addColorStop(0, '#0A1A22')
    g.addColorStop(0.55, '#060606')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, W, H)
    // радиальное свечение top-right rgba(0,212,255,.14)
    const glow = ctx.createRadialGradient(W - 80, 60, 0, W - 80, 60, 520)
    glow.addColorStop(0, 'rgba(0,212,255,.14)')
    glow.addColorStop(1, 'rgba(0,212,255,0)')
    ctx.fillStyle = glow
    ctx.fillRect(0, 0, W, H)
    // рамка 1px #33383F
    ctx.strokeStyle = '#33383F'
    ctx.lineWidth = 2
    ctx.strokeRect(1, 1, W - 2, H - 2)

    // кавычка “ — Inter 700, #00D4FF
    ctx.fillStyle = '#00D4FF'
    ctx.font = '700 150px Inter, system-ui, sans-serif'
    ctx.textBaseline = 'top'
    ctx.fillText('\u201C', PAD - 10, PAD - 40)

    // текст цитаты — Inter 500, lh 1.5, #FFFFFF; эллипсис > ~300 знаков
    const text = quote.length > 300 ? `${quote.slice(0, 300)}…` : quote
    ctx.fillStyle = '#FFFFFF'
    ctx.font = '500 40px Inter, system-ui, sans-serif'
    const lineH = 60
    const maxW = W - PAD * 2
    const maxLines = note ? 8 : 12
    const show = wrapText(ctx, text, maxW, maxLines)
    let y = PAD + 130
    for (const line of show) { ctx.fillText(line, PAD, y); y += lineH }

    // блок заметки (ТЗ-241)
    if (note) {
      y += 24
      ctx.strokeStyle = '#222222'
      ctx.lineWidth = 2
      ctx.beginPath(); ctx.moveTo(PAD, y); ctx.lineTo(W - PAD, y); ctx.stroke()
      y += 34
      ctx.font = '700 24px Inter, system-ui, sans-serif'
      ctx.fillStyle = '#9CA3AF'
      ctx.textBaseline = 'top'
      ctx.fillText('МОЯ ЗАМЕТКА', PAD, y)
      y += 44
      ctx.fillStyle = '#D1D5DB'
      ctx.font = '400 30px Inter, system-ui, sans-serif'
      const noteLineH = 44
      const noteShow = wrapText(ctx, note, maxW, 4)
      for (const line of noteShow) { ctx.fillText(line, PAD, y); y += noteLineH }
    }

    // футер: border-top #222222; курс — 700 uppercase ls.06em #00D4FF; бренд #9CA3AF
    const fy = H - 170
    ctx.strokeStyle = '#222222'
    ctx.lineWidth = 2
    ctx.beginPath(); ctx.moveTo(PAD, fy); ctx.lineTo(W - PAD, fy); ctx.stroke()
    ctx.font = '700 30px Inter, system-ui, sans-serif'
    ctx.fillStyle = '#00D4FF'
    const course = courseTitle.length > 40 ? `${courseTitle.slice(0, 40)}…` : courseTitle
    ctx.fillText(course.toUpperCase(), PAD, fy + 34)
    ctx.font = '400 26px Inter, system-ui, sans-serif'
    ctx.fillStyle = '#9CA3AF'
    ctx.fillText('PULSE · pulse.inside-trade.ru', PAD, fy + 84)

    return await new Promise<Blob | null>(resolve => cv.toBlob(resolve, 'image/png'))
  } catch {
    return null
  }
}

// ─── Оркестрация шеринга ─────────────────────────────────────────────────────

export type SharePath = 'files' | 'link_only' | 'copy_link' | 'download_png'

export function buildShareText(quote: string, note: string | null, withNote: boolean, url: string): string {
  const q = quote.length > 120 ? `${quote.slice(0, 120)}…` : quote
  const parts = [q]
  if (withNote && note) parts.push(note.length > 300 ? `${note.slice(0, 300)}…` : note)
  parts.push(url)
  return parts.join('\n\n')
}

/** Мобильный основной путь. Возвращает выбранную ветку или null (нет navigator.share). */
export async function shareViaNavigator(blob: Blob | null, text: string, url: string): Promise<SharePath | null> {
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean }
  if (typeof nav.share !== 'function') return null
  if (blob) {
    const file = new File([blob], 'quote.png', { type: 'image/png' })
    if (nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file], text, url })
        return 'files'
      } catch (e: any) {
        // приёмка F7: отмена юзером (AbortError) — НЕ шеринг, метрику не логируем.
        // Любая другая ошибка — тоже не считается успешным шерингом.
        return e?.name === 'AbortError' ? null : null
      }
    }
  }
  try {
    await nav.share({ url, title: 'Цитата из курса · PULSE', text })
    return 'link_only'
  } catch (e: any) {
    return e?.name === 'AbortError' ? null : null
  }
}

// ─── Шит «Поделиться» (§2.6 + ТЗ-241) ─────────────────────────────────────────

interface SheetProps {
  quote: string
  note?: string | null
  courseTitle: string
  shareUrl: string
  onClose: () => void
  onToast: (msg: string) => void
}

export default function QuoteShareSheet({ quote, note, courseTitle, shareUrl, onClose, onToast }: SheetProps) {
  const [busy, setBusy] = useState(false)
  const [withNote, setWithNote] = useState(true)
  const blobRef = useRef<Blob | null>(null)
  const isDesktop = typeof window !== 'undefined'
    && typeof window.matchMedia === 'function'
    && !window.matchMedia('(pointer: coarse)').matches
  const hasNativeShare = !isDesktop && typeof (navigator as any).share === 'function'
  const hasNote = Boolean(note)

  // карточка генерится один раз на открытие шита (эфемерно, §8 п.3)
  useEffect(() => {
    let alive = true
    void makeQuoteCardBlob(quote, courseTitle, hasNote && withNote ? note : null).then(b => { if (alive) blobRef.current = b })
    return () => { alive = false }
  }, [quote, courseTitle, note, hasNote, withNote])

  // инвалидируем кэш карточки при переключении тогла
  useEffect(() => {
    blobRef.current = null
  }, [withNote])

  const doShare = useCallback(async () => {
    if (busy) return
    setBusy(true)
    try {
      const effectiveNote = hasNote && withNote ? note : null
      if (!blobRef.current) blobRef.current = await makeQuoteCardBlob(quote, courseTitle, effectiveNote)
      const text = buildShareText(quote, note ?? null, withNote, shareUrl)
      const path = await shareViaNavigator(blobRef.current, text, shareUrl)
      if (path) {
        logAnalyticsEvent('hl_shared', { path, with_note: hasNote && withNote ? 1 : 0 })
        onClose()
      } else if (typeof (navigator as any).share !== 'function') {
        onToast('Шеринг недоступен — скопируйте ссылку')
      }
      // null при наличии navigator.share = отмена юзером — молча остаёмся в шите
    } finally {
      setBusy(false)
    }
  }, [busy, quote, note, courseTitle, shareUrl, withNote, hasNote, onClose, onToast])

  const copyLink = useCallback(() => {
    navigator.clipboard?.writeText(shareUrl).then(
      () => { logAnalyticsEvent('hl_shared', { path: 'copy_link', with_note: hasNote && withNote ? 1 : 0 }); onToast('Скопировано'); onClose() },
      () => onToast('Не удалось скопировать'),
    )
  }, [shareUrl, onToast, onClose, hasNote, withNote])

  const downloadPng = useCallback(async () => {
    const effectiveNote = hasNote && withNote ? note : null
    if (!blobRef.current) blobRef.current = await makeQuoteCardBlob(quote, courseTitle, effectiveNote)
    if (!blobRef.current) { onToast('Не удалось создать картинку'); return }
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blobRef.current)
    a.download = 'quote.png'
    a.click()
    window.setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    logAnalyticsEvent('hl_shared', { path: 'download_png', with_note: hasNote && withNote ? 1 : 0 })
    onClose()
  }, [quote, note, courseTitle, onToast, onClose, hasNote, withNote])

  const shareSub = hasNote && withNote
    ? 'Цитата + заметка + ссылка — одним сообщением'
    : 'Карточка-цитата и ссылка одним сообщением'
  const fallbackSub = hasNote && withNote
    ? 'копировать ссылку · скачать PNG (карточка — с заметкой)'
    : 'копировать ссылку · скачать PNG'

  return createPortal(
    <>
      <div className="hl-sheet-dim" onClick={onClose} />
      <div className="hl-sheet">
        <div className="grab" />
        <div className="ttl">Поделиться цитатой</div>
        {hasNote && (
          <div className="hl-sheet-preview">
            <div className="hl-sheet-quote">{quote}</div>
            {withNote && (
              <div className="hl-sheet-note">
                <div className="hl-sheet-note-label">Моя заметка</div>
                <div className="hl-sheet-note-text">{note}</div>
              </div>
            )}
          </div>
        )}
        {hasNote && (
          <label className="hl-sheet-toggle" onClick={() => setWithNote(v => !v)}>
            <span className={`hl-sheet-toggle-track ${withNote ? 'on' : ''}`}>
              <span className="hl-sheet-toggle-knob" />
            </span>
            <span className="hl-sheet-toggle-label">Включить мою заметку</span>
          </label>
        )}
        {hasNativeShare && (
          <button type="button" className="opt" onClick={() => void doShare()} disabled={busy}>
            <span className="ic"><Share2 size={18} /></span>
            <span>
              <span className="nm">{busy ? 'Готовим карточку…' : 'Поделиться'}</span>
              <div className="sb">{shareSub}</div>
            </span>
          </button>
        )}
        {!hasNativeShare && (
          <div className="fb">
            <a onClick={copyLink}>копировать ссылку</a>
            {' · '}
            <a onClick={() => void downloadPng()}>скачать PNG</a>
            <div className="sb" style={{ marginTop: 6 }}>{fallbackSub}</div>
          </div>
        )}
      </div>
    </>,
    document.body,
  )
}
