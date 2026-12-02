// Offline cache: the whole app (≈7 MB: the look tables and the LibRaw wasm) is
// precached on install and served cache-first. The file list and the cache
// version are filled in at build time (vite.config.ts, plugin `service-worker`):
// the version is a hash of every precached file, so each release that changes
// anything gets a fresh cache and old ones are dropped on activate.

declare const __PRECACHE__: string[];
declare const __VERSION__: string;

const sw = self as unknown as ServiceWorkerGlobalScope;
const CACHE = `plenka-${__VERSION__}`;
const FILES = ['./', ...__PRECACHE__];

sw.addEventListener('install', (e) => {
  // cache: 'reload' goes past the HTTP cache: GitHub Pages lets browsers keep
  // files for 10 minutes, and a stale index.html next to fresh hashed assets
  // would be precached as a broken pair.
  const requests = FILES.map((f) => new Request(f, { cache: 'reload' }));
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(requests)).then(() => sw.skipWaiting()));
});

sw.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k.startsWith('plenka-') && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => sw.clients.claim()));
});

sw.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  // ignoreVary: the build's <script>/<link> carry `crossorigin`, so the page asks
  // for them with an Origin header the precache request did not have. A server
  // that answers with `Vary: Origin` would make every cached asset miss offline.
  e.respondWith(caches.match(e.request, { ignoreSearch: true, ignoreVary: true }).then((hit) => hit || fetch(e.request)));
});

export {};
