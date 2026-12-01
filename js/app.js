import {
  SLIDERS, STOCKS, PAPERS, FILM_SIMS, neutralSettings, isNeutral, stockDefaults, filmSimSettings,
  loadFilmSims, simTable, bakeCube, cubeKey, grainInfo, baseName,
} from './engine.js';
import { Renderer } from './render.js';
import { readExif, withExif, buildExif } from './exif.js';

const PREVIEW_MAX = 2048;
const THUMB = 136;
const CANVAS_LIMIT = 16_777_216;       // iOS Safari canvas area limit
const QUALITY = 0.93;
const PRESETS_KEY = 'film-pwa.presets.v1';
const RAW_RE = /\.(arw|srf|sr2|dng|cr2|cr3|crw|nef|nrw|raf|orf|rw2|pef|srw|x3f|3fr|iiq|erf|kdc|mrw|mos)$/i;
const isRaw = (f) => RAW_RE.test(f.name);

const $ = (id) => document.getElementById(id);
const view = $('view');
let renderer;
try {
  renderer = new Renderer(view);
} catch (e) {
  document.body.innerHTML = `<p style="padding:24px">Не получилось запустить WebGL2: ${e.message}</p>`;
  throw e;
}

const state = {
  photos: [],            // { name, file, exif, w, h, preview (canvas), thumb (url) }
  current: -1,
  settings: neutralSettings(),
  tab: 'film',
  selectedLook: 'none',
  cubeKey: null,
  bypass: false,
  results: [],           // File[] from the last export
  exporting: false,      // the GL context belongs to the export while true
};

// ---------- helpers ----------

function toast(text, ms = 2600) {
  const t = $('toast');
  t.textContent = text;
  t.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { t.hidden = true; }, ms);
}

function busy(text) {
  $('busy').hidden = !text;
  if (text) $('busyText').textContent = text;
}

const frame = () => new Promise((r) => requestAnimationFrame(() => setTimeout(r, 0)));

/** Decodes a file with EXIF orientation applied. Returns an ImageBitmap or <img>. */
async function decode(file) {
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
const dims = (img) => [img.naturalWidth || img.width, img.naturalHeight || img.height];
const release = (img) => img.close?.();

function scaledCanvas(img, maxSide) {
  const [w, h] = dims(img);
  const k = Math.min(1, maxSide / Math.max(w, h));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w * k));
  c.height = Math.max(1, Math.round(h * k));
  const g = c.getContext('2d');
  g.imageSmoothingQuality = 'high';
  g.drawImage(img, 0, 0, c.width, c.height);
  return c;
}

// ---------- RAW ----------

let rawWorker;
let rawSeq = 0;
const rawPending = new Map();
/** mode 'preview' -> { w, h, info, data: RGBA8 }, 'full' -> { w, h, info, data: half-float RGB } */
function rawDecode(buf, mode) {
  if (!rawWorker) {
    rawWorker = new Worker('js/raw-worker.js');
    rawWorker.onmessage = ({ data }) => {
      const p = rawPending.get(data.id);
      rawPending.delete(data.id);
      if (data.ok) p.resolve(data); else p.reject(new Error(data.error));
    };
    rawWorker.onerror = (e) => { for (const p of rawPending.values()) p.reject(new Error(e.message || 'RAW-декодер упал')); rawPending.clear(); rawWorker = null; };
  }
  const id = ++rawSeq;
  return new Promise((resolve, reject) => {
    rawPending.set(id, { resolve, reject });
    rawWorker.postMessage({ id, buf, mode }, [buf]);
  });
}

async function openRaw(file) {
  const r = await rawDecode(await file.arrayBuffer(), 'preview');
  const c = document.createElement('canvas');
  c.width = r.w; c.height = r.h;
  c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(r.data), r.w, r.h), 0, 0);
  const preview = r.w > PREVIEW_MAX || r.h > PREVIEW_MAX ? scaledCanvas(c, Math.min(PREVIEW_MAX, renderer.maxTex)) : c;
  // The preview is decoded at half size; the export is full size.
  return { preview, w: r.w * 2, h: r.h * 2, exif: buildExif(r.info), raw: true };
}

// ---------- cube ----------

async function cubeFor(s) {
  const sim = s.base.kind === 'sim' ? await simTable(s.base.id) : null;
  return bakeCube(s, sim);
}

async function syncCube() {
  const k = cubeKey(state.settings);
  if (k === state.cubeKey) return;
  const s = state.settings;
  const data = await cubeFor(s);
  if (s !== state.settings && cubeKey(state.settings) !== k) return;   // superseded
  renderer.setCube(data);
  state.cubeKey = k;
}

function fx(s = state.settings, bypass = false) {
  const g = grainInfo(s);
  return {
    exposure: s.exposure, halation: s.halation, clarity: s.clarity, sharpen: s.sharpen,
    grain: s.grain, grainSize: g.size, grainMono: g.mono, vignette: s.vignette, bypass,
  };
}

let drawQueued = false;
function redraw() {
  if (drawQueued) return;
  drawQueued = true;
  requestAnimationFrame(async () => {
    drawQueued = false;
    const p = state.photos[state.current];
    if (!p || state.exporting) return;
    await syncCube();
    renderer.draw(fx(state.settings, state.bypass), Math.min(p.w, p.h));
  });
}

// ---------- opening photos ----------

async function openFiles(files) {
  const list = [...files].filter((f) => /^image\//.test(f.type) || /\.(jpe?g|png|webp|heic|heif)$/i.test(f.name) || isRaw(f));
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
      const head = /jpe?g$/i.test(file.type) || /\.jpe?g$/i.test(file.name) ? await file.slice(0, 256 * 1024).arrayBuffer() : null;
      const img = await decode(file);
      const [w, h] = dims(img);
      const preview = scaledCanvas(img, Math.min(PREVIEW_MAX, renderer.maxTex));
      const thumb = scaledCanvas(preview, 160).toDataURL('image/jpeg', 0.8);
      release(img);
      state.photos.push({ name: file.name, file, exif: head ? readExif(head) : null, w, h, preview, thumb });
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

function select(i) {
  state.current = i;
  const p = state.photos[i];
  renderer.setPreview(p.preview, p.preview.width, p.preview.height);
  view.hidden = false;
  $('empty').hidden = true;
  $('panel').hidden = false;
  $('export').disabled = false;
  $('title').textContent = p.raw ? `${p.name} · RAW` : p.name;
  $('ambient').style.backgroundImage = `url(${p.thumb})`;
  document.body.classList.add('has-photo');
  renderStrip();
  redraw();
  renderLookThumbs();
}

function renderStrip() {
  const strip = $('strip');
  strip.hidden = state.photos.length < 2;
  $('exportAll').hidden = state.photos.length < 2;
  strip.replaceChildren(...state.photos.map((p, i) => {
    const b = document.createElement('button');
    b.className = i === state.current ? 'on' : '';
    b.innerHTML = `<img alt="" src="${p.thumb}">`;
    b.onclick = () => select(i);
    return b;
  }));
}

// ---------- looks ----------

function loadPresets() {
  try { return JSON.parse(localStorage.getItem(PRESETS_KEY) || '[]'); } catch { return []; }
}
function storePresets(list) {
  try { localStorage.setItem(PRESETS_KEY, JSON.stringify(list)); } catch { toast('Не удалось сохранить пресет'); }
}

function lookCatalog() {
  const items = [{ key: 'none', name: 'Оригинал', group: '', settings: neutralSettings() }];
  for (const p of loadPresets()) items.push({ key: `my:${p.id}`, name: p.name, group: 'Мои', settings: p.settings, mine: p.id });
  for (const l of FILM_SIMS) items.push({ key: `sim:${l.id}`, name: l.group === 'Polaroid' ? l.name.replace(/^Polaroid /, '') : l.name, group: l.group || 'Film Sims', settings: filmSimSettings(l.id) });
  for (const s of STOCKS) {
    if (s.id !== 'neutral') items.push({ key: `stock:${s.id}`, name: s.name.replace(/^(Kodak|Fuji|Fujichrome|Ilford) /, ''), group: 'SpektraFilm', settings: stockDefaults(s.id) });
  }
  return items;
}

function renderLooks() {
  const box = $('looks');
  const nodes = [];
  let group = '';
  for (const it of lookCatalog()) {
    if (it.group !== group) {
      group = it.group;
      const g = document.createElement('div');
      g.className = 'group';
      g.textContent = group;
      nodes.push(g);
    }
    const b = document.createElement('button');
    b.className = 'look' + (it.key === state.selectedLook ? ' on' : '');
    b.dataset.key = it.key;
    b.title = it.name;
    b.innerHTML = '<div class="th"></div><span></span>';
    b.querySelector('span').textContent = it.name;
    const th = thumbCache.get(thumbKey(it));
    if (th) b.querySelector('.th').style.backgroundImage = `url(${th})`;
    b.onclick = () => applyLook(it);
    if (it.mine) {
      b.oncontextmenu = (e) => {
        e.preventDefault();
        if (confirmDelete(it)) { storePresets(loadPresets().filter((p) => p.id !== it.mine)); renderLooks(); }
      };
    }
    nodes.push(b);
  }
  box.replaceChildren(...nodes);
}

function confirmDelete(it) {
  // A native confirm() is fine here: it only runs on an explicit long-press/right-click.
  return window.confirm(`Удалить пресет «${it.name}»?`);
}

function applyLook(it) {
  state.settings = structuredClone(it.settings);
  state.selectedLook = it.key;
  for (const b of $('looks').querySelectorAll('.look')) b.classList.toggle('on', b.dataset.key === it.key);
  renderPapers();
  renderSliders();
  redraw();
}

function renderPapers() {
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

function renderSliders() {
  const s = state.settings;
  const rows = [];
  for (const [key, label, min, max, tab] of SLIDERS) {
    if (tab !== state.tab) continue;
    if (key === 'dirCouplers' && s.base.kind !== 'stock') continue;
    const def = neutralSettings()[key];
    const row = document.createElement('div');
    row.className = 'row' + (s[key] !== def ? ' set' : '');
    row.innerHTML = `<label></label><input type="range" min="${min}" max="${max}" step="1"><output></output>`;
    const [lab, inp, out] = row.children;
    lab.textContent = label;
    inp.value = s[key];
    inp.setAttribute('aria-label', label);
    out.textContent = s[key];
    // Track fill runs from the neutral value to the current one.
    const pos = (v) => `${((v - min) / (max - min)) * 100}%`;
    const fill = () => {
      const a = pos(Math.min(def, s[key])), b = pos(Math.max(def, s[key]));
      inp.style.setProperty('--a', a);
      inp.style.setProperty('--b', b);
    };
    fill();
    inp.oninput = () => {
      s[key] = Number(inp.value);
      out.textContent = s[key];
      fill();
      row.classList.toggle('set', s[key] !== def);
      redraw();
    };
    // Double-tap the label to reset the slider.
    lab.ondblclick = () => { s[key] = def; inp.value = def; inp.oninput(); };
    rows.push(row);
  }
  $('sliders').replaceChildren(...rows);
}

// Small previews of every look on the current photo, rendered with the same pipeline.
const thumbCache = new Map();
const thumbKey = (it) => `${state.current}|${cubeKey(it.settings)}|${it.settings.grain}|${it.settings.halation}`;
let thumbJob = 0;

async function renderLookThumbs() {
  const job = ++thumbJob;
  const p = state.photos[state.current];
  if (!p) return;
  renderLooks();
  const src = scaledCanvas(p.preview, THUMB);
  // Square crop from the centre.
  const side = Math.min(src.width, src.height);
  const sq = document.createElement('canvas');
  sq.width = sq.height = side;
  sq.getContext('2d').drawImage(src, (src.width - side) / 2, (src.height - side) / 2, side, side, 0, 0, side, side);
  const out = document.createElement('canvas');
  out.width = out.height = side;
  const g = out.getContext('2d');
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
    g.putImageData(new ImageData(new Uint8ClampedArray(px.buffer), side, side), 0, 0);
    const url = out.toDataURL('image/jpeg', 0.85);
    thumbCache.set(key, url);
    const b = $('looks').querySelector(`[data-key="${CSS.escape(it.key)}"] .th`);
    if (b) b.style.backgroundImage = `url(${url})`;
    // Hand the GL state back to the preview between thumbnails so editing stays live.
    renderer.setPreview(p.preview, p.preview.width, p.preview.height);
    state.cubeKey = null;
    redraw();
    await frame();
  }
}

// ---------- export ----------

let worker;
function encodeInWorker(rgba, width, height) {
  worker ??= new Worker('js/encode-worker.js');
  return new Promise((resolve, reject) => {
    worker.onmessage = ({ data }) => (data.ok ? resolve(new Uint8Array(data.jpeg)) : reject(new Error(data.error)));
    worker.onerror = (e) => reject(new Error(e.message));
    worker.postMessage({ rgba: rgba.buffer, width, height, quality: Math.round(QUALITY * 100) }, [rgba.buffer]);
  });
}

async function encodeJpeg(rgba, w, h) {
  if (w * h <= CANVAS_LIMIT) {
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(rgba.buffer), w, h), 0, 0);
    const blob = await new Promise((r) => c.toBlob(r, 'image/jpeg', QUALITY));
    c.width = c.height = 0;
    if (blob) return new Uint8Array(await blob.arrayBuffer());
  }
  return encodeInWorker(rgba, w, h);
}

function outName(p, s) {
  const stem = p.name.replace(/\.[^.]+$/, '');
  const look = state.selectedLook === 'none' && isNeutral(s) ? 'edit' : baseName(s).toLowerCase().replace(/[^a-z0-9а-яё]+/gi, '-').replace(/^-|-$/g, '');
  return `${stem}_${look || 'edit'}.jpg`;
}

async function exportPhoto(p, label) {
  // The blur for halation/clarity comes from the preview of the photo being exported.
  renderer.setPreview(p.preview, p.preview.width, p.preview.height);
  let w, h;
  if (p.raw) {
    busy(`${label}: проявляю RAW…`);
    await frame();
    const r = await rawDecode(await p.file.arrayBuffer(), 'full');
    w = r.w; h = r.h;
    if (Math.max(w, h) > renderer.maxTex) throw new Error(`снимок ${w}×${h} больше, чем позволяет видеокарта`);
    await syncCube();
    renderer.setExportSource({ half: new Uint16Array(r.data) }, w, h);
  } else {
    busy(`${label}: декодирую…`);
    await frame();
    const img = await decode(p.file);
    [w, h] = dims(img);
    let src = img;
    if (Math.max(w, h) > renderer.maxTex) {         // very rare: bigger than the GPU allows
      src = scaledCanvas(img, renderer.maxTex);
      w = src.width; h = src.height;
    }
    await syncCube();
    renderer.setExportSource(src, w, h);
    release(img);
  }
  busy(`${label}: накладываю плёнку…`);
  await frame();
  const rgba = renderer.readFull(fx(state.settings));
  const cur = state.photos[state.current];
  renderer.setPreview(cur.preview, cur.preview.width, cur.preview.height);
  busy(`${label}: сохраняю JPEG…`);
  await frame();
  let jpeg = await encodeJpeg(rgba, w, h);
  jpeg = withExif(jpeg, p.exif);
  return new File([jpeg], outName(p, state.settings), { type: 'image/jpeg' });
}

async function runExport(photos) {
  if (state.exporting) return;
  const t0 = performance.now();
  const files = [];
  state.exporting = true;
  try {
    for (const [i, p] of photos.entries()) {
      files.push(await exportPhoto(p, photos.length > 1 ? `${i + 1} из ${photos.length}` : 'Экспорт'));
    }
  } catch (e) {
    console.error(e);
    toast(`Экспорт не удался: ${e.message}`, 5000);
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
  $('done').showModal();
}

function download(files) {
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
  $(id).onchange = (e) => { openFiles(e.target.files); e.target.value = ''; };
}
$('export').onclick = () => state.current >= 0 && runExport([state.photos[state.current]]);
$('exportAll').onclick = () => runExport(state.photos);
$('share').onclick = async () => {
  try { await navigator.share({ files: state.results }); $('done').close(); } catch (e) { if (e.name !== 'AbortError') toast(e.message); }
};
$('download').onclick = () => { download(state.results); $('done').close(); };
$('close').onclick = () => $('done').close();
$('reset').onclick = () => applyLook(lookCatalog()[0]);
$('save').onclick = () => {
  const name = window.prompt('Название пресета', `Мой ${baseName(state.settings)}`);
  if (!name) return;
  const id = Date.now().toString(36);
  storePresets([{ id, name: name.trim() || 'Мой пресет', settings: structuredClone(state.settings) }, ...loadPresets()]);
  state.selectedLook = `my:${id}`;
  renderLookThumbs();
  toast(`Пресет «${name}» сохранён`);
};
for (const [i, b] of [...document.querySelectorAll('.tabs button')].entries()) {
  b.onclick = () => {
    state.tab = b.dataset.tab;
    b.parentElement.style.setProperty('--i', i);
    for (const x of document.querySelectorAll('.tabs button')) x.classList.toggle('on', x === b);
    renderSliders();
  };
}

// Press and hold the photo to see the original.
const hold = (on) => { if (state.bypass === on) return; state.bypass = on; $('badge').hidden = !on; redraw(); };
view.addEventListener('pointerdown', () => hold(true));
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) view.addEventListener(ev, () => hold(false));
view.addEventListener('contextmenu', (e) => e.preventDefault());

const stage = $('stage');
stage.addEventListener('dragover', (e) => { e.preventDefault(); stage.classList.add('drag'); });
stage.addEventListener('dragleave', () => stage.classList.remove('drag'));
stage.addEventListener('drop', (e) => { e.preventDefault(); stage.classList.remove('drag'); openFiles(e.dataTransfer.files); });

// Files shared to the installed app (Android share target / launch queue).
if ('launchQueue' in window) {
  window.launchQueue.setConsumer(async (params) => {
    const files = await Promise.all((params.files || []).map((h) => h.getFile()));
    if (files.length) openFiles(files);
  });
}

if ('serviceWorker' in navigator && location.protocol !== 'file:') {
  navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
}

await loadFilmSims();
renderLooks();
renderSliders();
window.__film = { state, renderer, openFiles, runExport };   // for tests
