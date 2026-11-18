import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Chess } from 'chess.js';
import { playLine, legalMoves, chessCoachTools, describeMotifExample, motifShowPlan } from '../../src/chess/lesson.js';
import { normalizeMotifs } from '../../src/chess/index.js';

const fixture = JSON.parse(fs.readFileSync(new URL('../fixtures/motif_lessons.sample.json', import.meta.url)));
const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

test('play_line accepts SAN and UCI, reports final position', () => {
  const r = playLine(Chess, { fen: START, moves: ['e4', 'e7e5', 'Nf3'] });
  assert.equal(r.ok, true);
  assert.deepEqual(r.played, ['e4', 'e5', 'Nf3']);
  assert.equal(r.sideToMove, 'black');
  assert.equal(r.checkmate, false);
});

test('play_line reports the first illegal move and lists legal ones', () => {
  const r = playLine(Chess, { fen: START, moves: ['e4', 'e4'] });
  assert.equal(r.ok, false);
  assert.match(r.error, /Move 2/);
  assert.deepEqual(r.played, ['e4']);
  assert.ok(r.legalMoves.includes('e5'));
});

test('play_line detects fool\'s mate and bad input', () => {
  const r = playLine(Chess, { fen: START, moves: ['f3', 'e5', 'g4', 'Qh4#'] });
  assert.equal(r.ok, true); assert.equal(r.checkmate, true); assert.equal(r.inCheck, true);
  assert.equal(playLine(Chess, { fen: 'garbage', moves: [] }).ok, false);
  assert.equal(playLine(Chess, { fen: START, moves: 'e4' }).ok, false);
});

test('legal_moves lists the 20 opening moves', () => {
  const r = legalMoves(Chess, { fen: START });
  assert.equal(r.ok, true); assert.equal(r.count, 20); assert.ok(r.moves.includes('Nf3'));
  assert.equal(legalMoves(Chess, { fen: 'nope' }).ok, false);
});

test('chessCoachTools has the shape the coach panel expects', () => {
  const tools = chessCoachTools(Chess);
  assert.deepEqual(tools.map(t => t.name), ['play_line', 'legal_moves']);
  for (const t of tools) { assert.equal(typeof t.execute, 'function'); assert.equal(t.inputSchema.type, 'object'); assert.ok(t.description.length > 20); }
  assert.equal(tools[1].execute({ fen: START }).count, 20);
});

test('fixture: normalizeMotifs keeps both motifs and every example is a legal line', () => {
  const n = normalizeMotifs(fixture);
  assert.equal(n.motifs.length, 2);
  assert.equal(normalizeMotifs(null), null);
  assert.equal(normalizeMotifs({ motifs: [] }), null);
  for (const m of n.motifs) {
    assert.ok(m.examples.length >= 1);
    for (const ex of m.examples) {
      const d = describeMotifExample(Chess, ex);
      assert.ok(d, ex.puzzleId);
      assert.equal(d.solution.length, ex.moves.length - 1);
      const plan = motifShowPlan(ex, d.items);
      assert.ok(plan.length >= 1);
      assert.equal(plan[plan.length - 1].upto, ex.moves.length - 1, 'last stop runs to the end');
      assert.equal(plan.reduce((s, p) => s + p.items.length, 0), ex.moves.length - 1, 'plan covers every move once');
    }
  }
});

test('motifShowPlan without steps falls back to solver moves', () => {
  const ex = fixture.motifs[0].examples[0];
  const d = describeMotifExample(Chess, ex);
  const plan = motifShowPlan({ ...ex, steps: [] }, d.items);
  assert.ok(plan.length >= 1);
  assert.equal(plan[0].upto, 1);
});
