import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { triesFor, hintFor, checkerFacts, engineReason } from '../../src/chess/explain.js';

const after = (...sans) => { const g = new Chess(); sans.forEach(s => g.move(s)); return g.fen(); };
const SCHOLAR = after('e4', 'e5', 'Bc4', 'Nc6', 'Qh5', 'Nf6');   // White to move: Qxf7# mates

test('triesFor: two tries in sessions and lessons, one in rush and placement', () => {
  assert.equal(triesFor('session'), 2);
  assert.equal(triesFor('lesson'), 2);
  assert.equal(triesFor('rush'), 1);
  assert.equal(triesFor('placement'), 1);
  assert.equal(triesFor(undefined), 1);
});

test('hintFor: content hint first, then check / capture / quiet from the expected move', () => {
  const chk = hintFor(Chess, SCHOLAR, 'h5f7', 'Look at the weak square.');
  assert.equal(chk.square, 'h5');
  assert.equal(chk.text, 'Look at the weak square. Look for a check.');
  assert.equal(hintFor(Chess, SCHOLAR, 'h5f7').text, 'Look for a check.');
  assert.equal(hintFor(Chess, SCHOLAR, 'h5e5').text, 'Look for a check.');     // Qxe5+ captures and checks: check wins
  assert.equal(hintFor(Chess, SCHOLAR, 'c4d5').text, 'Look for a quiet move.');
  assert.equal(hintFor(Chess, '4k3/8/8/3p4/8/8/8/3QK3 w - - 0 1', 'd1d5').text, 'Look for a capture.');
});

test('checkerFacts: a mate puzzle miss names a reply; a hanging piece names the capture', () => {
  const f = checkerFacts(Chess, SCHOLAR, 'h5e5', 'h5f7', null, 'mate');
  assert.deepEqual(f, ['Qxe5+ is not checkmate; Black can answer Nxe5.', 'After Qxe5+, Nxe5 wins your queen.']);
  assert.deepEqual(checkerFacts(Chess, '4k3/8/2p5/3p4/8/8/8/3QK3 w - - 0 1', 'd1d5', 'd1d4', null, 'tactic'), ['After Qxd5, cxd5 wins your queen.']);
  assert.deepEqual(checkerFacts(Chess, '4k3/8/2p5/3p4/8/8/8/3QK3 w - - 0 1', 'd1d4', 'd1d5', null, 'tactic'), []);
});

test('checkerFacts: a defended piece is not "free", and an even trade is not a loss', () => {
  assert.deepEqual(checkerFacts(Chess, '3rk3/8/8/8/8/4P3/8/3QK3 w - - 0 1', 'd1d4', 'd1d2', null, 'tactic'), []);   // Rxd4 exd4
  assert.deepEqual(checkerFacts(Chess, '4k3/8/8/3p4/4P3/8/8/4K3 w - - 0 1', 'e4d5', 'e4e5', null, 'tactic'), []);   // pawn for pawn
});

test('checkerFacts: strict endgame and repertoire', () => {
  const fen = '7k/8/6K1/8/8/8/8/R7 w - - 0 1';
  assert.deepEqual(checkerFacts(Chess, fen, 'a1a2', 'a1a8', { strict: true, accepted: ['a1a8'], goal: 'win' }, 'endgame'),
    ['Only Ra8# keeps the win here (solver-checked).']);
  assert.deepEqual(checkerFacts(Chess, fen, 'a1a2', 'a1a8', { strict: false, accepted: ['a1a8'], goal: 'win' }, 'endgame'), []);
  assert.deepEqual(checkerFacts(Chess, fen, 'a1a2', 'a1a8', { strict: true, accepted: ['a1a8', 'a1a7'], goal: 'draw' }, 'endgame'),
    ['Only Ra8# or Ra7 keep the draw here (solver-checked).']);
  assert.deepEqual(checkerFacts(Chess, new Chess().fen(), 'd2d4', 'e2e4', { side: 'white', moves: ['e4'] }, 'repertoire'), ['d4 is not in your line.']);
});

test('checkerFacts: an illegal move gives nothing', () => {
  assert.deepEqual(checkerFacts(Chess, SCHOLAR, 'a1a8', 'h5f7', null, 'mate'), []);
});

test('engineReason: engine reply and both ratings from the mover side; null when the engine fails', async () => {
  const fenWrong = (() => { const g = new Chess(SCHOLAR); g.move('Qxe5+'); return g.fen(); })();
  const engine = { async analyse(fen) {
    if (fen === fenWrong) return { bestmove: 'c6e5', score: { cp: -900 }, lines: [] };   // White's view
    return { bestmove: null, score: { mate: 0, mated: 'b' }, lines: [] };
  } };
  const txt = await engineReason(Chess, engine, SCHOLAR, 'h5e5', 'h5f7');
  assert.equal(txt, 'The engine answers Nxe5 and rates your move -9.0; the right move rates checkmate.');
  assert.equal(await engineReason(Chess, { analyse() { return Promise.reject(new Error('x')); } }, SCHOLAR, 'h5e5', 'h5f7'), null);
  assert.equal(await engineReason(Chess, engine, SCHOLAR, 'a1a8', 'h5f7'), null);
});

test('checkerFacts: "not checkmate" only when the expected move itself mates', () => {
  const mates = (fen, uci) => { const g = new Chess(fen); g.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] }); return g.isCheckmate(); };
  // mate in 2: Ra7 (quiet) then Rb8#; Rb8+ is a wrong, checking first move
  const M2 = '6k1/8/8/8/8/8/R7/1R4K1 w - - 0 1';
  assert.equal(mates(M2, 'a2a7'), false);
  assert.equal(mates(M2, 'b1b8'), false);
  const g = new Chess(M2); g.move('Rb8+'); assert.equal(g.isCheck(), true);
  assert.deepEqual(checkerFacts(Chess, M2, 'b1b8', 'a2a7', null, 'mate'), []);
  // mate in 1: the expected move mates, so the sentence still appears
  assert.equal(mates(SCHOLAR, 'h5f7'), true);
  assert.equal(checkerFacts(Chess, SCHOLAR, 'h5e5', 'h5f7', null, 'mate')[0], 'Qxe5+ is not checkmate; Black can answer Nxe5.');
});
