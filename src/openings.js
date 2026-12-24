/* ============================================================================
   The Chess Companion — opening help

   What you played this month, how it scored, and — once Stockfish has looked
   at the tree — the two things worth knowing about any opening you actually
   play: where your own habitual move gives something away, and which of your
   opponents' replies are mistakes you can punish.
   ========================================================================== */

const bookKey = (fen, only) =>
  fen.split(' ').slice(0, 4).join(' ') + (only ? '|' + only : '');
const bookGet = (fen, only) => CC.book[bookKey(fen, only)] || null;
const bookPut = (fen, only, r) => {
  CC.book[bookKey(fen, only)] = { cp: r.cp, best: r.best, pv: (r.pv || []).slice(0, 8) };
};

function sanToUci(fen, san) {
  try { const b = new Chess(fen); const m = b.move(san);
    return m ? m.from + m.to + (m.promotion || '') : null; } catch (e) { return null; }
}
function uciToSan(fen, uci) {
  if (!uci) return null;
  try { const b = new Chess(fen);
    const m = b.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' });
    return m ? m.san : null; } catch (e) { return null; }
}
const lineText = sans => sans.map((s, i) => (i % 2 === 0 ? `${i / 2 + 1}.` : '') + s).join(' ');

/**
 * The tree your month actually reaches with one colour.
 *
 * Positions rather than move orders: two paths that arrive at the same place
 * are one node, so a line played four ways still counts as four games.
 */
function openingTree(ids, color, maxPly = 16, maxNodes = 120) {
  const mine = ids.filter(gi => CC.games[gi].color === color);
  const minG = Math.max(2, Math.round(mine.length * 0.025));
  const myTurn = color === 'white' ? 'w' : 'b';
  const nodes = [], byKey = new Map();

  // Walk every game once, collecting positions and the move played from each.
  const seen = new Map();   // key -> {fen, sans, kids: Map(san -> {games, points}), games}
  for (const gi of mine) {
    const g = CC.games[gi];
    const b = new Chess();
    const path = [];
    for (let i = 0; i < Math.min(maxPly, g.sans.length); i++) {
      const fen = b.fen(), key = bookKey(fen);
      let node = seen.get(key);
      if (!node) { node = { fen, sans: path.slice(), kids: new Map(), games: 0 }; seen.set(key, node); }
      node.games++;
      const san = g.sans[i];
      const kid = node.kids.get(san) || { san, games: 0, points: 0 };
      kid.games++; kid.points += g.points;
      node.kids.set(san, kid);
      let mv = null;
      try { mv = b.move(san); } catch (e) { mv = null; }
      if (!mv) break;
      path.push(mv.san);
    }
  }

  for (const node of [...seen.values()].sort((a, b) => b.games - a.games)) {
    if (node.games < minG || nodes.length >= maxNodes) continue;
    const kids = [...node.kids.values()].sort((a, b) => b.games - a.games)
      .map(k => ({ ...k, score: pct(k.points, k.games) }));
    const turn = node.fen.split(' ')[1];
    const rec = { fen: node.fen, sans: node.sans, games: node.games,
                  mine: turn === myTurn, kids: kids.filter(k => k.games >= minG), all: kids };
    nodes.push(rec); byKey.set(bookKey(node.fen), rec);
  }
  return { color, minG, games: mine.length, nodes, byKey };
}

/** Positions in the tree the engine has not seen yet. */
function openingJobs(tree) {
  const jobs = [];
  for (const n of tree.nodes) if (!bookGet(n.fen)) jobs.push({ fen: n.fen });
  for (const n of tree.nodes) {
    if (!n.mine || !n.all.length) continue;
    const E = bookGet(n.fen);
    const u = sanToUci(n.fen, n.all[0].san);
    if (E && u && E.best !== u && !bookGet(n.fen, u)) jobs.push({ fen: n.fen, only: u });
  }
  return jobs;
}

/** One engine pass over the tree; results are cached with the month. */
async function checkOpenings(tree, onProgress) {
  ENGINE_POOL.cancel = false;
  const pool = await enginePool();
  const nodes = Math.max(CC.nodes, 120000);     // openings deserve a deeper look
  const run = async list => {
    let cursor = 0, done = 0;
    await Promise.all(pool.engines.map(async eng => {
      while (!ENGINE_POOL.cancel) {
        const k = cursor++;
        if (k >= list.length) break;
        const j = list[k];
        const r = await eng.analyse(j.fen, nodes, j.only, 8);
        if (ENGINE_POOL.cancel) return;
        bookPut(j.fen, j.only, r);
        done++;
        if (onProgress) onProgress(done, list.length);
      }
    }));
  };
  await run(openingJobs(tree).filter(j => !j.only));
  if (!ENGINE_POOL.cancel) await run(openingJobs(tree).filter(j => j.only));
}

/**
 * Two lists: replies of theirs that lose something real, and moves of yours
 * that do. Both are measured the same way — the engine's verdict before the
 * move against its verdict after it.
 */
function openingFindings(tree) {
  const punish = [], fix = [];
  let checked = 0;
  for (const n of tree.nodes) {
    const E = bookGet(n.fen);
    if (!E) continue;
    checked++;
    if (n.mine) {
      const top = n.all[0];
      if (!top) continue;
      const u = sanToUci(n.fen, top.san);
      const P = u === E.best ? E : bookGet(n.fen, u);
      if (!P || !u) continue;
      const drop = winPct(E.cp) - winPct(P.cp);
      if (drop >= 6 && E.cp - P.cp >= 40) {
        fix.push({ kind: drop >= 15 ? 'trap' : 'fix', fen: n.fen, sans: n.sans,
          best: E.best, bestSan: uciToSan(n.fen, E.best), cp: E.cp, pv: E.pv,
          played: top.san, playedUci: u, refutation: (P.pv || []).slice(1),
          games: top.games, total: n.games, score: top.score,
          drop: +drop.toFixed(1), weight: top.games * drop });
      }
    } else {
      for (const k of n.kids) {
        let childFen = null;
        try { const b = new Chess(n.fen); childFen = b.move(k.san) ? b.fen() : null; } catch (e) { childFen = null; }
        if (!childFen) continue;
        const C = bookGet(childFen);
        if (!C) continue;
        const u = sanToUci(n.fen, k.san);
        const cost = u === E.best ? 0 : E.cp + C.cp;
        const theirDrop = winPct(E.cp) - winPct(-C.cp);
        if (cost < 70 || theirDrop < 7 || C.cp < 50) continue;
        const child = tree.byKey.get(bookKey(childFen));
        const bestSan = uciToSan(childFen, C.best);
        const mineHere = child ? child.all : [];
        const total = mineHere.reduce((a, r) => a + r.games, 0);
        const found = mineHere.find(r => r.san === bestSan);
        punish.push({ kind: 'punish', fen: childFen, parentFen: n.fen,
          sans: n.sans.concat(k.san), reply: k.san, replyUci: u,
          best: C.best, bestSan, cp: C.cp, pv: C.pv,
          theirBest: uciToSan(n.fen, E.best), cost: Math.min(cost, 1500),
          games: k.games, total: n.games, score: k.score,
          theirDrop: +theirDrop.toFixed(1),
          found: total ? Math.round(100 * (found ? found.games : 0) / total) : null,
          youPlay: mineHere[0] ? mineHere[0].san : null,
          weight: k.games * theirDrop });
      }
    }
  }
  for (const x of punish) if (x.found !== null) x.weight *= 1 - 0.7 * x.found / 100;
  punish.sort((a, b) => b.weight - a.weight);
  const pk = new Set(punish.map(x => bookKey(x.fen)));
  const fixes = fix.filter(f => !pk.has(bookKey(f.fen))).sort((a, b) => b.weight - a.weight);
  return { punish, fix: fixes, checked, positions: tree.nodes.length };
}

/** Your openings this month, worst first by points dropped against rating. */
function openingTable(ids) {
  const by = new Map();
  for (const gi of ids) {
    const g = CC.games[gi];
    const key = g.family + '|' + g.color;
    const r = by.get(key) || { name: g.family, color: g.color, n: 0, p: 0, exp: 0, expN: 0,
                               first: null, lines: new Map(), ids: [] };
    r.n++; r.p += g.points; r.ids.push(gi);
    const e = expected(g.myElo, g.opElo);
    if (e !== null) { r.exp += e; r.expN++; }
    r.lines.set(g.opening, (r.lines.get(g.opening) || 0) + 1);
    const A = CC.analysis.get(gi);
    if (A) {
      const fe = A.plies.find(p => p.cls === 'mistake' || p.cls === 'blunder');
      if (fe) { r.firstErrors = r.firstErrors || []; r.firstErrors.push(fe.move); }
    }
    by.set(key, r);
  }
  return [...by.values()].map(r => {
    const fe = (r.firstErrors || []).slice().sort((a, b) => a - b);
    return {
      name: r.name, color: r.color, games: r.n, score: pct(r.p, r.n),
      lost: r.expN ? +(r.exp - r.p).toFixed(1) : null,
      line: [...r.lines.entries()].sort((a, b) => b[1] - a[1])[0][0],
      firstError: fe.length ? fe[Math.floor(fe.length / 2)] : null,
      ids: r.ids,
    };
  }).filter(r => r.games >= 2).sort((a, b) => (b.lost ?? -99) - (a.lost ?? -99));
}

/* --------------------------------------------------------------- plain ideas */

/**
 * Opening ideas a move carries, read off the board: development, the centre,
 * castling, a fianchetto, squares taken from their pieces, a strike at their
 * pawns. Engine lines explain tactics; these explain the quiet moves, which is
 * most of an opening.
 */
function openingIdeas(fen, uci) {
  const out = [];
  let b;
  try { b = new Chess(fen); } catch (e) { return out; }
  const me = b.turn(), foe = me === 'w' ? 'b' : 'w';
  let mv;
  try { mv = b.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || 'q' }); }
  catch (e) { return out; }
  if (!mv) return out;
  const home = me === 'w' ? '1' : '8';
  const CENTRE = ['d4', 'e4', 'd5', 'e5'];

  if (mv.flags.includes('k') || mv.flags.includes('q')) {
    out.push('castles — the king is tucked away and a rook joins the game');
    return out;
  }
  if ((mv.piece === 'n' || mv.piece === 'b') && mv.from[1] === home) {
    out.push(`develops the ${PIECE_NAME[mv.piece]} off the back rank`);
  }
  if (mv.piece === 'b' && ['g2', 'b2', 'g7', 'b7'].includes(mv.to)) {
    out.push('fianchettoes the bishop onto the long diagonal');
  }
  // A capture is explained by what it wins; the positional notes would be noise.
  if (mv.captured) return out.slice(0, 3);
  if (CENTRE.includes(mv.to) && mv.piece === 'p') out.push(`puts a pawn in the centre on ${mv.to}`);
  else if (mv.piece !== 'k') {
    // Central squares the moved piece now bears on.
    const hits = CENTRE.filter(sq => {
      try {
        const t = new Chess(b.fen());
        return t.attackers ? t.attackers(sq, me).includes(mv.to) : false;
      } catch (e) { return false; }
    });
    if (hits.length >= 2 && mv.piece !== 'p') out.push(`bears down on the centre (${hits.join(', ')})`);
  }
  if (mv.piece === 'p') {
    // A pawn that now attacks one of theirs is a break; one that covers a
    // square their piece wanted takes that square away.
    const dir = me === 'w' ? 1 : -1;
    const file = mv.to.charCodeAt(0), rank = +mv.to[1] + dir;
    for (const df of [-1, 1]) {
      const f = file + df;
      if (f < 97 || f > 104 || rank < 1 || rank > 8) continue;
      const sq = String.fromCharCode(f) + rank;
      const p = b.get(sq);
      if (p && p.color === foe && p.type === 'p') out.push(`strikes at their pawn on ${sq}`);
      else if (!p) {
        let wanted = false;
        try {
          const t = new Chess(fen);
          // Only their pieces, and only if they could have gone there last move.
          const f2 = t.fen().split(' '); f2[1] = foe; f2[3] = '-';
          const tt = new Chess(f2.join(' '));
          wanted = tt.moves({ verbose: true }).some(m => m.to === sq && m.piece !== 'p' && m.piece !== 'k');
        } catch (e) { wanted = false; }
        if (wanted) out.push(`takes ${sq} away from their pieces`);
      }
    }
  }
  if (mv.piece === 'q' && +(fen.split(' ')[5]) <= 6 && !mv.captured) {
    out.push('an early queen move — worth it only because of what it attacks');
  }
  return out.slice(0, 3);
}
