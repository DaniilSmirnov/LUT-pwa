# Плёнка — плёночные пресеты для JPG и RAW

PWA, которая накладывает плёночные пресеты из приложения A6400 Sync на любые
фото, включая RAW (ARW, DNG, CR2/CR3, NEF, RAF и всё, что знает LibRaw). Всё считается на устройстве через WebGL2, работает офлайн и ставится на
iPhone на экран «Домой». Фото никуда не отправляются.

## Что умеет

- **13 Film Sims** (Classic Chrome, Classic Neg, Portra 400, Acros, Velvia…):
  те же 33³ таблицы, что в iOS-приложении и в моде камеры, запечённые из
  `mods/film_sims/film_recipes_3d.py` в bionz-x-research.
- **11 плёнок** (Portra 800, Ultramax 400, ColorPlus 200, Ektachrome E100,
  Kodachrome 64, Tri-X 400, Superia 400, Fujicolor C200, Provia 100F,
  CineStill 50D, Delta 3200) и **5 Polaroid** (600, SX-70, i-Type, 600 B&W,
  просроченный картридж). Это наши собственные рецепты в
  `tools/extra_looks.py`, подобранные вручную по описаниям плёнок; ничего не
  взято из сторонних LUT-паков.
- **9 плёнок SpektraFilm** (Portra 400/160, Gold 200, Ektar 100, Vision3 250D,
  CineStill 800T, Pro 400H, Velvia 50, HP5) и 4 печатные бумаги: порт
  `LookEngine.swift`, формулы совпадают один в один.
- Ползунки как в iOS: сила плёнки, DIR-каплеры, ореол, зерно, выцветание,
  экспозиция, контраст, света/тени/белые/чёрные, температура, оттенок,
  сочность, насыщенность, чёткость, резкость, виньетка.
- RAW: LibRaw 0.21.4, собранный в WebAssembly (750 КБ), работает в воркере.
  Форматы: ARW/SR2/SRF, CR2/CR3/CRW, NEF/NRW, RAF, ORF, RW2/RAW/RWL, PEF/PTX, SRW,
  X3F, DNG, 3FR/FFF, IIQ/CAP/EIP, MOS, MEF, ERF, MRW/MDC, DCR/KDC/K25/DCS/DRF и др.
  Не открываются DNG со сжатием JPEG (LibRaw собран без libjpeg) и GoPro GPR.
  Превью декодируется в половинном размере (меньше секунды), экспорт в полном
  с AHD-демозаикой и 16-битным (half float) путём до самой плёнки. Баланс
  белого и цветовая матрица камеры, кадрирование как в камере, мягкая
  тоновая кривая вместо камерной. EXIF (камера, объектив, выдержка, ISO,
  дата) собирается из метаданных RAW.
- HEIC/HEIF с iPhone: Safari декодирует сам, в остальных браузерах (Chrome,
  Firefox, Android) работает libheif 1.23 в WebAssembly (1,5 МБ) в воркере.
  Поворот из файла применяется, Display P3 переводится в sRGB, EXIF берётся
  из HEIC. Формат определяется по содержимому, а не по расширению.
- Сравнение: удержание пальца на фото показывает оригинал, кнопка в шапке
  включает шторку «до / после», её двигают пальцем.
- «Сила» 0–100 % под рядом пресетов для любой плёнки.
- Зерно (с размером) и виньетка во вкладке «Детали» не сбрасываются при смене
  пресета.
- Вкладка «Кадр»: форматы 1:1, 4:5, 3:2, 16:9 (повторное нажатие поворачивает
  рамку), поворот на 90°, выравнивание горизонта ±45°, масштаб, кадр двигается
  пальцем. Кроп считается в шейдере и одинаков в превью и экспорте.
- Свои пресеты (хранятся в браузере). Импорт `.cube` (любой 3D-размер) и
  файлов пресетов; свой пресет можно отправить файлом `.plenka.json` (вместе с
  LUT) или выгрузить как `.cube` для Lightroom/Resolve.
- Несколько фото сразу: пресет общий для всей серии, «Экспорт → Все фото»,
  «Скачать» отдаёт один ZIP.
- Android: «Поделиться → Плёнка» из галереи и других приложений (Web Share
  Target, только у установленного приложения).
- Экспорт в полном разрешении. EXIF камеры (дата, объектив, выдержка)
  переносится в новый файл. На iPhone кнопка «Сохранить в «Фото»» открывает
  системное меню «Поделиться».

## Установка на iPhone

1. Открыть адрес приложения в Safari (GitHub Pages этого репозитория,
   `https://daniilsmirnov.github.io/LUT-pwa/`).
2. «Поделиться» → «На экран «Домой»».
3. После первого запуска работает без сети.

## Как устроено

Код на TypeScript, сборка через Vite. В `public/` лежит всё, что копируется
как есть: таблицы, иконки, манифест, LibRaw и JPEG-кодер.

| Файл | Что делает |
| --- | --- |
| `src/main.ts` | Интерфейс: открытие фото, пресеты, ползунки, экспорт |
| `src/engine.ts` | Модель пресета, плёнки, бумаги и запекание 33³ куба (порт `LookModel.swift` / `LookEngine.swift`) |
| `src/render.ts` | WebGL2: 3D LUT, ореол и чёткость через размытие в низком разрешении, зерно, резкость, виньетка. Экспорт рендерится полосами, без полноразмерного canvas |
| `src/crop.ts` | Кроп, формат, поворот и выравнивание одним аффинным преобразованием |
| `src/cube.ts` | Чтение/запись `.cube`, файл пресета |
| `src/lut-store.ts` | Импортированные LUT в IndexedDB |
| `src/zip.ts` | ZIP без сжатия для экспорта серии |
| `src/exif.ts` | Перенос EXIF, ориентация сбрасывается в 1; EXIF для RAW из метаданных LibRaw |
| `src/raw-formats.ts` | Список RAW-расширений (40 форматов LibRaw): по нему файл уходит в RAW-воркер, из него же `accept` пикеров и `file_handlers` манифеста (сверяется тестом) |
| `src/shared.ts` | Типы сообщений между страницей и воркерами |
| `src/heif.ts` | Разбор контейнера HEIF: распознавание, EXIF, цветовой профиль (ICC/nclx) → матрица в sRGB |
| `src/workers/heif-worker.ts` | HEIC через libheif там, где браузер не умеет сам; перевод Display P3 → sRGB |
| `src/workers/raw-worker.ts` | RAW через LibRaw: превью 8 бит, экспорт в half float |
| `src/workers/encode-worker.ts` | JPEG-кодер в воркере для фото больше 16,7 Мп (лимит canvas в iOS Safari) |
| `src/sw.ts` | Офлайн-кэш всего приложения (~8,5 МБ). Список файлов и версия кэша подставляются при сборке |
| `public/looks/*.lut` | Film Sims, плёнки и Polaroid: uint16 RGB, 33³, красный быстрее всех |
| `raw/` | Обёртка над LibRaw и `build.sh` для сборки `public/vendor/libraw.{js,wasm}` |
| `tools/vendor_libheif.sh` | Копирует `public/vendor/libheif.{js,wasm}` из пакета `libheif-js` (версия закреплена в `package.json`) |
| `tools/heic_fixture.py` | Собирает тестовый `tests/fixtures/iphone.heic` (pillow-heif) |

Воркеры остаются классическими скриптами: они подключают `public/vendor/*.js`
через `importScripts`.

### Разработка

Нужен Node 20.19+ (в CI 22).

```sh
npm ci
npm run dev        # дев-сервер с горячей перезагрузкой, без service worker
npm run build      # проверка типов (tsc -b) и сборка в dist/
npm run preview    # раздать dist/ локально
```

Деплой на GitHub Pages идёт из `.github/workflows/pages.yml` при пуше в
`main`: `npm ci`, `npm run build`, публикуется `dist/`. На каждый PR
`.github/workflows/ci.yml` проверяет типы, сборку и тесты.

Поднимать версию кэша вручную больше не нужно: сборка кладёт в `sw.js`
список всех файлов и хэш их содержимого, так что любой релиз с изменениями
получает новый кэш.

Пересобрать таблицы (Film Sims из bionz-x-research плюс `tools/extra_looks.py`):

```sh
python3 tools/gen_looks.py ~/path/to/bionz-x-research
```

### Тесты

```sh
npm test           # юнит-тесты (Vitest): движок пресетов и LUT, EXIF, RAW- и JPEG-воркеры
npm run build && npm run test:e2e   # браузерные тесты (Playwright, Chromium без GPU)
```

- `tests/unit/engine.test.ts`: настройки и ползунки, каталог `looks.json` против
  файлов `.lut`, запекание куба (нейтраль = тождество, всё в 0..1, 18 % серого
  у плёнок, ч/б остаётся серым, Film Sim воспроизводит свою таблицу, ползунки
  двигают цвет в нужную сторону) и снимок значений всех пресетов. Если цвета
  поменялись намеренно, обновите снимок: `npx vitest run -u`.
- `tests/unit/exif.test.ts`: чтение, перенос и сборка EXIF своим парсером TIFF.
- `tests/unit/raw-worker.test.ts`, `encode-worker.test.ts`: воркеры как есть,
  LibRaw подменён (тоновая кривая, 8 бит и half float), JPEG-кодер настоящий.
- `tests/unit/heif.test.ts`, `heif-worker.test.ts`: разбор HEIC и воркер с
  настоящим libheif на `tests/fixtures/iphone.heic` (1,3 КБ, как с iPhone:
  поворот, Display P3, EXIF).
- `tests/e2e/app.spec.ts`: собранное приложение в Chromium. Открытие JPG и RAW
  (DNG генерируется в тесте, его декодирует настоящий LibRaw), HEIC через
  libheif (в Chromium нет своего декодера), пресеты,
  удержание для оригинала, ползунки, экспорт с размером и EXIF, несколько фото,
  свои пресеты после перезагрузки, работа офлайн из кэша service worker.

CI (`.github/workflows/ci.yml`) на каждый PR гоняет проверку типов, сборку,
юнит-тесты и браузерные тесты; при падении прикладывает отчёт Playwright.

Пересобрать LibRaw (нужен Emscripten, проверено на 4.0.10):

```sh
source ~/emsdk/emsdk_env.sh
raw/build.sh 0.21.4
```

## Лицензии

`public/vendor/jpeg-encoder.js` взят из jpeg-js 0.4.4 (BSD-3-Clause, см.
`public/vendor/jpeg-encoder.LICENSE`).

`public/vendor/libraw.{js,wasm}` собраны из LibRaw 0.21.4 без изменений исходников
(LGPL-2.1 или CDDL-1.0, см. `public/vendor/libraw.LICENSE.*`). Как пересобрать,
описано выше в `raw/build.sh`.
