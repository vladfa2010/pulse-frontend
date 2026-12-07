import { motion } from 'framer-motion'
import { X, Loader2, Zap } from 'lucide-react'
import { useNavigate } from 'react-router'
import { logAnalyticsEvent } from '@/lib/analytics'

interface TagProps {
  label: string
  type: 'company' | 'sector' | 'person' | 'trend'
  onRemove: () => void
  onClick?: () => void
  enriching?: boolean
  /** Компактный размер (блок тегов в уроке, ТЗ-201) — ~35% меньше дефолта */
  small?: boolean
  // ─── ТЗ-260: сигналы на пилюле облака (все опциональны — без них
  // текущий вид; старые вызовы работают без правок) ───
  /** Число непрочитанных — бейдж; 0/undefined — не рендерится */
  unreadCount?: number
  /** Каскад-маркер: клик → деталь каскада на /cascades */
  hasCascade?: { clusterId: string } | null
  /** Изменение цены за день: кольцо + суффикс; null/0 — скрыто */
  changePct?: number | null
  /** ТЗ-260 §7: аналитика бейджей идёт с tag_id + tag_name */
  tagId?: string
}

const typeColors: Record<string, string> = {
  company: '#00D4FF',
  sector: '#A78BFA',
  person: '#FBBF24',
  trend: '#34D399',
}

export default function Tag({ label, type, onRemove, onClick, enriching, small, unreadCount, hasCascade, changePct, tagId }: TagProps) {
  const navigate = useNavigate()
  const color = typeColors[type]

  // ПРАВКА №1 к ТЗ-260 v2: порог индикатора цены — микродвижения Finam
  // (<0.05%) округляются до нуля и не показываются (было !== 0 — «▲ 0,0%»).
  const showPct = changePct != null && Math.abs(changePct) >= 0.05
  const up = (changePct ?? 0) > 0
  // ПРАВКА №1 (п.4): кольцо — как у карточек новостей (sentimentConfig,
  // NewsCard.tsx), а не пересыщенная лестница .45/.35/.12
  const ring = up
    ? {
        bg: 'linear-gradient(180deg, rgba(52,211,153,0.06) 0%, rgba(52,211,153,0.02) 100%)',
        border: 'rgba(52, 211, 153, 0.15)',
        borderHover: 'rgba(52, 211, 153, 0.35)',
        shadow: '0 4px 20px -4px rgba(52, 211, 153, 0.15), inset 0 -1px 0 0 rgba(52, 211, 153, 0.1)',
        shadowHover: '0 8px 30px -4px rgba(52, 211, 153, 0.25), inset 0 -1px 0 0 rgba(52, 211, 153, 0.2)',
      }
    : {
        bg: 'linear-gradient(180deg, rgba(239,68,68,0.06) 0%, rgba(239,68,68,0.02) 100%)',
        border: 'rgba(239, 68, 68, 0.15)',
        borderHover: 'rgba(239, 68, 68, 0.35)',
        shadow: '0 4px 20px -4px rgba(239, 68, 68, 0.15), inset 0 -1px 0 0 rgba(239, 68, 68, 0.1)',
        shadowHover: '0 8px 30px -4px rgba(239, 68, 68, 0.25), inset 0 -1px 0 0 rgba(239, 68, 68, 0.2)',
      }
  const pctText = up ? 'var(--text-success, #34D399)' : 'var(--text-error, #EF4444)'
  const pctSuffix = showPct
    ? `${up ? '▲' : '▼'} ${Math.abs(changePct!).toFixed(1).replace('.', ',')}%`
    : null
  const ringActive = showPct && !small

  return (
    <motion.div
      layout
      initial={{ scale: 0.8, opacity: 0, y: 10 }}
      animate={{ scale: 1, opacity: 1, y: 0 }}
      exit={{ scale: 0.8, opacity: 0, x: -20 }}
      transition={{ type: 'spring', stiffness: 400, damping: 25 }}
      // hover-лестница кольца — как у NewsCard (только при активном кольце)
      onMouseEnter={ringActive ? (e) => {
        e.currentTarget.style.borderColor = ring.borderHover
        e.currentTarget.style.boxShadow = ring.shadowHover
      } : undefined}
      onMouseLeave={ringActive ? (e) => {
        e.currentTarget.style.borderColor = ring.border
        e.currentTarget.style.boxShadow = ring.shadow
      } : undefined}
      // ПРАВКА №1 к ТЗ-260 v2 (мокап «пилюля v7»): высота 30px (было 36);
      // uniform gap убран — все зазоры ровно 4px задаются на элементах
      // (не зависят от порядка соседей); small — зазоры те же, высота не меняется
      className={`inline-flex items-center ${small ? 'h-6 pl-2.5 pr-1.5 text-xs' : 'h-[30px] pl-3.5 pr-2 text-sm'} rounded-pill font-medium text-text-primary relative group`}
      style={{
        // активное кольцо замещает фон и рамку целиком
        background: ringActive ? ring.bg : undefined,
        backgroundColor: ringActive ? undefined : '#161616',
        border: `1px solid ${ringActive ? ring.border : `${color}40`}`,
        boxShadow: ringActive ? ring.shadow : undefined,
      }}
    >
      {/* Colored dot — первый элемент, отступ слева отсутствует */}
      <span
        className={`${small ? 'w-1.5 h-1.5' : 'w-2 h-2'} rounded-full flex-shrink-0`}
        style={{ backgroundColor: color }}
      />

      {/* ТЗ-260: каскад-маркер (молния) — порядок: точка → молния → лейбл */}
      {hasCascade && (
        <button
          type="button"
          title="По тегу идёт каскад"
          onClick={(e) => {
            e.stopPropagation()
            logAnalyticsEvent('cascade_badge_click', { tag_id: tagId, tag_name: label })
            navigate(`/cascades?window=24h&cluster=${encodeURIComponent(hasCascade.clusterId)}`)
          }}
          className="flex items-center gap-0.5 rounded-full px-1.5 ml-1 flex-shrink-0"
          // ПРАВКА №1: те же пропорции, что у бейджа — высота 19px
          style={{ height: 19, background: 'rgba(52,211,153,.14)', border: '1px solid rgba(52,211,153,.4)', color: '#34D399', fontSize: 11, fontWeight: 700 }}
        >
          <Zap size={11} strokeWidth={2.5} />
        </button>
      )}

      {/* Label */}
      <span
        onClick={onClick}
        className={`truncate max-w-[clamp(72px,25vw,150px)] ml-1 ${onClick ? 'cursor-pointer hover:opacity-80' : ''}`}
        title={enriching ? 'Обогащается...' : label}
      >
        {label}
      </span>

      {/* ТЗ-260: % изменения за день (суффикс лейбла) */}
      {pctSuffix && (
        <span className="text-[11px] font-bold ml-1 flex-shrink-0" style={{ color: pctText }}>
          {pctSuffix}
        </span>
      )}

      {/* Enrichment indicator */}
      {enriching && (
        <Loader2 size={small ? 10 : 12} className="animate-spin ml-1 flex-shrink-0" style={{ color: '#6B7280' }} />
      )}

      {/* ТЗ-260: бейдж непрочитанных — ПРАВКА №1: 19px, цифра 11px/800 */}
      {(unreadCount ?? 0) > 0 && (
        <button
          type="button"
          title="Непрочитанные по тегу"
          onClick={(e) => {
            e.stopPropagation()
            logAnalyticsEvent('unread_badge_click', { tag_id: tagId, tag_name: label })
            navigate(`/feed?tag=${encodeURIComponent(label)}&unread=1`)
          }}
          className="inline-flex items-center justify-center ml-1 flex-shrink-0"
          style={{
            minWidth: 19,
            height: 19,
            padding: '0 5px',
            borderRadius: 9999,
            background: '#00D4FF',
            color: '#060606',
            fontSize: 11,
            fontWeight: 800,
            boxShadow: '0 0 12px rgba(0,212,255,.35)',
          }}
        >
          {unreadCount}
        </button>
      )}

      {/* Remove button — ПРАВКА №1: был gap-2 + ml-1 (12px суммарно), теперь ровно 4px */}
      <button
        onClick={(e) => {
          e.stopPropagation()
          onRemove()
        }}
        className={`flex items-center justify-center ${small ? 'w-4 h-4' : 'w-5 h-5'} rounded-full text-text-muted hover:text-text-error hover:bg-bg-hover transition-colors duration-150 ml-1`}
        aria-label={`Remove ${label}`}
      >
        <X size={small ? 11 : 14} />
      </button>
    </motion.div>
  )
}
