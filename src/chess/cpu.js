// Play the computer: the pure parts (no DOM, no engine). The screen (src/ui/screens/play.js) asks Stockfish for a few
// candidate moves at a shallow depth and lets `pickMove` choose among them like a player of the target rating would:
// strong players nearly always take the best move, weaker ones often take a worse one, and the weakest sometimes play
// any legal move. The target is the user's own rating, which moves after every game like a chess rating.

export const START_RATING = 800;
export const MIN_RATING = 400;
export const MAX_RATING = 2600;
export const CLOCKS = [
  { id: 'none', label: 'No clock' },
  { id: '5+3', label: '5+3', min: 5, inc: 3 },
  { id: '10+5', label: '10+5', min: 10, inc: 5 },
  { id: '15+10', label: '15+10', min: 15, inc: 10 },
];
export const clockById = id => CLOCKS.find(c => c.id === id) || CLOCKS[0];

const clamp = (x, a, b) => Math.max(a, Math.min(b, x));

/** Engine settings and playing style for a target rating. */
export function strength(rating) {
  const r = clamp(Number(rating) || START_RATING, MIN_RATING, MAX_RATING);
  const depth = clamp(Math.round((r - 400) / 150) + 1, 1, 14);
  return {
    rating: r,
    depth,
    movetime: 120 + depth * 40,
    multipv: 5,
    temp: clamp((2400 - r) / 7, 8, 250),          // centipawns: how far below best a move can be and still be picked often
    randomChance: clamp((1200 - r) / 4000, 0, 0.1), // a plain legal move now and then, for the lowest ratings
  };
}

/** A score in White's view ({cp} | {mate}) as centipawns for `color` ('w' | 'b'). Mates count as ±(10000 - plies). */
export function scoreFor(score, color) {
  if (!score) return 0;
  let cp;
  if (score.mate != null) {
    if (score.mate === 0) cp = score.mated === 'w' ? -10000 : 10000;
    else cp = score.mate > 0 ? 10000 - score.mate * 10 : -10000 - score.mate * 10;
  } else cp = score.cp || 0;
  return color === 'b' ? -cp : cp;
}

/**
 * Choose the computer's move.
 * @param lines  engine lines: [{score (White's view), pv: [uci, ...]}], best first
 * @param color  the side to move ('w' | 'b')
 * @param legal  every legal move as uci (for the occasional plain move); may be empty
 * @param str    strength(rating)
 * @param rng    () => [0, 1)
 * @returns uci or null when there is nothing to play
 */
export function pickMove(lines, color, legal, str, rng = Math.random) {
  const cands = (lines || []).filter(l => l && l.pv && l.pv[0]).map(l => ({ uci: l.pv[0], v: scoreFor(l.score, color) }));
  if (legal && legal.length && rng() < str.randomChance) return legal[Math.floor(rng() * legal.length) % legal.length];
  if (!cands.length) return legal && legal.length ? legal[0] : null;
  const best = Math.max(...cands.map(c => c.v));
  // a forced mate is never let slip by a player above beginner level
  if (best >= 9000 && str.rating >= 1200) return cands.find(c => c.v === best).uci;
  const w = cands.map(c => Math.exp(-Math.min(best - c.v, 2000) / str.temp));
  const sum = w.reduce((a, b) => a + b, 0);
  let x = rng() * sum;
  for (let i = 0; i < cands.length; i++) { x -= w[i]; if (x <= 0) return cands[i].uci; }
  return cands[cands.length - 1].uci;
}

/**
 * New rating after a game against an opponent of `opp`. score: 1 win, 0.5 draw, 0 loss.
 * With board help on, a win only counts half (losses and draws count in full).
 * @returns {rating, delta}
 */
export function rateGame(rating, opp, score, { help = false, played = 0 } = {}) {
  const r = Number(rating) || START_RATING;
  const k = played < 10 ? 48 : 32;
  const expected = 1 / (1 + Math.pow(10, ((Number(opp) || r) - r) / 400));
  let delta = k * (score - expected);
  if (help && score === 1) delta /= 2;
  delta = Math.round(delta);
  const next = clamp(r + delta, MIN_RATING, MAX_RATING);
  return { rating: next, delta: next - r };
}

/** How a finished position ended, or null while the game goes on. chess is a chess.js instance. */
export function gameOver(chess) {
  if (chess.isCheckmate()) return { result: chess.turn() === 'w' ? '0-1' : '1-0', reason: 'checkmate' };
  if (chess.isStalemate()) return { result: '1/2-1/2', reason: 'stalemate' };
  if (chess.isInsufficientMaterial()) return { result: '1/2-1/2', reason: 'insufficient material' };
  if (chess.isThreefoldRepetition()) return { result: '1/2-1/2', reason: 'threefold repetition' };
  if (chess.isDrawByFiftyMoves && chess.isDrawByFiftyMoves()) return { result: '1/2-1/2', reason: 'the fifty-move rule' };
  if (chess.isDraw()) return { result: '1/2-1/2', reason: 'a draw' };
  return null;
}

/** 1, 0.5 or 0 for the user, from a PGN result and the user's colour. */
export function userScore(result, userColor) {
  if (result === '1/2-1/2') return 0.5;
  if (result === '1-0') return userColor === 'w' ? 1 : 0;
  if (result === '0-1') return userColor === 'b' ? 1 : 0;
  return 0;
}

const pgnDate = d => `${d.getFullYear()}.${String(d.getMonth() + 1).padStart(2, '0')}.${String(d.getDate()).padStart(2, '0')}`;

/**
 * The game as PGN text that Review a game reads.
 * @param Chess  chess.js constructor
 * @param g      {sans: [san], userColor, rating (computer's), result, reason, clock (id), at (ms), name}
 */
export function buildPgn(Chess, g) {
  const c = new Chess();
  for (const san of g.sans || []) c.move(san);
  const you = g.name || 'You';
  const cpu = `Computer (${g.rating})`;
  const term = g.reason === 'checkmate' || g.reason === 'resignation' || g.reason === 'time' ? 'normal' : g.reason;
  c.setHeader('Event', 'Gamemaster: play the computer');
  c.setHeader('Site', 'Gamemaster');
  c.setHeader('Date', pgnDate(new Date(g.at || Date.now())));
  c.setHeader('White', g.userColor === 'w' ? you : cpu);
  c.setHeader('Black', g.userColor === 'w' ? cpu : you);
  c.setHeader('Result', g.result || '*');
  const clk = clockById(g.clock);
  c.setHeader('TimeControl', clk.min ? `${clk.min * 60}+${clk.inc}` : '-');
  c.setHeader('Termination', g.reason === 'time' ? 'Time forfeit' : g.reason === 'resignation' ? 'Resignation' : cap(term || 'normal'));
  let pgn = c.pgn();
  // chess.js only writes the result token for a finished position; resignations and time forfeits need it too
  if (g.result && !/(1-0|0-1|1\/2-1\/2|\*)\s*$/.test(pgn)) pgn = pgn.replace(/\s*$/, (c.history().length ? ' ' : '') + g.result);
  return pgn;
}

const cap = s => String(s).charAt(0).toUpperCase() + String(s).slice(1);

/** "You won by checkmate" etc., from the user's side. */
export function resultLine(result, reason, userColor) {
  const s = userScore(result, userColor);
  if (s === 0.5) return reason === 'agreement' ? 'Draw by agreement' : `Draw by ${reason}`;
  const how = reason === 'time' ? 'on time' : reason === 'resignation' ? 'by resignation' : 'by ' + reason;
  return (s === 1 ? 'You won ' : 'You lost ') + how;
}

/** Format ms as m:ss (h:mm:ss over an hour; tenths under 10 s). */
export function fmtClock(ms) {
  ms = Math.max(0, ms);
  if (ms < 10000) return (Math.floor(ms / 100) / 10).toFixed(1);
  const s = Math.ceil(ms / 1000);
  const m = Math.floor(s / 60), r = s % 60;
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(r).padStart(2, '0')}` : `${m}:${String(r).padStart(2, '0')}`;
}
