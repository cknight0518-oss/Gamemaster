// Game analysis on top of engine.js: win-chance based move classification and whole-game analysis. No DOM here.
//
// Classification follows Lichess's published method as I recall it (labelled as matching Lichess's approach, UNVERIFIED against
// their current code): win chance wc(cp) = 2/(1+exp(-0.00368208*cp)) - 1 on a -1..1 scale (mate = +-1), and the loss for the
// mover is wc_before - wc_after from the mover's point of view; inaccuracy >= 0.10, mistake >= 0.20, blunder >= 0.30.

export const K = 0.00368208;
export const THRESHOLDS = { inaccuracy: 0.10, mistake: 0.20, blunder: 0.30 };
export const MARKS = { inaccuracy: '?!', mistake: '?', blunder: '??' };
export const DEFAULTS = { movetime: 250, depth: 14 };

/** Win chance for White in [-1, 1] from a White-view score {cp}|{mate[, mated]}. */
export function winChance(score) {
  if (!score) return 0;
  if (score.mate != null) {
    if (score.mate === 0) return score.mated === 'w' ? -1 : score.mated === 'b' ? 1 : 0;
    return score.mate > 0 ? 1 : -1;
  }
  const cp = Math.max(-4000, Math.min(4000, score.cp));
  return 2 / (1 + Math.exp(-K * cp)) - 1;
}

/** Loss of win chance for the side that moved ('w'|'b'), >= 0. */
export function moveLoss(before, after, color) {
  const s = color === 'w' ? 1 : -1;
  return Math.max(0, s * (winChance(before) - winChance(after)));
}

export function classify(loss) {
  return loss >= THRESHOLDS.blunder ? 'blunder' : loss >= THRESHOLDS.mistake ? 'mistake' : loss >= THRESHOLDS.inaccuracy ? 'inaccuracy' : null;
}

/** "+0.35", "-1.20", "M3", "-M3" (White's view). */
export function formatScore(score) {
  if (!score) return '?';
  if (score.mate != null) {
    if (score.mate === 0) return score.mated === 'w' ? '0-1' : score.mated === 'b' ? '1-0' : '0.00';
    return (score.mate < 0 ? '-' : '') + 'M' + Math.abs(score.mate);
  }
  const v = score.cp / 100;
  return (v > 0 ? '+' : v < 0 ? '-' : '') + Math.abs(v).toFixed(2);
}

/** Win chance as a percentage for one side, e.g. 63. */
export function winPct(score, color) { const w = winChance(score); return Math.round(((color === 'w' ? w : -w) + 1) * 50); }

/** Convert a UCI line to SAN starting from fen. Stops at the first illegal move. Returns {san:[], fens:[], ucis:[]} (fens[i] = after move i). */
export function pvToSan(Chess, fen, pv, max = 10) {
  const g = new Chess(fen);
  const out = { san: [], fens: [], ucis: [] };
  for (const u of (pv || []).slice(0, max)) {
    let m = null;
    try { m = g.move({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] }); } catch (e) { m = null; }
    if (!m) break;
    out.san.push(m.san); out.fens.push(g.fen()); out.ucis.push(u);
  }
  return out;
}

/** Cheap stable hash of a game (start position + moves). */
export function gameKey(parsed, opts = {}) {
  const s = parsed.startFen + '|' + parsed.moves.map(m => m.uci).join(' ') + '|' + (opts.movetime || DEFAULTS.movetime) + '|' + (opts.depth || DEFAULTS.depth);
  let h1 = 0x811c9dc5, h2 = 5381;
  for (let i = 0; i < s.length; i++) { h1 = Math.imul(h1 ^ s.charCodeAt(i), 16777619) >>> 0; h2 = (Math.imul(h2, 33) + s.charCodeAt(i)) >>> 0; }
  return h1.toString(16) + h2.toString(16) + '-' + s.length;
}

const cache = new Map();   // session-only, in memory
export function cacheGet(key) { return cache.get(key) || null; }
export function cachePut(key, val) { cache.set(key, val); }
export function cacheClear() { cache.clear(); }

function terminalEval(Chess, fen) {
  const g = new Chess(fen);
  if (g.isCheckmate()) return { score: { mate: 0, mated: g.turn() }, bestmove: null, pv: [], depth: 0, terminal: 'checkmate' };
  if (g.isDraw() || g.isStalemate()) return { score: { cp: 0 }, bestmove: null, pv: [], depth: 0, terminal: 'draw' };
  return null;
}

/**
 * Analyse every position of a parsed game (see logic.parsePgn) and classify each move.
 * @param engine  createEngine() result
 * @param parsed  {startFen, moves:[{ply,san,uci,color,fen,before}]}
 * @param opts    {Chess, movetime, depth, onProgress(done,total), isCancelled()}
 * @returns {Promise<{key, movetime, depth, evals:[...positions], moves:[...], counts:{w:{...},b:{...}}}>}  rejects with err.cancelled on cancel
 */
export async function analyseGame(engine, parsed, { Chess, movetime = DEFAULTS.movetime, depth = DEFAULTS.depth, onProgress, isCancelled } = {}) {
  const fens = [parsed.startFen, ...parsed.moves.map(m => m.fen)];
  const evals = [];
  const cancelled = () => { const e = new Error('cancelled'); e.cancelled = true; return e; };
  for (let i = 0; i < fens.length; i++) {
    if (isCancelled && isCancelled()) throw cancelled();
    let ev = terminalEval(Chess, fens[i]);
    if (!ev) {
      const r = await engine.analyse(fens[i], { movetime, depth });
      if (isCancelled && isCancelled()) throw cancelled();
      ev = { score: r.score, bestmove: r.bestmove, pv: r.pv, depth: r.depth };
    }
    evals.push(ev);
    if (onProgress) onProgress(i + 1, fens.length);
  }
  const moves = parsed.moves.map((m, i) => {
    const before = evals[i], after = evals[i + 1];
    const loss = moveLoss(before.score, after.score, m.color);
    const playedBest = !!before.bestmove && before.bestmove === m.uci;
    const label = playedBest ? null : classify(loss);
    const out = { ply: m.ply, color: m.color, san: m.san, uci: m.uci, before: before.score, after: after.score, loss, label, playedBest, best: null };
    if (before.bestmove && !playedBest) {
      const line = pvToSan(Chess, fens[i], before.pv.length ? before.pv : [before.bestmove], 10);
      if (line.san.length) out.best = { uci: before.bestmove, san: line.san[0], score: before.score, pvSan: line.san, pvUci: line.ucis, pvFens: line.fens };
    }
    return out;
  });
  const counts = { w: { inaccuracy: 0, mistake: 0, blunder: 0 }, b: { inaccuracy: 0, mistake: 0, blunder: 0 } };
  for (const m of moves) if (m.label) counts[m.color][m.label]++;
  return { key: gameKey(parsed, { movetime, depth }), movetime, depth, evals, moves, counts };
}
