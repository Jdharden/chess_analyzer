/* ============================================================================
   The Chess Companion — data

   One month of games from Chess.com or Lichess, parsed into the one shape the
   rest of the app works with, and kept in local storage so the month opens
   instantly the next time and works with no network at all.

   The two services answer differently — Chess.com sends JSON with a sentence
   describing how each game ended, Lichess sends NDJSON with a status code and
   the PGN inside it — so each gets its own reader, and everything downstream
   sees the same record.
   ========================================================================== */

const CC = {
  source: 'chesscom',       // 'chesscom' | 'lichess'
  user: '',                 // the username on that service, lower case
  month: '',                // 'YYYY-MM'
  games: [],                // parsed games, newest last
  analysis: new Map(),      // index into games -> engine record
  book: {},                 // position -> engine verdict, for the opening check
  solved: {},               // puzzle key -> {n, right, wrong, last, v}
  screen: 'month',
  speed: '',                // '' = every speed, else bullet/blitz/rapid/daily
  status: '',               // a line under the header while something runs
  nodes: 70000,             // engine budget per search; the Deeper switch doubles it
  loading: false,
  showAllGames: false,      // the games list starts at fifty rows on a phone
  pausedAway: false,        // an engine run was stopped because the app left view
};

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const el = (t, c, h) => { const n = document.createElement(t);
  if (c) n.className = c; if (h !== undefined) n.innerHTML = h; return n; };
const pct = (a, b) => b ? Math.round(1000 * a / b) / 10 : 0;
const fmtInt = n => (n || 0).toLocaleString();
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

const SOURCES = {
  chesscom: { id: 'chesscom', name: 'Chess.com', host: 'api.chess.com',
              placeholder: 'isolatedpush' },
  lichess:  { id: 'lichess',  name: 'Lichess',   host: 'lichess.org',
              placeholder: 'corridormate' },
};
const sourceOf = id => SOURCES[id] || SOURCES.chesscom;

/* ------------------------------------------------------------------ parsing */

/** Walk movetext once, pulling SAN tokens and the clock comment after each. */
function parseMoveText(mt) {
  const sans = [], clocks = [];
  let i = 0, depth = 0;
  const n = mt.length;
  while (i < n) {
    const c = mt[i];
    if (c === '{') {
      const end = mt.indexOf('}', i);
      const body = mt.slice(i + 1, end < 0 ? n : end);
      const cm = /\[%clk\s+(\d+):(\d+):([\d.]+)\]/.exec(body);
      if (cm && sans.length) {
        clocks[sans.length - 1] = (+cm[1]) * 3600 + (+cm[2]) * 60 + parseFloat(cm[3]);
      }
      i = end < 0 ? n : end + 1; continue;
    }
    if (c === '(') { depth++; i++; continue; }
    if (c === ')') { depth--; i++; continue; }
    if (depth > 0) { i++; continue; }
    if (c === ';') { const e = mt.indexOf('\n', i); i = e < 0 ? n : e + 1; continue; }
    if (c === '$') { while (i < n && /\S/.test(mt[i])) i++; continue; }
    if (/\s/.test(c)) { i++; continue; }
    let j = i;
    while (j < n && !/[\s{}();]/.test(mt[j])) j++;
    if (j === i) { i++; continue; }      // a stray delimiter: never stand still
    const tok = mt.slice(i, j);
    i = j;
    if (!tok) continue;
    if (/^\d+\.*$/.test(tok)) continue;
    if (['1-0', '0-1', '*', '1/2-1/2', '½-½'].includes(tok)) continue;
    if (/^[a-hKQRBNOo][^\s]*$/.test(tok)) sans.push(tok.replace(/[?!]+$/, ''));
  }
  return { sans, clocks };
}

function pgnHeaders(pgn) {
  const h = {};
  const re = /\[(\w+)\s+"([^"]*)"\]/g;
  let m;
  while ((m = re.exec(pgn))) h[m[1]] = m[2];
  return h;
}

/**
 * The movetext, which is whatever follows the header block.
 *
 * Not "everything after the last ]" — a clock comment ends in one, so that
 * rule hands back a fragment starting mid-comment.
 */
function moveTextOf(pgn) {
  const blank = pgn.search(/\r?\n\s*\r?\n/);
  if (blank >= 0) {
    const after = pgn.slice(blank).replace(/^\s+/, '');
    if (!/^\[\w+\s+"/.test(after)) return after;
  }
  return pgn.replace(/^\s*\[\w+\s+"[^"]*"\]\s*$/gm, '');
}

function tcBucket(tc) {
  if (!tc || tc === '-') return 'unknown';
  if (tc.indexOf('/') >= 0) return 'daily';
  const p = tc.split('+');
  const base = parseInt(p[0], 10);
  if (!isFinite(base)) return 'unknown';
  const est = base + 40 * (p.length > 1 ? parseInt(p[1], 10) || 0 : 0);
  return est < 179 ? 'bullet' : est < 479 ? 'blitz' : est < 1499 ? 'rapid' : 'classical';
}

const FAMILY_STOPS = new Set(['defense', 'defence', 'attack', 'opening', 'gambit',
  'game', 'system', 'reversed']);

function openingName(h) {
  let v = h.ECOUrl || h.ECOURL || h.Opening || '';
  if (/^https?:/.test(v)) {
    const m = /\/openings\/([^/?#]+)/.exec(v);
    v = m ? m[1].replace(/-/g, ' ') : '';
  }
  if (!v) return h.ECO || 'Unknown';
  return v.replace(/\s+\d+\S*(\s+\S+)?$/, '').trim() || (h.ECO || 'Unknown');
}

function openingFamily(name) {
  const out = [];
  for (const w of name.split(/\s+/)) {
    if (/\d/.test(w) || w.startsWith('.')) break;
    out.push(w);
    if (FAMILY_STOPS.has(w.toLowerCase().replace(/,$/, ''))) break;
  }
  if (!out.length) return name;
  const last = out[out.length - 1].toLowerCase().replace(/,$/, '');
  return (FAMILY_STOPS.has(last) ? out : out.slice(0, 2)).join(' ');
}

/**
 * Lichess states the ending as a status code, which is more reliable than any
 * sentence: it distinguishes a flag fall from a resignation, and an abandoned
 * game from a timeout claim.
 */
function endKindFromStatus(status, iWon, drawn) {
  switch (status) {
    case 'mate': return iWon ? 'checkmate' : 'checkmated';
    case 'resign': return iWon ? 'they resigned' : 'you resigned';
    case 'outoftime': return iWon ? 'won on time' : 'lost on time';
    case 'timeout': return iWon ? 'they abandoned' : 'you abandoned';
    case 'stalemate': return 'stalemate';
    case 'cheat': return iWon ? 'they were banned' : 'you were banned';
    case 'draw': return drawn ? 'agreed draw' : 'draw';
    default: return drawn ? 'draw' : 'other';
  }
}

/**
 * The same, read out of a plain PGN file. Lichess writes only "Normal" or
 * "Time forfeit", so a decisive game is a checkmate when the last move says so
 * and a resignation otherwise.
 */
function endKindFromPgn(term, sans, iWon, drawn) {
  const last = sans.length ? sans[sans.length - 1] : '';
  if (/time forfeit/i.test(term || '')) return iWon ? 'won on time' : 'lost on time';
  if (/abandoned/i.test(term || '')) return iWon ? 'they abandoned' : 'you abandoned';
  if (drawn) return last.includes('=') ? 'draw' : 'draw';
  if (last.includes('#')) return iWon ? 'checkmate' : 'checkmated';
  return iWon ? 'they resigned' : 'you resigned';
}

/** How the game ended, in one word, from the player's point of view. */
function endKind(term, iWon) {
  const t = (term || '').toLowerCase();
  if (t.includes('time vs insufficient')) return 'timeout-draw';
  if (t.includes('on time')) return iWon ? 'won on time' : 'lost on time';
  if (t.includes('checkmate')) return iWon ? 'checkmate' : 'checkmated';
  if (t.includes('resignation')) return iWon ? 'they resigned' : 'you resigned';
  if (t.includes('abandon')) return iWon ? 'they abandoned' : 'you abandoned';
  if (t.includes('stalemate')) return 'stalemate';
  if (t.includes('repetition')) return 'repetition';
  if (t.includes('insufficient')) return 'insufficient material';
  if (t.includes('agreement')) return 'agreed draw';
  if (t.includes('50-move') || t.includes('50 move')) return '50-move rule';
  return 'other';
}

/**
 * One API game record into ours. Everything the app needs is derived here, so
 * nothing downstream has to know what Chess.com's JSON looks like.
 */
function buildGame(raw, userLower) {
  const pgn = raw.pgn || '';
  if (!pgn) return null;
  const h = pgnHeaders(pgn);
  const mt = moveTextOf(pgn);
  const { sans, clocks } = parseMoveText(mt);
  if (!sans.length) return null;
  const white = (h.White || (raw.white && raw.white.username) || '').toLowerCase();
  const black = (h.Black || (raw.black && raw.black.username) || '').toLowerCase();
  let color = white === userLower ? 'white' : black === userLower ? 'black' : null;
  if (!color) return null;
  const result = h.Result || '1/2-1/2';
  const points = result === '1/2-1/2' ? 0.5
    : (result === '1-0') === (color === 'white') ? 1 : 0;
  const tc = h.TimeControl || raw.time_control || '';
  const acc = raw.accuracies || null;
  const name = openingName(h);
  return {
    source: 'chesscom',
    url: h.Link || raw.url || '',
    sans, clocks,
    color, result, points,
    tc, bucket: raw.time_class || tcBucket(tc),
    date: (h.UTCDate || h.Date || '').replace(/\./g, '-'),
    time: h.UTCTime || '',
    end: raw.end_time || 0,
    eco: h.ECO || '',
    opening: name, family: openingFamily(name),
    myElo: +(color === 'white' ? h.WhiteElo : h.BlackElo) || null,
    opElo: +(color === 'white' ? h.BlackElo : h.WhiteElo) || null,
    opponent: color === 'white' ? (h.Black || '') : (h.White || ''),
    term: h.Termination || '',
    // Chess.com writes a sentence; Lichess writes "Normal" or "Time forfeit",
    // which says nothing on its own, so that case is read from the moves.
    endKind: /normal|time forfeit|^$/i.test(h.Termination || '')
      ? endKindFromPgn(h.Termination, sans, points === 1, result === '1/2-1/2')
      : endKind(h.Termination, points === 1),
    rated: raw.rated !== false,
    myAcc: acc ? (color === 'white' ? acc.white : acc.black) : null,
    opAcc: acc ? (color === 'white' ? acc.black : acc.white) : null,
  };
}

/**
 * One Lichess NDJSON entry into our record. The PGN inside it carries the moves
 * and the clocks; the fields around it carry everything the PGN leaves vague.
 */
function buildGameLichess(raw, userLower) {
  if (raw.variant && raw.variant !== 'standard') return null;      // not our rules
  if (['aborted', 'noStart'].includes(raw.status)) return null;    // never played
  const pgn = raw.pgn || '';
  const h = pgn ? pgnHeaders(pgn) : {};
  const { sans, clocks } = pgn ? parseMoveText(moveTextOf(pgn))
    : { sans: (raw.moves || '').split(' ').filter(Boolean), clocks: [] };
  if (!sans.length) return null;

  const pl = raw.players || {};
  const nameOf = side => ((pl[side] && pl[side].user && pl[side].user.name) || '').toLowerCase();
  const color = nameOf('white') === userLower ? 'white'
    : nameOf('black') === userLower ? 'black' : null;
  if (!color) return null;

  const drawn = !raw.winner;
  const points = drawn ? 0.5 : raw.winner === color ? 1 : 0;
  const me = pl[color] || {}, them = pl[color === 'white' ? 'black' : 'white'] || {};
  const clock = raw.clock || {};
  const tc = clock.initial !== undefined
    ? `${clock.initial}+${clock.increment || 0}`
    : (h.TimeControl || '-');
  const name = (raw.opening && raw.opening.name) || h.Opening || h.ECO || 'Unknown';
  const started = raw.createdAt ? new Date(raw.createdAt) : null;

  return {
    source: 'lichess',
    url: raw.id ? `https://lichess.org/${raw.id}` : (h.Site || ''),
    sans, clocks,
    color, result: drawn ? '1/2-1/2' : raw.winner === 'white' ? '1-0' : '0-1', points,
    tc, bucket: raw.speed === 'ultraBullet' ? 'bullet' : (raw.speed || tcBucket(tc)),
    date: started ? started.toISOString().slice(0, 10) : (h.UTCDate || '').replace(/\./g, '-'),
    time: started ? started.toISOString().slice(11, 19) : (h.UTCTime || ''),
    end: Math.round((raw.lastMoveAt || raw.createdAt || 0) / 1000),
    eco: (raw.opening && raw.opening.eco) || h.ECO || '',
    opening: name, family: openingFamily(name),
    myElo: me.rating || null, opElo: them.rating || null,
    opponent: (them.user && them.user.name) || (them.aiLevel ? `Stockfish level ${them.aiLevel}` : ''),
    term: raw.status || '',
    endKind: endKindFromStatus(raw.status, points === 1, drawn),
    rated: raw.rated !== false,
    myAcc: null, opAcc: null,
  };
}

/** Parse either an API answer or a plain PGN file of several games. */
function parseMonthPayload(text, userLower) {
  const out = [];
  const trimmed = text.trim();
  if (trimmed.startsWith('{')) {
    // Either Chess.com's one big object, or Lichess's one object per line.
    let data = null;
    try { data = JSON.parse(trimmed); } catch (e) { data = null; }
    if (data && Array.isArray(data.games)) {
      for (const raw of data.games) {
        const g = buildGame(raw, userLower);
        if (g) out.push(g);
      }
    } else {
      for (const line of trimmed.split('\n')) {
        if (!line.trim()) continue;
        let entry = null;
        try { entry = JSON.parse(line); } catch (e) { continue; }
        const g = buildGameLichess(entry, userLower);
        if (g) out.push(g);
      }
    }
  } else {
    // A PGN export: split on the blank line before each new tag pair.
    const blocks = trimmed.split(/\n\s*\n(?=\[Event )/);
    for (const b of blocks) {
      const g = buildGame({ pgn: b }, userLower);
      if (!g) continue;
      if (/lichess\.org/i.test(b)) g.source = 'lichess';
      out.push(g);
    }
  }
  out.sort((a, b) => (a.end || 0) - (b.end || 0));
  return out;
}

/* ------------------------------------------------------------------ network */

/** The first millisecond of a month, and the first of the one after it. */
function monthBounds(month) {
  const [y, m] = month.split('-').map(Number);
  return [Date.UTC(y, m - 1, 1), Date.UTC(m === 12 ? y + 1 : y, m === 12 ? 0 : m, 1)];
}

/** Where a month of games comes from, per service. */
function monthUrl(source, user, month) {
  const u = encodeURIComponent(user);
  if (source === 'lichess') {
    const [since, until] = monthBounds(month);
    return `https://lichess.org/api/games/user/${u}?since=${since}&until=${until}` +
           '&pgnInJson=true&clocks=true&opening=true&sort=dateAsc';
  }
  const [y, m] = month.split('-');
  return `https://api.chess.com/pub/player/${u}/games/${y}/${m}`;
}

/**
 * Fetch one month. Neither API needs a key, and both allow browser requests;
 * when something blocks it — a captive network, an offline phone — the error
 * is handed back so the screen can offer the file route instead.
 *
 * Lichess streams one JSON object per line rather than one array, which is why
 * the answer is read as text and split before it is parsed.
 */
async function fetchMonth(source, user, month) {
  const src = sourceOf(source);
  const lichess = src.id === 'lichess';
  const res = await fetch(monthUrl(src.id, user, month), {
    headers: { Accept: lichess ? 'application/x-ndjson' : 'application/json' },
  });
  if (res.status === 404) throw new Error(`No player called "${user}" on ${src.name}.`);
  if (res.status === 429) {
    throw new Error(`${src.name} is asking for a pause — wait a minute and try again.`);
  }
  if (!res.ok) throw new Error(`${src.name} answered ${res.status}.`);

  const games = [];
  if (lichess) {
    for (const line of (await res.text()).split('\n')) {
      if (!line.trim()) continue;
      let entry = null;
      try { entry = JSON.parse(line); } catch (e) { continue; }
      const g = buildGameLichess(entry, user.toLowerCase());
      if (g) games.push(g);
    }
  } else {
    const data = await res.json();
    for (const raw of data.games || []) {
      const g = buildGame(raw, user.toLowerCase());
      if (g) games.push(g);
    }
  }
  return games.sort((a, b) => (a.end || 0) - (b.end || 0));
}

/* ------------------------------------------------------------------ storage */

/* Keys name the service as well as the player: the same person can be
   isolatedpush on one site and corridormate on the other, and both months have
   to be able to sit on the device at once. Months saved before Lichess existed
   here used a key without a service, and are still read as Chess.com. */
const storeKey = (source, user, month) => `cc:v2:${source}:${user}:${month}`;
const legacyKey = (user, month) => `cc:v1:${user}:${month}`;

/** Games and engine work, small enough to keep: moves as a string, no PGN. */
function saveMonth() {
  if (!CC.user || !CC.month) return;
  const payload = {
    v: 2, saved: Date.now(), source: CC.source, user: CC.user, month: CC.month,
    games: CC.games.map(g => ({ ...g, sans: g.sans.join(' ') })),
    analysis: [...CC.analysis.entries()],
    book: CC.book, solved: CC.solved,
  };
  try {
    localStorage.setItem(storeKey(CC.source, CC.user, CC.month), JSON.stringify(payload));
    return true;
  } catch (e) {
    // Out of quota: drop the engine lines, which are the bulk of it, and retry
    // once so at least the games and the puzzle record survive.
    try {
      payload.book = {};
      payload.analysis = payload.analysis.map(([gi, a]) =>
        [gi, { ...a, plies: a.plies.map(p => ({ ...p, refutation: [] })) }]);
      localStorage.setItem(storeKey(CC.source, CC.user, CC.month), JSON.stringify(payload));
      return true;
    } catch (e2) { return false; }
  }
}

function loadMonth(source, user, month) {
  let raw;
  try {
    raw = localStorage.getItem(storeKey(source, user, month));
    if (!raw && source === 'chesscom') raw = localStorage.getItem(legacyKey(user, month));
  } catch (e) { return false; }
  if (!raw) return false;
  let p;
  try { p = JSON.parse(raw); } catch (e) { return false; }
  CC.source = p.source || source || 'chesscom';
  CC.user = p.user; CC.month = p.month;
  CC.games = (p.games || []).map(g => ({ ...g, sans: (g.sans || '').split(' ').filter(Boolean) }));
  CC.analysis = new Map((p.analysis || []).map(([gi, a]) => [+gi, a]));
  CC.book = p.book || {};
  CC.solved = p.solved || {};
  return CC.games.length > 0;
}

/** Months already on this device, newest first. */
function savedMonths() {
  const out = [];
  const seen = new Set();
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i) || '';
      let m = /^cc:v2:([^:]+):([^:]+):(\d{4}-\d{2})$/.exec(k);
      if (m) { out.push({ source: m[1], user: m[2], month: m[3] }); seen.add(m[2] + ':' + m[3]); continue; }
      m = /^cc:v1:([^:]+):(\d{4}-\d{2})$/.exec(k);
      if (m) out.push({ source: 'chesscom', user: m[1], month: m[2], legacy: true });
    }
  } catch (e) { /* storage unavailable */ }
  // A month saved under both the old and the new key is one month.
  return out.filter(x => !(x.legacy && seen.has(x.user + ':' + x.month)))
    .sort((a, b) => b.month.localeCompare(a.month));
}

function forgetMonth(source, user, month) {
  try {
    localStorage.removeItem(storeKey(source, user, month));
    if (source === 'chesscom') localStorage.removeItem(legacyKey(user, month));
  } catch (e) {}
}

/* -------------------------------------------------------------------- dates */

const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July',
  'August', 'September', 'October', 'November', 'December'];
const monthLabel = m => {
  const [y, mm] = m.split('-');
  return `${MONTH_NAMES[+mm - 1]} ${y}`;
};
function recentMonths(n = 12) {
  const out = [];
  const d = new Date();
  for (let i = 0; i < n; i++) {
    out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`);
    d.setMonth(d.getMonth() - 1);
  }
  return out;
}
