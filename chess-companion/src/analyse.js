/* ============================================================================
   The Chess Companion — the engine pass and the material story

   Two layers of truth. The material story is read straight off the moves and
   the clocks, so it exists for every game the moment it is loaded; the engine
   pass adds centipawn loss, accuracy and the puzzle positions, and is paid for
   only on the games you choose.
   ========================================================================== */

const VALS = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };

/** Material from one side's point of view, in pawns. */
function materialOf(chess, color) {
  let sum = 0;
  for (const row of chess.board()) {
    for (const sq of row) {
      if (!sq) continue;
      sum += VALS[sq.type] * (sq.color === color ? 1 : -1);
    }
  }
  return sum;
}

/**
 * What happened materially, and when.
 *
 * The first move after which you were two pawns down for good is the one that
 * matters: it is classified by what the opponent did next, which is how the
 * difference between "I put a piece on a square it could be taken on" and "I
 * missed a fork" becomes countable rather than a feeling.
 */
function materialStory(g) {
  if (g.story !== undefined) return g.story;
  const b = new Chess();
  const me = g.color === 'white' ? 'w' : 'b';
  const mats = [], boards = [], moves = [];
  for (const san of g.sans) {
    let mv = null;
    try { mv = b.move(san); } catch (e) { mv = null; }
    if (!mv) break;
    moves.push(mv);
    boards.push(b.fen());
    mats.push(materialOf(b, me));
  }
  if (!mats.length) { g.story = null; return null; }

  // An advantage only counts when it survives the opponent's reply.
  const held = [], heldLow = [];
  for (let i = 0; i < mats.length - 1; i++) {
    held.push(Math.min(mats[i], mats[i + 1]));
    heldLow.push(Math.max(mats[i], mats[i + 1]));
  }
  const story = {
    maxAhead: held.length ? Math.max(...held) : mats[0],
    maxBehind: heldLow.length ? Math.min(...heldLow) : mats[0],
    final: mats[mats.length - 1],
    firstLoss: null,
  };

  for (let i = 0; i < moves.length; i++) {
    if (moves[i].color !== me) continue;
    if (i + 4 >= mats.length) break;
    const before = i > 0 ? mats[i - 1] : 0;
    if (!(mats[i + 1] <= before - 2 && mats[i + 3] <= before - 2)) continue;

    const preFen = i > 0 ? boards[i - 1] : new Chess().fen();
    const reply = moves[i + 1];
    let kind = 'a quiet threat you had to meet';
    const pre = new Chess(preFen);
    const post = new Chess(boards[i]);
    if (reply.captured) {
      if (reply.to === moves[i].to) kind = 'you moved a piece where it could be taken';
      else {
        const wasAttacked = pre.isAttacked(reply.to, me === 'w' ? 'b' : 'w');
        if (!wasAttacked) kind = 'your move left another piece undefended';
        else {
          // Their previous move is what set it up — unless it had been hanging
          // for longer than that.
          const prev = i > 0 ? moves[i - 1] : null;
          const foe = me === 'w' ? 'b' : 'w';
          let hits = 0;
          if (prev) {
            for (const row of pre.board()) {
              for (const sq of row) {
                if (!sq || sq.color !== me || VALS[sq.type] < 3) continue;
                if (pre.attackers(sq.square, foe).includes(prev.to)) hits++;
              }
            }
          }
          kind = !prev ? 'a piece was left hanging'
            : hits >= 2 ? 'they attacked two pieces at once and you saved the wrong one'
            : 'you missed the threat their last move made';
        }
      }
    }
    void post;
    story.firstLoss = {
      ply: i, move: (i >> 1) + 1, kind,
      fen: preFen, san: moves[i].san,
      lost: before - mats[i + 1],
      clock: g.clocks && g.clocks[i] != null ? g.clocks[i] : null,
    };
    break;
  }
  // The clock, while the moves are to hand: did you ever drop under a tenth
  // of the starting time?
  const baseSecs = parseInt((g.tc || '0').split('+')[0], 10) || 0;
  let low = false;
  for (let i = g.color === 'white' ? 0 : 1; i < (g.clocks || []).length; i += 2) {
    if (g.clocks[i] != null && baseSecs > 0 && g.clocks[i] < 0.1 * baseSecs) { low = true; break; }
  }
  g.lowClock = low;
  g.story = story;
  return story;
}

/**
 * Walk every game once, in slices, so a thousand-game month does not freeze
 * the phone. The result is kept on the game and saved with the month, so this
 * is paid once.
 */
async function ensureStories(games, onProgress) {
  const pending = games.filter(g => g.story === undefined);
  if (!pending.length) return 0;
  for (let i = 0; i < pending.length; i++) {
    materialStory(pending[i]);
    if (i % 40 === 0) {
      if (onProgress) onProgress(i, pending.length);
      await new Promise(r => setTimeout(r, 0));
    }
  }
  if (onProgress) onProgress(pending.length, pending.length);
  return pending.length;
}

/* -------------------------------------------------------------- engine pass */

/** Which games to put through the engine, newest first. */
function analysisPlan(ids, limit) {
  return ids.slice().sort((a, b) => (CC.games[b].end || 0) - (CC.games[a].end || 0))
    .filter(gi => !CC.analysis.has(gi)).slice(0, limit);
}

const ENGINE_POOL = { pool: null, cancel: false };

async function enginePool() {
  if (ENGINE_POOL.pool) return ENGINE_POOL.pool;
  ENGINE_POOL.pool = new EnginePool(engineCount());
  await ENGINE_POOL.pool.ready();
  return ENGINE_POOL.pool;
}

function stopEngine() {
  ENGINE_POOL.cancel = true;
  if (ENGINE_POOL.pool) { ENGINE_POOL.pool.stop(); ENGINE_POOL.pool = null; }
}

/**
 * Run the engine over a set of games. Each of your moves is searched twice —
 * once free, once restricted to the move you played — so the difference is
 * what your move cost rather than the drift between two positions.
 */
async function analyseGames(ids, onProgress) {
  ENGINE_POOL.cancel = false;
  const pool = await enginePool();
  const nodes = CC.nodes;
  let done = 0;

  const runGame = async (gi, eng) => {
    const g = CC.games[gi];
    const { fens, moves } = gamePositions(g);
    const myTurn = g.color === 'white' ? 'w' : 'b';
    const probes = [];
    for (let i = 0; i < moves.length; i++) {
      if (ENGINE_POOL.cancel) return;
      if (moves[i].color !== myTurn) { probes.push(null); continue; }
      const uci = moves[i].from + moves[i].to + (moves[i].promotion || '');
      const best = await eng.analyse(fens[i], nodes);
      if (ENGINE_POOL.cancel) return;
      const played = await eng.analyse(fens[i], nodes, uci);
      probes.push({ best, played, uci });
    }
    if (ENGINE_POOL.cancel) return;
    const rec = annotateGame(g, gi, fens, moves, probes);
    rec.nodes = nodes;
    CC.analysis.set(gi, rec);
    done++;
    if (onProgress) onProgress(done, ids.length);
  };

  let cursor = 0;
  await Promise.all(pool.engines.map(async eng => {
    while (!ENGINE_POOL.cancel) {
      const k = cursor++;
      if (k >= ids.length) break;
      await runGame(ids[k], eng);
    }
  }));
  return done;
}
