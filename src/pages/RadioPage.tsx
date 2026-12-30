/**
 * =============================================================================
 * PULSE — Страница радио (ТЗ-43 каркас + ТЗ-44 UI и голос)
 * =============================================================================
 *
 * Эфир поверх данных ТЗ-43 (лента непрочитанных по тегам + SSE + календарь):
 *   - гость → CTA в модалку логина; юзер без тегов → заглушка «Радио молчит»
 *     + общее саммари (воронка в /portfolio);
 *   - консоль эфира — 10 компонентов components/radio/ (ТЗ-44, порт
 *     прототипа radio-app на тему Pulse);
 *   - запуск эфира: приветствие (время суток, день, настроение, счётчик) →
 *     ближайшее событие календаря → непрочитанные по убыванию score
 *     (лимит 5/8/12 из локального конфига), label «эфир · N из M»;
 *   - фон: SSE-новость → подсветка 4 с + пилик (score ≥ 8.5 — тройной) →
 *     авточтение при blocks.autoRead (юзерская настройка, ТЗ-46; серверного
 *     флага авточтения больше нет — серверный kill-switch радио целиком
 *     radio_service_enabled → заглушка «Радио временно отключено»);
 *   - саммари: «Моё» → /api/user/summary?hours=12, «Рынка» →
 *     /api/user/summary-global (кэш 6 ч, повтор без refresh=1; клиентские
 *     buildPersonalSummary/buildMarketSummary — фолбэк при недоступности LLM);
 *   - прочитанность: прослушанное = прочитано (все источники: эфир, авточтение,
 *     по запросу); пометка по натуральному завершении карточки — пауза/стоп/скип
 *     не помечают (ТЗ-262). Через useSpeech.onEntryEnd → POST /api/news/:id/read;
 *     автопоток SSE работает только в активном эфире (started && !userStopped && current);
 *   - ТЗ-50/51: до первого запуска колонка ленты под блюр-оверлеем с большой
 *     Liquid Glass-кнопкой play (снимается только play, флаг localStorage
 *     radio-started-v1); нижний плеер скрыт до первого старта, после — живёт
 *     всегда (idle = точка перезапуска после reload); ♪ в плеере — пауза
 *     фоновой музыки (состояние из MusicContext, единый useMusicOnIdle).
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Link } from 'react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/lib/api'
import { useAuth } from '@/hooks/useAuth'
import { useRadioConfig } from '@/hooks/useRadioConfig'
import { useRadioSse } from '@/hooks/useRadioSse'
import { useSpeechContext } from '@/contexts/SpeechContext'
import { useFinamWatchlist } from '@/hooks/useFinamWatchlist'
import { useRadioLocalConfig } from '@/hooks/useRadioLocalConfig'
import { fetchUserTags, buildTagMap } from '@/lib/radio/tagMap'
import { adaptPulseToNewsItem } from '@/lib/radio/newsAdapter'
import { adaptCalendarToday, buildCalendarSegments, nextEventLine } from '@/lib/radio/calendarAdapter'
import { getCalendar } from '@/lib/calendarApi'
import { buildGreeting, pickMood } from '@/lib/radio/greeting'
import { pluralSources } from '@/lib/radio/plural'
import { beep, beepCritical, unlockAudio } from '@/lib/radio/sound'
import { playSfxCueFromLibrary } from '@/lib/radio/sfx' // TZ71: SFX-библиотека
import {
  buildPersonalSummary,
  buildGuestPersonalSummary,
  buildMarketSummary,
  buildQuotesSegments,
  type MarketSummary,
} from '@/lib/radio/summary'
import { fetchMarketCached } from '@/lib/radio/fetchMarketCached'
import { fetchMarketDialog } from '@/lib/radio/fetchMarketDialog'
import {
  fetchViralTop,
  buildViralSegments,
  fetchMorningViralBrief,
  fetchMorningViralFallback,
  fetchTodayCascadesGreeting,
  type ViralTopItem,
} from '@/lib/radio/viralAdapter'
import {
  fetchIndexQuote,
  buildIndexSegments,
  type IndexQuoteData,
} from '@/lib/radio/adapters/indexAdapter'
import { buildBucketStep } from '@/lib/radio/adapters/bucketsAdapter'
import {
  buildOpeningBlock,
  pickBroadcastNews,
  withOpeningMeta,
  type OpeningBlock,
} from '@/lib/radio/openingBlock'
import { loadMp3, getMinimaxVoiceParams } from '@/lib/radio/mp3Cache'
import { sanitizeForTts } from '@/lib/radio/ttsSanitizer'
import { Header } from '@/components/radio/Header'
import { TickerBar } from '@/components/radio/TickerBar'
import { Watchlist } from '@/components/radio/Watchlist'
import { NewsFeed } from '@/components/radio/NewsFeed'
import { QueuePanel } from '@/components/radio/QueuePanel'
import { CalendarPanel } from '@/components/radio/CalendarPanel'
import { SummaryBar } from '@/components/radio/SummaryBar'
import { GlobalPlayerBar } from '@/components/radio/GlobalPlayerBar'
import { SettingsPanel } from '@/components/radio/SettingsPanel'
import { AdminPanel } from '@/components/radio/AdminPanel'
import { FeedBlurOverlay } from '@/components/radio/FeedBlurOverlay'
import { useMusic } from '@/contexts/MusicContext'
import type { NewsArticle, BucketPayload } from '@/types/news'
import type { RadioNewsItem, RadioCalendarEvent, RadioReadMode, RadioSegment } from '@/types/radio'

const FRESH_HIGHLIGHT_MS = 4000
const MAX_FEED = 40
/** ТЗ-47: после запуска эфира авто-поток молчит 30 с (приветствие не перебивается) */
const AUTOREAD_COOLDOWN_MS = 30_000

function validMode(v: unknown): RadioReadMode {
  return v === 'text' || v === 'reflect' || v === 'podcast' ? v : 'reflect'
}

/** ТЗ-50: блюр-оверлей ленты снимается только кнопкой play — флаг персистентен */
const STARTED_KEY = 'radio-started-v1'
function loadStarted(): boolean {
  try {
    return localStorage.getItem(STARTED_KEY) === '1'
  } catch {
    return false
  }
}

export default function RadioPage() {
  const { isLoggedIn } = useAuth()
  const serverConfig = useRadioConfig()
  const queryClient = useQueryClient()
  const { config, update, toggleBlock, reset } = useRadioLocalConfig()
  const watchlist = useFinamWatchlist(isLoggedIn)
  const quotes = watchlist.quotes
  // ТЗ-56: live = данные свежие и онлайн (Finam, не Binance)
  const live = !watchlist.offline && watchlist.lastUpdate !== null

  // ─── Теги юзера → tagMap + id-set (стабильные ссылки для SSE) ───
  const { data: userTags = [], isSuccess: tagsLoaded } = useQuery({
    queryKey: ['radio', 'tags'],
    queryFn: fetchUserTags,
    enabled: isLoggedIn,
    staleTime: 5 * 60 * 1000,
  })
  const tagMap = useMemo(() => buildTagMap(userTags), [userTags])
  const userTagIds = useMemo(() => new Set(userTags.map((t) => t.tag_id)), [userTags])
  const userTagNames = useMemo(() => userTags.map((t) => t.tag_name), [userTags])

  // ─── Лента: непрочитанные по тегам (GET /api/news) ───
  const { data: userFeedResponse } = useQuery({
    queryKey: ['radio', 'feed'],
    queryFn: async (): Promise<{ articles: NewsArticle[]; buckets?: BucketPayload[] }> =>
      (await api.get('/news')) as { articles: NewsArticle[]; buckets?: BucketPayload[] },
    enabled: isLoggedIn && userTags.length > 0,
    staleTime: 30 * 1000,
  })
  // ─── ТЗ-260 Задача 1: гостевая лента из публичного GET /api/news/global ───
  const { data: guestFeedResponse, isError: guestFeedError } = useQuery({
    queryKey: ['radio', 'feed', 'global'],
    queryFn: async (): Promise<{ articles: NewsArticle[]; buckets?: BucketPayload[] }> =>
      (await api.get('/news/global')) as { articles: NewsArticle[]; buckets?: BucketPayload[] },
    enabled: !isLoggedIn,
    staleTime: 30 * 1000,
  })
  const feedResponse = isLoggedIn ? userFeedResponse : guestFeedResponse
  const rawArticles = feedResponse?.articles ?? []
  // ТЗ-256 задача 16: закрытые непросмотренные бакеты из того же ответа /api/news (у гостя пусто)
  const radioBuckets = feedResponse?.buckets ?? []
  const baseFeed = useMemo(
    () => rawArticles.map((a) => adaptPulseToNewsItem(a, userTagIds, tagMap)),
    [rawArticles, userTagIds, tagMap]
  )

  // ─── Календарь сегодня ───
  // ТЗ-64: endpoint /api/calendar публичный — греем и для гостя (шаг 5 эфира).
  const { data: calendar } = useQuery({
    queryKey: ['radio', 'calendar'],
    queryFn: getCalendar,
    retry: 0,
    staleTime: 30 * 60 * 1000,
  })
  const calendarEvents: RadioCalendarEvent[] = useMemo(
    () => (calendar ? adaptCalendarToday(calendar) : []),
    [calendar]
  )

  // ─── Локальный стейт ленты (ТЗ-43) ───
  const [liveItems, setLiveItems] = useState<RadioNewsItem[]>([])
  const [freshIds, setFreshIds] = useState<Record<string, number>>({})
  const [readIds, setReadIds] = useState<ReadonlySet<string>>(new Set())
  const seenIdsRef = useMemo(() => new Set<string>(), [])
  const [globalSummary, setGlobalSummary] = useState<string | null>(null)
  const [summaryLoading, setSummaryLoading] = useState(false)

  // ─── Режим эфира на сессию (дефолт — серверный флаг radio_default_mode) ───
  const [modeTouched, setModeTouched] = useState(false)
  const [readMode, setReadModeState] = useState<RadioReadMode>('reflect')
  useEffect(() => {
    if (!modeTouched) setReadModeState(validMode(serverConfig.radio_default_mode))
  }, [serverConfig, modeTouched])
  const setReadMode = useCallback((m: RadioReadMode) => {
    setModeTouched(true)
    setReadModeState(m)
  }, [])
  const [soundOn, setSoundOn] = useState(true)
  const [adminOpen, setAdminOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  // ТЗ-50/51: эфир уже запускался (персистентно) — после этого оверлей не
  // показываем никогда, а нижний плеер живёт всегда (idle = точка перезапуска)
  const [started, setStarted] = useState(loadStarted)

  // ─── Саммари рынка ───
  // ТЗ-55: два источника. `marketCached` — read-only кэш крона (бесплатно,
  // 0 LLM, обновляется раз в 6ч; доступен с ~3 мин после boot VDS). `marketFresh`
  // — свежий обзор от LLM (1 Kimi-запрос при накоплении порога свежих).
  const [freshAcc, setFreshAcc] = useState(0)
  const [marketCached, setMarketCached] = useState<MarketSummary | null>(null)
  const [marketFresh, setMarketFresh] = useState<MarketSummary | null>(null)
  // ТЗ-57: диалог общей сводки (host+guest, Minimax chat, кэш 6ч на бэке).
  // Стейт здесь (до startBroadcast) — шаг 2 эфира читает его в deps useCallback.
  const [marketDialog, setMarketDialog] = useState<RadioSegment[] | null>(null)
  // ТЗ-251: топ виральных каскадов за сегодня (кэш 60 с на адаптере)
  const [viralTop, setViralTop] = useState<ViralTopItem[] | null>(null)
  // ТЗ-256: шаг 1.5 (IMOEX) и утренняя/вечерняя сводка каскадов для приветствия
  const [indexQuote, setIndexQuote] = useState<IndexQuoteData | null>(null)
  const [todayCascadesLine, setTodayCascadesLine] = useState<string | null>(null)
  /** ТЗ-256 задача 10: начало интервала накопления freshAcc (для темпа саммари) */
  const freshSinceRef = useRef(Date.now())
  // ТЗ-258: warm-start снэпшот открытия. Собирается один раз в idle до первого ▶
  // (после settle сводки каскадов); на клике текст НЕ пересобирается — иначе ключ
  // mp3Cache разойдётся с прелоадом (в т.ч. из-за случайного MOOD).
  const openingSessionRef = useRef<{ date: Date; built: boolean; consumed: boolean }>({
    date: new Date(),
    built: false,
    consumed: false,
  })
  const openingRef = useRef<OpeningBlock | null>(null)
  const [cascadesGreetingSettled, setCascadesGreetingSettled] = useState(false)

  // ─── Прочитанность: прослушанное = прочитано (ТЗ-262) — пометка по завершении карточки ───
  // ТЗ-50: после POST /read — дебаунс-инвалидация ['radio','feed'], иначе счётчик
  // «непрочитано» в плеере показывает старое значение из кэша (2 мин staleTime).
  const invalidateFeedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const scheduleFeedInvalidate = useCallback(() => {
    if (invalidateFeedTimerRef.current) clearTimeout(invalidateFeedTimerRef.current)
    invalidateFeedTimerRef.current = setTimeout(() => {
      queryClient.invalidateQueries({ queryKey: ['radio', 'feed'] })
      // ТЗ-260 Задача 7: прослушанное = прочитанное — бейджи облака тоже
      queryClient.invalidateQueries({ queryKey: ['tagUnreadCounts'] })
    }, 1000)
  }, [queryClient])
  useEffect(
    () => () => {
      if (invalidateFeedTimerRef.current) clearTimeout(invalidateFeedTimerRef.current)
    },
    []
  )
  // ТЗ-50: рефетч ленты при возврате на вкладку — актуальный счётчик
  useEffect(() => {
    const onFocus = () => {
      queryClient.invalidateQueries({ queryKey: ['radio', 'feed'] })
    }
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [queryClient])

  const handleEntryEnd = useCallback((id: string) => {
    // ТЗ-251/ТЗ-52: дослушанный свёрнутый каскад помечает прочитанными все id группы,
    // иначе перепечатки останутся «непрочитанными» и накопятся.
    const item = feedRef.current.find((n) => n.id === id)
    const idsToMark = new Set<string>([id])
    if (item?.clusterId && (item.clusterSize ?? 0) > 1) {
      for (const n of feedRef.current) {
        if (n.clusterId === item.clusterId) idsToMark.add(n.id)
      }
    }
    setReadIds((prev) => {
      const next = new Set(prev)
      let changed = false
      for (const nid of idsToMark) {
        if (!next.has(nid)) {
          next.add(nid)
          changed = true
        }
      }
      return changed ? next : prev
    })
    // ТЗ-260 Задача 2: гостю POST /news/:id/read не шлём (401-шторм) — только локальная пометка на сессию
    if (!isLoggedIn) return
    // POST /read для каждого id (параллельно, с откатом при ошибке)
    Promise.allSettled([...idsToMark].map((nid) => api.post(`/news/${nid}/read`, {})))
      .then((results) => {
        const failed = results.some((r) => r.status === 'rejected')
        if (failed) {
          setReadIds((prev) => {
            const next = new Set(prev)
            for (const nid of idsToMark) next.delete(nid)
            return next
          })
        } else {
          scheduleFeedInvalidate()
        }
      })
  }, [scheduleFeedInvalidate, isLoggedIn])

  const speech = useSpeechContext()
  // ТЗ-51: единственный экземпляр useMusicOnIdle живёт в MusicProvider (App) —
  // здесь только читаем состояние (нет второго idle-эффекта)
  const music = useMusic()

  // ТЗ-51 задача 5: любой старт речи (большая кнопка, саммари-кнопки — они
  // вне колонки ленты и кликабельны под оверлеем, «▶ читать» у новости)
  // считается запуском радио: оверлей после этого больше не показываем
  useEffect(() => {
    if (!started && speech.isSpeaking) {
      try {
        localStorage.setItem(STARTED_KEY, '1')
      } catch {
        /* приватный режим — просто покажем idle-бар */
      }
      setStarted(true)
    }
  }, [started, speech.isSpeaking])

  // ТЗ-67: speech живёт в SpeechProvider (App). Опции зависят от RadioPage —
  // прокидываем их в общий экземпляр через updateOptions (паттерн latest-ref).
  useEffect(() => {
    speech.updateOptions({
      onEntryEnd: (item) => handleEntryEnd(item.id),
      // ТЗ-46: kill-switch сработал на 503 → инвалидируем конфиг, страница
      // перечитает флаги и покажет заглушку «Радио временно отключено»
      onServiceDisabled: () => {
        queryClient.invalidateQueries({ queryKey: ['radio', 'config'] })
      },
      provider: serverConfig.radio_voice_provider,
      minimaxHostVoice: serverConfig.radio_minimax_host_voice,
      minimaxGuestVoice: serverConfig.radio_minimax_guest_voice,
      userTagIds,
      tagMap,
    })
  }, [speech, handleEntryEnd, queryClient, serverConfig, userTagIds, tagMap])

  // свежие настройки для SSE-колбэка (ref-ы, не переподписка)
  const cfgRef = useRef(config)
  cfgRef.current = config
  const serverCfgRef = useRef(serverConfig)
  serverCfgRef.current = serverConfig
  const readModeRef = useRef(readMode)
  readModeRef.current = readMode
  const soundRef = useRef(soundOn)
  soundRef.current = soundOn
  const speechRef = useRef(speech)
  speechRef.current = speech
  const startedRef = useRef(started)
  startedRef.current = started
  const feedRef = useRef<RadioNewsItem[]>([])
  /** ТЗ-47: метка запуска эфира (кулдаун авто-потока 30 с) */
  const broadcastStartTsRef = useRef(0)
  const quotesRef = useRef(quotes)
  quotesRef.current = quotes

  // аудиоконтекст просыпается по первому жесту пользователя
  useEffect(() => {
    const unlock = () => unlockAudio()
    window.addEventListener('pointerdown', unlock, { once: true })
    return () => window.removeEventListener('pointerdown', unlock)
  }, [])

  // ─── SSE: новость по тегам → подсветка + пилик + авточтение (RADIO.md сценарий 2) ───
  const handleSseNews = useCallback(
    (item: RadioNewsItem) => {
      if (seenIdsRef.has(item.id)) return // дедуп (StrictMode dev / повторы)
      seenIdsRef.add(item.id)
      setLiveItems((prev) => [item, ...prev].slice(0, MAX_FEED))
      setFreshIds((prev) => ({ ...prev, [item.id]: Date.now() }))

      if (cfgRef.current.blocks.beep && soundRef.current) {
        if (item.score >= 8.5) beepCritical()
        else {
          // TZ71: «пилик» из SFX-библиотеки; пустая папка/ошибка → синтетический beep()
          playSfxCueFromLibrary().then((ok) => {
            if (!ok) beep()
          })
        }
      }

      // свежими считаем только новые сюжеты — перепечатки свежести не добавляют
      if (!item.reprint) setFreshAcc((c) => c + 1)

      // ТЗ-262 Задача 1: автопоток только в активном эфире (после явного ▶, без ■ стопа,
      // пока текущая карточка не доиграла). После стопа/окончания очереди новость идёт
      // только в liveItems — без самозапуска звука и пометки. На паузе внутри эфира
      // (current !== null, speakingRef=true) enqueue лишь пополняет очередь до resume.
      // Читаем флаги из ref — без stale-замыкания. Кулдаун ТЗ-47 (30 с после ▶) сохранён.
      const s = speechRef.current
      const broadcastActive = startedRef.current && !s.userStopped && s.current !== null
      if (
        broadcastActive &&
        cfgRef.current.blocks.autoRead &&
        Date.now() - broadcastStartTsRef.current > AUTOREAD_COOLDOWN_MS
      ) {
        s.enqueue(item, 'автоэфир', readModeRef.current)
      }
    },
    [seenIdsRef]
  )

  useRadioSse({ enabled: isLoggedIn && userTags.length > 0, userTagIds, tagMap, onNews: handleSseNews })

  // Подсветка fresh 4 с — периодическая чистка
  useEffect(() => {
    const t = setInterval(() => {
      setFreshIds((prev) => {
        const now = Date.now()
        const next = Object.fromEntries(Object.entries(prev).filter(([, ts]) => now - ts < FRESH_HIGHLIGHT_MS))
        return Object.keys(next).length === Object.keys(prev).length ? prev : next
      })
    }, 1000)
    return () => clearInterval(t)
  }, [])

  // ─── Лента: live сверху, дедуп, без прочитанных ───
  const feed = useMemo(() => {
    const liveIds = new Set(liveItems.map((i) => i.id))
    return [...liveItems, ...baseFeed.filter((i) => !liveIds.has(i.id))]
      .filter((i) => !readIds.has(i.id))
      .slice(0, MAX_FEED)
  }, [liveItems, baseFeed, readIds])
  feedRef.current = feed

  // ─── Свежий обзор (ТЗ-55, раньше «саммари рынка»): state marketFresh → speak;
  // иначе LLM-эндпоинт /api/user/summary-global → клиентский фолбэк.
  // ВНИМАНИЕ: только ручной клик «◉ свежий обзор» — в эфире не используется.
  // Guard по segments?.length — при marketFresh с пустыми сегментами рефетч.
  const readMarketSummary = useCallback(async () => {
    unlockAudio()
    if (marketFresh?.segments?.length) {
      speech.speakCustom('Свежий обзор', marketFresh.segments)
      return
    }
    // ТЗ-256 задача 10: замер интервала ДО await — сброс freshSinceRef не исказит темп
    const accumulatedMs = Date.now() - freshSinceRef.current
    return (async () => {
      // ТЗ-251: утренний бриф виральности — перед основным обзором.
      // Фолбэк обязателен: ночной прогон может не отработать.
      let viralBrief: RadioSegment[] | null = null
      if (cfgRef.current.blocks.viral !== false) {
        viralBrief = await fetchMorningViralBrief()
        if (!viralBrief) {
          viralBrief = await fetchMorningViralFallback()
        }
      }
      if (viralBrief && viralBrief.length > 0) {
        speech.speakCustom('Виральность за ночь', viralBrief)
      }

      try {
        if (!isLoggedIn) throw new Error('guest')
        const data = (await api.get('/user/summary-global')) as { summary?: string }
        const next: MarketSummary = {
          id: `ms-${Date.now()}`,
          text: data.summary ?? '',
          segments: data.summary ? [{ role: 'single', text: data.summary }] : [],
          createdAt: Date.now(),
          freshCount: freshAcc,
        }
        setMarketFresh(next)
        if (next.segments.length > 0) speech.speakCustom('Свежий обзор', next.segments)
      } catch {
        // фолбэк: клиентское саммари из ленты (LLM-эндпоинт недоступен или гость)
        const fallback = buildMarketSummary(
          feedRef.current,
          quotesRef.current,
          freshAcc,
          cfgRef.current.threshold,
          accumulatedMs
        )
        setMarketFresh(fallback)
        speech.speakCustom('Свежий обзор', fallback.segments)
      }
    })()
  }, [speech, marketFresh, freshAcc, isLoggedIn])

  // ─── Запуск эфира (ТЗ-53 + ТЗ-256): приветствие → IMOEX → ближайшее событие →
  // бакеты «Пока вас не было» → общее саммари → виральность → персональное →
  // топ новостей по score → полный календарь (или фраза о пустом календаре).
  const startBroadcast = useCallback(async () => {
    // ТЗ-54: защита от race condition на двойное нажатие ▶ эфир — второй
    // клик во время эфира no-op (рестарт доступен через ■ стоп)
    if (speech.isSpeaking) return
    // ТЗ-258: забираем прогретый снэпшот открытия ДО любых await; повторные ▶
    // идут по свежему fallback-пути (consumed = true блокирует пересборку).
    const opening = openingRef.current
    openingSessionRef.current.consumed = true
    openingRef.current = null
    unlockAudio()
    speech.stopAll()
    // ТЗ-47: кулдаун авто-потока после запуска — приветствие и первые новости
    // не перебиваются свежими SSE-новостями (визуал SSE не затрагивается)
    broadcastStartTsRef.current = Date.now()

    const unreadAll = [...feedRef.current].sort((a, b) => b.score - a.score)
    // ТЗ-251/ТЗ-258: общий хелпер свёртки каскадов + лимита (тот же pickedCount в приветствии)
    const unreadForNews = pickBroadcastNews(unreadAll, cfgRef.current.broadcastLimit)

    if (opening) {
      // ТЗ-258: шаги 1/1.5/1.6/1.7 — байт-в-байт из прогретого снэпшота, без пересборки текста
      speech.speakCustom('Приветствие', opening.greeting)
      if (opening.imoex) speech.speakCustom('Ситуация на рынках', opening.imoex)
      if (opening.calendarLine) speech.speakCustom('Ближайшее в календаре', opening.calendarLine)
      if (opening.bucketStep) {
        const { segments, spokenKeys } = opening.bucketStep
        speech.speakCustom('Пока вас не было', segments, () => {
          void Promise.allSettled(
            spokenKeys.map((key) => api.post(`/news/buckets/${key}/read`, {}))
          ).then(() => {
            queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
          })
        })
      }
    } else {
      // Fallback (холодный react-query / повторный запуск): прежняя сборка на месте.
      // 1. Приветствие (ТЗ-256: pickedCount = реальный размер очереди новостей;
      //    утром/вечером сводка каскадов заменяет случайный MOOD)
      speech.speakCustom('Приветствие', [
        {
          role: 'single',
          text: buildGreeting(
            unreadAll.length,
            unreadForNews.length,
            new Date(),
            isLoggedIn,
            todayCascadesLine ?? undefined
          ),
        },
      ])

      // 1.5. ТЗ-256 задача 1: IMOEX после приветствия (молча пропускаем при сбое ISS)
      try {
        const quote = indexQuote ?? (await fetchIndexQuote())
        if (quote) speech.speakCustom('Ситуация на рынках', buildIndexSegments(quote))
      } catch {
        // внешний источник недоступен — эфир продолжается без шага 1.5
      }

      // 1.6. ТЗ-256 задача 12 (по критерию №1): ближайшее событие календаря после IMOEX
      const calLine = nextEventLine(calendarEvents, new Date())
      if (calLine) {
        speech.speakCustom('Ближайшее в календаре', [{ role: 'single', text: calLine }])
      }

      // 1.7. ТЗ-256 задача 16: бакеты «Пока вас не было»; архивируем ровно озвученные
      //      слоты ПОСЛЕ завершения проигрывания шага (onComplete), не при старте.
      const bucketStep = buildBucketStep(radioBuckets)
      if (bucketStep) {
        speech.speakCustom('Пока вас не было', bucketStep.segments, () => {
          void Promise.allSettled(
            bucketStep.spokenKeys.map((key) => api.post(`/news/buckets/${key}/read`, {}))
          ).then(() => {
            queryClient.invalidateQueries({ queryKey: ['unreadNews'] })
          })
        })
      }
    }

    // 2. Общее саммари рынка — ТЗ-57: диалог host+guest (Minimax chat, кэш 6ч
    //    на бэке, префетч в стейте marketDialog). Fallback на plain text кэша
    //    крона, если диалога нет (204 / ошибка / нет MINIMAX_CHAT_MODEL).
    //    Свежий обзор (marketFresh) в эфире НЕ используется — только ручной клик.
    //    Кэша нет (boot < 3 мин) — шаг молчит, остальные идут.
    if (marketCached?.segments?.length) {
      const dialog = marketDialog ?? (await fetchMarketDialog())
      if (dialog && dialog.length > 0) {
        speech.speakCustom('Саммари: диалог', dialog)
      } else {
        speech.speakCustom('Саммари рынка', marketCached.segments)
      }
    }

    // 2.5. ТЗ-251: «Самое виральное за последние сутки» — между саммари рынка и
    //      персональным саммари. Только если блок включён и есть данные.
    //      ТЗ-253: try/catch — блок виральности никогда не прерывает эфир.
    if (cfgRef.current.blocks.viral !== false && viralTop && viralTop.length > 0) {
      try {
        const viralSegments = await buildViralSegments(viralTop)
        if (viralSegments.length > 0) {
          speech.speakCustom('Самое виральное', viralSegments)
        }
      } catch (err: any) {
        console.warn(`[Radio] viral step failed, continuing broadcast: ${err?.message?.slice(0, 80)}`)
      }
    }

    // 3. Персональное саммари: API → фолбэк. Без интересов пропускаем —
    //    общее саммари уже сказало «интересы не заданы, главные сюжеты».
    const hasAnyItems = baseFeed.length > 0 || liveItems.length > 0 || readIds.size > 0
    let pickedIds = new Set<string>()
    if (userTagNames.length > 0) {
      try {
        const data = (await api.get('/user/summary?hours=12')) as { summary?: string }
        if (data.summary) {
          speech.speakCustom('Персональное саммари', [{ role: 'single', text: data.summary }])
        } else {
          throw new Error('empty')
        }
      } catch {
        const result = buildPersonalSummary(
          feedRef.current,
          readIds,
          quotesRef.current,
          cfgRef.current.summaryTopN,
          userTagNames,
          { isLoggedIn, hasAnyItems }
        )
        pickedIds = result.pickedIds
        speech.speakCustom('Персональное саммари', result.segments)
      }
    }

    // 4. Топ непрочитанных по score; новости из персонального саммари
    //    исключаем, чтобы не озвучивать дважды (onEntryEnd → POST /read)
    // ТЗ-267 задача 3: связка между саммари и топом — без резкого стыка.
    // ТЗ-267 ревью: не озвучиваем связку, если всё непрочитанное уже вошло
    // в персональное саммари (топ вышел бы пустым).
    if (unreadForNews.some((n) => !pickedIds.has(n.id))) {
      speech.speakCustom('Переход к топу', [
        { role: 'single', text: 'Теперь подробнее — главное непрочитанное.' },
      ])
    }
    unreadForNews
      .filter((n) => !pickedIds.has(n.id))
      .forEach((n, i, arr) => {
        // ТЗ-251: на свёрнутой карточке каскада — подпись «сюжет из K источников»
        const clusterLabel =
          n.clusterSize && n.clusterSize > 1
            ? ` · сюжет из ${n.clusterSize} ${pluralSources(n.clusterSize)}`
            : ''
        speech.enqueue(n, `эфир · ${i + 1} из ${arr.length}${clusterLabel}`, readModeRef.current)
      })

    // 5. Полный календарь (ТЗ-256 задача 12: пустой календарь тоже проговаривается)
    if (cfgRef.current.blocks.calendar) {
      speech.speakCustom('Повестка дня', buildCalendarSegments(calendarEvents))
    }
  }, [speech, calendarEvents, marketCached, marketDialog, readIds, userTagNames, isLoggedIn, viralTop, indexQuote, todayCascadesLine, radioBuckets, baseFeed.length, liveItems.length, queryClient])

  // ТЗ-50: единственный съём оверлея — запуск эфира большой кнопкой
  const launchBroadcast = useCallback(() => {
    try {
      localStorage.setItem(STARTED_KEY, '1')
    } catch {
      /* приватный режим — оверлей покажется при следующем визите */
    }
    setStarted(true)
    void startBroadcast()
  }, [startBroadcast])

  // ─── Саммари-кнопки (сценарий 3/5): API первичен, клиентский билдер — фолбэк ───
  const readPersonalSummary = useCallback(() => {
    unlockAudio()
    // ТЗ-259 задача 3: гостю /user/summary не дёргаем (401) — общая картина или CTA после входа
    if (!isLoggedIn) {
      const guestFeed = feedRef.current.length > 0 ? feedRef.current : [...liveItems, ...baseFeed]
      const result = buildGuestPersonalSummary(guestFeed, readIds, quotesRef.current, cfgRef.current.summaryTopN)
      speech.speakCustom('Персональное саммари', result.segments)
      return
    }
    ;(async () => {
      try {
        const data = (await api.get('/user/summary?hours=12')) as { summary?: string }
        if (data.summary) {
          speech.speakCustom('Персональное саммари', [{ role: 'single', text: data.summary }])
          return
        }
        throw new Error('empty')
      } catch {
        const result = buildPersonalSummary(
          feedRef.current,
          readIds,
          quotesRef.current,
          cfgRef.current.summaryTopN,
          userTagNames,
          { isLoggedIn, hasAnyItems: baseFeed.length > 0 || liveItems.length > 0 || readIds.size > 0 }
        )
        speech.speakCustom('Персональное саммари', result.segments)
      }
    })()
  }, [speech, readIds, userTagNames, isLoggedIn, baseFeed, liveItems])

  const readCalendar = useCallback(() => {
    unlockAudio()
    speech.speakCustom('Повестка дня', buildCalendarSegments(calendarEvents))
  }, [speech, calendarEvents])

  const readQuotes = useCallback(() => {
    unlockAudio()
    speech.speakCustom('Котировки наблюдения', buildQuotesSegments(quotesRef.current, isLoggedIn))
  }, [speech, isLoggedIn])

  // ТЗ-57: префетч диалога сводки — как только появился кэш крона, дёргаем
  // /api/market/market-dialog (бэк кэширует 6ч, in-flight lock). К запуску
  // эфира диалог уже в стейте — нет паузы 1-3 сек перед озвучкой шага 2.
  // Fallback на plain — в самом шаге 2 эфира.
  useEffect(() => {
    if (marketDialog || !marketCached?.segments?.length) return
    let cancelled = false
    fetchMarketDialog().then((d) => { if (!cancelled) setMarketDialog(d) })
    return () => { cancelled = true }
  }, [marketCached, marketDialog])

  // ТЗ-251: префетч топа виральности — при включённом блоке и наличии ленты.
  // Кэш 60 с на адаптере; ошибки → null (шаг эфира просто пропустится).
  useEffect(() => {
    if (config.blocks.viral === false || viralTop !== null) return
    let cancelled = false
    fetchViralTop().then((items) => {
      if (!cancelled && items && items.length > 0) setViralTop(items)
    })
    return () => { cancelled = true }
  }, [config.blocks.viral, viralTop])

  // ТЗ-256: префетч IMOEX (публичный, кэш 60 с) и утренней/вечерней сводки каскадов.
  // ТЗ-258: ждём settle сводки каскадов перед ПЕРВОЙ сборкой приветствия, чтобы
  // не пересобирать её текст (и не жечь повторный TTS) при позднем ответе каскадов.
  useEffect(() => {
    let cancelled = false
    fetchIndexQuote().then((q) => { if (!cancelled && q) setIndexQuote(q) })
    fetchTodayCascadesGreeting()
      .then((line) => { if (!cancelled && line) setTodayCascadesLine(line) })
      .finally(() => { if (!cancelled) setCascadesGreetingSettled(true) })
    return () => { cancelled = true }
  }, [])

  const hostVoice = serverConfig.radio_minimax_host_voice ?? 'presenter_male'
  const guestVoice = serverConfig.radio_minimax_guest_voice ?? 'presenter_female'
  const isMinimaxProvider = serverConfig.radio_voice_provider === 'minimax'
  // ТЗ-258 (ревью): хуки выполняются и на заглушках — гейтим kill-switch и юзера
  // без тегов (включая период до tagsLoaded), чтобы не жечь TTS впустую.
  // ТЗ-260: гость дожидается /news/global (иначе N=0 в прогретом приветствии),
  // но при ошибке публичной ленты не зависает и стартует с гостевым CTA.
  const openingReady =
    serverConfig.radio_service_enabled &&
    (isLoggedIn
      ? tagsLoaded && userTags.length > 0 && feedResponse !== undefined
      : feedResponse !== undefined || guestFeedError)

  // ─── ТЗ-258: warm-start прелоад стартовых сегментов (≤ 4 mp3) в idle до 1-го ▶ ───
  useEffect(() => {
    const session = openingSessionRef.current
    if (session.consumed || speech.isSpeaking || speech.paused || !openingReady || !cascadesGreetingSettled) return

    if (!session.built) {
      session.built = true
      openingRef.current = buildOpeningBlock({
        feed,
        broadcastLimit: config.broadcastLimit,
        now: session.date,
        isLoggedIn,
        moodOverride: todayCascadesLine ?? pickMood(session.date),
        indexQuote,
        calendarEvents,
        buckets: radioBuckets,
      })
    } else {
      // Прогрессивная догрузка IMOEX/календаря до клика: приветствие (со случайным
      // MOOD) и бакеты НЕ пересобираются — их ключи уже прогреты в mp3Cache.
      const prev = openingRef.current
      if (!prev) return
      openingRef.current = withOpeningMeta(prev, {
        indexQuote,
        calendarEvents,
        now: session.date,
      })
    }

    if (!isMinimaxProvider) return
    const block = openingRef.current
    if (!block) return
    // loadMp3 идемпотентен (single-flight + кэш по text\0voice\0speed\0pitch):
    // повторные прогоны с теми же сегментами сети не создают.
    for (const seg of block.preloadSegments) {
      const { voiceId, pitch } = getMinimaxVoiceParams(seg.role, hostVoice, guestVoice)
      void loadMp3(sanitizeForTts(seg.text), voiceId, speech.rate, pitch).catch(() => null)
    }
  }, [openingReady, isMinimaxProvider, cascadesGreetingSettled, speech.isSpeaking, speech.paused, feed, config.broadcastLimit, isLoggedIn, todayCascadesLine, indexQuote, calendarEvents, radioBuckets, hostVoice, guestVoice, speech.rate])

  // ТЗ-59, C: префетч mp3 диалога — через 5 сек после появления marketDialog
  // параллельно грузим все сегменты в общий mp3Cache. К моменту ▶ Эфир
  // реплики играют без пауз (TTFB Minimax спрятан в фон). Голоса — из
  // серверного конфига (как у плеера), темп — текущий speech.rate, pitch
  // при одинаковых голосах — как в playback: ключи совпадают, кеш общий.
  useEffect(() => {
    if (!isMinimaxProvider || !marketDialog || marketDialog.length === 0) return
    const timer = setTimeout(() => {
      void Promise.all(
        marketDialog.map((seg) => {
          const { voiceId, pitch } = getMinimaxVoiceParams(seg.role, hostVoice, guestVoice)
          return loadMp3(sanitizeForTts(seg.text), voiceId, speech.rate, pitch).catch(() => null)
        }),
      ).then(() => console.log(`[Radio] prefetched ${marketDialog.length} mp3`))
    }, 5000)
    return () => clearTimeout(timer)
  }, [isMinimaxProvider, marketDialog, hostVoice, guestVoice, speech.rate])

  // ─── ТЗ-55: marketCached — read-only кэш крона. Спиннер у кнопки, пока
  // кэш не появился; ретрай каждые 30с, максимум 60 попыток (30 мин) — после
  // этого кнопка остаётся серой и в лог ошибка (защита от бесконечного цикла
  // при сломанном кроне). Cleanup отменяет in-flight запись при unmount.
  // ТЗ-64: endpoint публичный (/api/public/summary-global) — гость тоже греет.
  useEffect(() => {
    if (marketCached !== null) return
    let cancelled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    let attempts = 0
    const tick = async () => {
      if (cancelled) return
      attempts += 1
      const next = await fetchMarketCached()
      if (cancelled) return
      if (next) {
        setMarketCached(next)
        console.log(`[Radio] marketCached loaded after ${attempts} attempts`)
      } else if (attempts >= 60) {
        console.error(`[Radio] marketCached unavailable after ${attempts} attempts (30 min)`)
      } else {
        timer = setTimeout(tick, 30_000)
      }
    }
    void tick()
    return () => {
      cancelled = true
      if (timer) clearTimeout(timer)
    }
  }, [marketCached])

  // порог свежих накоплен → формируем свежий обзор marketFresh (сброс счётчика, как в прототипе)
  const thresholdMetRef = useRef(false)
  useEffect(() => {
    if (marketFresh || freshAcc < config.threshold || thresholdMetRef.current) return
    thresholdMetRef.current = true
    const t = setTimeout(() => {
      void readMarketSummary()
      setFreshAcc(0)
      freshSinceRef.current = Date.now()
      thresholdMetRef.current = false
    }, 300)
    return () => clearTimeout(t)
  }, [freshAcc, marketFresh, config.threshold, readMarketSummary])

  const handleGlobalSummary = useCallback(async () => {
    setSummaryLoading(true)
    try {
      const data = (await api.get('/user/summary-global')) as { summary?: string }
      setGlobalSummary(data.summary ?? 'Саммари пока готовится — загляните чуть позже.')
    } catch {
      setGlobalSummary('Не удалось загрузить общее саммари. Попробуйте позже.')
    } finally {
      setSummaryLoading(false)
    }
  }, [])

  const freshIdSet = useMemo(() => new Set(Object.keys(freshIds)), [freshIds])
  const queuedIds = useMemo(() => new Set(speech.queue.map((q) => q.item.id)), [speech.queue])

  // ТЗ-51: мини-плеер скрыт только до первого запуска радио (оверлей ТЗ-50);
  // дальше живёт всегда — idle-бар «Эфир свободен» = точка перезапуска полного
  // эфира после reload. musicActive — иначе плеер исчезал бы ровно в момент
  // старта фоновой музыки после естественного окончания эфира (♪ недоступен).
  const musicActive = music.isPlaying || music.paused
  const showPlayer = started || speech.isSpeaking || speech.queue.length > 0 || musicActive

  // ─── Сервис радио выключен админом (kill-switch, ТЗ-46) — ДО веток логина/тегов ───
  if (!serverConfig.radio_service_enabled) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#060606] px-6 text-white">
        <div className="max-w-md text-center">
          <div className="text-sm font-semibold tracking-[0.07em] text-[#00D4FF]">РАДИО</div>
          <h1 className="mt-2 text-2xl font-bold">Радио временно отключено</h1>
          <p className="mt-3 text-[#9CA3AF]">
            Мы выключаем эфир на технические работы. Вернёмся в ближайшее время.
          </p>
        </div>
      </div>
    )
  }

  // ─── ТЗ-64: гостевой режим — login-gate убран, гость слушает общий эфир
  // (приветствие + гостевой CTA в buildGreeting → диалог сводки → календарь).
  // Персональные блоки деградируют сами: feed/tags/SSE guarded по isLoggedIn,
  // watchlist при isLoggedIn=false = INITIAL без запросов.

  // ─── Пустой профиль: без тегов эфир молчит ───
  if (tagsLoaded && userTags.length === 0) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-[#060606] px-6 text-white">
        <div className="max-w-md text-center">
          <div className="text-sm font-semibold tracking-[0.07em] text-[#00D4FF]">РАДИО</div>
          <h1 className="mt-2 text-2xl font-bold">Радио молчит</h1>
          <p className="mt-3 text-[#9CA3AF]">
            Потому что не знает ваших интересов. Задайте темы в портфеле — и эфир начнёт
            собирать новости по ним.
          </p>
          <div className="mt-6 flex flex-col items-center gap-3">
            <Link
              to="/portfolio"
              className="rounded-full border border-[#00D4FF]/40 bg-[#00D4FF]/20 px-6 py-2 text-[#A5F3FC] hover:bg-[#00D4FF]/30"
            >
              Задать интересы
            </Link>
            <button
              onClick={handleGlobalSummary}
              disabled={summaryLoading}
              className="text-sm text-[#9CA3AF] underline underline-offset-4 hover:text-white disabled:opacity-50"
            >
              {summaryLoading ? 'Гружу…' : 'А пока послушать общее саммари рынка'}
            </button>
          </div>
          {globalSummary && (
            <p className="mt-6 rounded-xl border border-[#222222] bg-[#0E0E0E]/40 p-4 text-left text-sm text-white">
              {globalSummary}
            </p>
          )}
        </div>
      </div>
    )
  }

  // ─── Консоль эфира ───
  // Высота = вьюпорт минус фиксированный Navbar (pt-16 у Layout main), свои
  // скроллы у колонок — иначе блюр-оверлей ТЗ-50 центрировался бы по высоте
  // всего документа, а не видимой области (при длинной ленте кнопка play
  // уезжала на 3–4 экрана вниз).
  return (
    // ТЗ-50/51: pb при видимом плеере — fixed-бар иначе перекрывал бы низ страницы
    <div className={`flex h-[calc(100dvh-4rem)] overflow-hidden flex-col bg-[#060606] text-white ${showPlayer ? 'pb-14' : ''}`}>
      <Header
        onAir={speech.isSpeaking}
        live={live}
        unread={feed.length}
        onAdmin={() => setAdminOpen(true)}
      />
      {config.blocks.ticker && <TickerBar items={feed.slice(0, 12)} />}
      {config.blocks.summary && (
        <SummaryBar
          freshCount={freshAcc}
          threshold={config.threshold}
          setThreshold={(v) => update({ threshold: v })}
          marketCached={marketCached}
          marketFresh={marketFresh}
          onReadPersonal={readPersonalSummary}
          onReadMarketCached={() =>
            marketCached && speech.speakCustom('Саммари рынка', marketCached.segments)
          }
          onReadMarketFresh={() =>
            marketFresh && speech.speakCustom('Свежий обзор', marketFresh.segments)
          }
          onReadCalendar={readCalendar}
          onReadQuotes={readQuotes}
          onDismissMarketCached={() => setMarketCached(null)}
          onDismissMarketFresh={() => setMarketFresh(null)}
          isLoggedIn={isLoggedIn}
          viralTop={viralTop}
          viralEnabled={config.blocks.viral !== false}
        />
      )}

      <div className="flex min-h-0 flex-1">
        {/* ТЗ-64: watchlist только для авторизованных (тикеры из тегов портфеля);
            гостю панель скрыта, чтобы не показывать пустой блок */}
        {((config.blocks.watchlist && isLoggedIn) || config.blocks.calendar) && (
          <div className="hidden w-[240px] shrink-0 flex-col min-h-0 overflow-y-auto border-r border-[#222222] bg-[#0E0E0E]/60 lg:flex">
            {config.blocks.watchlist && isLoggedIn && <Watchlist state={watchlist} />}
            {config.blocks.calendar && <CalendarPanel events={calendarEvents} />}
          </div>
        )}
        {/* ТЗ-53: min-h — в ландшафте колонка сжималась до ~120px и блюр-оверлей
            с кнопкой 96px вываливался за свои границы (наезжал на SummaryBar).
            ТЗ-54: min-w-0 — flex-элемент по умолчанию не сжимается уже
            min-content контента; непереносимый URL в тексте новости растягивал
            колонку и выталкивал QueuePanel за правый край (overflow-hidden
            корня обрезал её из вида) */}
        <div className="relative flex min-h-[240px] min-w-0 flex-1 flex-col">
          {/* ТЗ-50: блюр-оверлей до первого запуска — снимается только play */}
          {!started && <FeedBlurOverlay unread={feed.length} onPlay={launchBroadcast} />}
          <NewsFeed
            items={feed}
            freshIds={freshIdSet}
            readIds={readIds}
            speakingId={speech.current?.item.id ?? null}
            queuedIds={queuedIds}
            userTagIds={userTagIds}
            tagMap={tagMap}
            onRead={(item) => {
              unlockAudio()
              speech.enqueue(item, 'по запросу', readMode)
            }}
          />
          {/* ТЗ-53: внутри колонки ленты — под блюр-оверлеем ТЗ-50, иначе
              в ландшафте текст наезжал на подпись оверлея */}
          {feed.length === 0 && (
            <p className="px-4 py-10 text-center text-sm text-[#6B7280]">
              Непрочитанных по вашим темам нет — эфир всё озвучил. Загляните позже.
            </p>
          )}
        </div>
        {config.blocks.radio && <QueuePanel speech={speech} />}
      </div>

      {/* нижний плеер — ТЗ-50/51: тот же GlobalPlayerBar, что на всех страницах
          (radioMode: ▶ эфир·N, ⚙ настроек, AUTO), скрыт до первого запуска
          радио, дальше — всегда (idle = точка перезапуска). Портал в body:
          fixed-бар вне Layout main.gpu-content (transform ломал бы containing
          block — урок ТЗ-67-HOTFIX-2) */}
      {showPlayer &&
        createPortal(
          <GlobalPlayerBar
            radioMode
            visible
            unreadCount={feed.length}
            autoRead={config.blocks.autoRead}
            onStartBroadcast={startBroadcast}
            onOpenSettings={() => setSettingsOpen(true)}
          />,
          document.body
        )}

      <SettingsPanel
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        provider={serverConfig.radio_voice_provider}
        speech={speech}
        soundOn={soundOn}
        setSoundOn={setSoundOn}
        readMode={readMode}
        setReadMode={setReadMode}
        config={config}
        update={update}
      />
      <AdminPanel
        open={adminOpen}
        onClose={() => setAdminOpen(false)}
        config={config}
        update={update}
        toggleBlock={toggleBlock}
        reset={reset}
      />
    </div>
  )
}
