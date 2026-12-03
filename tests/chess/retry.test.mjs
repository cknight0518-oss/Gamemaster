import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import { createPuzzleMachine, createRepertoireMachine } from '../../src/chess/logic.js';

const after = (...sans) => { const g = new Chess(); sans.forEach(s => g.move(s)); return g.fen(); };
// Black's Nf6 is the opponent's setup move; White then mates with Qxf7#.
const PUZZLE = { fen: after('e4', 'e5', 'Bc4', 'Nc6', 'Qh5'), moves: ['g8f6', 'h5f7'] };

test('puzzle machine: retry() takes a wrong move back and the solution is accepted', () => {
  const m = createPuzzleMachine(Chess, PUZZLE);
  m.setup();
  const before = m.fen();
  const r = m.userMove('h5e5');
  assert.equal(r.type, 'wrong');
  assert.equal(m.status, 'failed');
  assert.equal(m.retry(), before);
  assert.equal(m.fen(), before);
  assert.equal(m.status, 'playing');
  assert.equal(m.failedAt, null);
  const ok = m.userMove('h5f7');
  assert.equal(ok.type, 'correct');
  assert.equal(m.status, 'solved');
  const d = m.detail();
  assert.equal(d.retries, 1);
  assert.deepEqual(d.movesPlayed, ['h5e5', 'h5f7']);
});

test('puzzle machine: retry() does nothing unless the last move was wrong; a second wrong move fails', () => {
  const m = createPuzzleMachine(Chess, PUZZLE);
  m.setup();
  assert.equal(m.retry(), null);
  m.userMove('h5e5');
  m.retry();
  assert.equal(m.userMove('h5h6').type, 'wrong');
  assert.equal(m.status, 'failed');
  assert.equal(m.detail().failedAt, 1);
});

test('repertoire machine: check() judges without playing; retry() keeps the position and counts a mistake', () => {
  const m = createRepertoireMachine(Chess, { side: 'white', moves: ['e4', 'e5', 'Nf3'] });
  m.start();
  assert.equal(m.check('d2d4'), 'wrong');
  assert.equal(m.check('e2e4'), 'correct');
  assert.equal(m.check('a1a8'), 'illegal');
  assert.equal(m.idx, 0);
  const fen = m.fen();
  assert.equal(m.retry('d2d4'), fen);
  assert.equal(m.fen(), fen);
  assert.deepEqual(m.mistakes, [0]);
  const r = m.userMove('e2e4');
  assert.equal(r.type, 'correct');
  assert.equal(m.correct(), false);               // a slip is still a slip
  assert.equal(m.retried, 1);
});

test('repertoire machine: a second wrong move on a retried ply counts the mistake once', () => {
  const m = createRepertoireMachine(Chess, { side: 'white', moves: ['e4', 'e5'] });
  m.start();
  m.retry('d2d4');
  const r = m.userMove('c2c4');
  assert.equal(r.type, 'wrong');
  assert.deepEqual(m.mistakes, [0]);
});
