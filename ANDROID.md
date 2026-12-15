# PULSE Android-приложение

Android-приложение PULSE — это Capacitor-обёртка над React-фронтендом. Один кодовый базис работает и в web, и на Android.

**Package name:** `com.pulse.app`

**Production APK:** `pulse-frontend/PULSE-debug.apk`

---

## Технологии

- [Capacitor 8](https://capacitorjs.com/)
- `@capacitor/push-notifications` — push-уведомления через Firebase
- `@capacitor/share` — нативный системный шеринг (Android Sharesheet / iOS Share Sheet)
- Android SDK 35
- JDK 21

---

## Требования к окружению

Инструменты Android в проекте лежат в `~/.pulse-android-tools/`:

```
~/.pulse-android-tools/
  jdk/Contents/Home/          # JDK 21
  android-sdk/
    cmdline-tools/latest/     # sdkmanager
    platform-tools/           # adb
    build-tools/35.0.0/
    platforms/android-35/
```

При сборке должны быть выставлены:

```bash
export JAVA_HOME="$HOME/.pulse-android-tools/jdk/Contents/Home"
export ANDROID_HOME="$HOME/.pulse-android-tools/android-sdk"
export PATH="$JAVA_HOME/bin:$ANDROID_HOME/cmdline-tools/latest/bin:$ANDROID_HOME/platform-tools:$ANDROID_HOME/build-tools/35.0.0:$PATH"
```

---

## Firebase-конфиг

1. Скачайте `google-services.json` из Firebase Console для package `com.pulse.app`.
2. Положите файл сюда:
   ```
   pulse-frontend/android/app/google-services.json
   ```
3. Файл уже исключён из git (`.gitignore`).

Подробнее про push и Firebase: [`PUSH_SETUP.md`](./PUSH_SETUP.md).

---

## Сборка debug APK

```bash
cd pulse-frontend

# 1. Собрать web-часть
npm run build

# 2. Скопировать web-assets в Android-проект
npx cap sync android

# 3. Собрать APK
cd android
./gradlew clean assembleDebug

# 4. Готовый файл
android/app/build/outputs/apk/debug/app-debug.apk
```

Готовый APK копируется в корень фронтенда:

```bash
cp android/app/build/outputs/apk/debug/app-debug.apk PULSE-debug.apk
```

---

## Установка на устройство

Подключите Android-устройство с включённой отладкой по USB и выполните:

```bash
adb install -r PULSE-debug.apk
```

Или перетащите APK в эмулятор.

---

## Push-уведомления

При первом входе приложение запрашивает разрешение на уведомления.

Что происходит:

1. `initPushNotifications()` из `src/lib/push.ts` запрашивает permission.
2. Capacitor получает FCM-токен на Android.
3. Токен отправляется на backend: `POST /api/user/channels` с `channel: 'push'`.
4. Backend использует токен для отправки push.

Push приходят при:

- новой статье в непрочитанном фиде,
- дайджесте непрочитанных новостей,
- еженедельном отчёте,
- напоминании проголосовать за **Sentiment Index** (с тремя кнопками в шторке).

### Кастомный FCM-сервис для Sentiment Index

Стандартный `FirebaseMessagingService` из `@capacitor/push-notifications` заменён на `PulseMessagingService`:

- `sentiment_vote` — рисуется уведомление с тремя action-кнопками (`Позитивно`, `Нейтрально`, `Негативно`).
- Все остальные push (`new_article`, `digest`, `report`) пересылаются в `PushNotificationsPlugin`, чтобы сохранить стандартное поведение.

Нажатие кнопки отправляет `Broadcast` в `VoteReceiver`, который:

1. Читает JWT из `CapacitorStorage` (`pulse_token`).
2. Шлёт `POST https://pulse-api-bsov.onrender.com/api/sentiment/vote`.
3. Показывает Toast с результатом (201 / 429 / 401 / offline).
4. Скрывает уведомление.

JWT в `CapacitorStorage` синхронизируется из JS при login / register / восстановлении сессии (`src/lib/nativeAuth.ts` + `src/hooks/useAuth.tsx`).

### Надёжная доставка FCM-токена при cold start

При cold start FCM может выдать новый токен до инициализации Capacitor bridge. Чтобы токен не потерялся:

1. `PulseMessagingService.onNewToken(token)` сохраняет токен в `SharedPreferences("CapacitorStorage", "fcm_token")`.
2. Тот же метод вызывает `PushNotificationsPlugin.onNewToken(token)` — fallback для warm start.
3. `TokenFlushPlugin` (Java, зарегистрирован в `MainActivity`) при загрузке bridge забирает сохранённый токен и повторно диспатчит его в `PushNotificationsPlugin`.
4. Событие `registration` в `PushNotificationsPlugin` шлётся с `retain = true`, поэтому JS-листенер в `src/lib/push.ts` получит токен даже при поздней подписке.

### Создание notification channel при старте

На Android 13+ приложение отображается в Settings → Notifications только после создания хотя бы одного notification channel. Чтобы PULSE был виден сразу после первого запуска (до получения push), `NotificationChannelSetupPlugin` создаёт канал `pulse_default` («Новости») в своём `load()`.

### Kotlin-поддержка

`PulseMessagingService.kt` и `VoteReceiver.kt` написаны на Kotlin. Для их компиляции в `android/app/build.gradle` применён плагин `org.jetbrains.kotlin.android`, а в `android/build.gradle` добавлен classpath `org.jetbrains.kotlin:kotlin-gradle-plugin:1.9.24`. Без этого Kotlin-файлы игнорируются Gradle и не попадают в APK.

---

## Решение проблем

### `Unable to locate a Java Runtime`

Не выставлен `JAVA_HOME`. Проверьте путь до JDK 21:

```bash
export JAVA_HOME="$HOME/.pulse-android-tools/jdk/Contents/Home"
```

### `SDK location not found`

Не выставлен `ANDROID_HOME`. Проверьте путь до Android SDK:

```bash
export ANDROID_HOME="$HOME/.pulse-android-tools/android-sdk"
```

### `NoSuchFileException: values-large-v4...arsc.flat`

```bash
cd android
./gradlew clean
./gradlew assembleDebug
```

### `config 2.xml: ' ' is not a valid file-based resource name character`

Удалите дублирующий файл `config 2.xml` в `android/app/src/main/res/xml/`.

### Локальная сборка на macOS зависает на 0% CPU (`vite build` / `tsc` / `cap sync` / `gradlew`)

Проект лежит на Desktop под iCloud Drive. iCloud вытесняет старые файлы в облако
(`compressed,dataless`), включая конфликтные дубликаты `* 2.*` и старые каталоги
сборки. Чтение такого файла блокирует процесс намертво. Точки, где это ловилось
(2026-12-11): `src/**/* 2.tsx` (`tsc`), `dist/` (`vite build`),
`android/app/src/main/assets/public/` (`cap sync`), `android/app/build/`,
`android/.gradle/`, `node_modules/@capacitor/**/build/` (`gradlew`).

Диагностика: `lsof -p <PID>` покажет открытый dataless-файл; поиск:
`find src public android/app/src -flags +dataless`.

Лечение (без скачивания содержимого): переместить мешающий файл/каталог **внутри
того же iCloud-контейнера** атомарным `fs.renameSync` в карантин вне `src/`, `dist/`
и `android/` (вынос за пределы iCloud или `mv` пытается скачать dataless-файл и
тоже зависает). При повторных зависаниях Gradle надёжнее всего переместить в
карантин весь `node_modules` и выполнить `npm ci` (~16 с):

```bash
node -e 'const f=require("fs"),p=require("path"),q=p.resolve("..",".icloud-quarantine"),s=Date.now();f.mkdirSync(q,{recursive:true});for(const d of ["dist","node_modules","android/app/build","android/.gradle","android/app/src/main/assets/public"])if(f.existsSync(d))f.renameSync(d,p.join(q,d.replace(/\//g,"_")+"-"+s))'
npm ci
```

---

## Нативный шеринг

В карточке/модалке новости кнопка «Поделиться» вызывает системное меню Android:

```tsx
import { Share } from '@capacitor/share'
import { Capacitor } from '@capacitor/core'

const handleShare = async () => {
  if (!article) return
  const url = `${BASE_URL}/news/${article.slug}`
  const title = article.title_ru || article.title_original || 'PULSE'

  if (Capacitor.isNativePlatform()) {
    await Share.share({
      title,
      text: title,
      url,
      dialogTitle: 'Поделиться новостью',
    })
  } else {
    window.open(
      `https://t.me/share/url?url=${encodeURIComponent(url)}&text=${encodeURIComponent(title)}`,
      '_blank',
    )
  }
}
```

- **Android** — открывается `Sharesheet`, пользователь выбирает Telegram/WhatsApp/VK/Gmail/etc.
- **iOS** — открывается системный Share Sheet.
- **Web** — fallback на Telegram share в новой вкладке.

Код: `src/components/NewsDetailModal.tsx`.

---

## Android TV: D-pad навигация (ТЗ-272)

На Android TV навигация пультом работает через **собственный JS-движок** `src/hooks/useSpatialNavigation.ts` (подключён в `App.tsx`).

- **Жёсткий гейт:** `Capacitor.isNativePlatform()` + `await detectTV()` + `document.body.classList.contains('is-tv')` (класс ставится `applyPlatformClasses()`; хук следит за ним через `MutationObserver`). На вебе, Android-телефоне и планшете обработчик `keydown` **не регистрируется вообще**.
- **Алгоритм:** слушает `ArrowUp/Down/Left/Right` на `document` в **bubble-фазе** и выходит при `e.defaultPrevented` (поэтому открытый dropdown автокомплита поиска остаётся за обработчиком инпута, ТЗ-270). Кандидаты — видимые `.focusable` внутри активного скоупа (контейнер верхней модалки из `modalStack` → видимый `[data-spatial-scope]` → `body`). Выбор (ревью UX + ТЗ-273): один проход с мягким гейтом `2px` (старый strict-гейт `20px` пропускал соседа с зазором 12–16px) — среди кандидатов с `primary + secondary * 1.2 ≤ min + 60px` выбирается максимальный `overlap` (secondary — от clamp-спана текущего элемента). Кандидата нет → `preventDefault` не вызывается, страница скроллится на краю.
- **Горизонтальные карусели:** дотягиваются существующим `useFocusScroll` (движок их не скроллит сам).
- **Фокус-стили ТВ (`index.css`):** `body.is-tv .focusable:focus` с `!important` (перебивает inline border/box-shadow `NewsCard`), вертикальный запас `.scroll-container` против обрезки кольца, крупные строки бургер-меню без `scale` на всю ширину.
- **Профиль производительности (`TZ-271_TV_PERF_PROFILE`, `index.css`):** базовый кегль `html:has(body.is-tv)` / `body.is-tv` — `18px` (не `22px`; `nav` и `pt-16` в `rem` остаются синхронными); `transform: scale` на фокусе полностью убран (остаётся только cyan-кольцо); для `body.is-tv` отключён `backdrop-filter` (`!important`, включая inline-стили и `nav` — у навбара плотный фон `rgba(6,6,6,.85)`), фоновые анимации `.ambient` и `.pulse-line` скрыты (`display: none !important`). Все правила строго под `body.is-tv` — веб и телефон не затрагиваются. Тест: `npx vitest run src/__tests__/tvPerfProfile.tz271.test.ts`.
- **Модалки и бургер-меню:** `useModalFocusTrap` передаёт контейнер в `pushModal(id, container)`; оверлей бургер-меню имеет `data-spatial-scope="burger-menu"`, кнопка «Закрыть» в шапке — `data-spatial-burger` (включена в пул оверлея). На ТВ меню регистрируется в `modalStack` и ловит `Escape` — кнопка Back на пульте закрывает меню, а не навигирует назад; меню сбрасывается при смене роута и ширине ≥1280px.
- **Нативный SpatNav выключен (`TZ-276_TV_DISABLE_NATIVE_SPATNAV`):** `MainActivity.disableSpatialNavigation()` явно вызывает скрытый `setSpatialNavigationEnabled(false)` — на Google TV WebView нативный движок активен и конкурирует с JS-движком (одно нажатие пульта = два перехода). На WebView без этого метода вызов — no-op. Запасного нативного движка нет: JS-движок единственный (его гейт — ТЗ-273).
- **Тест:** `npx vitest run src/pages/__tests__/spatialnav.tz272.test.tsx`.

---

## Автообновление

Приложение умеет само скачивать и устанавливать новые APK из GitHub Releases. Подробнее см. [`AUTO_UPDATE.md`](./AUTO_UPDATE.md).

### Важно: синхронизация версий

Автообновление сравнивает установленную версию APK (`versionName` из `android/app/build.gradle`) с версией последнего GitHub Release. Чтобы не было ложного предложения обновиться на ту же версию:

1. Подними версию в `package.json`.
2. Подними `versionName` и `versionCode` в `android/app/build.gradle`.
3. Только потом запускай `npm run build` и `./gradlew assembleDebug`.

Футер приложения показывает версию из `package.json`, поэтому оба источника должны совпадать.

### Публикация релиза (GitHub Actions)

Workflow `.github/workflows/android-release.yml` запускается при **каждом пуше в `main`**:
собирает web с `VITE_TOPICS_ENABLED=true`, выполняет `cap sync android` и `assembleDebug`,
создаёт/обновляет GitHub Release `v<package.json.version>` с артефактом `PULSE-debug.apk`
(`allowUpdates: true`, `replacesArtifacts: true`).

Поэтому:
- **Обычный push фич без bump версии** перезаписывает APK внутри старого релиза, но
  `versionName`/`versionCode` не меняются — автообновление у пользователей **не сработает**.
- **Для выкатки обновления пользователям:** bump версии (п. 1–2 выше) → коммит
  `release: vX.Y.Z (versionCode N)` → `git push origin main` (+ тег `vX.Y.Z`) → дождаться
  завершения Action → проверить `GET https://pulse.inside-trade.ru/api/app/version`
  (кэш бэкенда 30 с).

## Отличия Android-версии от web

- Номер версии приложения (`vX.Y.Z`) отображается в футере **только в нативном Android-приложении**. В web-версии футер не содержит версии.
- Разделение реализовано через `Capacitor.isNativePlatform()` в `src/components/Footer.tsx`.

## Ограничения

- Одно устройство на пользователя (`user_channels` имеет `UNIQUE(user_id, channel)`).
- Для мульти-устройства нужно расширить схему, добавив `device_id`.

---

## Диплинки из push (ТЗ-220, 2026-11-21)

Единый контракт: бэкенд кладёт URL назначения в `data.url` каждого пуша,
все клиенты открывают его; маппинг по `data.type` — fallback для старых пушей.

- **Web (VAPID + FCM)**: обработчики `notificationclick` в обоих SW
  (`public/service-worker.js`, `public/firebase-messaging-sw.js`) — цепочки
  URL идентичны, держать в синке. FCM web дополнительно получает
  `webpush.fcmOptions.link` (работает только с notification-payload).
- **Android**: `PulseMessagingService` строит `ACTION_VIEW` по `data.url`
  (`setPackage` — защита от ухода в браузер до верификации), sentiment-пуш
  получил `setContentIntent` на `/sentiment`. Навигация в JS —
  `initPushDeepLinks(navigate)` в `App.tsx` (`appUrlOpen` + `getLaunchUrl`).
- **iOS PWA (ТЗ-223, 2026-11-23)**: на iOS `clients.openWindow(absolute)` уводит
  во вкладку Safari вместо PWA, а WebKit-баги 259212/252544 игнорируют навигацию
  при холодном старте/«инертном» клиенте. Три слоя в обоих SW (`service-worker.js`,
  `firebase-messaging-sw.js` — держать в синке): (1) `toRelativePath()` —
  навигация только относительным путём своего origin (чужие → `/`); (2) pending-навигация
  в IndexedDB (`pulse-push`/`nav`, ключ `pending`) — приложение забирает путь при
  старте (`initWebPushNav` в `src/lib/push.ts`, вызов в `App.tsx`), запись пишется
  SW до openWindow и удаляется при чтении/навигации; (3) `postMessage({type:'PULSE_PUSH_NAV',
  path})` живым клиентам — навигация без перезагрузки при открытой PWA. Backend
  не тронут: абсолютный `data.url` нужен Android и `fcmOptions.link`.
- **App Links**: `public/.well-known/assetlinks.json` — отпечаток
  **debug.keystore** (APK собирается debug). При смене подписи на релизную —
  заменить SHA256 (keytool -list -v). Верификация происходит при
  установке/обновлении APK. Проверка: `adb shell pm get-app-links com.pulse.app`
  → `verified`; smoke: `adb shell am start -a android.intent.action.VIEW -d
  "https://pulse.inside-trade.ru/feed"`.
