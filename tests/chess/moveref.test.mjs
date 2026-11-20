import { test } from 'node:test';
import assert from 'node:assert/strict';
import { userSide, splitMoveRefs, readableMoveRefs } from '../../src/chess/moveref.js';

test('userSide: games from Play the computer', () => {
  assert.equal(userSide({ White: 'Computer (1200)', Black: 'Chris' }), 'b');
  assert.equal(userSide({ White: 'You', Black: 'Computer (950)' }), 'w');
});

test('userSide: profile name, case-insensitive; unknown otherwise', () => {
  assert.equal(userSide({ White: 'magnus', Black: 'chrisk' }, 'ChrisK'), 'b');
  assert.equal(userSide({ White: 'ChrisK', Black: 'x' }, 'chrisk'), 'w');
  assert.equal(userSide({ White: 'a', Black: 'b' }, 'chrisk'), null);
  assert.equal(userSide({ White: 'a', Black: 'b' }), null);
  assert.equal(userSide({}), null);
});

const moves = [
  { moveNumber: 1, color: 'w', san: 'e4' }, { moveNumber: 1, color: 'b', san: 'e5' },
  { moveNumber: 2, color: 'w', san: 'Nf3' }, { moveNumber: 2, color: 'b', san: 'Nc6' },
  { moveNumber: 3, color: 'w', san: 'Bb5' }, { moveNumber: 3, color: 'b', san: 'Nxe4?' },
];
const headers = { White: 'Computer (1200)', Black: 'Chris' };

test('splitMoveRefs: dotted references become words and link to the game move', () => {
  const parts = splitMoveRefs('After 3...Nxe4 White has 4. Qe2 instead of 3. Bb5.', { moves, side: 'b', headers });
  const refs = parts.filter(p => typeof p !== 'string');
  assert.deepEqual(refs.map(r => r.label), ['your move 3, ♘xe4', 'the computer’s move 4, ♕e2', 'the computer’s move 3, ♗b5']);
  assert.deepEqual(refs.map(r => r.ply), [6, null, 5]);
});

test('splitMoveRefs: without a known side it names White and Black; ellipsis and spaces', () => {
  const t = readableMoveRefs('2… Nc6 then 2.Nf3 and 1. e4', { moves });
  assert.equal(t, 'Black’s move 2, ♘c6 then White’s move 2, ♘f3 and White’s move 1, e4');
});

test('splitMoveRefs: no doubled owner, castling, checks, plain text untouched', () => {
  assert.equal(readableMoveRefs('Black’s 3...Nxe4 was a mistake', { moves }), 'Black’s move 3, ♘xe4 was a mistake');
  assert.equal(readableMoveRefs('Then 5. O-O-O+ wins', {}), 'Then White’s move 5, O-O-O+ wins');
  assert.equal(readableMoveRefs('Rated 1500. Nice game, 3 pawns up.', {}), 'Rated 1500. Nice game, 3 pawns up.');
  assert.equal(readableMoveRefs('', {}), '');
});
