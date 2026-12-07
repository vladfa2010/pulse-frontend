// Общие типы LMS «Образование» (ТЗ-101) — зеркалят контракт pulse-backend/src/routes/adminEducation.ts

export type CourseType = 'course' | 'situational'
export type CourseStatus = 'draft' | 'published' | 'archived'
export type CourseSize = 'micro' | 'standard' | 'full'
export type CourseVisibility = 'public' | 'hidden'
export type UnlockMode = 'full' | 'drip'
export type CourseBadge = 'new' | 'popular' | 'recommended'
export type LessonKind = 'text' | 'video' | 'video_text'
export type MaterialKind = 'file' | 'link' | 'news'
export type SourceType = 'news' | 'cascade' | 'storyline' | 'topic'
export type EnrollmentSource = 'free' | 'purchase' | 'subscription' | 'admin_grant'

// Подписи kind урока — общие для LessonList и модалки импорта из MD (ТЗ-159).
export const KIND_LABEL: Record<LessonKind, string> = {
  text: 'Текст',
  video: 'Видео',
  video_text: 'Видео + текст',
}

/** Строка таблицы курсов (GET /courses). */
export interface CourseListItem {
  id: string
  slug: string
  title: string
  type: CourseType
  size: CourseSize
  status: CourseStatus
  visibility: CourseVisibility
  price: number
  badges: CourseBadge[]
  cover_url: string | null
  category_id: string | null
  category_name: string | null
  source_type: SourceType | null
  source_news_id: string | null
  is_orphan: boolean
  deleted_at: string | null
  lessons_count: number
  enrollments_count: number
  created_at: string
  updated_at: string
}

export interface TestQuestion {
  q: string
  options: string[]
  correct: number
}

export interface LessonTest {
  id: string
  pass_score: number
  is_blocking: boolean
  questions: TestQuestion[]
}

/** ТЗ-124: CTA-кнопка урока. */
export interface LessonButton {
  label: string
  url: string
  color: 'accent' | 'violet' | 'green' | 'ghost'
  target: 'self' | 'new_tab'
}

export interface Lesson {
  id: string
  position: number
  title: string
  kind: LessonKind
  text_content: string | null
  video_source: string | null
  video_embed_url: string | null
  video_file_url: string | null
  duration_min: number | null
  duration_manual: boolean
  is_free_preview: boolean
  unlock_after_days: number
  test?: LessonTest | null
  /** ТЗ-124: CTA-кнопки урока (0–3, поле урока — работают и для несохранённого). */
  buttons?: LessonButton[]
  /** ТЗ-141: маркеры на плашке урока. materials_count — в обоих payload'ах;
   * has_test/test_is_blocking — только в лёгком list-эндпоинте (полный несёт test). */
  has_test?: boolean
  test_is_blocking?: boolean
  materials_count?: number
  /** ТЗ-251 Задача 12: число дел в блоке урока (summary-ответ курса). */
  todo_count?: number | null
}

export interface Material {
  id: string
  kind: MaterialKind
  title: string
  url: string | null
  news_id: string | null
  is_free: boolean
  position: number
  /** ТЗ-123: null = материал курса, идентификатор = материал урока. */
  lesson_id?: string | null
}

export interface LinkedNews {
  id: string
  slug: string | null
  title_ru: string
  published_at: string | null
}

export interface CourseTag {
  id: string
  label: string
}

export interface PickedSource {
  source_type: SourceType
  id: string
  title: string | null
}

/** Полная карточка курса для редактора (GET /courses/:id). */
export interface CourseCard {
  id: string
  slug: string
  title: string
  description: string | null
  cover_url: string | null
  type: CourseType
  size: CourseSize
  price: number
  badges: CourseBadge[]
  status: CourseStatus
  visibility: CourseVisibility
  subscription_unlock_mode: UnlockMode
  category_id: string | null
  category_name: string | null
  author: string | null
  relevant_until: string | null
  source_type: SourceType | null
  source_news_id: string | null
  source: PickedSource | null
  is_orphan: boolean
  deleted_at: string | null
  created_by: string | null
  /** ТЗ-177: порог косинусной записи предложений (null — выкл). */
  embedding_threshold: number | null
  created_at: string
  updated_at: string
  tariff_ids: string[]
  subscription_enrollments_count: number
  lessons: Lesson[]
  materials: Material[]
  linked_news: LinkedNews[]
  tags: CourseTag[]
}

export interface Category {
  id: string
  name: string
  description: string | null
  position: number
  courses_count: number
}

export interface Plan {
  id: string
  name: string
  price: number
  plan_level: number | null
}

export interface NewsSearchItem {
  id: string
  slug: string | null
  title_ru: string
  published_at: string | null
}

export interface Enrollment {
  user_id: string
  username: string | null
  email: string | null
  is_blocked: boolean
  source: EnrollmentSource
  payment_id: string | null
  created_at: string
  progress: {
    completed_lessons: number
    total_lessons: number
    percent: number
  }
}

export interface UserSearchItem {
  id: string
  email: string
  username: string | null
  is_blocked: boolean
}

export interface TagSearchItem {
  tag_id: string
  tag_name: string
  tag_type: string | null
}

/** Ошибки бэкенда LMS — формат { error: string }. */
export interface EduError extends Error {
  status?: number
}

// ─── Модерация UGC (ТЗ-102) ────────────────────────────────────────────────

/** kind очереди: material — предложенный материал; news-suggestion — предложенная новость. */
export type ModerationKind = 'material' | 'news-suggestion'

export interface ModerationItem {
  kind: ModerationKind
  id: string
  type: 'link' | 'file' | 'news'
  title: string
  /** Для ссылок. */
  url?: string | null
  /** Для файлов — человекочитаемое имя/размер (для кнопки «Скачать»). */
  file_name?: string | null
  file_size?: number | null
  /** Для новостей — заголовок и дата. */
  news_title?: string | null
  news_published_at?: string | null
  course: { id: string; title: string }
  author: { id: string; username: string | null }
  created_at: string
  /** (ТЗ-102 v2) clamd недоступен — файл на проверке, скачивание закрыто. */
  av_unavailable?: boolean
  /** ТЗ-142: история модерации (вкладка «Обработанные»). */
  status?: 'pending' | 'approved' | 'rejected'
  reviewed_at?: string | null
  reviewed_by?: { username: string | null } | null
  reject_reason?: string | null
}

export interface ModerationQueue {
  total: number
  items: ModerationItem[]
}

// ─── Мэтчинг курсов (ТЗ-103) ────────────────────────────────────────────────

/** Источник рекомендации: общий тег / близость эмбеддингов / оба сигнала. */
export type MatchSource = 'tag' | 'embedding' | 'both'

/** Строка course_match_suggestions + join news (GET /courses/:id/suggestions). */
export interface MatchSuggestion {
  id: string
  news: {
    id: string
    slug: string | null
    title: string
    published_at: string | null
    source: string | null
  }
  /** 0..1 от LLM; NULL — LLM не оценивал (дневной лимит), показана только тег-пара. */
  score: number | null
  reason: string | null
  source: MatchSource
  created_at: string
}

/** Событие календаря, сматчившееся с курсом (events-preview, ТЗ-103 v2). */
export interface MatchedCalendarEvent {
  date: string // YYYY-MM-DD (бизнес-дата, МСК)
  title: string
  kind: string
  status: 'confirmed' | 'expected'
  company: string | null
  ticker: string | null
  /** Общие теги курса и события — «причина» мэтча. */
  matched_tags: string[]
}

export interface EventsPreviewResponse {
  events: MatchedCalendarEvent[]
  /** 'no_tags' — у курса нет тегов, мэтчинг не работает. */
  warning?: string
}

// ─── SEO-пересборка (ТЗ-164 Задачи 5–6) ────────────────────────────────────

/** Кто инициировал пересборку: мутация в админке / ручная / авто-heal при старте. */
export type SeoRebuildTrigger = 'mutation' | 'manual' | 'boot'

export interface SeoRebuildLogEntry {
  id: string
  started_at: string
  finished_at: string | null
  status: 'running' | 'ok' | 'error' | string
  courses_count: number | null
  error: string | null
  trigger: SeoRebuildTrigger | string
}

/** Ответ GET /api/admin/education/seo-status. */
export interface SeoStatusResponse {
  /** Дебаунс-таймер висящий или rebuild в полёте. */
  pending: boolean
  /** Последняя запись (любая, включая running). */
  last: SeoRebuildLogEntry | null
  /** До 5 последних завершённых записей (без 'running'), DESC. */
  history: SeoRebuildLogEntry[]
}

// ─── Рантайм-настройки мэтчинга (ТЗ-172) ────────────────────────────────────

/** Ответ GET/PUT /api/admin/education/settings. */
export interface MatchSettingsResponse {
  /** Выключатель LLM-ранкера (рантайм, в БД; применяется в течение ~30 с). */
  match_llm_enabled: boolean
  /** Мастер-флаг env EDUCATION_MATCH_ENABLED — выключен: мэтчинг мёртв целиком. */
  match_master_enabled: boolean
  /** Расход LLM-вызовов ранкера: used — по данным процесса (сброс при рестарте). */
  llm_today: { used: number; limit: number }
}

// ─── Программы (ТЗ-105 v2) ──────────────────────────────────────────────────

/** Строка таблицы программ (GET /paths): любой статус, не удалённые. */
export interface PathListItem {
  id: string
  slug: string
  title: string
  status: CourseStatus
  cover_url: string | null
  courses_count: number
  enrollments_count: number
  created_at: string
}

/** Курс внутри программы (GET /paths/:id → items). */
export interface PathCourseItem {
  course_id: string
  position: number
  title: string
  slug: string
  status: string
  price: number
  /** Курс снят (soft-deleted) — такая строка не сохраняется, выкидывается при PUT. */
  removed: boolean
}

/** Детальная карточка программы (GET /paths/:id). */
export interface PathDetail {
  id: string
  title: string
  slug: string
  description: string
  cover_url: string | null
  status: CourseStatus
  created_at: string
  updated_at: string
  items: PathCourseItem[]
}

/** Результат комбобокса «Добавить курс» (GET /courses-search). */
export interface CourseSearchItem {
  id: string
  title: string
  status: string
  price: number
}

/** ТЗ-180: строка сводной статистики курса (GET /stats/overview). */
export interface EduStatsRow {
  id: string
  title: string
  status: string
  type: string
  lessons_count: number
  enrolled_total: number
  enrolled_period: number
  started_period: number
  /** started_period / enrolled_period; null — нулевая база за период. */
  start_rate: number | null
  completed_total: number
  /** completed_total / enrolled_total; null — ноль записей за всю историю. */
  completion_rate: number | null
  test_attempts_period: number
  /** доля passed=true среди попыток периода; null — попыток не было. */
  test_pass_rate: number | null
  avg_test_score: number | null
  materials_downloads_period: number
  active_learners_7d: number
}

/** ТЗ-180: ответ GET /stats/overview — вся под-вкладка одним запросом. */
export interface EduStatsOverview {
  period_days: number
  generated_at: string
  courses: EduStatsRow[]
  /** ТЗ-195: сводка шеринга уроков (меджик-линк); источник — lesson_shares. */
  sharing: ShareStatsSummary
}

/** ТЗ-195: сводка шеринга (сводная). Период — по дате события (создание /
    открытие / просрочка / конверсия), конверсия фиксируется по дате регистрации. */
export interface ShareStatsSummary {
  links_created: number
  links_created_paid: number
  links_created_free: number
  links_opened: number
  links_expired: number
  conversions: number
  /** конверсия «открытие → регистрация», доля 0..1; null — ноль открытий (конвенция ТЗ-180). */
  conversion_rate: number | null
  top_courses: ShareTopCourse[]
}

/** ТЗ-195: курс из топа сводной статистики шеринга (живые курсы — клик ведёт в детали). */
export interface ShareTopCourse {
  course_id: string
  title: string
  links_created: number
}

/** ТЗ-195: сводка шеринга курса (детальная; просрочек нет — не требовались ТЗ). */
export interface CourseShareStats {
  links_created: number
  links_created_paid: number
  links_created_free: number
  links_opened: number
  conversions: number
  /** конверсия «открытие → регистрация», доля 0..1; null — ноль открытий. */
  conversion_rate: number | null
  top_lessons: ShareTopLesson[]
}

/** ТЗ-195: урок из топа детальной статистики шеринга курса. */
export interface ShareTopLesson {
  lesson_id: string
  title: string
  position: number
  links_created: number
  links_opened: number
  conversions: number
}

/** ТЗ-181: воронка курса (enrolled — за всю историю, started — события ТЗ-179). */
export interface CourseStatsFunnel {
  enrolled: number
  started: number
  halfway: number
  completed: number
}

/** ТЗ-181: день таймлайна активности; бэк отдаёт только ненулевые дни. */
export interface CourseStatsTimelineDay {
  day: string
  lesson_started: number
  test_attempt: number
  material_downloaded: number
  lesson_completed: number
}

export interface CourseStatsActive {
  user_id: string
  username: string | null
  email: string | null
  last_event_at: string
  events_7d: number
}

/** ТЗ-181 Задача 2: завальный вопрос (wrong_rate = доля неверных ответов). */
export interface CourseStatsPerQuestion {
  q: string
  attempts: number
  wrong_rate: number | null
}

export interface CourseStatsLesson {
  id: string
  position: number
  title: string
  completed: number
  /** completed / enrolled; null — ноль записей (конвенция ТЗ-180). */
  pct_of_enrolled: number | null
  /** медианный день завершения относительно записи (0 — день записи). */
  median_day: number | null
  /** доля завершивших минус доля предыдущего урока; первый урок — null. */
  drop_vs_prev: number | null
  test_attempts: number
  test_pass_rate: number | null
  avg_score: number | null
  per_question: CourseStatsPerQuestion[]
}

export interface CourseStatsMaterial {
  id: string
  title: string
  kind: string
  lesson_id: string | null
  downloads: number
}

/** ТЗ-181: ответ GET /courses/:id/stats — весь детальный экран одним запросом. */
export interface CourseStats {
  course: {
    id: string
    title: string
    status: CourseStatus
    type: string
    lessons_count: number
    created_at: string
  }
  period_days: number
  generated_at: string
  funnel: CourseStatsFunnel
  sources: Record<string, number>
  activity_timeline: CourseStatsTimelineDay[]
  active_7d: CourseStatsActive[]
  lessons: CourseStatsLesson[]
  materials: CourseStatsMaterial[]
  /** ТЗ-195: шеринг уроков курса (меджик-линк); источник — lesson_shares. */
  sharing: CourseShareStats
}
