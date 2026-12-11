# Opening pages, one at a time: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the one-scroll opening page with Overview / one page per line / Test, on a new lesson format, and write the Alapin (three lines) as the first full example.

**Architecture:** Pure logic (pages, chapters, deviations, lesson validation, the test's state machine) goes in a new `src/chess/openingpages.js`, unit-tested. Two chess-side renderers (a non-interactive line stepper, and the test board with move input) follow the existing `game.renderX(container, ctx)` pattern. `src/ui/screens/opening.js` becomes the page shell; content moves to version 2 of `content/opening_lessons.json` by a one-off migration; the tools (check_content, check_lines, gap_report, wikibooks_to_lessons, make_opening_skeleton) learn version 2.

**Tech Stack:** Plain ES modules, chess.js 1.4.0, cm-chessboard 8.15.7 via `GmBoard`, node:test, Playwright smoke tests (Python, `.venv`), esbuild build.

**Spec:** `docs/superpowers/specs/2026-12-11-opening-pages-design.md` (read it first; this plan does not repeat its UI description).

## Global Constraints

- Work on branch `openings-linecheck`. `npm test`, both smoke suites and `npm run check` pass at the end.
- Claude-written text carries `by: "claude"` on its block; the screen appends ` *` after each such text and shows the footer exactly `* Written by Claude.` on any page that shows one. The asterisk is never stored in the text.
- Wikibooks text keeps its attribution line: `From Wikibooks: <title>, CC BY-SA` (as `slot()` in today's `opening.js`).
- Plies count from 1 (ply 1 = White's first move). Ply 0 is the start position.
- Every main line and deviation of written content passes `node tools/check_lines.mjs` with no FAIL.
- Park table look: CSS variables from `src/ui/styles.css` only, no new colors; light and dark; phone (390 px) and desktop.
- Do not edit `content/repertoire.json` except to add line `w14` (Task 8). Do not rename existing groups in code.
- Notes: one or two sentences a move. Chapters: 2 to 4 per written line. Deviations: 0 to 3 per line, opponent plies only, replies about 2 to 6 plies.
- Smoke tests that look for renamed classes or buttons are updated in Task 9 (CLAUDE.md, "Working here").

## Review Focus

1. **A line with nothing written** (35 of 37 openings): its page must still step through the moves with "Not written yet" in the note card and no chapter bar; the Test still works with the mechanical hint. Pinned in Task 1 (`chapterAt` on `[]`) and Task 9 (smoke on the `w-e4-e6` French group).
2. **A group with no lines** (19 groups): only the Overview page, no Test tab, no "Start with line 1". Pinned in Task 1 (`pagesFor`) and Task 9.
3. **Playing Black in the Test**: White's first move plays itself, the board is turned to Black, and the run ends cleanly when a line ends on the opponent's move. Pinned in Task 1 (`testAutoplay` on a Black line ending on White's ply).
4. **Castling in the Test**: the move made on the board is compared as SAN, so `O-O` matches `O-O` (lines w01 and b-group lines castle). Pinned in Task 1 (`testAnswer` with `'O-O'`).
5. **A stale `params.page`** (a line id that no longer exists, or an index past the end after a reload): falls back to the Overview, never a blank page. Pinned in Task 1 (`pageIndex`).

---

## File map

| File | Change | Responsibility |
|---|---|---|
| `src/chess/openingpages.js` | create | Pure: lesson lookup, pages, chapters, notes, deviations, headings, validation, test state machine |
| `tests/chess/openingpages.test.mjs` | create | Its unit tests |
| `tools/migrate_opening_lessons.mjs` | create | One-off v1 → v2 migration (`migrateLessons`), run once |
| `content/opening_lessons.json` | rewrite (by the tool, then Task 8 content) | Version 2 |
| `tools/check_content.mjs` | modify | Validate v2 lessons |
| `tools/gap_report.mjs`, `tests/chess/gap_report.test.mjs` | modify | v2 slot counts |
| `tools/wikibooks_to_lessons.mjs`, `tools/make_opening_skeleton.mjs` | modify | Emit v2 |
| `tools/linecheck/core.mjs`, `tools/check_lines.mjs`, `tests/chess/linecheck.test.mjs` | modify | Check deviations |
| `src/chess/openings.js`, `tests/chess/openings.test.mjs` | modify | `indexLists` |
| `src/chess/linestep.js` | create | Non-interactive line board |
| `src/chess/opentest.js` | create | Test board with move input, two tries |
| `src/chess/index.js` | modify | Expose `renderLineStepper`, `renderOpeningTest` |
| `src/ui/screens/opening.js` | rewrite | Index lists, page tabs, Overview, Test page shell |
| `src/ui/screens/openingline.js` | create | The line page |
| `src/ui/app.js` | modify | `app.markTaught(conceptId)` |
| `src/ui/styles.css` | modify | `.op-*` rules |
| `content/repertoire.json`, `tests/chess/logic.test.mjs` | modify | Add `w14`; line counts 28 → 29 |
| `tests/ui/smoke.py`, `tests/ui/park_shots.py` | modify | New opening checks and screenshots |
| `CLAUDE.md`, `docs/gap-report-2026-12-03.md`, `docs/line-check.md` | modify | Docs and refreshed reports |

---

### Task 1: Pure opening-page logic

**Files:**
- Create: `src/chess/openingpages.js`
- Test: `tests/chess/openingpages.test.mjs`

**Interfaces:**
- Consumes: nothing new (chess.js `Chess` is passed in where needed, as `explain.js` does).
- Produces (all exported from `src/chess/openingpages.js`):
  - `lessonFor(lessons, groupId) -> {overview:{title?,about?,plan?,by?}, wikibooks:{text,source}|null, lines:{[lineId]: LessonLine}}` (missing parts filled with `{}` / `null` / `{}`)
  - `LessonLine = {title?, chapters?:[{title, fromPly, toPly, remember}], notes?:{[ply:string]:string}, deviations?:[{atPly, moves:string[], note}], by?}`
  - `pagesFor(group) -> Array<{kind:'overview'} | {kind:'line', lineId, n} | {kind:'test'}>` (`n` 1-based; no lines → only overview)
  - `pageIndex(pages, key) -> number` (`key` is `'overview'`, `'test'`, a lineId, or a number; anything unknown or out of range → 0)
  - `pageKey(page) -> string` (inverse: `'overview'`, `'test'` or the lineId; stored in `params.page`)
  - `chapterAt(chapters, ply) -> {index, count, chapter} | null` (ply 0 → first chapter; no chapters → null)
  - `noteAt(lessonLine, ply) -> string | null`
  - `deviationsAt(lessonLine, ply) -> Array<{atPly, moves, note}>`
  - `deviationMoves(mainMoves, dev) -> string[]` (= `mainMoves.slice(0, dev.atPly - 1).concat(dev.moves)`)
  - `lineHeading(lessonLine, repLine) -> string` (`lessonLine.title`, else `'Against ' + repLine.against`, else `'Line ' + repLine.id`)
  - `openingTitle(lesson, group) -> string` (`lesson.overview.title`, else `group.name`)
  - `isYourPly(ply, side) -> boolean` (side `'white'`: odd plies; `'black'`: even plies)
  - `validateLessonLine(Chess, moves, lessonLine, side = 'white') -> string[]` (problems as sentences; `[]` when fine)
  - `testStart(lines, side) -> TestState` where `lines = [{id, moves}]`
  - `testAutoplay(state) -> {state, played: string[]}` (plays opponent plies until it is your move or the line ends; at a line's end moves to the next line, or sets `done`)
  - `testAnswer(state, san) -> {state, outcome: 'right' | 'retry' | 'shown'}`
  - `testSummary(state) -> Array<{id, right, total}>`
  - `TestState = {lines, side, li, ply, misses, done, results: Array<{id, right, total}>}` (`ply` = plies already on the board in line `li`; `misses` = wrong tries on the current move)

- [ ] **Step 1: Write the failing tests** in `tests/chess/openingpages.test.mjs` (import `Chess` from `chess.js`):

```js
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
  assert.equal(openingTitle(lessonFor({ openings: {} }, 'x'), { name: 'Sicilian Defense' }), 'Sicilian Defense');
});
test('validateLessonLine: notes in range, chapters cover every ply once, deviations legal and on opponent plies', () => {
  const moves = ['e4', 'c5', 'c3', 'Nf6', 'e5', 'Nd5'];
  assert.deepEqual(validateLessonLine(Chess, moves, L), []);
  assert.match(validateLessonLine(Chess, moves, { notes: { 7: 'x' } })[0], /note.*ply 7/);
  assert.match(validateLessonLine(Chess, moves, { chapters: [{ title: 'a', fromPly: 1, toPly: 4, remember: 'r' }] })[0], /chapters/);
  assert.match(validateLessonLine(Chess, moves, { deviations: [{ atPly: 5, moves: ['d4'], note: 'n' }] })[0], /opponent/);
  assert.match(validateLessonLine(Chess, moves, { deviations: [{ atPly: 6, moves: ['Ke7'], note: 'n' }] })[0], /not legal/);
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
```

- [ ] **Step 2: Run to see them fail**

Run: `node --test tests/chess/openingpages.test.mjs`
Expected: FAIL, cannot find module `src/chess/openingpages.js`.

- [ ] **Step 3: Implement `src/chess/openingpages.js`** with the signatures above. All functions are pure and return new objects (the test state is never mutated). `validateLessonLine` replays `moves` with `new Chess()` and checks: every `notes` key is an integer 1..moves.length; if `chapters` is present it is non-empty, starts at ply 1, each `fromPly` is the previous `toPly + 1`, the last ends at `moves.length`, and every chapter has a non-empty `title` and `remember`; every deviation's `atPly` is an opponent ply for `side` (`!isYourPly`), its `moves` replay legally from the position before `atPly`, and its first move differs from `moves[atPly - 1]`. Messages name the ply, e.g. `"note for ply 7, but the line has 6 plies"`, `"chapters must cover plies 1-6 in order"`, `"deviation at ply 5 is not an opponent move"`, `"deviation at ply 6: Ke7 is not legal"`. In the test state, a move counts as right first time only when it is answered with no miss; `total` counts every resolved move.

- [ ] **Step 4: Run the tests**

Run: `node --test tests/chess/openingpages.test.mjs`
Expected: PASS (8 tests).

- [ ] **Step 5: Commit**

```bash
git add src/chess/openingpages.js tests/chess/openingpages.test.mjs
git commit -m "Opening pages: pure logic for pages, chapters, deviations, validation and the test run"
```

---

### Task 2: Lesson content version 2 and the tools that read it

**Files:**
- Create: `tools/migrate_opening_lessons.mjs`
- Modify: `content/opening_lessons.json` (written by the tool), `tools/check_content.mjs`, `tools/gap_report.mjs`, `tests/chess/gap_report.test.mjs`, `tools/wikibooks_to_lessons.mjs`, `tools/make_opening_skeleton.mjs`
- Test: `tests/chess/openingpages.test.mjs` (migration test added here, importing from the tool, as `gap_report.test.mjs` does)

**Interfaces:**
- Consumes: `validateLessonLine`, `lessonFor` (Task 1).
- Produces: `content/opening_lessons.json` as `{version: 2, openings: {[groupId]: {overview: {}, wikibooks: {text, source} | null, lines: {}}}}`; `migrateLessons(v1) -> v2` exported from `tools/migrate_opening_lessons.mjs`; `slotGaps(groups, lessons)` now returns `{id, name, side, first, lines, overview: 'ok'|'thin'|'empty', wikibooks: boolean, perLine: [{id, notes: number, plies: number, chapters: boolean, deviations: number}]}`.

- [ ] **Step 1: Write the failing tests**

In `tests/chess/openingpages.test.mjs`:

```js
import { migrateLessons } from '../../tools/migrate_opening_lessons.mjs';
test('migrateLessons: recognition becomes wikibooks text with its source; the rest of v1 is dropped', () => {
  const src = { page: 'P', url: 'u', revision: 'r', title: 'T', slots: ['recognition', 'mainLines.w06'] };
  const v2 = migrateLessons({ version: 1, openings: {
    a: { recognition: 'Rec', objectives: '', mainLines: { w06: 'History' }, counters: { w06: '' }, sources: [src] },
    b: { recognition: '', objectives: '', mainLines: {}, counters: {}, sources: [] } } });
  assert.equal(v2.version, 2);
  assert.deepEqual(v2.openings.a, { overview: {}, wikibooks: { text: 'Rec', source: { page: 'P', url: 'u', revision: 'r', title: 'T' } }, lines: {} });
  assert.deepEqual(v2.openings.b, { overview: {}, wikibooks: null, lines: {} });
});
```

In `tests/chess/gap_report.test.mjs`, replace the `slotGaps` test with one asserting the new shape for a group with an overview `{about: <120 chars>, plan: <120 chars>, by: 'claude'}`, wikibooks text, and line `w07` with 6 of 9 notes, chapters and 1 deviation: `overview: 'ok'`, `wikibooks: true`, `perLine: [{ id: 'w07', notes: 6, plies: 9, chapters: true, deviations: 1 }]`; and for an empty group `overview: 'empty'`, `wikibooks: false`. Update the `slotTotals` / `buildReport` tests to the new columns (Overview, Wikibooks, Notes as `filled/plies` summed over lines, Chapters as `lines with chapters/lines`).

- [ ] **Step 2: Run to see them fail**

Run: `node --test tests/chess/openingpages.test.mjs tests/chess/gap_report.test.mjs`
Expected: FAIL (missing module; old slotGaps shape).

- [ ] **Step 3: Implement**
  - `tools/migrate_opening_lessons.mjs`: export `migrateLessons(v1)`; when run directly, rewrite `content/opening_lessons.json` (2-space JSON, trailing newline). A source's `slots` key is dropped in v2.
  - Run it: `node tools/migrate_opening_lessons.mjs`.
  - `tools/gap_report.mjs`: new `slotGaps` as above (`overview` is `'empty'` unless both `about` and `plan` are filled; `'thin'` when either is under `THIN`); report section 2 table columns: `| Group | Overview | Wikibooks | Notes | Chapters | Deviations |`. Keep the file name `docs/gap-report-2026-12-03.md` (CLAUDE.md names it).
  - `tools/check_content.mjs`: for every group in v2 and every line in its `lines`, the line id must exist in `repertoire.json` and `validateLessonLine(Chess, line.moves, lessonLine, line.side)` must return `[]`; add each problem to `bad` as `['lesson', groupId + '/' + lineId, message]`.
  - `tools/wikibooks_to_lessons.mjs` and `tools/make_opening_skeleton.mjs`: write v2 (`wikibooks` from the recognition section; skeleton entries `{overview: {}, wikibooks: null, lines: {}}`), keeping any existing `overview` and `lines` when re-run.

- [ ] **Step 4: Run tests and the content check's fast half**

Run: `node --test tests/chess/openingpages.test.mjs tests/chess/gap_report.test.mjs` → PASS.
Run: `node tools/check_content.mjs` → ends with `problems 0 []`.
Run: `node tools/gap_report.mjs` → writes the report; every group shows `Overview empty`.

- [ ] **Step 5: Commit**

```bash
git add tools/migrate_opening_lessons.mjs content/opening_lessons.json tools/check_content.mjs tools/gap_report.mjs tests/chess/gap_report.test.mjs tools/wikibooks_to_lessons.mjs tools/make_opening_skeleton.mjs tests/chess/openingpages.test.mjs docs/gap-report-2026-12-03.md
git commit -m "Opening lessons version 2: overview, wikibooks, lines; tools read and check it"
```

---

### Task 3: The line check covers deviations

**Files:**
- Modify: `tools/linecheck/core.mjs`, `tools/check_lines.mjs`, `tests/chess/linecheck.test.mjs`

**Interfaces:**
- Consumes: v2 lessons (Task 2).
- Produces: `deviationLines(repLines, lessons) -> Array<{id, side, moves, title}>` in `tools/linecheck/core.mjs`, with `id = lineId + '/dev@' + atPly` and `moves = mainMoves.slice(0, atPly - 1).concat(dev.moves)`.

- [ ] **Step 1: Failing test** in `tests/chess/linecheck.test.mjs`: given repertoire line `{id:'w07', side:'white', moves:['e4','c5','c3','Nf6','e5','Nd5']}` and lessons `{openings:{g:{lines:{w07:{deviations:[{atPly:6, moves:['Ne4','d3'], note:'n'}]}}}}}`, `deviationLines` returns `[{ id: 'w07/dev@6', side: 'white', moves: ['e4','c5','c3','Nf6','e5','Ne4','d3'], title: 'deviation 3...Ne4' }]`; lessons with no deviations return `[]`.
- [ ] **Step 2:** `node --test tests/chess/linecheck.test.mjs` → FAIL (`deviationLines` not exported).
- [ ] **Step 3:** Implement it. In `tools/check_lines.mjs`, the default run (no `--line`, no `--file`) appends `deviationLines(repertoire.lines, opening_lessons)`; `--ids` also matches deviation ids by their line prefix (`--ids w07` includes `w07/dev@6`).
- [ ] **Step 4:** `node --test tests/chess/linecheck.test.mjs` → PASS. `node tools/check_lines.mjs --offline` → `lines 28: ok 26, check 2, FAIL 0` (no deviations exist yet).
- [ ] **Step 5: Commit** `git commit -am "Line check: check every deviation in the opening lessons"`

---

### Task 4: The openings index lists

**Files:**
- Modify: `src/chess/openings.js`, `tests/chess/openings.test.mjs`, `src/ui/screens/opening.js` (index part only)

**Interfaces:**
- Produces: `indexLists(groups, side) -> Array<{title, groups}>` in `src/chess/openings.js`. White: `[{title:'Defenses you meet', groups: side==='white' && id starts 'w-'}, {title:'Other first moves', groups: side==='white' && not 'w-'}]`. Black: `[{title:'Openings you meet', groups: side==='black' && !defense}, {title:'Defenses you could play', groups: defense}]`. Empty lists are left out. Order inside a list: as `groupsByFirst` does (by first move, groups with lines first).

- [ ] **Step 1: Failing test** using the real content (load `content/repertoire.json` and `content/openings_table.json`, build `openingGroups`): White lists' titles are `['Defenses you meet', 'Other first moves']`; the White lists contain no group with `defense`; `n-french-defense` is only in Black's `'Defenses you could play'`; `b-c4-english-opening` is in `'Openings you meet'`; every group of a side appears exactly once across that side's lists.
- [ ] **Step 2:** `node --test tests/chess/openings.test.mjs` → FAIL.
- [ ] **Step 3:** Implement `indexLists`; in `openingsScreen` render one card per list, with the list title as an `h3` and, inside, the existing first-move eyebrows (`.patgroup`) and `.motifrow` buttons unchanged. Lead text: White "The defenses Black plays against you, and other first moves you could try." Black "The openings White plays against you, and defenses you could play." Opening a `defense` group goes to `opening` with that group (its side is already `'black'`).
- [ ] **Step 4:** `node --test tests/chess/openings.test.mjs` → PASS.
- [ ] **Step 5: Commit** `git commit -am "Openings index: separate what you meet from what you could play"`

---

### Task 5: Line stepper board

**Files:**
- Create: `src/chess/linestep.js`
- Modify: `src/chess/index.js`

**Interfaces:**
- Consumes: `GmBoard` (`src/chess/board.js`: `new GmBoard(deps, host, {fen, orientation, theme, calm, interactive:false})`, `setPosition(fen, animated)`, `showLast(from, to)`, `destroy()`), `game.deps.Chess`.
- Produces: `game.renderLineStepper(container, {moves, ply, orientation, theme, calm}) -> {show(moves, ply), destroy()}`. `show` replays `moves` up to `ply` and sets the board, animating when `ply` changes by one, and highlighting the last move (none at ply 0). An illegal move stops the replay at the last legal ply and logs to the console.

- [ ] **Step 1:** Add `renderLineStepper(game, container, opts)` in `src/chess/linestep.js` and `renderLineStepper(container, opts) { return renderLineStepper(game, container, opts); }` beside `renderLesson` in `src/chess/index.js`. (No unit test: the replay logic is chess.js; the stepping is covered by the Task 9 smoke test.)
- [ ] **Step 2:** `npm run build` → succeeds; `npm test` → all pass.
- [ ] **Step 3: Commit** `git commit -am "Chess: a non-interactive line stepper board"`

---

### Task 6: The page shell, Overview and line page

**Files:**
- Rewrite: `src/ui/screens/opening.js` (`openingScreen`; keep `openingsScreen` from Task 4 and `meter`)
- Create: `src/ui/screens/openingline.js`
- Modify: `src/ui/app.js`, `src/ui/styles.css`

**Interfaces:**
- Consumes: Task 1 functions; `game.renderLineStepper` (Task 5); `game.openingLessons`, `game.repertoireLine(id)`, `game.getDrill(id)`, `game.formatMove`, `game.formatLine`, `recognitionRows(group, table)`.
- Produces: `renderLinePage(app, game, group, lesson, lineId, host, {onNext, nextLabel}) -> cleanup()` in `openingline.js`; `app.markTaught(conceptId)` in `app.js` (marks taught and saves, no navigation; `startConcept` and `markLearned` call it); classes used by Task 9: `.op-tabs` (page tab buttons, `aria-current="page"` on the current one), `.op-overview`, `.op-line`, `.op-chapter` (with `.op-remember` inside), `.op-chips` (move chip buttons, current one `aria-current="true"`), `.op-note`, `.op-dev` (one button per deviation, text starts "If "), `.op-backline` ("Back to the line"), `.op-wiki` (a `<details>` with summary "Read more from Wikibooks"), `.op-foot` (footer text exactly `* Written by Claude.`), `.op-test`.

- [ ] **Step 1: Shell.** `openingScreen` builds `pagesFor(group)`, picks `pageIndex(pages, params.page)`, draws the back bar and title (`openingTitle`), the `.op-tabs` row (`Overview`, `Line 1`…, `Test`), and the current page. Switching tabs sets `params.page = pageKey(page)` and redraws only the page area, destroying the previous page's boards. Each page ends with its primary "next" button: Overview "Start with line 1"; line N "Next: Line N+1" or "Next: Test". The footer `.op-foot` shows when the page showed any `by: "claude"` text.
- [ ] **Step 2: Overview** per the spec's Overview section: eyebrow, `group.prefix` on a small board (`game.renderLesson` as today), "What it is and how to spot it" (`overview.about`), "Your plan" (`overview.plan`), each with ` *` when `overview.by === 'claude'`, or "Not written yet" when empty; the table rows compact; `.op-wiki` with the Wikibooks text and attribution when `wikibooks` is set; the line list; "Practice against the computer" as today.
- [ ] **Step 3: Line page** (`openingline.js`) per the spec's Line page section. State: `ply` (start 0) and `dev` (null or a deviation). ◀ ▶ buttons, ArrowLeft/ArrowRight keys while the page is shown, and chip taps change `ply`; the chapter bar (`chapterAt`) shows "Part i of n: title", dots, and `.op-remember`; none when the line has no chapters. The note card shows the move (`game.formatMove`), "You"/"Them" (`isYourPly`), `noteAt` + ` *` or "Not written yet", and one `.op-dev` button per `deviationsAt(line, ply)` labelled `If <move number and move> instead`. Tapping one sets `dev`, shows `deviationMoves` on the board from ply `atPly` on, and replaces the chips with the deviation's moves and a `.op-backline` button; ◀ ▶ step inside it; Back returns to `atPly`.
- [ ] **Step 4: Layout.** `src/ui/styles.css`: `.op-*` rules with the existing tokens. At `min-width: 900px` the line page is two columns, the board column sticky (`position: sticky; top: 12px`) as `.gm-rv-*` does in Review.
- [ ] **Step 5: Check by hand and commit.** `npm run build`, open `dist/gamemaster.html` via `node tools/serve.mjs`, go to Openings → Sicilian Defense (White): tabs, stepping, keyboard, an unwritten line ("Not written yet", no chapter bar), the French (one line). `npm test` passes.

```bash
git add src/ui/screens/opening.js src/ui/screens/openingline.js src/ui/app.js src/ui/styles.css
git commit -m "Opening pages: tabs, Overview and the step-through line page"
```

---

### Task 7: The Test page

**Files:**
- Create: `src/chess/opentest.js`
- Modify: `src/chess/index.js`, `src/ui/screens/opening.js`

**Interfaces:**
- Consumes: `testStart`, `testAutoplay`, `testAnswer`, `testSummary`, `chapterAt`, `noteAt` (Task 1); `hintFor(Chess, fen, expectedUci, contentHint)` from `src/chess/explain.js`; `GmBoard` input (`enableInput({color, getMoves, onMove})`, `setAccepting`, `flash(squares, 'good'|'bad')`, `showLast`).
- Produces: `game.renderOpeningTest(container, {lines: [{id, heading, moves}], side, hintAt(lineId, ply) -> string|null, noteAt(lineId, ply) -> string|null, theme, calm, sound, onDone(summary)}) -> {destroy()}`; DOM: `.gm-optest`, its status line `.gm-optest-say` (role `status`), and the end summary `.gm-optest-end`.

- [ ] **Step 1: Implement `renderOpeningTest`.** Per line: show its heading and "Line i of n"; reset the board to the start, oriented to `side`; run `testAutoplay` and animate the played moves (about 450 ms apart); accept your move, convert it to SAN with chess.js and call `testAnswer`. `right`: flash good, say the note if any. `retry`: flash bad, reset to the position before the move, show the hint: `hintAt(lineId, ply)` (the chapter's `remember`) as the content hint passed to `hintFor`, so the mechanical "Look for a quiet move" is added after it, and highlight the from-square as drills do. `shown`: play the right move and say "The move was X." plus its note. At `done`: `.gm-optest-end` lists each line's heading with "right first time: right of total" and calls `onDone(testSummary(state))`. Nothing is saved to `gs.attempts`.
- [ ] **Step 2: The Test page** in `opening.js`: on first show, call `app.markTaught('op:' + group.id)`; mount `game.renderOpeningTest` with the group's lines (`heading` from `lineHeading`), `hintAt` from `chapterAt(...).chapter.remember`, `noteAt` from the lesson; under it "Practice against the computer". The old "Start drills on this opening" button is not kept.
- [ ] **Step 3: Check by hand** (served build): the Alapin test as White and the Italian group (`b-e4-italian`) as Black, including a deliberate wrong move twice. `npm test` passes.
- [ ] **Step 4: Commit** `git commit -am "Opening pages: the Test page, two tries with chapter hints"`

---

### Task 8: The Alapin content and line w14

**Files:**
- Modify: `content/repertoire.json`, `content/opening_lessons.json`, `tests/chess/logic.test.mjs`, `docs/line-check.md`, `docs/gap-report-2026-12-03.md`

**Interfaces:**
- Consumes: the v2 format (Task 2), the checks (Tasks 2 and 3).
- Produces: group `w-e4-c5` fully written; repertoire line `w14`.

- [ ] **Step 1: Add `w14`** to `content/repertoire.json` after `w13`, with the fields `w07` has: `id: "w14"`, `module: 4`, `type: "repertoire"`, `side: "white"`, `against: "Sicilian (1...c5), 2...Nc6"`, `moves: ["e4","c5","c3","Nc6","d4","cxd4","cxd4","d5","exd5","Qxd5","Nf3"]`, `note: "Take back on d4 with the c-pawn for two center pawns, then develop."`, `tsvAnchor` (the longest matching lichess-org/chess-openings row; find it in the table with `pgnToSan`), `verification: "legal (move checker); checked by tools/check_lines.mjs 2026-12-11 (Stockfish 19 lite, Lichess masters and club explorer)"`. Update `tests/chess/logic.test.mjs` line 222 (`28` → `29`) and line 367 (`+ 28` → `+ 29`).
- [ ] **Step 2: Choose deviations** from the cached explorer data: for each opponent ply of `w06`, `w07`, `w14`, the opponent moves with at least 15% of club games (`tools/cache/explorer-club.json`) or a well-known trap (3...Ne4 in `w07`), at most 3 per line. Required: `w14` 4...e6 (32% of club games); `w06` 4...cxd4 (35%, the club's top move there).
- [ ] **Step 3: Write `w-e4-c5`** in `content/opening_lessons.json`: `overview` (`title: "Sicilian: the Alapin"`, `about`, `plan`, `by: "claude"`); `lines.w06`, `lines.w07`, `lines.w14`, each with `title` ("Against 2...d5", "Against 2...Nf6", "Against 2...Nc6"), 2 to 4 `chapters` with `remember`, a note for every ply, the deviations from Step 2, `by: "claude"`. Keep the existing `wikibooks` block. The mockup notes for `w07` (https://claude.ai/artifact/2LA1awYYDoqAinRTnAbecZ) are a starting point, not final.
- [ ] **Step 4: Check everything**

Run: `node tools/check_content.mjs` → `problems 0 []`.
Run: `node tools/check_lines.mjs` (network; uses the token in `~/.lichess_token`) → `FAIL 0`; every "check" flag on `w14` and the deviations is either the expected masters-rarity of 2...Nc6 or explained in that move's note.
Run: `node tools/gap_report.mjs`; `npm test` → all pass.

- [ ] **Step 5: Commit**

```bash
git add content/repertoire.json content/opening_lessons.json tests/chess/logic.test.mjs docs/line-check.md docs/gap-report-2026-12-03.md tools/cache
git commit -m "Alapin: overview, three lines with chapters, notes and deviations (Claude-written); new line w14 vs 2...Nc6"
```

---

### Task 9: Smoke tests, screenshots and docs

**Files:**
- Modify: `tests/ui/smoke.py` (`run_openings`, and the concept check at lines 208-212), `tests/ui/park_shots.py`, `CLAUDE.md`

- [ ] **Step 1: Rewrite `run_openings`** to check, on phone and desktop:
  - index: White tab shows the two list titles; Black tab shows "Openings you meet" and "Defenses you could play"; French appears under the Black tab's "Defenses you could play" and not under White's lists; every row is enabled.
  - Alapin (`w-e4-c5`): `.op-tabs` has `Overview, Line 1, Line 2, Line 3, Test`; Overview shows `.op-wiki` closed with its attribution link, and `.op-foot` with text `* Written by Claude.`.
  - Line 2 (`w07`): ▶ five times shows `.op-chips [aria-current=true]` text containing `e5`; `.op-chapter` text changes between ply 3 and ply 4; ArrowLeft goes back one; the `.op-dev` button "If 3...Ne4 instead" changes the chips and `.op-backline` restores them.
  - an unwritten group (French, White, `w-e4-e6`): its line page steps and the note card reads "Not written yet"; no `.op-chapter`.
  - a group with no lines (`n-dutch-defense`): only the Overview tab; "No lines yet".
  - Test (Alapin): reaching the Test tab marks the opening taught (`window.__gm.app` concept check as the old test did); a wrong move then the right one, by clicking squares as `run_practice` does, gives `.gm-optest-say` text containing the hint and then a right-answer message.
  - Change lines 208-212 so the concept check expects the new page (`.opening .op-tabs`) instead of `.card` count and the old drill button.
- [ ] **Step 2: Screenshots.** Add to `park_shots.py`: Alapin Overview, Line 2 at ply 5, and Test, phone and desktop, light and dark (`shots/park-opening-*`). Look at all of them; fix clipping or overlap.
- [ ] **Step 3: Run everything**

Run: `npm run build` → page under 8 MB.
Run: `PYTHONIOENCODING=utf-8 .venv/Scripts/python.exe tests/ui/smoke.py` → no failures.
Run: `node tests/chess/browser/build.mjs` then `PYTHONIOENCODING=utf-8 .venv/Scripts/python.exe tests/chess/browser/smoke.py` → no failures.
Run: `npm test` → all pass. Run: `npm run check` (about 11 minutes, in the background) → `problems 0`.

- [ ] **Step 4: Docs.** In CLAUDE.md's "Concepts, openings and two tries" section, replace the openings paragraph's v1 description (slots recognition, mainLines, objectives, counters; "Not written yet" slots; the three sections) with the v2 format, the pages (`opening.js`, `openingline.js`, `openingpages.js`, `linestep.js`, `opentest.js`), the index lists, and that the Test marks an opening taught. Add the new smoke checks to the smoke-test notes.
- [ ] **Step 5: Commit**

```bash
git add tests/ui/smoke.py tests/ui/park_shots.py CLAUDE.md
git commit -m "Opening pages: smoke tests, screenshots and CLAUDE.md"
```
