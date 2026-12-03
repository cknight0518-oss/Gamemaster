# Chess Learning Plan

## Changes 2026-12-03

Where the change list "Gamemaster changes 2026-12-03" disagrees with the sections below, the change list wins. The older sections are left as written. The conflicts:

- Look: Walnut Club is not the current look. The Park table look (light) and park at night (dark) stay. Change list: "Walnut Club look" in its project rules.
- Page size: there is no 3 MB cap. build.mjs enforces 8 MB for the page and 15 MB for all files (the artifact limit is 16 MB). Change list: item 9, "Page budget".
- Lessons: one concept at a time, not one lesson card per module. A concept's teaching step comes first, then drills on that concept only. Change list: item 1.
- Unlocking: every opening, White and Black, is open from the start, with mastery tracked per opening and per line; there is no unlock chain. Change list: item 8.
- Wrong moves: two tries in session and lesson drills (hint after the first miss, the correct move and why after the second); one try in Rush and Placement. Change list: item 2. This replaces "a wrong move fails the item".
- Puzzles: about 600 per theme, not about 200. Change list: item 9.
- Repertoire drills: two tries per ply, plus practice games against the computer that follow the book. Change list: items 4, 5 and 8.
- Placement: the placement test is not gated by concepts; it calibrates your level before any teaching step. Change list: item 1.

## Goal

Relearn chess properly, with real theory. Chris was strong as a kid but has no adult rating and has played only sparingly on chess.com. The plan pairs spoken concept lessons with the Claude voice coach and drill-based repetition in a separate trainer. Budget is minimal: this is a fun project, so free and public sources are preferred.

## How it works

- Claude teaches each concept out loud, in short spoken intros.
- Chris drills the concept in a trainer with a visual board.
- Afterward, Claude and Chris talk through what he missed.
- Voice cannot show a board, so positions are described in standard notation (for example, knight to f3), with a board open on chess.com or Lichess.
- Planned workflow: Claude plans and reviews, cheaper models do the building. Handoff: in a text chat, Claude can start Sonnet sub-agents to build and review, then check their work. Voice sessions cannot. The sub-agents have no network access in this setup.

## Step zero: find a baseline

Before module one, play a handful of rapid games (10 to 15 minutes) on chess.com or Lichess to get a rating, and do a few rounds of tactics puzzles. The results decide which module needs the most work. A rating is useful context but not required, since the trainer's placement round sets the puzzle level.

## Curriculum

1. **Tactics fundamentals.** Forks, pins, skewers, discovered attacks.
2. **Checkmate patterns.** Back rank, smothered mate, basic mating nets.
3. **Endgame essentials.** King and pawn endings, opposition, basic rook endings.
4. **Opening principles and repertoire.** Principles first, then a small repertoire as White and as Black. Includes the opening intent module below.
5. **Positional ideas.** Pawn structure, weak squares, piece activity.
6. **Calculation and planning.** Choosing candidate moves and checking them.

## Opening intent module (inside module four)

Chris's idea, modeled on reading a Pokemon doubles team: an opening reveals what kind of player you face and what they are trying to do. Each opening family gets an intent profile covering four questions: what is the opponent trying to do, what are they hoping I get wrong, how do I disrupt it, and how do I turn it to my advantage.

Examples of player types to cover:

- Gambit players want fast, messy tactics.
- Systems players, such as London players, want a comfortable structure they know well.
- Classical players take the center with pawns and develop by the book, as in 1.e4 e5 or the Queen's Gambit Declined.
- Hypermodern players invite you to take the center so they can attack it later.
- Universal players, in the style Chris associates with Magnus Carlsen, avoid committing to a recognizable system and aim to out-grind opponents in balanced positions.

These labels are teaching conventions, not standard terms, and sources group openings differently.

Drill format: Claude names the first few moves, and Chris says what kind of player this is and what he would do about it. Caveat: in chess the commitment is gradual, so the first moves give probabilities about intent, not a full reveal like team preview.

## Source list (free)

All of these came from web searches and should be verified before use.

**Concept books (public domain, Project Gutenberg)**

- Chess Fundamentals by José Raúl Capablanca: gutenberg.org/ebooks/33870. Covers first principles for endings, middlegame, and openings; best fit for modules three through five. Public domain in the US; status elsewhere may differ.
- Chess Strategy by Edward Lasker.
- Subject listing: gutenberg.org/ebooks/subject/1677.
- The Internet Archive also hosts scanned chess books, but check copyright notices item by item.

**Data and tools (Lichess)**

- Open database at database.lichess.org. The puzzle set had over 6 million rated, tagged puzzles in CSV format, last updated 2026-11-11. The tags allow drills by theme, such as forks or pins. This is the raw material for the tactics trainer.
- Opening names dataset: github.com/lichess-org/chess-openings, organized by ECO volume in TSV files, with names structured as family, variation, subvariation.
- Lichess opening explorer and analysis board, free, at lichess.org/opening. Source of truth for specific opening lines.
- OpeningTree (openingtree.com) can analyze your own games or grandmaster games.

## Known limits and cautions

- Claude is reliable on stable, widely discussed concepts. It is weaker on modern engine-era ideas and on exact move-by-move opening lines, which should be checked against the Lichess opening explorer.
- The public domain books are from the 1910s and 1920s and do not cover modern engine-influenced ideas. Lichess data partly fills that gap because it reflects current play.
- The Lichess database exports, including puzzles, are released under CC0, confirmed on database.lichess.org.
- The full Lichess puzzle set (over 6 million) is too large for an artifact. The build needs a curated subset, a few hundred puzzles per theme, pitched at Chris's rating.
- Open question: how much material a Claude Project can hold and how Claude would draw on it during a build. Test with one book before loading everything.

## Build requirements and scope

This is a personal tool for Chris, used inside Claude. Hosting and sharing are out of scope for now (a Netlify page for his friend Ethan and his dad was discussed and set aside).

Requirements as stated:

- A generic shell, so more games can be added later. Chris named Go, checkers, and Mahjong as candidates.
- Progress tracking.
- Drills that target his weaknesses, then keep working on them.
- Spaced repetition, so missed patterns come back at increasing intervals until they stick.
- Game review with Claude: Chris plays on chess.com or Lichess, exports the game as a PGN (the standard text format for a chess game), and pastes it to Claude to go through afterward.
- Playable across devices.
- Interactive and fun. Chris enjoys competing and wants sit-down competitive hobbies.

Limits and open questions:

- Claude cannot watch a board live over voice, so review happens after the game. Claude tracking a game move by move in notation is error-prone and not suited to serious review.
- Cross-device progress: confirmed workable. The Dino Truck Readers artifact saves progress to its own database tied to Chris's Claude account, with a browser copy as fallback. The trainer should use the same approach.
- Lesson intros are spoken in voice sessions and are not part of the trainer itself.
- Other games have not been researched. Mahjong has several rule variants, so one would need to be chosen first.

## Build spec, part 1: shell architecture

Draft for builder models, revised after a Sonnet review. The trainer is one HTML artifact that runs inside Claude, with no server and no AI calls in the page. Version 1 is the generic shell plus chess modules 1 to 4; modules 5 and 6 come in version 2.

### Platform

- One HTML file with inline CSS and JavaScript and no build step. Libraries load from CDNs that Claude artifacts allow (cdnjs, jsDelivr, unpkg). If a library fails to load, the page shows a plain error message, not a blank screen.
- Size budget: the published page stays under 3 MB, content included. The artifact limit is 16 MB; the reading game page is about 2.1 MB.
- Publish with the db and user capabilities declared. Without them, the account database is unavailable.
- Board UI: the board faces the side to move; a promotion picker appears on pawn promotion; correct moves flash green and wrong moves red, and the solution plays out after a fail; tap and drag both work.

### Storage

- Same pattern as Dino Truck Readers: save to the artifact database through window.claude.use("db"), keyed by the account id from window.claude.use("user"), with a localStorage mirror.
- Profiles: the record holds profiles keyed by name, default "Chris", so a later Julius track on the same account keeps its own progress.
- Merge, never replace: on load, combine the account copy and the local copy. Attempts merge as a union by attempt id. Each item's scheduler state keeps whichever copy has the newer item-level updatedAt. Never overwrite the account copy if the account read times out.
- Debounce saves by about 1.5 seconds and flush when the page is hidden.
- Reference excerpt from the Dino Truck Readers page:

```js
const db = await window.claude.use("db"); if (!db) return;
const user = await window.claude.use("user"); if (!user) return;
const uid = await user.id(); if (!uid) return;
const ref = db.doc("data/users/" + uid + "/progress");
const snap = await timeout(ref.get(), 10000); // on timeout, stay on localStorage this visit
// save: await ref.set(record)
```

### Saved record

- A schema version number, plus migrate() so old saves keep loading.
- profiles\[name\].games\[gameId\] holds:
  - attempts: an append-only log of {id, drillId, moduleId, tags, correct, timeMs, at}, keeping the newest 5,000. Tag accuracy, weakness rankings, and mastery are computed from this log, not stored separately.
  - items, keyed by drill id: {interval, ease, due, seen, updatedAt}.
  - modules, keyed by id: {status, unlockedAt, masteredAt}.
  - settings: puzzleBand {min, max}, sessionLength.
- sessions: {at, game, served, accuracy, bestStreak}.

### Shell responsibilities (game-agnostic)

- Home screen: installed games, then a module map per game showing locked, in progress, and mastered.
- Unlocking: module 1 starts unlocked. Each later module unlocks when the one before it is mastered. Chris can unlock any module manually in settings.
- Placement: the first chess session is a 15-puzzle calibration spread from 800 to 2000, which sets the puzzle band to his result plus or minus 300. Chris can override the band in settings. This removes the dependence on an outside rating, since chess.com game ratings and puzzle ratings are different scales.
- Session runner: serves the queue, records each attempt, gives feedback, and ends with a summary showing accuracy against last session, best streak, and the most-missed tag.
- Fun features: a streak counter, a personal best per module, and a timed rush mode (3 minutes, as many puzzles as possible, three misses ends the run) with a high score. Rush mode uses timeMs.
- Progress and weakness views: mastery per module, accuracy per tag, most-missed tags, recent sessions.
- Lesson cards: one per module, 150 to 300 words plus one worked example position. Claude writes them and validates example positions with chess.js. Full lessons happen in voice.
- Data controls: export JSON, import JSON, reset the current profile with confirmation.
- Levels: every module has a level field, so a beginner track can sit beneath the adult one.

### Game module interface

Each game registers one object with:

- id, name, version.
- modules: an ordered list of {id, title, level, lessonCard, drillIds, masteryRule}.
- drills: items of the form {id, moduleId, type, tags, difficulty, payload}. The shell never reads payload; it passes it to the game's renderer.
- render(drill, container, onResult): draws the drill and calls onResult({correct, timeMs, detail}) exactly once. For chess, detail is {movesPlayed: \[uci\], failedAt: move index or null, choice: option index or null}.
- drillTypes: the drill types the renderer supports.

Adding Go or checkers later means writing a new module object and renderer. The shell, scheduler, and storage stay unchanged.

### Scheduler (defaults, all tunable constants)

- Simplified SM-2. Starting ease 2.5, floor 1.3. A miss lowers ease by 0.2.
- Correct answers set the interval to 1 day, then 3 days, then the previous interval times ease, rounded to whole days.
- A miss re-queues the item 3 to 5 items later in the same session, then sets it due the next day.
- The day boundary is local midnight.
- Default session: 20 items. Mix: 50% due reviews, 30% from the weakest tags (lowest accuracy over that tag's last 50 attempts, minimum 5 attempts), 20% new items from the current module. An empty bucket's share goes to new items first, then to reviews that aren't due yet.
- Mastery: 85% accuracy over the module's last 40 attempts, with at least 40 distinct items seen, computed from the attempts log.

## Build spec, part 2: chess module and acceptance

### Libraries

- chess.js for move legality, FEN, and PGN. For the board, cm-chessboard (decided 2026-11-17). Its code is MIT-licensed. It ships two piece sets: Staunty, CC BY-NC-SA 4.0 (non-commercial only), and Wikimedia, CC BY-SA 3.0. Either is fine for a private tool; the choice is part of the aesthetics pass. Chessground was set aside because its GPL-3.0 license would require releasing source if the trainer were ever shared. chess.js's license is unconfirmed (believed BSD). Builders confirm both libraries load inside an artifact.
- No engine in version 1. Answers come from fixed data, not live analysis.

### Drill types and payloads

- **Tactic puzzle.** Payload {fen, moves: \[uci\], rating, themes}. The first move is the opponent's and plays automatically, as do the opponent's later replies. Chris plays the rest of his side's moves. A wrong move fails the item. Exception: any move that delivers checkmate counts as correct and ends the puzzle. Whether Lichess itself does this is unverified; it's our rule either way.
- **Checkmate puzzle.** Same payload and mechanic, filtered to mate themes.
- **Endgame drill.** Payload {fen, goal: win or draw, accepted: \[uci\], plausible: \[uci\], strict, line: \[san\], note, verification, source}. Chris plays one move. If strict is true, accepted lists every move that keeps the result and any other move is wrong. If strict is false, a move outside accepted gets "the book move is X; yours may also work, check it in Lichess analysis," and a plausible move gets a softer version of that. Then line plays out as a demonstration. Written 2026-11-17: 30 positions, 19 king-and-pawn (strict, solved exactly) and 11 rook endings (non-strict, from the Lucena, Philidor and rook-and-pawn sources).
- **Opening recognition.** Payload {moves: \[san\], family, familyChoices, playerType, typeChoices}. Family names come from lichess-org/chess-openings. Player types: gambit, system, classical, hypermodern, universal.
- **Opening intent.** Payload {moves: \[san\], question, choices, answer index, explanation}.
- **Repertoire drill (module 4).** Payload {side, moves: \[san\]}. Chris replays his repertoire lines from memory, and a wrong move shows the right one. Lines are picked with Claude in a voice session and checked against the Lichess opening explorer.
- Claude writes the opening content: a table of about 25 common opening families with one player type each, plus 40 intent questions.

### Version 2 (not built yet)

- Module 5, positional ideas: multiple-choice questions on which plan or move fits a structure, written by Claude.
- Module 6, calculation: longer Lichess puzzles. As far as I know, the theme tags include long and veryLong for longer solutions; confirm in the data.

### Content pipeline (offline, before the build)

- Source: lichess\_db\_puzzle.csv.zst, a zstd-compressed CSV released under CC0, with 6,193,530 puzzles as of 2026-11-11 ([database.lichess.org](https://database.lichess.org/)).
- Done 2026-11-17. Chris downloaded the 310 MB file, and Claude filtered it on his laptop: 3,030 puzzles (203 per theme, 190 for smotheredMate), spread evenly across seven 200-point bands from 800 to 2200, keeping only puzzles with 500+ plays, Popularity 85+, and RatingDeviation 90 or less. Output: gamemaster\_puzzles.json (723 KB), with the script gamemaster\_filter.py beside it in his Downloads folder. All tag names were confirmed against the data. Full legality check passed 2026-11-17 with the move checker; 66 puzzles also allow an alternative mate, which the accept-any-checkmate rule covers.
- Filter by theme and a wide rating range, 800 to 2200, so the in-app placement can choose the band. Keep about 200 puzzles per theme, preferring high Popularity and low RatingDeviation. Store only the payload fields.
- Tag-to-module map. Module 1: fork, pin, skewer, discoveredAttack, doubleCheck, hangingPiece, deflection, attraction. Module 2: mateIn1, mateIn2, mateIn3, backRankMate, smotheredMate. Module 3: supplemented by pawnEndgame and rookEndgame. Module 4: written content only. All of these tag names were confirmed against the data.
- Output is a JSON block embedded in the HTML, within the 3 MB page budget.

### Game review support

- A paste box accepts a PGN exported from chess.com or Lichess. The page validates it with chess.js, steps through it on the board, and lets Chris mark moves to discuss.
- Marked moves copy out as text (move number, FEN, his note) to paste to Claude. The page does no analysis itself.
- Optional later: add missed positions from a review as personal drills, tagged by theme.

### Acceptance criteria for version 1

Chris runs the two-device checks himself; builders test the rest.

- Progress survives a reload and shows up on a second device signed into the same account.
- Progress made offline on one device and new progress made on another both survive after syncing.
- With the account database unavailable, the page still works on localStorage and loses no data when the account returns.
- Export, then import, restores the same record. Reset clears only the current profile, after confirmation.
- A save from an older schema loads correctly through migrate().
- If a library CDN is blocked, the page shows an error message, not a blank screen.
- Every bundled puzzle is legal under chess.js and its solution line validates. On a mate puzzle, an alternative checkmate is accepted.
- A missed item returns later in the same session and again on a later day.
- The weakness view's most-missed tags match the attempts log.
- A dummy second game module registers without editing shell code.
- Works on a phone and a laptop, with tap and drag moves.

### Handoff

- Builders get this spec as a Markdown export of this doc, which includes the storage excerpt in part 1.
- In a text chat, Claude starts Sonnet sub-agents to build parts and review them, then checks the result.

### Open items

- Done 2026-11-17: four lesson cards, 30 endgame positions, a 27-family opening table and 40 intent questions. Files: endgames.json, lesson\_cards.json, openings\_table.json and intent\_questions.json, in the project under claude/content/ and in Chris's Downloads/gamemaster\_content folder. Sonnet drafted the opening content and cards and Opus reviewed them; Opus wrote the endgames. A move checker (passes standard perft tests) and an exhaustive king-and-pawn solver are in the checker subfolder. All 3,030 puzzles pass legality, and all 1,001 mate puzzles end in mate.
- Done 2026-11-17: repertoire chosen (Italian Game as White, with the Alapin vs the Sicilian and the Advance vs the French and Caro-Kann; 1...e5 vs 1.e4; the Queen's Gambit Declined vs 1.d4). 28 lines in repertoire.json, all legal and anchored to exact lichess opening rows; 268 of 302 moves match named positions, and the other 34 are routine developing moves from Claude, not engine-checked. Not covered yet: Black vs 1.c4 and 1.Nf3.

## Look, feel and mobile

Decided 2026-11-17: sophisticated but fun, with real texture, in light and dark modes. Chosen direction: Walnut Club (walnut board, felt green, gold accents, DM Serif Display headings with DM Sans), picked over Maple and Brass, Carrara, and Walnut with Carrara type. Mockups are on the Gamemaster look and feel canvas.

- Light mode: pale maple or white marble, cream and honey squares, brass or gold accents.
- Dark mode: walnut, ebony or dark green marble, with warm highlights rather than a cold dark theme.
- Textures are generated in code (no photos) and rendered once at load, then reused, so they stay fast on a phone.
- Fun, kept restrained: a soft wooden clack on moves, a brass shimmer on streaks, a trophy moment for a rush-mode record.
- Piece set: Staunty or Wikimedia from cm-chessboard, chosen at the mockup stage.

Mobile (Chris uses Android, mostly short one-handed sessions):

- Portrait first. The board runs full width, with controls below it in thumb reach.
- Tap to move is the default; drag also works, and a misdrag never counts as a wrong answer.
- No scrolling or zooming while touching the board.
- A one-tap quick start, and a shorter default session on phones (10 items, adjustable).
- Sessions resume if the app is closed mid-way.
- A short vibration on a wrong move, if the Claude app on Android allows it (not yet checked); a sound toggle within reach.

Long sessions (decided 2026-11-17: design for them; Chris plays short spurts on his phone but spends longer in sessions while learning, often on desktop):

- Two session kinds. A quick session is the phone default (10 items). A learning session is longer: open-ended or a chosen length (20, 40, 60), with the module's lesson card first and worked examples before drills.
- Effects taper over a session: full celebration for the first streak, quieter ones after. A calm mode keeps only the essentials (sound off, no shimmer, small feedback).
- A subtler-texture setting for long sessions; dark mode stays warm and soft, not high contrast.
- Variety: no more than about five items of one theme in a row; mix in an endgame or opening item to break the rhythm.
- Clear progress with an end point ("24 of 40"), and a mid-session checkpoint every 20 items showing accuracy so far.
- Fatigue note: if accuracy over the last 10 items falls well below the session's earlier rate, suggest stopping. A gentle note, never a lockout.
- Fast mode for speed: skip the demonstration line after a correct answer, instant next, full keyboard shortcuts on desktop.
- Optional break nudge every 25 to 30 minutes, off by default.
- Saving: progress is saved after every item, so a long session survives a closed tab, a dead battery or switching devices mid-way.
- Desktop is the main long-session surface. Screens are on the canvas's Desktop page. The desktop summary is specified in words, not drawn (approved 2026-11-17): score against last time, streak record, accuracy, best streak and average time; accuracy in blocks of 10 items as a small bar chart, with the fatigue note beside it; missed puzzles on clickable mini boards to replay, labeled by theme; this session's weak spots and when each returns for review; module mastery change (for example 62% to 68%); Another round and Home. Quick sessions get the short phone-style summary; only learning sessions get the full breakdown.

## Future track: Julius

Not a current task. Chris wants to introduce chess to his son Julius when he is six or seven, the age Chris was introduced to the game by his father. The trainer should be built with levels from the start so a beginner track can slot in underneath the adult curriculum without a rewrite.

Proposed beginner progression, to be revisited when the time comes:

1. How each piece moves.
2. Capturing and protecting pieces.
3. Simple checkmates, such as king and queen against king.
4. Basic tactics.

Sessions should be short and game-like, with less theory. Tools and models will likely change before then, so keep the specifics loose.

## Next steps for Chris

- Settle aesthetics (board look, piece set, overall style), then start the build with Sonnet sub-agents in a text chat with Claude.
- Play a few rated games and a round of puzzles for a baseline.
- Test loading one book (Capablanca) into a Project.
- Load the King and pawn versus king article into the project.
