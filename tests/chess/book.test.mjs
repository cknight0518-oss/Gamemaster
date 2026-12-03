import test from 'node:test';
import assert from 'node:assert/strict';
import { pickLine, bookStep, createBook, practiceAttempt } from '../../src/chess/book.js';

const L = [
  { id: 'a', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'] },
  { id: 'b', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5'] },
  { id: 'c', moves: ['e4', 'e5', 'f4'] },
];
const att = id => ({ drillId: id, mode: 'practice' });

test('pickLine: fewest practice attempts wins; other modes do not count; ties follow rng', () => {
  const g = { lineIds: ['a', 'b', 'c'] };
  assert.equal(pickLine(g, [att('a'), att('b')], () => 0), 'c');
  assert.equal(pickLine(g, [att('a'), { drillId: 'b', mode: 'session' }, att('c')], () => 0), 'b');
  assert.equal(pickLine(g, [], () => 0), 'a');
  assert.equal(pickLine(g, [], () => 0.999), 'c');
  assert.equal(pickLine({ lineIds: [] }, [], () => 0), null);
  // rotation: every line is visited before any repeats
  const log = []; const seen = [];
  for (let i = 0; i < 6; i++) { const id = pickLine(g, log, () => 0); seen.push(id); log.push(att(id)); }
  assert.deepEqual(seen, ['a', 'b', 'c', 'a', 'b', 'c']);
});

test('bookStep: follows the current line, gives the next move', () => {
  assert.deepEqual(bookStep(L, 'a', []), { inBook: true, current: 'a', next: 'e4', expected: 'e4' });
  assert.deepEqual(bookStep(L, 'a', ['e4', 'e5']), { inBook: true, current: 'a', next: 'Nf3', expected: 'Nf3' });
});

test('bookStep: switches line on a branch, keeps the current line while it agrees', () => {
  assert.equal(bookStep(L, 'a', ['e4', 'e5', 'f4']).current, 'c');
  assert.equal(bookStep(L, 'a', ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5']).current, 'b');
  assert.equal(bookStep(L, 'b', ['e4', 'e5', 'Nf3']).current, 'b');
});

test('bookStep: end of a line, and deviation', () => {
  assert.deepEqual(bookStep(L, 'a', L[0].moves), { inBook: true, current: 'a', next: null, expected: null });
  assert.deepEqual(bookStep(L, 'a', ['e4', 'c5']), { inBook: false, current: null, next: null, expected: null });
  assert.equal(bookStep(L, 'a', [...L[0].moves, 'O-O']).inBook, false);
});

test('book phase: completing a line resolves once', () => {
  const b = createBook(L, 'a');
  const sans = ['e4'];
  assert.equal(b.afterMove(sans, true).event, null);
  sans.push(b.computerMove(sans));
  sans.push('Nf3', 'Nc6');
  assert.equal(b.afterMove(sans, false).event, null);
  sans.push('Bc4');
  const r = b.afterMove(sans, true);
  assert.equal(r.status, 'complete');
  assert.deepEqual(r.event, { type: 'complete', lineId: 'a', depth: 5, len: 5, bookSan: null });
  assert.equal(b.afterMove(sans, true).event, null);
});

test('book phase: deviation names the book move; one event even after a take-back and later play', () => {
  const b = createBook(L, 'a');
  const events = [];
  let r = b.afterMove(['e4'], true); assert.equal(r.status, 'in');
  r = b.afterMove(['e4', 'c5'], true);
  assert.equal(r.status, 'off'); assert.equal(r.bookSan, 'e5');
  assert.deepEqual(r.event, { type: 'deviate', lineId: 'a', depth: 1, len: 5, bookSan: 'e5' });
  events.push(r.event);
  assert.equal(b.active, false);
  b.rewind(['e4']);                       // took it back
  assert.equal(b.active, true);
  r = b.afterMove(['e4', 'd5'], true);    // deviates again
  assert.equal(r.status, 'off'); events.push(r.event);
  b.rewind(['e4']);
  r = b.afterMove(['e4', 'e5', 'Nf3', 'Nc6', 'Bc4'], true);   // then plays the whole line
  assert.equal(r.status, 'complete'); events.push(r.event);
  assert.equal(events.filter(Boolean).length, 1);
});

test('book phase: computer gets book moves only while in book; stop ends the book', () => {
  const b = createBook(L, 'a');
  assert.equal(b.computerMove([]), 'e4');
  assert.equal(b.computerMove(['e4', 'e5']), 'Nf3');
  assert.equal(b.computerMove(['e4', 'e6']), null);
  assert.equal(b.active, false);
  const c = createBook(L, 'a'); c.stop();
  assert.equal(c.computerMove([]), null);
});

test('practiceAttempt: the logged shape', () => {
  const a = practiceAttempt({ type: 'deviate', lineId: 'a', depth: 3, len: 5, bookSan: 'e5' }, { id: 'w-e4-e5' }, 'white', 'id1', 99);
  assert.deepEqual(a, { id: 'id1', drillId: 'a', moduleId: 'practice', tags: [], correct: false, timeMs: 0, at: 99, mode: 'practice', stat: { group: 'w-e4-e5', len: 5, depth: 3, side: 'white' } });
  assert.equal(practiceAttempt({ type: 'complete', lineId: 'a', depth: 5, len: 5 }, { id: 'g' }, 'black', 'i', 1).correct, true);
});
