/* ============================================================================
   Board Sense — analysis: centipawn loss, move classification, motif taxonomy,
   pawn structures. Ported from the Python pipeline.
   ========================================================================== */

const VAL = { p:100, n:320, b:330, r:500, q:900, k:20000 };
const FILES = 'abcdefgh';

const winPct = cp => 50 + 50 * (2 / (1 + Math.exp(-0.00368208 * cp)) - 1);
const accuracyFromDrop = d => Math.max(0, Math.min(100,
  103.1668 * Math.exp(-0.04354 * Math.max(0, d)) - 3.1669));

function classify(drop, cpl) {
  if (drop >= 30) return 'blunder';
  if (drop >= 15) return 'mistake';
  if (drop >= 7.5) return 'inaccuracy';
  return cpl <= 10 ? 'best' : 'ok';
}

/* --------------------------------------------------------- static exchange */

function leastValuableAttacker(c, sq, color) {
  let best = null, bv = 1e9;
  for (const from of c.attackers(sq, color)) {
    const p = c.get(from);
    if (!p) continue;
    if (VAL[p.type] < bv) { bv = VAL[p.type]; best = from; }
  }
  return best;
}

/** Play out the capture sequence on `sq`, cheapest attacker first. */
function see(fen, sq, side) {
  let c;
  try { c = new Chess(fen); } catch (e) { return 0; }
  const target = c.get(sq);
  if (!target) return 0;
  const gain = [VAL[target.type]];
  let turn = side;
  for (let i = 0; i < 32; i++) {
    const from = leastValuableAttacker(c, sq, turn);
    if (!from) break;
    const mover = c.get(from);
    const victim = c.get(sq);
    if (!mover || !victim) break;
    c.remove(from);
    c.remove(sq);
    c.put({ type: mover.type, color: mover.color }, sq);
    // gain[d] is what the *next* side would win by taking this piece back.
    gain.push(VAL[mover.type] - gain[gain.length - 1]);
    turn = turn === 'w' ? 'b' : 'w';
  }
  // Nobody can take: there is no exchange to evaluate.
  if (gain.length === 1) return 0;
  // The final entry is a recapture by a side that has just been shown to have
  // no attacker left. Counting it credits one capture too many — which reads a
  // defended piece as free, and is what an earlier version of this function
  // did. Checked against a brute-force walk of every capture sequence.
  gain.pop();
  for (let i = gain.length - 2; i >= 0; i--) {
    gain[i] = -Math.max(-gain[i], gain[i + 1]);
  }
  return gain[0];
}

/** Squares of `victim` pieces attacked from `sq`, worth taking. */
function targetsFrom(fen, sq, victimColor) {
  let c; try { c = new Chess(fen); } catch (e) { return []; }
  const attacker = c.get(sq);
  if (!attacker) return [];
  const out = [];
  for (const f of FILES) for (let r = 1; r <= 8; r++) {
    const s = f + r;
    if (s === sq) continue;
    const p = c.get(s);
    if (!p || p.color !== victimColor) continue;
    if (!c.attackers(sq, attacker.color).length && false) continue;
    // does the piece standing on `sq` attack `s`?
    if (!c.attackers(s, attacker.color).includes(sq)) continue;
    if (p.type === 'k' || (VAL[p.type] >= 300 && see(fen, s, attacker.color) > 0)) {
      out.push(s);
    }
  }
  return out;
}

/** Absolute pins: pieces whose removal exposes their own king. */
function pinnedCount(fen, color) {
  let c; try { c = new Chess(fen); } catch (e) { return 0; }
  let king = null;
  const mine = [];
  for (const f of FILES) for (let r = 1; r <= 8; r++) {
    const s = f + r, p = c.get(s);
    if (!p || p.color !== color) continue;
    if (p.type === 'k') king = s; else mine.push([s, p]);
  }
  if (!king) return 0;
  const foe = color === 'w' ? 'b' : 'w';
  if (c.attackers(king, foe).length) return 0;  // already in check, not a pin
  let n = 0;
  for (const [s, p] of mine) {
    c.remove(s);
    if (c.attackers(king, foe).length) n++;
    c.put({ type: p.type, color: p.color }, s);
  }
  return n;
}

function kingPressure(fen, color) {
  let c; try { c = new Chess(fen); } catch (e) { return 0; }
  let king = null;
  for (const f of FILES) for (let r = 1; r <= 8; r++) {
    const p = c.get(f + r);
    if (p && p.color === color && p.type === 'k') king = f + r;
  }
  if (!king) return 0;
  const fi = FILES.indexOf(king[0]), ri = +king[1];
  const foe = color === 'w' ? 'b' : 'w';
  let n = 0;
  for (let df = -1; df <= 1; df++) for (let dr = -1; dr <= 1; dr++) {
    const f = fi + df, r = ri + dr;
    if (f < 0 || f > 7 || r < 1 || r > 8) continue;
    n += c.attackers(FILES[f] + r, foe).length;
  }
  return n;
}

/* ------------------------------------------------------- pawn structures */

function pawnMap(fen) {
  let c; try { c = new Chess(fen); } catch (e) { return [[], []]; }
  const w = [], b = [];
  for (const row of c.board()) for (const p of row) {
    if (!p || p.type !== 'p') continue;
    const f = FILES.indexOf(p.square[0]), r = +p.square[1];
    (p.color === 'w' ? w : b).push([f, r]);
  }
  return [w, b];
}
const filesOf = sqs => { const m = new Map();
  for (const [f, r] of sqs) { if (!m.has(f)) m.set(f, []); m.get(f).push(r); } return m; };
const isolatedFiles = sqs => { const m = filesOf(sqs);
  return [...m.keys()].filter(f => !m.has(f - 1) && !m.has(f + 1)); };
const doubledFiles = sqs => [...filesOf(sqs)].filter(([, rs]) => rs.length > 1).map(([f]) => f);
const hasSq = (sqs, name) => sqs.some(([f, r]) =>
  f === FILES.indexOf(name[0]) && r === +name[1]);
const noFile = (sqs, letter) => !sqs.some(([f]) => f === FILES.indexOf(letter));
const mirror = n => n[0] + (9 - +n[1]);

function centreType(w, b) {
  const D = 3, E = 4;
  const wc = w.filter(([f]) => f === D || f === E);
  const bc = b.filter(([f]) => f === D || f === E);
  if (!wc.length && !bc.length) return 'open';
  const locked = wc.some(([f, r]) => bc.some(([g, s]) => g === f && s === r + 1));
  const chains = wc.filter(([f, r]) =>
    bc.some(([g, s]) => (g === f + 1 || g === f - 1) && s === r + 1)).length;
  if (locked && chains) return 'closed';
  if (locked) return 'fixed';
  if (wc.length + bc.length <= 1) return 'semi-open';
  return 'dynamic';
}

function namedStructures(fen, whitePov) {
  const [w, b] = pawnMap(fen);
  const mine = whitePov ? w : b, theirs = whitePov ? b : w;
  const mineHas = (...s) => whitePov ? s.every(x => hasSq(w, x))
                                     : s.every(x => hasSq(b, mirror(x)));
  const theirsHas = (...s) => whitePov ? s.every(x => hasSq(b, mirror(x)))
                                       : s.every(x => hasSq(w, x));
  const mineNoFile = f => noFile(mine, f), theirsNoFile = f => noFile(theirs, f);
  const tags = [];
  const D = 3;
  if (isolatedFiles(mine).includes(D) && theirsNoFile('d')) tags.push('IQP (mine)');
  if (isolatedFiles(theirs).includes(D) && mineNoFile('d')) tags.push('IQP (theirs)');
  if (mineHas('c4', 'd4') && mineNoFile('b') && mineNoFile('e')) tags.push('Hanging pawns (mine)');
  if (theirsHas('c4', 'd4') && theirsNoFile('b') && theirsNoFile('e')) tags.push('Hanging pawns (theirs)');
  if (mineHas('c3', 'd4') && theirsHas('c6', 'd5', 'e6')) tags.push("Carlsbad (I'm White side)");
  if (theirsHas('c3', 'd4') && mineHas('c6', 'd5', 'e6')) tags.push("Carlsbad (I'm Black side)");
  if (mineHas('d4', 'e5') && theirsHas('d5', 'e6')) tags.push('Advance chain (my space)');
  if (theirsHas('d4', 'e5') && mineHas('d5', 'e6')) tags.push('Advance chain (their space)');
  if (mineHas('d5', 'e4') && theirsHas('d6', 'e5')) tags.push('KID centre (my space)');
  if (theirsHas('d5', 'e4') && mineHas('d6', 'e5')) tags.push('KID centre (their space)');
  if (mineHas('d5', 'e4') && theirsHas('d6', 'c5')) tags.push('Benoni (my space)');
  if (theirsHas('d5', 'e4') && mineHas('d6', 'c5')) tags.push('Benoni (their space)');
  if (mineHas('c4', 'e4') && theirsNoFile('c') && theirsHas('d6')) tags.push('Maroczy bind (mine)');
  if (theirsHas('c4', 'e4') && mineNoFile('c') && mineHas('d6')) tags.push('Maroczy bind (against me)');
  if (theirsNoFile('c') && mineNoFile('d') && mineHas('e4') && theirsHas('d6'))
    tags.push("Sicilian structure (I'm White side)");
  if (mineNoFile('c') && theirsNoFile('d') && theirsHas('e4') && mineHas('d6'))
    tags.push("Sicilian structure (I'm Black side)");
  if (mineHas('c3', 'd4', 'e3', 'f4')) tags.push('Stonewall (mine)');
  if (theirsHas('c3', 'd4', 'e3', 'f4')) tags.push('Stonewall (theirs)');
  if (mineHas('c6', 'd5', 'e6')) tags.push('Slav triangle (mine)');
  if (theirsHas('c6', 'd5', 'e6')) tags.push('Slav triangle (theirs)');
  if (!tags.length) tags.push(centreType(w, b) + ' centre');
  return tags;
}

/** Centre-file pawn skeleton from the player's side — the recurring shape. */
function reducedSkeleton(fen, whitePov) {
  const [w, b] = pawnMap(fen);
  const keep = new Set([2, 3, 4, 5]);
  const fmt = (sqs, flip) => sqs.filter(([f]) => keep.has(f))
    .map(([f, r]) => FILES[f] + (flip ? 9 - r : r)).sort().join(',');
  const mine = whitePov ? w : b, theirs = whitePov ? b : w;
  return `me:${fmt(mine, !whitePov)}|opp:${fmt(theirs, !whitePov)}`;
}

function phaseOf(fen) {
  let c; try { c = new Chess(fen); } catch (e) { return 'middlegame'; }
  let npm = 0, moveNo = +(fen.split(' ')[5] || 1);
  for (const row of c.board()) for (const p of row) {
    if (p && 'nbrq'.includes(p.type)) npm += { n:3, b:3, r:5, q:9 }[p.type];
  }
  if (npm >= 54 && moveNo <= 12) return 'opening';
  if (npm <= 20) return 'endgame';
  return 'middlegame';
}

/* ------------------------------------------------------------ error motifs */

const TACTICAL = new Set(['hung piece','allowed a fork','allowed a pin/skewer',
  'missed a tactic','missed free material','missed mate','back rank','lost a pawn',
  'bad trade','loses material to a follow-up']);

function materialDiff(c, color) {
  let m = 0;
  for (const row of c.board()) for (const p of row) {
    if (p && p.type !== 'k') m += (p.color === color ? 1 : -1) * VAL[p.type];
  }
  return m;
}

function tagMistake(fen, uciOrSan, bestUci, refutation, cpl, spent, clock) {
  let before;
  try { before = new Chess(fen); } catch (e) { return { tags: ['unparsed'] }; }
  const me = before.turn();
  const foe = me === 'w' ? 'b' : 'w';
  const tags = new Set();

  let played = null;
  try { played = before.move(uciOrSan); } catch (e) { played = null; }
  if (!played) {
    try { played = before.move({ from: uciOrSan.slice(0,2), to: uciOrSan.slice(2,4),
                                promotion: uciOrSan[4] || undefined }); } catch (e) {}
  }
  if (!played) return { tags: ['unparsed'] };
  const afterFen = before.fen();          // `before` has the move applied now
  const ph = phaseOf(fen);

  let bestSan = null;
  if (bestUci) {
    try { const probe = new Chess(fen);
      const bm = probe.move({ from: bestUci.slice(0,2), to: bestUci.slice(2,4),
                              promotion: bestUci[4] || undefined });
      if (bm) bestSan = bm.san;
    } catch (e) {}
  }

  const pinsBefore = pinnedCount(fen, me);
  const pressBefore = kingPressure(fen, me);

  // ---- what the opponent gets to do next -------------------------------
  const ref = (refutation && refutation[0]) || null;
  if (ref) {
    let post;
    try { post = new Chess(afterFen); } catch (e) { post = null; }
    let rm = null;
    if (post) {
      try { rm = post.move({ from: ref.slice(0,2), to: ref.slice(2,4),
                             promotion: ref[4] || undefined }); } catch (e) { rm = null; }
    }
    if (rm) {
      const swing = rm.captured ? see(afterFen, rm.to, foe) : 0;
      if (rm.captured && swing >= 200) tags.add('hung piece');
      else if (rm.captured && swing >= 100) tags.add('lost a pawn');

      const postFen = post.fen();
      const forks = targetsFrom(postFen, rm.to, me);
      if (forks.length >= 2) tags.add('allowed a fork');
      else if (forks.length === 1) {
        let c2; try { c2 = new Chess(postFen); } catch (e) { c2 = null; }
        if (c2 && c2.get(forks[0]) && c2.get(forks[0]).type === 'k') tags.add('allowed a fork');
      }
      if (pinnedCount(postFen, me) > pinsBefore) tags.add('allowed a pin/skewer');
      if (post.isCheck() && kingPressure(postFen, me) > pressBefore + 1) tags.add('king safety');
      if (cpl >= 300 && post.isCheckmate()) {
        let c3; try { c3 = new Chess(postFen); } catch (e) { c3 = null; }
        if (c3) for (const row of c3.board()) for (const p of row) {
          if (p && p.color === me && p.type === 'k' &&
              (p.square[1] === '1' || p.square[1] === '8')) tags.add('back rank');
        }
      }
      if (played.captured && rm.captured && rm.to === played.to && swing >= 100) {
        tags.add('bad trade');
      }
      // material lost over the whole refutation line, not just its first move
      let c4; try { c4 = new Chess(afterFen); } catch (e) { c4 = null; }
      if (c4) {
        const start = materialDiff(c4, me);
        for (const u of refutation.slice(0, 4)) {
          let ok = null;
          try { ok = c4.move({ from: u.slice(0,2), to: u.slice(2,4),
                               promotion: u[4] || undefined }); } catch (e) { ok = null; }
          if (!ok) break;
        }
        if (start - materialDiff(c4, me) >= 200 && !tags.size) {
          tags.add('loses material to a follow-up');
        }
      }
    }
  }

  // ---- what you missed --------------------------------------------------
  if (bestUci) {
    let probe; try { probe = new Chess(fen); } catch (e) { probe = null; }
    if (probe) {
      let bm = null;
      try { bm = probe.move({ from: bestUci.slice(0,2), to: bestUci.slice(2,4),
                              promotion: bestUci[4] || undefined }); } catch (e) {}
      if (bm) {
        if (bm.captured && probe.isCheck()) tags.add('missed a tactic');
        else if (bm.captured && see(fen, bm.to, me) >= 200) tags.add('missed free material');
        if (probe.isCheckmate()) tags.add('missed mate');
      }
    }
  }

  // ---- quiet mistakes ---------------------------------------------------
  if (!tags.size) {
    const fb = namedStructures(fen, me === 'w');
    const fa = namedStructures(afterFen, me === 'w');
    const isoB = isolatedFiles(pawnMap(fen)[me === 'w' ? 0 : 1]).length;
    const isoA = isolatedFiles(pawnMap(afterFen)[me === 'w' ? 0 : 1]).length;
    const dblB = doubledFiles(pawnMap(fen)[me === 'w' ? 0 : 1]).length;
    const dblA = doubledFiles(pawnMap(afterFen)[me === 'w' ? 0 : 1]).length;
    if (isoA > isoB || dblA > dblB) tags.add('structural concession');
    else if (ph === 'endgame') tags.add('endgame technique');
    else tags.add(quietReason(fen, bestUci, me));
    void fb; void fa;
  }
  if (ph === 'endgame') tags.add('endgame technique');
  if ((spent != null && spent <= 3) || (clock != null && clock <= 30)) tags.add('time pressure');

  return { tags: [...tags].sort(), phase: ph, played: played.san, best: bestSan };
}

function quietReason(fen, bestUci, me) {
  if (!bestUci) return 'quiet positional mistake';
  let c; try { c = new Chess(fen); } catch (e) { return 'quiet positional mistake'; }
  const piece = c.get(bestUci.slice(0, 2));
  if (!piece) return 'quiet positional mistake';
  if (piece.type === 'p') {
    const f = FILES.indexOf(bestUci[2]);
    return (f >= 2 && f <= 5) ? 'missed a pawn break' : 'missed a wing pawn advance';
  }
  if (piece.type === 'k') return 'missed king safety / prophylaxis';
  // was the best move rescuing something already under threat?
  const foe = me === 'w' ? 'b' : 'w';
  const hanging = [];
  for (const row of c.board()) for (const p of row) {
    if (p && p.color === me && p.type !== 'k' &&
        c.attackers(p.square, foe).length && see(fen, p.square, foe) > 0) {
      hanging.push(p.square);
    }
  }
  if (hanging.length) {
    let probe; try { probe = new Chess(fen); } catch (e) { probe = null; }
    if (probe) {
      try { probe.move({ from: bestUci.slice(0,2), to: bestUci.slice(2,4),
                         promotion: bestUci[4] || undefined }); } catch (e) {}
      const f2 = probe.fen();
      const still = hanging.filter(s => probe.get(s) && see(f2, s, foe) > 0);
      if (still.length < hanging.length) return 'missed a defensive move';
    }
  }
  let probe2; try { probe2 = new Chess(fen); } catch (e) { probe2 = null; }
  if (probe2) {
    let bm = null;
    try { bm = probe2.move({ from: bestUci.slice(0,2), to: bestUci.slice(2,4) }); } catch (e) {}
    if (bm && bm.captured) return 'missed a trade';
  }
  if (piece.type === 'r') return 'missed activating a rook';
  return 'missed a better piece placement';
}

/* ---------------------------------------------------------- brilliant moves */

/** The biggest capture the opponent can profitably make, and where. */
function bestGrab(fen, myColor) {
  const foe = myColor === 'w' ? 'b' : 'w';
  let c; try { c = new Chess(fen); } catch (e) { return { value: 0, square: null }; }
  let value = 0, square = null;
  for (const row of c.board()) for (const p of row) {
    if (!p || p.color !== myColor || p.type === 'k') continue;
    if (!c.attackers(p.square, foe).length) continue;
    const s = see(fen, p.square, foe);
    if (s > value) { value = s; square = p.square; }
  }
  return { value, square };
}

/**
 * Is this move a sacrifice worth calling brilliant?
 *
 * A brilliancy here is one thing: material handed over — a piece, an exchange or
 * more — where the position still stands up afterwards. That is the whole test.
 * It deliberately does NOT require the move to be the only good one: a queen
 * sacrifice is brilliant because it works, not because every alternative fails.
 * An earlier version demanded the move beat its alternatives by a pawn and threw
 * out anything played from an already-winning position, which between them
 * rejected Legal's Mate and the Opera Game queen sacrifice.
 *
 * What is checked, all on the board rather than by feel:
 *   - the move is sound (the engine's own choice, so the sacrifice is not a blunder)
 *   - the position after it is at least equal — it maintains the advantage or wins one
 *   - real material goes: at least 200 centipawns net, after playing the capture
 *     sequence out, and only material this move newly put at risk
 *   - the offered material can actually be taken, legally, right now
 *   - the position is not forced
 */
function brilliantCandidate(fen, uci, cpl, cpBest, cpPlayed, trustworthy,
                            mateBest, matePlayed) {
  if (!trustworthy) return null;          // too shallow a search to judge this
  if (cpl > 20) return null;              // must be sound — the engine's own choice
  if (cpPlayed < -30) return null;        // must hold at least equality afterwards
  // With a forced mate already on the board every score reads as the clamp, so
  // centipawn loss cannot see a sacrifice that merely postpones it. Compare the
  // mate distances instead: the move has to be on the fastest path, not a
  // flourish thrown in when mate in one was sitting there.
  if (mateBest != null && mateBest > 0) {
    if (matePlayed == null || matePlayed <= 0 || matePlayed > mateBest) return null;
  } else if (cpBest >= 800) {
    // Overwhelmingly winning already, and no mate in view. A node-limited search
    // often cannot see the forced mate that is really there, so the clamp hides
    // exactly the case above; giving up a piece when you are a queen up proves
    // little either way, and this keeps the list honest.
    return null;
  }
  let c; try { c = new Chess(fen); } catch (e) { return null; }
  const legal = c.moves({ verbose: true });
  if (legal.length < 3) return null;      // forced or near-forced
  const me = c.turn(), foe = me === 'w' ? 'b' : 'w';
  let mv = null;
  try { mv = c.move({ from: uci.slice(0,2), to: uci.slice(2,4),
                      promotion: uci[4] || undefined }); } catch (e) { return null; }
  if (!mv) return null;

  const after = c.fen();
  const captured = mv.captured ? VAL[mv.captured] : 0;
  const grab = bestGrab(after, me);
  const onDest = see(after, mv.to, foe);
  let take = grab.value, sq = grab.square;
  if (onDest > take) { take = onDest; sq = mv.to; }
  if (!sq || take <= 0) return null;

  // Only what this move put at risk counts. A piece that was already loose is
  // not being offered by the move that happens to follow it.
  const before = sq === mv.to ? 0 : Math.max(0, see(fen, sq, foe));
  const offered = take - before;
  if (offered < 200) return null;

  // And it has to be takeable for real: a piece attacked only by a pinned man,
  // or while the opponent is answering a check, has not been sacrificed at all.
  let legalTake = false;
  try {
    legalTake = new Chess(after).moves({ verbose: true })
      .some(m => m.to === sq && m.captured);
  } catch (e) { legalTake = false; }
  if (!legalTake) return null;

  const net = captured - take;            // negative means material given up
  if (net > -200) return null;
  return { sac: -net, offered, alternatives: legal
    .map(m => m.from + m.to + (m.promotion || ''))
    .filter(u => u !== uci) };
}

/* --------------------------------------------------------- game annotation */

/**
 * Turn the paired searches into per-move records.
 *
 * Both scores for a move come from the same position and the same side to
 * move — one search free to pick anything, one restricted to the move that was
 * actually played. Their difference is the centipawn loss, with none of the
 * drift you get from comparing two different positions.
 */
function annotateGame(g, gi, fens, moves, probes) {
  const myTurn = g.color === 'white' ? 'w' : 'b';
  const plies = [];
  let prevClock = { w: null, b: null };
  const inc = (() => { const p = (g.tc || '').split('+');
    return p.length > 1 ? (parseInt(p[1], 10) || 0) : 0; })();
  const trace = [];

  for (let i = 0; i < moves.length; i++) {
    const mv = moves[i], mover = mv.color;
    const clock = g.clocks && g.clocks[i] != null ? g.clocks[i] : null;
    let spent = null;
    if (clock != null && prevClock[mover] != null) {
      spent = Math.round((prevClock[mover] - clock + inc) * 10) / 10;
      if (spent < 0) spent = null;
    }
    if (clock != null) prevClock[mover] = clock;
    if (mover !== myTurn) continue;

    const pr = probes[i];
    if (!pr) continue;
    const b = pr.best.cp, a = pr.played.cp;   // both from the player's side
    // Playing the engine's own move cannot cost anything: the restricted search
    // puts its whole budget into that one move and scores it slightly
    // differently, and that difference is noise rather than loss.
    const best = pr.best.best === pr.uci;
    const cpl = best ? 0 : Math.max(0, b - a);
    const wb = winPct(b), wa = best ? winPct(b) : winPct(a);
    const cls = classify(wb - wa, cpl);
    const after = best ? b : a;
    trace.push(after);
    const rec = {
      ply: i, move: (i >> 1) + 1, fen: fens[i], san: mv.san, uci: pr.uci,
      cpBefore: b, cpAfter: after, best: pr.best.best,
      // The restricted search's line starts with your move; what follows is
      // the opponent's answer — the refutation the motif tagger reads.
      refutation: (pr.played.pv || []).slice(1),
      cpl, winBefore: +wb.toFixed(2), winAfter: +wa.toFixed(2),
      accuracy: +accuracyFromDrop(wb - wa).toFixed(1),
      playedBest: pr.best.best === pr.uci,
      cls, clock, spent,
    };
    if (cls === 'mistake' || cls === 'blunder') {
      const t = tagMistake(rec.fen, rec.uci, rec.best, rec.refutation, cpl, spent, clock);
      rec.motifs = t.tags; rec.bestSan = t.best; rec.phase = t.phase;
    }
    // Brilliant: sound, still at least equal, and real material given up. The
    // extra search over the alternatives no longer decides anything — it only
    // records how far ahead of the next-best move the sacrifice was, which is
    // worth showing but is not what makes a sacrifice brilliant.
    if (pr.sac >= 200) {
      rec.brilliant = true;
      rec.sacValue = pr.sac;
      rec.edge = pr.alt ? a - pr.alt.cp : null;
    }
    plies.push(rec);
  }
  return {
    gi, plies,
    peak: trace.length ? Math.max(...trace) : 0,
    trough: trace.length ? Math.min(...trace) : 0,
    peakPly: plies.length ? plies[trace.indexOf(Math.max(...trace))].ply : 0,
  };
}

/**
 * The same measurement applied to the opponent's moves.
 *
 * This exists so a game can be compared against the spread of ordinary games,
 * nothing more. Accuracy over a handful of moves is extremely noisy, and a
 * strong score is far more often a good game than anything else — so the
 * output is descriptive only, and the opening book is excluded because book
 * moves are memorised by everyone and inflate the figure.
 */
function annotateOpponent(g, fens, moves, probes) {
  let n = 0, cpl = 0, acc = 0, matched = 0, blunders = 0;
  let bookSkipped = 0;
  for (let i = 0; i < moves.length; i++) {
    const pr = probes[i];
    if (!pr) continue;
    if (i < 12) { bookSkipped++; continue; }   // opening book proves nothing
    const b = pr.best.cp, a = pr.played.cp;
    const loss = Math.max(0, b - a);
    n++; cpl += loss;
    acc += accuracyFromDrop(winPct(b) - winPct(a));
    if (pr.best.best === pr.uci) matched++;
    if (winPct(b) - winPct(a) >= 30) blunders++;
  }
  if (!n) return null;
  return {
    moves: n, bookSkipped,
    acpl: +(cpl / n).toFixed(1),
    accuracy: +(acc / n).toFixed(1),
    matchRate: +(100 * matched / n).toFixed(1),
    blunders,
    elo: g.opElo, opponent: g.opponent, url: g.url, date: g.date,
    tc: g.tc, bucket: g.bucket,
    result: g.points === 1 ? 'you won' : g.points === 0 ? 'you lost' : 'draw',
  };
}
