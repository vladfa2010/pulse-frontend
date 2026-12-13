/** приветствие по времени суток — радио знает, когда юзер пришёл.
 *  Порт radio-app/src/lib/greeting.ts (ТЗ-44 задача 2; ТЗ-256 задачи 2–5). */
import { pluralNews, unreadWord } from './plural'

export function timeOfDay(d = new Date()): 'night' | 'morning' | 'day' | 'evening' {
  const h = d.getHours()
  if (h >= 5 && h < 12) return 'morning'
  if (h >= 12 && h < 18) return 'day'
  if (h >= 18 && h < 24) return 'evening'
  return 'night'
}

const HELLO: Record<string, string> = {
  morning: 'Доброе утро',
  day: 'Добрый день',
  evening: 'Добрый вечер',
  night: 'Доброй ночи',
}

const DAY_WORD: Record<string, string> = {
  morning: 'утро',
  day: 'день',
  evening: 'вечер',
  night: 'ночь',
}

const DOW = [
  'воскресенье',
  'понедельник',
  'вторник',
  'среда',
  'четверг',
  'пятница',
  'суббота',
]

const MOOD: Record<string, string[]> = {
  morning: [
    'Пока вы пили кофе, лента не спала.',
    'Рынки уже проснулись — давайте наверстаем.',
    // ТЗ-256 задача 3: живость утреннего пула
    'Пока вы пили чай, лента не спала.',
    'Пока вы пили утренний стакан воды, лента не спала.',
    'Утренняя смена эфира на месте.',
  ],
  day: ['Середина дня — самое время свериться с лентой.', 'Дневная смена эфира на месте.'],
  evening: [
    'Подводим итоги дня — собрал для вас главное.',
    'Вечерний эфир: пока вы были заняты, новости копились.',
  ],
  night: [
    'Ночной эфир — для тех, кто следит за рынками без пауз.',
    'Ночью лента тише, но важное всё равно случается.',
  ],
}

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)]
}

/** ТЗ-258: выбрать случайный MOOD один раз и заморозить на открытие-сессию,
 *  чтобы прогрессивная догрузка IMOEX/календаря не меняла ключ приветствия. */
export function pickMood(d = new Date()): string {
  return pick(MOOD[timeOfDay(d)])
}

/** одно слово приветствия для вставки в реплики */
export function helloWord(d = new Date()): string {
  return HELLO[timeOfDay(d)]
}

/** короткое приветствие для шапки */
export function greetingShort(d = new Date()): string {
  return `${DAY_WORD[timeOfDay(d)]} · ${DOW[d.getDay()]}`
}

/** голосовое приветствие при запуске эфира
 *  ТЗ-64: isLoggedIn — гостю добавляется CTA-блок про персонализацию.
 *  ТЗ-256 задачи 2/4/5: moodOverride (утренняя/вечерняя сводка каскадов вместо MOOD),
 *  плюрализация непрочитанных и связка pickedCount из unreadCount.
 *  ТЗ-259: у гостя свои формулировки состояния/счётчика (без «у вас непрочитанных»). */
export function buildGreeting(
  unreadCount: number,
  pickedCount: number,
  d = new Date(),
  isLoggedIn = true,
  moodOverride?: string
): string {
  const time = d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })
  // ТЗ-62: «ПУЛЬС» кириллицей — TTS читает как русское слово; латиница PULSE
  // уезжала в англо-подобное прочтение.
  const hello = `${HELLO[timeOfDay(d)]}! С вами радио ПУЛЬС. Сегодня ${DOW[d.getDay()]}, на часах ${time}.`
  const mood = moodOverride ?? pick(MOOD[timeOfDay(d)])
  const guestCount = pickedCount > 0 ? pickedCount : unreadCount
  const state = !isLoggedIn
    ? guestCount > 0
      ? `Собрал ${guestCount} ${pluralNews(guestCount)} — начну с самого важного.`
      : 'Смотрю без персонализации — расскажу, что происходит на рынке в целом.'
    : unreadCount <= 0
      ? 'Нового для вас пока нет — можно расслабиться. Но мы обсудим, что происходит в мире.'
      : unreadCount === pickedCount
        ? `У вас ${unreadCount} ${unreadWord(unreadCount)} — зачитаю все.`
        : `Собрал для вас ${pickedCount} главных из ваших ${unreadCount} ${unreadWord(unreadCount)}. Начну с самого важного.`
  // ТЗ-64 / ТЗ-259: гостевой CTA — отдельный блок ПОСЛЕ стандартного приветствия.
  // Sound tag <#0.5#> — пауза speech-2.8-hd (ТЗ-61) между аргументом и punchline.
  // Текст входит в ключ mp3-кеша — смена паузы просто родит новый ключ.
  const guestCta = isLoggedIn
    ? ''
    : ' Войдите в аккаунт — будет персональная подборка под ваши интересы. ' +
      'Так мы сэкономим ваше время, <#0.5#> а время — это деньги. ' +
      'Без входа тоже послушаем: разберу главное по рынку в целом.'
  return `${hello} ${mood} ${state}${guestCta}`
}
