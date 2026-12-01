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
  Превью декодируется в половинном размере (меньше секунды), экспорт в полном
  с AHD-демозаикой и 16-битным (half float) путём до самой плёнки. Баланс
  белого и цветовая матрица камеры, кадрирование как в камере, мягкая
  тоновая кривая вместо камерной. EXIF (камера, объектив, выдержка, ISO,
  дата) собирается из метаданных RAW.
- Удержание пальца на фото показывает оригинал.
- Свои пресеты (хранятся в браузере), несколько фото сразу и «Экспорт всех».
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
| `src/exif.ts` | Перенос EXIF, ориентация сбрасывается в 1; EXIF для RAW из метаданных LibRaw |
| `src/shared.ts` | Типы сообщений между страницей и воркерами |
| `src/workers/raw-worker.ts` | RAW через LibRaw: превью 8 бит, экспорт в half float |
| `src/workers/encode-worker.ts` | JPEG-кодер в воркере для фото больше 16,7 Мп (лимит canvas в iOS Safari) |
| `src/sw.ts` | Офлайн-кэш всего приложения (~7 МБ). Список файлов и версия кэша подставляются при сборке |
| `public/looks/*.lut` | Film Sims, плёнки и Polaroid: uint16 RGB, 33³, красный быстрее всех |
| `raw/` | Обёртка над LibRaw и `build.sh` для сборки `public/vendor/libraw.{js,wasm}` |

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
`.github/workflows/ci.yml` проверяет типы и сборку.

Поднимать версию кэша вручную больше не нужно: сборка кладёт в `sw.js`
список всех файлов и хэш их содержимого, так что любой релиз с изменениями
получает новый кэш.

Пересобрать таблицы (Film Sims из bionz-x-research плюс `tools/extra_looks.py`):

```sh
python3 tools/gen_looks.py ~/path/to/bionz-x-research
```

Проверка в headless Chromium (открывает фото, переключает пресеты, экспортирует):

```sh
npm run build && node tools/smoke.mjs photo.jpg /tmp/plenka-smoke
```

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
