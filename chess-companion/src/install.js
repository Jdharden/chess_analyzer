/* ============================================================================
   The Chess Companion — putting it on a phone, and keeping it safe there

   Three jobs: make the page installable (manifest, icons, the install prompt),
   keep a long engine run from mistreating the device (wake lock while the
   screen is on, stop when it is not), and give the person a plain account of
   what is stored and a button to erase it.
   ========================================================================== */

/** The manifest is built here so the single file stays a single file. */
function installManifest() {
  if (document.querySelector('link[rel="manifest"]')) return;   // the phone pack ships one
  const manifest = {
    name: 'The Chess Companion',
    short_name: 'Companion',
    description: 'Your Chess.com or Lichess month, analysed on your own device.',
    start_url: location.href.split('#')[0],
    scope: './',
    display: 'standalone',
    orientation: 'portrait-primary',
    background_color: '#F8F9FF',
    theme_color: '#F8F9FF',
    categories: ['games', 'sports', 'education'],
    icons: (window.__CC_ICONS || []).map(i => ({
      src: i.src, sizes: i.sizes, type: 'image/png',
      purpose: i.maskable ? 'maskable' : 'any',
    })),
  };
  try {
    const url = URL.createObjectURL(
      new Blob([JSON.stringify(manifest)], { type: 'application/manifest+json' }));
    const link = document.createElement('link');
    link.rel = 'manifest';
    link.href = url;
    document.head.appendChild(link);
  } catch (e) { /* a browser that will not take a generated manifest */ }
}

/**
 * The hosted copy carries a real manifest and a service worker beside it; the
 * single file does not. Registering one that is not there would only log an
 * error, so the link is what decides.
 */
function registerWorker() {
  const link = document.querySelector('link[rel="manifest"][href$="manifest.webmanifest"]');
  // A secure context, not literally https: localhost counts, which is what
  // makes the site testable before it is published.
  if (!link || !('serviceWorker' in navigator) || !window.isSecureContext) return;
  navigator.serviceWorker.register('./sw.js').catch(() => { /* nothing to install from */ });
}

/* Chrome hands over the install prompt instead of showing one; hold it until
   the person asks, then let it go. */
let INSTALL_PROMPT = null;
window.addEventListener('beforeinstallprompt', e => {
  e.preventDefault();
  INSTALL_PROMPT = e;
  if (typeof render === 'function' && CC.games.length) render();
});
window.addEventListener('appinstalled', () => { INSTALL_PROMPT = null; });

const isStandalone = () =>
  window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;

async function runInstall() {
  if (!INSTALL_PROMPT) return false;
  INSTALL_PROMPT.prompt();
  try { await INSTALL_PROMPT.userChoice; } catch (e) { /* dismissed */ }
  INSTALL_PROMPT = null;
  render();
  return true;
}

/** What to tap, in the words of the browser the person is actually holding. */
function addToPhoneSteps() {
  const ua = navigator.userAgent;
  const ios = /iPhone|iPad|iPod/.test(ua);
  const android = /Android/.test(ua);
  if (ios) {
    return ['Tap the <b>Share</b> button at the bottom of Safari.',
            'Choose <b>Add to Home Screen</b>.',
            'Tap <b>Add</b>. The queen appears with your other apps.'];
  }
  if (android) {
    return ['Tap the <b>⋮</b> menu at the top right of Chrome.',
            'Choose <b>Add to Home screen</b> (or <b>Install app</b>).',
            'Confirm. The queen appears in your app drawer.'];
  }
  return ['Open this page on your phone — the link works anywhere you are signed in.',
          'In Safari use <b>Share → Add to Home Screen</b>; in Chrome use <b>⋮ → Add to Home screen</b>.'];
}

/* ------------------------------------------------------------- the device */

/**
 * How many engines this device should run.
 *
 * Each one holds its own copy of the network and its own hash table, so the
 * count has to answer to memory as much as to cores. A phone reporting 2GB
 * gets one engine; the browser's own thread is left alone either way.
 */
function engineCount() {
  const cores = navigator.hardwareConcurrency || 2;
  const mem = navigator.deviceMemory || 4;            // GB, coarse by design
  let n = Math.min(cores - 1, 3);
  if (mem <= 2) n = 1;
  else if (mem <= 4) n = Math.min(n, 2);
  return clamp(n, 1, 3);
}

/* A wake lock only while the engine is actually working: the screen staying on
   is the price of the analysis finishing, and it is released the moment it is
   not needed. */
let WAKE = null;
async function holdScreen() {
  if (WAKE || !('wakeLock' in navigator)) return;
  try { WAKE = await navigator.wakeLock.request('screen'); }
  catch (e) { WAKE = null; }
}
function releaseScreen() {
  if (!WAKE) return;
  try { WAKE.release(); } catch (e) { /* already gone */ }
  WAKE = null;
}

/**
 * Leave the app and the engine stops.
 *
 * Stockfish on three workers will heat a phone and drain it, and a background
 * tab has no business doing that. Whatever finished is kept, and the next run
 * starts where this one left off.
 */
function watchVisibility() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      if (CC.running) holdScreen();
      return;
    }
    releaseScreen();
    if (CC.running) {
      stopEngine();
      CC.running = false;
      invalidateReport();
      saveMonth();
      CC.pausedAway = true;
      setStatus('Analysis stopped — the app left the screen');
      setTimeout(() => { if (!CC.running) setStatus(''); }, 4000);
      render();
    }
  });
}

/* --------------------------------------------------------------- the data */

/** Every month this device is holding, with a rough size for each. */
function storedMonths() {
  return savedMonths().map(({ source, user, month, legacy }) => {
    let kb = 0;
    try {
      const raw = localStorage.getItem(legacy ? legacyKey(user, month)
        : storeKey(source, user, month)) || '';
      kb = Math.round(raw.length / 1024);
    } catch (e) { kb = 0; }
    return { source, user, month, kb };
  });
}

function forgetEverything() {
  for (const { source, user, month } of savedMonths()) forgetMonth(source, user, month);
  try { localStorage.removeItem('cc:theme'); } catch (e) {}
  CC.games = []; CC.analysis = new Map(); CC.book = {}; CC.solved = {};
  CC.user = ''; CC.setup = true;
  invalidateReport();
}
