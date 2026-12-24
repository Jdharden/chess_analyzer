/* ============================================================================
   The Chess Companion — screens

   Phone first: one column, big tap targets, a bottom bar, and never more than
   one thing asked of you at a time.
   ========================================================================== */

const FILE_LETTERS = 'abcdefgh';
const sideToMove = fen => fen.split(' ')[1] === 'w' ? 'White' : 'Black';

/* Icons are drawn here rather than loaded: a font from the network would break
   the offline promise. They follow the Material metrics — a 24dp box, 2dp
   strokes, rounded ends. */
const ICONS = {
  month: '<path d="M4.5 19.5h15M7.5 19.5V9.2l4.5-3.7 4.5 3.7v10.3M10.2 19.5v-4h3.6v4" ' +
    'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ' +
    'stroke-linejoin="round"/>',
  insights: '<path d="M5.5 18.5V11M12 18.5V5.5M18.5 18.5v-5.5" fill="none" ' +
    'stroke="currentColor" stroke-width="2.1" stroke-linecap="round"/>' +
    '<path d="M3.6 21.2h16.8" fill="none" stroke="currentColor" stroke-width="1.5" ' +
    'stroke-linecap="round" opacity=".5"/>',
  puzzles: '<path d="M10.3 5.1a1.7 1.7 0 0 1 3.4 0v1.3h2.6c.6 0 1 .4 1 1v2.5h1.3a1.7 1.7 0 0 ' +
    '1 0 3.4h-1.3V16c0 .6-.4 1-1 1h-2.6v1.3a1.7 1.7 0 0 1-3.4 0V17H7.7c-.6 0-1-.4-1-1v-2.6H5.4a' +
    '1.7 1.7 0 0 1 0-3.4h1.3V7.4c0-.6.4-1 1-1h2.6z" fill="none" stroke="currentColor" ' +
    'stroke-width="1.7" stroke-linejoin="round"/>',
  openings: '<path d="M6.3 20.8V4.6c3.4-1.5 6.4 1.5 9.8 0v9.2c-3.4 1.5-6.4-1.5-9.8 0" ' +
    'fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" ' +
    'stroke-linejoin="round"/>',
  tick: '<path d="M4.2 10.3 7.6 13.7 15.2 6.1" fill="none" stroke="currentColor" ' +
    'stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>',
};
const icon = (name, size = 24) =>
  `<svg width="${size}" height="${size}" viewBox="0 0 ${size === 18 ? 20 : 24} ${
    size === 18 ? 20 : 24}" aria-hidden="true">${ICONS[name]}</svg>`;

const TABS = [
  ['month', 'Month'],
  ['insights', 'Insights'],
  ['puzzles', 'Puzzles'],
  ['openings', 'Openings'],
];

/** The games in play: every one this month, or one speed of them. */
function scopeIds() {
  const out = [];
  CC.games.forEach((g, i) => { if (!CC.speed || g.bucket === CC.speed) out.push(i); });
  return out;
}

/** The speed filter, as a scrolling row of chips. */
function speedChips() {
  const counts = new Map();
  for (const g of CC.games) counts.set(g.bucket, (counts.get(g.bucket) || 0) + 1);
  // Both services' speed names, so no games hide behind a missing chip.
  const order = ['bullet', 'blitz', 'rapid', 'classical', 'daily', 'correspondence', 'unknown']
    .filter(b => counts.get(b));
  if (order.length < 2) return null;
  const bar = el('div', 'chips');
  const add = (val, label) => {
    const b = el('button', val === CC.speed ? 'on' : '');
    b.innerHTML = `<span class="tick">${icon('tick', 18)}</span><span>${label}</span>`;
    b.setAttribute('aria-pressed', String(val === CC.speed));
    b.onclick = () => { CC.speed = val; invalidateReport(); SOLVE.session = null; render(); };
    bar.appendChild(b);
  };
  add('', `All ${CC.games.length}`);
  order.forEach(b => add(b, `${b} ${counts.get(b)}`));
  return bar;
}

/** The running commentary, as a snackbar above the navigation bar. */
function setStatus(text) {
  CC.status = text || '';
  const s = $('#status');
  s.textContent = CC.status;
  s.classList.toggle('show', !!CC.status);
}

function renderTabs() {
  const has = CC.games.length > 0;
  $('#tabs').innerHTML = TABS.map(([id, label]) =>
    `<button data-tab="${id}" class="${id === CC.screen ? 'on' : ''}"
      ${(!has && id !== 'month') ? 'disabled' : ''}
      aria-current="${id === CC.screen ? 'page' : 'false'}">
      <span class="ind">${icon(id)}</span>${label}</button>`).join('');
  $$('#tabs button').forEach(b => b.onclick = () => go(b.dataset.tab));
  const chip = $('#monthchip');
  chip.hidden = !has;
  if (has) {
    chip.textContent = monthLabel(CC.month).replace(/(\w{3})\w* /, '$1 ');
    chip.title = `${CC.user} on ${sourceOf(CC.source).name} · ${monthLabel(CC.month)} — tap to change`;
    chip.onclick = () => { CC.setup = true; go('month'); };
  }
}

function go(screen) {
  if (screen !== CC.screen) { SOLVE.session = null; stopEngine(); }
  CC.screen = screen;
  render();
  window.scrollTo(0, 0);
}

let _lastScreen = null;
function render() {
  renderTabs();
  const v = $('#view');
  v.innerHTML = '';
  // Peer screens fade through one another; a redraw inside one does not animate.
  if (_lastScreen !== CC.screen) {
    _lastScreen = CC.screen;
    v.classList.remove('swap');
    void v.offsetWidth;
    v.classList.add('swap');
  }
  ({ month: viewMonth, insights: viewInsights, puzzles: viewPuzzles,
     openings: viewOpenings }[CC.screen] || viewMonth)(v);
}

/* ------------------------------------------------------------------- pieces */

function board(fen, o = {}) {
  const rows = fen.split(' ')[0].split('/');
  const g = el('div', 'board');
  const cells = [];
  rows.forEach((row, r) => {
    let f = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) { for (let i = 0; i < +ch; i++, f++) cells.push([r, f, null]); }
      else { cells.push([r, f, ch]); f++; }
    }
  });
  if (o.flip) cells.reverse();
  for (const [r, f, piece] of cells) {
    const name = FILE_LETTERS[f] + (8 - r);
    const d = el('div', 'sq ' + ((r + f) % 2 ? 'd' : 'l'));
    d.dataset.sq = name;
    if (o.last && (o.last.from === name || o.last.to === name)) d.classList.add('lm');
    if (o.sel === name) d.classList.add('sel');
    if (o.targets && o.targets.includes(name)) {
      d.classList.add('tgt');
      if (piece) d.classList.add('sqcap');   // a capture: ringed, not dotted
    }
    if (piece) {
      const isW = piece === piece.toUpperCase();
      const type = piece.toLowerCase();
      d.innerHTML += pieceSvg(type, isW);
      d.setAttribute('aria-label', `${isW ? 'white' : 'black'} ${PIECE_WORD[type]} on ${name}`);
    }
    if (o.onSquare) d.onclick = () => o.onSquare(name);
    g.appendChild(d);
  }
  const wrap = el('div', 'boardwrap');
  wrap.appendChild(g);
  return wrap;
}

function legalTargets(fen, from) {
  try { return new Chess(fen).moves({ square: from, verbose: true }).map(m => m.to); }
  catch (e) { return []; }
}

/* ------------------------------------------------------------ small figures */

function tiles(list) {
  const g = el('div', 'tiles');
  for (const t of list) {
    if (!t) continue;
    g.appendChild(el('div', 'tile',
      `<div class="k">${t.k}</div><div class="v">${t.v}</div>
       <div class="n">${t.n || ''}</div>`));
  }
  return g;
}

/** Wins, draws and losses in one bar — every segment carries its own number. */
function wdlBar(w, d, l) {
  const n = Math.max(1, w + d + l);
  const box = el('div');
  const bar = el('div', 'wdl');
  const seg = (v, color, label) => {
    if (!v) return;
    const i = el('i', '', v / n >= 0.09 ? String(v) : '');
    i.style.cssText = `width:${100 * v / n}%;background:${color}`;
    i.title = `${label}: ${v}`;
    bar.appendChild(i);
  };
  seg(w, 'var(--win)', 'wins');
  seg(d, 'var(--draw)', 'draws');
  seg(l, 'var(--loss)', 'losses');
  box.appendChild(bar);
  box.appendChild(el('div', 'legend',
    `<span><i style="background:var(--win)"></i>${w} won</span>
     <span><i style="background:var(--draw)"></i>${d} drawn</span>
     <span><i style="background:var(--loss)"></i>${l} lost</span>`));
  return box;
}

/** First letter up, for labels that are built from data rather than written. */
const cap = t => (t || '').charAt(0).toUpperCase() + (t || '').slice(1);

/**
 * Labelled bar rows: one measure, one hue, the value always written out — and
 * a caption naming what the numbers are, because a bar chart of bare counts
 * leaves the reader guessing.
 */
function barRows(rows, o = {}) {
  const max = o.max || Math.max(1, ...rows.map(r => r.value));
  const wrap = el('div');
  if (o.unit) {
    const head = el('div', 'barunit');
    head.textContent = o.unit;
    wrap.appendChild(head);
  }
  const g = el('div', 'bars');
  for (const r of rows) {
    const b = el('div', 'bar');
    b.innerHTML = `<span class="lab">${cap(r.label)}</span>
      <span class="track"><i style="width:${clamp(100 * r.value / max, 1, 100)}%${
        r.color ? `;background:${r.color}` : ''}"></i></span>
      <span class="val">${r.text !== undefined ? r.text : r.value}</span>`;
    g.appendChild(b);
  }
  wrap.appendChild(g);
  return wrap;
}

/**
 * Take a freshly loaded month: read the material story out of every game once,
 * with the progress on screen, then save it so this never runs twice.
 */
async function adoptMonth(source, user, month, games) {
  CC.source = source; CC.user = user; CC.month = month; CC.games = games;
  CC.analysis = new Map(); CC.book = {}; CC.solved = {};
  invalidateReport();
  setStatus(`Reading ${games.length} games…`);
  await ensureStories(games, (done, total) => {
    if (done % 200 === 0) setStatus(`Reading games — ${done} of ${total}`);
  });
  saveMonth();
  setStatus('');
  CC.setup = false;
  go('month');
}

/** A month already on this device: open it, filling in anything it lacks. */
async function openSaved(source, user, month) {
  if (!loadMonth(source, user, month)) return false;
  invalidateReport();
  CC.setup = false;
  if (CC.games.some(g => g.story === undefined)) {
    setStatus('Reading games…');
    render();
    await ensureStories(CC.games, (done, total) => {
      if (done % 200 === 0) setStatus(`Reading games — ${done} of ${total}`);
    });
    saveMonth();
    setStatus('');
  }
  go('month');
  return true;
}

/**
 * A Material dialog, and the reason this app has one: window.confirm is blocked
 * inside a sandboxed frame, and a delete button that silently does nothing is
 * worse than no delete button.
 */
function confirmDialog({ title, body, confirm, danger }) {
  return new Promise(resolve => {
    const scrim = el('div', 'scrim');
    const wrap = el('div', 'dialog');
    wrap.setAttribute('role', 'dialog');
    wrap.setAttribute('aria-modal', 'true');
    const box = el('div', 'box', `<h2>${title}</h2><p>${body}</p>`);
    const acts = el('div', 'acts');
    const no = el('button', 'btn text', 'Cancel');
    const yes = el('button', 'btn ' + (danger ? 'pri' : 'tonal'), confirm || 'Delete');
    if (danger) { yes.style.background = 'var(--error)'; yes.style.color = 'var(--on-error)'; }
    const close = (answer) => { scrim.remove(); wrap.remove(); resolve(answer); };
    no.onclick = () => close(false);
    yes.onclick = () => close(true);
    scrim.onclick = () => close(false);
    acts.append(no, yes);
    box.appendChild(acts);
    wrap.appendChild(box);
    document.body.append(scrim, wrap);
    yes.focus();
  });
}

/* -------------------------------------------------------------------- month */

function viewMonth(v) {
  if (!CC.games.length || CC.setup) { monthSetup(v); return; }
  const chips = speedChips();
  if (chips) v.appendChild(chips);
  const ids = scopeIds();
  const R = monthReport(ids);

  const head = el('div', 'card');
  head.innerHTML = `<div class="ctitle">${monthLabel(CC.month)}</div>
    <div class="sub">${R.n} games as ${CC.user}${R.avgOpp ? `, opponents averaging ${R.avgOpp}` : ''}.</div>`;
  head.appendChild(wdlBar(R.wins, R.draws, R.losses));
  head.appendChild(tiles([
    { k: 'Score', v: `${R.score}<small>%</small>`, n: `${R.points} of ${R.n}` },
    { k: 'Performance', v: R.perf || '—', n: R.avgOpp ? `vs ~${R.avgOpp}` : 'needs ratings' },
    { k: 'Analysed', v: `${R.analysed}<small>/${R.n}</small>`, n: 'by Stockfish' },
    { k: 'Accuracy', v: R.engine ? `${R.engine.accuracy}<small>%</small>`
      : (R.avgAcc ? `${R.avgAcc}<small>%</small>` : '—'),
      n: R.engine ? 'engine, this device'
        : (R.avgAcc ? `from ${sourceOf(CC.source).name}` : 'run the engine') },
  ]));
  v.appendChild(head);

  v.appendChild(engineCard(ids, R));

  // The games themselves, newest first.
  const list = el('div', 'card');
  list.innerHTML = `<div class="ctitle">Games</div>
    <div class="sub tight">Newest first. Tap one to open it on
      ${sourceOf(CC.source).name}.</div>`;
  const box = el('div', 'list');
  box.style.marginTop = '12px';
  ids.slice().sort((a, b) => (CC.games[b].end || 0) - (CC.games[a].end || 0)).forEach(gi => {
    const g = CC.games[gi];
    const it = el('div', 'it' + (g.url ? ' tap' : ''));
    const col = g.points === 1 ? 'var(--win)' : g.points === 0 ? 'var(--loss)' : 'var(--draw)';
    const A = CC.analysis.get(gi);
    it.innerHTML = `<span class="dot" style="background:${col}"></span>
      <span><b>${g.opponent || 'opponent'}</b> ${g.opElo ? `<span class="meta">${g.opElo}</span>` : ''}
        <br><span class="meta">${g.color === 'white' ? '□' : '■'} ${cap(g.bucket)} ·
        ${cap(g.endKind)}${g.date ? ' · ' + g.date.slice(5) : ''}</span></span>
      <span class="right">${A ? `${Math.round(A.plies.reduce((s, p) => s + p.accuracy, 0) / Math.max(1, A.plies.length))}%`
        : (g.myAcc != null ? `${g.myAcc}%` : '')}</span>`;
    if (g.url) it.onclick = () => window.open(g.url, '_blank', 'noopener');
    box.appendChild(it);
  });
  list.appendChild(box);
  v.appendChild(list);

  const foot = el('div', 'card flat');
  const other = el('button', 'btn tonal wide', 'Load another month');
  other.onclick = () => { CC.setup = true; render(); };
  foot.appendChild(other);
  v.appendChild(foot);

  v.appendChild(installCard());
  v.appendChild(dataCard());
}

/** Putting it on the home screen, in whatever way this browser allows. */
function installCard() {
  const c = el('div', 'card');
  if (isStandalone()) {
    c.innerHTML = `<div class="ctitle">Installed</div>
      <div class="sub">You are running it from your home screen. It opens without the browser,
        keeps your months on this device, and works with no signal — only loading a new month
        needs one.</div>`;
    return c;
  }
  c.innerHTML = `<div class="ctitle">Put it on your phone</div>
    <div class="sub">It runs as an app from your home screen: its own icon, no browser bars,
      and the months you have already loaded open offline.</div>`;
  if (INSTALL_PROMPT) {
    const b = el('button', 'btn pri wide');
    b.textContent = 'Install';
    b.style.marginTop = '14px';
    b.onclick = runInstall;
    c.appendChild(b);
  }
  const steps = el('ol', 'why');
  steps.style.marginTop = '12px';
  steps.innerHTML = addToPhoneSteps().map(x => `<li>${x}</li>`).join('');
  c.appendChild(steps);
  return c;
}

/** What is stored, where it goes, and a way to erase it. */
function dataCard() {
  const c = el('div', 'card');
  const months = storedMonths();
  const kb = months.reduce((a, m) => a + m.kb, 0);
  c.innerHTML = `<div class="ctitle">Your data</div>
    <div class="sub">Everything stays on this device. There is no account, no sign-in and no
      server of mine: your games, the engine's verdicts and your puzzle record live in this
      browser's own storage${kb ? ` — ${months.length} month${months.length === 1 ? '' : 's'},
      about ${kb < 1024 ? kb + ' KB' : (kb / 1024).toFixed(1) + ' MB'}` : ''}.
      <br><br>The app makes exactly one kind of request: fetching a month of games from the
      public API of ${months.some(m => m.source === 'lichess') && months.some(m => m.source === 'chesscom')
        ? 'Chess.com or Lichess' : sourceOf(CC.source).name}, which needs no password and returns
      only games that are already public. Stockfish runs inside this page. Nothing you do here is
      sent anywhere.</div>`;
  const row = el('div', 'wrapr');
  row.style.marginTop = '14px';
  const one = el('button', 'btn');
  one.textContent = 'Delete this month';
  one.onclick = async () => {
    const ok = await confirmDialog({
      title: `Delete ${monthLabel(CC.month)}?`,
      body: `It goes from this device only — the games themselves stay on
             ${sourceOf(CC.source).name}, and you can load the month again whenever you like.`,
      confirm: 'Delete' });
    if (!ok) return;
    forgetMonth(CC.source, CC.user, CC.month);
    CC.games = []; CC.analysis = new Map(); CC.book = {}; CC.solved = {};
    CC.setup = true; invalidateReport(); go('month');
  };
  const all = el('button', 'btn');
  all.textContent = 'Delete everything';
  all.onclick = async () => {
    const ok = await confirmDialog({
      title: 'Delete everything?',
      body: `Every month stored here, every engine verdict and your puzzle record. This cannot
             be undone, though nothing on Chess.com or Lichess is touched.`,
      confirm: 'Delete it all', danger: true });
    if (!ok) return;
    forgetEverything();
    go('month');
  };
  row.append(one, all);
  c.appendChild(row);
  return c;
}

/** The engine pass: what it will do, how far it has got, what it found. */
function engineCard(ids, R) {
  const card = el('div', 'card');
  const pending = ids.filter(gi => !CC.analysis.has(gi)).length;
  card.innerHTML = `<div class="ctitle">Stockfish</div>
    <div class="sub">Runs inside this page, on this device. It checks every move you played
      against its own choice, which is where accuracy, your mistake patterns and the puzzles
      come from.</div>`;

  if (CC.pausedAway && !CC.running) {
    card.appendChild(el('div', 'sub',
      '<b>Analysis stopped when you left the app.</b> Running the engine in the background ' +
      'would heat the phone and drain the battery for nothing, so it waits for you. ' +
      'Everything already analysed was kept — start it again and it carries on.'));
    card.lastChild.style.marginTop = '12px';
  }
  if (CC.running) {
    card.innerHTML += `<div class="prog" id="eprog"><i style="width:${
      100 * CC.ran / Math.max(1, CC.toRun)}%"></i></div>
      <div class="sub tight" id="eproglab">${CC.ran} of ${CC.toRun} games</div>`;
    const stop = el('button', 'btn tonal sm');
    stop.textContent = 'Stop';
    stop.style.marginTop = '10px';
    stop.onclick = () => { stopEngine(); CC.running = false; saveMonth(); render(); };
    card.appendChild(stop);
    return card;
  }

  if (!pending) {
    card.appendChild(el('div', 'sub', `All ${R.analysed} games analysed.`));
    card.lastChild.style.marginTop = '10px';
    return card;
  }

  const n = Math.min(pending, 20);
  const row = el('div', 'wrapr');
  row.style.marginTop = '12px';
  const mk = (label, count, pri) => {
    const b = el('button', 'btn' + (pri ? ' pri' : ''));
    b.textContent = label;
    b.onclick = () => runEngine(analysisPlan(ids, count));
    row.appendChild(b);
  };
  mk(`Analyse ${n} newest`, n, true);
  if (pending > 25) mk(`${Math.min(pending, 50)} newest`, Math.min(pending, 50));
  if (pending > 55) mk(`All ${pending}`, pending);
  card.appendChild(row);

  const deep = el('label', 'switch');
  deep.style.marginTop = '8px';
  deep.innerHTML = `<input type="checkbox" ${CC.nodes > 70000 ? 'checked' : ''}>
    <span class="track"></span>
    <span class="lbl">Deeper search — twice as slow, a little more reliable</span>`;
  deep.querySelector('input').onchange = e => { CC.nodes = e.target.checked ? 150000 : 70000; };
  card.appendChild(deep);
  const mins = x => x * 12 / 60 < 90 ? `${Math.max(1, Math.round(x * 12 / 60))} minutes`
    : `${(x * 12 / 3600).toFixed(1)} hours`;
  card.appendChild(el('div', 'sub', `About ${mins(n)} for ${n} games on a phone${
    pending > n ? `, and ${mins(pending)} for all ${pending}` : ''}. You can leave this screen;
    stopping keeps whatever finished. Twenty recent games of one speed is usually plenty — the
    chips at the top pick the speed.`));
  card.lastChild.style.marginTop = '8px';
  return card;
}

async function runEngine(plan) {
  if (!plan.length) return;
  CC.running = true; CC.ran = 0; CC.toRun = plan.length;
  render();
  setStatus(`Analysing ${plan.length} games…`);
  await analyseGames(plan, (done) => {
    CC.ran = done;
    const bar = $('#eprog i'), lab = $('#eproglab');
    if (bar) bar.style.width = `${100 * done / CC.toRun}%`;
    if (lab) lab.textContent = `${done} of ${CC.toRun} games`;
    setStatus(`Analysing — ${done} of ${CC.toRun} games done`);
  });
  CC.running = false;
  stopEngine();
  invalidateReport();
  saveMonth();
  setStatus('');
  render();
}

/* ------------------------------------------------------------------- setup */

function monthSetup(v) {
  const card = el('div', 'card');
  const src = sourceOf(CC.source);
  card.innerHTML = `<div class="ctitle">Pull in a month of games</div>
    <div class="sub">Your public games, from either site. Nothing to sign in to — just the
      username you play under.</div>`;

  const pick = el('div', 'segmented');
  pick.style.marginTop = '14px';
  pick.setAttribute('role', 'group');
  ['chesscom', 'lichess'].forEach(id => {
    const on = id === CC.source;
    const b = el('button', on ? 'on' : '');
    b.innerHTML = `<span class="tick">${icon('tick', 18)}</span><span>${SOURCES[id].name}</span>`;
    b.setAttribute('aria-pressed', String(on));
    b.onclick = () => { CC.source = id; render(); };
    pick.appendChild(b);
  });
  card.appendChild(pick);

  const form = el('div');
  form.style.marginTop = '14px';
  form.innerHTML = `
    <div class="field">
      <input id="u" autocapitalize="none" autocorrect="off" spellcheck="false"
        placeholder=" " value="${CC.user || ''}">
      <label for="u">${src.name} username</label>
    </div>
    <div style="height:14px"></div>
    <div class="field">
      <input id="m" type="month" max="${recentMonths(1)[0]}"
        placeholder=" " value="${CC.month || recentMonths(2)[1]}">
      <label for="m">Month</label>
    </div>
    <div class="sub tight" style="margin-top:8px">Any month you have played — the app keeps each
      one you load.</div>`;
  card.appendChild(form);

  const err = el('div', 'err');
  err.style.marginTop = '10px';
  err.hidden = true;

  const load = el('button', 'btn pri wide');
  load.textContent = 'Load month';
  load.style.marginTop = '14px';
  load.onclick = async () => {
    const user = $('#u').value.trim().toLowerCase();
    const month = ($('#m').value || '').slice(0, 7);
    if (!user) { err.hidden = false; err.textContent = 'Type the username first.'; return; }
    if (!/^\d{4}-\d{2}$/.test(month)) {
      err.hidden = false; err.textContent = 'Pick a month, as 2026-09.'; return;
    }
    err.hidden = true;
    if (navigator.onLine === false) {
      err.hidden = false;
      err.innerHTML = `<b>No connection.</b> Loading a new month needs one. Months already on
        this device open offline — they are listed below.`;
      return;
    }
    load.disabled = true; load.textContent = 'Loading…';
    setStatus(`Fetching ${monthLabel(month)}…`);
    try {
      if (await openSaved(CC.source, user, month)) return;
      const games = await fetchMonth(CC.source, user, month);
      if (!games.length) {
        throw new Error(`No games for ${user} on ${src.name} in ${monthLabel(month)}.`);
      }
      await adoptMonth(CC.source, user, month, games);
    } catch (e) {
      setStatus('');
      err.hidden = false;
      err.innerHTML = `${e.message || e} <br><span class="muted">If your network blocks the
        request, open <a href="${monthUrl(CC.source, user, month)}" target="_blank"
        rel="noopener">this link</a>, save the page, and use “Load from a file” below.</span>`;
      load.disabled = false; load.textContent = 'Load month';
    }
  };
  card.appendChild(load);
  card.appendChild(err);

  const file = el('button', 'btn text wide');
  file.textContent = 'Load from a file';
  file.style.marginTop = '10px';
  file.onclick = () => {
    const pick = $('#filePick');
    pick.onchange = async () => {
      const f = pick.files[0];
      pick.value = '';
      if (!f) return;
      const user = ($('#u').value.trim() || CC.user).toLowerCase();
      if (!user) { err.hidden = false; err.textContent = 'Type the username first — it says which side is you.'; return; }
      try {
        const games = parseMonthPayload(await f.text(), user);
        if (!games.length) throw new Error('No games for that username in this file.');
        err.hidden = true;
        const month = games[0].date ? games[0].date.slice(0, 7) : ($('#m').value || '').slice(0, 7);
        await adoptMonth(games[0].source || CC.source, user, month, games);
      } catch (e) {
        err.hidden = false; err.textContent = e.message || String(e);
      }
    };
    pick.click();
  };
  card.appendChild(file);
  v.appendChild(card);

  const saved = savedMonths();
  if (saved.length) {
    const s = el('div', 'card');
    s.innerHTML = `<div class="ctitle">On this device</div>
      <div class="sub tight">Already downloaded — these open offline.</div>`;
    const box = el('div', 'list');
    box.style.marginTop = '12px';
    saved.forEach(({ source, user, month }) => {
      const it = el('div', 'it tap');
      it.innerHTML = `<span class="dot" style="background:var(--accent)"></span>
        <span><b>${monthLabel(month)}</b><br><span class="meta">${user} ·
          ${sourceOf(source).name}</span></span>
        <span class="right">open</span>`;
      it.onclick = () => openSaved(source, user, month);
      box.appendChild(it);
    });
    s.appendChild(box);
    v.appendChild(s);
  }

  if (CC.games.length) {
    const back = el('button', 'btn text wide');
    back.textContent = 'Back to ' + monthLabel(CC.month);
    back.onclick = () => { CC.setup = false; render(); };
    v.appendChild(back);
  }
}

/* ----------------------------------------------------------------- insights */

function viewInsights(v) {
  const chips = speedChips();
  if (chips) v.appendChild(chips);
  const ids = scopeIds();
  const R = monthReport(ids);

  const head = el('div', 'card');
  head.innerHTML = `<div class="ctitle">What this month says</div>
    <div class="sub tight">Ordered by what it is costing you. Everything here is counted from
      your own games.</div>`;
  const list = el('div');
  list.style.marginTop = '14px';
  takeaways(R).slice(0, 7).forEach(t => {
    const d = el('div', 'take ' + (t.tone || 'info'));
    d.innerHTML = `<div class="t">${t.title}</div><div class="b">${t.body}</div>`;
    list.appendChild(d);
  });
  head.appendChild(list);
  v.appendChild(head);

  // Results
  const res = el('div', 'card');
  res.innerHTML = `<div class="ctitle">Results</div>`;
  res.appendChild(wdlBar(R.wins, R.draws, R.losses));
  const buckets = [...R.byBucket.entries()].sort((a, b) => b[1].n - a[1].n);
  res.appendChild(el('div', 'sub', 'Score by speed'));
  res.lastChild.style.marginTop = '18px';
  res.appendChild(barRows(buckets.map(([k, b]) => ({
    label: k, value: pct(b.p, b.n), text: `${pct(b.p, b.n)}% of ${b.n}`,
  })), { max: 100, unit: 'Share of the points available, and the games played' }));
  const colors = [['White', R.byColor.white], ['Black', R.byColor.black]].filter(([, c]) => c.n);
  res.appendChild(el('div', 'sub', 'Score by colour'));
  res.lastChild.style.marginTop = '18px';
  res.appendChild(barRows(colors.map(([k, c]) => ({
    label: k, value: pct(c.p, c.n), text: `${pct(c.p, c.n)}% of ${c.n}`,
  })), { max: 100, unit: 'Share of the points available, and the games played' }));
  if (R.expected) {
    res.appendChild(el('div', 'sub',
      `Against what your rating predicted you are ${R.expected.diff > 0 ? 'up' : 'down'}
       <b>${Math.abs(R.expected.diff)}</b> points over ${R.expected.n} rated games.`));
    res.lastChild.style.marginTop = '12px';
  }
  v.appendChild(res);

  // Endings
  const ends = [...R.ends.entries()].sort((a, b) => b[1] - a[1]);
  if (ends.length) {
    const e = el('div', 'card');
    e.innerHTML = `<div class="ctitle">How your games ended</div>
      <div class="sub tight">The quickest read on where points go.</div>`;
    e.appendChild(barRows(ends.slice(0, 7).map(([k, n]) => ({
      label: k, value: n, text: `${n}`, unit: 'Games',
      color: /lost|checkmated|you resigned|you abandoned/.test(k) ? 'var(--loss)'
        : /won|they resigned|checkmate$|they abandoned/.test(k) ? 'var(--win)' : 'var(--draw)',
    }))));
    v.appendChild(e);
  }

  // Material
  if (R.firstLosses.length) {
    const m = el('div', 'card');
    m.innerHTML = `<div class="ctitle">How you lose material</div>
      <div class="sub tight">The first move in each game after which you were two points of
        material down for good — ${R.firstLosses.length} games this month.</div>`;
    m.appendChild(barRows([...R.lossKinds.entries()].sort((a, b) => b[1] - a[1])
      .map(([k, n]) => ({ label: k, value: n, text: `${n}` })),
      { unit: 'Games it happened in' }));
    m.appendChild(el('div', 'sub', 'When it happens'));
    m.lastChild.style.marginTop = '18px';
    m.appendChild(barRows([...R.lossPhase.entries()].sort((a, b) => b[1] - a[1])
      .map(([k, n]) => ({ label: k, value: n, text: `${n}` })),
      { unit: 'Games it happened in' }));
    m.appendChild(tiles([
      { k: 'Reached +3', v: R.aheadGames, n: `${R.blownWins} not won` },
      { k: 'Fell to −3', v: R.behindGames, n: `${R.saves} saved` },
      { k: 'Lost on time', v: R.timeLosses, n: `${R.timeLossesAhead} while level or up` },
      { k: 'Time trouble', v: R.lowClock.n, n: `scored ${pct(R.lowClock.points, R.lowClock.n)}%` },
    ]));
    m.lastChild.style.marginTop = '14px';
    v.appendChild(m);
  }

  // Engine
  const E = R.engine;
  const eng = el('div', 'card');
  eng.innerHTML = `<div class="ctitle">Engine</div>`;
  if (!E) {
    eng.appendChild(el('div', 'sub', 'No games analysed yet. The Month tab starts the pass.'));
    const b = el('button', 'btn tonal wide');
    b.textContent = 'Go to the engine';
    b.style.marginTop = '12px';
    b.onclick = () => go('month');
    eng.appendChild(b);
  } else {
    eng.appendChild(el('div', 'sub',
      `${E.games} games, ${E.moves} of your moves checked by ${ENGINE_ID}.`));
    eng.appendChild(tiles([
      { k: 'Accuracy', v: `${E.accuracy}<small>%</small>`, n: 'per move' },
      { k: 'Lost per move', v: E.acpl, n: 'centipawns' },
      { k: 'Blunders', v: E.blundersPerGame, n: 'per game' },
      { k: 'Engine move', v: `${E.matched}<small>%</small>`, n: 'you matched it' },
    ]));
    eng.lastChild.style.marginTop = '12px';
    eng.appendChild(el('div', 'sub', 'Where the accuracy goes'));
    eng.lastChild.style.marginTop = '18px';
    eng.appendChild(barRows(E.phases.filter(p => p.acpl !== null)
      .map(p => ({ label: p.phase, value: p.acpl,
                   text: `${p.acpl} over ${p.moves} moves` })),
      { unit: 'Centipawns lost per move — a pawn is 100' }));
    if (E.motifs.length) {
      eng.appendChild(el('div', 'sub', 'What your mistakes were'));
      eng.lastChild.style.marginTop = '18px';
      eng.appendChild(barRows(E.motifs.slice(0, 6)
        .map(([m, n]) => ({ label: m, value: n, text: `${n}`, color: 'var(--loss)' })),
        { unit: 'Mistakes and blunders carrying this tag' }));
    }
    const b = el('button', 'btn tonal wide');
    b.textContent = 'Train these positions';
    b.style.marginTop = '14px';
    b.onclick = () => go('puzzles');
    eng.appendChild(b);
  }
  v.appendChild(eng);
}

/* ------------------------------------------------------------------ solving */

const SOLVE = {
  session: null,   // {title, items, i, phase, sel, targets, tried, step, score, kind}
};

function solveStart(title, items, kind) {
  SOLVE.session = { title, items, i: 0, phase: 'ask', sel: null, targets: [],
                    tried: null, step: 0, hints: 0, kind,
                    score: { right: 0, close: 0, wrong: 0 } };
  solvePrepare(items[0]);
  render();
}
const solveCur = () => SOLVE.session ? SOLVE.session.items[SOLVE.session.i] : null;

/**
 * A puzzle from a game carries the engine's choice but not the line behind it.
 * Ask for that as soon as the position opens, so the explanation is usually
 * waiting by the time a move has been played.
 */
function solvePrepare(p) {
  if (!p || (p.pv && p.pv.length)) return Promise.resolve(p);
  if (p._solving) return p._solving;
  p._solving = (async () => {
    const pool = await enginePool();
    const r = await pool.engines[0].analyse(p.fen, Math.max(CC.nodes, 100000), undefined, 10);
    p.cp = r.cp; p.best = r.best || p.best;
    p.bestSan = uciToSan(p.fen, p.best) || p.bestSan;
    p.pv = r.pv && r.pv.length ? r.pv : [p.best];
    if (solveCur() === p) render();
    return p;
  })();
  return p._solving;
}

function solveOpen() {
  const s = SOLVE.session;
  s.phase = 'ask'; s.sel = null; s.targets = []; s.tried = null; s.step = 0; s.hints = 0;
  solvePrepare(solveCur());
  render();
}
function solveNext() {
  const s = SOLVE.session;
  if (s.i + 1 >= s.items.length) { s.phase = 'done'; render(); return; }
  s.i++; solveOpen();
}

function recordSolve(p, verdict) {
  const k = puzzleKey(p);
  const rec = CC.solved[k] || { n: 0, right: 0, wrong: 0 };
  rec.n++;
  if (verdict === 'wrong') rec.wrong++; else rec.right++;
  rec.v = verdict;
  rec.last = new Date().toISOString().slice(0, 10);
  CC.solved[k] = rec;
  saveMonth();
}

async function solveTry(uci, san) {
  const s = SOLVE.session;
  const p = solveCur();
  if (!s || !p || s.phase !== 'ask') return;
  s.tried = { uci, san };
  s.sel = null; s.targets = [];
  if (!p.pv || !p.pv.length) { s.phase = 'checking'; render(); await solvePrepare(p); }
  let verdict;
  if (uci === p.best) verdict = 'right';
  else {
    s.phase = 'checking'; render();
    let R = bookGet(p.fen, uci);
    if (!R) {
      const pool = await enginePool();
      R = await pool.engines[0].analyse(p.fen, Math.max(CC.nodes, 100000), uci, 8);
      bookPut(p.fen, uci, R);
    }
    const drop = winPct(p.cp) - winPct(R.cp);
    verdict = drop <= 3 ? 'close' : 'wrong';
    s.tried.drop = +Math.max(0, drop).toFixed(1);
    s.tried.line = (R.pv || []).slice(1);
  }
  s.tried.verdict = verdict;
  s.score[verdict]++;
  recordSolve(p, verdict);
  s.phase = 'graded';
  render();
}

function solveClick(name) {
  const s = SOLVE.session, p = solveCur();
  if (!s || !p || s.phase !== 'ask') return;
  if (s.sel && s.targets.includes(name)) {
    let mv = null;
    try { mv = new Chess(p.fen).move({ from: s.sel, to: name, promotion: 'q' }); } catch (e) { mv = null; }
    if (mv) { solveTry(mv.from + mv.to + (mv.promotion || ''), mv.san); return; }
  }
  const t = legalTargets(p.fen, name);
  s.sel = t.length ? name : null;
  s.targets = t;
  render();
}

/** One position, asked and then explained. Shared by puzzles and openings. */
function solveView(v) {
  const s = SOLVE.session;
  const p = solveCur();

  const top = el('div', 'solvehead');
  const back = el('button', 'btn text sm');
  back.textContent = '← Back';
  back.onclick = () => { SOLVE.session = null; render(); };
  top.appendChild(back);
  top.appendChild(el('span', 'sub tight',
    `<b>${s.title}</b> · ${Math.min(s.i + 1, s.items.length)}/${s.items.length} ·
     ${s.score.right + s.score.close} found, ${s.score.wrong} missed`));
  v.appendChild(top);

  if (s.phase === 'done' || !p) {
    const d = el('div', 'card');
    d.innerHTML = `<div class="ctitle">Done</div>
      <div class="sub">${s.score.right} exact, ${s.score.close} good enough,
        ${s.score.wrong} missed. The ones you missed come back first next time.</div>`;
    const again = el('button', 'btn tonal wide');
    again.textContent = 'Go again';
    again.style.marginTop = '12px';
    again.onclick = () => solveStart(s.title, puzzleOrder(s.items), s.kind);
    d.appendChild(again);
    v.appendChild(d);
    return;
  }

  const wrap = el('div', 'solvewrap');
  const col = el('div', 'col');          // everything that is words, not board
  v.appendChild(wrap);
  const graded = s.phase === 'graded';
  const flip = p.fen.split(' ')[1] === 'b';
  const ex = graded && p.pv && p.pv.length ? explainMove(p.fen, p.best, p.pv, { cp: p.cp }) : null;

  let showFen = p.fen, last = null, caption = '';
  if (graded && ex) {
    const steps = [{ fen: p.fen }, { fen: ex.afterFen, san: ex.san, from: ex.from, to: ex.to },
      ...ex.line.map(x => ({ fen: x.afterFen, san: x.san, note: x.note, from: x.from, to: x.to }))];
    const i = clamp(s.step, 0, steps.length - 1);
    s.step = i;
    showFen = steps[i].fen;
    last = steps[i].from ? { from: steps[i].from, to: steps[i].to } : null;
    caption = i === 0 ? 'the position as it stood'
      : `after ${steps[i].san}${steps[i].note ? ' — ' + steps[i].note : ''}`;
  } else if (p.replyUci) {
    last = { from: p.replyUci.slice(0, 2), to: p.replyUci.slice(2, 4) };
  }

  const card = el('div', 'card');
  wrap.append(card, col);
  card.appendChild(board(showFen, { flip, sel: s.sel, targets: s.targets, last,
    onSquare: graded ? null : solveClick }));
  card.appendChild(el('div', 'cap', graded ? caption
    : `<b>${sideToMove(p.fen)} to play</b>${p.move ? ` · move ${p.move}` : ''}${
        p.clock != null ? ` · ${Math.round(p.clock)}s left` : ''}`));

  const row = el('div', 'wrapr');
  row.style.marginTop = '12px';
  if (!graded) {
    const hint = el('button', 'btn text sm');
    hint.textContent = s.hints ? 'Another hint' : 'Hint';
    hint.onclick = () => { s.hints++; render(); };
    const show = el('button', 'btn text sm');
    show.textContent = 'Show me';
    show.onclick = () => {
      s.tried = { gave: true, verdict: 'wrong' };
      s.score.wrong++; recordSolve(p, 'wrong');
      s.phase = 'graded'; render();
    };
    const skip = el('button', 'btn text sm');
    skip.textContent = 'Skip';
    skip.onclick = solveNext;
    row.append(hint, show, skip);
  } else {
    const prev = el('button', 'btn text sm'); prev.textContent = '◀';
    prev.onclick = () => { s.step = Math.max(0, s.step - 1); render(); };
    const next = el('button', 'btn text sm'); next.textContent = '▶';
    next.onclick = () => { s.step++; render(); };
    const nx = el('button', 'btn sm pri');
    nx.textContent = s.i + 1 >= s.items.length ? 'Finish' : 'Next';
    nx.onclick = solveNext;
    row.append(prev, next, nx);
    if (p.url) {
      const a = el('button', 'btn text sm');
      a.textContent = 'The game →';
      a.onclick = () => window.open(p.url, '_blank', 'noopener');
      row.appendChild(a);
    }
  }
  card.appendChild(row);

  if (!graded && s.hints) {
    const f = moveFacts(p.fen, p.best);
    const bits = [];
    if (f) bits.push(`It is a <b>${PIECE_NAME[f.piece]}</b> move.`);
    if (f && s.hints >= 2) bits.push(`Look at the piece on <b>${f.from}</b>.`);
    if (s.hints >= 3 && f && f.facts[0]) bits.push(`What it does: ${f.facts[0].text}.`);
    card.appendChild(el('div', 'sub', bits.join(' ') || 'No hint for this one.'));
    card.lastChild.style.marginTop = '12px';
  }
  if (!graded) {
    const q = el('div', 'card');
    q.innerHTML = `<div class="ctitle">${p.prompt ? p.prompt.title : 'Find the move'}</div>
      <div class="sub">${p.prompt ? p.prompt.body
        : `This is your position from ${p.opening || 'one of your games'}${p.date ? `, ${p.date}` : ''}.
           You went wrong here — the move you played cost ${p.lost}% of the win probability.
           Tap a piece, then its square.`}
        ${s.phase === 'checking' ? '<br><b>Checking your move…</b>' : ''}</div>`;
    col.appendChild(q);
    return;
  }

  // ---- the verdict
  const t = s.tried || {};
  const tone = t.verdict === 'right' ? 'var(--win)' : t.verdict === 'close' ? 'var(--amber)' : 'var(--loss)';
  const head = el('div', 'card');
  head.style.borderLeft = `3px solid ${tone}`;
  head.innerHTML = `<div class="verdict" style="color:${tone}">${
    t.gave ? 'Here it is' : t.verdict === 'right' ? 'That is the move'
      : t.verdict === 'close' ? 'Good enough' : 'Not this time'}</div>
    <div class="sub tight">${
      t.gave ? `The engine plays <b>${ex ? ex.san : p.bestSan || '—'}</b>.`
      : t.verdict === 'right' ? `<b>${t.san}</b> is exactly what the engine plays.`
      : t.verdict === 'close' ? `<b>${t.san}</b> gives up only ${t.drop}% — fine. The engine's
          first choice is <b>${ex ? ex.san : p.bestSan || '—'}</b>.`
      : `<b>${t.san}</b> gives up ${t.drop}% of the win probability. The move is
         <b>${ex ? ex.san : p.bestSan || '—'}</b>.`}</div>`;
  col.appendChild(head);
  // On a short screen in one column the answer lands below the board; bring it
  // up rather than making the reader hunt for it.
  if (window.innerHeight < 720 && window.innerWidth < 840) {
    requestAnimationFrame(() => head.scrollIntoView({ behavior: 'smooth', block: 'center' }));
  }

  if (ex) {
    const w = el('div', 'card');
    const ideas = openingIdeas(p.fen, p.best);
    const why = [...new Set([...ex.why, ...ideas])].slice(0, 5);
    w.innerHTML = `<div class="ctitle">Why ${ex.san}</div>
      <div class="sub">${ex.headline}.</div>
      <ul class="why">${why.map(x => `<li>${x}</li>`).join('')}</ul>
      ${ex.win !== null ? `<div class="sub" style="margin-top:10px"><b>What it accomplishes:</b>
        ${ex.mate ? 'it finishes the game; ' : ''}${
        Math.abs(ex.materialSwing) >= 90 ? `${ex.materialSwing > 0 ? 'wins' : 'invests'}
          ${(Math.abs(ex.materialSwing) / 100).toFixed(1)} pawns by the end of the line; ` : ''}
        it leaves you at ${Math.round(ex.win)}% expected score.</div>` : ''}`;
    if (ex.line.length) {
      const lv = el('div', 'line');
      const html = [`<span class="mvx${s.step === 1 ? ' on' : ''}" data-i="1">${ex.san}</span>`];
      ex.line.forEach((x, i) => html.push(
        `<span class="mvx${s.step === i + 2 ? ' on' : ''}" data-i="${i + 2}">${x.san}</span>` +
        (x.note ? ` <span class="muted">(${x.note})</span>` : '')));
      lv.innerHTML = `<span class="muted">the line: </span>` + html.join(' ');
      lv.querySelectorAll('.mvx').forEach(n => n.onclick = () => { s.step = +n.dataset.i; render(); });
      w.appendChild(lv);
      w.appendChild(el('div', 'sub', 'Tap a move to put it on the board, or step with ◀ ▶.'));
      w.lastChild.style.marginTop = '8px';
    }
    col.appendChild(w);
  }

  if (p.after) col.appendChild(p.after());
  else if (p.played) {
    const m = explainMistake(p.fen, p.playedUci || p.played, p.refutation, p.lost);
    const g = el('div', 'card');
    g.innerHTML = `<div class="ctitle">In the game you played ${p.played}</div>
      <div class="sub">${p.cls === 'blunder' ? 'A blunder' : 'A mistake'} worth ${p.lost}% of the
        win probability${p.clock != null ? `, with ${Math.round(p.clock)}s left` : ''}.
        ${m ? m.headline + '.' : ''} ${p.motifs && p.motifs.length ? `Tagged: ${p.motifs.join(', ')}.` : ''}</div>
      ${m && m.line.length ? `<div class="line"><span class="muted">it went: </span>${p.played} ${
        m.line.map(x => `${x.san}${x.note ? ` <span class="muted">(${x.note})</span>` : ''}`).join(' ')}</div>` : ''}`;
    col.appendChild(g);
  }
}

/* ------------------------------------------------------------------ puzzles */

function viewPuzzles(v) {
  if (SOLVE.session) { solveView(v); return; }
  const ids = scopeIds();
  if (!ids.some(gi => CC.analysis.has(gi))) {
    const c = el('div', 'card');
    c.innerHTML = `<div class="ctitle">Puzzles come from your own games</div>
      <div class="sub">Every puzzle here is a position you actually had on the board, set up
        at the moment you went wrong. Run the Stockfish pass on the Month tab and they appear.</div>`;
    const b = el('button', 'btn tonal wide');
    b.textContent = 'Go to the engine';
    b.style.marginTop = '12px';
    b.onclick = () => go('month');
    c.appendChild(b);
    v.appendChild(c);
    return;
  }
  const sets = puzzleSets(ids);
  const head = el('div', 'card');
  const all = puzzlePositions(ids);
  const chips = speedChips();
  if (chips) v.insertBefore(chips, v.firstChild);
  const solved = all.filter(p => { const st = puzzleStat(p); return st && st.v !== 'wrong'; }).length;
  head.innerHTML = `<div class="ctitle">Your positions</div>
    <div class="sub">${all.length} mistakes from ${ids.filter(gi => CC.analysis.has(gi)).length} analysed games. You play the
      move you think is right, Stockfish checks it, and then it explains what yours missed.</div>`;
  head.appendChild(tiles([
    { k: 'Puzzles', v: all.length, n: 'this month' },
    { k: 'Solved', v: solved, n: 'at least once' },
    { k: 'Sets', v: sets.length, n: 'to pick from' },
    { k: 'Hardest', v: all.length ? `${Math.max(...all.map(p => p.lost))}%` : '—', n: 'worst single move' },
  ]));
  v.appendChild(head);

  sets.forEach(set => {
    const c = el('div', 'card');
    const done = set.positions.filter(p => { const st = puzzleStat(p); return st && st.v !== 'wrong'; }).length;
    c.innerHTML = `<div class="ctitle">${set.title}</div>
      <div class="sub tight">${set.blurb}</div>
      <div class="prog"><i style="width:${100 * done / Math.max(1, set.positions.length)}%"></i></div>
      <div class="sub tight">${set.positions.length} positions · ${done} solved</div>`;
    const b = el('button', 'btn pri wide');
    b.textContent = done ? 'Continue' : 'Start';
    b.style.marginTop = '12px';
    b.onclick = () => solveStart(set.title, puzzleOrder(set.positions), 'puzzle');
    c.appendChild(b);
    v.appendChild(c);
  });
}

/* ----------------------------------------------------------------- openings */

let openColor = 'white';

function viewOpenings(v) {
  if (SOLVE.session) { solveView(v); return; }
  const chips = speedChips();
  if (chips) v.appendChild(chips);
  const ids = scopeIds();

  const table = openingTable(ids);
  const t = el('div', 'card');
  t.innerHTML = `<div class="ctitle">What you played</div>
    <div class="sub tight">Every opening you had at least two games in this month, worst first
      by points dropped against what your rating predicted.</div>`;
  const tw = el('div', 'tw');
  tw.style.marginTop = '12px';
  tw.innerHTML = `<table><thead><tr><th>Opening</th><th class="r">Games</th>
    <th class="r">Score</th><th class="r">Vs. rating</th></tr></thead><tbody>
    ${table.slice(0, 12).map(r => `<tr>
      <td>${r.color === 'white' ? '□' : '■'} ${r.name}
        ${r.firstError ? `<br><span class="meta muted">first mistake ~move ${r.firstError}</span>` : ''}</td>
      <td class="r">${r.games}</td><td class="r">${r.score}%</td>
      <td class="r" style="color:${(r.lost || 0) > 0 ? 'var(--loss)' : 'var(--muted)'}">
        ${r.lost === null ? '—' : (r.lost > 0 ? '−' : '+') + Math.abs(r.lost)}</td></tr>`).join('')}
    </tbody></table>`;
  t.appendChild(tw);
  if (!table.length) t.appendChild(el('div', 'empty', 'Not enough repeated openings this month.'));
  v.appendChild(t);

  // The engine check
  const tree = openingTree(ids, openColor);
  const F = openingFindings(tree);
  const pending = openingJobs(tree).filter(j => !j.only).length;

  const c = el('div', 'card');
  c.innerHTML = `<div class="ctitle">Opening check</div>
    <div class="sub">Stockfish looks at the lines you actually reached as
      ${openColor === 'white' ? 'White' : 'Black'} — every position you hit at least
      ${tree.minG} times this month — and finds two things: replies of theirs that are real
      mistakes, and moves of yours that give something away.</div>`;
  const toggle = el('div', 'segmented');
  toggle.style.marginTop = '14px';
  toggle.setAttribute('role', 'group');
  ['white', 'black'].forEach(col => {
    const on = col === openColor;
    const b = el('button', on ? 'on' : '');
    b.innerHTML = `<span class="tick">${icon('tick', 18)}</span><span>${
      col === 'white' ? 'As White' : 'As Black'}</span>`;
    b.setAttribute('aria-pressed', String(on));
    b.onclick = () => { if (!CC.running) { openColor = col; render(); } };
    toggle.appendChild(b);
  });
  c.appendChild(toggle);

  if (!tree.nodes.length) {
    c.appendChild(el('div', 'empty', `Not enough games as ${openColor} this month.`));
    v.appendChild(c);
    return;
  }

  if (CC.running) {
    c.innerHTML += `<div class="prog" id="oprog"><i style="width:${
      100 * CC.ran / Math.max(1, CC.toRun)}%"></i></div>
      <div class="sub tight" id="oproglab">${CC.ran} of ${CC.toRun} positions</div>`;
    const stop = el('button', 'btn tonal sm');
    stop.textContent = 'Stop';
    stop.style.marginTop = '10px';
    stop.onclick = () => { stopEngine(); CC.running = false; saveMonth(); render(); };
    c.appendChild(stop);
    v.appendChild(c);
    return;
  }
  if (pending) {
    const b = el('button', 'btn pri wide');
    b.textContent = F.checked ? `Check ${pending} new positions` : `Check ${tree.nodes.length} positions`;
    b.style.marginTop = '12px';
    b.onclick = async () => {
      CC.running = true; CC.ran = 0; CC.toRun = pending;
      render();
      setStatus('Checking your openings…');
      await checkOpenings(tree, (done, total) => {
        CC.ran = done; CC.toRun = total;
        const bar = $('#oprog i'), lab = $('#oproglab');
        if (bar) bar.style.width = `${100 * done / total}%`;
        if (lab) lab.textContent = `${done} of ${total} positions`;
      });
      CC.running = false; stopEngine(); saveMonth(); setStatus(''); render();
    };
    c.appendChild(b);
    const omins = Math.max(1, Math.round(pending * 1.6 / 60));
    c.appendChild(el('div', 'sub', `About ${omins} minute${omins === 1 ? '' : 's'}.
      The answers are kept with the month, so this runs once.`));
    c.lastChild.style.marginTop = '8px';
  }
  v.appendChild(c);

  if (!F.checked) return;

  const drillAll = F.punish.concat(F.fix);
  if (drillAll.length) {
    const d = el('div', 'card flat');
    const b = el('button', 'btn pri wide');
    b.textContent = `Drill all ${drillAll.length} opening positions`;
    b.onclick = () => solveStart('Opening drills', drillAll.map(openingItem), 'opening');
    d.appendChild(b);
    v.appendChild(d);
  }

  openingCards(v, 'Punish these', 'Replies your opponents played that are real mistakes. The ' +
    'board shows the position after their move — you are to play.', F.punish, x =>
    `<b>${lineText(x.sans)}</b><br>they play <span style="color:var(--loss)">${x.reply}</span> ·
     ${x.games} game${x.games === 1 ? '' : 's'} · costs them ${(x.cost / 100).toFixed(1)} pawns
     ${x.found !== null ? `<br><span class="meta">you punished it ${x.found}% of the time</span>` : ''}`);

  openingCards(v, 'Your own moves to change', 'Where the move you keep playing gives something ' +
    'away. Find the better one.', F.fix, x =>
    `<b>${lineText(x.sans)}</b><br>you play <span style="color:var(--loss)">${x.played}</span> ·
     ${x.games} of ${x.total} · gives up ${x.drop}%
     <br><span class="meta">you score ${x.score}% with it</span>`);
}

function openingCards(v, title, blurb, list, fmt) {
  const c = el('div', 'card');
  c.innerHTML = `<div class="ctitle">${title}</div><div class="sub tight">${blurb}</div>`;
  if (!list.length) {
    c.appendChild(el('div', 'empty', 'Nothing here this month.'));
    v.appendChild(c);
    return;
  }
  const box = el('div', 'list');
  box.style.marginTop = '12px';
  list.slice(0, 8).forEach(x => {
    const it = el('div', 'it tap');
    const st = CC.solved[x.fen];
    it.innerHTML = `<span class="dot" style="background:${
      x.kind === 'punish' ? 'var(--win)' : x.kind === 'trap' ? 'var(--loss)' : 'var(--amber)'}"></span>
      <span>${fmt(x)}</span>
      <span class="right">${st ? (st.v === 'wrong' ? 'missed' : 'solved') : 'drill'}</span>`;
    it.onclick = () => solveStart(title, [x, ...list.filter(y => y !== x)].map(openingItem), 'opening');
    box.appendChild(it);
  });
  c.appendChild(box);
  v.appendChild(c);
}

/** One finding as a solvable item, with its own prompt and its own aftermath. */
function openingItem(x) {
  const item = {
    ...x,
    prompt: x.kind === 'punish'
      ? { title: `They played ${x.reply}`,
          body: `${x.games} of your opponents played this here this month, and it is a mistake.
                 Find the move that makes them pay.` }
      : { title: x.kind === 'trap' ? 'Careful — this one loses' : 'Your usual move is not the best',
          body: `You reach this position often (${x.total} games this month) and usually play
                 ${x.played}. Find the better move.` },
    lost: x.drop || x.theirDrop,
  };
  item.after = () => {
    const c = el('div', 'card');
    if (x.kind === 'punish') {
      const m = explainMistake(x.parentFen, x.replyUci, [x.best, ...(x.pv || []).slice(1)], x.theirDrop);
      c.innerHTML = `<div class="ctitle">What ${x.reply} gets wrong</div>
        <div class="sub">${m ? m.headline + '. ' : ''}It costs them about
          ${(x.cost / 100).toFixed(1)} pawns${x.theirBest ? ` — <b>${x.theirBest}</b> was their move` : ''}.
          In your games: ${x.games} time${x.games === 1 ? '' : 's'}, you scored ${x.score}%${
          x.found !== null ? `, and you found ${x.bestSan} in ${x.found}% of them${
            x.youPlay && x.youPlay !== x.bestSan ? ` — usually you play ${x.youPlay}` : ''}` : ''}.</div>`;
    } else {
      const m = explainMistake(x.fen, x.playedUci, x.refutation, x.drop);
      c.innerHTML = `<div class="ctitle">What your usual ${x.played} runs into</div>
        <div class="sub">${m ? m.headline + '. ' : ''}You play it in ${x.games} of ${x.total}
          games here and score ${x.score}%; each time it gives up ${x.drop}% of the win probability.</div>
        ${m && m.line.length ? `<div class="line"><span class="muted">they answer: </span>${
          m.line.map(y => `${y.san}${y.note ? ` <span class="muted">(${y.note})</span>` : ''}`).join(' ')}</div>` : ''}`;
    }
    return c;
  };
  return item;
}
