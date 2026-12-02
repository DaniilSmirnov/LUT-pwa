// "Install the app" screen shown in a browser tab instead of the app (see boot.ts).

type Platform = 'ios' | 'mac-safari' | 'android' | 'firefox' | 'desktop';

interface InstallPrompt extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function platform(): Platform {
  const ua = navigator.userAgent;
  // iPadOS Safari says "Macintosh"; touch points give it away.
  if (/iPhone|iPad|iPod/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ios';
  if (/Android/.test(ua)) return 'android';
  if (/Firefox\//.test(ua)) return 'firefox';
  if (/Macintosh/.test(ua) && /Safari\//.test(ua) && !/Chrome|Chromium|Edg\//.test(ua)) return 'mac-safari';
  return 'desktop';
}

const ICON = {
  share: '<svg viewBox="0 0 24 24"><path d="M12 14.5V3.5M8 7.5l4-4 4 4"/><path d="M8.5 10.5H7a1.5 1.5 0 0 0-1.5 1.5v7A1.5 1.5 0 0 0 7 20.5h10a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5h-1.5"/></svg>',
  add: '<svg viewBox="0 0 24 24"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>',
  dots: '<svg viewBox="0 0 24 24"><circle cx="6" cy="12" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="18" cy="12" r="1.3"/></svg>',
  menu: '<svg viewBox="0 0 24 24"><circle cx="12" cy="6" r="1.3"/><circle cx="12" cy="12" r="1.3"/><circle cx="12" cy="18" r="1.3"/></svg>',
  install: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="12" rx="2"/><path d="M8.5 20h7M12 7.5v6M9.5 11l2.5 2.5 2.5-2.5"/></svg>',
  dock: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="15" rx="2.5"/><path d="M3.5 15.5h17M8 17.5h.01M12 17.5h.01M16 17.5h.01"/></svg>',
  home: '<svg viewBox="0 0 24 24"><rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10.5 18.5h3"/></svg>',
};

/** Steps as [icon, html] for each platform. */
const STEPS: Record<Platform, [string, string][]> = {
  ios: [
    [ICON.share, 'Нажмите <b>«Поделиться»</b> в Safari. В iOS 26 она в меню <b>«•••»</b>'],
    [ICON.add, 'Выберите <b>«На экран „Домой“»</b>. Если не видно, пролистайте вниз'],
    [ICON.home, 'Нажмите <b>«Добавить»</b> и откройте «Плёнку» с главного экрана'],
  ],
  'mac-safari': [
    [ICON.share, 'В меню <b>«Файл»</b> или <b>«Поделиться»</b> выберите <b>«Добавить в Dock»</b>'],
    [ICON.dock, 'Откройте «Плёнку» из Dock или Launchpad'],
  ],
  android: [
    [ICON.menu, 'Откройте меню браузера <b>⋮</b>'],
    [ICON.add, 'Выберите <b>«Установить приложение»</b> или <b>«Добавить на главный экран»</b>'],
    [ICON.home, 'Откройте «Плёнку» с главного экрана'],
  ],
  desktop: [
    [ICON.install, 'Нажмите значок установки в адресной строке или меню <b>⋮ → «Установить Плёнка»</b>'],
    [ICON.dock, 'Приложение откроется в своём окне'],
  ],
  firefox: [
    [ICON.dots, 'Firefox на компьютере не устанавливает веб-приложения'],
    [ICON.install, 'Откройте эту страницу в <b>Chrome</b>, <b>Edge</b> или <b>Safari</b> и установите оттуда'],
  ],
};

export function showGate(): void {
  const p = platform();
  const gate = document.createElement('main');
  gate.id = 'gate';
  gate.className = 'gate';
  gate.innerHTML = `
    <div class="gate-card">
      <img class="gate-icon" src="icons/icon-192.png" alt="" width="84" height="84">
      <h1>Установите «Плёнку»</h1>
      <p class="gate-lead">Приложение работает только с главного экрана: на весь экран, офлайн, и фото никуда не уходят.</p>
      <button class="gate-btn" id="gateInstall" type="button" hidden>Установить</button>
      <ol class="gate-steps">${STEPS[p].map(([icon, text]) =>
        `<li><span class="gate-ico" aria-hidden="true">${icon}</span><span>${text}</span></li>`).join('')}</ol>
      <p class="gate-done" id="gateDone" hidden>Готово! Откройте «Плёнку» с главного экрана или из списка приложений.</p>
    </div>
    ${p === 'ios' ? '<div class="gate-arrow" aria-hidden="true"></div>' : ''}`;
  document.body.append(gate);

  const button = gate.querySelector<HTMLButtonElement>('#gateInstall')!;
  const steps = gate.querySelector<HTMLElement>('.gate-steps')!;
  const done = gate.querySelector<HTMLElement>('#gateDone')!;

  // Chromium (Android, desktop Chrome/Edge): one-tap install.
  let deferred: InstallPrompt | null = null;
  addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallPrompt;
    button.hidden = false;
  });
  button.addEventListener('click', async () => {
    // A prompt can be shown once; Chrome fires beforeinstallprompt again if it is dismissed.
    const d = deferred;
    deferred = null;
    button.hidden = true;
    await d?.prompt();
  });
  addEventListener('appinstalled', () => {
    button.hidden = true;
    steps.hidden = true;
    done.hidden = false;
  });

  // Desktop Chrome moves the tab into the app window after install: then run the app.
  for (const mode of ['standalone', 'fullscreen', 'minimal-ui']) {
    matchMedia(`(display-mode: ${mode})`).addEventListener('change', (e) => { if (e.matches) location.reload(); });
  }

  // The service worker makes the app installable in Chromium and starts the
  // offline cache, so the installed app opens without the network.
  if (import.meta.env.PROD && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch((e) => console.warn('SW', e));
  }
}
