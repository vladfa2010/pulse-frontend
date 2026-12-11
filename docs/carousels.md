# Карусели новостей

Все новостные карусели построены на общей оболочке `src/components/NewsCarousel.tsx`, а новостные карточки стоят в обёртке каскада `src/components/CascadeStackCard.tsx` (подробности по карточке — `docs/news-card.md`; исключение — плашки фактчека `.fc-plate` из ТЗ-271, которые каскадом не являются). Актуально на HEAD после ТЗ-271 (11.12.2026).

## Оболочка NewsCarousel

Пропсы: `title`, `subtitle?`, `count?` (счётчик в шапке `(N)`), `accentColor?` (default `#00D4FF`), `headerAction?` (слот под кнопку справа в шапке), `hideArrowsOnMobile?`, `trackClassName?` (default `'pb-1'`; ТЗ-271 — вертикальные отступы трека под внешнее свечение `BorderGlow`), `children` (трек карточек), `ref` (внешний доступ к скролл-контейнеру — используют FLIP-хуки и префетчер).

Устройство:

- **Трек**: нативный горизонтальный скролл (`overflow-x-auto`, скроллбар скрыт, `-webkit-overflow-scrolling: touch`), карточки через `gap-3`, паддинги `px-6`, контент в `max-w-[1200px]`. Трек несёт `.scroll-container` с `overscroll-behavior-x: contain` (ТЗ-112; ось Y не ограничивать — вертикальный свайп с карусели должен скроллить страницу).
- **Стрелки**: кнопки по 6×6 (ChevronLeft/Right), прокрутка ровно на 450px плавно; disabled-состояние по факту края (`scrollLeft > 10` / `< scrollWidth − clientWidth − 10`), пересчитывается по событию скролла и ResizeObserver (бесконечный скролл меняет ширину контента). `hideArrowsOnMobile` — скрыть на <sm (на таче — свайп).
- **Боковые затемнения**: градиентные фейды слева/справа (только ≥sm), показываются когда в соответствующую сторону можно скроллить.
- **Разъезд каскада (ТЗ-101)**: каждая карусель обёрнута в `CascadeExpandProvider`, контейнер панели `CascadeExpandContainer` стоит ВНЕ трека под ним — FLIP (`data-flip-id`) не конфликтует, контент страницы сдвигается осознанно. Обработчик каскада карусели не передаёт — его даёт контекст.

## Карусель 1 — «Это вы ещё не видели» (UnreadNewsCarousel)

`src/components/UnreadNewsCarousel.tsx`. Только авторизованный (первой после DailySummary).

- **Данные**: `GET /api/news?limit=20&page=N` (непрочитанные по тегам пользователя), `useInfiniteQuery` + sentinel — автодогрузка следующих порций, как «Вся лента» (ТЗ-177). Счётчик «Прочитать всё» — реальное число непрочитанных: `GET /api/news/unread-count` (ключ `['unreadNewsCount']`, оптимистичный декремент на карточку, 0 при read-all). `staleTime` 2 мин + `refetchInterval` 2 мин + `useNewsStream` (анимация появления новых карточек).
- **Только живые карточки (ТЗ-230, 2026-11-26)**: бакеты «Пока вас не было» переехали из трека карусели в отдельный блок `BucketDigestBlock` под ней. В треке остались только реальные непрочитанные карточки, newest-first. «Прочитать всё» в шапке помечает все живые карточки и асинхронно вызывает `onMarkAllRead(keys)` из Home для синка бакетов с бэкендом.
- **Empty state (ТЗ-236)**: при `articles.length === 0 && factcheckPending.length === 0` всегда показывается плашка «Всё прочитано!» — даже когда ниже есть активные пилюли бакетов. Скелетон загрузки сохранён.
- **Плашки готового фактчека (ТЗ-271)**: `pages[0].factcheck_pending` (≤3) рендерятся первыми в треке; если новость с таким `news_id` есть и в обычной выдаче, дублирующая `NewsCard` скрывается в пользу плашки. Живут только в unread-режиме на стр. 1, в `unread-count` не входят, видны и при пустом портфеле тегов (`portfolio.length === 0 && factcheckPending.length === 0 → null`). Вне auto-read observer (без `data-news-id`/`cardRefs`). Цвет бейджа checked — `verdictColor(label, score)` с AA-безопасным текстом (`#F87171`/`#9CA3AF` для красного и fallback); failed — красный «Не удалось». Визуальная спецификация — `DESIGN_SYSTEM.md` §8.1.
  - **Клик checked**: прямой `POST /news/:id/read` (минуя ранний `return` `markAsRead`) + инвалидация `unreadNewsCount`/`tagUnreadCounts`, `POST /news/:id/fact-check/seen` прямым `fetch` с `keepalive: true`, оптимистическое удаление (`dismissedFcRef` + `setQueryData(['unreadNews'])`), переход на `/news/:slug` с `state: { background, scrollToFactCheck: true }`. `NewsDetailModal` однократно скроллит к `#factcheck-section`, чистит флаг из `location.state`, делает одну `auto`-коррекцию после загрузки «Материалов по теме» (без повторных таймеров) и отменяет отложенный скролл при ручном `wheel`/`touchstart`.
  - **Клик failed**: `FactCheckDetailModal` поверх главной (`seen` при открытии); плашка удерживается в DOM (`pinnedFailed`) до закрытия модалки + 50 мс, чтобы `useModalFocusTrap` вернул D-pad фокус на живую плашку (Android TV). Перед удалением сфокусированной плашки фокус переносится на соседнюю плашку/карточку или на следующий `.focusable`-блок страницы после карусели (если секция схлопывается в «Всё прочитано!»).
  - **Акцент `BorderGlow`**: обёртка стоит на всех плашках (статичная рамка + hover), автопробег (`animated`) — только у первой checked-плашки (`index === 0`): `sweepDelay={1000}`, `sweepAngleEnd={740}` (1.75 круга), `sweepScale={3.08}` (~13.4 с), `backgroundColor="#0E0E0E"`, `glowRadius={16}`. Сигнал `sweepTarget` привязан к ключу `${news_id}:${ordered_at}` текущей первой checked-плашки (IO ≥0.6, один раз — `playedFcRef`); внутри `BorderGlow` колбэки хранятся в ref, а каждое значение `sweepSignal` потребляется строго один раз (`lastSweepSignalRef`), поэтому ре-рендеры ленты пробег не повторяют. Отмена при `pointerenter` во время паузы и на unmount, `prefers-reduced-motion` отключает автопробег.
  - **Отступы трека и TV-вёрстка**: `trackClassName="pt-5 pb-5 -mt-2 -mb-4"` передаётся только при наличии плашек (иначе `'pb-1'`, прежний ритм секции). На ТВ `body.is-tv .scroll-container:has(.fc-plate)` задаёт `padding-block: 20px` (чтобы гало 16px не клипповалось общим ТВ-правилом 10px), `.fc-badge`/`.fc-verdict`/`.fc-cta` — 15px `inline-flex` (в обход глобального скрытия `.text-xs`), заголовок 17px в 2 строки, паддинг 14px в высоте 225px.
  - **«Прочитать всё»**: работает и при 0 новостях (если есть плашки), оптимистично сжигает плашки + `POST /news/read-all`, без дополнительных тостов.

## Блок «Пока вас не было» (BucketDigestBlock)

`src/components/BucketDigestBlock.tsx`. Рендерится в `Home.tsx` сразу под `UnreadNewsCarousel` (только авторизованный, гейт `hasToken`).

- **Данные**: тот же кэш `['unreadNews']`, что у карусели (`useInfiniteQuery` с `fetchUnreadNews` из `src/lib/unreadNews.ts`); читаем `pages[0].buckets`. Новых эндпоинтов нет. Реактивность: при refetch (2 мин) набор табов обновляется.
- **Строка выбора**: корешок «Вчера» (113px, `range_start=null`) первым слева, затем табы окон по хронологии: Утро → День → Вечер → Ночь (сортировка по ключу, бэкенд уже фильтрует пустые и просмотренные). Активен по умолчанию **свежайший** таб (максимум `range_end`). Мобайл: строка скроллится горизонтально (`overflow-x-auto`). Табы и контент-область на `.liquid-glass` (DESIGN_SYSTEM §5.2), активный таб — обводка `1.5px solid rgba(0,212,255,.5)`.
- **Мета-строка периода (ТЗ-233)**: для фиксированных окон — `HH:MM – HH:MM · сегодня|вчера` в `Europe/Moscow` (en-dash, конец суток выводится как `24:00`, начало ночи — `00:00`, без дат); для `older` (`range_start=null`) — `до dd.mm.yyyy, HH:MM · N новостей` с годом.
- **Контент активного таба**: саммари LLM → топ-4 новостей (каскады первыми, бейдж **×N**) → кнопка «Развернуть все (N)» (lazy `GET /api/news/buckets/:key/articles`, hard cap 500, скролл 280px, каскады первыми) → «Отметить прочитанными».
- **Пометка прочитанным**: локальный фидбек — спиннер/disabled → зелёная галочка 350 мс; одновременно вызывается `onMarkBucketRead(key)` из `Home.tsx`, который optimistic-добавляет ключ в `doneBucketKeys` и шлёт `POST /api/news/buckets/:key/read`. После успеха таб исчезает, активируется свежайший оставшийся; при нуле оставшихся — блок скрывается целиком. Ошибка — откат `doneBucketKeys`, фидбек сбрасывается.
- **«Прочитать всё» в карусели (ТЗ-235)**: `markAllBucketsRead(keys)` в `Home.tsx` optimistic-добавляет все ключи в `doneBucketKeys`, затем шлёт `POST /api/news/buckets/:key/read` для каждого ключа через `Promise.allSettled` (анимация карусели не ждёт запросы), логирует `console.warn` по неуспешным ключам (без отката — ручная кнопка даёт повтор) и инвалидирует `unreadNews`, `historyNews`, `unreadNewsCount`, `tagUnreadCounts`. Без синка с бэкендом пилюли возвращались после перезагрузки страницы.
- **Диплинк / пуш `/?bucket=<key>`**: блок активирует соответствующий таб/корешок и скроллится в видимую зону; query чистится `replace`; невалидный ключ — молча чистится.
- **Бэкенд**: `services/bucketTime.ts`, `services/bucketSummary.ts`, `services/newsBuckets.ts`, `services/bucketRead.ts`; cron-прегенерация 03/09/15/21 UTC. Флаг отката: `BUCKETS_ENABLED=false`. Без LLM-ключа саммари = null, показываются буллеты.
- **Вариант**: `landscape` (425px, без графика, `showChart: false`), `ambientStyle` из `useAmbientStyles(articles)` — AmbientBackground под карточками. Карточки бакетов — 225px высота (BucketSummaryCard), общий трек.
- **Авто-read**: IntersectionObserver (threshold 0/0.5/0.8/1) — карточка видна на ≥80% → таймер 2 с → `POST /api/news/:id/read`; ушла из зоны — таймер сбрасывается. После отметки — оптимистичное исчезновение через 3 мин (`REMOVE_DELAY = 180_000`, fading 1125 мс + removal-таймеры, cleanup на unmount). Клик по карточке тоже помечает прочитанной и открывает `/news/:slug`.
- **Шапка**: `headerAction` — кнопка «Прочитать всё» (массовая отметка со спиннером).
- Каскад: клик первоисточника → разъезд панели (контекст), поздняя карточка → новость, чип → каскад.

## Карусель 2 — «Вся лента» (AllNewsCarousel, история прочтений)

`src/components/AllNewsCarousel.tsx`. Авторизованный.

- **Данные**: `GET /api/news?history=true&limit=50&page=N`, `useInfiniteQuery` — бесконечный скролл (следующая страница при приближении к концу трека, IntersectionObserver-сентинел).
- **Вариант**: `portrait`, `showChart: true` (график реакции цены).
- **FLIP**: `useFlipAnimation(articles, trackRef)` — появление/сдвиг карточек без резких дёрганий (`data-flip-id`).
- **Префетч графиков**: `useNewsChartPrefetch(articles, trackRef, true)` (ТЗ-3.5) — `news-chart` подгружается за кадр до появления карточки, рендер из кэша мгновенный.
- Каскад — через контекст разъезда, как везде.

## Карусель 3 — «Общая лента» (GlobalNewsCarousel)

`src/components/GlobalNewsCarousel.tsx`. Видна всем авторизованным (после GlobalSummary).

- **Данные**: `GET /api/news/global?limit=50&page=N` (все новости базы без фильтра по тегам), `useInfiniteQuery`, бесконечный скролл.
- **Вариант**: `portrait`, `showChart: false`, FLIP (`useFlipAnimation`).
- Каскад — через контекст разъезда.

## Гостевая демо-лента (DemoFeedCarousel)

`src/components/home/DemoFeedCarousel.tsx`. Только гость, на гостевой главной после hero.

- **Данные**: `GET /api/public/demo-feed` (50 демо-новостей, кэш 60 с одним ключом, пагинации нет, `hasMore: false`), `useQuery` staleTime 30 с; `tagsMap` из `GET /api/public/demo-tags`. Ошибка/пусто → блок скрыт.
- **Вариант**: `portrait`, `showChart: true`.
- **Каскад — исключение**: у гостя нет разъезда (нет авторизации, демо-аккаунт). `CascadeStackCard` получает проп `onCascadeClick` → `navigate('/cascades?cluster=<id>')` (deep link, ТЗ-103), обычный клик → публичная `/news/:slug`.
- Каскадные поля (`cluster_*`) отдаёт и этот эндпоинт — гостевая лента выглядит как авторизованная (ТЗ-103 задача 3).

## Лента /news (NewsFeed) — не карусель, но тот же набор

`src/pages/NewsFeed.tsx`: карточки `portrait` + `showChart`, обёртка `CascadeStackCard`, провайдер разъезда стоит на странице (не в NewsCarousel), `data-newsfeed-card` на карточках. Локальный стейт (поиск/фильтры), не react-query-бесконечность.

Сетка ленты: 3 колонки, карточка растянута на всю ширину колонки (скоуп `.news-feed-grid` в `index.css`), зазор 12px по стандарту каруселей, контейнер 1200px (ТЗ-159).

Поисковая выдача (ТЗ-213/ТЗ-214/ТЗ-215): четыре раздела — «Прямое сходство» (exact-сетка), «По смыслу» (семантика, кнопка «Ещё по смыслу»), «Курсы по теме» (карусель `.row-scroll` с общим `CourseCard`) и «Уроки по теме» (`.row-scroll.lessons`, слот 300px, компактные `SearchLessonCard`). Контракт ответа, пагинация `semantic_offset`, пороги и фичефлаги — в **`docs/feed.md`**.

## Общая механика каскада во всех лентах

1. Бэкенд отдаёт `cluster_*` поля со списочных эндпоинтов (ТЗ-99, каст типов ТЗ-104 — `cluster_position` строго number).
2. `CascadeStackCard` рисует стопку всем картам каскада size>1 (толщина = size, ТЗ-105); NewsCard — чип, pending, рамку/свечение.
3. Клик первоисточника → панель каскада (разъезд ТЗ-101 у авторизованных, deep link у гостя); клик поздней карточки → новость; клик чипа → каскад.
4. Панель одна на провайдер — одновременно развёрнут максимум один каскад; открытие другого переключает, повторный клик по открытому сворачивает.
