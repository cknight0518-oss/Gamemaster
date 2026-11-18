// Drills made from the user's own games ("From your games"). Pure logic, no DOM; chess.js is passed in as `Chess`.
//
// A drill is the position BEFORE a move the user played in a reviewed game, with the side who played it to move.
// At creation Stockfish (multipv) finds the best moves; everything the drill needs later is stored with it, so playing
// it never needs the engine:
//   {id, moduleId:'own', type:'ownGame', tags:[theme?, 'ownGame'], difficulty:null, at, updatedAt, payload:{
//     fen, played, playedSan, best, accepted:[uci], line:[uci] (engine main line from fen, best move first),
//     bestScore, playedScore (White's view {cp}|{mate}, playedScore may be null), theme, note,
//     game:{white, black, date, event, result, moveNumber, color, ply}, engine:{depth, movetime, marginCp}}}
// Accepted answers: the engine's best move, plus any other top line within MARGIN.cp centipawns of it (or within
// MARGIN.wc of its win chance, which only matters in lopsided positions), plus any forced mate when the best line is
// a forced mate. Any move that checkmates on the spot is also accepted when played.

import { pvToSan, winChance, formatScore } from './analysis.js';
import { tryMove, turnOfFen, sideName, joinOr, formatSanLine, uciLine } from './logic.js';

export const OWN_MODULE = 'own';
export const OWN_TYPE = 'ownGame';
export const OWN_TAG = 'ownGame';
export const OWN_TITLE = 'From your games';

/** Theme choices: the puzzle theme vocabulary used by the bundled puzzles, plus "other". */
export const THEMES = ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'deflection', 'attraction',
  'mateIn1', 'mateIn2', 'mateIn3', 'backRankMate', 'smotheredMate', 'pawnEndgame', 'rookEndgame', 'other'];
export const THEME_LABELS = {
  fork: 'Fork', pin: 'Pin', skewer: 'Skewer', discoveredAttack: 'Discovered attack', doubleCheck: 'Double check',
  hangingPiece: 'Hanging piece', deflection: 'Deflection', attraction: 'Attraction', mateIn1: 'Mate in 1', mateIn2: 'Mate in 2',
  mateIn3: 'Mate in 3', backRankMate: 'Back-rank mate', smotheredMate: 'Smothered mate', pawnEndgame: 'Pawn endgame',
  rookEndgame: 'Rook endgame', other: 'Other',
};
export const MARGIN = { cp: 40, wc: 0.03 };
export const ENGINE_OPTS = { movetime: 1500, depth: 18, multipv: 5 };
export const LIMITS = { note: 300, name: 60, event: 80, date: 20, line: 12, accepted: 5 };

const str = (x, n) => (typeof x === 'string' ? x.trim().slice(0, n) : '');
const isObj = x => x !== null && typeof x === 'object' && !Array.isArray(x);

/** A White-view score turned to the mover's view. */
export function moverScore(score, color) {
  if (!score) return null;
  const s = color === 'b' ? -1 : 1;
  if (score.mate != null) return { mate: score.mate * s };
  return { cp: score.cp * s };
}
/** Sortable value of a mover-view score: forced mates far above any cp, being mated far below. */
function value(ms) {
  if (!ms) return -Infinity;
  if (ms.mate != null) return ms.mate > 0 ? 100000 - ms.mate : -100000 - ms.mate;
  return ms.cp;
}
const wcMover = ms => (ms ? winChance(ms) : -1); // winChance reads a score as White's; here "White" is the mover

/**
 * Accepted moves from engine multipv lines (White-view scores, lines[0] = best). Returns [{uci, score}] best first.
 */
export function acceptedFromLines(lines, color, margin = MARGIN) {
  const ls = (lines || []).filter(l => l && Array.isArray(l.pv) && l.pv.length && l.score);
  if (!ls.length) return [];
  const best = ls[0];
  const bm = moverScore(best.score, color), bv = value(bm);
  const out = [];
  const seen = new Set();
  for (const l of ls) {
    const u = l.pv[0];
    if (seen.has(u)) continue;
    const m = moverScore(l.score, color), v = value(m);
    let ok;
    if (l === best) ok = true;
    else if (bv > 50000) ok = v > 50000;                         // best is a forced mate: any forced mate
    else if (v > 50000) ok = true;                               // a mate the best line missed
    else if (bv < -50000) ok = v >= bv;                          // lost anyway: as good as the best defence
    else ok = v > -50000 && (bv - v <= margin.cp || wcMover(bm) - wcMover(m) <= margin.wc);
    if (ok) { seen.add(u); out.push({ uci: u, score: l.score }); }
  }
  return out.slice(0, LIMITS.accepted);
}

/** A theme guess from the engine: a short forced mate names itself; otherwise "other". */
export function suggestTheme(lines, color) {
  const best = (lines || [])[0];
  const m = best && moverScore(best.score, color);
  if (m && m.mate > 0 && m.mate <= 3) return 'mateIn' + m.mate;
  return 'other';
}

export function tagsFor(theme) {
  return THEMES.includes(theme) && theme !== 'other' ? [theme, OWN_TAG] : [OWN_TAG];
}

/** {white, black, date, event, result} from PGN headers, trimmed to LIMITS. */
export function gameInfo(headers, move) {
  const hd = headers || {};
  const out = { white: str(hd.White, LIMITS.name), black: str(hd.Black, LIMITS.name), date: str(hd.Date || hd.UTCDate, LIMITS.date),
    event: str(hd.Event, LIMITS.event), result: str(hd.Result, 8) };
  if (move) { out.moveNumber = move.moveNumber; out.color = move.color; out.ply = move.ply; }
  for (const k of Object.keys(out)) if (out[k] === '' || out[k] == null) delete out[k];
  return out;
}

/**
 * Build a drill from a position, the move played there and an engine result. No randomness, no clock: the caller
 * (core addUserDrill) assigns id and times.
 *   fen: position before the move; played: the game move (uci)
 *   engine: {lines, playedScore?, depth?, movetime?} where lines are engine.analyse(...).lines (multipv) or null
 * Returns {ok:true, drill, info:{bestSan, acceptedSan, lineText}} or {ok:false, reason, message}:
 *   reason 'invalid' (bad position/move), 'noengine' (no usable engine result), 'best' (the played move is already
 *   among the accepted moves, so there is nothing to drill).
 */
export function buildOwnDrill(Chess, { fen, played, engine, theme = 'other', note = '', headers = null, move = null }) {
  let g;
  try { g = new Chess(fen); } catch (e) { return { ok: false, reason: 'invalid', message: 'That position could not be read.' }; }
  const color = turnOfFen(fen);
  const pm = tryMove(new Chess(fen), played);
  if (!pm) return { ok: false, reason: 'invalid', message: 'That move is not legal in this position.' };
  const lines = engine && Array.isArray(engine.lines) ? engine.lines : [];
  const acc = acceptedFromLines(lines, color).filter(a => tryMove(new Chess(fen), a.uci));
  if (!acc.length) return { ok: false, reason: 'noengine', message: 'The engine gave no answer for this position, so there is nothing to check a move against. No drill was made.' };
  const san = u => { const m = tryMove(new Chess(fen), u); return m ? m.san : u; };
  const acceptedSan = acc.map(a => san(a.uci));
  if (acc.some(a => a.uci === played)) {
    const alt = acceptedSan.filter(s => s !== pm.san);
    return { ok: false, reason: 'best', message: pm.san + ' was already ' + (acc[0].uci === played ? 'the engine’s top choice' : 'one of the engine’s best moves (within ' + (MARGIN.cp / 100).toFixed(1) + ' pawns of the top choice)')
      + (alt.length ? '; ' + joinOr(alt) + ' would also do' : '') + '. There is nothing to drill here.' };
  }
  const best = acc[0].uci;
  const pv = lines[0].pv[0] === best ? lines[0].pv : [best];
  const line = pvToSan(Chess, fen, pv, LIMITS.line);
  const th = THEMES.includes(theme) ? theme : 'other';
  const payload = {
    fen: g.fen(), played, playedSan: pm.san, best, accepted: acc.map(a => a.uci), line: line.ucis,
    bestScore: lines[0].score || null, playedScore: (engine && engine.playedScore) || null,
    theme: th, note: str(note, LIMITS.note), game: gameInfo(headers, move),
    engine: { depth: (engine && engine.depth) || lines[0].depth || 0, movetime: (engine && engine.movetime) || 0, marginCp: MARGIN.cp },
  };
  const drill = { moduleId: OWN_MODULE, type: OWN_TYPE, tags: tagsFor(th), difficulty: null, payload };
  return { ok: true, drill, info: { bestSan: acceptedSan[0], acceptedSan, lineText: line.san.length ? formatSanLine(uciLine(Chess, fen, line.ucis)) : '' } };
}

/**
 * Run the engine for a drill: multipv over the position, and the played move's score (from the multipv lines when
 * the move is among them, else one short search of the position after it). Rejects if the engine fails.
 */
export async function analyseForDrill(engine, Chess, fen, played, opts = {}) {
  const o = { ...ENGINE_OPTS, ...opts };
  const r = await engine.analyse(fen, { movetime: o.movetime, depth: o.depth, multipv: o.multipv });
  let playedScore = null;
  const hit = (r.lines || []).find(l => l.pv && l.pv[0] === played);
  if (hit) playedScore = hit.score;
  else {
    const g = new Chess(fen);
    if (tryMove(g, played)) {
      if (g.isCheckmate()) playedScore = { mate: 0, mated: g.turn() };
      else if (g.isDraw() || g.isStalemate()) playedScore = { cp: 0 };
      else { try { playedScore = (await engine.analyse(g.fen(), { movetime: Math.min(500, o.movetime), depth: 14, multipv: 1 })).score; } catch (e) { playedScore = null; } }
    }
  }
  return { lines: r.lines || [], playedScore, depth: r.depth, movetime: o.movetime };
}

/** Structural check for a stored drill (no chess.js): the parts the renderer relies on. */
export function isOwnDrill(d) {
  const p = d && d.payload;
  return !!(d && d.type === OWN_TYPE && typeof d.id === 'string' && isObj(p) && typeof p.fen === 'string'
    && Array.isArray(p.accepted) && p.accepted.length && p.accepted.every(u => typeof u === 'string')
    && (p.line === undefined || Array.isArray(p.line)));
}

/** Grade one move. verdict: 'best' | 'accepted' | 'mate' | 'played' (repeated the game move) | 'wrong'. */
export function gradeOwnGame(Chess, p, uci) {
  const g = new Chess(p.fen);
  const m = tryMove(g, uci);
  const san = u => { const x = tryMove(new Chess(p.fen), u); return x ? x.san : u; };
  const bestSan = san(p.best || p.accepted[0]);
  const acceptedSan = p.accepted.map(san);
  const base = { san: m ? m.san : uci, bestSan, acceptedSan };
  if (p.accepted.includes(uci)) return { ...base, correct: true, verdict: uci === (p.best || p.accepted[0]) ? 'best' : 'accepted' };
  if (m && g.isCheckmate()) return { ...base, correct: true, verdict: 'mate' };
  return { ...base, correct: false, verdict: uci === p.played ? 'played' : 'wrong' };
}

/** "Chris vs Opp, 2024.01.02 (Live Chess)" or '' when nothing is known. */
export function gameLabel(gm) {
  if (!gm) return '';
  const who = gm.white || gm.black ? (gm.white || 'White') + ' vs ' + (gm.black || 'Black') : '';
  const date = gm.date && !/\?/.test(gm.date) ? gm.date : '';
  return [who, date].filter(Boolean).join(', ') + (gm.event ? (who || date ? ' (' + gm.event + ')' : gm.event) : '');
}

/** "12... Nf6" for the game move. */
export function playedLabel(p) {
  const gm = p.game || {};
  const n = gm.moveNumber || parseInt(String(p.fen).split(' ')[5], 10) || 1;
  return n + (turnOfFen(p.fen) === 'w' ? '. ' : '... ') + p.playedSan;
}

/** The post-attempt feedback text for a graded move. */
export function ownFeedback(Chess, p, g) {
  const side = sideName(turnOfFen(p.fen));
  let lineText = '';
  try { lineText = p.line && p.line.length ? formatSanLine(uciLine(Chess, p.fen, p.line)) : ''; } catch (e) { lineText = ''; }
  const others = g.acceptedSan.filter(s => s !== g.bestSan && s !== g.san);
  const title = g.correct ? (g.verdict === 'best' ? 'Correct' : g.verdict === 'mate' ? 'Checkmate' : 'Good move') : g.verdict === 'played' ? 'Same as in your game' : 'Not quite';
  const body = [];
  if (g.verdict === 'best') body.push(g.san + ' is the engine’s top choice' + (p.bestScore ? ' (' + formatScore(p.bestScore) + ')' : '') + '.' + (others.length ? ' ' + joinOr(others) + ' also works.' : ''));
  else if (g.verdict === 'accepted') body.push(g.san + ' is close enough to the engine’s top choice, ' + g.bestSan + '.');
  else if (g.verdict === 'mate') body.push(g.san + ' is checkmate.');
  else {
    body.push((g.verdict === 'played' ? 'You played ' + g.san + ' in the game too.' : g.san + ' isn’t one of the engine’s best moves here.')
      + ' Better was ' + g.bestSan + (p.bestScore ? ' (' + formatScore(p.bestScore) + ')' : '') + '.' + (others.length ? ' ' + joinOr(others) + ' also works.' : ''));
  }
  if (lineText) body.push('Engine line: ' + lineText);
  body.push('In the game, ' + side + ' played ' + playedLabel(p) + (p.playedScore ? ' (' + formatScore(p.playedScore) + ')' : '') + '.');
  if (p.note) body.push('Your note: ' + p.note);
  const label = gameLabel(p.game);
  const theme = p.theme && p.theme !== 'other' ? 'Theme: ' + (THEME_LABELS[p.theme] || p.theme) + '. ' : '';
  return { title, body, fine: theme + (label ? 'From ' + label + '. ' : '') + 'Scores are from White’s side.' };
}
