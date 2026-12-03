import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { threatenedSquares, captureVerdicts } from '../../src/chess/boardhelp.js';
import {
  strength, pickMove, rateGame, gameOver, userScore, buildPgn, resultLine, fmtClock, scoreFor, START_RATING,
} from '../../src/chess/cpu.js';
import { parsePgn } from '../../src/chess/logic.js';
import { undoPlan, replyStale } from '../../src/chess/play.js';

// ---- board help ----

test('threats: an undefended piece that is attacked is ringed', () => {
  // a white knight on d4 attacked by a black pawn on e5
  const fen = '4k3/8/8/4p3/3N4/8/8/4K3 w - - 0 1';
  assert.deepEqual(threatenedSquares(Chess, fen, 'w'), ['d4']);
  assert.deepEqual(threatenedSquares(Chess, fen, 'b'), []); // a knight on d4 does not attack e5
});

test('threats: a defended piece attacked by an equal piece is not ringed; by a cheaper one it is', () => {
  // white knight d4 defended by pawn c3, attacked by black knight f5 (equal): safe
  assert.deepEqual(threatenedSquares(Chess, '4k3/8/8/5n2/3N4/2P5/8/4K3 w - - 0 1', 'w'), []);
  // white rook d4 defended by pawn c3, attacked by black knight f5 (cheaper): threatened
  assert.deepEqual(threatenedSquares(Chess, '4k3/8/8/5n2/3R4/2P5/8/4K3 w - - 0 1', 'w'), ['d4']);
});

test('threats: a king in check is ringed; bad fens give nothing', () => {
  assert.deepEqual(threatenedSquares(Chess, '4k3/8/8/8/8/8/8/r3K3 w - - 0 1', 'w'), ['e1']);
  assert.deepEqual(threatenedSquares(Chess, 'not a fen', 'w'), []);
});

test('captures: safe when the target is undefended or worth as much, risky otherwise', () => {
  // queen d1: black pawn d5 defended by pawn e6, black knight a4 undefended
  const fen = '4k3/8/4p3/3p4/n7/8/8/3QK3 w - - 0 1';
  const c = new Chess(fen);
  const moves = c.moves({ verbose: true, square: 'd1' });
  const v = Object.fromEntries(captureVerdicts(Chess, fen, moves).map(x => [x.to, x.safe]));
  assert.equal(v.d5, false); // queen takes a defended pawn: risky
  assert.equal(v.a4, true);  // undefended knight: safe
  // a pawn taking a defended knight is still an even-or-better trade
  const fen2 = '4k3/8/2p5/3n4/4P3/8/8/4K3 w - - 0 1';
  const m2 = new Chess(fen2).moves({ verbose: true, square: 'e4' });
  assert.deepEqual(captureVerdicts(Chess, fen2, m2), [{ to: 'd5', safe: true }]);
});

// ---- computer opponent ----

test('strength grows with rating', () => {
  const lo = strength(800), hi = strength(2000);
  assert.ok(lo.depth < hi.depth);
  assert.ok(lo.temp > hi.temp);
  assert.ok(lo.randomChance > 0 && hi.randomChance === 0);
  assert.equal(strength(undefined).rating, START_RATING);
});

test('pickMove: strong play takes the best move, weak play spreads out, forced mates are kept above 1200', () => {
  const lines = [
    { score: { cp: 300 }, pv: ['e2e4'] },
    { score: { cp: 0 }, pv: ['d2d4'] },
    { score: { cp: -400 }, pv: ['a2a3'] },
  ];
  let seq = 0;
  const rng = () => { seq = (seq + 0.137) % 1; return seq; };
  const count = (r, n = 400) => { const c = {}; for (let i = 0; i < n; i++) { const m = pickMove(lines, 'w', [], strength(r), rng); c[m] = (c[m] || 0) + 1; } return c; };
  const strong = count(2400), weak = count(800);
  assert.ok((strong.e2e4 || 0) > 390, JSON.stringify(strong));
  assert.ok((weak.d2d4 || 0) > 40, JSON.stringify(weak));
  // Black's view flips the scores
  assert.equal(pickMove(lines, 'b', [], strength(2600), () => 0.5), 'a2a3');
  const mate = [{ score: { mate: 2 }, pv: ['h5f7'] }, { score: { cp: 900 }, pv: ['g1f3'] }];
  for (let i = 0; i < 20; i++) assert.equal(pickMove(mate, 'w', [], strength(1300), Math.random), 'h5f7');
  assert.equal(pickMove([], 'w', ['a2a3'], strength(800), () => 0.99), 'a2a3');
  assert.equal(pickMove([], 'w', [], strength(800), () => 0.5), null);
});

test('scoreFor: mates outrank any centipawns', () => {
  assert.ok(scoreFor({ mate: 3 }, 'w') > scoreFor({ cp: 2000 }, 'w'));
  assert.ok(scoreFor({ mate: -3 }, 'b') > 9000);
  assert.equal(scoreFor({ mate: 0, mated: 'b' }, 'w'), 10000);
});

test('rateGame: wins go up, losses down, help halves a win only', () => {
  const win = rateGame(800, 800, 1, { played: 20 });
  const loss = rateGame(800, 800, 0, { played: 20 });
  const helped = rateGame(800, 800, 1, { help: true, played: 20 });
  const helpedLoss = rateGame(800, 800, 0, { help: true, played: 20 });
  assert.equal(win.delta, 16);
  assert.equal(loss.delta, -16);
  assert.equal(helped.delta, 8);
  assert.equal(helpedLoss.delta, -16);
  assert.equal(rateGame(800, 800, 1, { played: 0 }).delta, 24); // faster at first
  assert.equal(rateGame(800, 800, 0.5).delta, 0);
  assert.equal(rateGame(400, 400, 0, { played: 50 }).rating, 400); // floor
});

test('gameOver, userScore and resultLine', () => {
  const mate = new Chess();
  for (const m of ['f3', 'e5', 'g4', 'Qh4#']) mate.move(m);
  assert.deepEqual(gameOver(mate), { result: '0-1', reason: 'checkmate' });
  assert.equal(gameOver(new Chess()), null);
  assert.deepEqual(gameOver(new Chess('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1')), { result: '1/2-1/2', reason: 'stalemate' });
  assert.equal(userScore('0-1', 'b'), 1);
  assert.equal(userScore('0-1', 'w'), 0);
  assert.equal(userScore('1/2-1/2', 'w'), 0.5);
  assert.equal(resultLine('0-1', 'checkmate', 'b'), 'You won by checkmate');
  assert.equal(resultLine('0-1', 'time', 'w'), 'You lost on time');
  assert.equal(resultLine('1-0', 'resignation', 'b'), 'You lost by resignation');
  assert.equal(resultLine('1/2-1/2', 'stalemate', 'w'), 'Draw by stalemate');
});

test('buildPgn: headers, result, and Review a game can read it back', () => {
  const g = { sans: ['e4', 'e5', 'Nf3', 'Nc6'], userColor: 'w', rating: 850, result: '0-1', reason: 'resignation', clock: '10+5', at: Date.UTC(2026, 10, 18, 12), name: 'Chris' };
  const pgn = buildPgn(Chess, g);
  assert.match(pgn, /\[White "Chris"\]/);
  assert.match(pgn, /\[Black "Computer \(850\)"\]/);
  assert.match(pgn, /\[Result "0-1"\]/);
  assert.match(pgn, /\[TimeControl "600\+5"\]/);
  assert.match(pgn, /\[Termination "Resignation"\]/);
  assert.match(pgn, /2\. Nf3 Nc6 0-1\s*$/);
  const r = parsePgn(Chess, pgn);
  assert.ok(r.ok, JSON.stringify(r));
  assert.equal(r.moves.length, 4);
  // a finished mate: one result token only
  const mate = buildPgn(Chess, { sans: ['f3', 'e5', 'g4', 'Qh4#'], userColor: 'b', rating: 800, result: '0-1', reason: 'checkmate', clock: 'none' });
  assert.equal((mate.match(/0-1/g) || []).length, 2); // header + movetext
  assert.match(mate, /\[TimeControl "-"\]/);
});

test('fmtClock', () => {
  assert.equal(fmtClock(300000), '5:00');
  assert.equal(fmtClock(61000), '1:01');
  assert.equal(fmtClock(9540), '9.5');
  assert.equal(fmtClock(-5), '0.0');
  assert.equal(fmtClock(3725000), '1:02:05');
});

// ---- undo against the computer ----

test('undoPlan: the computer is thinking takes back only the user move', () => {
  assert.equal(undoPlan(1, 'w', 'b', true), 1);   // 1.e4, computer thinking
  assert.equal(undoPlan(2, 'b', 'w', true), 1);   // computer opened, user replied, computer thinking
  assert.equal(undoPlan(0, 'w', 'w', true), 0);   // nothing played
  assert.equal(undoPlan(1, 'b', 'w', true), 0);   // the computer opened; the user has not moved
});

test('undoPlan: the user to move takes back the computer reply and their own move', () => {
  assert.equal(undoPlan(2, 'w', 'w', false), 2);
  assert.equal(undoPlan(6, 'w', 'w', false), 2);
  assert.equal(undoPlan(3, 'b', 'b', false), 2);
  assert.equal(undoPlan(1, 'b', 'b', false), 0);  // only the computer's opening move
  assert.equal(undoPlan(0, 'w', 'w', false), 0);
});

test('replyStale: a reply that arrives after an undo is ignored', () => {
  const fen = 'x';
  assert.equal(replyStale({ dead: false, over: null, my: 3, token: 3, fen, nowFen: fen }), false);
  assert.equal(replyStale({ dead: false, over: null, my: 3, token: 4, fen, nowFen: fen }), true);   // token bumped by undo
  assert.equal(replyStale({ dead: false, over: null, my: 3, token: 3, fen, nowFen: 'y' }), true);   // position changed
  assert.equal(replyStale({ dead: true, over: null, my: 3, token: 3, fen, nowFen: fen }), true);
  assert.equal(replyStale({ dead: false, over: { result: '1-0' }, my: 3, token: 3, fen, nowFen: fen }), true);
});
