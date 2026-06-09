# Pixi → Skia Adapter

Приложение рендерит `PIXI.Container` в canvas **Skia (CanvasKit)** и экспортирует
ту же сцену в **PDF**, где **Graphics — векторные**, а **Sprite — растровые (bitmap)**.

- TypeScript (строгий режим, без `any`) · Vite · Node 20+
- `pixi.js-legacy@7.2.4` с `forceCanvas: true`
- `canvaskit-wasm` (Skia/WASM) для рендеринга на экране
- `jsPDF` как бэкенд векторного PDF (почему именно он — см. раздел «PDF-бэкенд»,
  а реальный маршрут сборки `SkPDF` — в приложении в конце)

---

## Быстрый старт

```bash
npm install
npm run dev
npm run build     # tsc --noEmit && vite build
npm run typecheck
npm run preview
```

Требуется **Node 20+**.
Слева — эталонный рендеринг Pixi (Canvas2D, `forceCanvas`), справа — наш
рендеринг той же сцены через Skia. Кнопки на тулбаре: сгенерировать случайную
фигуру, переключить сцену, экспортировать PDF.

---

## Архитектура

```
src/
├─ core/                      backend-независимые контракты
│  ├─ types.ts                AffineMatrix, RGBA, PathCommand, VectorShape, ImageData …
│  └─ surface.ts              ISurface2D — единый интерфейс, в который рисуют все рендереры
│
├─ renderer/                  путь рендеринга на экран (Skia)
│  ├─ CanvasKitFactory.ts     жизненный цикл WASM-синглтона
│  ├─ SkiaSurface.ts          ISurface2D поверх SkCanvas (пути, картинки, paint, dispose)
│  └─ SkiaRenderer.ts         RAF-цикл; владеет surface + visitor
│
├─ pdf/                       путь экспорта
│  ├─ PdfSurface.ts           ISurface2D поверх jsPDF (векторные пути · встроенные bitmap)
│  └─ PdfExporter.ts          рендерит активную сцену в PdfSurface и скачивает файл
│
├─ adapter/                   трансляция Pixi → Surface (ядро задания)
│  ├─ PixiNodeVisitor.ts      рекурсивный обход save/concat/restore
│  ├─ TransformApplier.ts     локальный transform Pixi → матрица surface
│  ├─ GraphicsRenderer.ts     геометрия PIXI.Graphics → список команд VectorShape
│  ├─ SpriteRenderer.ts       PIXI.Sprite → отрисовка bitmap (dst-rect с учётом anchor)
│  └─ ImageStore.ts           загрузка PNG + декод + кэш (хранит и encoded-байты)
│
├─ events/
│  └─ EventSystem.ts          pointerdown/up + hit-testing для ОБОИХ canvas
│
├─ scene/
│  ├─ Scene.ts                контракт сцены
│  ├─ SceneManager.ts         3 сцены + переключение
│  └─ RandomShapeFactory.ts   случайные линии / прямоугольники / эллипсы
│
├─ ui/
│  ├─ PixiStage.ts            эталонный PIXI.Application (forceCanvas)
│  ├─ Toolbar.ts              кнопки Generate / Switch / Export
│  └─ styles.css
│
└─ main.ts                    точка композиции (composition root)
```

### Главная идея, которая делает всё модульным

Все рендереры рисуют в один интерфейс — [`ISurface2D`](src/core/surface.ts).
У него две реализации: `SkiaSurface` (экран) и `PdfSurface` (экспорт), и **обе
управляются одним и тем же `PixiNodeVisitor`**. Именно поэтому PDF получается
точной копией экрана без дублирования логики обхода сцены, а разделение
вектор/растр задаётся ровно в одном месте на каждый бэкенд.

```
PIXI.Container ──► PixiNodeVisitor ──► ISurface2D ──┬─► SkiaSurface  (CanvasKit, растр на экране)
                                                    └─► PdfSurface   (jsPDF, векторная страница)
```

Зависимости направлены строго внутрь: каждый слой зависит только от `core/`.
Это даёт чистые границы по SOLID — например, чтобы заменить бэкенд PDF,
достаточно переписать единственный файл `PdfSurface.ts`, не трогая visitor,
трансформации, рендереры Graphics/Sprite, сцены и UI.

---

## Как выполнено каждое требование

### Трансформации (translate · rotate · scale · вложенность)

Visitor использует **локальный** transform каждого узла, а накопление мирового
(world) transform делает стек матриц самого surface:

```
visit(node):
  surface.save()
  surface.concat(localTransform(node))   # TransformApplier.localOf
  нарисовать узел (Graphics | Sprite)
  для каждого child из node.children: visit(child)
  surface.restore()
```

`SkiaSurface.concat` пробрасывает вызов в `SkCanvas.concat` (наша 6-компонентная
аффинная матрица разворачивается в построчную 3×3 CanvasKit в `toCanvasKit3x3`).
У `PdfSurface` собственного стека трансформаций нет, поэтому он держит свой стек и
**запекает** текущую матрицу в каждую координату перед передачей в jsPDF — за счёт
этого вложенные трансформации в PDF остаются точными. `PIXI.Matrix` и CanvasKit
используют одну и ту же запись `[a b c d tx ty]`, поэтому перенос — это прямое
копирование компонентов.

**Почему именно локальный transform, а не `worldTransform` напрямую.** Чтение
локального transform и накопление мира в стеке surface композируется корректно
для любой вложенности контейнеров независимо от того, когда Pixi последний раз
пересчитывал свои матрицы, и даёт единый источник истины о текущем мировом
transform для обоих бэкендов.

### Graphics → вектор

`GraphicsRenderer` читает `graphics.geometry.graphicsData` (внутренний список
примитивов Pixi 7) и переводит у каждой записи `shape` + `fillStyle` + `lineStyle`
в backend-независимый список команд `VectorShape`:

- `drawRect` → 4 линии + close
- `drawEllipse` / окружности → 4 кубических безье-дуги (аппроксимация через
  каппа-константу), чтобы в PDF остаться **настоящим вектором**, а не «веером»
  полигонов
- `moveTo`/`lineTo` → Pixi батчит их в `Polygon`; отдаём как moveTo + серию lineTo
- `lineStyle`/`beginFill`/`endFill` → считываются из каждой записи `GraphicsData`
- поддержаны и скруглённые прямоугольники

Цвета: 24-битные int Pixi → RGBA 0..1; `fillStyle.alpha` и `lineStyle.alpha`
умножаются на `worldAlpha` узла.

### Sprite → bitmap

`ImageStore` один раз загружает PNG, декодирует в RGBA **и сохраняет исходные
закодированные байты**. `SkiaSurface` загружает изображение через
`MakeImageFromEncoded` и кэширует `SkImage`; `PdfSurface` встраивает **исходные
байты PNG** через `addImage`, поэтому в PDF спрайт — это lossless-bitmap.
`SpriteRenderer` вычисляет dst-rect с учётом anchor из `texture.orig` (масштаб
живёт в матрице, поэтому его нельзя применять повторно).

### События (на обоих canvas)

`EventSystem` навешивает нативные `pointerdown`/`pointerup` на canvas Pixi *и*
canvas Skia, маппит координаты client→scene (с учётом CSS-масштабирования), затем
делает hit-test, обходя дерево спереди-назад и инвертируя мировую матрицу узла,
чтобы проверить точку в его локальном AABB. Встроенный менеджер интеракций Pixi
знает только про canvas Pixi, поэтому для покрытия обоих canvas правильным
решением является собственный backend-независимый hit-tester.

### Экспорт PDF

`PdfExporter` запускает **тот же visitor** против `PdfSurface` и скачивает
результат как Blob. Graphics → операторы путей PDF (`lines` с дельтами безье),
Sprite → встроенный PNG с попиксельной прозрачностью через `ExtGState`.

---

## Сцены и UI

`SceneManager` создаёт три сцены и переключает их по кругу:

1. **Вложенные трансформации** — спираль из вложенных контейнеров, каждый
   добавляет поворот + масштаб + сдвиг; демонстрирует корректную композицию
   трансформаций сквозь вложенность. Плюс спрайт — чтобы в PDF был и bitmap.
2. **Спрайты + вектор** — сетка PNG-спрайтов вперемешку с векторными эллипсами;
   доказывает работу двойного пути вывода (растр для спрайтов, вектор для фигур).
3. **Случайная площадка** — пустая сцена, в которую кнопка «Generate» добавляет
   случайные линии/прямоугольники/эллипсы.

`RandomShapeFactory` генерирует случайные линии, прямоугольники и эллипсы со
случайным translate/rotate/scale — чтобы пути translate/rotate/scale
прогонялись от начала и до конца.

Тулбар (`Toolbar.ts`, без фреймворков, чистый TypeScript + DOM) даёт кнопки:
«🎲 Generate random shape», «🔀 Switch scene», «⬇ Export PDF» и бейдж с именем
активной сцены. Статус-бар внизу показывает обратную связь по pointer-событиям.

---

## PDF-бэкенд — важное инженерное замечание

Официальный пакет **`canvaskit-wasm` из npm поставляется без PDF-бэкенда Skia**
(`SkPDF`). Чтобы появился `MakePDFDocument`, нужна сборка из исходников Skia с
флагом `skia_enable_pdf=true` и кастомными WASM-биндингами — а это сборка
emscripten/GN/ninja из исходников, которую невозможно поставить через
`npm install`.

Поэтому проект оставляет **CanvasKit для экрана** (где он силён) и использует
**отдельный эмиттер векторного PDF (`jsPDF`)** за тем же интерфейсом `ISurface2D`.
Результат — ровно то, что требует ТЗ: векторные Graphics, растровые Sprite, и при
этом всё работает из обычного `npm install`.

### Приложение: настоящий маршрут `SkPDF` (если нужен именно PDF от Skia)

Если `SkPDFDocument` — жёсткое требование, собирается кастомный CanvasKit:

```bash
# 1. depot_tools + Skia
git clone https://chromium.googlesource.com/chromium/tools/depot_tools.git
export PATH="$PWD/depot_tools:$PATH"
git clone https://skia.googlesource.com/skia.git && cd skia
python3 tools/git-sync-deps
./bin/fetch-ninja

# 2. emscripten
git clone https://github.com/emscripten-core/emsdk.git
cd emsdk && ./emsdk install latest && ./emsdk activate latest
source ./emsdk_env.sh && cd ..

# 3. настроить сборку CanvasKit С PDF
#    в modules/canvaskit/compile.sh (или через GN args) выставить:
#      skia_enable_pdf=true
#    и добавить биндинг, который пробрасывает SkPDF::MakeDocument в JS
#    (modules/canvaskit/canvaskit_bindings.cpp):
#
#      // эскиз биндинга
#      sk_sp<SkDocument> MakePDF(SkWStream* stream) {
#        return SkPDF::MakeDocument(stream);
#      }
#      // страницы: doc->beginPage(w,h) -> SkCanvas* ; doc->endPage();
#      // затем doc->close(); отдать байты потока обратно в JS как Uint8Array.

# 4. сборка
make -C modules/canvaskit release   # выдаёт canvaskit.js + canvaskit.wasm с PDF
```

Дальше нужно переключить `PdfSurface` на работу с
`SkDocument`/`beginPage`/`SkCanvas` вместо jsPDF. Поскольку всё спрятано за
`ISurface2D`, **меняется только этот один файл** — visitor, трансформации,
рендереры Graphics/Sprite, сцены и UI остаются нетронутыми.

**Компромиссы (trade-offs).** SkPDF даёт идентичную Skia растеризацию эффектов и
точное соответствие экрану — ценой многочасовой сборки на ~20 ГБ тулчейна и
большего кастомного `.wasm`, который вы поддерживаете сами. jsPDF даёт крошечную
зависимость, мгновенную установку, настоящие векторные пути и встраивание bitmap —
ценой отсутствия поддержки продвинутых paint-эффектов Skia (шейдеры, blend-режимы,
mask-фильтры) в PDF. Для текущего набора сцен (пути, заливки, обводки, PNG)
результаты эквивалентны.

---

## Производительность и жизненный цикл

- **Переиспользование paint** — `SkiaSurface` держит один fill- и один
  stroke-`SkPaint` и перекрашивает их под каждый рисунок, а не аллоцирует на
  каждую фигуру.
- **Гигиена путей/картинок** — объекты `SkPath` удаляются сразу после отрисовки;
  декодированные `SkImage` кэшируются (`WeakMap` + отслеживающий `Set`) и
  освобождаются в `dispose()`. Объекты CanvasKit **не** собираются GC, поэтому у
  каждого `new` есть парный `delete()`.
- **Жизненный цикл изображений** — `ImageStore` грузит+декодирует один раз на URL
  и отдаёт общий `ImageData`; оба бэкенда его переиспользуют.
- **Жизненный цикл WASM** — `CanvasKitFactory` инстанцирует модуль ровно один раз
  и расшаривает promise инициализации.
- **Teardown** — `main.ts` освобождает рендерер, события, image-store, сцены и
  Pixi-приложение на `beforeunload` и на dispose HMR Vite.
- **Идеи батчинга (задокументированы, легко расширяются)** — группировать подряд
  идущие фигуры с одинаковым paint в один `SkPath` перед `drawPath`;
  предтесселировать статичные сцены в один кэшированный путь на сцену; для PDF —
  объединять subpath с одинаковым стилем в один вызов `lines`.

---

## Команды

| Команда            | Что делает                                            |
| ------------------ | ----------------------------------------------------- |
| `npm install`      | установить зависимости                                |
| `npm run dev`      | dev-сервер Vite на `http://localhost:5173`            |
| `npm run build`    | `tsc --noEmit` + production-сборка Vite               |
| `npm run typecheck`| только строгая проверка типов                         |
| `npm run preview`  | отдать собранную production-версию                    |
