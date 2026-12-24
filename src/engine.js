/* ============================================================================
   The Chess Companion — Stockfish worker pool
   The engine is a Stockfish 19 Lite WebAssembly build inlined into this file, so
   it runs offline with no download. "Lite" is the small neural net: 1.8 MB rather
   than the ~94 MB of the full one, and single-threaded, because the threaded
   builds need SharedArrayBuffer and so cross-origin isolation headers — which a
   file you double-click can never have.
   ========================================================================== */

const CP_CLAMP = 1500;

// Stamped into a saved index: numbers from two different engines are not
// comparable, and the profile radar in particular would silently mix them.
const ENGINE_ID = 'Stockfish 19 Lite';

function makeWorkerUrl() {
  const src = document.getElementById('sfworker').textContent;
  return URL.createObjectURL(new Blob([src], { type: 'text/javascript' }));
}

class Engine {
  constructor(url) {
    this.w = new Worker(url);
    this.ready = false;
    this.queue = [];
    this.cur = null;
    this.buf = null;
    this.deep = null;
    this.w.onmessage = e => this._line(String(e.data));
    this.bootP = new Promise(res => { this._booted = res; });
    this.w.postMessage('uci');
  }
  _line(line) {
    if (!this.ready) {
      if (line.indexOf('uciok') >= 0) {
        this.ready = true;
        this.w.postMessage('setoption name Hash value 32');
        this.w.postMessage('ucinewgame');
        this._booted();
      }
      return;
    }
    if (!this.cur) return;
    if (line.startsWith('info ')) {
      // Keep the deepest line seen; that is the one that matches bestmove.
      // Fail-soft bounds are not final scores, so ignore them.
      if (line.indexOf('lowerbound') >= 0 || line.indexOf('upperbound') >= 0) return;
      const sc = / score (cp|mate) (-?\d+)/.exec(line);
      if (!sc) return;
      const pv = / pv (.+)$/.exec(line);
      // This build prints a `bmc` field after the PV, so the tail of the line
      // is not all moves: take tokens only while they look like UCI moves.
      const toks = pv ? pv[1].trim().split(/\s+/) : [];
      const clean = [];
      for (const t of toks) {
        if (/^[a-h][1-8][a-h][1-8][qrbn]?$/.test(t)) clean.push(t); else break;
      }
      const want = this.cur.pvLen || 4;
      this.buf = { kind: sc[1], val: +sc[2], pv: clean.slice(0, want) };
      // A node limit usually cuts the last iteration off mid-line, leaving a
      // one-move PV. Keep the last full line so the variation survives.
      if (clean.length > 1) this.deep = clean.slice(0, want);
    } else if (line.startsWith('bestmove')) {
      const bm = line.split(/\s+/)[1];
      const r = this.buf || { kind: 'cp', val: 0, pv: [] };
      let cp;
      // Mate scores collapse to the clamp, which makes mate in one and mate in
      // nine identical. That is fine for centipawn loss — you are winning either
      // way — but the distance itself has to survive, or a sacrifice thrown in
      // when mate was already on the board looks free.
      const mate = r.kind === 'mate' ? r.val : null;
      if (r.kind === 'mate') cp = r.val > 0 ? CP_CLAMP : -CP_CLAMP;
      else cp = Math.max(-CP_CLAMP, Math.min(CP_CLAMP, r.val));
      let pvOut = r.pv;
      if (pvOut.length <= 1 && this.deep && this.deep[0] === bm) pvOut = this.deep;
      const done = this.cur;
      this.cur = null; this.buf = null; this.deep = null;
      // Kept from the side to move's point of view: every comparison this
      // analysis makes is between two searches of the *same* position.
      done.resolve({ cp, mate, best: (pvOut[0] || (bm !== '(none)' ? bm : null)), pv: pvOut });
      this._pump();
    }
  }
  _pump() {
    if (this.cur || !this.queue.length) return;
    const job = this.queue.shift();
    this.cur = job;
    this.w.postMessage('position fen ' + job.fen);
    this.w.postMessage('go nodes ' + job.nodes +
      (job.only ? ' searchmoves ' + job.only : ''));
  }
  /**
   * Evaluate `fen`. With `only` set, the search is restricted to that one move,
   * so its score is directly comparable with the unrestricted search of the
   * same position — which is how centipawn loss is measured here.
   * Scores are returned from the side to move's point of view.
   */
  analyse(fen, nodes, only, pvLen) {
    const stm = fen.split(' ')[1] === 'w' ? 1 : -1;
    return new Promise(resolve => {
      this.queue.push({ fen, nodes, stm, only, pvLen, resolve });
      this._pump();
    });
  }
  stop() { try { this.w.postMessage('stop'); this.w.terminate(); } catch (e) {} }
}

class EnginePool {
  constructor(n) {
    const url = makeWorkerUrl();
    this.engines = [];
    for (let i = 0; i < n; i++) this.engines.push(new Engine(url));
    this.cancelled = false;
  }
  ready() { return Promise.all(this.engines.map(e => e.bootP)); }
  stop() { this.cancelled = true; this.engines.forEach(e => e.stop()); }
}

/** Positions of one game: FEN before every move, plus the final position. */
function gamePositions(g) {
  const b = new Chess();
  const fens = [b.fen()];
  const moves = [];
  for (const san of g.sans) {
    let mv = null;
    try { mv = b.move(san); } catch (e) { mv = null; }
    if (!mv) break;
    moves.push(mv);
    fens.push(b.fen());
  }
  return { fens, moves };
}
