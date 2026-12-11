// tools/linecheck/core.mjs: replay, losses from evaluations, explorer counts, verdicts and the report.
import test from 'node:test';
import assert from 'node:assert/strict';
import { replay, scoreToCp, moveLosses, explorerFor, judgeMove, bookDepth, lineLevel, renderReport, fenKey, MATE, deviationLines } from '../../tools/linecheck/core.mjs';

test('replay: legal line gives one ply per move with UCI and mover', () => {
  const r = replay(['e4', 'c5', 'c3']);
  assert.equal(r.error, null);
  assert.deepEqual(r.plies.map(p => [p.uci, p.mover]), [['e2e4', 'w'], ['c7c5', 'b'], ['c2c3', 'w']]);
  assert.equal(r.plies[1].fenBefore, r.plies[0].fenAfter);
});

test('replay: reports the first illegal move by number', () => {
  const r = replay(['e4', 'e5', 'Ke3']);
  assert.equal(r.illegalAt, 2);
  assert.match(r.error, /move 3 \(Ke3\)/);
});

test('scoreToCp: centipawns pass through; mates are large and signed for the side to move', () => {
  assert.equal(scoreToCp('cp', -16), -16);
  assert.equal(scoreToCp('mate', 2), MATE - 2);
  assert.equal(scoreToCp('mate', -3), -MATE + 3);
  assert.equal(scoreToCp('mate', 0), -MATE);
});

test('moveLosses: a move keeps the eval (loss 0) or hands it over (loss = before + after)', () => {
  // +30 for White; after White's good move Black is at -30 (no loss); after a bad move Black is at +200 (loss 230).
  assert.deepEqual(moveLosses([30, -30]), [0]);
  assert.deepEqual(moveLosses([30, 200]), [230]);
  assert.deepEqual(moveLosses([30, -60]), [0]); // a better-than-expected move never counts as a gain
  assert.deepEqual(moveLosses([30, null, 10]), [null, null]);
  assert.deepEqual(moveLosses([MATE - 1, MATE - 1]), [2000]);
});

test('explorerFor: games, share and rank of the played move', () => {
  const d = { white: 50, draws: 30, black: 20, moves: [{ uci: 'g8f6', san: 'Nf6', white: 30, draws: 20, black: 10 }, { uci: 'd7d5', san: 'd5', white: 20, draws: 10, black: 10 }] };
  assert.deepEqual(explorerFor(d, 'd7d5'), { total: 100, games: 40, share: 0.4, rank: 2, top: 'Nf6' });
  assert.equal(explorerFor(d, 'a7a6').games, 0);
  assert.equal(explorerFor(null, 'e2e4'), null);
  const castle = { white: 5, draws: 5, black: 0, moves: [{ uci: 'e1h1', san: 'O-O', white: 5, draws: 5, black: 0 }] };
  assert.equal(explorerFor(castle, 'e1g1', 'O-O').games, 10); // Lichess castles king-takes-rook
});

test('judgeMove: your big loss fails, an opponent mistake only warns, rarity warns, thin positions say nothing', () => {
  assert.equal(judgeMove({ loss: 200, yours: true }).level, 'fail');
  assert.equal(judgeMove({ loss: 100, yours: true }).level, 'warn');
  const opp = judgeMove({ loss: 300, yours: false });
  assert.equal(opp.level, 'warn');
  assert.match(opp.notes[0], /opponent mistake/);
  assert.equal(judgeMove({ loss: 10, yours: true, masters: { total: 1000, games: 20, share: 0.02, top: 'Nf6' } }).level, 'warn');
  assert.match(judgeMove({ loss: 10, yours: true, masters: { total: 1000, games: 0, share: 0, top: 'Nf6' } }).notes[0], /never played.*Nf6/);
  assert.equal(judgeMove({ loss: 10, yours: true, masters: { total: 12, games: 0, share: 0 } }).level, 'ok');
  // the Alekhine (1.6%) is a fine opponent move to study, but would be a rare choice of yours
  assert.equal(judgeMove({ loss: 10, yours: false, masters: { total: 1000, games: 16, share: 0.016 } }).level, 'ok');
  assert.equal(judgeMove({ loss: 10, yours: true, masters: { total: 1000, games: 16, share: 0.016 } }).level, 'warn');
});

test('bookDepth counts the leading plies inside master practice, stopping at a thin position or a rare move', () => {
  const r = (total, games) => ({ masters: { total, games, share: games / total } });
  assert.equal(bookDepth([r(1000, 500), r(500, 300), r(40, 10), r(1000, 500)]), 2);
  assert.equal(bookDepth([r(1000, 500), r(50000, 2), r(2, 2)]), 1);
  assert.equal(bookDepth([r(1000, 0)]), 0);
  assert.equal(bookDepth([{ yours: false, masters: { total: 1000, games: 20, share: 0.02 } }]), 1); // opponent cutoff is 1%
});

test('lineLevel and renderReport', () => {
  const rows = [{ san: 'e4', mover: 'w', yours: true, loss: 0, masters: { total: 100, games: 60, share: 0.6 }, level: 'ok', notes: [] },
    { san: 'g5', mover: 'b', yours: false, loss: 120, masters: { total: 60, games: 0, share: 0 }, level: 'warn', notes: ['x'] }];
  const ok = { id: 'w01', side: 'white', moves: ['e4', 'g5'], rows, bookDepth: 1 };
  ok.level = lineLevel(ok);
  assert.equal(ok.level, 'warn');
  const bad = { id: 'w02', side: 'white', moves: ['Ke2'], rows: [], error: 'move 1 (Ke2) is not legal here' };
  bad.level = lineLevel(bad);
  assert.equal(bad.level, 'fail');
  const md = renderReport([ok, bad], { depth: 18 });
  assert.match(md, /\| w01 \| white \| check \| 1 of 2 \| 2 \|/);
  assert.match(md, /\| 1\.\.\. g5 \| them \| 120 \| 0 \/ 60 \(0%\) \|/);
  assert.match(md, /Illegal: move 1 \(Ke2\)/);
  assert.equal(md, renderReport([ok, bad], { depth: 18 })); // deterministic
});

test('fenKey drops the move counters', () => {
  assert.equal(fenKey('rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1'), 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq -');
});

test('deviationLines: each lesson deviation becomes a line to check, named lineId/dev@ply-move', () => {
  const rep = [{ id: 'w07', side: 'white', moves: ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5'] }];
  const lessons = { openings: { g: { lines: { w07: { deviations: [{ atPly: 6, moves: ['Ne4', 'd3'], note: 'n' }] } } } } };
  assert.deepEqual(deviationLines(rep, lessons), [{ id: 'w07/dev@6-Ne4', side: 'white', moves: ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Ne4', 'd3'], title: 'deviation 3...Ne4' }]);
  const two = { openings: { g: { lines: { w07: { deviations: [{ atPly: 6, moves: ['Ne4', 'd3'] }, { atPly: 6, moves: ['Ng8', 'd4'] }] } } } } };
  const ids = deviationLines(rep, two).map(l => l.id);
  assert.deepEqual(ids, ['w07/dev@6-Ne4', 'w07/dev@6-Ng8']);
  assert.deepEqual(deviationLines(rep, { openings: { g: { lines: { w07: {} } } } }), []);
  assert.deepEqual(deviationLines(rep, null), []);
});
