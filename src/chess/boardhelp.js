// Board help: the learner's aid that shows (1) their pieces that are under threat and (2) when they pick up a piece,
// whether each capture it can make is safe. Pure functions over chess.js; GmBoard draws the results as markers.
//
// "Under threat": a piece of `color` that the other side attacks and that is either undefended or attacked by a
// cheaper piece (a pawn attacking a knight, a knight attacking a rook). A king in check counts too.
// Pins and x-rays are ignored on purpose: this is a seeing aid, not an engine.
//
// "Safe capture": after the capture, the capturing piece is not attacked, or what it took is worth at least as much
// as the capturing piece (an even trade or better). Otherwise it is "risky".

export const VALUE = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 100 };
const FILES = 'abcdefgh';

function load(Chess, fen) { try { return new Chess(fen); } catch (e) { return null; } }

/** Squares of `color`'s pieces ('w' | 'b') that are under threat in `fen`. */
export function threatenedSquares(Chess, fen, color) {
  const c = load(Chess, fen);
  if (!c || (color !== 'w' && color !== 'b')) return [];
  const opp = color === 'w' ? 'b' : 'w';
  const out = [];
  for (let r = 1; r <= 8; r++) {
    for (const f of FILES) {
      const sq = f + r;
      const pc = c.get(sq);
      if (!pc || pc.color !== color) continue;
      const att = c.attackers(sq, opp);
      if (!att.length) continue;
      if (pc.type === 'k') { out.push(sq); continue; }
      const cheapest = Math.min(...att.map(a => VALUE[(c.get(a) || {}).type] || 100));
      const defended = c.attackers(sq, color).length > 0;
      if (!defended || cheapest < VALUE[pc.type]) out.push(sq);
    }
  }
  return out;
}

/** For chess.js verbose moves (all from one square), the captures as [{to, safe}]. Non-captures are skipped. */
export function captureVerdicts(Chess, fen, moves) {
  const out = [];
  const caps = (moves || []).filter(m => m && m.captured);
  if (!caps.length) return out;
  const c = load(Chess, fen);
  if (!c) return out;
  for (const m of caps) {
    let ok = false;
    try { ok = !!c.move({ from: m.from, to: m.to, promotion: m.promotion || 'q' }); } catch (e) { ok = false; }
    if (!ok) continue;
    const mover = m.promotion || m.piece;
    const attacked = c.isAttacked(m.to, m.color === 'w' ? 'b' : 'w');
    c.undo();
    out.push({ to: m.to, safe: !attacked || VALUE[m.captured] >= VALUE[mover] });
  }
  return out;
}
