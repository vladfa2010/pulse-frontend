// ТЗ-251 Задача 10: блок профиля «Действия из курсов» (мокап v5 §6.4) — все
// открытые дела по всем курсам студента (muted/snoozed бэк пропускает), самое
// горячее первым. Пустой ответ — блок не рендерится (empty state, UX-6).
// Строка: точка-статус (открытое accent / просроченное red), текст дела
// (с курсом в скобках), чип дней; клик — на урок-владелец дела.

import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { fetchOpenTodoItems, type OpenTodoItem } from '@/lib/educationApi'

function pluralDays(n: number): string {
  const m = Math.abs(n) % 10
  const h = Math.abs(n) % 100
  if (m === 1 && h !== 11) return 'день'
  if (m >= 2 && m <= 4 && (h < 10 || h >= 20)) return 'дня'
  return 'дней'
}

// Чип справа (§6.4): просрочено — red, открытое — muted, idle — faint.
function chipOf(it: OpenTodoItem): { text: string; color: string } {
  if (it.status === 'overdue') {
    return it.overdue_days
      ? { text: `просрочено на ${it.overdue_days} ${pluralDays(it.overdue_days)}`, color: '#F87171' }
      : { text: 'просрочено', color: '#F87171' }
  }
  if (it.status === 'running') {
    return it.days_left != null
      ? { text: `осталось ${it.days_left} ${pluralDays(it.days_left)}`, color: '#6B7280' }
      : { text: 'в работе', color: '#6B7280' }
  }
  return { text: 'таймер после прохождения урока', color: '#4B5563' }
}

/** Точка-статус 7px: открытое accent, просроченное red, idle — faint. */
function dotColor(it: OpenTodoItem): string {
  return it.status === 'overdue' ? '#F87171' : it.status === 'running' ? '#00D4FF' : '#4B5563'
}

/** Данные блока: открытые дела по всем курсам, самое горячее первым. Бэк
 *  сортирует сам; страховка на клиенте — просроченные по убыванию просрочки,
 *  затем running по ближайшему сроку. null — грузится или ошибка (блок скрыт). */
export function useOpenTodoActions(): OpenTodoItem[] | null {
  const [items, setItems] = useState<OpenTodoItem[] | null>(null)

  useEffect(() => {
    let cancelled = false
    fetchOpenTodoItems()
      .then(d => {
        if (cancelled) return
        const list = Array.isArray(d?.items) ? d.items : []
        list.sort((a, b) => {
          const rank = (x: OpenTodoItem) =>
            x.status === 'overdue' ? 0 : x.status === 'running' ? 1 : 2
          if (rank(a) !== rank(b)) return rank(a) - rank(b)
          if (a.status === 'overdue') return (b.overdue_days ?? 0) - (a.overdue_days ?? 0)
          if (a.status === 'running') return (a.days_left ?? 999) - (b.days_left ?? 999)
          return 0
        })
        setItems(list)
      })
      .catch(() => { if (!cancelled) setItems(null) })
    return () => { cancelled = true }
  }, [])

  return items
}

/** Строки «Действия из курсов» (без обёртки-карточки — она на стороне страницы). */
export default function ProfileTodoActions({ items }: { items: OpenTodoItem[] }) {
  return (
    <div className="flex flex-col">
      {items.map((it, i) => {
        const chip = chipOf(it)
        return (
          <Link
            key={it.id}
            to={`/education/lesson/${it.lesson_id}`}
            className="flex items-center gap-2.5 transition-colors hover:brightness-125"
            style={{
              padding: '9px 0',
              fontSize: 12.5,
              borderTop: i > 0 ? '1px solid rgba(255,255,255,.04)' : undefined,
            }}
          >
            <span
              className="flex-none rounded-full"
              style={{ width: 7, height: 7, background: dotColor(it) }}
            />
            <span className="flex-1 min-w-0" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
              <span className="text-[#D1D5DB]">{it.text}</span>
              {it.course_title && (
                <span className="text-[#6B7280]"> (курс «{it.course_title}»)</span>
              )}
            </span>
            <span className="flex-none whitespace-nowrap" style={{ fontSize: 10.5, color: chip.color }}>
              {chip.text}
            </span>
          </Link>
        )
      })}
    </div>
  )
}
