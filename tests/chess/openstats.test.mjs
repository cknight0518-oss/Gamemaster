import test from 'node:test';
import assert from 'node:assert/strict';
import { openingStats, repertoireStat } from '../../src/chess/openstats.js';

const groups = [{ id: 'g1', lineIds: ['a', 'b'] }, { id: 'g2', lineIds: [] }, { id: 'g3', lineIds: ['c'] }];
const drills = new Map([['a', { type: 'repertoire' }], ['b', { type: 'repertoire' }], ['c', { type: 'repertoire' }]]);
const att = (drillId, o) => ({ drillId, correct: false, mode: 'quick', ...o });

test('repertoireStat: clean line, mistake index, clamping, no group', () => {
  assert.deepEqual(repertoireStat('g1', 12, null, 'white'), { group: 'g1', len: 12, depth: 12, side: 'white' });
  assert.deepEqual(repertoireStat('g1', 12, 5, 'black'), { group: 'g1', len: 12, depth: 5, side: 'black' });
  assert.equal(repertoireStat('g1', 12, 0, 'white').depth, 0);
  assert.equal(repertoireStat('g1', 4, 99, 'white').depth, 4);
  assert.equal(repertoireStat(null, 12, null, 'white'), null);
});

test('openingStats on a hand-built log', () => {
  const log = [
    att('a', { mode: 'practice', correct: true, stat: { group: 'g1', len: 10, depth: 10, side: 'white' } }),
    att('a', { mode: 'practice', stat: { group: 'g1', len: 10, depth: 4, side: 'white' } }),
    att('a', { correct: true, stat: { group: 'g1', len: 10, depth: 10, side: 'white' } }),
    att('b', { stat: { group: 'g1', len: 6, depth: 3, side: 'white' } }),
    att('b', {}),                                   // old attempt without stat: counts for drills only
    att('c', { mode: 'practice', correct: true, stat: { group: 'g3', len: 8, depth: 8, side: 'black' } }),
    att('zzz', { correct: true }),                  // not a line of any group
    att('q1', { mode: 'quick', correct: true }),
  ];
  const s = openingStats(log, groups, drills);
  assert.deepEqual(Object.keys(s).sort(), ['g1', 'g2', 'g3']);
  assert.deepEqual(s.g1.lines.a.book, { n: 3, stayed: 2 });
  assert.deepEqual(s.g1.lines.a.drills, { n: 1, correct: 1 });   // practice games are not drills
  assert.equal(s.g1.lines.a.depth.avg, 8);
  assert.deepEqual(s.g1.lines.b.drills, { n: 2, correct: 0 });
  assert.deepEqual(s.g1.lines.b.book, { n: 1, stayed: 0 });
  assert.deepEqual(s.g1.book, { n: 4, stayed: 2 });
  assert.equal(s.g1.depth.n, 4);
  assert.equal(s.g1.depth.avg, (10 + 4 + 10 + 3) / 4);
  assert.equal(s.g1.depth.len, (10 + 10 + 10 + 6) / 4);
  assert.deepEqual(s.g1.drills, { n: 3, correct: 1 });
  assert.deepEqual(s.g2, { book: { n: 0, stayed: 0 }, depth: { n: 0, avg: 0, len: 0 }, drills: { n: 0, correct: 0 }, lines: {} });
  assert.deepEqual(s.g3.book, { n: 1, stayed: 1 });
  assert.deepEqual(s.g3.drills, { n: 0, correct: 0 });
});

test('openingStats keeps the last 50 attempts per line', () => {
  const log = [];
  for (let i = 0; i < 60; i++) log.push(att('a', { correct: i >= 10, stat: { group: 'g1', len: 4, depth: i >= 10 ? 4 : 0, side: 'white' } }));
  const s = openingStats(log, groups, drills);
  assert.equal(s.g1.lines.a.book.n, 50);
  assert.equal(s.g1.lines.a.book.stayed, 50);
  assert.deepEqual(s.g1.lines.a.drills, { n: 50, correct: 50 });
});

test('openingStats accepts a plain object of drills', () => {
  const s = openingStats([att('a', { correct: true })], groups, { a: { type: 'repertoire' } });
  assert.deepEqual(s.g1.drills, { n: 1, correct: 1 });
});
