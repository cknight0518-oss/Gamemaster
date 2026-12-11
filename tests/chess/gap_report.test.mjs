// tools/gap_report.mjs: the counting functions, and that the report is deterministic.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { conceptGaps, slotGaps, slotTotals, hintCoverage, categoryTotals, thinGroups, buildReport, THIN } from '../../tools/gap_report.mjs';

test('conceptGaps: motif text and examples come from the motif lesson; cards from paragraphs and examples', () => {
  const motifs = { motifs: [{ id: 'fork', body: 'text', examples: [{}] }, { id: 'pin', body: '', examples: [] }] };
  const cards = new Map([['m3', { body: 'para' }]]);
  const concepts = [
    { id: 'fork', kind: 'motif', moduleId: 'm1', title: 'F', examples: [] },
    { id: 'pin', kind: 'motif', moduleId: 'm1', title: 'P', examples: [] },
    { id: 'c1', kind: 'card', moduleId: 'm3', title: 'C1', cardParagraphs: [0], examples: [{}] },
    { id: 'c2', kind: 'card', moduleId: 'm3', title: 'C2', text: '', examples: [] },
    { id: 'op:x', kind: 'opening', moduleId: 'm4', title: 'X', examples: [] },
  ];
  const g = conceptGaps(concepts, motifs, cards);
  assert.deepEqual(g.map(x => [x.id, x.noText, x.noExample]), [['pin', true, true], ['c2', true, true]]);
});

test('slotGaps and slotTotals: overview, wikibooks, and per line notes, chapters and deviations', () => {
  const long = 'x'.repeat(120);
  const groups = [{ id: 'a', name: 'A', side: 'white', first: 'e4', lineIds: ['w07'] }, { id: 'b', name: 'B', side: 'black', first: 'd4', lineIds: [] },
    { id: 'c', name: 'C', side: 'white', first: 'e4', lineIds: ['w01'] }];
  const lineMoves = { w07: ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5', 'd4', 'cxd4', 'Nf3'], w01: ['e4', 'e5'] };
  const lessons = { version: 2, openings: {
    a: { overview: { about: long, plan: long, by: 'claude' }, wikibooks: { text: 'w', source: {} }, lines: {
      w07: { notes: { 1: 'a', 2: 'b', 3: 'c', 4: 'd', 5: 'e', 6: 'f' }, chapters: [{ title: 't', fromPly: 1, toPly: 9, remember: 'r' }],
        deviations: [{ atPly: 6, moves: ['Ne4'], note: 'n' }], by: 'claude' } } },
    c: { overview: { about: 'short', plan: long }, wikibooks: null, lines: {} } } };
  const rows = slotGaps(groups, lessons, lineMoves);
  assert.equal(rows[0].overview, 'ok');
  assert.equal(rows[0].wikibooks, true);
  assert.deepEqual(rows[0].perLine, [{ id: 'w07', notes: 6, plies: 9, chapters: true, deviations: 1 }]);
  assert.equal(rows[1].overview, 'empty'); // a group with no lesson entry at all
  assert.equal(rows[1].wikibooks, false);
  assert.deepEqual(rows[1].perLine, []);
  assert.equal(rows[2].overview, 'thin');
  assert.deepEqual(rows[2].perLine, [{ id: 'w01', notes: 0, plies: 2, chapters: false, deviations: 0 }]);
  assert.deepEqual(slotTotals(rows), { groups: 3, overviewOk: 1, overviewThin: 1, wikibooks: 1, notes: 6, plies: 11, lines: 2, chaptered: 1, deviations: 1 });
});

test('hintCoverage: puzzles by motif tip, notes and explanations by category, multiple choice has no hint step', () => {
  const motifs = { motifs: [{ id: 'fork', missTip: 'tip' }, { id: 'pin', missTip: '' }] };
  const drills = [
    { type: 'tactic', tags: ['fork'], payload: {} }, { type: 'tactic', tags: ['fork'], payload: {} },
    { type: 'tactic', tags: ['pin'], payload: {} }, { type: 'tactic', tags: ['pawnEndgame'], payload: {} },
    { type: 'mate', tags: ['mateIn1'], payload: {} },
    { type: 'endgame', payload: { note: 'n' } }, { type: 'endgame', payload: { note: '' } },
    { type: 'repertoire', payload: { note: 'n' } },
    { type: 'openingRecognition', payload: { aim: 'a' } }, { type: 'openingIntent', payload: { explanation: '' } },
    { type: 'ownGame', payload: {} },
  ];
  const rows = hintCoverage(drills, motifs);
  const row = (c, t) => rows.find(r => r.category === c && r.theme === t);
  assert.deepEqual([row('tactic', 'fork').drills, row('tactic', 'fork').hint], [2, 2]);
  assert.equal(row('tactic', 'pin').hint, 0);
  assert.equal(row('tactic', 'pawnEndgame').hint, 0);
  assert.equal(row('mate', 'mateIn1').hint, 0);
  const t = categoryTotals(rows);
  assert.deepEqual([t.tactic.drills, t.tactic.hint, t.tactic.explanation], [4, 2, 2]);
  assert.deepEqual([t.endgame.drills, t.endgame.hint, t.endgame.explanation], [2, 0, 1]);
  assert.equal(t.openingRecognition.hintApplies, false);
  assert.equal(t.openingIntent.explanation, 0);
  assert.equal(t.ownGame.explanation, 0);
});

test('thinGroups: groups with 0 or 1 lines', () => {
  const g = [{ id: 'a', name: 'A', side: 'white', first: 'e4', lineIds: [] }, { id: 'b', name: 'B', side: 'white', first: 'e4', lineIds: ['1'] }, { id: 'c', name: 'C', side: 'black', first: 'd4', lineIds: ['1', '2'] }];
  assert.deepEqual(thinGroups(g).map(x => [x.id, x.lines]), [['a', 0], ['b', 1]]);
});

test('buildReport is deterministic', () => {
  const read = f => JSON.parse(fs.readFileSync(new URL('../../content/' + f, import.meta.url), 'utf8'));
  const content = {
    puzzles: read('gamemaster_puzzles.json'), endgames: read('endgames.json'), intent: read('intent_questions.json'),
    lessonCards: read('lesson_cards.json'), openings: read('openings_table.json'), repertoire: read('repertoire.json'),
    motifs: read('motif_lessons.json'), concepts: read('concepts.json'), openingLessons: read('opening_lessons.json'),
  };
  const a = buildReport(content), b = buildReport(content);
  assert.equal(a.markdown, b.markdown);
  assert.equal(a.stats.drillsNoConcept, 0);
});
