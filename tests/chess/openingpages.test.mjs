import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  lessonFor, pagesFor, pageIndex, pageKey, chapterAt, noteAt, deviationsAt, deviationMoves,
  lineHeading, openingTitle, isYourPly, validateLessonLine,
  testStart, testAutoplay, testAnswer, testSummary,
} from '../../src/chess/openingpages.js';
import { migrateLessons } from '../../tools/migrate_opening_lessons.mjs';

const g = { id: 'w-e4-c5', side: 'white', lineIds: ['w06', 'w07'] };
test('pagesFor: overview, one page per line, test; no lines means overview only', () => {
  assert.deepEqual(pagesFor(g).map(pageKey), ['overview', 'w06', 'w07', 'test']);
  assert.deepEqual(pagesFor(g)[2], { kind: 'line', lineId: 'w07', n: 2 });
  assert.deepEqual(pagesFor({ ...g, lineIds: [] }).map(pageKey), ['overview']);
});
test('pageIndex: by key or number, stale keys fall back to the overview', () => {
  const p = pagesFor(g);
  assert.equal(pageIndex(p, 'w07'), 2); assert.equal(pageIndex(p, 'test'), 3); assert.equal(pageIndex(p, 1), 1);
  assert.equal(pageIndex(p, 'w99'), 0); assert.equal(pageIndex(p, 9), 0); assert.equal(pageIndex(p, undefined), 0);
});
const L = { chapters: [{ title: 'Setup', fromPly: 1, toPly: 3, remember: 'c3 then d4.' }, { title: 'Chase', fromPly: 4, toPly: 6, remember: 'Push e5.' }],
  notes: { 1: 'n1', 5: 'n5' }, deviations: [{ atPly: 6, moves: ['Ne4', 'd3'], note: 'trap' }] };
test('chapterAt, noteAt, deviationsAt', () => {
  assert.deepEqual(chapterAt(L.chapters, 0), { index: 0, count: 2, chapter: L.chapters[0] });
  assert.equal(chapterAt(L.chapters, 4).index, 1);
  assert.equal(chapterAt([], 3), null); assert.equal(chapterAt(undefined, 3), null);
  assert.equal(noteAt(L, 5), 'n5'); assert.equal(noteAt(L, 2), null); assert.equal(noteAt({}, 1), null);
  assert.equal(deviationsAt(L, 6).length, 1); assert.deepEqual(deviationsAt(L, 5), []);
});
test('deviationMoves replaces the move at atPly', () => {
  assert.deepEqual(deviationMoves(['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5'], L.deviations[0]), ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Ne4', 'd3']);
});
test('headings fall back to the data', () => {
  assert.equal(lineHeading({ title: 'Against 2...Nf6' }, { id: 'w07', against: 'x' }), 'Against 2...Nf6');
  assert.equal(lineHeading({}, { id: 'w07', against: 'Sicilian (1...c5), 2...Nf6' }), 'Against Sicilian (1...c5), 2...Nf6');
  assert.equal(lineHeading(undefined, { id: 'w07' }), 'Line w07');
  assert.equal(openingTitle(lessonFor({ openings: {} }, 'x'), { name: 'Sicilian Defense' }), 'Sicilian Defense');
  assert.equal(openingTitle({ overview: { title: 'Sicilian: the Alapin' } }, { name: 'Sicilian Defense' }), 'Sicilian: the Alapin');
});
test('lessonFor fills missing parts; isYourPly by side', () => {
  assert.deepEqual(lessonFor(undefined, 'x'), { overview: {}, wikibooks: null, lines: {} });
  assert.equal(isYourPly(1, 'white'), true); assert.equal(isYourPly(2, 'white'), false);
  assert.equal(isYourPly(2, 'black'), true); assert.equal(isYourPly(1, 'black'), false);
});
test('validateLessonLine: notes in range, chapters cover every ply once, deviations legal and on opponent plies', () => {
  const moves = ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5'];
  assert.deepEqual(validateLessonLine(Chess, moves, L), []);
  assert.match(validateLessonLine(Chess, moves, { notes: { 7: 'x' } })[0], /note.*ply 7/);
  assert.match(validateLessonLine(Chess, moves, { chapters: [{ title: 'a', fromPly: 1, toPly: 4, remember: 'r' }] })[0], /chapters/);
  assert.match(validateLessonLine(Chess, moves, { deviations: [{ atPly: 5, moves: ['d4'], note: 'n' }] })[0], /opponent/);
  assert.match(validateLessonLine(Chess, moves, { deviations: [{ atPly: 6, moves: ['Ke7'], note: 'n' }] })[0], /not legal/);
  assert.match(validateLessonLine(Chess, moves, { deviations: [{ atPly: 6, moves: ['Nd5'], note: 'n' }] })[0], /same as the line/);
});
test('test run as White: answers, two tries, next line, done', () => {
  let s = testStart([{ id: 'a', moves: ['e4', 'c5', 'c3'] }, { id: 'b', moves: ['e4', 'e6'] }], 'white');
  ({ state: s } = testAutoplay(s)); assert.equal(s.ply, 0);
  let r = testAnswer(s, 'd4'); assert.equal(r.outcome, 'retry'); s = r.state;
  r = testAnswer(s, 'e4'); assert.equal(r.outcome, 'right'); s = r.state;
  let a = testAutoplay(s); assert.deepEqual(a.played, ['c5']); s = a.state;
  r = testAnswer(s, 'Nf3'); s = r.state; r = testAnswer(s, 'd4'); assert.equal(r.outcome, 'shown'); s = r.state;
  assert.equal(s.li, 1); assert.equal(s.ply, 0);
  r = testAnswer(s, 'e4'); s = r.state; a = testAutoplay(s); s = a.state;
  assert.equal(s.done, true);
  assert.deepEqual(testSummary(s), [{ id: 'a', right: 0, total: 2 }, { id: 'b', right: 1, total: 1 }]);
});
test('test run as Black: White moves first by itself; castling compares as SAN', () => {
  let s = testStart([{ id: 'k', moves: ['e4', 'e5', 'Nf3', 'Nc6', 'Bc4', 'Nf6', 'O-O', 'Be7', 'Re1', 'O-O', 'c3'] }], 'black');
  const a = testAutoplay(s); assert.deepEqual(a.played, ['e4']); s = a.state;
  for (const san of ['e5', 'Nc6', 'Nf6', 'Be7']) { s = testAnswer(s, san).state; s = testAutoplay(s).state; }
  assert.equal(testAnswer(s, 'O-O').outcome, 'right');
  s = testAutoplay(testAnswer(s, 'O-O').state).state; // line ends on White's c3: done
  assert.equal(s.done, true);
});
test('migrateLessons: recognition becomes wikibooks text with its source; the rest of v1 is dropped', () => {
  const src = { page: 'P', url: 'u', revision: 'r', title: 'T', slots: ['recognition', 'mainLines.w06'] };
  const v2 = migrateLessons({ version: 1, openings: {
    a: { recognition: 'Rec', objectives: '', mainLines: { w06: 'History' }, counters: { w06: '' }, sources: [src] },
    b: { recognition: '', objectives: '', mainLines: {}, counters: {}, sources: [] } } });
  assert.equal(v2.version, 2);
  assert.deepEqual(v2.openings.a, { overview: {}, wikibooks: { text: 'Rec', source: { page: 'P', url: 'u', revision: 'r', title: 'T' } }, lines: {} });
  assert.deepEqual(v2.openings.b, { overview: {}, wikibooks: null, lines: {} });
});
