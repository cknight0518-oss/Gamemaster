import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { winChance, moveLoss, classify, formatScore, winPct, pvToSan, gameKey, analyseGame } from '../../src/chess/analysis.js';
import { makeCoachTools } from '../../src/chess/coachtools.js';
import { parsePgn } from '../../src/chess/logic.js';

test('winChance: 0 at 0 cp, symmetric, mate = +-1', () => {
  assert.equal(winChance({ cp: 0 }), 0);
  assert.ok(Math.abs(winChance({ cp: 200 }) + winChance({ cp: -200 })) < 1e-12);
  assert.ok(Math.abs(winChance({ cp: 100 }) - (2 / (1 + Math.exp(-0.368208)) - 1)) < 1e-12);
  assert.equal(winChance({ mate: 3 }), 1); assert.equal(winChance({ mate: -1 }), -1);
  assert.equal(winChance({ mate: 0, mated: 'w' }), -1); assert.equal(winChance({ mate: 0, mated: 'b' }), 1);
});
test('moveLoss uses the mover\'s point of view', () => {
  assert.ok(moveLoss({ cp: 300 }, { cp: -300 }, 'w') > 0.8);
  assert.equal(moveLoss({ cp: 300 }, { cp: -300 }, 'b'), 0);          // good for Black: no loss
  assert.ok(moveLoss({ cp: -300 }, { cp: 300 }, 'b') > 0.8);
  assert.equal(moveLoss({ cp: 0 }, { cp: 500 }, 'w'), 0);              // improving is never a loss
});
test('classify thresholds', () => {
  assert.equal(classify(0.09), null); assert.equal(classify(0.10), 'inaccuracy'); assert.equal(classify(0.199), 'inaccuracy');
  assert.equal(classify(0.20), 'mistake'); assert.equal(classify(0.299), 'mistake'); assert.equal(classify(0.30), 'blunder'); assert.equal(classify(1.5), 'blunder');
});
test('a typical swing: +0.3 to -2.0 for White is a blunder-sized loss', () => {
  const l = moveLoss({ cp: 30 }, { cp: -200 }, 'w');
  assert.ok(l > 0.3, String(l));
});
test('formatScore / winPct', () => {
  assert.equal(formatScore({ cp: 35 }), '+0.35'); assert.equal(formatScore({ cp: -120 }), '-1.20'); assert.equal(formatScore({ cp: 0 }), '0.00');
  assert.equal(formatScore({ mate: 3 }), 'M3'); assert.equal(formatScore({ mate: -2 }), '-M2');
  assert.equal(winPct({ cp: 0 }, 'w'), 50); assert.equal(winPct({ mate: 2 }, 'b'), 0);
});
test('pvToSan converts and stops at an illegal move', () => {
  const r = pvToSan(Chess, new Chess().fen(), ['e2e4', 'e7e5', 'g1f3', 'e8e1']);
  assert.deepEqual(r.san, ['e4', 'e5', 'Nf3']);
});
test('gameKey is stable and sensitive to the moves', () => {
  const a = parsePgn(Chess, '1. e4 e5 2. Nf3'), b = parsePgn(Chess, '1. e4 e5 2. Nc3'), a2 = parsePgn(Chess, '[Event "x"]\n\n1. e4 e5 2. Nf3 *');
  assert.equal(gameKey(a), gameKey(a2)); assert.notEqual(gameKey(a), gameKey(b));
});

test('analyseGame with a scripted engine labels the blunder and counts it', async () => {
  const pgn = '1. e4 e5 2. Qh5 Nc6 3. Qxf7+ *';       // not a real blunder; script the evals instead
  const parsed = parsePgn(Chess, pgn);
  // evals (White view) for positions 0..5: Qh5 drops from +0.25 to -4.00
  const script = [{ cp: 20, best: 'e2e4' }, { cp: 20, best: 'e7e5' }, { cp: 25, best: 'g1f3' }, { cp: -400, best: 'b8c6' }, { cp: -400, best: 'g1f3' }, { cp: -380, best: 'e8f7' }];
  let i = 0;
  const engine = { async analyse(fen) { const s = script[i++]; return { bestmove: s.best, pv: [s.best], score: { cp: s.cp }, depth: 10 }; } };
  const prog = [];
  const res = await analyseGame(engine, parsed, { Chess, onProgress: (d, t) => prog.push([d, t]) });
  assert.equal(prog.length, 6); assert.deepEqual(prog[5], [6, 6]);
  const m2 = res.moves[2];     // 2. Qh5 (should have been Nf3 +0.25 -> -4.00)
  assert.equal(m2.label, 'blunder'); assert.equal(m2.best.san, 'Nf3'); assert.equal(res.counts.w.blunder, 1);
  assert.equal(res.moves[0].label, null); assert.equal(res.moves[0].playedBest, true);
  assert.equal(res.moves[3].label, null);          // Black's reply keeps the advantage
});

test('analyseGame treats checkmate and stalemate positions without the engine and honours cancel', async () => {
  const parsed = parsePgn(Chess, '1. f3 e5 2. g4 Qh4# 0-1');
  let calls = 0;
  const engine = { async analyse() { calls++; return { bestmove: 'e2e4', pv: ['e2e4'], score: { cp: 0 }, depth: 1 }; } };
  const res = await analyseGame(engine, parsed, { Chess });
  assert.equal(calls, 4);                         // 5 positions, the last is checkmate: not sent to the engine
  assert.deepEqual(res.evals[4].score, { mate: 0, mated: 'w' });
  let n = 0;
  await assert.rejects(analyseGame(engine, parsed, { Chess, isCancelled: () => ++n > 2 }), e => e.cancelled === true);
});

test('coach tools: legal_moves, play_line, engine_analyse', async () => {
  const eng = { async ready() { return true; }, async analyse(fen) { return { bestmove: 'e2e4', pv: ['e2e4', 'e7e5', 'zz'], score: { cp: 30 }, depth: 12 }; } };
  const [analyse, play, legal] = makeCoachTools({ Chess, getEngine: () => eng });
  const start = new Chess().fen();
  const lm = await legal.execute({ fen: start });
  assert.equal(lm.count, 20); assert.ok(lm.moves.includes('Nf3'));
  const big = await legal.execute({ fen: '4k3/8/8/8/8/8/QQQQ4/4K3 w - - 0 1' }); assert.ok(big.moves.length <= 60);
  assert.ok((await legal.execute({ fen: 'garbage' })).error);
  const pl = await play.execute({ fen: start, moves: ['e4', 'e7e5', 'Nf3', 'Nc6', 'Bb5'] });
  assert.equal(pl.legal, true); assert.equal(pl.final_fen.split(' ')[1], 'b'); assert.deepEqual(pl.captures, []);
  const mate = await play.execute({ fen: start, moves: ['f3', 'e5', 'g4', 'Qh4#'] });
  assert.equal(mate.result, 'checkmate'); assert.deepEqual(mate.checks, []); // mate is reported as checkmate, not a plain check
  assert.equal(mate.steps[3].checkmate, true);
  const bad = await play.execute({ fen: start, moves: ['e4', 'Ke7'] });
  assert.equal(bad.legal, false); assert.equal(bad.failed_at_index, 1); assert.ok(bad.legal_moves_there.includes('e5'));
  const an = await analyse.execute({ fen: start, movetime: 99999 });
  assert.equal(an.best_move_san, 'e4'); assert.equal(an.eval_white_view, '+0.30'); assert.deepEqual(an.best_line_san, ['e4', 'e5']);
});
