# Teaching flow, drill feedback, opening practice and more puzzles: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Implement Chris's change list of 2026-12-03 (items 1–9) in Gamemaster and produce the content gap report (item 10).

**Architecture:** Concepts become a first-class layer: every content drill carries `conceptId`/`conceptIds`, the saved record gains `gs.concepts` (taught markers, merged like the other core fields), and the core queue only serves drills whose concepts are taught. Opening groups (White by Black's reply, Black by White's first move) are derived in `src/chess/openings.js` and drive the opening lesson pages, the practice-vs-book mode and the mastery view. Drill renderers get a two-try state machine with hints and checker/engine explanations.

**Tech Stack:** Vanilla ES modules bundled by esbuild into one HTML page; chess.js 1.4.0 and cm-chessboard 8.15.7 from jsDelivr at runtime; Stockfish 19 lite (worker) for engine output; node:test; Playwright smoke tests from `.venv`.

**Spec:** `C:\Users\cknig\Downloads\Gamemaster changes 2026-12-03.md` (the change list; wins over SPEC.md where they conflict), `SPEC.md`, `BRIEF.md`, `CLAUDE.md`. Decisions Chris made on 2026-12-03 (in chat):
1. Claude sets concept boundaries from existing content (no new teaching text) and lists them in the final report.
2. Drills with no written hint get a mechanical hint built from the solution move (highlight the piece; "look for a check/capture").
3. New puzzles come from `C:\Users\cknig\OneDrive\Documents\lichess_db_puzzle.csv.zst` (read only; nothing else in that folder is touched).
4. Nothing is fetched from the lesson-sources document this round; the gap report points each gap at a source.
5. Undo appears in free play and in book-practice games, not in drills or Rush.

## Global Constraints

- Do not write chess content. New JSON files hold structure (ids, references, titles copied from content) and empty text slots only.
- Every position or line that goes into `content/` passes `npm run check` (chess.js) and the Python move checker (`checker/mini_chess.py`).
- Storage pattern: artifact db + user, localStorage mirror, merge never overwrite; new record fields go in the existing `-core` shard and through `migrate`, `merge`, `applyReset`.
- Page budget: `dist/gamemaster.html` ≤ 3 MB (change list item 9). If more puzzles would exceed it, stop and report.
- Look: keep the current "Park table" styling and class conventions (`src/ui/styles.css`, `src/chess/css.js`); phone-first (portrait, 44 px targets, controls in thumb reach).
- Core (`src/core/`) stays game-agnostic: no chess names, no DOM.
- Keep `npm test`, `npm run check`, both smoke suites and `npm run build` passing; update smoke tests when flows or text change.
- No `alert/confirm/prompt`; no network calls from the page except the existing CDN, fonts and engine files.

## Review Focus

1. **Existing progress after upgrade:** Chris's saved record has no `concepts`; the app must load, show reviews as gated (no crash), and Home/Train must route him to a teaching step rather than an empty screen. Test: migrate an old record, buildQueue returns [] and the UI shows the "learn first" card.
2. **Multi-theme puzzles:** a puzzle carrying two concepts (e.g. `mateIn1+smotheredMate`) must not appear until both are taught. Test in Task 3.
3. **Undo while the computer is thinking:** the pending engine move must be cancelled and must never land on the restored position. Test in Task 7.
4. **Leaving book then undoing:** the deviation is recorded once (first deviation), and taking back restores book state from the move list. Test in Task 8.
5. **Merge of `concepts` across devices:** taught on phone, not on laptop → taught after sync; profile reset clears older markers. Test in Task 2.

---

### Task 1: More puzzles from the Lichess file (item 9)

**Files:**
- Create: `tools/add_puzzles.mjs`, `tools/check_puzzles.py`
- Modify: `content/gamemaster_puzzles.json`, `CLAUDE.md` (content line), tests that hard-code 3030 if any

**Interfaces:** Produces the same file shape `{source, rowsScanned, puzzles:[{id,fen,moves,rating,themes,sel,module}]}`; every existing puzzle object kept byte-for-byte (ids, order first).

- [ ] Confirm source: existing fields map to Lichess columns (PuzzleId, FEN, Moves, Rating, Themes) and `tools/gamemaster_filter.py` is the filter. Read the zst header row via Node `zlib.createZstdDecompress()` (Node 26; no package install).
- [ ] `node tools/add_puzzles.mjs --src <zst> --target <perBand>`: same filters as `gamemaster_filter.py` (800 ≤ rating < 2200, RatingDeviation ≤ 90, Popularity ≥ 85, NbPlays ≥ 500), same 7 bands × 16 themes, seeded reservoir sampling (seed 17), existing puzzles count toward their cells and are never dropped, new rows exclude existing ids, `sel`/`module` computed exactly as the filter does. Output compact JSON like the original.
- [ ] `tools/check_puzzles.py`: replays every puzzle with `checker/mini_chess.py` (`Position`), fails on an illegal move, and on a mate-theme puzzle not ending in mate. Run it and `npm run check`; both must report 0 problems.
- [ ] Size: try `--target 87` (≈600 per theme). `npm run build`; if the page > 2.9 MB retry 72, then 58; if 58 still exceeds 3 MB, stop and report sizes (do not change the budget).
- [ ] `npm test` passes (fix count-based assertions only). Commit.

### Task 2: Core: taught concepts, gated queue, attempt stats

**Files:**
- Create: `src/core/concepts.js`, `tests/core/concepts.test.mjs`
- Modify: `src/core/schema.js`, `src/core/merge.js`, `src/core/storage.js`, `src/core/queue.js`, `src/core/session.js`, `src/core/stats.js` (`moduleStatus`), `src/core/index.js`

**Interfaces:**
- Record: `gs.concepts = { [conceptId]: { taughtAt: number, updatedAt: number } }` (default `{}`); stored in the `-core` shard.
- `isTaught(gs, id) -> bool`; `markTaught(gs, id, now) -> bool` (no-op if already taught); `drillReady(drill, gs) -> bool` (true when `drill.conceptIds` is absent/empty or every id is taught).
- `poolFor(game, gs, moduleId, tag, concept)`: drops drills where `!drillReady`; `concept` keeps only `d.conceptId === concept`. `buildQueue({..., concept})` and `rushQueue` go through it. `placementQueue` is NOT gated (calibration).
- `moduleStatus`: a module with `open: true` is `'unlocked'` from the start (unless mastered).
- `session.record({detail})`: if `detail.stat` is a plain object of ≤ 8 number/string/boolean values, copy it to the attempt as `stat`.

- [ ] Tests (write first, see them fail): `markTaught` sets both stamps; `drillReady` false until all `conceptIds` taught; `buildQueue` never returns an untaught drill and returns `[]` when nothing is taught; `concept` option restricts; `rushQueue` gated; `placementQueue` not gated; merge keeps the union with per-key newer `updatedAt` and is commutative; `applyReset` drops markers older than `resetAt`; storage round-trip writes `concepts` in the core doc; `migrate` of an old record yields `concepts: {}`; `detail.stat` copied, non-plain values dropped; `open` module unlocked at start.
- [ ] Implement; `npm test` green. Commit.

### Task 3: Chess: concepts, opening groups, structure files

**Files:**
- Create: `content/concepts.json`, `content/opening_lessons.json`, `src/chess/concepts.js`, `src/chess/openings.js`, `tests/chess/concepts.test.mjs`, `tests/chess/openings.test.mjs`
- Modify: `src/chess/drills.js`, `src/chess/index.js`, `build.mjs` (embed the two JSON files as `gm-concepts`, `gm-opening-lessons`), `src/main.js` (read them into `content`)

**Interfaces:**
- `content/concepts.json`: `{version:1, concepts:[{id, moduleId, order, title, kind:'motif'|'card'|'opening', motifId?, cardParagraphs?:[int], text:'', examples:[{kind:'card'}|{kind:'endgame', id}], drills:{tags?:[], endgames?:[], types?:[]}, requires?:[conceptId]}]}`. Concepts (titles from content):
  - m1: one per motif, ids = motif ids (fork, pin, skewer, discoveredAttack, doubleCheck, hangingPiece, deflection, attraction), `kind:'motif'`, `drills.tags:[id]`.
  - m2: backRankMate, smotheredMate, mateIn1, mateIn2, mateIn3 (motif order), same pattern.
  - m3: `m3-kp-win` "King and pawn: opposition and key squares" (card ¶0, example card; endgames eg01 eg02 eg03 eg04 eg06 eg09 eg10 eg19); `m3-kp-special` "King and pawn: stalemate, the square, rook pawns" (no text, no example; eg05 eg07 eg08); `m3-kp-defend` "King and pawn: defending" (card ¶0; eg11–eg18; tags pawnEndgame; requires m3-kp-win); `m3-lucena` "Rook endings: the Lucena position" (card ¶1; example endgame eg20; eg21–eg24); `m3-rook-defend` "Rook endings: the Philidor and defending" (card ¶2; example endgame eg25; eg26–eg30; tags rookEndgame; requires m3-lucena).
  - m4: `m4-principles` (card ¶0, example card, no drills); `m4-types` "The five player types" (card ¶1–6; types openingRecognition, openingIntent). Opening concepts are generated, not listed: `op:<groupId>`, one per group with lines, drills = its repertoire lines.
- Drill tagging (`attachConcepts(drills, concepts, groups)`): `conceptIds` = concepts in the drill's module whose rules match it, plus their `requires`, ordered by concept order; `conceptId` = the last. Drills shown as a worked example (endgames listed in a concept's `examples`, and the puzzles in `motif_lessons.json` examples) get `conceptId: '__example__'`, `conceptIds: ['__example__']`, a marker that is never taught, so they never enter a drill queue.
- `game.concepts` (ordered), `game.conceptById(id)`, `game.conceptsFor(moduleId)`, `game.openingGroups`, `game.openingLessons` (parsed skeleton); module m4 gets `open: true`.
- `openingGroups(repertoire, openingsTable) -> [{id, side:'white'|'black', first:'e4'|'d4'|'c4'|'Nf3', name, lineIds:[], defense?:true, prefix:[san]}]`:
  - White (Chris plays White): group lines by Black's reply `moves[1]`; id `w-e4-<reply>`; name = family of the openings_table black-side row whose moves are exactly `[e4, reply]`, else `1...<reply>`.
  - Black, fixed table in code: `b-e4-italian` Italian Game [b01 b02 b03], `b-e4-ruy` Ruy Lopez [b04 b05], `b-e4-scotch` Scotch Game [b06], `b-e4-four-knights` Four Knights Game [b07], `b-e4-kings-gambit` King's Gambit [b08], `b-e4-vienna` Vienna Game [b09], `b-d4-qgd` Queen's Gambit Declined [d01 d02 d03], `b-d4-catalan` Catalan Opening [d04], `b-d4-london` London System [d05], `b-d4-colle` Colle System [d06].
  - No-line entries: openings_table black-side rows starting 1.e4 with reply ≠ e5, or 1.d4 other than the QGD (`defense:true`, Chris would play them as Black), and white-side rows whose first move is c4 or Nf3 (English, Zukertort, Réti). `lineIds: []`.
  - `prefix` = longest common SAN prefix of the group's lines (row moves for no-line entries).
- `recognitionRows(group, openingsTable)`: table rows whose moves start with the group's first two plies (shown as written: family, pgn, playerType, aim).
- `content/opening_lessons.json`: `{version:1, openings:{[groupId]:{recognition:'', objectives:'', mainLines:{[lineId]:''}, counters:{[lineId]:''}}}}` for every group, generated once by `tools/make_opening_skeleton.mjs`.
- [ ] Tests: every content drill has a `conceptId` (own drills excluded); `p:` puzzles with two sel tags carry both; pawnEndgame puzzles carry [m3-kp-win, m3-kp-defend]; example drills are `__example__`; group counts (white e5 → 5 lines, Sicilian 2, the other six 1; Black 10 groups with lines; no-line entries include French, Caro-Kann, Scandinavian, Sicilian, QGA, KID, Grünfeld, Nimzo-Indian, Dutch, Benko, English, Zukertort, Réti); every repertoire line in exactly one group; skeleton has a key for every group and line; m4 `open`.
- [ ] Implement; `npm test`, `npm run check`, `npm run build` green. Commit.

### Task 4: UI: teaching step first, then drills (item 1)

**Files:**
- Create: `src/ui/screens/concept.js`
- Modify: `src/ui/app.js` (route `concept`, helpers `app.conceptTaught`, `app.teach(conceptId)`, `app.nextConcept(moduleId)`), `src/ui/screens/lesson.js` (module page lists concepts), `src/ui/screens/motif.js` (CTA marks taught), `src/ui/screens/train.js`, `src/ui/screens/session.js` (pass `concept`; empty pool card), `src/ui/screens/summary.js` ("Next concept" button), `src/ui/screens/home.js` + `athand.js` (warm-up only from taught drills), `tests/ui/smoke.py`, `tests/chess/browser/smoke.py`

**Interfaces:** session params gain `concept`; `app.startConcept(conceptId, {kind})` = markTaught + saveNow + go('session', {kind, moduleId, concept, length: 10}).

- [ ] Concept screen: eyebrow module, title; text = card paragraphs (by index) + `concept.text`; when both empty, muted "Lesson text for this concept hasn't been added yet."; worked examples: `card` → `game.renderLesson(card, host, {noBody:true})`; `endgame` → `game.renderLesson({example:{fen, solution:line, notation:'san', caption:note}}, ...)`; `motif` concepts route to the motif screen; `opening` concepts route to `opening` (Task 9; until then a placeholder card). CTA: "Start drills on this concept" (10) or, with no drills, "Mark as learned".
- [ ] Module page: lesson card stays at the top; below it "Concepts" in order with status ("Learned · 72%" from tag/concept attempts, or "Not learned yet"), the first unlearned marked "Next". "Practice what you've learned" button when any is learned.
- [ ] Learning session from Train with a module: next unlearned concept's teaching step with `then:{kind:'learning'}`; all learned → today's flow. Summary of a concept session offers "Next concept: <title>" when one remains in that module.
- [ ] Quick/Rush/mixed with an empty pool: card "Nothing to drill yet: learn a concept first" + button to the first unlearned concept of the first unlocked module. Placement unchanged.
- [ ] Smoke suites: seed taught concepts where they start sessions; add `run_concepts`: a fresh profile's Start session shows the learn-first card; teaching step → drills → every served drill's concept is the taught one.
- [ ] Commit.

### Task 5: Two tries, hints and explanations (item 2)

**Files:**
- Create: `src/chess/explain.js`, `tests/chess/explain.test.mjs`
- Modify: `src/chess/logic.js` (machines: `retry()` after a wrong move), `src/chess/renderer.js` (PuzzleRun, EndgameRun, RepertoireRun, OwnGameRun), `src/ui/screens/session.js` (async explanation append), `tests/chess/logic.test.mjs`, smoke suites

**Interfaces:**
- Two tries when `ctx.mode` is `'session'` or `'lesson'`; one try in `'rush'` and `'placement'` (unchanged).
- `hintFor(Chess, fen, expectedUci, contentHint) -> {square, text}`: text = content hint if any (`motif.missTip` of the drill's concept for m1/m2), then a mechanical line: "Look for a check." / "Look for a capture." / "Look for a quiet move." from the expected move's flags; `square` = from-square to highlight.
- `checkerFacts(Chess, fenBefore, wrongUci, expectedUci, payload, type) -> string[]` (only facts chess.js can confirm): mate puzzles: "<move> is not checkmate; <opponent> can answer <legal reply>."; any drill: the moved piece can be captured for free (undefended) → "After <move>, <capture> wins your <piece>."; strict endgame: "Only <accepted moves> keep the <win/draw> here (solver-checked)."; repertoire: "<move> is not in your line."
- `engineReason(fenBefore, wrongUci, expectedUci) -> Promise<string|null>` (renderer side, `getEngine().analyse`, depth 12, 4 s timeout): "The engine answers <reply> and rates your move <a>; the right move rates <b>." null on timeout/error.
- Grading: correct on the first try → correct; solved after a wrong move → `correct:false`, title "Solved on the second try"; a voluntary Hint keeps today's rule (correct, `hinted:true`). Second wrong move → `correct:false`, show the correct move (arrow + play it), body = checker facts + content explanation that exists (puzzle line; endgame `note`; repertoire `note`), then the engine line when it arrives (`detail.explainLater` promise; session appends it to the feedback card). Where none exists the explanation is empty (gap report).
- [ ] Tests: machine retry returns to the pre-move position and accepts the solution; `hintFor` flags; `checkerFacts` on fixed FENs (mate miss, hanging piece, strict endgame, repertoire); renderer mode rule (pure helper `triesFor(mode)`).
- [ ] Implement, update smoke expectations (wrong move → hint card, second wrong → answer). Commit.

### Task 6: Rush end-of-run review (item 7)

**Files:** Modify `src/ui/screens/summary.js`, `src/ui/styles.css`, `tests/ui/smoke.py`

- [ ] Rush summary adds "Review your misses": for each missed puzzle in run order: mini board (via `game.renderMotifExample({fen, moves}, ...)` with its step controls, or `renderMini` + line text if that can't take a bare puzzle), theme, "Your move: X" (scoresheet `sheet.your`), "The line:" full solution from the puzzle data in figurines. During the run nothing changes.
- [ ] Smoke: a rush with a forced miss shows one review entry with the right line. Commit.

### Task 7: Undo in games against the computer (item 6)

**Files:** Modify `src/chess/play.js`, `src/ui/screens/play.js`, `src/chess/css.js`, `tests/chess/play.test.mjs`, `tests/ui/smoke.py`

**Interfaces:** `renderPlay` ctx `allowUndo:true`; handle `undo() -> bool`; state/record gain `takebacks` (count). Pure helper `undoPlan(sansLength, userColor, turn, thinking) -> number` (plies to pop: computer thinking → 1; user to move with a computer reply after their move → 2; otherwise 0).
- [ ] Undo button in `.gm-ctrls` (no confirmation), disabled when nothing to take back or the game is over. Thinking → `token++` + engine stop, then pop. Board, move list and last-move marks redraw from the remaining moves.
- [ ] Free play: rating rules unchanged; recent games show "· N takebacks" when N > 0 (log as open question in the report). Not in drills or Rush.
- [ ] Tests: `undoPlan` cases; a late engine reply after undo is ignored. Commit.

### Task 8: Practice against a chosen defense or opening (items 4, 5)

**Files:**
- Create: `src/chess/book.js`, `src/ui/screens/practice.js`, `tests/chess/book.test.mjs`
- Modify: `src/chess/play.js` (book option), `src/chess/index.js`, `src/ui/app.js` (route `practice`), `src/ui/screens/train.js` (entry card), smoke suites

**Interfaces:**
- `pickLine(group, attempts, rng) -> lineId`: the group line with the fewest practice attempts (`mode:'practice'`), ties random.
- `bookStep(lines, current, sans) -> {inBook, current, next:san|null, expected:san|null}`: lines consistent with `sans`; keep `current` while consistent, else switch to a consistent line in the group; `next` = computer's book move; `expected` = book move for the user; `inBook:false` when no line continues.
- renderPlay ctx `book: {lines:[{id, moves}], current, side}` + `onBookEvent({type:'complete'|'deviate', lineId, depth, len, bookSan})`: computer plays book moves while in book, then the engine at the user's rating. User deviation → immediate flag in the status area: "Off the book. The line plays <san> here." with the book move marked on the board and buttons "Take back" (= undo) and "Play on".
- Each practice game records exactly one attempt when its book phase resolves (line completed, or first deviation even if taken back): `{drillId: lineId, moduleId:'practice', tags:[], correct: stayed, timeMs:0, mode:'practice', stat:{group, len, depth, side}}`. Unrated; not added to the computer-rating game list; end panel offers Review this game / Copy PGN.
- Practice screen: side switch (White / Black); White lists groups by Black's reply; Black lists by White's first move (1.e4, 1.d4, 1.c4, 1.Nf3) with Chris's repertoire groups first and no-line entries shown disabled with "No lines yet". Each row shows line count.
- [ ] Tests: `pickLine` rotation; `bookStep` follow, branch switch, end of line, deviation; one attempt per game including deviate-then-takeback. Commit.

### Task 9: Opening lessons and mastery view (items 3, 8)

**Files:**
- Create: `src/ui/screens/opening.js`, `src/chess/openstats.js`, `tests/chess/openstats.test.mjs`
- Modify: `src/ui/app.js` (route `opening`, Openings entry), `src/ui/screens/concept.js`, `src/ui/screens/progress.js`, `src/ui/screens/practice.js` (bars on rows), `src/ui/styles.css`, smoke suites

**Interfaces:**
- Opening screen (`opening`, params `{groupId}`) = teaching step for `op:<groupId>`: (1) Recognition: the identifying moves on a board, the matching openings_table rows as written (family, moves, player type, aim), and the `recognition` text slot; (2) The opponent's main lines and aims: each line's `against`, moves (step through on a board), deepest named position, table aim where a row matches, `mainLines[lineId]` slot; (3) Your objectives and counters: `objectives` slot, each line's `note` as written, `counters[lineId]` slot. Empty slots show muted "Not written yet". Buttons: "Start drills on this opening" (marks taught), "Practice against the computer". No-line entries open the page with "No lines yet".
- Openings index screen: White and Black tabs, grouped as in Task 8, every opening open.
- `openingStats(attempts, groups, drillsById) -> {[groupId]: {book:{n, stayed}, depth:{n, avg}, drills:{n, correct}, lines:{[lineId]: same shape}}}`; book/depth from attempts with `stat` (practice games and repertoire drills, which now send `detail.stat`), drills from repertoire drill attempts; last 50 per line.
- Progress screen "Openings" card: per opening three meters (Stays on book, Depth vs length, Drill accuracy) with numbers, `<details>` expanding to lines; both colours. RepertoireRun sends `detail.stat = {group, len, depth, side}`.
- [ ] Tests: `openingStats` on a hand-built log; repertoire detail.stat values. Commit.

### Task 9b: Fill opening lessons from Chris's Wikibooks file (decided 2026-12-03)

**Files:**
- Create: `tools/wikibooks_to_lessons.mjs`, `tests/chess/wikibooks.test.mjs`
- Modify: `content/opening_lessons.json`, `src/ui/screens/opening.js`, `src/ui/screens/settings.js` (credits line)
- Read only: `content/gamemaster_wikibooks_openings.txt` (Chris's file; commit it unchanged)

**Interfaces:**
- `parseWikibooks(text) -> [{page, url, revision, title, sections:[{heading, level, text}]}]`; `wikiToPlain(wikitext) -> string`: links `[[a|b]]` → `b`, `[[a]]` → last path part, `'''x'''`/`''x''` → `x`, templates `{{...}}` and `<div>`/`<ref>` removed, list bullets kept as "• ", the `{{Chess Opening Theory/Position|...}}` header and "References"/"See also" sections dropped. Theory tables are kept only as plain move rows if they parse cleanly, else dropped.
- Page → group: a page matches the group whose identifying `prefix` (Task 3) equals the page's move path, or the deepest page whose path is a prefix of the group's lines. A page may serve several groups (e.g. `1. e4/1...e5/2. Nf3` for the e5 groups).
- Slot filling (`opening_lessons.json` gains `sources:[{page,url,revision}]` per group): `recognition` ← the page's top section text (the `== move · name ==` section, before its first `===` subsection); `mainLines` ← per line, the text of the deepest page on that line's path (its subsections joined with their headings); `objectives` and `counters` stay empty unless a page section heading names the side Chris plays (then leave it for Chris: do not infer). Text is copied, never rewritten or summarised.
- Opening screen shows each filled slot with "From Wikibooks: <page link>, CC BY-SA" under it. Settings credits add "Opening explanations: Wikibooks, Chess Opening Theory (CC BY-SA), linked on each lesson."
- [ ] Tests: `wikiToPlain` cases (link forms, bold/italic, templates, refs); every group with a matching page has ≥ 1 source; Catalan has none; no slot text contains `[[`, `{{` or `'''`.
- [ ] Gap report (Task 10) lists slots still empty after filling. Commit.

### Task 10: Gap report and full verification (item 10)

**Files:** Create `tools/gap_report.mjs`, `docs/gap-report-2026-12-03.md`

- [ ] `node tools/gap_report.mjs` lists: concepts with empty text or no worked example; every opening lesson slot left empty, by group; hint coverage (content hint vs mechanical only) and explanation coverage by drill category with counts; groups with 0 or 1 lines.
- [ ] Run `npm test`, `npm run check`, `python tools/check_puzzles.py`, `npm run build` (page size), both smoke suites. All green. Commit.
