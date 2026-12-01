// Offline cache: the whole app (≈4 MB: Film Sims tables and the LibRaw wasm) is
// precached on install and served cache-first. Bump VERSION on every release.
const VERSION = 'v2';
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
  "looks/classic-chrome.lut",
  "looks/classic-neg.lut",
  "looks/eterna-bleach-bypass.lut",
  "looks/eterna.lut",
  "looks/gold-200.lut",
  "looks/nostalgic-neg.lut",
  "looks/portra-400.lut",
  "looks/pro-negative.lut",
  "looks/reala-ace.lut",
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
