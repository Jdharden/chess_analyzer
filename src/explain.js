/* ============================================================================
   Board Sense — why a move is the move

   Every claim in here is checked against the board rather than asserted. A
   fork is two valuable pieces attacked from the square the piece landed on; a
   hanging piece is one the static exchange says can be taken for profit; a
   move is only called forced when the opponent has exactly one legal reply.
   Nothing guesses at plans it cannot verify, so when a move is quiet the
   explanation says what changed on the board — a file opened, a square taken,
   a threat removed — instead of inventing a narrative.
   ========================================================================== */

const PIECE_NAME = { p:'pawn', n:'knight', b:'bishop', r:'rook', q:'queen', k:'king' };
const PIECE_THE = t => 'the ' + PIECE_NAME[t];
const CENTRE = new Set(['d4','d5','e4','e5']);
const BIG_CENTRE = new Set(['c3','c4','c5','c6','d3','d4','d5','d6',
                            'e3','e4','e5','e6','f3','f4','f5','f6']);

const otherColor = c => c === 'w' ? 'b' : 'w';
const squareFile = s => s[0];
const squareRank = s => +s[1];

/** A position with the side to move swapped, for asking "what can this piece do?" */
function flipTurn(fen) {
  const f = fen.split(' ');
  f[1] = otherColor(f[1]); f[3] = '-';
  return f.join(' ');
}

/** Material from `color`'s point of view, kings excluded. */
function materialBalance(fen, color) {
  let c; try { c = new Chess(fen); } catch (e) { return 0; }
  let m = 0;
  for (const row of c.board()) for (const p of row) {
    if (!p || p.type === 'k') continue;
    m += (p.color === color ? 1 : -1) * VAL[p.type];
  }
  return m;
}

/** Every piece of `color` that the opponent can profitably take. */
function hangingPieces(fen, color) {
  let c; try { c = new Chess(fen); } catch (e) { return []; }
  const foe = otherColor(color);
  const out = [];
  for (const row of c.board()) for (const p of row) {
    if (!p || p.color !== color || p.type === 'k') continue;
    if (!c.attackers(p.square, foe).length) continue;
    const v = see(fen, p.square, foe);
    if (v > 0) out.push({ square: p.square, type: p.type, value: v });
  }
  return out.sort((a, b) => b.value - a.value);
}

/** Legal moves a piece has, asked from either side's turn. */
function mobility(fen, square) {
  const tryCount = f => {
    try {
      const c = new Chess(f);
      return c.moves({ square, verbose: true }).length;
    } catch (e) { return null; }
  };
  const n = tryCount(fen);
  if (n !== null && n > 0) return n;
  const m = tryCount(flipTurn(fen));
  return m === null ? (n || 0) : m;
}

/** No enemy pawn ahead of this pawn on its file or either neighbour. */
function isPassedPawn(fen, square, color) {
  let c; try { c = new Chess(fen); } catch (e) { return false; }
  const p = c.get(square);
  if (!p || p.type !== 'p' || p.color !== color) return false;
  const fi = FILES.indexOf(squareFile(square));
  const r = squareRank(square);
  const dir = color === 'w' ? 1 : -1;
  for (let df = -1; df <= 1; df++) {
    const f = FILES[fi + df];
    if (!f) continue;
    for (let rr = r + dir; rr >= 1 && rr <= 8; rr += dir) {
      const q = c.get(f + rr);
      if (q && q.type === 'p' && q.color !== color) return false;
    }
  }
  return true;
}

/** A square a friendly pawn guards and no enemy pawn can ever challenge. */
function isOutpost(fen, square, color) {
  let c; try { c = new Chess(fen); } catch (e) { return false; }
  const fi = FILES.indexOf(squareFile(square));
  const r = squareRank(square);
  const dir = color === 'w' ? 1 : -1;
  // Guarded by one of my own pawns?
  let guarded = false;
  for (const df of [-1, 1]) {
    const f = FILES[fi + df];
    if (!f) continue;
    const q = c.get(f + (r - dir));
    if (q && q.type === 'p' && q.color === color) guarded = true;
  }
  if (!guarded) return false;
  // Can an enemy pawn ever come and kick it?
  for (const df of [-1, 1]) {
    const f = FILES[fi + df];
    if (!f) continue;
    for (let rr = r + dir; rr >= 1 && rr <= 8; rr += dir) {
      const q = c.get(f + rr);
      if (q && q.type === 'p' && q.color !== color) return false;
    }
  }
  return true;
}

/** Can this square actually be captured right now — legally, check and all? */
function legallyCapturable(fen, square) {
  try {
    const c = new Chess(fen);
    return c.moves({ verbose: true }).some(m => m.to === square && m.captured);
  } catch (e) { return false; }
}

/** Total legal moves for a side, asked from either turn. */
function sideMobility(fen, color) {
  const count = f => { try { const c = new Chess(f); return c.turn() === color ? c.moves().length : null; }
                       catch (e) { return null; } };
  const a = count(fen);
  if (a !== null) return a;
  const b = count(flipTurn(fen));
  return b === null ? 0 : b;
}

/** How many pawns stand on a file, and whose. */
function filePawns(fen, file) {
  let c; try { c = new Chess(fen); } catch (e) { return { mine:0, theirs:0 }; }
  const out = { w:0, b:0 };
  for (let r = 1; r <= 8; r++) {
    const p = c.get(file + r);
    if (p && p.type === 'p') out[p.color]++;
  }
  return out;
}

/* ------------------------------------------------------------------- facts */

/**
 * What one move does, as a list of checkable observations.
 *
 * `fen` is the position before the move; `uciOrSan` the move itself. The facts
 * come back ranked, strongest first, each with a short phrase and a weight the
 * caller can use to pick a headline.
 */
function moveFacts(fen, uciOrSan) {
  let b;
  try { b = new Chess(fen); } catch (e) { return null; }
  const me = b.turn(), foe = otherColor(me);
  let mv = null;
  try { mv = b.move(uciOrSan); } catch (e) { mv = null; }
  if (!mv && typeof uciOrSan === 'string' && uciOrSan.length >= 4) {
    try {
      mv = b.move({ from: uciOrSan.slice(0, 2), to: uciOrSan.slice(2, 4),
                    promotion: uciOrSan[4] || 'q' });
    } catch (e) { mv = null; }
  }
  if (!mv) return null;

  const after = b.fen();                       // `b` now holds the position after
  const facts = [];
  const add = (w, key, text) => facts.push({ w, key, text });

  const moved = PIECE_NAME[mv.piece];
  const hangBefore = hangingPieces(fen, me);
  const hangAfter = hangingPieces(after, me);
  const theirHangBefore = hangingPieces(fen, foe);

  // ---- the forcing facts
  if (b.isCheckmate()) add(100, 'mate', 'it is mate');
  else if (b.isStalemate()) add(60, 'stalemate', 'it is stalemate');
  else if (b.isCheck()) add(55, 'check', `it checks the king`);

  if (mv.promotion) add(95, 'promo', `the pawn promotes to a ${PIECE_NAME[mv.promotion]}`);

  if (mv.captured) {
    const gain = see(fen, mv.to, me);
    const what = `${PIECE_THE(mv.captured)} on ${mv.to}`;
    if (gain >= 100) add(80, 'wins', `it takes ${what} and the exchange on ${mv.to} comes out ahead`);
    else if (gain >= 0) add(45, 'capture', `it takes ${what}, an even trade on the square`);
    else add(35, 'sac', `it gives up material on ${mv.to} — ${Math.round(-gain / 100 * 10) / 10} pawns' worth on the static count, so the point has to be what follows`);
  }

  // ---- what the piece now hits
  const hits = targetsFrom(after, mv.to, foe);
  if (hits.length >= 2) {
    const names = hits.map(s => {
      const p = new Chess(after).get(s);
      return p ? `${PIECE_NAME[p.type]} on ${s}` : s;
    });
    add(90, 'fork', `from ${mv.to} the ${moved} hits ${names.slice(0, 3).join(' and ')} at once`);
  } else if (hits.length === 1) {
    const p = new Chess(after).get(hits[0]);
    if (p && VAL[p.type] > VAL[mv.piece]) {
      add(58, 'attack', `it attacks ${PIECE_THE(p.type)} on ${hits[0]} with a cheaper piece`);
    } else if (p) {
      add(40, 'attack', `it attacks ${PIECE_THE(p.type)} on ${hits[0]}`);
    }
  }

  // ---- discovered: a piece other than the one that moved gains a target
  {
    const beforeBoard = new Chess(fen), afterBoard = new Chess(after);
    for (const row of afterBoard.board()) for (const p of row) {
      if (!p || p.color !== foe || VAL[p.type] < 500) continue;
      const wasHit = beforeBoard.attackers(p.square, me).filter(s => s !== mv.from);
      const nowHit = afterBoard.attackers(p.square, me).filter(s => s !== mv.to);
      if (!wasHit.length && nowHit.length) {
        const disc = afterBoard.get(nowHit[0]);
        add(70, 'discovered', `moving out of the way uncovers ${
          disc ? PIECE_THE(disc.type) : 'a piece'} on ${nowHit[0]}, which now hits ${
          PIECE_THE(p.type)} on ${p.square}`);
        break;
      }
    }
  }

  // ---- material safety, both directions
  // A piece that simply ran to another loose square has not been saved, so the
  // check follows the piece rather than the square it stood on.
  const saved = hangBefore.filter(h => {
    const nowSq = h.square === mv.from ? mv.to : h.square;
    return !hangAfter.some(k => k.square === nowSq);
  });
  if (saved.length) {
    const s = saved[0];
    add(s.value >= 300 ? 75 : 50, 'saves',
      s.square === mv.from
        ? `it moves ${PIECE_THE(s.type)} off ${s.square}, where it was hanging`
        : `${PIECE_THE(s.type)} on ${s.square} was hanging and is now covered`);
  }
  const created = hangAfter
    .filter(h => !hangBefore.some(k => k.square === h.square))
    .filter(h => legallyCapturable(after, h.square));
  if (created.length) {
    const c0 = created[0];
    add(65, 'leaves', `it leaves ${PIECE_THE(c0.type)} on ${c0.square} loose — worth ` +
      `${(c0.value / 100).toFixed(1)} pawns to the static count`);
  }

  // ---- a threat for next move
  const grab = bestGrab(after, foe);
  const grabBefore = bestGrab(fen, foe);
  if (grab.value >= 100 && grab.square &&
      (grab.value > grabBefore.value + 50 || grab.square !== grabBefore.square)) {
    const p = new Chess(after).get(grab.square);
    add(62, 'threat', `it threatens ${p ? PIECE_THE(p.type) : 'material'} on ${grab.square}`);
  }

  // ---- prophylaxis: their best grab disappears
  const mineBefore = bestGrab(fen, me), mineAfter = bestGrab(after, me);
  if (mineBefore.value >= 100 && mineAfter.value < mineBefore.value - 50 &&
      !saved.length) {
    add(52, 'stops', `it takes away the capture they were about to make on ${mineBefore.square}`);
  }

  // ---- quiet gains
  if (mv.flags.includes('k') || mv.flags.includes('q')) {
    add(48, 'castle', 'it castles — the king leaves the centre and the rook joins in');
  }
  if (mv.piece === 'r') {
    const f = filePawns(after, squareFile(mv.to));
    if (!f.w && !f.b) add(42, 'file', `the rook takes the open ${squareFile(mv.to)}-file`);
    else if (!f[me]) add(38, 'file', `the rook takes the semi-open ${squareFile(mv.to)}-file`);
  }
  if ((mv.piece === 'n' || mv.piece === 'b') && isOutpost(after, mv.to, me)) {
    add(46, 'outpost', `${mv.to} is an outpost — a pawn guards it and no pawn can ever kick it`);
  }
  if (mv.piece === 'p' && isPassedPawn(after, mv.to, me) && !isPassedPawn(fen, mv.from, me)) {
    add(58, 'passer', `it makes a passed pawn on ${mv.to}`);
  }
  if (mv.piece === 'p' && !mv.captured) {
    const c2 = new Chess(after);
    const fi = FILES.indexOf(squareFile(mv.to));
    const dir = me === 'w' ? 1 : -1;
    const hitsPawn = [-1, 1].some(df => {
      const f = FILES[fi + df];
      if (!f) return false;
      const q = c2.get(f + (squareRank(mv.to) + dir));
      return q && q.type === 'p' && q.color === foe;
    });
    if (hitsPawn) add(44, 'break', `it is a pawn break — the pawn challenges their chain`);
  }
  if ('nbrq'.includes(mv.piece)) {
    const homeRank = me === 'w' ? 1 : 8;
    if (squareRank(mv.from) === homeRank && squareRank(mv.to) !== homeRank &&
        +(fen.split(' ')[5] || 1) <= 15) {
      add(36, 'develop', `it develops the ${moved} off the back rank`);
    }
    const mb = mobility(fen, mv.from), ma = mobility(after, mv.to);
    if (ma >= mb + 3) {
      add(34, 'mobility', `the ${moved} goes from ${mb} squares to ${ma}`);
    } else if (BIG_CENTRE.has(mv.to) && !BIG_CENTRE.has(mv.from)) {
      add(30, 'centre', `it brings the ${moved} into the centre`);
    }
  }
  // Adds a defender to something they are already hitting.
  {
    const bBefore = new Chess(fen), bAfter = new Chess(after);
    for (const row of bAfter.board()) for (const q of row) {
      if (!q || q.color !== me || q.type === 'k' || q.square === mv.to) continue;
      if (!bAfter.attackers(q.square, foe).length) continue;
      const wasDef = bBefore.attackers(q.square, me).length;
      const nowDef = bAfter.attackers(q.square, me).length;
      if (nowDef > wasDef) {
        add(40, 'defends', `it adds a defender to ${PIECE_THE(q.type)} on ${q.square}, which they are hitting`);
        break;
      }
    }
  }
  // Sits in front of a passed pawn of theirs.
  {
    const dir = me === 'w' ? -1 : 1;
    const behind = squareFile(mv.to) + (squareRank(mv.to) + dir);
    let bp = null;
    try { bp = new Chess(after).get(behind); } catch (e) {}
    if (bp && bp.type === 'p' && bp.color === foe && isPassedPawn(fen, behind, foe)) {
      add(50, 'blockade', `it blockades their passed pawn on ${behind}`);
    }
  }
  // Squeezes them: fewer legal replies than before.
  {
    const mb = sideMobility(fen, foe), ma = sideMobility(after, foe);
    if (mb && ma && mb - ma >= 5 && !b.isCheck()) {
      add(32, 'squeeze', `it takes squares away — their legal moves drop from ${mb} to ${ma}`);
    }
  }
  if (mv.piece === 'k' && phaseOf(fen) === 'endgame' &&
      (BIG_CENTRE.has(mv.to) || CENTRE.has(mv.to))) {
    add(44, 'kingup', 'it walks the king up — in an endgame the king is a piece');
  }

  facts.sort((a, b) => b.w - a.w);
  return {
    san: mv.san, from: mv.from, to: mv.to, piece: mv.piece,
    captured: mv.captured || null, promotion: mv.promotion || null,
    check: b.isCheck(), mate: b.isCheckmate(),
    afterFen: after, facts,
    materialDelta: materialBalance(after, me) - materialBalance(fen, me),
    hangingAfter: hangAfter,
  };
}

/* --------------------------------------------------------------- headlines */

const HEADLINE = {
  mate:      () => 'It is mate',
  promo:     () => 'It queens the pawn',
  fork:      f => `It forks — ${f.text.replace(/^from \S+ the /, 'the ')}`,
  wins:      () => 'It wins material',
  discovered:() => 'It uncovers an attack',
  saves:     () => 'It rescues a piece that was hanging',
  leaves:    () => 'It costs material',
  threat:    () => 'It sets up the next capture',
  check:     () => 'It checks',
  passer:    () => 'It creates a passed pawn',
  attack:    () => 'It attacks a bigger piece',
  stops:     () => 'It stops their threat',
  castle:    () => 'It gets the king to safety',
  outpost:   () => 'It plants a piece on an outpost',
  file:      () => 'It claims the file',
  break:     () => 'It breaks the pawn chain',
  kingup:    () => 'It activates the king',
  develop:   () => 'It develops',
  mobility:  () => 'It frees the piece',
  centre:    () => 'It takes the centre',
  capture:   () => 'It trades',
  defends:   () => 'It shores up a piece under fire',
  blockade:  () => 'It blockades the passed pawn',
  squeeze:   () => 'It takes squares away',
  stalemate: () => 'It is stalemate',
  sac:       () => 'It gives up material for the initiative',
};

/* ------------------------------------------------------------ line reading */

/** A one-clause note for a move inside a line: only the sharpest fact. */
function lineNote(fen, uci) {
  const f = moveFacts(fen, uci);
  if (!f) return null;
  let note = '';
  const top = f.facts[0];
  if (top) {
    if (top.key === 'mate') note = 'mate';
    else if (top.key === 'fork') note = 'forking';
    else if (top.key === 'wins') note = `wins ${PIECE_NAME[f.captured] || 'material'}`;
    else if (top.key === 'promo') note = 'queens';
    else if (top.key === 'check') note = 'check';
    else if (top.key === 'saves') note = 'saving the piece';
    else if (top.key === 'threat') note = 'threatening more';
    else if (top.key === 'capture') note = `takes ${PIECE_NAME[f.captured] || ''}`.trim();
  }
  let forced = false;
  try { forced = new Chess(fen).moves().length === 1; } catch (e) {}
  if (forced) note = note ? note + ', forced' : 'forced';
  return { san: f.san, note, fen, afterFen: f.afterFen, from: f.from, to: f.to };
}

/** Walk a principal variation, collecting the position and note for each move. */
function readLine(fen, ucis, limit = 8) {
  const out = [];
  let cur = fen;
  for (const u of (ucis || []).slice(0, limit)) {
    const n = lineNote(cur, u);
    if (!n) break;
    out.push(n);
    cur = n.afterFen;
  }
  return out;
}

/* ------------------------------------------------------------- the verdict */

/**
 * Put a move in words: a headline, the checkable reasons, the line it runs
 * into, and what it is worth in win probability and material.
 */
function explainMove(fen, uci, pv, evalInfo) {
  const f = moveFacts(fen, uci);
  if (!f) return null;
  const line = readLine(f.afterFen, (pv || []).slice(1), 6);
  const head = f.facts[0] && HEADLINE[f.facts[0].key]
    ? HEADLINE[f.facts[0].key](f.facts[0]) : 'It is the engine&rsquo;s choice';

  // Material at the end of the line is the honest measure of a sacrifice: the
  // move itself can lose a queen and still be winning three moves later.
  const endFen = line.length ? line[line.length - 1].afterFen : f.afterFen;
  const me = fen.split(' ')[1];
  const swing = materialBalance(endFen, me) - materialBalance(fen, me);

  const why = f.facts.slice(0, 4).map(x => x.text);
  if (!why.length) {
    why.push('nothing sharp here — no capture, no threat, no square changing hands. ' +
             'It is a waiting move, and the engine simply rates this square highest');
  }

  return {
    san: f.san, headline: head, why, line, facts: f.facts,
    afterFen: f.afterFen, from: f.from, to: f.to,
    materialSwing: swing,
    mate: f.mate,
    win: evalInfo && evalInfo.cp !== undefined ? winPct(evalInfo.cp) : null,
  };
}

/** The same treatment for the move that was actually played, and its refutation. */
function explainMistake(fen, uci, refutation, lostPct) {
  const f = moveFacts(fen, uci);
  if (!f) return null;
  const line = readLine(f.afterFen, refutation || [], 5);
  const bad = f.facts.find(x => ['leaves', 'sac'].includes(x.key));
  const punish = line[0];
  let headline;
  if (bad) headline = bad.key === 'leaves' ? 'It drops material' : 'The sacrifice does not work';
  else if (punish && /mate/.test(punish.note)) headline = 'It walks into mate';
  else if (punish && /wins|takes/.test(punish.note)) headline = 'It allows a capture';
  else headline = 'It lets the position slip';
  return {
    san: f.san, headline, line,
    why: f.facts.slice(0, 3).map(x => x.text),
    lostPct,
  };
}
