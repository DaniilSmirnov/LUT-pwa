// iOS home-screen app fixes: full-height layout, no page zoom, no text selection.

/**
 * In a standalone PWA with viewport-fit=cover and a black-translucent status
 * bar, iOS sizes 100% / 100vh to the screen minus the top inset, so a strip at
 * the bottom shows the bare root background. Stretch the layout to the real
 * screen height there; in Safari tabs and on desktop this stays at 100%.
 */
function fitHeight(): void {
  const standalone = matchMedia('(display-mode: standalone)').matches
    || (navigator as Navigator & { standalone?: boolean }).standalone === true;
  const root = document.documentElement;
  if (!standalone) { root.style.removeProperty('--app-h'); return; }
  const portrait = innerHeight >= innerWidth;
  const screenH = portrait ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  root.style.setProperty('--app-h', `${Math.max(innerHeight, screenH)}px`);
}

/** Inputs where typing, selecting and pasting must keep working. */
const editable = (t: EventTarget | null): boolean =>
  t instanceof HTMLElement && (t.isContentEditable || !!t.closest('input:not([type=range]):not([type=file]), textarea'));

export function installIosFixes(): void {
  fitHeight();
  addEventListener('resize', fitHeight);
  addEventListener('orientationchange', () => setTimeout(fitHeight, 300));

  // Pinch zoom: Safari ignores user-scalable=no, so cancel its gesture events.
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) {
    document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  }
  // Two-finger touchmove can still zoom on some iOS versions.
  document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
  // Desktop: ctrl/cmd + wheel and ctrl/cmd + plus/minus/0.
  addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });
  addEventListener('keydown', (e) => {
    if ((e.ctrlKey || e.metaKey) && ['+', '=', '-', '_', '0'].includes(e.key)) e.preventDefault();
  });

  // No selecting or copying text outside input fields.
  document.addEventListener('selectstart', (e) => { if (!editable(e.target)) e.preventDefault(); });
  for (const ev of ['copy', 'cut']) {
    document.addEventListener(ev, (e) => { if (!editable(e.target)) e.preventDefault(); });
  }
}
