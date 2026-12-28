import ChannelIngestTab from './ChannelIngestTab'

// ТЗ-184: вкладка «TG-каналы» — новостной контур инжеста TG-каналов через RSS
// tgparsere (эпик ТЗ-182, этап 1). API-баз /api/admin/tg-channels, типы
// автора: Брокер/Компания/Блогер/Госструктура.

const AUTHOR_TYPES = [
  { value: 'broker', label: 'Брокер', color: '#06B6D4' },
  { value: 'company', label: 'Компания', color: '#9CA3AF' },
  { value: 'blogger', label: 'Блогер', color: '#A855F7' },
  { value: 'gov', label: 'Госструктура', color: '#3B82F6' },
]

export default function TgChannelsTab() {
  return (
    <ChannelIngestTab
      apiBase="/api/admin/tg-channels"
      title="TG-каналы"
      description="Инжест TG-каналов через RSS tgparsere: immutable-архив постов, синк каждые 5 минут."
      authorTypes={AUTHOR_TYPES}
    />
  )
}
