// Concepts: content/concepts.json, drill tagging, the game object.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createChessGame, normalizeMotifs } from '../../src/chess/index.js';

const read = f => JSON.parse(fs.readFileSync(new URL('../../content/' + f, import.meta.url), 'utf8'));
const content = {
  puzzles: read('gamemaster_puzzles.json'), endgames: read('endgames.json'), intent: read('intent_questions.json'),
  lessonCards: read('lesson_cards.json'), openings: read('openings_table.json'), repertoire: read('repertoire.json'),
  motifs: read('motif_lessons.json'), concepts: read('concepts.json'), openingLessons: read('opening_lessons.json'),
};
const game = createChessGame(content);
const drill = id => game.getDrill(id);

test('every content drill has a concept', () => {
  for (const d of game.drills) {
    assert.ok(d.conceptId, d.id);
    assert.equal(d.conceptIds[d.conceptIds.length - 1], d.conceptId, d.id);
  }
});

test('puzzles with two sel tags carry both concepts', () => {
  let n = 0;
  for (const d of game.drills) {
    if (!d.id.startsWith('p:') || d.tags.length < 2 || d.conceptId === '__example__') continue;
    const same = d.tags.filter(t => game.conceptById(t) && game.conceptById(t).moduleId === d.moduleId);
    for (const t of same) assert.ok(d.conceptIds.includes(t), d.id + ' ' + t);
    n++;
  }
  assert.ok(n > 0);
  const two = game.drills.find(d => d.id.startsWith('p:') && d.moduleId === 'm2' && d.tags.length === 2 && d.conceptId !== '__example__');
  assert.equal(two.conceptIds.length, 2);
});

test('pawn and rook endgame puzzles carry their chain', () => {
  const pawn = game.drills.find(d => d.id.startsWith('p:') && d.tags.includes('pawnEndgame') && d.conceptId !== '__example__');
  assert.deepEqual(pawn.conceptIds, ['m3-kp-win', 'm3-kp-defend']);
  const rook = game.drills.find(d => d.id.startsWith('p:') && d.tags.includes('rookEndgame') && d.moduleId === 'm3');
  assert.deepEqual(rook.conceptIds, ['m3-lucena', 'm3-rook-defend']);
});

test('endgames and openings map to their concepts', () => {
  assert.deepEqual(drill('eg11').conceptIds, ['m3-kp-win', 'm3-kp-defend']);
  assert.deepEqual(drill('eg05').conceptIds, ['m3-kp-special']);
  assert.deepEqual(drill('eg21').conceptIds, ['m3-lucena']);
  assert.deepEqual(drill('eg27').conceptIds, ['m3-lucena', 'm3-rook-defend']);
  assert.deepEqual(drill('w06').conceptIds, ['op:w-e4-c5']);
  assert.deepEqual(drill('b01').conceptIds, ['op:b-e4-italian']);
  const or = game.drills.find(d => d.type === 'openingRecognition');
  assert.deepEqual(or.conceptIds, ['m4-types']);
});

test('example drills are marked and never taught', () => {
  assert.equal(drill('eg20').conceptId, '__example__');
  assert.deepEqual(drill('eg25').conceptIds, ['__example__']);
  for (const m of normalizeMotifs(content.motifs).motifs) for (const e of m.examples) {
    const d = drill('p:' + e.puzzleId);
    if (d) assert.equal(d.conceptId, '__example__', e.puzzleId);
  }
  assert.ok(!game.concepts.some(c => c.id === '__example__'));
});

test('game concepts, groups, lessons, open module', () => {
  assert.equal(game.concepts[0].id, 'fork');
  assert.equal(game.conceptById('m3-lucena').moduleId, 'm3');
  assert.deepEqual(game.conceptsFor('m2').map(c => c.id), ['backRankMate', 'smotheredMate', 'mateIn1', 'mateIn2', 'mateIn3']);
  assert.ok(game.conceptsFor('m4').some(c => c.id === 'op:w-e4-e5' && c.kind === 'opening'));
  assert.equal(game.conceptsFor('m4').filter(c => c.kind === 'opening').length, 18);
  assert.ok(game.openingGroups.length > 18);
  assert.ok(game.openingLessons.openings['w-e4-e5']);
  assert.equal(game.modules.find(m => m.id === 'm4').open, true);
  assert.ok(!game.modules.find(m => m.id === 'm1').open);
});

test('a game without concept content still builds', () => {
  const g = createChessGame({ ...content, concepts: null, openingLessons: null });
  assert.deepEqual(g.concepts, []);
  assert.equal(g.getDrill('eg01').conceptId, undefined);
  assert.equal(g.openingLessons, null);
});
