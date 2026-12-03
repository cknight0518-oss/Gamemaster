// Two tries, hints and explanations (pure; no DOM). Every sentence is either content text, a generic template filled
// with facts chess.js can confirm, or the engine's own numbers. Nothing here writes chess prose about a position.

import { parseUci, tryMove, sideName, opposite, joinOr, uciOf } from './logic.js';
import { scoreFor } from './cpu.js';

/** Session and lesson drills give two tries; Rush and placement measure, so they give one. */
export function triesFor(mode) { return mode === 'session' || mode === 'lesson' ? 2 : 1; }

const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const NAME = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };

/** {square, text} for the first-miss hint: the content hint if any, then a mechanical line from the expected move's flags. */
export function hintFor(Chess, fen, expectedUci, contentHint) {
  const g = new Chess(fen);
  const mv = expectedUci ? tryMove(g, expectedUci) : null;
  const parts = [];
  if (contentHint) parts.push(String(contentHint).trim());
  if (mv) parts.push(/[+#]$/.test(mv.san) ? 'Look for a check.' : mv.captured ? 'Look for a capture.' : 'Look for a quiet move.');
  return { square: expectedUci ? parseUci(expectedUci).from : null, text: parts.join(' ') };
}

/** The cheapest opponent capture on `sq` that the mover cannot recapture, or null. `g` is the position after the mover's move. */
function freeCapture(Chess, g, mover, sq) {
  const caps = g.moves({ verbose: true }).filter(m => m.to === sq && m.captured);
  caps.sort((a, b) => VALUE[a.piece] - VALUE[b.piece]);
  for (const c of caps) {
    const h = new Chess(g.fen());
    if (!tryMove(h, uciOf(c))) continue;
    if (!h.moves({ verbose: true }).some(m => m.to === sq)) return c;
  }
  return null;
}

/**
 * Facts chess.js can confirm about a wrong move. Returns string[] (SAN, not yet in figurines).
 * type: the drill type ('mate' | 'tactic' | 'endgame' | 'repertoire' | 'ownGame').
 */
export function checkerFacts(Chess, fenBefore, wrongUci, expectedUci, payload, type) {
  const out = [];
  const g = new Chess(fenBefore);
  const mover = g.turn();
  const mv = tryMove(g, wrongUci);
  if (!mv) return out;
  const opp = opposite(mover);
  if (type === 'repertoire') out.push(mv.san + ' is not in your line.');
  // Only when the expected move itself mates; on a mate-in-2/3 the right move is not checkmate either.
  const expectedMates = type === 'mate' && (() => { const e = new Chess(fenBefore); return !!tryMove(e, expectedUci) && e.isCheckmate(); })();
  if (expectedMates && !g.isCheckmate()) {
    if (g.isStalemate()) out.push(mv.san + ' is stalemate, not checkmate.');
    else {
      const replies = g.moves({ verbose: true });
      const r = replies.find(m => m.to === mv.to && m.captured) || replies[0];
      if (r) out.push(mv.san + ' is not checkmate; ' + sideName(opp) + ' can answer ' + r.san + '.');
    }
  }
  if (type === 'endgame' && payload && payload.strict && Array.isArray(payload.accepted) && payload.accepted.length) {
    const sans = payload.accepted.map(u => { const m = tryMove(new Chess(fenBefore), u); return m ? m.san : null; }).filter(Boolean);
    if (sans.length) out.push('Only ' + joinOr(sans) + (sans.length > 1 ? ' keep' : ' keeps') + ' the ' + (payload.goal === 'win' ? 'win' : 'draw') + ' here (solver-checked).');
  }
  if (type !== 'repertoire' && mv.piece !== 'k' && !g.isCheckmate() && VALUE[mv.piece] > (mv.captured ? VALUE[mv.captured] : 0)) {
    const c = freeCapture(Chess, g, mover, mv.to);
    if (c) out.push('After ' + mv.san + ', ' + c.san + ' wins your ' + NAME[mv.piece] + '.');
  }
  return out;
}

function fmtScore(v) {
  if (v >= 9000) return v >= 10000 ? 'checkmate' : 'a win (mate in ' + Math.round((10000 - v) / 10) + ')';
  if (v <= -9000) return v <= -10000 ? 'being checkmated' : 'a loss (mated in ' + Math.round((10000 + v) / 10) + ')';
  return (v >= 0 ? '+' : '-') + (Math.abs(v) / 100).toFixed(1);
}

/**
 * "The engine answers <reply> and rates your move <a>; the right move rates <b>." or null on any problem.
 * `engine` has analyse(fen, {depth, multipv}); scores are shown from the mover's side.
 */
export async function engineReason(Chess, engine, fenBefore, wrongUci, expectedUci) {
  try {
    const mover = fenBefore.split(' ')[1] === 'b' ? 'b' : 'w';
    const a = new Chess(fenBefore), b = new Chess(fenBefore);
    if (!tryMove(a, wrongUci) || !tryMove(b, expectedUci)) return null;
    const ra = await engine.analyse(a.fen(), { depth: 12, multipv: 1 });
    const rb = await engine.analyse(b.fen(), { depth: 12, multipv: 1 });
    if (!ra || !rb || !ra.score || !rb.score) return null;
    const best = ra.bestmove || (ra.lines && ra.lines[0] && ra.lines[0].pv[0]);
    const reply = best ? tryMove(new Chess(a.fen()), best) : null;
    const va = scoreFor(ra.score, mover), vb = scoreFor(rb.score, mover);
    return (reply ? 'The engine answers ' + reply.san + ' and rates your move ' : 'The engine rates your move ') + fmtScore(va) + '; the right move rates ' + fmtScore(vb) + '.';
  } catch (e) { return null; }
}
