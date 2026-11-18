import test from 'node:test';
import assert from 'node:assert/strict';
import { figurine, figurineLine } from '../../src/chess/figurine.js';

test('figurine swaps the piece letter for an outline figurine', () => {
  assert.equal(figurine('Nf3'), '♘f3');
  assert.equal(figurine('Qxh7+'), '♕xh7+');
  assert.equal(figurine('Kf8'), '♔f8');
  assert.equal(figurine('Rd8#'), '♖d8#');
  assert.equal(figurine('Bb5'), '♗b5');
});

test('figurine leaves pawn moves, castling and promotions alone', () => {
  assert.equal(figurine('exd5'), 'exd5');
  assert.equal(figurine('O-O'), 'O-O');
  assert.equal(figurine('e8=Q'), 'e8=Q');
  assert.equal(figurine(''), '');
  assert.equal(figurine(null), '');
});

test('figurineLine converts each move of a numbered line', () => {
  assert.equal(figurineLine('1. Ne7+ Kf8 2. Nxc6'), '1. ♘e7+ ♔f8 2. ♘xc6');
  assert.equal(figurineLine('12... Rd8 13. exd5'), '12... ♖d8 13. exd5');
  assert.equal(figurineLine(''), '');
});
