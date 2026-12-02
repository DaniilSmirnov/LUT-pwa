// Entry point. The app runs only as an installed PWA: in a browser tab the
// inline script in index.html marks <html> with .pwa-gate and we show the
// install instructions (gate.ts) instead of loading the app.
//
// Not gated: the installed app (display-mode standalone / fullscreen /
// minimal-ui, iOS navigator.standalone), automated browsers
// (navigator.webdriver — the Playwright tests) and the dev server.
// `?gate` in the URL forces the gate anywhere, to look at it.

const root = document.documentElement;
const forced = new URLSearchParams(location.search).has('gate');

if (root.classList.contains('pwa-gate') && (forced || !import.meta.env.DEV)) {
  const { showGate } = await import('./gate.ts');
  showGate();
} else {
  root.classList.remove('pwa-gate');
  await import('./main.ts');
}

export {};
