# PULSE — Product Context & Agreements

> Файл обновляется при КАЖДОЙ новой договорённости.

---

## КРИТИЧЕСКИЕ ПРАВИЛА

### Правило: Email — ключевое поле в базе пользователей
- **Email = PRIMARY KEY в таблице users**
- Email **НЕЛЬЗЯ менять** после регистрации
- Username (логин) — редактируемый, отображается в интерфейсе
- В профиле: email read-only, username — editable
- ❌ ЗАПРЕЩЕНО давать пользователю менять email самостоятельно
- Смена email только через поддержку (ручной процесс)
- Все связи в БД (portfolio, payments, sessions) — по `user.id`

### Правило: перевод англоязычных новостей
- **Все английские новости обязательно переводятся на русский**
- Пользователь видит **только русский текст** — заголовки и описания
- Русские источники (13) — без изменений
- Английские источники (19) — перевод через мой API (Kimi Translate) + fallback Google/DeepL
- **Перевод не делается на клиенте** — требуется backend + API-ключ
- ❌ ЗАПРЕЩЕНО показывать английские заголовки без перевода
- ❌ ЗАПРЕЩЕНО смешивать русские и английские новости в одной ленте без перевода

### Правило: хранение новостей
- **Backend хранит новости в БД (PostgreSQL) — 2 недели**
- После 2 недель — автоматически удаляются
- Backend — источник правды, клиентский кэш — только для скорости
- ❌ НЕ хранить новости только в кэше клиента

### Правило: при backend — мок-новости КАТЕГОРИЧЕСКИ ЗАПРЕЩЕНЫ
- `getNewsForTag()` из `mockData.ts` — удаляется целиком
- Все новости — только из RSS через API
- Fallback на мок-данные — **ЗАПРЕЩЁН**
- Это платный продукт — только реальные новости

### Правило: хранение платежей (КРИТИЧЕСКО)
- **ВСЕ платежи сохраняются в БД (таблица `payments`)**
- Сумма, базовая цена, скидка %, метод, статус, provider_ref
- Каждый платёж = запись для истории, аналитики, чеков
- ❌ НЕ терять информацию о платежах
- Связь: `payments.user_id → users.id`

### Платёжный поток YuKassa (обновлено 2026-05-27)
1. **Frontend**: Пользователь нажимает "Перейти на Premium" на `/pricing`
2. **Frontend** → `POST /api/payment/create` с amount и discount
3. **Backend**: Создаёт запись в `payments` со статусом `pending`
4. **Backend**: Вызывает YuKassa API (`POST https://api.yookassa.ru/v3/payments`)
   - Basic Auth: `ShopID:SecretKey` в Base64
   - Idempotence-Key: UUID для защиты от дублей
   - Payload: amount.value, currency=RUB, capture=true, confirmation.type=redirect
   - return_url: `${FRONTEND_URL}/#/payment/return?payment_id={id}`
5. **Backend**: Сохраняет `provider_ref` = YuKassa payment ID
6. **Backend** → возвращает `{ confirmation_url }`
7. **Frontend**: `window.location.href = confirmation_url` (редирект на YuKassa)
8. **Пользователь**: Видит форму оплаты YuKassa (демо-режим с тестовой картой)
9. **YuKassa**: После оплаты редиректит на `return_url`
10. **Frontend** (`/payment/return`): Опрашивает `GET /api/payment/status/{id}`
11. **Backend**: Проверяет статус у YuKassa API (если provider_ref есть)
12. **Backend**: При `succeeded` → обновляет payment → `completed`, активирует подписку на 30 дней
13. **Webhook** (`POST /api/webhook/yookassa`): Асинхронное подтверждение от YuKassa
    - `payment.succeeded` → подписка активирована
    - `payment.canceled` → статус `failed`

### DEMO-режим (когда YuKassa не настроена)
- Если `YOOKASSA_SHOP_ID` или `YOOKASSA_SECRET_KEY` не заданы:
  - Backend возвращает `demo: true` + `confirmation_url` с `?demo=1`
  - Frontend показывает имитацию формы карты (test card: 5555 5555 5555 4477)
  - При нажатии "Подтвердить" → `POST /api/payment/confirm` → подписка активируется
- Для реальной YuKassa: добавить `YOOKASSA_SHOP_ID` и `YOOKASSA_SECRET_KEY` в env vars Render

---

## Тарифы и жизненный цикл подписки
- Жизненный цикл подписки (состояния, грейс, auto-fallback, downgrade) — см. канон: `pulse/PRODUCT_CONTEXT.md`, раздел «Тарифы и жизненный цикл подписки».
- Frontend-helpers — `src/lib/subscription.ts` (`getEffectivePlanId`, `isPaidFeatureAccessible`, `isInGrace`, `isExpiredPaidPlan`, `getEffectiveTagLimit`).
- Компоненты: `GracePeriodBanner` (глобальный баннер в `Layout.tsx`, непрозрачный фон `#221a06`; кнопка «Оплатить» сразу создаёт платёж за `subscription.plan` с `isUpgrade: false`, при ошибке — фолбэк на `/pricing`), `FreezeTagsBanner` (слушает `subscription:refresh` + `visibilitychange`).
- Продление в грейсе и после грейса (RENEW-1): на `/pricing` «текущей» считается карточка `badgePlanId` (`rawPlanId` из БД, пока `isInGrace || isExpiredPaidPlan`), на ней активная кнопка «Продлить» с ценой (`POST /payment/create` с `isUpgrade: false`, промокод разрешён), авто-выбор и однократный автоскролл к ней; free после грейса бейдж «Ваш тариф» не получает и предлагает «Снизить до Free». Апгрейд из грейса на более высокий тариф идёт по полной цене нового тарифа (с подсказкой под кнопкой).
- Факт-чекинг и значок на карточке новости — доступны при `isPaidFeatureAccessible` (включая грейс-период).

## Радио (`/radio`)
- Каноническая документация — `pulse-backend/docs/radio.md`. Приветствие звучит один раз на эфир (шаг 1 `greeting.ts`); диалог сводки (`radioPodcast.ts`) и персональное саммари (`summary.ts`) начинаются сразу с темы, без `helloWord` (ТЗ-261).
- Гость (ТЗ-259): свои формулировки приветствия/счётчика и CTA с `<#0.5#>`; кнопка «◉ моё саммари» видна гостю (`buildGuestPersonalSummary`, без 401 `/user/summary`); пустые котировки — CTA «Наблюдение за активами — после входа…».

## Источники новостей (32)
- 13 русских, 19 английских (см. DESIGN_SPEC.md)

## Технический стек
- React 19 + TypeScript + Vite + Tailwind CSS v3.4 + shadcn/ui
- HashRouter (SPA), localStorage (client-side DB), Framer Motion

## Workflow (ПОСЛЕ каждой доработки) — КРИТИЧЕСКОЕ ПРАВИЛО
1. Собрать: `npm run build`
2. Задеплоить
3. **Git commit + push: `git add -A && git commit -m "type: description" && git push origin main`**
4. **Проверить на production (Render) — регистрация, логин, основные сценарии**
5. **Указать пользователю: что обновлено + git commit hash + статус проверки**
6. **Обновить DESIGN_SPEC.md если логика изменилась**
7. **Обновить PRODUCT_CONTEXT.md если договорённости изменились**

**❌ ЗАПРЕЩЕНО: делать изменения без git commit + push**
**❌ ЗАПРЕЩЕНО: молча обновлять файлы без записи в документацию**

### Новые критические правила (2026-05-26)
- ✅ **Каждое изменение = git commit + push** — никаких накоплений
- ✅ **Обновлять PRODUCT_CONTEXT.md после каждой сессии** — фиксировать договорённости
- ✅ **Проверять регистрацию/логин после изменений auth** — "works on my machine" не считается
- ✅ **Жёстко прописывать API URL** — `import.meta.env` ненадёжен в продакшене
- ✅ **Минимум 8 символов пароль** — совпадение фронтенд-валидации с бэкендом

### Новые критические правила (2026-05-27) — PostgreSQL + Auth Race Condition Fix
- ✅ **Бэкенд сервис на Render называется `pulse-app`** (не pulse-api)
- ✅ **PostgreSQL для production** — Render PostgreSQL, данные сохраняются навсегда
- ✅ **DATABASE_URL** — одна переменная вместо USE_SQLITE + DB_HOST/PORT/NAME/USER/PASSWORD
- ✅ **SQLite только для локальной разработки** — `USE_SQLITE=true` локально, `DATABASE_URL` на проде
- ✅ **Race condition fix в useAuth** — init useEffect не затирает токен при concurrent login
- ✅ **401 logout event** — `auth:logout` CustomEvent вместо `window.location.reload()`
- ✅ **Schema init при старте** — `schema.sql` копируется в `dist/models/` через Dockerfile
- ✅ **is_admin миграция** — `ALTER TABLE ... ADD COLUMN IF NOT EXISTS` при старте

### ❌❌❌ КРИТИЧЕСКОЕ ПРАВИЛО: ТОЛЬКО РЕАЛЬНЫЕ НОВОСТИ — НИКАКИХ MOCK
- **НИКОГДА НЕ используем фейковые/mock новости на фронтенде**
- Все новости ТОЛЬКО с бэкенда через API (GET /api/news)
- НЕ генерируем шаблонные заголовки, НЕ создаём фейковые данные
- RSS агрегатор — единственный источник новостей (32 источника, каждые 15 мин)
- UNIQUE(url) на таблице news предотвращает дубликаты
- Карусель "Это вы ещё не видели" — реальные непрочитанные из PostgreSQL

### Новое правило: Glow анимация = pill shape (rounded-full)
- Тег имеет форму pill (rounded-full, h-9)
- Glow анимация применяется к обёртке с `rounded-full`
- Никогда не квадратная — всегда повторяет форму тега

### Новое правило: Все попапы — backdrop blur
- **Концепция:** При открытии любого модального окна фон размывается (`backdrop-blur-sm`)
- **Эффект:** Создаёт ощущение глубины, фокус на попапе
- **Backdrop:** `bg-black/70` — тёмный полупрозрачный слой
- **Применимо ко всем попапам:** AuthModal, PremiumPromptModal, и будущим
- **CSS:** `backdrop-filter: blur(4px)` + `background: rgba(0,0,0,0.7)`
- Ни один попап не открывается без backdrop blur — это фирменный стиль PULSE

### Новое правило: Auth-инициализация — параллельная, с синхронным hasToken (ТЗ-46/47)
- `hasToken` в `useAuth` — синхронный признак **наличия** токена, не его валидности.
- Карусели `UnreadNewsCarousel` и `AllNewsCarousel` монтируются по `hasToken`, чтобы не ждать `/user/tags`.
- Внутри каруселей гейт «юзер без тегов не видит секцию» стоит **после всех хуков** (React Rules of Hooks).
- При старте `/auth/me` и `/user/tags` идут параллельно; `/user/tags` имеет собственный `.catch`, чтобы падение tags не разлогинивало сессию.
- `logout()` чистит весь React Query кэш (`queryClient.clear()`), чтобы данные пользователя A не мелькали у пользователя B.

### Новое правило: Графики новостей — общий staleTime + префетч (ТЗ-3.5/3.6)
- `NEWS_CHART_STALE_TIME` и тип `InstrumentChart` — единый источник в `src/lib/newsChart.ts`.
- `useNewsChartPrefetch` фоном догружает графики для ~5 следующих карточек вперёд (best effort).
- `NewsCard` лениво грузит график через `IntersectionObserver`; при смене статьи активный инструмент сбрасывается.
- `echarts` импортируется динамически; промис импорта кэшируется на уровне модуля.

---

### Frontend performance & hardening (2026-08-21) — DONE ✅

- ✅ **TZ-3.5 — Префетч графиков вперёд по ленте:** `useNewsChartPrefetch` фоном загружает графики для ~5 следующих карточек; общий `queryKey` и `staleTime` с `NewsCard`.
- ✅ **TZ-3.6 — Косметика и защита графиков:** ресет `activeIns` при смене статьи, безопасный акцессор `activeInstrument`, единый тип `InstrumentChart`, оптимизация `findNearestTimeIndex`, кэш динамического импорта `echarts`, удаление мёртвого `isConnected` из `useSseNews`.
- ✅ **TZ-46 — Убрать auth-водопад с критического пути каруселей:** синхронный `hasToken`, параллельный старт `/auth/me` + `/user/tags`, карусели стартуют по `hasToken`, `queryClient.clear()` при logout.
- ✅ **TZ-47 — Фиксы к TZ-46:** гард zero-tags перенесён после хуков (React #310), `/user/tags` в `Promise.all` имеет per-leg catch, `setHasToken(false)` в catch-ветке удаления токена.

---

## Бэклог (Backlog) — приоритеты разработки

### 🔴 Критический путь (выполнено)
| # | Задача | Приоритет | Статус |
|---|--------|-----------|--------|
| 1 | **E2E тест критического пути** — регистрация→логин→тег→новости→прочитать | P0 | ✅ Готово |
| 3 | **Input validation (zod)** — валидация всех API endpoints | P0 | ✅ Готово |
| 4 | **Rate limiting** — защита API от DDoS/спама | P0 | ✅ Готово |
| 5 | **React Query (tanstack-query)** — кэширование, dedup, background refetch | P0 | ✅ Готово |

### 🔴 Критический путь (осталось)
| # | Задача | Приоритет | Статус |
|---|--------|-----------|--------|
| 2 | **CI/CD** — GitHub Actions → автодеплой на Render | P0 | Запланировано |

### 🟡 Средний приоритет
| # | Задача | Приоритет | Статус |
|---|--------|-----------|--------|
| 6 | **Error Boundaries** — react-error-boundary, не падает вся страница | P1 | Запланировано |
| 7 | **Structured logging** — winston/pino вместо console.log | P1 | Запланировано |
| 8 | **Миграции БД** — node-pg-migrate вместо ручных ALTER | P1 | Запланировано |
| 9 | **Мониторинг** — Sentry (ошибки) + UptimeRobot (доступность) | P1 | Запланировано |
| 10 | **API документация** — Swagger/OpenAPI для всех endpoints | P1 | Запланировано |

### 🟢 Низкий приоритет
| # | Задача | Приоритет | Статус |
|---|--------|-----------|--------|
| 11 | **Перевод комментариев на английский** — для международной команды | P2 | Запланировано |
| 12 | **Объединить документацию** — PRODUCT_CONTEXT + PROJECT_CONTEXT → 2 файла | P2 | Запланировано |

---

## Необходимые этапы при создании продукта (чеклист)

### Этап 1: Инфраструктура ✅
- [x] Git репозитории (frontend + backend)
- [x] Render деплой (Static Site + Web Service + PostgreSQL)
- [x] PostgreSQL (managed, данные сохраняются)
- [x] Environment variables (DATABASE_URL, JWT_SECRET, etc.)
- [x] CORS настроен

### Этап 2: Аутентификация ✅
- [x] JWT токены (bcrypt, jsonwebtoken)
- [x] Регистрация / Логин / Выход
- [x] AuthModal (попап с табами)
- [x] Session persistence (localStorage + /auth/me)
- [x] Race condition fix (concurrent login)
- [x] 401 различает неверный пароль vs сессия истекла

### Этап 3: База данных ✅
- [x] Схема (users, portfolios, payments, news, etc.)
- [x] UNIQUE constraints (url, user_id, etc.)
- [x] Миграции при старте (ALTER TABLE IF NOT EXISTS)
- [x] Schema.sql копируется в dist/

### Этап 4: API ✅
- [x] Zod валидация всех endpoints
- [x] Rate limiting (auth/api/webhook)
- [x] Error handling (try/catch, логирование)
- [x] RESTful routes (/auth, /user, /news, /payment, /webhook)

### Этап 5: Frontend ✅
- [x] React 19 + TypeScript + Vite + Tailwind
- [x] React Query (кэширование, автообновление)
- [x] Context API (useAuth)
- [x] Компонентная архитектура
- [x] Framer Motion анимации

### Этап 6: Новости ✅
- [x] RSS агрегатор (32 источника, batch processing)
- [x] UNIQUE(url) — нет дубликатов
- [x] Только реальные новости (НИКАКИХ mock)
- [x] user_news_reads (отслеживание прочитанных)
- [x] Карусель "Это вы ещё не видели"
- [x] Лента /feed (все новости для обучения)

### Этап 7: Платежи ✅
- [x] YuKassa integration (confirmation_url)
- [x] PaymentReturn страница
- [x] Webhook обработка
- [x] DEMO fallback

### Этап 8: Тестирование ✅
- [x] E2E тест критического пути
- [x] Проверка на продакшене

### Этап 9: Документация ✅
- [x] PRODUCT_CONTEXT.md (правила, бэклог)
- [x] PROJECT_CONTEXT.md (архитектура, changelog)
- [x] DEPLOYMENT.md (инструкции по деплою)
- [x] Комментарии в коде

---

## Sandbox & Git Setup (настроено 2026-05-26)

### Структура рабочей среды
```
/mnt/agents/
├── projects/
│   ├── backend/     ← git clone https://github.com/vladfa2010/pulse.git
│   └── frontend/    ← git clone https://github.com/vladfa2010/pulse-frontend.git
└── upload/
    ├── DESIGN_SPEC.md      ← спецификация (ручное обновление)
    └── PRODUCT_CONTEXT.md  ← правила (ручное обновление)
```

### Git push-доступ настроен
- **Backend:** `origin → https://TOKEN@github.com/vladfa2010/pulse.git`
- **Frontend:** `origin → https://TOKEN@github.com/vladfa2010/pulse-frontend.git`
- **Git user:** `PULSE Dev <dev@pulse.app>`
- Токен хранится в remote URL (не в credential helper)
- Git config: `http.version HTTP/1.1`, `http.postBuffer 524288000`

### Workflow push (после git commit)
```bash
cd /mnt/agents/projects/backend  && git push origin main
cd /mnt/agents/projects/frontend && git push origin main
```

### Правило: обновлять оба репозитория синхронно
- Backend и frontend — один проект, commit'ы должны идти парами
- Указывать hash обоих commit'ей пользователю
- ❌ ЗАПРЕЩЕНО push'ить только один репозиторий, если изменения касаются обоих

---

## Файлы документации проекта (5 файлов)

| # | Файл | Строк | Назначение |
|---|------|-------|-----------|
| 1 | `DESIGN_SPEC.md` | 410+ | Полная спецификация (архитектура, компоненты, flow, backend) |
| 2 | `PRODUCT_CONTEXT.md` | 60+ | Критические правила + история договорённостей |
| 3 | `src/lib/copy.ts` | 167 | Все тексты UI (single source of truth) |
| 4 | `README.md` | 73 | Шаблон Vite (не используем) |
| 5 | `info.md` | 30 | Шаблон Vite (не используем) |

**Рабочие файлы: 1, 2, 3** — DESIGN_SPEC, PRODUCT_CONTEXT, copy.ts  
**Спецификации компонентов:** `AUTH_MODAL_SPEC.md` — полный чертёж AuthModal  
**Автотесты:** `AUTO_TESTS.md` — 6 сценариев + 9 критических проверок (PASS/FAIL перед деплоем)

---

## История договорённостей
- ✅ **FIXED: Теги синхронизируются при login/logout** — сброс на logout, загрузка из БД на login
- ✅ **FIXED: seed() не перезаписывает portfolio** — guard на существующее портфолио
- ✅ **FIXED: убран дублирующий seedDB() из db.ts** — единственный seed в useAuth.tsx
- ✅ **Sandbox + Git push настроены** — оба репозитория клонированы в `/mnt/agents/projects/`, push через GitHub PAT
- Перевод английских новостей на русский (все EN → RU)
- Теги: label для отображения (не ticker)
- Теги: клик на label → /feed
- Теги: анимация удаления (AnimatePresence popLayout)
- Только реальные новости (без мок-данных)
- NewsFeed: реальные теги из getPortfolio() + Layout обёртка
- Profile: синхронизация удаления тегов с portfolio DB
- Navbar: window.location.href = '/#' после logout
- ✅ **NewsCard: liquid glass + sentiment colors + без картинки + left-aligned**
- ✅ **Сортировка новостей: по времени, свежие слева**
- ✅ **Tag existing glow:** мягкое подсвечивание жёлтым при попытке добавить дубликат
- ✅ **User stats:** `createdAt` ("С нами с") + `newsCount` ("Изучено новостей") в профиле
- ✅ **Renewal discount:** скользящая скидка (25%/15%/10%/0%) — чем раньше продлеваешь, тем дешевле
- ✅ **Reports via Telegram bot:** автоматические дайджесты по тегам, TG приоритет #1
- ✅ **Product vision:** слежу за портфелем → читаю все → отбираю релевантное → анализирую → еженедельный репорт → 5 минут вместо 2 часов
- ✅ **Репорт: воскресенье 13:00 МСК** — перед новой неделей
- ✅ **Только НЕВИДЕННОЕ:** Каждая новость показывается только 1 раз. Прочитанные исключаются из ленты автоматически (таблица `user_news_reads`). Frontend отмечает прочитанные через POST /api/news/:id/read
- ✅ **Sentiment-алерты:** мгновенные уведомления на positive + negative
- ✅ **11 настроек уведомлений:** каналы, частота, тип, алерты, время, тихие часы, формат, язык
- ✅ **SubscribeBlock:** портфель инвестиционно.рф (VastData, Crusoe, SpaceX, Cashea) + "Добавить портфель"
- ✅ **Условия пользования (/terms):** без инвестрекомендаций, AI обработка, данные не передаются
- ✅ **Политика конфиденциальности (/privacy):** 152-ФЗ, данные в РФ, нет третьим лицам
- ✅ **Галочка согласия:** корректно ссылается на /terms и /privacy, блокирует отправку
- ✅ **Pricing: кнопки X (закрыть) и ← Назад**
- ✅ **Регистрация: кнопка "Пропустить верификацию"** — вход без ожидания письма
- ✅ **Все тексты UI в src/lib/copy.ts** — single source of truth
- ✅ **Текст: "Изучаем новости для вас"** вместо "Проверяем 10 источников каждый час"
- ✅ **AuthModal редизайн:** success-экран после регистрации, табы Войти/Регистрация, проверка сложности пароля
- ✅ **Регистрация и логин работают на production (Render)** — протестировано пользователем
- ✅ **Критическое правило: git commit + push после каждого изменения**
- ✅ **Критическое правило: проверка на production после деплоя**
- ✅ **API URL жёстко прописан** — `import.meta.env` убран

*Последнее обновление: 2026-08-21*
*Подтверждено: Регистрация и логин работают на production ✅ (PostgreSQL)*

---

### Auth Refactor (2026-05-25) — DONE ✅

**Проблема:** две параллельные системы авторизации — localStorage (client-side DB) и Backend API (SQLite). Демо-пользователь demo@pulse.ru живёт в localStorage, не в базе.

**Правила рефактора:**
- ❌ **localStorage НЕ используется как база данных** — убрать setUsers, getUsers, findById, portfolios в localStorage
- ✅ **localStorage — ТОЛЬКО для JWT токена**
- ✅ **useAuth — ТОЛЬКО через API** (POST /api/auth/login, GET /api/auth/me)
- ✅ **Демо-пользователь — через бэкенд** (POST /api/auth/demo) — создаётся в SQLite
- ✅ **Одна база данных** — SQLite/PostgreSQL, единый источник правды
- ❌ **Никакого hardcoded demo в фронтенде**
- ✅ **is_admin в таблице users** — флаг администратора в БД
- ✅ **Админка защищена** — middleware проверяет is_admin, неавторизованных редиректит
- ✅ **Админка через API** — данные из /api/admin/*, не из localStorage
- ✅ **Admin endpoint защищён** — 403 для non-admin, JWT проверка
- ✅ **Ошибки авторизации на русском** — "Неправильный логин или пароль", "На эту почту уже зарегистрирован аккаунт"
- ✅ **Проверка email при регистрации** — бэкенд проверяет уникальность, фронтенд показывает ошибку под полем
- ✅ **login/register возвращают { success, error? }** — ошибка передаётся на фронтенд и отображается пользователю
- ✅ **Сетевые ошибки перехватываются** — ApiError с кодом NETWORK_ERROR, понятное сообщение пользователю
- ✅ **Бэкенд должен быть доступен из интернета** — localhost не работает из деплоенного фронтенда
- ✅ **Бэкенд задеплоен на Render** — https://pulse-api-bsov.onrender.com
- ✅ **Dockerfile: npm install + npx tsc** — TypeScript ставится как devDependency
- ✅ **Environment: USE_SQLITE=true + JWT_SECRET** — Render настройки

---

### Backend agreements (added 2026-05-25)

- ✅ **SQLite zero-config mode** — `USE_SQLITE=true` by default, sql.js (pure JavaScript/WASM, no native compilation)
- ✅ **Dual-mode database** — работает с SQLite (development) и PostgreSQL (production) через единый интерфейс
- ✅ **8 таблиц:** `users`, `portfolios`, `payments`, `news`, `user_sessions`, `user_channels`, `notification_settings`, `translation_cache`
- ✅ **7 API routes:** `auth`, `news`, `payment`, `user`, `translate`, `webhook`, `admin`
- ✅ **RSS aggregator:** 32 источника (13 RU + 19 EN), batch по 5, cron каждые 15 минут
- ✅ **Translation:** 3-уровневая система — cache → Kimi API → Google Translate fallback
- ✅ **Weekly reports:** Воскресенье 13:00 MSK, Telegram Bot + Email (SendGrid)
- ✅ **Docker:** `docker-compose.yml` (PostgreSQL 16 + Redis 7 + Backend), Dockerfile multi-stage Node 20 Alpine
- ✅ **Git branch:** `stable`
