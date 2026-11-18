// Drills from the user's own games: accepted-move margin, creation from a position + (stubbed) engine result,
// grading, feedback text, and the chess game's setUserDrills.
import test from 'node:test';
import assert from 'node:assert/strict';
import { Chess } from 'chess.js';
import {
  acceptedFromLines, buildOwnDrill, gradeOwnGame, ownFeedback, analyseForDrill, suggestTheme, isOwnDrill, tagsFor, gameLabel, MARGIN,
} from '../../src/chess/owndrills.js';
import { createChessGame } from '../../src/chess/index.js';
import { parsePgn } from '../../src/chess/logic.js';

// 1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6?? 4. Qxf7#  -- the drill is the position before 3...Nf6, Black to move
const PGN = '[Event "Live Chess"]\n[Date "2026.11.15"]\n[White "Chris"]\n[Black "Opp"]\n[Result "1-0"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0';
const parsed = parsePgn(Chess, PGN);
const MOVE = parsed.moves[5]; // 3...Nf6
const FEN = MOVE.before;
const line = (pv, score, depth = 18) => ({ multipv: 0, depth, pv, score });
// White-view scores: Black is to move, so a smaller number is better for Black
const LINES = [line(['g7g6', 'h5f3', 'g8f6'], { cp: 10 }), line(['d8e7'], { cp: 35 }), line(['d8f6'], { cp: 90 }), line(['g8h6'], { cp: 200 })];

test('acceptedFromLines: best plus anything within the margin, from the mover\'s point of view', () => {
  assert.deepEqual(acceptedFromLines(LINES, 'b').map(a => a.uci), ['g7g6', 'd8e7']); // 25 cp worse: in; 80: out
  // same numbers for White to move flip which moves are close
  const w = [line(['e2e4'], { cp: 100 }), line(['d2d4'], { cp: 61 }), line(['c2c4'], { cp: 59 })];
  assert.deepEqual(acceptedFromLines(w, 'w').map(a => a.uci), ['e2e4', 'd2d4']);
  assert.equal(MARGIN.cp, 40);
  // a forced mate: other forced mates count, a big cp edge does not
  const m = [line(['h5f7'], { mate: 1 }), line(['c4f7'], { mate: 3 }), line(['d2d3'], { cp: 900 })];
  assert.deepEqual(acceptedFromLines(m, 'w').map(a => a.uci), ['h5f7', 'c4f7']);
  // lopsided position: within the win-chance margin even if more than 40 cp apart
  const big = [line(['a2a3'], { cp: 900 }), line(['b2b3'], { cp: 820 }), line(['c2c3'], { cp: 300 })];
  assert.deepEqual(acceptedFromLines(big, 'w').map(a => a.uci), ['a2a3', 'b2b3']);
  assert.deepEqual(acceptedFromLines([], 'w'), []);
  assert.deepEqual(acceptedFromLines([line([], { cp: 0 })], 'w'), []);
});

test('buildOwnDrill: the position before the move, mover to play, accepted set + engine line stored with it', () => {
  const engine = { lines: LINES, playedScore: { mate: 1 }, depth: 18, movetime: 1500 };
  const r = buildOwnDrill(Chess, { fen: FEN, played: MOVE.uci, engine, theme: 'mateIn1', note: '  missed the mate threat on f7  ', headers: parsed.headers, move: MOVE });
  assert.equal(r.ok, true, r.message);
  const d = r.drill;
  assert.deepEqual([d.moduleId, d.type, d.difficulty], ['own', 'ownGame', null]);
  assert.deepEqual(d.tags, ['mateIn1', 'ownGame']);
  assert.ok(isOwnDrill({ ...d, id: 'u:x' }));
  const p = d.payload;
  assert.equal(p.fen, FEN);
  assert.equal(p.fen.split(' ')[1], 'b', 'Black (who played Nf6) is to move');
  assert.deepEqual([p.played, p.playedSan, p.best], ['g8f6', 'Nf6', 'g7g6']);
  assert.deepEqual(p.accepted, ['g7g6', 'd8e7']);
  assert.deepEqual(p.line, ['g7g6', 'h5f3', 'g8f6']);
  assert.deepEqual(p.bestScore, { cp: 10 });
  assert.deepEqual(p.playedScore, { mate: 1 });
  assert.equal(p.note, 'missed the mate threat on f7');
  assert.deepEqual(p.game, { white: 'Chris', black: 'Opp', date: '2026.11.15', event: 'Live Chess', result: '1-0', moveNumber: 3, color: 'b', ply: 6 });
  assert.deepEqual(p.engine, { depth: 18, movetime: 1500, marginCp: 40 });
  assert.deepEqual(r.info.acceptedSan, ['g6', 'Qe7']);
  assert.equal(r.info.lineText, '3... g6 4. Qf3 Nf6');
  assert.ok(JSON.stringify(d).length < 1200, 'small enough for the account shards');
  // unknown theme falls back to "other", which is not a tag
  const o = buildOwnDrill(Chess, { fen: FEN, played: MOVE.uci, engine, theme: 'nonsense', note: 'x'.repeat(500) });
  assert.deepEqual([o.drill.payload.theme, o.drill.tags], ['other', ['ownGame']]);
  assert.equal(o.drill.payload.note.length, 300);
  assert.deepEqual(tagsFor('other'), ['ownGame']);
});

test('buildOwnDrill refuses: the played move was already best (or within the margin), no engine result, illegal move', () => {
  const best = buildOwnDrill(Chess, { fen: FEN, played: 'g7g6', engine: { lines: LINES } });
  assert.deepEqual([best.ok, best.reason], [false, 'best']);
  assert.match(best.message, /top choice.*nothing to drill/);
  const close = buildOwnDrill(Chess, { fen: FEN, played: 'd8e7', engine: { lines: LINES } });
  assert.deepEqual([close.ok, close.reason], [false, 'best']);
  assert.match(close.message, /within 0\.4 pawns/);
  for (const engine of [null, { lines: [] }, { lines: [line([], null)] }]) {
    const r = buildOwnDrill(Chess, { fen: FEN, played: MOVE.uci, engine });
    assert.deepEqual([r.ok, r.reason], [false, 'noengine']);
  }
  assert.equal(buildOwnDrill(Chess, { fen: FEN, played: 'e1e8', engine: { lines: LINES } }).reason, 'invalid');
});

test('suggestTheme names a short forced mate, otherwise "other"', () => {
  assert.equal(suggestTheme([line(['h5f7'], { mate: 1 })], 'w'), 'mateIn1');
  assert.equal(suggestTheme([line(['h5f7'], { mate: -2 })], 'b'), 'mateIn2');
  assert.equal(suggestTheme([line(['h5f7'], { mate: 5 })], 'w'), 'other');
  assert.equal(suggestTheme(LINES, 'b'), 'other');
});

test('gradeOwnGame + feedback: right, close enough, the game move again, wrong; the theme only shows afterwards', () => {
  const p = buildOwnDrill(Chess, { fen: FEN, played: MOVE.uci, engine: { lines: LINES, playedScore: { mate: 1 } }, theme: 'mateIn1', note: 'saw it too late', headers: parsed.headers, move: MOVE }).drill.payload;
  const best = gradeOwnGame(Chess, p, 'g7g6');
  assert.deepEqual([best.correct, best.verdict, best.san], [true, 'best', 'g6']);
  const close = gradeOwnGame(Chess, p, 'd8e7');
  assert.deepEqual([close.correct, close.verdict], [true, 'accepted']);
  const again = gradeOwnGame(Chess, p, 'g8f6');
  assert.deepEqual([again.correct, again.verdict], [false, 'played']);
  const wrong = gradeOwnGame(Chess, p, 'a7a6');
  assert.deepEqual([wrong.correct, wrong.verdict, wrong.bestSan], [false, 'wrong', 'g6']);

  const fw = ownFeedback(Chess, p, wrong);
  assert.equal(fw.title, 'Not quite');
  const text = fw.body.join('\n');
  assert.match(text, /a6 isn’t one of the engine’s best moves here\. Better was g6 \(\+0\.10\)\. Qe7 also works\./);
  assert.match(text, /Engine line: 3\.\.\. g6 4\. Qf3 Nf6/);
  assert.match(text, /In the game, Black played 3\.\.\. Nf6 \(M1\)\./);
  assert.match(text, /Your note: saw it too late/);
  assert.match(fw.fine, /Theme: Mate in 1\. From Chris vs Opp, 2026\.11\.15 \(Live Chess\)\./);
  assert.match(ownFeedback(Chess, p, again).body[0], /^You played Nf6 in the game too\. Better was g6/);
  assert.equal(ownFeedback(Chess, p, best).title, 'Correct');
  assert.equal(gameLabel({}), '');
});

test('gradeOwnGame: any move that mates on the spot counts even if the engine list missed it', () => {
  // White: Qh5 + Bc4 vs f7 after 3...Nf6: Qxf7# is mate; pretend the stored list only has a slower win
  const fen = parsed.moves[5].fen;
  const p = { fen, played: 'h5h4', best: 'c4f7', accepted: ['c4f7'], line: ['c4f7'] };
  const g = gradeOwnGame(Chess, p, 'h5f7');
  assert.deepEqual([g.correct, g.verdict], [true, 'mate']);
});

test('analyseForDrill: multipv request, played score from the lines or one short search after the move', async () => {
  const calls = [];
  const stub = { analyse: async (fen, o) => { calls.push([fen, o]); return calls.length === 1 ? { lines: LINES, depth: 18, score: { cp: 10 } } : { score: { mate: 1 }, lines: [] }; } };
  const r = await analyseForDrill(stub, Chess, FEN, 'g8f6', { movetime: 50 });
  assert.equal(calls[0][1].multipv, 5);
  assert.equal(calls[0][1].movetime, 50);
  assert.equal(calls.length, 2, 'Nf6 is not among the lines: one more search');
  assert.equal(calls[1][0], MOVE.fen);
  assert.deepEqual(r.playedScore, { mate: 1 });
  assert.deepEqual(r.lines, LINES);
  calls.length = 0;
  const r2 = await analyseForDrill(stub, Chess, FEN, 'd8e7', {});
  assert.equal(calls.length, 1);
  assert.deepEqual(r2.playedScore, { cp: 35 });
});

test('chess game: setUserDrills appends valid own drills, bumps drillsVersion, replaces on change, never shadows content', () => {
  const game = createChessGame({ puzzles: [{ id: 'AAAA1', fen: FEN, moves: ['g8f6', 'h5f7'], rating: 900, themes: ['mateIn1'], sel: ['mateIn1'], module: 2 }], endgames: [], intent: [], openings: [], repertoire: [], lessonCards: [] });
  assert.equal(game.drills.length, 1);
  assert.deepEqual(game.modules.map(m => m.id), ['m1', 'm2', 'm3', 'm4', 'own']);
  const d = buildOwnDrill(Chess, { fen: FEN, played: MOVE.uci, engine: { lines: LINES } }).drill;
  const one = { ...d, id: 'u:1', at: 1, updatedAt: 1 };
  assert.equal(game.setUserDrills([one, { id: 'u:bad', type: 'ownGame', moduleId: 'own', payload: {} }, { ...one, id: 'p:AAAA1' }]), true);
  assert.deepEqual(game.drills.map(x => x.id), ['p:AAAA1', 'u:1']);
  assert.equal(game.getDrill('u:1').payload.best, 'g7g6');
  assert.equal(game.getDrill('p:AAAA1').type, 'mate', 'content drill not shadowed');
  assert.deepEqual(game.modules[4].drillIds, ['u:1']);
  const v = game.drillsVersion;
  assert.equal(game.setUserDrills([one]), false, 'unchanged list: no work');
  assert.equal(game.drillsVersion, v);
  game.setUserDrills([{ ...one, id: 'u:2' }]);
  assert.deepEqual(game.drills.map(x => x.id), ['p:AAAA1', 'u:2']);
  assert.equal(game.getDrill('u:1'), null);
  assert.ok(game.drillsVersion > v);
});
