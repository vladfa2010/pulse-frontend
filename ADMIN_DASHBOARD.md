# PULSE — Admin Dashboard

> **Версия:** 8.7.7
> **Дата:** 2026-10-21
> **Файлы:** `src/pages/Admin.tsx`, `src/lib/api.ts`, `src/pages/admin/UsersTab.tsx`, `src/pages/admin/UserDetailModal.tsx`, `src/pages/admin/UserActivityCharts.tsx`, `src/lib/echartsLoader.ts`, `src/pages/admin/TagsTab.tsx`, `src/pages/admin/TagDetailModal.tsx`, `src/pages/admin/TgAlertsTab.tsx`, `src/components/admin/EditableCard.tsx`, `src/components/admin/TagChipsInput.tsx`, `src/components/admin/TagTypeSelect.tsx`, `src/components/admin/SitesListInput.tsx`, `src/components/admin/Hint.tsx`, `src/routes/admin.ts`

---

## 1. ОБЗОР

Admin Dashboard — встроенная панель мониторинга LLM pipeline. Показывает метрики обработки новостей, ошибки LLM, графики и инструменты для ручного управления.

**Доступ:** только пользователи с `is_admin=true` в JWT токене. Не-админы редиректятся на `/`.

**URL:** `/admin` (HashRouter: `/#/admin`)

---

## 2. ЧТО РЕАЛИЗОВАНО

### 2.1 KPI Карточки (4 шт.)

| Карточка | Данные | Цветовая индикация |
|----------|--------|-------------------|
| **Success Rate** | `batches_success / batches_total` в процентах | Зелёный ≥90%, жёлтый ≥70%, красный <70% |
| **Batches** | `batches_total` | Синий (#60A5FA) |
| **Articles Processed** | `articles_processed` | Зелёный (#34D399) |
| **Queue** | `manual_queue` (статьи >3 попыток) | Красный (#EF4444) если >0 |

Subtitle на каждой карточке: `✓ {success} ~ {partial} ✗ {failed}`

### 2.2 SVG-график Success Rate (12 часов)

- **Тип:** линейный график, 100% SVG (без внешних библиотек)
- **Данные:** `hourly_trend` из `/admin/llm-dashboard`
- **Особенности:**
  - Grid lines (серые, 20% opacity)
  - Area fill под линией (градиент зелёный → прозрачный)
  - Hover tooltip: показывает hour + success/failed/partial
  - Линия зелёная (#34D399), stroke-width: 2

### 2.3 CSS-бары Errors by Type

- Горизонтальные прогресс-бары
- Максимум = max(count) среди всех типов ошибок
- Цвета по типу:
  - `llm-timeout` → #FBBF24 (жёлтый)
  - `llm-rate-limit` → #F59E0B (оранжевый)
  - `llm-parse` → #EF4444 (красный)
  - `llm-empty` → #9CA3AF (серый)
  - остальные → #EF4444 (красный)

### 2.4 Таблица Problem Articles

- **Колонки:** Title | Error | Atm | Last Retry | Tags | Actions
- **Фичи:**
  - Multi-select чекбоксы на каждой строке
  - Bulk Retry / Ignore — для выбранных
  - Raw Preview Modal — кнопка 👁, открывает JSON через Portal
  - CSV Export — скачивание всех failed статей

### 2.5 Raw Preview Modal

- React Portal → `document.body`
- Показывает `llm_raw_preview` (JSON, formatted)
- 80vw × 80vh, backdrop с затемнением
- ESC или кнопка X — закрыть

### 2.6 Backfill UI

- Поле ввода: тег (например, `"apple"`) или список ID через запятую
- Кнопка "Run Backfill"
- Результат: `processed`, `succeeded`, `failed`

### 2.7 Cleanup Failed Articles UI

Кнопка **"Удалить ошибки"** в правом верхнем углу вкладки **LLM Metrics**.

**Flow:**
```
[Кнопка "Удалить ошибки"]
           │
           ▼
[Модалка подтверждения]
"Будут удалены все статьи с LLM-ошибками (N шт.)"
           │
           ▼
[POST /cleanup-failed-articles]
           │
           ▼
[Модалка успеха]
"Ошибки удалены. Удалено N статей."
```

**Поведение:**
- Кнопка видна только на вкладке **LLM Metrics**
- Disabled, если `total_failed === 0`
- Использует admin JWT (не требует `x-trigger-secret`)
- После успеха автоматически обновляет метрики (`loadData`)

**Важно:** удаляются только статьи с `llm_error IS NOT NULL`. Успешно обработанные статьи не трогаются.

### 2.7 Users Tab (4-я вкладка)

**Файлы:** `src/pages/admin/UsersTab.tsx`, `src/pages/admin/UserDetailModal.tsx`

#### UsersTab — таблица всех пользователей

| Колонка | Что показывает |
|---------|---------------|
| **User** | Аватар + username + email |
| **Status** | `admin` (жёлтый) / `blocked` (красный) / `active` (зелёный) |
| **Sub** | Дней до окончания подписки; если подписка активна и автопродление отключено, показывается оранжевый бейдж `no renew` |
| **Tags** | Количество тегов в портфолио |
| **Reads** | Прочитанных статей |
| **Paid** | Количество платежей |
| **Amount** | Общая сумма платежей (RUB) |
| **Actions** | Toggle Admin / Toggle Block |

**Summary row:** {N} users · {N} subscribed · {N} blocked · {total} RUB

#### UserDetailModal — карточка пользователя

Открывается по клику на строку в таблице. React Portal → `document.body`.

| Секция | Данные |
|--------|--------|
| **Header** | Username, email, кнопки Toggle Admin / Toggle Block |
| **Metrics** | Subscription (дней, статус автопродления ON/OFF, кнопка Enable/Disable), Total Paid, Tags count, Articles Read |
| **Channels** | Telegram ON/OFF, Email ON/OFF, Last login |
| **Activity Chart** | SVG bar chart `LoginChart` — входы за 30 дней по дням, данные из `login_history` (источник `user_logins`, НЕ `user_news_reads`) |
| **Tags** | Все теги из `portfolios` |
| **Payments** | Таблица: дата, сумма, статус, метод |
| **Subscription management** | Выбор тарифа + редактор даты окончания + быстрые кнопки `+1 / +3 / +12 мес` |
| **Активность** (ТЗ-122) | `UserActivityCharts.tsx`: bubble-график «Действия по часам» (час по мск × тип события, размер пузыря ~ √count) + «Таймлайн событий» (time-ось, цвет точки по типу). Данные: `GET /api/admin/metrics/flow?period=30&user_id=<uuid>`. ECharts подгружается лениво через `src/lib/echartsLoader.ts`, RU-лейблы типов — `EVENT_TYPE_LABELS` |
| **История действий** | Последние 20 событий пользователя из `user_events` (все типы событий, не только админские); автообновляется после действий админа |
| **Reset Password** | Поле ввода + кнопка "Set Password" (bcrypt hash) |
| **Danger Zone** | Удаление аккаунта пользователя: `GET /api/admin/users/:id/delete-preview` (предпросмотр — теги, shared-портфели, автопродление) → подтверждение вводом email → удаление |

**Действия админа:**
- **Toggle Admin** — назначить/снять `is_admin` (нельзя для себя)
- **Toggle Block** — заблокировать/разблокировать `is_blocked` (нельзя для себя)
- **Toggle Auto-renew** — включить/отключить автопродление рекуррентных платежей (только для активной подписки; открывает диалог подтверждения)
- **Change plan** — назначить активный неархивированный тариф; лишние теги замораживаются, автопродление отключается
- **Extend subscription** — задать точную дату окончания или прибавить месяцы; сбрасываются `expiry_notified` и напоминания

#### Auto-renew control

Блок **Subscription** в карточке пользователя содержит текущий статус автопродления:
- `Auto-renew ON` (синий) — при наступлении `subscription_expires_at` cron попытается списать оплату с сохранённой карты.
- `Auto-renew OFF` (оранжевый) — подписка остаётся активной до `subscription_expires_at`, после чего автопродление не произойдёт.

Кнопка **Enable / Disable** показывается только у активной подписки. При клике открывается диалог подтверждения:
- При **включении** автопродления: показывается пользователь, тариф и дата следующего списания (`subscription_expires_at`).
- При **отключении**: показывается дата, до которой подписка останется активной, и предупреждение, что после неё списания не будет.

После подтверждения frontend вызывает:
```typescript
await adminApi.post(`/api/admin/users/${userId}/auto-renew`, { enabled: boolean })
```

Backend отвечает `{ success, enabled, subscription: { plan, expires_at, auto_renew } }`. Локальное состояние `data.user.subscription_auto_renew` обновляется без перезагрузки всей модалки.

**Ограничения:**
- Включить автопродление можно только если у пользователя есть активная сохранённая карта (`user_payment_methods`). Иначе — `400 No saved payment method`.
- Текущий план пользователя не должен быть архивирован (`deleted_at IS NULL`) или неактивным (`is_active = TRUE`). Иначе — `400 Current plan is not available for renewal`.
- Повторное включение/отключение в том же состоянии возвращает `409 Auto-renew already enabled/disabled`.

#### Plan & subscription control

Блок **Subscription management** позволяет админу вручную изменить тариф и срок действующей подписки пользователя.

**Смена тарифа:**
- Select показывает только активные неархивированные тарифы (`is_active = TRUE AND deleted_at IS NULL`).
- Frontend:
  ```typescript
  await adminApi.post(`/api/admin/users/${userId}/change-plan`, { planId })
  ```
- Backend:
  - обновляет `subscription_plan`, `subscription_billing_cycle = plan.billing_frequency`, `subscription_active = TRUE`, `subscription_auto_renew = FALSE`, `scheduled_plan_downgrade = NULL`;
  - вызывает `freezeExcessTags()` и `unfreezeTagsUpToLimit()`;
  - логирует `admin_changed_plan` в `user_events`.
- Response:
  ```json
  { "success": true, "previousPlan": "premium", "newPlan": "basic", "activeTags": 3, "frozenTags": 2 }
  ```
- UI показывает итоговое сообщение с количеством активных/замороженных тегов.

**Изменение срока подписки:**
- Frontend — точная дата:
  ```typescript
  await adminApi.post(`/api/admin/users/${userId}/extend-subscription`, { expiresAt: '2026-08-31' })
  ```
- Frontend — добавить месяцы:
  ```typescript
  await adminApi.post(`/api/admin/users/${userId}/extend-subscription`, { addMonths: 3 })
  ```
- Backend:
  - `expiresAt` — устанавливает `subscription_expires_at` в указанную дату;
  - `addMonths` — прибавляет N месяцев к текущему сроку (или к `NOW()`, если подписка уже истекла);
  - `subscription_active = TRUE`;
  - сбрасывает `expiry_notified = '{}'`, чтобы повторно отправить уведомления об истечении;
  - удаляет отправленные напоминания `reminder_3d` / `reminder_1d` из `subscription_notifications_sent`;
  - логирует `admin_extended_subscription` в `user_events`.
- Response:
  ```json
  { "success": true, "previousExpiresAt": "2026-07-27T00:00:00.000Z", "newExpiresAt": "2026-08-27T00:00:00.000Z" }
  ```
- UI автоматически обновляет дату в input и перезагружает **Activity log**.

**Activity log:**
- Frontend:
  ```typescript
  await adminApi.get(`/api/admin/activity-log?userId=${userId}&limit=20`)
  ```
- Показывает последние 20 событий пользователя: дата, тип события (RU-лейбл через `formatEventType`), email админа (только если событие админское — `event_data.admin_id`), детали.
- Роут отдаёт **все** типы событий из `user_events` (не только админские): регистрация, входы, просмотры страниц, платежи и т.д. Админские события помечаются `admin_*`:
  - `admin_changed_plan` — смена тарифа;
  - `admin_extended_subscription` — изменение срока подписки.
- Activity log автоматически перезагружается (`loadActivityLog`) после действий админа — смены тарифа, продления подписки, reset password и др.

### 2.8 Tags Tab (6-я вкладка)

**Файлы:** `src/pages/admin/TagsTab.tsx`, `src/pages/admin/TagDetailModal.tsx`, `src/components/admin/EditableCard.tsx`, `src/components/admin/TagChipsInput.tsx`, `src/components/admin/TagTypeSelect.tsx`

#### TagsTab — таблица всех тегов

| Колонка | Что показывает |
|---------|---------------|
| **Tag** | Название тега + ID; у фабричных тегов бейдж «auto» (голубой, TZ-286) |
| **Type** | company / sector / country / commodity / index |
| **Articles (30d)** | Количество статей за 30 дней |
| **Subscribers** | Количество подписчиков |
| **Keywords** | Количество ключевых слов |
| **Created** | Дата создания |

**Search:** фильтр по названию тега (client-side).

**Клик на строку** → открывает TagDetailModal.

---

#### Подтаба «Автотеги» (TZ-286, переключатель «Все | Автотеги» в шапке)

Источник данных — `GET /api/admin/tags/auto`: теги с маркером `_auto` в `enriched_data`, созданные фабрикой из 5 потоков аномалий рынка (leaders / volumeDay / volumeHour / volume15m / level2monsters, скан каждые 10 минут, throttle TAG_FACTORY_PER_MIN созданий/мин). Сортировка по `created_at` desc, автообновление раз в минуту.

| Колонка | Что показывает |
|---------|---------------|
| **Tag** | Имя + verified-бейдж + бейдж «auto» |
| **Ticker** | База тикера (без `-RM`; полный marketSymbol — в enriched_data.symbol) |
| **Sources** | Чипы потоков: leaders / vol D / vol H / vol 15m / L2 |
| **Created** | Дата создания фабрикой |
| **LLM** | ✓ зелёным, если фоновое обогащение отработало (`description_ru` непустой); «—» — не доехало → откройте карточку и нажмите Enrich |
| **Scan** | Ретроскан новостей: «N matched» / «running» / «—» |
| **24h / 7d / Subs** | Новости за сутки/неделю и число подписчиков |
| **Last** | Последняя новость по тегу |

**Действия:** 👁 hide/show → `PATCH /api/admin/tags/:tagId/auto-hide` (скрытый тег исчезает с карты «Где активности» — `tag`/`news24` в `/api/market-map/leaders` станут null — но остаётся в реестре; подписки и `matched_tags` не трогаются); 🗑 удалить — существующий `DeleteConfirmModal` + `DELETE /api/admin/tags/:tagId`. Скрытые строки полупрозрачные. Клик по строке → TagDetailModal (все 15 секций, ручной Enrich).

**Пустое состояние:** «Автотегов пока нет — фабрика создаст их из потоков аномалий».

---

#### TagDetailModal — карточка тега с inline editing и обогащением

Открывается по клику на строку в таблице. React Portal → `document.body`.

**Header карточки** содержит две action-кнопки:

| Кнопка | Endpoint | Что делает | Состояния |
|--------|----------|-----------|-----------|
| **Enrich Tag** | `POST /admin/tags/:tagId/enrich` | Запускает LLM-обогащение через forced `$web_search`: ищет в интернете актуальные website, ticker, описание, синонимы и продукты, затем обновляет `enriched_data`, `keywords` и `tag_type` в БД | idle (зелёная) → loading «Enriching...» (серая, спиннер) → success «Enriched!» (зелёная, 3 сек) |
| **Backfill** | `POST /admin/backfill` | Пересчитывает LLM-анализ для статей этого тега (до 100 шт), очищает ошибки, обновляет sentiment и reasoning | текстовый результат `processed / OK / fail` |

**Все 15 секций карточки:**

| # | Секция | Редактирование | Пустое значение |
|---|--------|---------------|-----------------|
| — | **Verified** | Toggle в header карточки (hint: «ни на что не влияет, не сбрасывается обогащением») | — |
| 1 | **Type** | Dropdown (company/ticker/sector/trend/person/commodity/index/currency) | — |
| 2 | **Ticker** | Text input (auto-uppercase) | "Not set" |
| 3 | **Sites** | `SitesListInput`: список URL (+ Enter, − ×, max 10). Первый URL = `official`, sync с legacy `website` | "Not set" |
| 4 | **Wikipedia** | Text input (URL валидация). Только админка | "Not set" |
| 5 | **Country** | Text input. Primary-страна: перезаписывается из `geo_countries[0]` | "Not set" |
| 6 | **ISIN** | Text input (`^[A-Z]{2}[A-Z0-9]{9}[0-9]$`) | "Not set" |
| 7 | **Geo: Countries** | `TagChipsInput` (max 10). Первый элемент sync → `country` | "Not set" |
| 8 | **Geo: Regions** | `TagChipsInput` (max 10) | "Not set" |
| 9 | **Geo: Cities** | `TagChipsInput` (max 10), HQ-город первым | "Not set" |
| 10 | **Sectors** | `TagChipsInput` (max 10). Первый элемент sync → legacy `sector` | "Not set" |
| 11 | **Trends** | `TagChipsInput` (max 10). Первый элемент sync → legacy `trend` | "Not set" |
| 12 | **Description** | Textarea (max 5000) | "Not set" |
| 13 | **Key Products** | Tag chips. Попадают в keywords | "Not set" |
| 14 | **Keywords** | Tag chips (max 100), flat-колонка | "Not set" |
| 15 | **Related Tags** | Tag chips (max 20). В keywords НЕ попадают | "Not set" |
| 16 | **Synonyms (RU)** | Tag chips (max 20). Попадают в keywords | "Not set" |
| 17 | **Synonyms (EN)** | Tag chips (max 20). Попадают в keywords | "Not set" |
| 18 | **Activity Chart** | SVG bar chart, 30 дней | "No data" |
| 19 | **Recent Articles** | Список с sentiment score | — |
| 20 | **Subscribers** | Список подписчиков | — |

> **Примечание:** у каждой секции есть иконка `?` (`Hint.tsx`) — CSS-only тултип с описанием поля: что это, откуда берётся, влияет ли на матчинг.

### 2.9 Alerts Tab (8-я вкладка)

**Файлы:** `src/pages/admin/TgAlertsTab.tsx` (типы событий приходят с бэкенда из `ALERT_EVENT_TYPES` — см. TG Alerts Endpoints)

Настройка мгновенных Telegram-уведомлений админам о событиях пользователей. Порядок вкладок в `TAB_ORDER` (`src/pages/Admin.tsx`): llm, sources, source_settings, users, push, tags, tariffs, **alerts** (8-я).

| Элемент | Описание |
|---------|----------|
| **Chat ID** | Telegram Chat ID (число или `-123456789` для групп) |
| **Активны** | Вкл/выкл все алерты для этого админа |
| **События** | Чекбоксы — 28 типов событий: регистрация, вход, «забыли пароль», сброс пароля, добавление/удаление тега, оплата, активация/отмена подписки, подключение/отключение Telegram, подключение/отключение Email, голос за индекс настроений, просмотр тарифов, заказ фактчека, просмотр портфеля, клик «+ Портфель», создание портфеля, добавление/закрытие позиции, начало курса, прохождение урока, завершение курса, открытие недельного отчёта, открытие каскадов, открытие ленты (антифлуд 60 мин), выгрузка базы пользователей админом |
| **Тест** | `POST /admin/tg-alerts/test` — отправляет тестовое сообщение в указанный чат. **Не сбрасывает выбранные события** — сохраняет текущий `event_types` и обновляет только `tg_chat_id` / `is_active`. |
| **Сохранить** | `PUT /admin/tg-alerts/settings` — сохраняет настройки |

**Антифлуд:** у типа `page_view_feed` на бэкенде задан `minIntervalMin: 60` — повторные алерты об открытии ленты от одного пользователя не чаще раза в час.

**Flow алерта:**
```
Событие пользователя → logUserEvent() → notifyAdmins() → sendTelegramMessage()
```

- `logUserEvent` находится на бэкенде в `src/services/activityLog.ts`.
- `notifyAdmins` находится на бэкенде в `src/services/adminAlerts.ts`.
- Типы событий вынесены на бэкенде в `src/types/events.ts` (`UserEventType`).
- Алерты рассылаются fire-and-forget: ошибка отправки не ломает основной flow.

### 2.10 TimeMachine Tab (19-я вкладка, ТЗ-278)

**Файл:** `src/pages/admin/TimeMachineTab.tsx` · **URL:** `/admin?tab=timemachine` · иконка `Waves`, бейдж `new`.

Live-диагностика WSS-фабрики данных (admin-only, бэкенд читает из памяти, в БД не пишет; подробнее — `pulse-backend/docs/timemachine.md`):

| Суб-таб | Данные и опрос (только пока вкладка видима) |
|---------|---------------------------------------------|
| **Обзор и ключи** | `GET /api/admin/timemachine/status` каждые 5 с: пилюля статуса (`online` / `reconnecting` / `auth_error` / `disabled` / `connecting`), эндпоинт, задержка ping/pong (если есть), аптайм (замирает при обрыве), последнее сообщение, reconnect'ы, счётчики дельт, маска ключа `wp9xud…26-g` с копированием маски (clipboard + fallback `execCommand`; полный ключ бэкенд не отдаёт), подписанные потоки с `row_count` и **`seq`** |
| **Монстры стакана** | `GET /api/admin/timemachine/monsters` каждые 2 с: тикер, BID (`#34D399`) / ASK (`#F87171`), цена, объём, `× к среднему` (`#FBBF24`), вспышка изменённых/удалённых строк на 1,5 с (база создаётся только после первого реального снапшота `updated_at != null` и сбрасывается при уходе с суб-таба) |
| **Лидеры рынка** | `GET /api/admin/timemachine/leaders` каждые 10 с: секции «Победители» (`pct >= 0`, нейтральный цвет для `0%`) и «Проигравшие» (`pct < 0`), пустая секция скрыта, цена, изменение, %, объём, оборот (тыс./млн/млрд ₽) |

- Цепочка `setTimeout` + флаг `inFlight` (нет параллельных запросов даже при быстром `hidden → visible` в полёте), пауза по `visibilitychange`, очистка таймеров при уходе с вкладки. Суб-табы — `role="tablist"/"tab"`, таблицы — `overflow-x-auto` + `min-w-*`.
- Состояния: «Ожидание первого снапшота…», «Нет доступа» (403), плашки 429 и «Нет связи с сервером» (таймаут/сбой сети/5xx), красный баннер 401 без таблиц, «данные на момент обрыва» при `reconnecting`, «TimeMachine не настроен» при `disabled`.
- Тесты: `src/pages/admin/__tests__/timemachine.tz278.test.tsx` (15 кейсов).

---

##### Enrich Tag — подробно

**Когда использовать:**
- Тег создан давно и `enriched_data = null` — все поля пустые.
- Нужно обновить устаревшие данные (тикер, сайт, описание) из интернета.
- После ручных правок хочется получить свежий автоматический вариант.

**Flow:**
1. Админ кликает **Enrich Tag**.
2. Frontend шлёт `POST /admin/tags/:tagId/enrich`.
3. Backend:
   - загружает тег из `user_defined_tags`;
   - вызывает `enrichTagViaLLM(tag.tag_name)` (forced `$web_search`, mismatch guard);
   - если LLM вернул `null` — отвечает `502` с ошибкой;
   - иначе обновляет `enriched_data`, `keywords` (base + enriched) и `tag_type`;
   - инвалидирует кэш тегов и будит no-tags статьи для повторного матчинга.
4. Frontend получает `success: true`, показывает «Enriched!» и перезагружает карточку (`load()`).

**Время выполнения:** 10–30 секунд (два round-trip к API Kimi + веб-поиск).

**Ошибки:**
- `502` — LLM не смог найти сущность или сработал mismatch guard.
- `404` — тег не найден.
- `500` — внутренняя ошибка сервера.

**Примечание:** обогащение перезаписывает `enriched_data`. Если ранее были ручные правки, они заменятся результатом LLM.

---

#### Inline Editing — как работает

**Принцип:** Каждая секция — `EditableCard`. При наведении появляется карандаш (Pencil). Клик → режим редактирования.

**UI режимов:**
```
[Просмотр]          [Редактирование]         [Сохранение]
┌─────────────┐    ┌─────────────────┐      ┌─────────────┐
│ Ticker   [✎]│    │ Ticker  [✓] [✗]│      │ Ticker ...  │
│ SBER        │    │ ┌─────────────┐ │      │ Saving...   │
└─────────────┘    │ │ SBERA       │ │      └─────────────┘
                   │ └─────────────┘ │
                   └─────────────────┘
```

**Компоненты:**

| Компонент | Файл | Назначение |
|-----------|------|-----------|
| `EditableCard` | `EditableCard.tsx` | Обертка: view ↔ edit, hover pencil, save/cancel, цветные рамки, опциональный `hint` (tooltip) |
| `TagChipsInput` | `TagChipsInput.tsx` | Чипсы: Enter/Comma добавить, × удалить, Backspace удалить последний |
| `TagTypeSelect` | `TagTypeSelect.tsx` | Dropdown: company/ticker/sector/trend/person/commodity/index/currency (8 типов из TAG_TYPES) |
| `SitesListInput` | `SitesListInput.tsx` | Список сайтов с official-меткой для первого элемента, валидация URL, max 10 |
| `Hint` | `Hint.tsx` | CSS-only tooltip (HelpCircle) |

**Состояния карточки:**

| Состояние | Визуал | Длительность |
|-----------|--------|-------------|
| Просмотр | Серая рамка (#222) | Постоянно |
| Hover | Карандаш появляется | Пока hover |
| Редактирование | Жёлтая рамка (#FBBF24) | Пока edit |
| Сохранение | "Saving..." текст | ~1-2 сек |
| Успех | Зелёная рамка (#34D399) | 2 сек |
| Ошибка | Красная рамка (#EF4444) + текст | Пока не отменят |

**API:**
```
PUT /admin/tags/:tagId
Body: { field: value }  // partial update — только переданные поля
Response: { success, updated_fields, tag }
```

**Хранение:** `tag_type`, `is_verified` и `keywords` — отдельные колонки. Всё остальное — в `enriched_data` JSONB. PUT endpoint мержит изменения в памяти на сервере (merge в JS), а не через `jsonb_build_object`, чтобы одинаково работать на PostgreSQL и SQLite.

**Особенности:**
- **Verified:** toggle в header карточки, сохраняется в flat-колонке `is_verified` и переживает повторное LLM-обогащение
- **Sites:** список URL через `SitesListInput`; первый элемент синхронизируется с legacy `website`
- **ISIN:** валидация по формату `^[A-Z]{2}[A-Z0-9]{9}[0-9]$`
- **Sectors / Trends:** массивы строк, первый элемент синхронизируется с legacy `sector` / `trend`
- **Geo: Countries / Regions / Cities:** массивы строк (max 10); первый элемент Geo: Countries синхронизируется с полем `country`. Гео-поля — задел под гео-матчинг новостей и карту; в keywords не попадают
- **Keywords:** защита minItems=1 (нельзя удалить последний keyword)
- **Related Tags:** проверка circular reference (нельзя сослаться на самого себя)
- **Description:** max 5000 символов
- **Tag chips:** автодобавление при потере фокуса (blur) — не нужно жать Enter
- **Person тип:** для людей (Илон Маск, Сергей Греф)

### 2.9 Auto-refresh

Каждые 60 секунд автоматически перезагружает данные:
```typescript
useEffect(() => {
  const interval = setInterval(loadData, 60000)
  return () => clearInterval(interval)
}, [])
```

---

## 3. API ENDPOINTS

### GET /admin/llm-dashboard (admin only)

```json
{
  "today": {
    "batches_total": 215,
    "batches_success": 97,
    "batches_partial": 0,
    "batches_failed": 118,
    "success_rate": 45.1,
    "articles_processed": 2041,
    "articles_failed": 1296,
    "manual_queue": 33
  },
  "errors_by_type": [
    {"sentiment_source": "llm-timeout", "count": "95"}
  ],
  "hourly_trend": [
    {"hour": "2026-06-02T16:00:00.000Z", "success": "6", "failed": "7", "partial": "0"}
  ],
  "per_tag": [
    {"tag": "россия", "articles": "161", "success": "106"}
  ]
}
```

### GET /admin/llm-errors?limit=50&hours=24 (admin only)

```json
{
  "total_failed": 95,
  "by_type": [{"sentiment_source": "llm-timeout", "count": "95"}],
  "manual_queue_count": 33,
  "recent": [
    {
      "id": "...",
      "title_ru": "...",
      "published_at": "2026-06-02T16:19:03.000Z",
      "sentiment_source": "llm-error",
      "llm_error": "timeout of 30000ms exceeded",
      "llm_attempts": 1,
      "llm_raw_preview": null,
      "matched_tags": []
    }
  ]
}
```

### POST /cleanup-failed-articles (admin or trigger secret)

Удаляет все новости с `llm_error IS NOT NULL`.

**Авторизация:**
- `x-trigger-secret: <CRON_SECRET_KEY>` — для cron/manual вызовов
- `Authorization: Bearer <admin JWT>` — для вызова из Admin Dashboard

**Запрос из UI:**
```typescript
await adminApi.post('/cleanup-failed-articles', {})
```

**Ответ:**
```json
{ "deleted": 42, "message": "Removed 42 articles with llm_error. Deferred processor queue cleared." }
```

### POST /admin/backfill (admin only)

Тело запроса:
```json
{"tag": "apple"}
// или
{"newsIds": ["id1", "id2"]}
// или
{"tag": "apple", "since": "24h"}
```

Ответ:
```json
{"processed": 10, "succeeded": 8, "failed": 2}
```

### GET /api/admin/users (admin only)

Возвращает всех пользователей с агрегатами:
- `total_payments` — количество успешных платежей
- `total_amount` — сумма платежей
- `tag_count` — тегов в портфолио
- `active_channels` — подключенных каналов (TG/email)
- `articles_read` — прочитанных статей
- `last_login_at` — из `user_sessions`

### GET /api/admin/users/:id (admin only)

Полная карточка пользователя:
- User data (включая `is_blocked`, `subscription_auto_renew`)
- Payments: список + `total_amount`
- Tags: из `portfolios`
- Channels: TG/email статус из `user_channels`
- Login history: 30 дней активности
- Notifications: настройки уведомлений

### POST /api/admin/users/:id/reset-password (admin only)

```json
{"password": "newpassword123"}  // min 6 chars
```

### POST /api/admin/users/:id/toggle-admin (admin only)

Нельзя изменить свой собственный статус. Возвращает `{ is_admin: boolean }`.

### POST /api/admin/users/:id/toggle-block (admin only)

Нельзя заблокировать себя. Создаёт `is_blocked` колонку если не существует. Возвращает `{ is_blocked: boolean }`.

### POST /api/admin/users/:id/auto-renew (admin only)

Включает/отключает автопродление рекуррентных платежей для пользователя.

**Запрос:**
```json
{ "enabled": true }
```

**Ответ (200):**
```json
{
  "success": true,
  "enabled": true,
  "subscription": {
    "plan": "premium",
    "expires_at": "2026-08-15T00:00:00Z",
    "auto_renew": true
  }
}
```

**Ошибки:**
- `404` — пользователь не найден.
- `400` — `enabled = true`, но у пользователя нет сохранённой карты (`user_payment_methods`).
- `400` — `enabled = true`, но текущий план удалён или неактивен.
- `409` — автопродление уже находится в запрошенном состоянии.

### POST /api/admin/users/:id/change-plan (admin only)

Ручная смена тарифа пользователя.

**Запрос:**
```json
{ "planId": "basic" }
```

**Ответ (200):**
```json
{
  "success": true,
  "previousPlan": "premium",
  "newPlan": "basic",
  "activeTags": 3,
  "frozenTags": 2
}
```

**Ошибки:**
- `400` — `planId` отсутствует или не строка.
- `400` — тариф не найден, неактивен или архивирован.
- `500` — внутренняя ошибка.

### POST /api/admin/users/:id/extend-subscription (admin only)

Ручное продление или изменение срока подписки пользователя.

**Запрос (точная дата):**
```json
{ "expiresAt": "2026-08-31" }
```

**Запрос (+N месяцев):**
```json
{ "addMonths": 3 }
```

**Ответ (200):**
```json
{
  "success": true,
  "previousExpiresAt": "2026-07-27T00:00:00.000Z",
  "newExpiresAt": "2026-08-27T00:00:00.000Z"
}
```

**Ошибки:**
- `400` — не передан `expiresAt` или `addMonths`.
- `400` — `expiresAt` не валидная дата.
- `500` — внутренняя ошибка.

### GET /api/admin/activity-log (admin only)

История событий пользователей из таблицы `user_events`. Отдаёт **все** типы событий (не только админские) — регистрация, входы, просмотры страниц, платежи, админские действия `admin_*` и т.д. Email админа (`actor_email`) заполняется только для событий с `event_data.admin_id`.

**Query params:**
- `userId` — фильтр по конкретному пользователю (опционально)
- `limit` — максимум записей, default 100, max 500

**Ответ (200):**
```json
{
  "logs": [
    {
      "id": "...",
      "user_id": "...",
      "event_type": "admin_changed_plan",
      "event_data": {
        "admin_id": "...",
        "previous_plan": "premium",
        "new_plan": "basic",
        "frozen_tags": 2
      },
      "created_at": "...",
      "target_email": "user@example.com",
      "actor_email": "admin@example.com"
    }
  ]
}
```

### GET /admin/tags (admin only)

Список всех тегов с агрегатами:
```json
{
  "hours": 24,
  "total": 42,
  "tags": [
    {
      "tag_id": "сбербанк",
      "tag_name": "Сбербанк",
      "tag_type": "company",
      "keywords": ["сбер", "сбербанк"],
      "created_at": "2026-01-15T10:00:00Z",
      "is_verified": true,
      "subscriber_count": 15,
      "articles_24h": 5,
      "articles_7d": 30,
      "articles_30d": 120,
      "avg_sentiment": 3.2,
      "llm_success": 118,
      "llm_failed": 2,
      "last_article_at": "2026-07-23T08:00:00Z"
    }
  ]
}
```

### GET /admin/tags/:tagId (admin only)

Полная карточка тега:
```json
{
  "tag": {
    "tag_id": "сбербанк",
    "tag_name": "Сбербанк",
    "tag_type": "company",
    "keywords": ["сбер", "сбербанк"],
    "created_at": "2025-01-15T10:00:00Z",
    "is_verified": true,
    "related_tags": ["втб", "т-банк"],
    "ticker": "SBER",
    "website": "https://www.sberbank.ru",
    "websites": ["https://www.sberbank.ru"],
    "wikipedia_url": "https://ru.wikipedia.org/wiki/Сбербанк_России",
    "country": "Россия",
    "isin": "RU0009029540",
    "sectors": ["Финансы", "Банки"],
    "trends": ["Digital banking", "Fintech"],
    "geo_countries": ["Россия"],
    "geo_regions": ["Московская область"],
    "geo_cities": ["Москва"],
    "description": "Крупнейший банк России...",
    "key_products": ["Кредиты", "Депозиты", "Инвестиции"],
    "synonyms_ru": ["сбер"],
    "synonyms_en": ["sberbank"]
  },
  "daily_stats": [],
  "recent_articles": [],
  "subscribers": []
}
```

### TG Alerts Endpoints

#### GET /admin/tg-alerts/settings

Возвращает текущие настройки алертов для авторизованного админа + список доступных событий.

```json
{
  "settings": {
    "id": "...",
    "tg_chat_id": "123456789",
    "event_types": ["register", "payment_completed", "page_view_plans", "page_view_feed", "position_added"],
    "is_active": true
  },
  "event_types": [
    { "value": "register", "label": "Регистрация" },
    { "value": "login", "label": "Вход" },
    { "value": "forgot_password", "label": "Забыли пароль" },
    { "value": "password_reset", "label": "Сброс пароля" },
    { "value": "tag_added", "label": "Добавлен тег" },
    { "value": "tag_removed", "label": "Удалён тег" },
    { "value": "payment_completed", "label": "Оплата" },
    { "value": "subscription_activated", "label": "Подписка активирована" },
    { "value": "subscription_cancelled", "label": "Подписка отменена" },
    { "value": "telegram_connected", "label": "Telegram подключён" },
    { "value": "telegram_disconnected", "label": "Telegram отключён" },
    { "value": "email_connected", "label": "Email подключён" },
    { "value": "email_disconnected", "label": "Email отключён" },
    { "value": "sentiment_vote", "label": "Прогноз индекса (голос)" },
    { "value": "page_view_plans", "label": "Просмотр тарифов" },
    { "value": "factcheck_ordered", "label": "Заказан фактчек" },
    { "value": "page_view_portfolio", "label": "Просмотр портфеля" },
    { "value": "portfolio_add_clicked", "label": "Нажал + Портфель" },
    { "value": "portfolio_created", "label": "Портфель создан" },
    { "value": "position_added", "label": "Позиция добавлена" },
    { "value": "position_closed", "label": "Позиция закрыта" },
    { "value": "course_started", "label": "Начал курс" },
    { "value": "lesson_completed", "label": "Прошёл урок" },
    { "value": "course_completed", "label": "Прошёл курс" },
    { "value": "weekly_report_viewed", "label": "Открыл еженедельный репорт" },
    { "value": "cascades_viewed", "label": "Открыл каскады" },
    { "value": "page_view_feed", "label": "Открыл ленту", "minIntervalMin": 60 },
    { "value": "admin_export_users", "label": "⚠️ Выгрузка базы пользователей" }
  ]
}
```

Итого 28 типов: 16 базовых (register … factcheck_ordered), портфельные (`page_view_portfolio`, `portfolio_add_clicked`, `portfolio_created`), позиции (`position_added`, `position_closed`), образовательные (`course_started`, `lesson_completed`, `course_completed`), view-события (`weekly_report_viewed`, `cascades_viewed`, `page_view_feed` с антифлудом 60 мин) и `admin_export_users`.

#### PUT /admin/tg-alerts/settings

Сохраняет настройки алертов.

```json
{
  "tg_chat_id": "123456789",
  "event_types": ["register", "payment_completed"],
  "is_active": true
}
```

#### POST /admin/tg-alerts/test

Отправляет тестовое сообщение в указанный чат.

```json
{ "tg_chat_id": "123456789" }
```

#### POST /events/page-view (auth required)

Логирует просмотр страницы авторизованным пользователем. Whitelist — 5 страниц, каждая маппится на своё событие в пайплайне алертов:

| `page` | Событие | Фронтовый вызов |
|--------|---------|-----------------|
| `plans` | `page_view_plans` | `Pricing.tsx:142` — `api.post('/events/page-view', { page: 'plans' })` |
| `portfolio` | `page_view_portfolio` | `PortfolioPage.tsx:73` — `api.post('/events/page-view', { page: 'portfolio' })` |
| `cascades` | `cascades_viewed` (ТЗ-123) | `CascadesPage.tsx:81` — `if (isLoggedIn) api.post(..., { page: 'cascades' })` |
| `weekly-report` | `weekly_report_viewed` | `WeeklyReportPage.tsx:651` — `if (isLoggedIn) api.post(..., { page: 'weekly-report' })` |
| `feed` | `page_view_feed` (ТЗ-122, антифлуд 60 мин) | `NewsFeed.tsx:69` — `if (isLoggedIn) api.post(..., { page: 'feed' })` |

Все вызовы — только при `isLoggedIn`; неизвестные значения `page` молча игнорируются (всё равно `200 { success: true }`).

**Request:**
```http
POST /events/page-view
Authorization: Bearer <JWT_TOKEN>
Content-Type: application/json

{ "page": "plans" }      // или portfolio / cascades / weekly-report / feed
```

> ⚠️ Важно: `api` клиент добавляет `/api` prefix автоматически, поэтому путь указывается без `/api`.

**Response (успех):**
```json
{ "success": true }
```

#### POST /events/click (auth required)

Логирует клик по кнопке авторизованным пользователем.

**Request:**
```http
POST /events/click
Authorization: Bearer <JWT_TOKEN>
Content-Type: application/json

{ "button": "add_portfolio" }
```

> Frontend-запрос из `PortfolioPage.tsx`: `api.post('/events/click', { button: 'add_portfolio' })`.

**Response (успех):**
```json
{ "success": true }
```

### PUT /admin/tags/:tagId (admin only)

Partial update — только переданные поля:
```json
// Request
{"ticker": "SBER", "websites": ["https://sberbank.ru"]}

// Response
{"success": true, "updated_fields": ["ticker", "websites", "website"], "tag": {...}}
```

**Хранение:** `tag_type`, `is_verified` и `keywords` — отдельные колонки. Всё остальное — в `enriched_data` JSONB (merge в JS на сервере, чтобы одинаково работать на PostgreSQL и SQLite).

**Поля, принимаемые endpoint'ом** (сверено с `TAG_UPDATE_RULES` в `src/index.ts`):

| Поле | Тип | Валидация | Хранение | Sync |
|------|-----|-----------|----------|------|
| `tag_type` | enum | 8 типов из `TAG_TYPES` | flat-колонка | — |
| `keywords` | string[] | max 100, item ≤ 100 | flat-колонка | Отключает автосборку из `enriched_data` |
| `is_verified` | boolean | — | flat-колонка | Переживает re-enrich |
| `ticker` | string | 1–20, `^[A-Z0-9\.\-]+$` | JSONB | — |
| `websites` | url[] | max 10, item — валидный URL | JSONB | `website = websites[0]` |
| `website` | url | ≤ 500 (legacy) | JSONB | Перезаписывается sync'ом из `websites` |
| `wikipedia_url` | url | ≤ 500 | JSONB | — |
| `country` | string | ≤ 100 | JSONB | Перезаписывается sync'ом из `geo_countries` |
| `isin` | string | `^[A-Z]{2}[A-Z0-9]{9}[0-9]$` | JSONB | — |
| `sectors` | string[] | max 10, item ≤ 100 | JSONB | `sector = sectors[0]` |
| `sector` | string | ≤ 100 (legacy) | JSONB | Перезаписывается sync'ом из `sectors` |
| `trends` | string[] | max 10, item ≤ 100 | JSONB | `trend = trends[0]` |
| `trend` | string | ≤ 100 (legacy) | JSONB | Перезаписывается sync'ом из `trends` |
| `geo_countries` | string[] | max 10, item ≤ 100 | JSONB | `country = geo_countries[0]` |
| `geo_regions` | string[] | max 10, item ≤ 100 | JSONB | — |
| `geo_cities` | string[] | max 10, item ≤ 100 | JSONB | — |
| `description_ru` | string | ≤ 5000 | JSONB | — |
| `key_products` | string[] | max 20, item ≤ 100 | JSONB | Попадает в keywords |
| `related_tags` | string[] | max 20 + circular check | JSONB | В keywords НЕ попадает |
| `synonyms_ru` / `synonyms_en` | string[] | max 20, item ≤ 100 | JSONB | Попадают в keywords |
| `exchange` | string | ≤ 50, `^[A-Z][A-Za-z\.\-]*$` | JSONB | — |

Порядок применения: валидация → запись flat-колонок → merge JSONB → sync
(`website` → `sector` → `trend` → `country`; каждый sync — последним по своему полю) →
rebuild keywords (если `keywords` не переданы явно) → invalidate cache →
`wakeUpNoTagsArticles`.

### GET /debug-tag/:tagId (admin or secret)

Полные данные тега для отладки (без JWT — через `?secret=pulse-dev-key`):
```
GET /debug-tag/sber?secret=pulse-dev-key
```

Возвращает: `tag_id`, `tag_name`, `tag_type`, `keywords`, `enriched_data` (все поля), `stats` (article counts, subscribers).

---

## 4. ФРОНТЕНД

### 4.1 API Client

**Важно:** Основные admin endpoints монтируются на бэкенде по пути `/api/admin/*`. `adminApi` клиент использует корневой `ADMIN_BASE`, поэтому путь в вызове указывается полностью, например `adminApi.get('/api/admin/plans')`.

```typescript
// src/lib/api.ts

// Обычный клиент — для /api/* endpoints
const API_BASE = 'https://pulse-api-bsov.onrender.com/api'
export const api = { get: (path) => request('GET', path), ... }

// Admin клиент — без префикса, путь передаётся полностью
const ADMIN_BASE = 'https://pulse-api-bsov.onrender.com'
export const adminApi = { get: (path) => adminRequest('GET', path), ... }
```

**⚠️ Баг история:** Изначально `api.get('/admin/llm-dashboard')` шёл на `/api/admin/llm-dashboard` → 404. Все графики были пусты.

### 4.2 Guard

```typescript
// Редирект не-админов
useEffect(() => {
  if (!isLoading && !user?.isAdmin) navigate('/')
}, [isLoading, user, navigate])
```

### 4.3 Layout

- `max-w-7xl mx-auto`
- `pt-24` (отступ под navbar)
- Grid: 4 колонки KPI, 2 колонки (график + бары), полная ширина таблица
- Фон: `#0A0A0A`
- Карточки: `#111111`, border: `#222222`

---

## 5. БАГИ И ФИКСЫ

| # | Баг | Причина | Фикс |
|---|-----|---------|------|
| 1 | Графики пустые | `api` клиент добавлял `/api` prefix → 404 | `adminApi` клиент с root path |
| 2 | Админка 404 | Render Static Site не знает про SPA routes | `HashRouter` (`/#/admin`) |
| 3 | Пустой tooltip | `overflow-hidden` на карточке обрезал tooltip | React Portal → `document.body` |
| 4 | "Нейтрально +0" на всех карточках | Badge показывался даже для keyword fallback | Badge только при `sentiment_source='llm'` или `'llm-partial'` |
| 5 | JWT 401 на admin endpoints | `JWT_SECRET` mismatch: `'dev-secret'` vs `'your-secret-key'` | Унифицирован `'dev-secret'` |
| 6 | Users таб — данные не загружались | `/api/admin/users` endpoint не существовал | 5 новых endpoints + `is_blocked` колонка |
| 7 | Cleanup требовал `x-trigger-secret` | Нельзя было вызывать из админки | `/cleanup-failed-articles` теперь принимает admin JWT |
| 8 | Не было алертов админам | Не хватало таблицы и сервиса | `admin_tg_settings` + `adminAlerts.ts` + вкладка Alerts |
| 10 | `sendTestAlert` сбрасывал выбранные события | Вызов `saveAdminTgSettings(..., [], true)` затирал `event_types` | Теперь тест сохраняет существующие `event_types` |
| 11 | Циклическая зависимость `activityLog ↔ adminAlerts` | `UserEventType` был определён в `activityLog.ts`, а `adminAlerts.ts` импортировал его оттуда | Типы событий вынесены в `src/types/events.ts` |

---

## 6. МЕТРИКИ КОНТРОЛЯ

```bash
# Проверить что API работает
curl -H "Authorization: Bearer $TOKEN" \
  https://pulse-api-bsov.onrender.com/admin/llm-dashboard

# Проверить batch size (должен быть 5)
curl "https://pulse-api-bsov.onrender.com/llm-analytics?hours=1"

# Проверить версию фронтенда
curl -s https://pulse-frontend-jt53.onrender.com/ | grep -oP 'v\d+\.\d+'
```

### Нормальные показатели
| Метрика | Хорошо | Плохо |
|---------|--------|-------|
| success_rate | > 95% | < 90% |
| batch_size | 5 | > 5 |
| llm-timeout | 0 | > 0 |
| manual_queue | 0 | > 10 |

---

*Документ создан: 2026-06-02*
*Версия 8.7.7 — актуализация 2026-10-21: алерты — 28 типов событий (позиции, курсы, view-события, admin_export_users, антифлуд page_view_feed 60 мин), вкладка Alerts — 8-я в TAB_ORDER; page-view whitelist — 5 страниц (plans, portfolio, cascades, weekly-report, feed); UserDetailModal — Activity Chart это LoginChart из login_history, новый блок «Активность» (UserActivityCharts, ТЗ-122, echarts lazy), Danger Zone (delete-preview + удаление аккаунта); activity-log отдаёт все user_events и автообновляется после действий админа*
*Версия 8.7.6 — Plan & subscription control: ручная смена тарифа и срока подписки в карточке пользователя, activity log админских действий, endpoints `POST /api/admin/users/:id/change-plan`, `POST /api/admin/users/:id/extend-subscription`, `GET /api/admin/activity-log`*
*Версия 8.7.3 — TG Alerts: фикс `sendTestAlert` (не сбрасывает `event_types`), полный список событий в `src/types/events.ts`, разделение каналов на `telegram_*` / `email_*`, диагностическое логирование в `adminAlerts.ts`*
*Версия 8.7.2 — Auto-renew control: тоггл автопродления в карточке пользователя (`UserDetailModal`), бейдж `no renew` в `UsersTab`, endpoint `POST /api/admin/users/:id/auto-renew`*
*Версия 8.7.1 — TG Alerts: вкладка Alerts, настройки TG-уведомлений админов, `sentiment_vote` логируется и триггерит алерты*
*Версия 8.7 — Cleanup Failed Articles UI: кнопка "Удалить ошибки", confirm/success модалки, admin JWT auth для /cleanup-failed-articles*
*Версия 8.6 — TagDetailModal: +Synonyms RU/EN, auto-add chips on blur, person type, PUT endpoint, /debug-tag/:tagId*
*Версия 8.4 — добавлен Tags Tab + TagDetailModal с enriched_data*
*Версия 8.3 — добавлен Users Tab + UserDetailModal*
