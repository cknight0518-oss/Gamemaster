// Stockfish over UCI/postMessage. The engine ships as the artifact's own files (engine/stockfish.js + engine/stockfish.wasm,
// the single-threaded lite build) because fetch to other hosts is blocked and a Worker may only load our own files or blob: URLs.
//
// Scores in results are always from WHITE's point of view: { cp: n } or { mate: n } (n > 0 = White mates in n, n < 0 = Black mates in n).
// A position that is already checkmate has no best move; it reports { mate: 0, mated: 'w' | 'b' } (the side that has been mated).
//
//   const e = createEngine();  await e.ready() -> boolean (never throws)
//   await e.analyse(fen, { movetime, depth, multipv }) -> { bestmove, pv: [uci], score, depth, lines }
//
// Requests are queued: a new analyse never interleaves with a running one.

export function parseScore(tokens, i) {
  // tokens[i] === 'score'; returns { score:{cp|mate} from the side to move's view, bound } or null
  const kind = tokens[i + 1], val = Number(tokens[i + 2]);
  if (!(kind === 'cp' || kind === 'mate') || !Number.isFinite(val)) return null;
  const nxt = tokens[i + 3];
  return { score: kind === 'cp' ? { cp: val } : { mate: val }, bound: nxt === 'lowerbound' || nxt === 'upperbound' ? nxt : null };
}

/** Parse one "info ..." line. Returns null for lines without a score (currmove, string, etc.). */
export function parseInfo(line) {
  const t = String(line).trim().split(/\s+/);
  if (t[0] !== 'info') return null;
  const out = { depth: 0, multipv: 1, score: null, bound: null, pv: [] };
  for (let i = 1; i < t.length; i++) {
    const k = t[i];
    if (k === 'depth') out.depth = Number(t[++i]) || 0;
    else if (k === 'multipv') out.multipv = Number(t[++i]) || 1;
    else if (k === 'score') { const s = parseScore(t, i); if (s) { out.score = s.score; out.bound = s.bound; i += 2 + (s.bound ? 1 : 0); } }
    else if (k === 'pv') { out.pv = t.slice(i + 1); break; }
    else if (k === 'string') break;
  }
  return out.score ? out : null;
}

/** Convert a side-to-move score to White's view. stm is 'w' or 'b'. */
export function toWhite(score, stm) {
  if (!score) return null;
  const sgn = stm === 'b' ? -1 : 1;
  if (score.mate != null) {
    if (score.mate === 0) return { mate: 0, mated: stm };
    return { mate: score.mate * sgn };
  }
  return { cp: score.cp * sgn };
}

export function parseBestmove(line) {
  const m = /^bestmove\s+(\S+)/.exec(String(line).trim());
  if (!m) return null;
  return m[1] === '(none)' || m[1] === '0000' ? null : m[1];
}

function sideToMove(fen) { return String(fen).split(' ')[1] === 'b' ? 'b' : 'w'; }

function defaultFactory(url) {
  const wasm = new URL(url.replace(/\.js$/i, '.wasm'), (typeof location !== 'undefined' && location.href) || 'http://localhost/').href;
  return () => new Worker(url + '#' + encodeURIComponent(wasm));
}

export function createEngine({ url = 'engine/stockfish.js', workerFactory = null, readyTimeout = 8000, slack = 5000 } = {}) {
  const factory = workerFactory || defaultFactory(url);
  let worker = null, readyP = null, destroyed = false, isReady = false;
  let cur = null;            // running job
  const queue = [];
  let lineHandler = null;    // used by the startup handshake

  function fail(job, err) { if (job && !job.done) { job.done = true; clearTimeout(job.timer); job.reject(err); } }
  function cancelErr() { const e = new Error('cancelled'); e.cancelled = true; return e; }

  function kill(err) {
    const w = worker; worker = null; readyP = null; lineHandler = null; isReady = false;
    try { w && w.terminate && w.terminate(); } catch (e) { /* ignore */ }
    const j = cur; cur = null;
    fail(j, err);
    while (queue.length) fail(queue.shift(), err);
  }

  function onLine(line) {
    if (typeof line !== 'string') return;
    if (lineHandler) lineHandler(line);
    const j = cur;
    if (!j) return;
    if (line.startsWith('info')) {
      const inf = parseInfo(line);
      if (!inf) return;
      const prev = j.lines[inf.multipv];
      // keep the deepest exact line per multipv. A lowerbound/upperbound line has only a bound for a score and a
      // cut-short PV, so it never replaces an exact line, at any depth; it is kept only until the first exact line
      // arrives (an exact line replaces a bound one whatever its depth; a deeper bound replaces a shallower bound).
      if (!prev) j.lines[inf.multipv] = inf;
      else if (inf.bound) { if (prev.bound && inf.depth >= prev.depth) j.lines[inf.multipv] = inf; }
      else if (prev.bound || inf.depth >= prev.depth) j.lines[inf.multipv] = inf;
    } else if (line.startsWith('bestmove')) {
      finish(j, line);
    }
  }

  function finish(j, line) {
    if (j.done) return;
    j.done = true; clearTimeout(j.timer);
    const stm = sideToMove(j.fen);
    const best = parseBestmove(line);
    const idx = Object.keys(j.lines).map(Number).sort((a, b) => a - b);
    const lines = idx.map(k => { const l = j.lines[k]; return { multipv: k, depth: l.depth, score: toWhite(l.score, stm), pv: l.pv }; });
    const main = lines[0] || null;
    let pv = main ? main.pv : [];
    if (!pv.length && best) pv = [best];
    cur = null;
    j.resolve({ bestmove: best, pv, score: main ? main.score : null, depth: main ? main.depth : 0, lines });
    pump();
  }

  function pump() {
    if (cur || !worker || !isReady || !queue.length) return;
    const j = queue.shift();
    cur = j;
    j.timer = setTimeout(() => {
      // engine unresponsive: drop this worker; a later call starts a fresh one
      kill(Object.assign(new Error('engine timed out'), { timeout: true }));
    }, j.movetime + slack);
    try {
      worker.postMessage('position fen ' + j.fen);
      worker.postMessage('setoption name MultiPV value ' + j.multipv);
      worker.postMessage('go movetime ' + j.movetime + ' depth ' + j.depth);
    } catch (e) { kill(e); }
  }

  function start() {
    if (readyP) return readyP;
    readyP = new Promise(resolve => {
      let settled = false;
      const done = ok => { if (settled) return; settled = true; clearTimeout(t); if (!ok) kill(new Error('engine unavailable')); resolve(ok); };
      const t = setTimeout(() => done(false), readyTimeout);
      try {
        if (destroyed) return done(false);
        worker = factory();
        worker.onmessage = ev => onLine(ev && typeof ev === 'object' && 'data' in ev ? ev.data : ev);
        worker.onerror = () => { if (!settled) done(false); else kill(new Error('engine error')); };
        let stage = 0;
        lineHandler = line => {
          if (stage === 0 && line.trim() === 'uciok') { stage = 1; worker.postMessage('isready'); }
          else if (stage === 1 && line.trim() === 'readyok') { stage = 2; lineHandler = null; isReady = true; done(true); pump(); }
        };
        worker.postMessage('uci');
      } catch (e) { done(false); }
    });
    return readyP;
  }

  const api = {
    ready() { return start(); },
    /** @returns {Promise<{bestmove:string|null, pv:string[], score:{cp?:number,mate?:number}|null, depth:number, lines:Array}>} */
    analyse(fen, { movetime = 300, depth = 16, multipv = 1 } = {}) {
      return new Promise((resolve, reject) => {
        if (destroyed) return reject(new Error('engine destroyed'));
        const job = { fen, movetime, depth, multipv, lines: {}, resolve, reject, done: false, timer: null };
        queue.push(job);
        start().then(ok => { if (!ok) fail(job, new Error('engine unavailable')); });
        pump();
      });
    },
    /** Stop the running search (it resolves with what it has) and drop everything still queued. */
    stop() {
      while (queue.length) fail(queue.shift(), cancelErr());
      if (cur && worker) { try { worker.postMessage('stop'); } catch (e) { /* ignore */ } }
    },
    destroy() {
      destroyed = true;
      kill(new Error('engine destroyed'));
    },
  };
  return api;
}

let shared = null;
/** Shared lazily-created engine. */
export function getEngine() { return shared || (shared = createEngine()); }
