// Offline cache: the whole app (≈7 MB: the look tables and the LibRaw wasm) is
// precached on install and served cache-first. Bump VERSION on every release.
const VERSION = 'v4';
const CACHE = `plenka-${VERSION}`;
const FILES = [
  "./",
  "index.html",
  "manifest.webmanifest",
  "css/app.css",
  "js/app.js",
  "js/engine.js",
  "js/render.js",
  "js/exif.js",
  "js/encode-worker.js",
  "js/raw-worker.js",
  "vendor/libraw.js",
  "vendor/libraw.wasm",
  "vendor/jpeg-encoder.js",
  "icons/icon-192.png",
  "icons/icon-512.png",
  "icons/apple-touch-icon.png",
  "looks/looks.json",
  "looks/acros.lut",
  "looks/astia.lut",
  "looks/cinestill-50d.lut",
  "looks/classic-chrome.lut",
  "looks/classic-neg.lut",
  "looks/colorplus-200.lut",
  "looks/delta-3200.lut",
  "looks/ektachrome-e100.lut",
  "looks/eterna.lut",
  "looks/eterna-bleach-bypass.lut",
  "looks/fujicolor-c200.lut",
  "looks/gold-200.lut",
  "looks/kodachrome-64.lut",
  "looks/nostalgic-neg.lut",
  "looks/polaroid-600.lut",
  "looks/polaroid-600-bw.lut",
  "looks/polaroid-expired.lut",
  "looks/polaroid-i-type.lut",
  "looks/polaroid-sx-70.lut",
  "looks/portra-400.lut",
  "looks/portra-800.lut",
  "looks/pro-negative.lut",
  "looks/provia-100f.lut",
  "looks/reala-ace.lut",
  "looks/superia-400.lut",
  "looks/tri-x-400.lut",
  "looks/ultramax-400.lut",
  "looks/velvia.lut",
  "looks/vision3-800t.lut"
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('plenka-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(caches.match(e.request, { ignoreSearch: true }).then((hit) => hit || fetch(e.request)));
});
