import {
  SLIDERS, EFFECTS, STOCKS, PAPERS, FILM_SIMS, neutralSettings, isNeutral, stockDefaults, filmSimSettings,
  loadFilmSims, simTable, normalizeSettings, grainScale, USER_LUTS, bakeCube, cubeKey, grainInfo, baseName,
  type Settings, type SliderDef, type Tab, type Cube,
} from './engine.ts';
import { Renderer, type Fx } from './render.ts';
import { parseCube, formatCube, encodePreset, decodePreset, fileStem } from './cube.ts';
import { zip } from './zip.ts';
import { loadUserLuts, addUserLut, deleteUserLut } from './lut-store.ts';
import { ASPECTS, geometry, isNoCrop, noCrop, pan, type Affine, type Crop } from './crop.ts';
import { readExif, withExif, buildExif } from './exif.ts';
import { isHeif, heifInfo, type HeifInfo } from './heif.ts';
import { installIosFixes } from './ios.ts';
import { isRawName } from './raw-formats.ts';
import type {
  RawMode, RawRequest, RawResponse, RawResult, EncodeRequest, EncodeResponse, HeifRequest, HeifResponse, HeifResult,
} from './shared.ts';

installIosFixes();

const PREVIEW_MAX = 2048;
const THUMB = 136;
const CANVAS_LIMIT = 16_777_216;       // iOS Safari canvas area limit
const QUALITY = 0.93;
const PRESETS_KEY = 'film-pwa.presets.v1';
const isRaw = (f: File): boolean => isRawName(f.name);
/** vendor/ (LibRaw, libheif, the JPEG encoder) as an absolute URL, for the workers. */
const VENDOR = new URL('vendor/', document.baseURI).href;

/** An element of index.html; they all exist, so a miss is a bug. */
function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} не найден`);
  return el as T;
}
const view = $<HTMLCanvasElement>('view');
let renderer: Renderer;
try {
  renderer = new Renderer(view);
} catch (e) {
  document.body.innerHTML = `<p style="padding:24px">Не получилось запустить WebGL2: ${e instanceof Error ? e.message : e}</p>`;
  throw e;
}

/** Something drawImage / texImage2D take: a decoded photo or a canvas. */
type Picture = ImageBitmap | HTMLImageElement | HTMLCanvasElement;

interface Photo {
  name: string;
  file: File;
  exif: Uint8Array | null;
  /** Full size of the original (RAW: of the full decode). */
  w: number;
  h: number;
  /** Downscaled copy for the screen, at most PREVIEW_MAX on the long side. */
  preview: HTMLCanvasElement;
  /** data: URL of a tiny JPEG for the strip and the backdrop. */
  thumb: string;
  raw?: boolean;
  /** Set for HEIC/HEIF: what the libheif fallback needs (the EXIF is in `exif`). */
  heif?: HeifInfo;
  /** Framing of this photo (each photo has its own). */
  crop?: Crop;
}

interface Look {
  key: string;
  name: string;
  group: string;
  settings: Settings;
  /** Id of a user preset. */
  mine?: string;
}

interface UserPreset { id: string; name: string; settings: Settings }

interface State {
  photos: Photo[];
  current: number;
  settings: Settings;
  tab: Tab;
  selectedLook: string;
  cubeKey: string | null;
  bypass: boolean;
  /** Before/after split position (0..1 of the width), -1 when the split view is off. */
  split: number;
  /** Files from the last export. */
  results: File[];
  /** The GL context belongs to the export while true. */
  exporting: boolean;
}

const state: State = {
  photos: [],
  current: -1,
  settings: neutralSettings(),
  tab: 'film',
  selectedLook: 'none',
  cubeKey: null,
  bypass: false,
  split: -1,
  results: [],
  exporting: false,
};

// ---------- helpers ----------

let toastTimer: ReturnType<typeof setTimeout> | undefined;
function toast(text: string, ms = 2600): void {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function busy(text: string | null): void {
  $('busy').hidden = !text;
  if (text) $('busyText').textContent = text;
}

const frame = (): Promise<void> => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/**
 * Decodes a file with EXIF orientation applied. Returns an ImageBitmap or <img>.
 * HEIC: the browser's own decoder where there is one (Safari), else libheif.
 */
async function decode(file: File, heif?: HeifInfo): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await decodeNative(file);
  } catch (e) {
    if (!heif) throw e;
  }
  const r = await heifDecode(await file.arrayBuffer(), heif);
  return await createImageBitmap(new ImageData(new Uint8ClampedArray(r.data), r.w, r.h));
}
async function decodeNative(file: File): Promise<ImageBitmap | HTMLImageElement> {
  try {
    return await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      return img;
    } finally {
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }
  }
}
const dims = (img: Picture): [number, number] =>
  img instanceof HTMLImageElement ? [img.naturalWidth, img.naturalHeight] : [img.width, img.height];
const release = (img: Picture): void => { if (img instanceof ImageBitmap) img.close(); };

function scaledCanvas(img: Picture, maxSide: number): HTMLCanvasElement {
  const [w, h] = dims(img);
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d')!;
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// ---------- HEIC (browsers without a HEIC decoder) ----------

let heifWorker: Worker | null = null;
let heifSeq = 0;
const heifPending = new Map<number, { resolve: (r: HeifResult) => void; reject: (e: Error) => void }>();
function heifDecode(buf: ArrayBuffer, info: HeifInfo): Promise<HeifResult> {
  if (!heifWorker) {
    heifWorker = new Worker(new URL('./workers/heif-worker.ts', import.meta.url));
    heifWorker.onmessage = ({ data }: MessageEvent<HeifResponse>) => {
      const p = heifPending.get(data.id);
      heifPending.delete(data.id);
      if (!p) return;
      if (data.ok) p.resolve(data); else p.reject(new Error(data.error));
    };
    heifWorker.onerror = (e) => { for (const p of heifPending.values()) p.reject(new Error(e.message || 'HEIC-декодер упал')); heifPending.clear(); heifWorker = null; };
  }
  const id = ++heifSeq;
  const w = heifWorker;
  return new Promise((resolve, reject) => {
    heifPending.set(id, { resolve, reject });
    const msg: HeifRequest = { id, buf, toSrgb: info.toSrgb, vendor: VENDOR };
    w.postMessage(msg, [buf]);
  });
}

// ---------- RAW ----------

let rawWorker: Worker | null = null;
let rawSeq = 0;
const rawPending = new Map<number, { resolve: (r: RawResult) => void; reject: (e: Error) => void }>();
/** mode 'preview' -> { w, h, info, data: RGBA8 }, 'full' -> { w, h, info, data: half-float RGB } */
function rawDecode(buf: ArrayBuffer, mode: RawMode): Promise<RawResult> {
  if (!rawWorker) {
    rawWorker = new Worker(new URL('./workers/raw-worker.ts', import.meta.url));
    rawWorker.onmessage = ({ data }: MessageEvent<RawResponse>) => {
      const p = rawPending.get(data.id);
      rawPending.delete(data.id);
      if (!p) return;
      if (data.ok) p.resolve(data); else p.reject(new Error(data.error));
    };
    rawWorker.onerror = (e) => { for (const p of rawPending.values()) p.reject(new Error(e.message || 'RAW-декодер упал')); rawPending.clear(); rawWorker = null; };
  }
  const id = ++rawSeq;
  const w = rawWorker;
  return new Promise((resolve, reject) => {
    rawPending.set(id, { resolve, reject });
    const msg: RawRequest = { id, buf, mode, vendor: VENDOR };
    w.postMessage(msg, [buf]);
  });
}

async function openRaw(file: File): Promise<Omit<Photo, 'name' | 'file' | 'thumb'>> {
  const r = await rawDecode(await file.arrayBuffer(), 'preview');
  const c = document.createElement('canvas');
  c.width = r.w; c.height = r.h;
  c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(r.data), r.w, r.h), 0, 0);
  const preview = r.w > PREVIEW_MAX || r.h > PREVIEW_MAX ? scaledCanvas(c, Math.min(PREVIEW_MAX, renderer.maxTex)) : c;
  // The preview is decoded at half size; the export is full size.
  return { preview, w: r.w * 2, h: r.h * 2, exif: buildExif(r.info), raw: true };
}

// ---------- cube ----------

async function cubeFor(s: Settings): Promise<Cube> {
  const sim = s.base.kind === 'sim' ? await simTable(s.base.id)
    : s.base.kind === 'lut' ? USER_LUTS.get(s.base.id)?.table ?? null : null;
  return bakeCube(s, sim);
}

async function syncCube(): Promise<void> {
  const k = cubeKey(state.settings);
  if (k === state.cubeKey) return;
  const s = state.settings;
  const data = await cubeFor(s);
  if (s !== state.settings && cubeKey(state.settings) !== k) return;   // superseded
  renderer.setCube(data);
  state.cubeKey = k;
}

function fx(s: Settings = state.settings, bypass = false, split = -1): Fx {
  const g = grainInfo(s);
  return {
    exposure: s.exposure, halation: s.halation, clarity: s.clarity, sharpen: s.sharpen,
    grain: s.grain, grainSize: g.size * grainScale(s.grainSize), grainMono: g.mono, vignette: s.vignette, bypass, split,
  };
}

let drawQueued = false;
function redraw(): void {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(async () => {
    drawQueued = false;
    const p = state.photos[state.current];
    if (!p || state.exporting) return;
    await syncCube();
    renderer.setCrop(cropMatrix(p));
    renderer.draw(fx(state.settings, state.bypass, state.split), Math.min(p.w, p.h));
    placeOverlays();
  });
}

// ---------- opening photos ----------

const isPresetFile = (f: File): boolean => /\.(cube|json)$/i.test(f.name);

async function openFiles(files: Iterable<File> | ArrayLike<File>): Promise<void> {
  const all = Array.from(files);
  // .cube and preset files dropped or shared along with photos go to «Мои».
  const presets = all.filter(isPresetFile);
  if (presets.length) await importFiles(presets);
  if (presets.length === all.length) return;
  const list = all.filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name) || isRaw(f));
  if (!list.length) { toast('Это не похоже на фото'); return; }
  busy('Открываю…');
  const first = state.photos.length;
  for (const [i, file] of list.entries()) {
    busy(`${list.length > 1 ? `Открываю ${i + 1} из ${list.length}` : 'Открываю'}${isRaw(file) ? ' RAW' : ''}…`);
    try {
      if (isRaw(file)) {
        const r = await openRaw(file);
        const thumb = scaledCanvas(r.preview, 160).toDataURL('image/jpeg', 0.8);
        state.photos.push({ name: file.name, file, thumb, ...r });
        await frame();
        continue;
      }
      const head = await file.slice(0, 256 * 1024).arrayBuffer();
      // HEIC by its content: iOS and Android hand them over as .HEIC, .HEIF or even .JPG.
      const heif = isHeif(head) ? heifInfo(await file.arrayBuffer()) : undefined;
      const exif = heif ? heif.exif : readExif(head);
      const img = await decode(file, heif);
      const [w, h] = dims(img);
      const preview = scaledCanvas(img, Math.min(PREVIEW_MAX, renderer.maxTex));
      const thumb = scaledCanvas(preview, 160).toDataURL('image/jpeg', 0.8);
      release(img);
      state.photos.push({ name: file.name, file, exif, w, h, preview, thumb, heif });
    } catch (e) {
      console.error(e);
      toast(`Не открылось: ${file.name}`);
    }
    await frame();
  }
  busy(null);
  if (state.photos.length > first) select(first);
  renderStrip();
}

function select(i: number): void {
  state.current = i;
  const p = state.photos[i];
  renderer.setPreview(p.preview, p.preview.width, p.preview.height);
  view.hidden = false;
  $('empty').hidden = true;
  $('panel').hidden = false;
  $<HTMLButtonElement>('export').disabled = false;
  $<HTMLButtonElement>('compare').disabled = false;
  $('title').textContent = p.raw ? `${p.name} · RAW` : p.name;
  $('ambient').style.backgroundImage = `url(${p.thumb})`;
  document.body.classList.add('has-photo');
  renderStrip();
  if (state.tab === 'crop') renderSliders();
  redraw();
  renderLookThumbs();
}

function renderStrip(): void {
  const strip = $('strip');
  strip.hidden = state.photos.length < 2;
  $('exportAll').textContent = `Все ${state.photos.length} фото`;
  strip.replaceChildren(...state.photos.map((p, i) => {
    const b = document.createElement('button');
    b.className = i === state.current ? 'on' : '';
    b.innerHTML = `<img alt="" src="${p.thumb}">`;
    b.onclick = () => select(i);
    return b;
  }));
}

// ---------- looks ----------

function loadPresets(): UserPreset[] {
  try {
    const list: UserPreset[] = JSON.parse(localStorage.getItem(PRESETS_KEY) || '[]');
    return list.map((p) => ({ ...p, settings: normalizeSettings(p.settings) }));
  } catch { return []; }
}
function storePresets(list: UserPreset[]): void {
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(list)); } catch { toast('Не удалось сохранить пресет'); }
}

function lookCatalog(): Look[] {
  const items: Look[] = [{ key: 'none', name: 'Оригинал', group: '', settings: neutralSettings() }];
  for (const p of loadPresets()) {
    if (p.settings.base.kind === 'lut' && !USER_LUTS.has(p.settings.base.id)) continue;   // its LUT is gone
    items.push({ key: `my:${p.id}`, name: p.name, group: 'Мои', settings: p.settings, mine: p.id });
  }
  for (const l of FILM_SIMS) items.push({ key: `sim:${l.id}`, name: l.group === 'Polaroid' ? l.name.replace(/^Polaroid /, '') : l.name, group: l.group || 'Film Sims', settings: filmSimSettings(l.id) });
  for (const s of STOCKS) {
    if (s.id !== 'neutral') items.push({ key: `stock:${s.id}`, name: s.name.replace(/^(Kodak|Fuji|Fujichrome|Ilford) /, ''), group: 'SpektraFilm', settings: stockDefaults(s.id) });
  }
  return items;
}

function renderLooks(): void {
  const box = $('looks');
  const nodes: HTMLElement[] = [];
  let group = '';
  for (const it of lookCatalog()) {
    // «Мои» always follows «Оригинал» and starts with the tile that saves the current settings.
    if (group === '' && it.group !== '' && !nodes.some((n) => n.id === 'save')) nodes.push(...myGroupHead());
    if (it.group !== group && it.group !== 'Мои') {   // the «Мои» label comes from myGroupHead()
      const g = document.createElement('div');
      g.className = 'group';
      g.textContent = it.group;
      nodes.push(g);
    }
    group = it.group;
    const b = document.createElement('button');
    b.className = 'look' + (it.key === state.selectedLook ? ' on' : '');
    b.dataset.key = it.key;
    b.title = it.name;
    b.innerHTML = '<div class="th"></div><span></span>';
    b.querySelector('span')!.textContent = it.name;
    const th = thumbCache.get(thumbKey(it));
    if (th) b.querySelector<HTMLElement>('.th')!.style.backgroundImage = `url(${th})`;
    // An own preset: tap it again (or long-press / right-click) for share, .cube and delete.
    b.onclick = () => { if (it.mine && state.selectedLook === it.key) openPresetSheet(it); else applyLook(it); };
    if (it.mine) b.oncontextmenu = (e) => { e.preventDefault(); openPresetSheet(it); };
    nodes.push(b);
  }
  box.replaceChildren(...nodes);
}

function myGroupHead(): HTMLElement[] {
  const g = document.createElement('div');
  g.className = 'group';
  g.textContent = 'Мои';
  const b = document.createElement('button');
  b.id = 'save';
  b.className = 'save-tile';
  b.title = 'Сохранить текущие настройки как пресет';
  b.innerHTML = '<div class="th"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 6v12M6 12h12"/></svg></div><span>Сохранить</span>';
  b.onclick = savePreset;
  const imp = document.createElement('button');
  imp.id = 'import';
  imp.className = 'save-tile';
  imp.title = 'Импорт .cube или файла пресета';
  imp.innerHTML = '<div class="th"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 4v11M7.5 10.5 12 15l4.5-4.5M5 19h14"/></svg></div><span>Импорт</span>';
  imp.onclick = () => $('importFile').click();
  return [g, b, imp];
}

// ---------- sharing presets, .cube in and out ----------

/** The share sheet where there is one (phones), else a download. */
async function shareOrDownload(files: File[]): Promise<void> {
  if (navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return; } catch (e) {
      if (e instanceof Error && e.name === 'AbortError') return;
    }
  }
  download(files);
}

const presetSheet = $<HTMLDialogElement>('presetSheet');
let sheetLook: Look | null = null;
function openPresetSheet(it: Look): void {
  sheetLook = it;
  $('presetName').textContent = it.name;
  presetSheet.showModal();
}

async function sharePreset(it: Look): Promise<void> {
  const lut = it.settings.base.kind === 'lut' ? USER_LUTS.get(it.settings.base.id) : undefined;
  const text = encodePreset({ name: it.name, settings: it.settings, lut });
  await shareOrDownload([new File([text], `${fileStem(it.name)}.plenka.json`, { type: 'application/json' })]);
}

/** The look's colour as a .cube for other editors (grain, halation and the other spatial effects stay out). */
async function exportCube(it: Look): Promise<void> {
  const text = formatCube(it.name, await cubeFor(it.settings));
  await shareOrDownload([new File([text], `${fileStem(it.name)}.cube`, { type: 'text/plain' })]);
}

function deletePreset(it: Look): void {
  const rest = loadPresets().filter((p) => p.id !== it.mine);
  storePresets(rest);
  const b = it.settings.base;
  if (b.kind === 'lut' && !rest.some((p) => p.settings.base.kind === 'lut' && p.settings.base.id === b.id)) deleteUserLut(b.id);
  if (state.selectedLook === it.key) state.selectedLook = '';
  renderLooks();
  toast(`Пресет «${it.name}» удалён`);
}

/** .cube files and preset files: each becomes a preset in «Мои»; the last one is applied. */
async function importFiles(files: File[]): Promise<void> {
  const added: UserPreset[] = [];
  for (const f of files) {
    try {
      const text = await f.text();
      const stem = f.name.replace(/(\.plenka)?\.[^.]+$/i, '');
      let name: string, settings: Settings;
      if (/^\s*\{/.test(text)) {
        const p = decodePreset(text);
        name = p.name;
        settings = p.settings;
        if (p.lut) settings.base = { kind: 'lut', id: await addUserLut(p.lut.name, p.lut.table) };
      } else {
        const c = parseCube(text);
        name = (c.title || stem).slice(0, 60);
        settings = neutralSettings();
        settings.base = { kind: 'lut', id: await addUserLut(name, c.table) };
      }
      added.push({ id: `${Date.now().toString(36)}${added.length}`, name, settings });
    } catch (e) {
      console.warn(e);
      toast(`${f.name}: ${e instanceof Error ? e.message : e}`, 5000);
    }
  }
  if (!added.length) return;
  storePresets([...added.reverse(), ...loadPresets()]);
  toast(added.length === 1 ? `Пресет «${added[0].name}» добавлен в «Мои»` : `${added.length} пресета добавлены в «Мои»`);
  const last = lookCatalog().find((l) => l.mine === added[0].id);
  if (last && state.photos.length) applyLook(last);
  if (state.photos.length) renderLookThumbs(); else renderLooks();
}

function applyLook(it: Look): void {
  const keep = state.settings;
  state.settings = structuredClone(it.settings);
  for (const k of EFFECTS) state.settings[k] = keep[k];
  state.selectedLook = it.key;
  for (const b of $('looks').querySelectorAll<HTMLElement>('.look')) b.classList.toggle('on', b.dataset.key === it.key);
  renderPapers();
  renderAmount();
  renderSliders();
  redraw();
}

function renderPapers(): void {
  const box = $('papers');
  const on = state.settings.base.kind === 'stock';
  box.hidden = !on;
  if (!on) return;
  const lbl = document.createElement('span');
  lbl.className = 'lbl';
  lbl.textContent = 'БУМАГА';
  box.replaceChildren(lbl, ...PAPERS.map((p) => {
    const b = document.createElement('button');
    b.textContent = p.name;
    b.title = p.note;
    b.className = p.id === state.settings.paperId ? 'on' : '';
    b.onclick = () => { state.settings.paperId = p.id; renderPapers(); redraw(); };
    return b;
  }));
}

/** One slider row bound to state.settings[key]. */
function sliderRow([key, label, min, max]: SliderDef, unit = ''): HTMLElement {
  const s = state.settings;
  const def = neutralSettings()[key];
  // A percentage fills from its minimum, like a level; the others from their neutral value.
  const from = unit === '%' ? min : def;
  const row = document.createElement('div');
  row.className = 'row' + (s[key] !== def ? ' set' : '');
  row.innerHTML = `<label></label><input type="range" min="${min}" max="${max}" step="1"><output></output>`;
  const [lab, inp, out] = row.children as unknown as [HTMLLabelElement, HTMLInputElement, HTMLOutputElement];
  lab.textContent = label;
  inp.value = String(s[key]);
  inp.setAttribute('aria-label', label);
  out.textContent = s[key] + unit;
  // Track fill runs from the neutral value to the current one.
  const pos = (v: number): string => `${((v - min) / (max - min)) * 100}%`;
  const fill = () => {
    const a = pos(Math.min(from, s[key])), b = pos(Math.max(from, s[key]));
    inp.style.setProperty('--a', a);
    inp.style.setProperty('--b', b);
  };
  fill();
  const onInput = (): void => {
    s[key] = Number(inp.value);
    out.textContent = s[key] + unit;
    fill();
    row.classList.toggle('set', s[key] !== def);
    redraw();
  };
  inp.oninput = onInput;
  // Double-tap the label to reset the slider.
  lab.ondblclick = () => { s[key] = def; inp.value = String(def); onInput(); };
  return row;
}

function renderSliders(): void {
  if (state.tab === 'crop') { renderCrop(); return; }
  const s = state.settings;
  const rows: HTMLElement[] = [];
  for (const d of SLIDERS) {
    if (d[4] !== state.tab) continue;
    if (d[0] === 'dirCouplers' && s.base.kind !== 'stock') continue;
    rows.push(sliderRow(d));
  }
  $('sliders').replaceChildren(...rows);
}

/** «Сила» of the chosen film, right under the looks: there whenever a film is on. */
function renderAmount(): void {
  const box = $('amount');
  const on = state.settings.base.kind !== 'none';
  box.hidden = !on;
  box.replaceChildren(...(on ? SLIDERS.filter((d) => d[4] === 'look').map((d) => sliderRow(d, '%')) : []));
}

// ---------- framing ----------

const cropMatrix = (p: Photo): Affine | null => (isNoCrop(p.crop) ? null : geometry(p.crop!, p.w, p.h).m);

/** Sets the current photo's framing (pulled back inside the photo) and redraws. */
function setCrop(change: Partial<Crop>, rerender = true): void {
  const p = state.photos[state.current];
  if (!p) return;
  p.crop = geometry({ ...(p.crop ?? noCrop()), ...change }, p.w, p.h).crop;
  if (rerender) renderCrop();
  redraw();
}

/** The «Кадр» tab: aspect chips (tap the chosen one again to turn it), a quarter turn, straightening, zoom. */
function renderCrop(): void {
  if (state.tab !== 'crop') return;
  const p = state.photos[state.current];
  if (!p) { $('sliders').replaceChildren(); return; }
  const c = p.crop ?? noCrop();
  const turnedLandscape = (c.turns % 2 === 1 ? p.h : p.w) >= (c.turns % 2 === 1 ? p.w : p.h);
  const chips = document.createElement('div');
  chips.className = 'chips';
  for (const a of ASPECTS) {
    const b = document.createElement('button');
    let ratio = a.ratio;
    if (ratio !== null) {
      const on = c.aspect !== null && (Math.abs(c.aspect - ratio) < 1e-6 || Math.abs(c.aspect - 1 / ratio) < 1e-6);
      // Follow the photo's orientation until the user turns the frame; label shows the frame as it is.
      const cur = on ? c.aspect! : turnedLandscape ? Math.max(ratio, 1 / ratio) : Math.min(ratio, 1 / ratio);
      const [x, y] = a.label.split(':').map(Number);
      b.textContent = ratio === 1 ? a.label : cur >= 1 ? `${Math.max(x, y)}:${Math.min(x, y)}` : `${Math.min(x, y)}:${Math.max(x, y)}`;
      b.className = on ? 'on' : '';
      b.title = on && ratio !== 1 ? 'Нажмите ещё раз, чтобы повернуть рамку' : '';
      ratio = on && ratio !== 1 ? 1 / cur : cur;
      const r = ratio;
      b.onclick = () => setCrop({ aspect: r, x: 0, y: 0 });
    } else {
      b.textContent = a.label;
      b.className = c.aspect === null ? 'on' : '';
      b.onclick = () => setCrop({ aspect: null, x: 0, y: 0 });
    }
    b.dataset.aspect = a.id;
    chips.append(b);
  }
  const turn = document.createElement('button');
  turn.id = 'turn';
  turn.title = 'Повернуть на 90°';
  turn.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg> 90°';
  turn.onclick = () => {
    // A turned frame keeps its shape relative to the photo: swap a fixed aspect with it.
    setCrop({ turns: (c.turns + 1) % 4, aspect: c.aspect === null ? null : 1 / c.aspect, x: 0, y: 0 });
  };
  chips.append(turn);
  if (!isNoCrop(c)) {
    const reset = document.createElement('button');
    reset.id = 'cropReset';
    reset.textContent = 'Сбросить';
    reset.onclick = () => { p.crop = undefined; renderCrop(); redraw(); };
    chips.append(reset);
  }
  const angle = rangeRow('Горизонт', -450, 450, Math.round(c.angle * 10), 0, (v) => `${(v / 10).toFixed(1).replace('.0', '')}°`,
    (v) => setCrop({ angle: v / 10 }, false));
  const zoom = rangeRow('Масштаб', 100, 400, Math.round(c.zoom * 100), 100, (v) => `${v}%`,
    (v) => setCrop({ zoom: v / 100 }, false));
  angle.querySelector('input')!.step = '5';
  $('sliders').replaceChildren(chips, angle, zoom);
}

/** A slider row that is not a Settings key (framing). */
function rangeRow(label: string, min: number, max: number, value: number, def: number,
  show: (v: number) => string, set: (v: number) => void): HTMLElement {
  const row = document.createElement('div');
  row.className = 'row' + (value !== def ? ' set' : '');
  row.innerHTML = `<label></label><input type="range" min="${min}" max="${max}" step="1"><output></output>`;
  const [lab, inp, out] = row.children as unknown as [HTMLLabelElement, HTMLInputElement, HTMLOutputElement];
  lab.textContent = label;
  inp.setAttribute('aria-label', label);
  inp.value = String(value);
  const pos = (v: number): string => `${((v - min) / (max - min)) * 100}%`;
  const update = (v: number): void => {
    out.textContent = show(v);
    inp.style.setProperty('--a', pos(Math.min(def, v)));
    inp.style.setProperty('--b', pos(Math.max(def, v)));
    row.classList.toggle('set', v !== def);
  };
  update(value);
  inp.oninput = () => { const v = Number(inp.value); update(v); set(v); };
  lab.ondblclick = () => { inp.value = String(def); update(def); set(def); };
  return row;
}

// Small previews of every look on the current photo, rendered with the same pipeline.
const thumbCache = new Map<string, string>();
const thumbKey = (it: Look): string => `${state.current}|${cubeKey(it.settings)}|${it.settings.grain}|${it.settings.halation}`;
let thumbJob = 0;

async function renderLookThumbs(): Promise<void> {
  const job = ++thumbJob;
  const p = state.photos[state.current];
  if (!p) return;
  renderLooks();
  const src = scaledCanvas(p.preview, THUMB);
  // Square crop from the centre.
  const side = Math.min(src.width, src.height);
  const sq = document.createElement('canvas');
  sq.width = sq.height = side;
  sq.getContext('2d')!.drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, side, side);
  const out = document.createElement('canvas');
  out.width = out.height = side;
  const g = out.getContext('2d')!;
  for (const it of lookCatalog()) {
    while (state.exporting) await new Promise((r) => setTimeout(r, 200));
    if (job !== thumbJob) return;
    const key = thumbKey(it);
    if (thumbCache.has(key)) continue;
    const data = await cubeFor(it.settings);
    while (state.exporting) await new Promise((r) => setTimeout(r, 200));
    if (job !== thumbJob) return;
    renderer.setPreview(sq, side, side);
    renderer.setCube(data);
    const px = renderer.readFull(fx(it.settings));
    g.putImageData(new ImageData(new Uint8ClampedArray(px.buffer as ArrayBuffer), side, side), 0, 0);
    const url = out.toDataURL('image/jpeg', 0.85);
    thumbCache.set(key, url);
    const b = $('looks').querySelector<HTMLElement>(`[data-key="${CSS.escape(it.key)}"] .th`);
    if (b) b.style.backgroundImage = `url(${url})`;
    // Hand the GL state back to the preview between thumbnails so editing stays live.
    renderer.setPreview(p.preview, p.preview.width, p.preview.height);
    state.cubeKey = null;
    redraw();
    await frame();
  }
}

// ---------- export ----------

let worker: Worker | undefined;
function encodeInWorker(rgba: Uint8Array, width: number, height: number): Promise<Uint8Array> {
  const w = worker ??= new Worker(new URL('./workers/encode-worker.ts', import.meta.url));
  return new Promise((resolve, reject) => {
    w.onmessage = ({ data }: MessageEvent<EncodeResponse>) => (data.ok ? resolve(new Uint8Array(data.jpeg)) : reject(new Error(data.error)));
    w.onerror = (e) => reject(new Error(e.message));
    const buf = rgba.buffer as ArrayBuffer;
    const msg: EncodeRequest = { rgba: buf, width, height, quality: Math.round(QUALITY * 100), vendor: VENDOR };
    w.postMessage(msg, [buf]);
  });
}

async function encodeJpeg(rgba: Uint8Array, w: number, h: number): Promise<Uint8Array> {
  if (w * h <= CANVAS_LIMIT) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d')!.putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer as ArrayBuffer), w, h), 0, 0);
    const blob = await new Promise<Blob | null>((r) => c.toBlob(r, 'image/jpeg', QUALITY));
    c.width = c.height = 0;
    if (blob) return new Uint8Array(await blob.arrayBuffer());
  }
  return encodeInWorker(rgba, w, h);
}

function outName(p: Photo, s: Settings): string {
  const stem = p.name.replace(/\.[^.]+$/, '');
  const look = state.selectedLook === 'none' && isNeutral(s) ? 'edit' : baseName(s).toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-|-$/g, '');
  return `${stem}_${look || 'edit'}.jpg`;
}

async function exportPhoto(p: Photo, label: string): Promise<File> {
  // The blur for halation/clarity comes from the preview of the photo being exported.
  renderer.setPreview(p.preview, p.preview.width, p.preview.height);
  let w: number, h: number;
  if (p.raw) {
    busy(`${label}: проявляю RAW…`);
    await frame();
    const r = await rawDecode(await p.file.arrayBuffer(), 'full');
    w = r.w; h = r.h;
    if (Math.max(w, h) > renderer.maxTex) throw new Error(`снимок ${w}×${h} больше, чем позволяет видеокарта`);
    await syncCube();
    renderer.setExportSource({ half: new Uint16Array(r.data) }, w, h);
    renderer.setCrop(cropMatrix(p));
  } else {
    busy(`${label}: декодирую…`);
    await frame();
    const img = await decode(p.file, p.heif);
    [w, h] = dims(img);
    let src: Picture = img;
    if (Math.max(w, h) > renderer.maxTex) {         // very rare: bigger than the GPU allows
      src = scaledCanvas(img, renderer.maxTex);
      w = src.width; h = src.height;
    }
    await syncCube();
    renderer.setExportSource(src, w, h);
    renderer.setCrop(cropMatrix(p));
    release(img);
  }
  busy(`${label}: накладываю плёнку…`);
  await frame();
  [w, h] = renderer.outSize;
  const rgba = renderer.readFull(fx(state.settings));
  const cur = state.photos[state.current];
  renderer.setPreview(cur.preview, cur.preview.width, cur.preview.height);
  busy(`${label}: сохраняю JPEG…`);
  await frame();
  let jpeg = await encodeJpeg(rgba, w, h);
  jpeg = withExif(jpeg, p.exif);
  return new File([jpeg as Uint8Array<ArrayBuffer>], outName(p, state.settings), { type: 'image/jpeg' });
}

async function runExport(photos: Photo[]): Promise<void> {
  if (state.exporting) return;
  const t0 = performance.now();
  const files: File[] = [];
  state.exporting = true;
  try {
    for (const [i, p] of photos.entries()) {
      files.push(await exportPhoto(p, photos.length > 1 ? `${i + 1} из ${photos.length}` : 'Экспорт'));
    }
  } catch (e) {
    console.error(e);
    toast(`Экспорт не удался: ${e instanceof Error ? e.message : e}`, 5000);
    return;
  } finally {
    state.exporting = false;
    busy(null);
    redraw();
  }
  state.results = files;
  const mb = files.reduce((a, f) => a + f.size, 0) / 1048576;
  $('doneTitle').textContent = files.length > 1 ? `Готово: ${files.length} фото` : 'Готово';
  $('doneText').textContent = `${files.length === 1 ? files[0].name + ', ' : ''}${mb.toFixed(1)} МБ, ${((performance.now() - t0) / 1000).toFixed(1)} с`;
  $('share').hidden = !(navigator.canShare && navigator.canShare({ files }));
  // A series downloads as one ZIP: browsers block or nag about a burst of downloads.
  $('download').textContent = files.length > 1 ? 'Скачать ZIP' : 'Скачать';
  $<HTMLDialogElement>('done').showModal();
}

function download(files: File[]): void {
  for (const f of files) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(f);
    a.download = f.name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
  }
}

// ---------- wiring ----------

for (const id of ['file', 'file2']) {
  const input = $<HTMLInputElement>(id);
  input.onchange = () => { if (input.files) openFiles(input.files); input.value = ''; };
}
// One export button: with several photos open it asks which ones.
const exportPick = $<HTMLDialogElement>('exportPick');
const exportCurrent = (): void => { if (state.current >= 0) runExport([state.photos[state.current]]); };
$('export').onclick = () => { if (state.photos.length > 1) exportPick.showModal(); else exportCurrent(); };
$('exportOne').onclick = () => { exportPick.close(); exportCurrent(); };
$('exportAll').onclick = () => { exportPick.close(); runExport(state.photos); };
$('exportCancel').onclick = () => exportPick.close();
$('share').onclick = async () => {
  try { await navigator.share({ files: state.results }); $<HTMLDialogElement>('done').close(); } catch (e) {
    if (!(e instanceof Error && e.name === 'AbortError')) toast(e instanceof Error ? e.message : String(e));
  }
};
$('download').onclick = async () => {
  const files = state.results;
  $<HTMLDialogElement>('done').close();
  if (files.length < 2) { download(files); return; }
  const entries = await Promise.all(files.map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
  const d = new Date(), p2 = (n: number) => String(n).padStart(2, '0');
  const name = `plenka-${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}-${p2(d.getHours())}${p2(d.getMinutes())}.zip`;
  download([new File([zip(entries)], name, { type: 'application/zip' })]);
};
$('close').onclick = () => $<HTMLDialogElement>('done').close();
const importInput = $<HTMLInputElement>('importFile');
importInput.onchange = () => { if (importInput.files) importFiles([...importInput.files]); importInput.value = ''; };
const onSheet = (fn: (it: Look) => unknown) => () => { presetSheet.close(); if (sheetLook) fn(sheetLook); };
$('presetShare').onclick = onSheet(sharePreset);
$('presetCube').onclick = onSheet(exportCube);
$('presetDelete').onclick = onSheet(deletePreset);
$('presetCancel').onclick = () => presetSheet.close();
function savePreset(): void {
  const name = window.prompt('Название пресета', `Мой ${baseName(state.settings)}`);
  if (!name) return;
  const id = Date.now().toString(36);
  storePresets([{ id, name: name.trim() || 'Мой пресет', settings: structuredClone(state.settings) }, ...loadPresets()]);
  state.selectedLook = `my:${id}`;
  renderLookThumbs();
  toast(`Пресет «${name}» сохранён`);
}
for (const [i, b] of [...document.querySelectorAll<HTMLButtonElement>('.tabs button')].entries()) {
  b.onclick = () => {
    state.tab = b.dataset.tab as Tab;
    b.parentElement!.style.setProperty('--i', String(i));
    for (const x of document.querySelectorAll('.tabs button')) x.classList.toggle('on', x === b);
    renderSliders();
    placeOverlays();
  };
}

// Press and hold the photo to see the original.
const hold = (on: boolean): void => { if (state.bypass === on) return; state.bypass = on; $('badge').hidden = !on; redraw(); };

// Before/after split: the compare button turns it on, dragging anywhere on the photo moves it.
/** Where the photo sits inside the canvas element (object-fit: contain). */
function imageRect(): DOMRect {
  const r = view.getBoundingClientRect();
  const k = Math.min(r.width / view.width, r.height / view.height);
  const w = view.width * k, h = view.height * k;
  return new DOMRect(r.left + (r.width - w) / 2, r.top + (r.height - h) / 2, w, h);
}
/** The split line and the framing grid sit exactly over the photo. */
function placeOverlays(): void {
  const r = imageRect(), st = $('stage').getBoundingClientRect();
  const box = { left: `${r.left - st.left}px`, top: `${r.top - st.top}px`, width: `${r.width}px`, height: `${r.height}px` };
  const split = $('split'), grid = $('grid');
  split.hidden = state.split < 0 || view.hidden;
  grid.hidden = state.tab !== 'crop' || view.hidden;
  if (!split.hidden) { Object.assign(split.style, box); split.style.setProperty('--x', `${state.split * 100}%`); }
  if (!grid.hidden) Object.assign(grid.style, box);
}
function setSplit(on: boolean): void {
  state.split = on ? 0.5 : -1;
  const b = $('compare');
  b.classList.toggle('on', on);
  b.setAttribute('aria-pressed', String(on));
  redraw();
}
const splitAt = (e: PointerEvent): void => {
  const r = imageRect();
  state.split = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width));
  redraw();
};
$('compare').onclick = () => setSplit(state.split < 0);
// On the «Кадр» tab dragging moves the picture inside the frame instead.
let panFrom: { x: number; y: number } | null = null;
view.addEventListener('pointerdown', (e) => {
  if (state.tab === 'crop') { view.setPointerCapture(e.pointerId); panFrom = { x: e.clientX, y: e.clientY }; return; }
  if (state.split < 0) { hold(true); return; }
  view.setPointerCapture(e.pointerId);
  splitAt(e);
});
view.addEventListener('pointermove', (e) => {
  if (!view.hasPointerCapture(e.pointerId)) return;
  if (panFrom) {
    const p = state.photos[state.current], r = imageRect();
    p.crop = pan(p.crop ?? noCrop(), p.w, p.h, (e.clientX - panFrom.x) / r.width, (e.clientY - panFrom.y) / r.height);
    panFrom = { x: e.clientX, y: e.clientY };
    redraw();
  } else if (state.split >= 0) splitAt(e);
});
view.addEventListener('pointerup', () => { if (panFrom) { panFrom = null; renderCrop(); } });
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) view.addEventListener(ev, () => hold(false));
view.addEventListener('contextmenu', (e) => e.preventDefault());
addEventListener('resize', placeOverlays);

const stage = $('stage');
stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('drag'); });
stage.addEventListener('dragleave', () => stage.classList.remove('drag'));
stage.addEventListener('drop', (e) => { e.preventDefault(); stage.classList.remove('drag'); if (e.dataTransfer) openFiles(e.dataTransfer.files); });

// Files shared to the installed app (Android share target / launch queue).
// File Handling API (Chromium only, not in lib.dom yet).
interface LaunchParams { files?: FileSystemFileHandle[] }
declare global {
  interface Window {
    launchQueue?: { setConsumer(cb: (params: LaunchParams) => void): void };
    /** Hooks for the browser tests (tests/e2e). */
    __film?: unknown;
  }
}
// Shared from another app (Android share sheet): the service worker parked the files (sw.ts).
async function takeShared(): Promise<void> {
  if (!/[?&]shared\b/.test(location.search)) return;
  history.replaceState(null, '', location.pathname);
  if (!('caches' in window)) return;
  const cache = await caches.open('share-target');
  const files: File[] = [];
  for (const req of await cache.keys()) {
    const r = await cache.match(req);
    if (!r) continue;
    files.push(new File([await r.blob()], decodeURIComponent(r.headers.get('x-name') || 'photo.jpg'), { type: r.headers.get('content-type') || '' }));
  }
  await caches.delete('share-target');
  if (files.length) await openFiles(files);
}

if (window.launchQueue) {
  window.launchQueue.setConsumer(async (params) => {
    const files = await Promise.all((params.files || []).map((h) => h.getFile()));
    if (files.length) openFiles(files);
  });
}

// Only the build has a service worker (dist/sw.js); the dev server serves fresh files.
if (import.meta.env.PROD && 'serviceWorker' in navigator && location.protocol !== 'file:') {
  const sw = navigator.serviceWorker;
  const hadController = !!sw.controller;
  sw.register('sw.js').then((reg) => {
    // An installed PWA on iOS is resumed rather than reopened, so the browser
    // rarely checks for a new version by itself: check whenever it comes back.
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') reg.update().catch(() => {});
    });
  }).catch((e) => console.warn('SW', e));
  // A new version took over (sw.ts skips waiting and claims the page). The page
  // still runs the old code, so load the new one, unless that would lose work.
  let reloaded = false;
  sw.addEventListener('controllerchange', () => {
    if (!hadController || reloaded) return;          // first install: this page is already current
    if (state.photos.length === 0 && !state.exporting) {
      reloaded = true;
      location.reload();
    } else {
      toast('Вышла новая версия, она откроется при следующем запуске', 5000);
    }
  });
}

await Promise.all([loadFilmSims(), loadUserLuts()]);
renderLooks();
renderAmount();
renderSliders();
window.__film = { state, renderer, openFiles, runExport };
takeShared().catch((e) => console.warn('share', e));   // for tests/e2e
