/* ============================================================================
   The Chess Companion — what the month says

   Everything here is counted from games you actually played. Figures that come
   from the engine are kept apart from figures that come from the results, so a
   month with no engine pass still says something true, and a month with one
   says more.
   ========================================================================== */

/** Expected score from the rating difference — the Elo curve, nothing more. */
const expected = (mine, theirs) =>
  (mine && theirs) ? 1 / (1 + Math.pow(10, (theirs - mine) / 400)) : null;

function performanceRating(points, n, avgOpp) {
  if (!n || !avgOpp) return null;
  const p = clamp(points / n, 0.01, 0.99);
  return Math.round(avgOpp + 400 * Math.log10(p / (1 - p)));
}

/** The whole month, from the games themselves — computed once per change. */
let _report = null, _reportSig = '';
function monthReport(ids) {
  const sig = `${ids.length}:${CC.analysis.size}:${CC.games.length}:${CC.speed}`;
  if (_report && _reportSig === sig) return _report;
  _report = buildReport(ids);
  _reportSig = sig;
  return _report;
}
const invalidateReport = () => { _report = null; };

function buildReport(ids) {
  const gs = ids.map(gi => CC.games[gi]);
  const n = gs.length;
  const base = {
    n, wins: 0, draws: 0, losses: 0, points: 0,
    byColor: { white: { n: 0, p: 0 }, black: { n: 0, p: 0 } },
    byBucket: new Map(), ends: new Map(),
    oppSum: 0, oppN: 0,
    accSum: 0, accN: 0,
    blownWins: 0, aheadGames: 0, saves: 0, behindGames: 0,
    timeLosses: 0, timeLossesAhead: 0,
    lowClock: { n: 0, points: 0 },
    lossKinds: new Map(), lossPhase: new Map(),
    firstLosses: [], ratings: new Map(),
  };
  if (!n) return base;

  for (const g of gs) {
    base.points += g.points;
    if (g.points === 1) base.wins++; else if (g.points === 0.5) base.draws++; else base.losses++;
    base.byColor[g.color].n++; base.byColor[g.color].p += g.points;
    const bk = base.byBucket.get(g.bucket) || { n: 0, p: 0, oppSum: 0, oppN: 0, first: null, last: null };
    bk.n++; bk.p += g.points;
    if (g.opElo) { bk.oppSum += g.opElo; bk.oppN++; }
    if (g.myElo) { if (bk.first === null) bk.first = g.myElo; bk.last = g.myElo; }
    base.byBucket.set(g.bucket, bk);
    base.ends.set(g.endKind, (base.ends.get(g.endKind) || 0) + 1);
    if (g.opElo) { base.oppSum += g.opElo; base.oppN++; }
    if (g.myAcc != null) { base.accSum += g.myAcc; base.accN++; }

    const st = g.story !== undefined ? g.story : materialStory(g);
    if (st) {
      if (st.maxAhead >= 3) { base.aheadGames++; if (g.points !== 1) base.blownWins++; }
      if (st.maxBehind <= -3) { base.behindGames++; if (g.points > 0) base.saves++; }
      if (st.firstLoss) {
        base.firstLosses.push(st.firstLoss);
        base.lossKinds.set(st.firstLoss.kind, (base.lossKinds.get(st.firstLoss.kind) || 0) + 1);
        const ph = st.firstLoss.move <= 12 ? 'Opening, to move 12'
          : st.firstLoss.move <= 30 ? 'Middlegame, moves 13 to 30'
          : 'Endgame, move 31 on';
        base.lossPhase.set(ph, (base.lossPhase.get(ph) || 0) + 1);
      }
      if (g.endKind === 'lost on time') {
        base.timeLosses++;
        if (st.final >= 0) base.timeLossesAhead++;
      }
    }
    if (g.lowClock) { base.lowClock.n++; base.lowClock.points += g.points; }
  }

  base.score = pct(base.points, n);
  base.avgOpp = base.oppN ? Math.round(base.oppSum / base.oppN) : null;
  base.perf = performanceRating(base.points, n, base.avgOpp);
  base.avgAcc = base.accN ? +(base.accSum / base.accN).toFixed(1) : null;
  base.expected = (() => {
    let e = 0, k = 0;
    for (const g of gs) { const x = expected(g.myElo, g.opElo); if (x !== null) { e += x; k++; } }
    return k ? { exp: e, n: k, diff: +(base.points - e).toFixed(1) } : null;
  })();

  // Engine figures, over whatever has been analysed.
  const an = ids.filter(gi => CC.analysis.has(gi));
  base.analysed = an.length;
  if (an.length) {
    let cpl = 0, moves = 0, accSum = 0, blunders = 0, mistakes = 0, inaccs = 0, best = 0;
    const motifs = new Map(), phases = { opening: [0, 0], middlegame: [0, 0], endgame: [0, 0] };
    const clockBlunders = [0, 0];
    for (const gi of an) {
      for (const p of CC.analysis.get(gi).plies) {
        moves++; cpl += p.cpl; accSum += p.accuracy;
        if (p.playedBest) best++;
        if (p.cls === 'blunder') blunders++;
        else if (p.cls === 'mistake') mistakes++;
        else if (p.cls === 'inaccuracy') inaccs++;
        const ph = p.move <= 12 ? 'opening' : p.move <= 30 ? 'middlegame' : 'endgame';
        phases[ph][0] += p.cpl; phases[ph][1]++;
        if (p.cls === 'blunder' || p.cls === 'mistake') {
          for (const m of p.motifs || []) motifs.set(m, (motifs.get(m) || 0) + 1);
          clockBlunders[(p.clock != null && p.clock < 20) ? 0 : 1]++;
        }
      }
    }
    base.engine = {
      games: an.length, moves,
      acpl: moves ? Math.round(cpl / moves) : 0,
      accuracy: moves ? +(accSum / moves).toFixed(1) : null,
      blunders, mistakes, inaccuracies: inaccs,
      blundersPerGame: +(blunders / an.length).toFixed(2),
      matched: pct(best, moves),
      motifs: [...motifs.entries()].sort((a, b) => b[1] - a[1]),
      phases: Object.entries(phases).map(([k, [c, m]]) =>
        ({ phase: k, acpl: m ? Math.round(c / m) : null, moves: m })),
      inTimeTrouble: clockBlunders[0], outOfTimeTrouble: clockBlunders[1],
    };
  }
  return base;
}

/**
 * The month in sentences, ordered by how much each thing cost.
 *
 * Each takeaway carries its own evidence, and nothing is said that the numbers
 * above do not support — a month is a small sample, and the wording says so
 * when the count is thin.
 */
function takeaways(R) {
  const out = [];
  const push = (weight, title, body, tone) => out.push({ weight, title, body, tone });

  if (R.n < 10) {
    push(100, 'This is a small month',
      `${R.n} game${R.n === 1 ? '' : 's'} is too few to read much into. Load another month ` +
      `or two before trusting any of this.`, 'warn');
  }

  // Clock
  if (R.timeLosses >= Math.max(2, R.losses * 0.2)) {
    push(90 + R.timeLosses, 'The clock is costing you games',
      `${R.timeLosses} of your ${R.losses} losses were on time` +
      (R.timeLossesAhead ? `, and in ${R.timeLossesAhead} of those you were level or ahead on material when the flag fell` : '') +
      `. That is the cheapest thing on this list to fix: play the first ten moves faster and ` +
      `take the simple move when you are ahead.`, 'bad');
  }
  if (R.lowClock.n >= 5) {
    const inTrouble = pct(R.lowClock.points, R.lowClock.n);
    const rest = pct(R.points - R.lowClock.points, R.n - R.lowClock.n);
    if (rest - inTrouble >= 10) {
      push(70, 'Time trouble changes your results',
        `In the ${R.lowClock.n} games where your clock dropped under a tenth of the starting ` +
        `time you scored ${inTrouble}%. In the other ${R.n - R.lowClock.n} you scored ${rest}%.`, 'warn');
    }
  }

  // Blown wins
  if (R.aheadGames >= 4 && R.blownWins / R.aheadGames >= 0.25) {
    push(80 + R.blownWins, 'Won positions are slipping',
      `You reached three points of material up in ${R.aheadGames} games and failed to win ` +
      `${R.blownWins} of them. Once you are winning, trade pieces and take the safe move.`, 'bad');
  }

  // How material goes
  const kinds = [...R.lossKinds.entries()].sort((a, b) => b[1] - a[1]);
  if (kinds.length && R.firstLosses.length >= 4) {
    const [kind, k] = kinds[0];
    push(85, 'How you lose material',
      `In ${R.firstLosses.length} games you dropped two points of material or more. The most ` +
      `common way, ${k} time${k === 1 ? '' : 's'}: ${kind}. Before every move, check what their ` +
      `last move attacked and whether the square you are moving to is safe.`, 'bad');
    const phases = [...R.lossPhase.entries()].sort((a, b) => b[1] - a[1]);
    if (phases.length) {
      push(40, 'When it happens',
        `Most of those came in the ${phases[0][0].split(',')[0].toLowerCase()} — ${phases[0][1]} of ` +
        `${R.firstLosses.length}.`, 'info');
    }
  }

  // Colour
  const w = R.byColor.white, b = R.byColor.black;
  if (w.n >= 6 && b.n >= 6) {
    const ws = pct(w.p, w.n), bs = pct(b.p, b.n);
    if (Math.abs(ws - bs) >= 12) {
      const worse = ws < bs ? 'White' : 'Black';
      push(50, `${worse} is the weaker side for you`,
        `${ws}% as White over ${w.n} games against ${bs}% as Black over ${b.n}. Opening work on ` +
        `the ${worse.toLowerCase()} side is where it pays this month.`, 'warn');
    }
  }

  // Engine-backed
  if (R.engine) {
    const E = R.engine;
    push(75, 'Engine verdict',
      `Over ${E.games} analysed games you played at ${E.accuracy}% accuracy, losing ${E.acpl} ` +
      `centipawns a move, with ${E.blundersPerGame} blunders a game. You matched the engine's ` +
      `first choice ${E.matched}% of the time.`, 'info');
    const worst = E.phases.filter(p => p.acpl !== null && p.moves >= 20)
      .sort((a, b) => b.acpl - a.acpl)[0];
    if (worst) {
      push(60, `Your ${worst.phase} is the leakiest part`,
        `${worst.acpl} centipawns lost per move there, against ` +
        E.phases.filter(p => p !== worst && p.acpl !== null).map(p => `${p.acpl} in the ${p.phase}`).join(' and ') + '.', 'warn');
    }
    if (E.motifs.length) {
      const [m, k] = E.motifs[0];
      push(65, `Your commonest mistake: ${m.charAt(0).toUpperCase() + m.slice(1)}`,
        `${k} of your ${E.blunders + E.mistakes} serious mistakes carry that tag. The Puzzles ` +
        `tab has these positions set up exactly as they stood.`, 'bad');
    }
    if (E.inTimeTrouble && E.inTimeTrouble >= E.outOfTimeTrouble) {
      push(55, 'Most of your mistakes come with the flag in sight',
        `${E.inTimeTrouble} of ${E.inTimeTrouble + E.outOfTimeTrouble} serious mistakes were ` +
        `played with under twenty seconds left.`, 'warn');
    }
  } else {
    push(30, 'Run the engine for the rest',
      'Accuracy, your commonest mistake and the puzzles all come from the Stockfish pass. ' +
      'It runs on this device and nothing leaves it.', 'info');
  }

  // Something that went right.
  if (R.saves >= 2) {
    push(20, 'You do fight back',
      `You went three points of material down in ${R.behindGames} games and still saved ` +
      `${R.saves} of them.`, 'good');
  }
  return out.sort((a, b) => b.weight - a.weight);
}

/* ------------------------------------------------------------------ puzzles */

const puzzleKey = p => p.fen;
const puzzleStat = p => CC.solved[puzzleKey(p)] || null;

/** Every analysed mistake, as a playable position. */
function puzzlePositions(ids) {
  const out = [];
  for (const gi of ids) {
    const A = CC.analysis.get(gi);
    if (!A) continue;
    const g = CC.games[gi];
    for (const p of A.plies) {
      if (p.cls !== 'blunder' && p.cls !== 'mistake') continue;
      if (!p.best) continue;
      out.push({
        gi, fen: p.fen, played: p.san, playedUci: p.uci,
        best: p.best, bestSan: p.bestSan || null,
        cp: p.cpBefore, pv: [], refutation: p.refutation || [],
        lost: +(p.winBefore - p.winAfter).toFixed(1),
        winBefore: p.winBefore, winAfter: p.winAfter,
        motifs: p.motifs || [], move: p.move, clock: p.clock, cls: p.cls,
        url: g.url, opening: g.opening, date: g.date, color: g.color,
        phase: p.move <= 12 ? 'opening' : p.move <= 30 ? 'middlegame' : 'endgame',
      });
    }
  }
  return out;
}

/** Missed first, then unseen, hardest-hitting first inside each group. */
function puzzleOrder(list) {
  const rank = p => { const s = puzzleStat(p); return !s ? 1 : s.v === 'wrong' ? 0 : 2; };
  return list.slice().sort((a, b) => rank(a) - rank(b) || b.lost - a.lost);
}

function puzzleSets(ids) {
  const all = puzzlePositions(ids);
  const sets = [];
  const add = (id, title, blurb, list, min = 3) => {
    if (list.length >= min) sets.push({ id, title, blurb, positions: puzzleOrder(list), total: list.length });
  };
  add('biggest', 'The big ones', 'Your costliest moves this month.',
    all.slice().sort((a, b) => b.lost - a.lost).slice(0, 30), 1);
  add('thrown', 'Winning, then not',
    'You were at least three quarters of the way home and this move gave it back.',
    all.filter(p => p.winBefore >= 75 || p.cp >= 300));
  const byMotif = new Map();
  for (const p of all) for (const m of p.motifs) {
    if (!byMotif.has(m)) byMotif.set(m, []);
    byMotif.get(m).push(p);
  }
  [...byMotif.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 5)
    .forEach(([m, list]) => add('motif:' + m, m.charAt(0).toUpperCase() + m.slice(1),
      `${list.length} of your mistakes this month are exactly this.`, list, 3));
  ['opening', 'middlegame', 'endgame'].forEach(ph =>
    add('phase:' + ph, ph.charAt(0).toUpperCase() + ph.slice(1),
      ph === 'opening' ? 'Moves 1 to 12.' : ph === 'middlegame' ? 'Moves 13 to 30.' : 'Move 31 on.',
      all.filter(p => p.phase === ph), 4));
  add('clock', 'Played in a hurry', 'Every one of these had under twenty seconds on your clock.',
    all.filter(p => p.clock != null && p.clock < 20), 4);
  return sets;
}
