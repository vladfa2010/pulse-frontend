import ChannelIngestTab from './ChannelIngestTab'

// ТЗ-294: вкладка «TG-мнения» — контур «Мнения» (брокеры + инфлюенсеры) в
// отдельной БД pulse_opinions (эпик ТЗ-182, этап 2). API-баз
// /api/admin/opinion-channels; типы автора = новостный набор + Инфлюенсер.
// Дизайн/UX общие с TgChannelsTab (ChannelIngestTab).

const AUTHOR_TYPES = [
  { value: 'broker', label: 'Брокер', color: '#06B6D4' },
  { value: 'influencer', label: 'Инфлюенсер', color: '#F59E0B' },
  { value: 'company', label: 'Компания', color: '#9CA3AF' },
  { value: 'blogger', label: 'Блогер', color: '#A855F7' },
  { value: 'gov', label: 'Госструктура', color: '#3B82F6' },
]

export default function OpinionChannelsTab() {
  return (
    <ChannelIngestTab
      apiBase="/api/admin/opinion-channels"
      title="TG-мнения"
      description="Контур «Мнения»: брокерская аналитика и инфлюенсеры, отдельная БД pulse_opinions, синк :01/:06 каждые 5 минут."
      authorTypes={AUTHOR_TYPES}
    />
  )
}
