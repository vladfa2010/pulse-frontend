import { useCallback, useEffect, useState } from 'react'
import { useToast } from '@/hooks/useToast'
import CategoriesModal from '@/components/admin/education/CategoriesModal'
import CourseEditor from '@/components/admin/education/CourseEditor'
import CourseTable from '@/components/admin/education/CourseTable'
import CreateCourseModal from '@/components/admin/education/CreateCourseModal'
import ModerationPanel from '@/components/admin/education/ModerationPanel'
import StatsPanel from '@/components/admin/education/StatsPanel'
import FilesPanel from '@/components/admin/education/FilesPanel'
import ExpansionReportsTable from '@/components/admin/education/ExpansionReportsTable' // ТЗ-263
import ExpansionsPane from '@/components/admin/education/ExpansionsPane' // ТЗ-269
import PathSection from '@/components/admin/education/PathSection'
import { archiveCourse, fetchCourse, fetchCourses, publishCourse, restoreCourse } from '@/components/admin/education/api'
import { fetchAdminExpansionsUnseenCount } from '@/lib/educationApi'
import SeoStatusBlock from '@/components/admin/education/SeoStatusBlock'
import MatchSettingsBlock from '@/components/admin/education/MatchSettingsBlock'
import { C } from '@/components/admin/education/ui'
import type { CourseCard, CourseListItem } from '@/components/admin/education/types'

// Таб «Образование» админки (ТЗ-101): список курсов ↔ редактор.
// ТЗ-102: под-вкладка «На проверке (N)» — очередь модерации UGC; счётчик pending
// поднимаем наверх в Admin.tsx (бейдж на самом табе).

type EduSubTab = 'courses' | 'moderation' | 'stats' | 'files' | 'reports' | 'materials' // ТЗ-263 жалобы; ТЗ-269 материалы

export default function EducationTab({
  onModerationCount,
}: {
  onModerationCount?: (total: number) => void
}) {
  const { toast, toastError } = useToast()
  const [subTab, setSubTab] = useState<EduSubTab>('courses')
  const [courses, setCourses] = useState<CourseListItem[]>([])
  const [orphanCount, setOrphanCount] = useState(0)
  const [loading, setLoading] = useState(true)
  const [orphanOnly, setOrphanOnly] = useState(false)
  const [includeDeleted, setIncludeDeleted] = useState(false)
  const [showCreate, setShowCreate] = useState(false)
  const [showCats, setShowCats] = useState(false)
  const [editingId, setEditingId] = useState<string | null>(null)
  const [card, setCard] = useState<CourseCard | null>(null)
  const [moderationCount, setModerationCount] = useState(0)
  const [materialsUnseen, setMaterialsUnseen] = useState(0)

  // ТЗ-269: лёгкий счётчик непросмотренных материалов для пилюли «Материалы»
  useEffect(() => {
    fetchAdminExpansionsUnseenCount()
      .then(d => setMaterialsUnseen(Number(d?.unseen_count) || 0))
      .catch(() => {})
  }, [])

  const load = useCallback(async () => {
    setLoading(true)
    try {
      const list = await fetchCourses({ orphans: orphanOnly, includeDeleted })
      setCourses(list)
      if (!orphanOnly) {
        fetchCourses({ orphans: true })
          .then(o => setOrphanCount(o.length))
          .catch(() => {})
      } else {
        setOrphanCount(list.length)
      }
    } catch (err: any) {
      toastError(err?.message || 'Не удалось загрузить курсы')
    } finally {
      setLoading(false)
    }
  }, [orphanOnly, includeDeleted, toastError])

  useEffect(() => {
    load()
  }, [load])

  const handleModerationCount = useCallback(
    (total: number) => {
      setModerationCount(total)
      onModerationCount?.(total)
    },
    [onModerationCount],
  )

  const openEditor = async (id: string) => {
    try {
      setCard(await fetchCourse(id))
      setEditingId(id)
    } catch (err: any) {
      toastError(err?.message || 'Не удалось открыть курс')
    }
  }

  // ТЗ-269: переход из глобальной витрины «Материалы» — сначала под-вкладка
  // «Курсы» (редактор рендерится только там), затем открытие курса.
  const openCourseFromMaterials = (id: string) => {
    setSubTab('courses')
    openEditor(id)
  }

  const closeEditor = () => {
    setEditingId(null)
    setCard(null)
    load()
  }

  const simpleAction = async (
    c: CourseListItem,
    fn: () => Promise<unknown>,
    successMsg: string,
  ) => {
    try {
      await fn()
      await load()
      if (editingId === c.id) setCard(await fetchCourse(c.id).catch(() => null))
      toast(successMsg, 'success')
    } catch (err: any) {
      // 409 «курс с активными покупками, только архив», 422 publish — текстом бэкенда.
      toastError(err?.message || 'Операция не удалась')
    }
  }

  return (
    <div>
      {/* ТЗ-164 Задача 6: статус SEO-пересборки — над списком курсов и под-вкладками. */}
      <SeoStatusBlock />

      {/* ТЗ-172: выключатель LLM-ранкера мэтчинга + расход суточных вызовов. */}
      <MatchSettingsBlock />

      {/* Под-вкладки (ТЗ-102): курсы и очередь модерации UGC. */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 20 }}>
        {(
          [
            { id: 'courses', label: 'Курсы', count: 0 },
            { id: 'moderation', label: 'На проверке', count: moderationCount },
            { id: 'stats', label: 'Статистика', count: 0 },
            { id: 'files', label: 'Файлы', count: 0 },
            { id: 'reports', label: 'Жалобы', count: 0 },
            { id: 'materials', label: 'Материалы', count: materialsUnseen },
          ] as { id: EduSubTab; label: string; count: number }[]
        ).map(t => {
          const on = subTab === t.id
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setSubTab(t.id)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 7,
                height: 32,
                padding: '0 14px',
                borderRadius: 999,
                fontFamily: 'inherit',
                fontSize: 12,
                fontWeight: 600,
                letterSpacing: '.05em',
                cursor: 'pointer',
                transition: 'all .2s',
                background: on ? C.bgHover : 'transparent',
                color: on ? C.accent : C.textMuted,
                border: on ? '1px solid rgba(0,212,255,.5)' : `1px solid ${C.border}`,
              }}
            >
              {t.label}
              {t.count !== undefined && t.count > 0 && (
                <span
                  style={{
                    minWidth: 18,
                    height: 18,
                    padding: '0 5px',
                    borderRadius: 999,
                    background: C.accent,
                    color: '#060606',
                    fontSize: 10,
                    fontWeight: 700,
                    display: 'inline-grid',
                    placeItems: 'center',
                    lineHeight: 1,
                  }}
                >
                  {t.count}
                </span>
              )}
            </button>
          )
        })}
      </div>

      {subTab === 'courses' && (
        <>
          <CourseTable
            courses={courses}
            loading={loading}
            orphanCount={orphanCount}
            orphanOnly={orphanOnly}
            onToggleOrphan={() => setOrphanOnly(v => !v)}
            includeDeleted={includeDeleted}
            onToggleIncludeDeleted={() => setIncludeDeleted(v => !v)}
            onReload={load}
            onOpenCourse={openEditor}
            onOpenCreate={() => setShowCreate(true)}
            onOpenCategories={() => setShowCats(true)}
            onPublish={c => simpleAction(c, () => publishCourse(c.id), 'Курс опубликован — виден на витрине')}
            onArchive={c => simpleAction(c, () => archiveCourse(c.id), 'Курс в архиве: с витрины убран, ученики доступ сохраняют')}
            onRestore={c => simpleAction(c, () => restoreCourse(c.id), 'Курс восстановлен')}
            toast={toast}
          />

          {editingId && card && (
            <CourseEditor
              course={card}
              toast={toast}
              onClose={closeEditor}
              onUpdated={setCard}
              onReloadList={load}
            />
          )}

          {/* ТЗ-105 v2: управление программами (из курсов) — таблица + инлайн-редактор. */}
          <PathSection toast={toast} toastError={toastError} />

          <CreateCourseModal
            open={showCreate}
            onClose={() => setShowCreate(false)}
            onCreated={load}
            toast={toast}
          />

          <CategoriesModal
            open={showCats}
            onClose={() => setShowCats(false)}
            onChanged={load}
            toast={toast}
          />
        </>
      )}

      {subTab === 'moderation' && (
        <ModerationPanel onCountChange={handleModerationCount} />
      )}

      {/* ТЗ-180: под-вкладка «Статистика». Панель держится смонтированной (display:none),
          чтобы повторные переключения вкладок не дёргали сеть — ленивая загрузка один раз. */}
      <div style={{ display: subTab === 'stats' ? 'block' : 'none' }}>
        <StatsPanel onOpenCourse={openEditor} toast={toast} toastError={toastError} />
      </div>

      {/* ТЗ-199: под-вкладка «Файлы» — галерея storage LMS с корзиной.
          Тот же keep-mounted паттерн, что у «Статистики». */}
      <div style={{ display: subTab === 'files' ? 'block' : 'none' }}>
        <FilesPanel onOpenCourse={openEditor} toast={toast} toastError={toastError} />
      </div>
      {subTab === 'reports' && (
        <div style={{ padding: '0 4px' }}>
          <ExpansionReportsTable onOpenCourse={openEditor} />
        </div>
      )}
      {subTab === 'materials' && (
        <ExpansionsPane
          courseId={null}
          onOpenCourse={openCourseFromMaterials}
          onSeen={() => setMaterialsUnseen(n => Math.max(0, n - 1))}
          toast={toast}
        />
      )}
    </div>
  )
}
