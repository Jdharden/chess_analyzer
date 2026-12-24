/* ============================================================================
   The Chess Companion — boot
   ========================================================================== */

function applyTheme(t) {
  if (t) document.documentElement.setAttribute('data-theme', t);
  else document.documentElement.removeAttribute('data-theme');
  try { t ? localStorage.setItem('cc:theme', t) : localStorage.removeItem('cc:theme'); } catch (e) {}
}

/** A line under the name while the first screen is being put together. */
function splashText(msg) {
  const t = document.getElementById('splashtag');
  if (t && !document.body.classList.contains('ready')) t.textContent = msg;
}

/** Let the interface in, and take the opening screen out of the page. */
function reveal() {
  if (document.body.classList.contains('ready')) return;
  document.body.classList.add('ready');
  const s = document.getElementById('splash');
  if (s) setTimeout(() => s.remove(), 700);
}

async function boot() {
  try {
    const t = localStorage.getItem('cc:theme');
    if (t) applyTheme(t);
  } catch (e) {}
  $('#themeBtn').onclick = () => {
    const now = document.documentElement.getAttribute('data-theme');
    const dark = now ? now === 'dark'
      : window.matchMedia('(prefers-color-scheme: dark)').matches;
    applyTheme(dark ? 'light' : 'dark');
  };

  // The most recent month on this device opens straight away; otherwise setup.
  const started = performance.now();
  const saved = savedMonths();
  if (saved.length && loadMonth(saved[0].source, saved[0].user, saved[0].month)) {
    CC.setup = false;
    splashText(`${monthLabel(CC.month)} · ${CC.games.length} games`);
    // A month saved before this pass existed still needs reading; that is the
    // one case where the opening screen earns its keep rather than posing.
    if (CC.games.some(g => g.story === undefined)) {
      await new Promise(r => setTimeout(r, 60));
      splashText('Reading your games…');
      await ensureStories(CC.games, (done, total) => {
        if (done % 200 === 0) splashText(`Reading your games — ${done} of ${total}`);
      });
      invalidateReport();
      saveMonth();
    }
  } else {
    CC.setup = true;
    const now = new Date();
    CC.month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  }
  render();

  // Long enough to read the name, never longer than the work takes.
  const held = performance.now() - started;
  setTimeout(reveal, Math.max(0, 850 - held));

  installManifest();
  registerWorker();
  watchVisibility();

  // The top app bar takes on a container colour once the content scrolls under
  // it, which is how Material separates it from the page.
  const bar = document.getElementById('appbar');
  const onScroll = () => bar.classList.toggle('lifted', window.scrollY > 2);
  window.addEventListener('scroll', onScroll, { passive: true });
  onScroll();

  // Leaving the page mid-pass should not lose the work already paid for.
  window.addEventListener('pagehide', () => {
    releaseScreen();
    if (CC.games.length) saveMonth();
  });
}

boot();
// Whatever happens, the interface is never left behind the opening screen.
setTimeout(reveal, 6000);
