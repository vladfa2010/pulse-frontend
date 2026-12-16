# Читалка урока (ReadMode) — механика и скролл-лок

> Компонент `src/components/education/ReadMode.tsx` — полноэкранный оверлей
> конспекта урока (портал в body, z-index 200). Открывается из LessonPage
> (`readOpen`), листание — программный `scrollLeft` ленты (ТЗ-146), навигация —
> тап-зоны/слайдер/клавиатура. Этот документ — про скролл-лок и его стыки;
> контентная механика — в коде и ТЗ-146/149/151.

## Скролл-лок (ТЗ-235, 2026-11-27)

На iOS наивный лок `body{overflow:hidden}` **не работает**: `overflow-x: clip`
на `html`/`body` (index.css, ТЗ-70) рвёт propagation overflow во viewport —
body становится собственным скролл-контейнером и уезжает свайпом вместе с
fixed-оверлеем (под ним виден текст страницы). Поэтому:

1. **Fixed-body паттерн** (эффект на `[open]` в ReadMode):
   - сохраняются `scrollY` и 7 инлайн-стилей html/body;
   - `html.overflow = body.overflow = 'hidden'`, `body.position = 'fixed'`,
     `top = -scrollY px`, `left/right = 0`, `width = 100%` — страница визуально
     стоит на месте, скролл физически невозможен;
   - cleanup восстанавливает все стили дословно и делает
     `scrollTo(0, pathname === pathAtLock ? scrollY : 0)`.
2. **Гейт `pathAtLock`** — keepReader-цепочка (ТЗ-151) меняет pathname под
   локом (переход к следующему уроку, open не меняется — лок не пересоздаётся).
   Если путь сменился, сохранённый scrollY относится к СТАРОЙ странице —
   восстановление на 0, иначе новый урок открылся бы на чужом offset.
3. **Gesture containment**: `.read-mode` несёт `overscroll-behavior: none` +
   `touch-action: none` — жест не доходит до документа даже при обходе лока.
   Тап-зоны/слайдер (input range, pointer events) не затрагиваются.

StrictMode-безопасно: cleanup полностью восстанавливает состояние до повторного
прогона эффекта.

## Стык со скролл-трекером прогресса (ТЗ-234 + фоллоу-ап ТЗ-235)

Под fixed-body локом `window.scrollY === 0` и `scrollHeight` схлопнут — наивный
трекер слал бы `scroll_percent: 0` и затирал сохранённую позицию урока при
сворачивании PWA во время чтения. Поэтому в LessonPage `onScroll`/`flushKeepalive`
имеют гард `document.body.style.position === 'fixed'` → под локом читалки
трекер молчит (позиция читалки — постраничная, процент страницы урока к ней
неприменим). При закрытии читалки scrollTo → scroll-event → трекер снова
пишет корректный процент.

## Выделения и заметки в читалке (ТЗ-237)

Слой `HighlightLayer` монтируется на контент читалки (проп `onContentEl` у
ReadMode отдаёт contentRef наружу; DOM стабилен между перепагинациями —
multicol CSS, `<mark>` переживают resize). Тулбар/поповер/шит — порталы в body
с z-index 320/400 (читалка — 200). Позиция тулбара выделения (и мини-тулбара в
модалке «Детальнее») считается через `computeSelectionToolbarPos`
(`src/lib/selectionToolbar.ts`, ТЗ-275 v2): фиксированный резерв 120px под
нативный каллаут iOS с обеих сторон без порогов переворота, кламп по реальным
`offsetWidth`/`offsetHeight` после рендера (`useLayoutEffect`, fallback 260×46 /
300×46), на узком экране кнопки переносятся (`maxWidth: calc(100vw - 16px)`,
`flexWrap: wrap`). Тест: `src/lib/__tests__/selectionToolbar.tz275.test.ts`.
Long-press selection (задача 5.3):
`user-select:text` + `touch-action: pan-x pan-y` на тексте (глобальный
`touch-action:none` ТЗ-235 — на жестовом контейнере), тап-зоны игнорируют тап
при активной selection. Диплинк `?hl=` в читалке — переход на страницу
колонки (расчёт offsetLeft/ширина колонки, приёмка F2), не scrollIntoView.
Под fixed-body локом скролл-трекер молчит (гард readOpenRef, ТЗ-236) —
выделения на это не влияют.

## Известные соседние дефекты (вне скоупа ТЗ-235)

Тот же наивный лок (`body{overflow:hidden}`) у `AuthModal.tsx:106`,
`Navbar.tsx:212`, `NewsDetailModal.tsx:225` — на iOS с тем же симптомом.
При повторении — отдельное ТЗ на общий helper (fixed-body паттерн отсюда).

## Проверка на устройстве (критерии ТЗ-235)

iPhone (PWA и Safari): свайпы по сцене не двигают оверлей и страницу; слайдер
драгается; закрытие → та же scrollY; keepReader-цепочка → после закрытия на
новом уроке страница с начала; сворачивание PWA во время чтения → позиция
урока не сброшена. Android WebView/Chrome — без регрессий.
