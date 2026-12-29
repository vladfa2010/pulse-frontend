import { useState } from 'react'
import ChannelIngestTab from './ChannelIngestTab'
import TgAnalysisSubTab from './TgAnalysisSubTab'

// ТЗ-184: вкладка «TG-каналы» — новостной контур инжеста TG-каналов через RSS
// tgparsere (эпик ТЗ-182, этап 1). API-баз /api/admin/tg-channels, типы
// автора: Брокер/Компания/Блогер/Госструктура.
// ТЗ-185: подвкладки «Каналы» (инжест, ТЗ-184) и «Аналитика» (LLM-слой:
// сводка по типам, сентимент по каналам, топ тем, ручной backfill).

const AUTHOR_TYPES = [
  { value: 'broker', label: 'Брокер', color: '#06B6D4' },
  { value: 'company', label: 'Компания', color: '#9CA3AF' },
  { value: 'blogger', label: 'Блогер', color: '#A855F7' },
  { value: 'gov', label: 'Госструктура', color: '#3B82F6' },
]

export default function TgChannelsTab() {
  const [subTab, setSubTab] = useState<'channels' | 'analytics'>('channels')

  const subTabBtn = (key: 'channels' | 'analytics', label: string) => (
    <button
      onClick={() => setSubTab(key)}
      className="px-3 py-1.5 rounded-lg text-xs transition-colors"
      style={{
        backgroundColor: subTab === key ? '#111111' : 'transparent',
        color: subTab === key ? '#FFFFFF' : '#6B7280',
        border: subTab === key ? '1px solid #222222' : '1px solid transparent',
      }}
    >
      {label}
    </button>
  )

  return (
    <div>
      <div className="flex gap-1 mb-4">
        {subTabBtn('channels', 'Каналы')}
        {subTabBtn('analytics', 'Аналитика')}
      </div>
      {subTab === 'channels' ? (
        <ChannelIngestTab
          apiBase="/api/admin/tg-channels"
          title="TG-каналы"
          description="Инжест TG-каналов через RSS tgparsere: immutable-архив постов, синк каждые 5 минут."
          authorTypes={AUTHOR_TYPES}
        />
      ) : (
        <TgAnalysisSubTab />
      )}
    </div>
  )
}
