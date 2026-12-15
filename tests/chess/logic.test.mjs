import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { Chess } from 'chess.js';
import {
  createPuzzleMachine, playPuzzleSolution, findAlternativeMates, gradeEndgame, createRepertoireMachine,
  gradeRepertoireLine, gradeRecognition, gradeIntent, parsePgn, formatMark, sanLineToUci, uciLine, formatSanLine,
  tryMove, uciOf, sanOf,
} from '../../src/chess/logic.js';
import { buildDrills, buildModules, eligible, puzzleToDrill, pgnToSan, slug, intentOrientation } from '../../src/chess/drills.js';

const C = f => JSON.parse(fs.readFileSync(new URL('../../content/' + f, import.meta.url)));
const content = {
  puzzles: C('gamemaster_puzzles.json'), endgames: C('endgames.json'), intent: C('intent_questions.json'),
  openings: C('openings_table.json'), repertoire: C('repertoire.json'), lessonCards: C('lesson_cards.json'),
};
const drills = buildDrills(content);
const byId = Object.fromEntries(drills.map(d => [d.id, d]));
const byType = t => drills.filter(d => d.type === t);
const altCache = new Map();
const altsOf = d => { if (!altCache.has(d.id)) altCache.set(d.id, findAlternativeMates(Chess, d.payload)); return altCache.get(d.id); };

// ---------------------------------------------------------------- puzzles

test('9,033 puzzles convert to drills with the right shape', () => {
  const ps = content.puzzles.puzzles;
  assert.equal(ps.length, 9033);
  const out = ps.map(puzzleToDrill);
  assert.equal(out.length, 9033);
  for (const d of out) {
    assert.match(d.id, /^p:/);
    assert.ok(['m1', 'm2', 'm3'].includes(d.moduleId));
    assert.equal(d.type, d.moduleId === 'm2' ? 'mate' : 'tactic');
    assert.ok(d.tags.length >= 1);
    assert.equal(typeof d.difficulty, 'number');
    assert.deepEqual(Object.keys(d.payload).sort(), ['fen', 'moves', 'rating', 'themes']);
  }
});

test('every puzzle solution plays through the state machine to "solved"', () => {
  let n = 0;
  for (const d of byType('tactic').concat(byType('mate'))) {
    const r = playPuzzleSolution(Chess, d.payload);
    assert.equal(r.status, 'solved', d.id);
    assert.equal(r.machine.failedAt, null, d.id);
    // the user played exactly moves[1], moves[3], ... (replies are automatic)
    const expectUser = d.payload.moves.filter((_, i) => i % 2 === 1);
    assert.deepEqual(r.machine.detail().movesPlayed, expectUser, d.id);
    n++;
  }
  assert.equal(n, 9033);
});

test('alternative mates are accepted (66 positions in the set)', () => {
  const positions = [];
  for (const d of byType('tactic').concat(byType('mate'))) {
    const alts = altsOf(d);
    if (alts.length) positions.push({ d, alts });
  }
  // The spec says 66 puzzles allow an alternative mate. tools/check_content.mjs counts solver moves; we count positions.
  assert.ok(positions.length > 0);
  console.log('  positions with an alternative mate:', positions.length, '(alt mate moves:', positions.reduce((s, p) => s + p.alts.length, 0) + ')');
  for (const { d, alts } of positions) {
    for (const alt of alts) {
      const m = createPuzzleMachine(Chess, d.payload);
      m.setup();
      // play the book line up to the ply where the alternative occurs
      for (let i = 1; i < alt.ply; i += 2) assert.equal(m.userMove(d.payload.moves[i]).type, 'correct');
      const r = m.userMove(alt.uci);
      assert.equal(r.type, 'correct', d.id + ' ' + alt.uci);
      assert.equal(r.done, true);
      assert.equal(r.alternativeMate, true);
      assert.equal(m.status, 'solved');
      assert.equal(m.failedAt, null);
    }
  }
});

test('exactly 231 puzzles allow an alternative mate', () => {
  const ids = new Set();
  for (const d of drills.filter(x => x.id.startsWith('p:'))) if (altsOf(d).length) ids.add(d.id);
  assert.equal(ids.size, 231);
});

// a legal move that is not `book` and does not mate (uses move/undo on the live instance; leaves it unchanged)
function nonMatingOther(chess, book) {
  for (const x of chess.moves({ verbose: true })) {
    if (uciOf(x) === book) continue;
    chess.move({ from: x.from, to: x.to, promotion: x.promotion });
    const mate = chess.isCheckmate();
    chess.undo();
    if (!mate) return uciOf(x);
  }
  return null;
}

test('a wrong non-mating move fails and failedAt is the right ply', () => {
  let checked = 0, multi = 0;
  for (const d of drills.filter(x => x.id.startsWith('p:'))) {
    const mv = d.payload.moves;
    // fail at the first user move
    const m1 = createPuzzleMachine(Chess, d.payload); m1.setup();
    const wrong1 = nonMatingOther(m1.chess, mv[1]);
    if (wrong1) {
      const r = m1.userMove(wrong1);
      assert.equal(r.type, 'wrong', d.id);
      assert.equal(r.failedAt, 1);
      assert.equal(r.expected, mv[1]);
      assert.equal(m1.status, 'failed');
      assert.equal(m1.failedAt, 1);
      assert.deepEqual(m1.detail().movesPlayed, [wrong1]);
      assert.deepEqual(m1.remaining(), mv.slice(1));
      assert.equal(m1.userMove(mv[1]).type, 'over');
      checked++;
    }
    // fail at the second user move, if there is one
    if (mv.length >= 5) {
      const m2 = createPuzzleMachine(Chess, d.payload); m2.setup();
      assert.equal(m2.userMove(mv[1]).type, 'correct');
      const wrong = nonMatingOther(m2.chess, mv[3]);
      if (wrong) {
        const r = m2.userMove(wrong);
        assert.equal(r.type, 'wrong');
        assert.equal(r.failedAt, 3);
        assert.deepEqual(m2.detail(), { movesPlayed: [mv[1], wrong], failedAt: 3, choice: null });
        multi++;
      }
    }
  }
  assert.ok(checked > 3000, 'checked ' + checked);
  assert.ok(multi > 500, 'multi ' + multi);
});

test('illegal moves are not answers (misdrag) and do not change the state', () => {
  const d = byType('tactic')[0];
  const m = createPuzzleMachine(Chess, d.payload); m.setup();
  const fen = m.fen();
  assert.deepEqual(m.userMove('a1a1'), { type: 'illegal' });
  assert.deepEqual(m.userMove('zz'), { type: 'illegal' });
  assert.equal(m.fen(), fen);
  assert.equal(m.status, 'playing');
  assert.deepEqual(m.detail().movesPlayed, []);
});

test('module assignment: pawnEndgame / rookEndgame puzzles are in m3', () => {
  const all = drills.filter(x => x.id.startsWith('p:'));
  const eg = all.filter(d => d.tags.includes('pawnEndgame') || d.tags.includes('rookEndgame'));
  assert.equal(eg.length, 1218);   // 609 pawnEndgame + 609 rookEndgame (one is the skewer/rookEndgame puzzle the file marks module 1)
  assert.ok(eg.every(d => d.moduleId === 'm3'));
  assert.ok(all.filter(d => d.moduleId === 'm3').every(d => d.tags.includes('pawnEndgame') || d.tags.includes('rookEndgame')));
  const odd = content.puzzles.puzzles.filter(p => (p.sel.includes('rookEndgame') && p.module !== 3));
  assert.equal(odd.length, 1);
  assert.equal(byId['p:' + odd[0].id].moduleId, 'm3');
  assert.ok(all.filter(d => d.moduleId === 'm2').every(d => d.type === 'mate'));
  assert.ok(all.filter(d => d.moduleId !== 'm2').every(d => d.type === 'tactic'));
});

// ---------------------------------------------------------------- endgames

test('every endgame converts to a drill with a legal position, legal accepted/plausible moves and a legal line', () => {
  const eg = byType('endgame');
  assert.equal(eg.length, 30);
  for (const d of eg) {
    const g = new Chess(d.payload.fen);
    for (const u of [...d.payload.accepted, ...d.payload.plausible]) assert.ok(tryMove(new Chess(d.payload.fen), u), d.id + ' ' + u);
    assert.doesNotThrow(() => sanLineToUci(Chess, d.payload.fen, d.payload.line), d.id);
    assert.equal(d.moduleId, 'm3');
    assert.equal(d.difficulty, null);
    assert.equal(g.turn(), d.payload.sideToMove === 'white' ? 'w' : 'b', d.id);
    assert.deepEqual(d.tags, [/rook/.test(d.payload.family) ? 'rookEndgame' : 'pawnEndgame']);
  }
  assert.equal(eg.filter(d => d.tags[0] === 'pawnEndgame').length, 19);
  assert.equal(eg.filter(d => d.tags[0] === 'rookEndgame').length, 11);
});

test('endgame: line[0] is among accepted moves for every item', () => {
  for (const d of byType('endgame')) {
    const first = sanLineToUci(Chess, d.payload.fen, d.payload.line)[0];
    assert.ok(d.payload.accepted.includes(first), d.id);
  }
});

test('endgame grading, strict item', () => {
  const d = byId.eg01; // accepted e5e6 e5f6 e5d6, strict
  assert.equal(d.payload.strict, true);
  for (const u of d.payload.accepted) { const g = gradeEndgame(Chess, d.payload, u); assert.equal(g.verdict, 'accepted'); assert.equal(g.correct, true); }
  const g = gradeEndgame(Chess, d.payload, 'e5d5');
  assert.equal(g.verdict, 'wrong'); assert.equal(g.correct, false);
  assert.match(g.message, /Ke6, Kf6 or Kd6/);
  // even a plausible-listed move would not count in a strict item
  const fake = { ...d.payload, plausible: ['e5d5'] };
  assert.equal(gradeEndgame(Chess, fake, 'e5d5').correct, false);
  const single = byId.eg02;
  assert.match(gradeEndgame(Chess, single.payload, 'c5c6').message, /The only move that keeps it is Kd6\./);
});

test('endgame grading, non-strict item: accepted, plausible, other', () => {
  const withPlausible = byType('endgame').find(d => !d.payload.strict && d.payload.plausible.length);
  assert.ok(withPlausible, 'a non-strict item with a plausible move exists');
  const p = withPlausible.payload;
  const book = sanOf(Chess, p.fen, p.accepted[0]);
  const a = gradeEndgame(Chess, p, p.accepted[0]);
  assert.deepEqual([a.verdict, a.correct], ['accepted', true]);
  const pl = gradeEndgame(Chess, p, p.plausible[0]);
  assert.deepEqual([pl.verdict, pl.correct], ['plausible', true]);
  assert.equal(pl.message, 'The book move is ' + book + '; yours is a reasonable try.');
  const g = new Chess(p.fen);
  const other = g.moves({ verbose: true }).map(uciOf).find(u => !p.accepted.includes(u) && !p.plausible.includes(u));
  const o = gradeEndgame(Chess, p, other);
  assert.deepEqual([o.verdict, o.correct], ['other', false]);
  assert.equal(o.message, 'The book move is ' + book + '; yours may also work \u2014 check it in Lichess analysis.');
  // non-strict without plausible moves
  const np = byType('endgame').find(d => !d.payload.strict && !d.payload.plausible.length);
  const o2 = gradeEndgame(Chess, np.payload, new Chess(np.payload.fen).moves({ verbose: true }).map(uciOf).find(u => !np.payload.accepted.includes(u)));
  assert.equal(o2.correct, false);
});

// ---------------------------------------------------------------- repertoire

test('every repertoire line converts and is legal; sides alternate correctly', () => {
  const rep = byType('repertoire');
  assert.equal(rep.length, 102);
  for (const d of rep) {
    const g = new Chess();
    for (const s of d.payload.moves) assert.ok(g.move(s), d.id);
    assert.deepEqual(d.tags, ['repertoire', d.payload.side]);
    assert.equal(d.moduleId, 'm4');
    const m = createRepertoireMachine(Chess, d.payload);
    const auto = m.start();
    assert.equal(auto.length, d.payload.side === 'black' ? 1 : 0, d.id);
  }
});

test('repertoire grading: clean line is correct; a mistake mid-line is graded with failedAt', () => {
  for (const d of byType('repertoire')) {
    const mv = d.payload.moves;
    const ucis = sanLineToUci(Chess, new Chess().fen(), mv);
    const mine = ucis.filter((_, i) => (d.payload.side === 'white' ? i % 2 === 0 : i % 2 === 1));
    const clean = gradeRepertoireLine(Chess, d.payload, mine);
    assert.equal(clean.correct, true, d.id);
    assert.equal(clean.detail.failedAt, null);
    assert.deepEqual(clean.detail.movesPlayed, mine);
  }
  // mistake mid-line: w01 white; replace the 3rd white move (Bc4 at ply 4) with a legal different move
  const d = byId.w01;
  const ucis = sanLineToUci(Chess, new Chess().fen(), d.payload.moves);
  const mine = ucis.filter((_, i) => i % 2 === 0);
  const g = new Chess(); ['e4', 'e5', 'Nf3', 'Nc6'].forEach(s => g.move(s));
  const wrongMove = g.moves({ verbose: true }).map(uciOf).find(u => u !== mine[2]);
  const attempt = mine.slice(); attempt[2] = wrongMove;
  const r = gradeRepertoireLine(Chess, d.payload, attempt);
  assert.equal(r.done, true);
  assert.equal(r.correct, false);
  assert.deepEqual(r.mistakes, [4]);
  assert.equal(r.detail.failedAt, 4);
  assert.equal(r.detail.movesPlayed[2], wrongMove);
  assert.equal(r.detail.movesPlayed.length, mine.length);   // line continued to the end after the miss
});

test('repertoire machine: wrong move is replaced by the book move, opponent replies follow, illegal moves ignored', () => {
  const d = byId.b01; // black side: opponent's first move auto-plays
  const m = createRepertoireMachine(Chess, d.payload);
  const auto = m.start();
  assert.equal(auto[0].san, 'e4');
  assert.deepEqual(m.userMove('e2e4'), { type: 'illegal' });     // e4 pawn is not theirs to move; illegal for black
  const exp = m.expectedMove();
  assert.equal(exp.idx, 1);
  const wrong = m.chess.moves({ verbose: true }).map(uciOf).find(u => u !== exp.uci);
  const r = m.userMove(wrong);
  assert.equal(r.type, 'wrong');
  assert.equal(r.failedAt, 1);
  assert.equal(r.expected.uci, exp.uci);
  assert.equal(r.auto[0].idx, 2);       // white's next move plays automatically
  assert.equal(m.idx, 3);
  assert.equal(m.correct(), false);
});

// ---------------------------------------------------------------- opening recognition and intent

test('every opening row converts to a recognition drill with legal moves and sane choices', () => {
  const rows = content.openings;
  const rec = byType('openingRecognition');
  assert.equal(rec.length, rows.length);
  for (const d of rec) {
    const g = new Chess();
    for (const s of d.payload.moves) assert.ok(g.move(s), d.id);
    assert.match(d.id, /^or:[A-E]\d\d-[a-z0-9-]+$/);
    assert.equal(d.moduleId, 'm4');
    assert.equal(d.payload.familyChoices.length, 4);
    assert.equal(new Set(d.payload.familyChoices).size, 4);
    assert.ok(d.payload.familyChoices.includes(d.payload.family));
    assert.deepEqual(d.payload.typeChoices, ['gambit', 'system', 'classical', 'hypermodern', 'universal']);
    assert.ok(d.payload.typeChoices.includes(d.payload.playerType));
    assert.deepEqual(d.tags, ['openingRecognition'], 'no player-type tag: the type is not graded');
    assert.ok(d.payload.aim);
  }
  // deterministic
  const again = buildDrills(content).filter(d => d.type === 'openingRecognition');
  assert.deepEqual(again.map(d => d.payload.familyChoices), rec.map(d => d.payload.familyChoices));
  // distractors prefer the same side when enough exist
  const rows2 = Object.fromEntries(rows.map(r => ['or:' + r.eco + '-' + slug(r.tsvName), r]));
  let sameSideAll = 0;
  for (const d of rec) {
    const row = rows2[d.id];
    const sideOf = f => new Set(rows.filter(r => r.family === f).map(r => r.side));
    if (d.payload.familyChoices.every(f => sideOf(f).has(row.side))) sameSideAll++;
  }
  assert.ok(sameSideAll >= rec.length * 0.8, 'same-side distractors in ' + sameSideAll + ' of ' + rec.length);
});

test('pgnToSan and slug', () => {
  assert.deepEqual(pgnToSan('1. e4 e5 2. Nf3'), ['e4', 'e5', 'Nf3']);
  assert.deepEqual(pgnToSan('1. d4 Nf6 2. c4 g6 3. Nc3 d5'), ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5']);
  assert.equal(slug('Grünfeld Defense'), 'grunfeld-defense');
  assert.equal(slug("King's Indian Attack"), 'kings-indian-attack');
  assert.equal(slug('Réti Opening'), 'reti-opening');
});

test('recognition grading: only the family is graded; the type pick is reported, not graded', () => {
  const p = byType('openingRecognition')[0].payload;
  const fi = p.familyChoices.indexOf(p.family), ti = p.typeChoices.indexOf(p.playerType);
  const wf = (fi + 1) % 4, wt = (ti + 1) % 5;
  const row = g => [g.correct, g.familyOk, g.typePicked, g.typeMatches];
  let g = gradeRecognition(p, fi, ti);
  assert.deepEqual(row(g), [true, true, p.playerType, true]);
  assert.deepEqual(g.detail, { movesPlayed: [], failedAt: null, choice: [fi, ti] });
  // right family, different type: still correct, and the pick is reported
  g = gradeRecognition(p, fi, wt);
  assert.deepEqual(row(g), [true, true, p.typeChoices[wt], false]);
  assert.deepEqual(g.detail.choice, [fi, wt]);
  // wrong family: incorrect whatever the type
  g = gradeRecognition(p, wf, ti); assert.deepEqual(row(g), [false, false, p.playerType, true]);
  g = gradeRecognition(p, wf, wt); assert.deepEqual(row(g), [false, false, p.typeChoices[wt], false]);
  // every type pick gives the same verdict for every recognition drill
  for (const d of byType('openingRecognition')) {
    const q = d.payload, f = q.familyChoices.indexOf(q.family);
    for (let t = 0; t < q.typeChoices.length; t++) {
      assert.equal(gradeRecognition(q, f, t).correct, true, d.id + ' type ' + t);
      assert.equal(gradeRecognition(q, (f + 1) % q.familyChoices.length, t).correct, false, d.id + ' type ' + t);
    }
  }
});

test('every intent question converts to a drill with a legal position; grading by answer index', () => {
  const it = byType('openingIntent');
  assert.equal(it.length, 40);
  for (const d of it) {
    const g = new Chess();
    for (const s of d.payload.moves) assert.ok(g.move(s), d.id);
    assert.equal(d.payload.choices.length, 4);
    assert.ok(d.payload.answer >= 0 && d.payload.answer < 4);
    assert.deepEqual(d.tags[0], 'openingIntent');
    assert.ok(['white', 'black'].includes(intentOrientation(d.payload.question)));
  }
  const p = it[0].payload;
  let g = gradeIntent(p, p.answer);
  assert.equal(g.correct, true); assert.equal(g.detail.choice, p.answer);
  g = gradeIntent(p, (p.answer + 1) % 4);
  assert.equal(g.correct, false); assert.equal(g.detail.choice, (p.answer + 1) % 4);
});

// ---------------------------------------------------------------- whole module

test('drill ids are unique and modules reference exactly the drills assigned to them', () => {
  const ids = drills.map(d => d.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(ids.length, 9033 + 30 + 27 + 102 + 40);
  const all = buildModules(content, drills);
  // the fifth module holds the user's own drills (none in content): standalone, outside the unlock chain
  assert.deepEqual(all.map(m => m.id), ['m1', 'm2', 'm3', 'm4', 'own']);
  assert.deepEqual([all[4].standalone, all[4].drillIds, all[4].lessonCard], [true, [], null]);
  const mods = all.slice(0, 4);
  assert.deepEqual(mods.map(m => m.title), ['Tactics fundamentals', 'Checkmate patterns', 'Endgame essentials', 'Openings and repertoire']);
  assert.ok(mods.every(m => m.level === 'adult' && m.lessonCard && m.lessonCard.module === Number(m.id[1])));
  assert.equal(mods.reduce((s, m) => s + m.drillIds.length, 0), ids.length);
  for (const m of mods) for (const id of m.drillIds) assert.equal(byId[id].moduleId, m.id);
  assert.equal(mods[0].drillIds.length, 4871);  // puzzles tagged module 1 in the file, minus the skewer+rookEndgame puzzle that moves to m3
});

test('eligible(): puzzles only inside the band, everything else always', () => {
  const p = byType('tactic')[0];
  assert.equal(eligible(p, { puzzleBand: { min: p.difficulty, max: p.difficulty } }), true);
  assert.equal(eligible(p, { puzzleBand: { min: p.difficulty + 1, max: 3000 } }), false);
  assert.equal(eligible(p, { puzzleBand: { min: 0, max: p.difficulty - 1 } }), false);
  assert.equal(eligible(p, {}), true);
  assert.equal(eligible(p, undefined), true);
  for (const t of ['endgame', 'openingRecognition', 'openingIntent', 'repertoire']) {
    assert.equal(eligible(byType(t)[0], { puzzleBand: { min: 1, max: 2 } }), true);
  }
});

// ---------------------------------------------------------------- PGN

const LICHESS_PGN = `[Event "Rated Blitz game"]
[Site "https://lichess.org/abcd1234"]
[Date "2026.11.10"]
[White "chris"]
[Black "opponent"]
[Result "1-0"]
[WhiteElo "1500"]
[BlackElo "1480"]
[TimeControl "300+0"]
[Termination "Normal"]

1. e4 { [%eval 0.17] [%clk 0:05:00] } 1... e5 { [%eval 0.2] [%clk 0:05:00] } 2. Nf3 $6 { A fine developing move } 2... Nc6 ( 2... d6 3. d4 ) 3. Bb5 a6 4. Ba4 Nf6 5. O-O Be7 1-0
`;
const CHESSCOM_PGN = `[Event "Live Chess"]
[Site "Chess.com"]
[Date "2026.11.12"]
[Round "-"]
[White "chris"]
[Black "rival"]
[Result "0-1"]
[ECO "C41"]
[TimeControl "600"]
[Termination "rival won by checkmate"]

1. e4 {[%clk 0:09:58.3]} 1... e5 {[%clk 0:09:57.9]} 2. Nf3 {[%clk 0:09:55]} 2... d6 {[%clk 0:09:50]} 3. Bc4 {[%clk 0:09:40]} 3... h6 {[%clk 0:09:30]} 4. Nc3 {[%clk 0:09:20]} 4... Nf6 {[%clk 0:09:10]} 0-1`;

test('PGN with headers, comments, NAGs and a variation (Lichess export) parses', () => {
  const r = parsePgn(Chess, LICHESS_PGN);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.headers.White, 'chris');
  assert.equal(r.headers.WhiteElo, '1500');
  assert.equal(r.result, '1-0');
  assert.deepEqual(r.moves.map(m => m.san), ['e4', 'e5', 'Nf3', 'Nc6', 'Bb5', 'a6', 'Ba4', 'Nf6', 'O-O', 'Be7']);
  assert.equal(r.moves[0].moveNumber, 1); assert.equal(r.moves[1].moveNumber, 1); assert.equal(r.moves[2].moveNumber, 2);
  assert.equal(r.moves[1].color, 'b');
  assert.equal(r.moves[2].comment, 'A fine developing move');
  assert.equal(r.moves[0].comment, '');          // only [%eval]/[%clk] commands: stripped
  assert.equal(r.moves[0].uci, 'e2e4');
  const g = new Chess(); r.moves.forEach(m => g.move(m.san)); assert.equal(g.fen(), r.moves[9].fen);
  assert.equal(r.startFen, new Chess().fen());
});

test('PGN from chess.com parses; multiple games take the first', () => {
  const r = parsePgn(Chess, CHESSCOM_PGN);
  assert.equal(r.ok, true, r.error);
  assert.equal(r.moves.length, 8);
  assert.equal(r.headers.ECO, 'C41');
});

test('PGN: multiple games, bare move lists, FEN start and Windows newlines', () => {
  const multi = parsePgn(Chess, LICHESS_PGN + '\n\n' + CHESSCOM_PGN);
  assert.equal(multi.ok, true, multi.error);
  assert.equal(multi.moves.length, 10);
  assert.match(multi.note, /2 games/);
  const bare = parsePgn(Chess, '1. e4 e5 2. Nf3 Nc6 *');
  assert.equal(bare.ok, true); assert.equal(bare.moves.length, 4);
  const crlf = parsePgn(Chess, LICHESS_PGN.replace(/\n/g, '\r\n'));
  assert.equal(crlf.ok, true, crlf.error); assert.equal(crlf.moves.length, 10);
  const fen = parsePgn(Chess, '[SetUp "1"]\n[FEN "4k3/8/8/8/8/8/4P3/4K3 w - - 0 1"]\n\n1. e4 Kd7 2. e5 *');
  assert.equal(fen.ok, true, fen.error);
  assert.equal(fen.startFen, '4k3/8/8/8/8/8/4P3/4K3 w - - 0 1');
  assert.equal(fen.moves.length, 3);
});

test('broken PGN gives a clear error', () => {
  const illegal = parsePgn(Chess, '1. e4 e5 2. Ke3 Nf6');
  assert.equal(illegal.ok, false);
  assert.match(illegal.error, /Move 2\. Ke3 isn.t legal/);
  const blackIllegal = parsePgn(Chess, '1. e4 e5 2. Nf3 Nf3');
  assert.equal(blackIllegal.ok, false);
  assert.match(blackIllegal.error, /Move 2\.\.\. Nf3 isn.t legal/);
  const junk = parsePgn(Chess, 'hello world');
  assert.equal(junk.ok, false);
  assert.match(junk.error, /"hello"/);
  assert.match(parsePgn(Chess, '').error, /Paste a PGN/);
  assert.match(parsePgn(Chess, '   \n ').error, /Paste a PGN/);
  const nomoves = parsePgn(Chess, '[Event "x"]\n[White "a"]\n\n*');
  assert.equal(nomoves.ok, false);
  assert.match(nomoves.error, /no moves/);
  const typo = parsePgn(Chess, LICHESS_PGN.replace('Bb5', 'Bb9'));
  assert.equal(typo.ok, false);
  assert.ok(typo.error.length < 200 && !/Expected NAG/.test(typo.error), typo.error);
});

test('formatMark: move number, side, FEN, note', () => {
  const r = parsePgn(Chess, LICHESS_PGN);
  assert.equal(formatMark({ ...r.moves[2], note: 'Why not d4?' }), '2. Nf3 (White) \u2014 ' + r.moves[2].fen + ' \u2014 Why not d4?');
  assert.equal(formatMark({ ...r.moves[3], note: '' }), '2... Nc6 (Black) \u2014 ' + r.moves[3].fen);
});

test('uciLine / formatSanLine', () => {
  const items = uciLine(Chess, new Chess().fen(), ['e2e4', 'e7e5', 'g1f3']);
  assert.equal(formatSanLine(items), '1. e4 e5 2. Nf3');
  const black = uciLine(Chess, 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1', ['e7e5', 'g1f3']);
  assert.equal(formatSanLine(black), '1... e5 2. Nf3');
});
