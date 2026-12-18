# Gamemaster

A chess trainer (puzzles, lessons, motifs, endgames, openings, game review with Stockfish),
published as a Claude artifact: https://claude.ai/artifact/JT58VCKni5LTiWRFoMo7BR

This folder is the only place Gamemaster is edited. It was moved here from Cowork on
2026-11-17; Cowork no longer publishes to the artifact. It lives outside OneDrive on purpose
(OneDrive sync locked files in node_modules and .venv); Git is the version history.

## Commands

- `npm ci`: install packages (exact versions from package-lock.json)
- `npm run build`: writes `dist/gamemaster.html` and `dist/engine/stockfish.{js,wasm}`
- `npm test`: unit tests for core and chess logic (node:test)
- `npm run check`: validates every bundled chess position and line (`check_motifs.mjs` calls
  `python` on Windows, `python3` elsewhere). It now takes about 11 minutes.
- `node tools/gap_report.mjs`: writes `docs/gap-report-2026-12-03.md` (empty lesson slots, hint coverage, groups with
  0 or 1 lines, candidate sources). Pure Node, no network.

Browser smoke tests use Playwright from the project's `.venv` (Python 3.14, Playwright 1.65.2,
Playwright's own Chromium; set `GM_CHROME` to use another browser). Run them after a build:

- `.venv/Scripts/python.exe tests/ui/smoke.py` (whole app; serves `dist/` on port 8765)
- `node tests/chess/browser/build.mjs` then `.venv/Scripts/python.exe tests/chess/browser/smoke.py`

Set `PYTHONIOENCODING=utf-8` so the output's chess symbols print on Windows.

## Publishing

The artifact has three published files, all from `dist/`:

| Published path          | Local file                   |
|-------------------------|------------------------------|
| page (index.html)       | `dist/gamemaster.html`       |
| `engine/stockfish.js`   | `dist/engine/stockfish.js`   |
| `engine/stockfish.wasm` | `dist/engine/stockfish.wasm` |

It declares the capabilities db, dictation, downloads, sample, tts and user. Keep them on
republish (omit `capabilities`). Before publishing, read the live artifact and compare it with
the last build, in case it changed elsewhere. Build, test and commit before every publish.

## Layout and rules

- `src/core/`: game-agnostic shell (storage, scheduler, sessions). No DOM.
- `src/chess/`: the chess game module and board renderer.
- `src/ui/`: screens, styles, app wiring. `src/main.js` is the entry.
- `content/`: chess content JSON. Do not rewrite chess content by hand; anything that looks wrong
  gets reported to the user first.
  Exception decided 2026-12-11: opening lesson text (overviews, chapters, move notes, deviations) is written by Claude,
  marked `by: "claude"` and shown with an asterisk and the footer "* Written by Claude."; every line and deviation must
  pass `tools/check_lines.mjs` first. Design: `docs/superpowers/specs/2026-12-11-opening-pages-design.md`. `tools/gamemaster_filter.py` builds `gamemaster_puzzles.json`
  from the Lichess puzzle CSV; `tools/add_puzzles.mjs` tops it up from the .zst (existing puzzles kept) and
  `tools/check_puzzles.py` replays every puzzle with `checker/mini_chess.py`.
- chess.js and cm-chessboard load from jsDelivr at runtime (pinned versions in `src/main.js`).
  The build only reads cm-chessboard's CSS and piece sprites from node_modules.
- `SPEC.md` (the product plan) and `BRIEF.md` (the original build contracts) are background.
  Paths in them like `/home/claude/gm` refer to Cowork's sandbox.
- Size limits enforced by build.mjs: page 8 MB, all files 15 MB (artifact limit 16 MB).
  The old 3 MB page budget in SPEC.md no longer applies.

## Working here

- Work on a branch off `main`; keep `npm test`, both smoke suites and `npm run check` passing.
- Never publish to the artifact without the user's explicit OK. The live artifact may lag `main`.
- Smoke tests find elements by role, text and class names (`.crumb`, `.sess-actions .btn.primary`,
  `.feedback`, `.lesson`, `.owndrills`, `#gm-drill-*` and more). A redesign that renames classes or
  button text must update `tests/ui/smoke.py` and `tests/chess/browser/smoke.py` to match.

## Look and feel

Current direction "Study book" (light and dark), built 2026-12-14: an old printed problem book, chosen over two
deeper-park directions. Design doc: `docs/superpowers/specs/2026-12-14-study-book-design.md` (it replaced "Park table",
`2026-11-18-park-table-design.md`). Light: page `#EEF0EC`, ink `#1A1A1A`, one red `#C8102E` for the primary action,
misses and hints. Dark ("Dark B"): page `#1B1F24`, a dark board with grey hatching, black pieces outlined. PT Serif.
Keep one red button per screen: secondary buttons are ink outlines (e.g. the opening Overview board's Next, `.op-overview .gm-btn.primary`).
Where the styling lives:

- `src/ui/styles.css`: the only set of colour tokens (CSS variables on `:root` and `:root[data-theme=dark]`; Park and
  Walnut names are aliases in the `:root,:root[data-theme=dark]` block). Flat print: no shadows, the `.bokeh-layer` and
  `.lift` ground shadows are hidden. Study book values were folded into the older rules (2026-12-18); the block at the
  end holds only rules with no earlier counterpart, plus `h1`-`h3`, `.rows`, `.feedback` and `.mbar i`, which must stay
  last to beat later rules of equal specificity. Check a CSS reshuffle by comparing computed styles, not screenshots. The Rush timer keeps the clock's class names (`.rushclock`, `.lcd`, `.pips`) with
  a red time bar (`.timebar`); the scoresheet keeps `.clipboard` / `.scoresheet` but reads as an answers page.
  PT Serif and Noto Sans Symbols 2 load from Google Fonts in `build.mjs`.
- `src/chess/css.js`: board and drill UI (`.gm-*`). `VARS` maps every colour to `var(--token, light fallback)`; there
  is no second copy of the tokens (`tests/chess/css_tokens.test.mjs` checks each variable exists in both themes). Dark
  squares are hatched with the SVG pattern `#gm-hatch` (added once by `ensureHosts` in `board.js`); pieces get a halo
  in the square's ground colour (stacked `drop-shadow`s) so hatching never touches them. Marks are outlines:
  `.gm-m-answer` solid green, `.gm-m-miss` dashed red. `src/chess/review.js` adds its own rules, using the variables.
- Screens: Home (`home.js`, warm-up played in place via `athand.js`), session and Rush (`session.js`), summary
  (`summary.js` + `scoresheet.js`), Progress with the module map (`progress.js`).
- Review a game (`src/chess/review.js`, built 2026-11-20 from the mockup at https://claude.ai/artifact/3nEW4Wp8FRio7VVho6uKSZ):
  board column (sticky on wide screens) beside a "this move" card (verdict, better line, mark/drill) and tabs
  Coach / Engine / Marks (`#gm-tab-*`, `.gm-rv-*`); one column on a phone. The PGN box hides once a game loads
  (`#gm-load-other` brings it back). "Show the better line" autoplays 6 half-moves; ◀ ▶ and arrow keys step the line.
  The board starts from the user's side (`userSide` in `src/chess/moveref.js`: the side that isn't "Computer (…)", or the
  profile name). Coach replies show "14...Nxe5" as "your move 14, ♘xe5" (`splitMoveRefs`, `.gm-mvref`; game moves jump the board).
- Figurines: `src/chess/figurine.js` (`game.formatMove` / `game.formatLine` for the shell; `.fig` for the font).
- Review screenshots: `.venv/Scripts/python.exe tests/ui/study_shots.py` (all screens, phone and desktop, light and
  dark, into `shots/study-*`) and `tests/ui/study_board.py` (the hatched board, both piece sets, both themes).
- Smoke checks for the look are in `run_study` (`tests/ui/smoke.py run_study` runs just that group).
- Multi-game: a game declares a placement test with `game.placement` (`{minutes, band}`; `app.needsPlacement`) and its
  review tools with `game.tools` (`{title, fact, render}`); Home and the top bar build their rows from them. Nothing in
  `src/ui/` checks `game.id === 'chess'`. The coin-flip test game (`src/ui/dummyGame.js`) must show neither.

## Board help and Play the computer

- Board help (pref `boardHelp`, Settings switch and the eye button `.helptoggle`): `src/chess/boardhelp.js` decides
  threatened pieces and safe/risky captures; `GmBoard` draws them (`gm-m-threat`, `gm-m-cap-safe`, `gm-m-cap-risky`)
  on every board with move input, except Rush and Placement (`help: false`). `setBoardHelp` switches all live boards at once.
- Play the computer (`play` screen, `src/ui/screens/play.js`; board and clocks in `src/chess/play.js`; rating maths,
  move choice and PGN in `src/chess/cpu.js`). Rating and the last 20 games live in `gs.settings.cpu`. A win with
  board help on counts half. Leaving mid-game pauses it for this page visit. Smoke group: `run_play`.
- Practice an opening (`practice` screen, `src/ui/screens/practice.js`; pure book logic in `src/chess/book.js`): the same
  game with a `book` ctx, so the computer follows a repertoire line, then the engine. Unrated; one `mode:'practice'`
  attempt per game goes straight into `gs.attempts` (moduleId `practice`). Smoke group: `run_practice`.
  `pickLine` varies between a group's lines (fewest practice attempts first); `bookStep` flags the first off-book move,
  shows the book move and lets the player take it back or play on. Undo (`undoPlan` in `play.js`) is for play only,
  not drills or Rush. Groups with no lines read "No lines yet" and cannot be started
  (every opening has lines since 2026-12-15, so the smoke tests empty the Dutch in the page: `BLANK_DUTCH`).

## Concepts, openings and two tries (built 2026-12-03 from "Gamemaster changes 2026-12-03"; conflicts are in SPEC.md)

- Concepts: `content/concepts.json` plus one `op:<groupId>` concept per opening group that has lines (`src/chess/concepts.js`:
  `buildConcepts`, `attachConcepts`, which sets `drill.conceptId` / `conceptIds`; worked-example drills get `EXAMPLE_ID` and
  are never queued). `game.concepts`, `conceptById`, `conceptsFor(moduleId)`. A concept is taught once, then its drills are
  served: `src/core/concepts.js` (`isTaught`, `markTaught`, `drillReady`) and `app.teach`, `app.startConcept`, `app.markLearned`,
  `app.nextConcept` in `src/ui/app.js`. Teaching screens: `concept.js` (card concepts), `motif.js` (motif concepts), `opening.js`
  (opening concepts).
- Two tries: `src/chess/explain.js` (`triesFor`: two in session and lesson, one in Rush and Placement; `hintFor`, `checkerFacts`,
  `engineReason`). Hints and explanations come only from content, the checker or the engine; what is missing goes in the gap report.
- Openings: `src/chess/openings.js` (`openingGroups`, `BLACK_GROUPS`; Black's answers to 1.c4 and 1.Nf3 are
  `b-c4-english-opening` (f01-f03) and `b-nf3-zukertort-opening` (f04-f06), QGD-style with ...e6 and ...d5. Black's defenses are `BLACK_GROUPS` entries with `defense: true` under the table's
  id (`n-sicilian-defense` b18-b21, `n-french-defense` b22-b25, `n-caro-kann-defense` b26-b28, `n-scandinavian-defense`
  b29-b30, `n-pirc-defense` b31-b33, `n-modern-defense` b34-b35, `n-alekhine-defense` b36-b38; against 1.d4 `n-kings-indian-defense`
  d07-d09, `n-grunfeld-defense` d10-d12, `n-nimzo-indian-defense` d13-d16, `n-queens-gambit-accepted` d17-d20,
  `n-dutch-defense` d21-d24, `n-benko-gambit` d25-d27); `tools/make_opening_skeleton.mjs --add-missing` adds an empty lesson entry for new groups). White's
  1.e4 lines group by Black's reply (`w-e4-c5` ...); White's 1.c4 and 1.Nf3 lines group by the longest white table row they
  start with, under the table's id (`n-english-opening`, `n-kings-indian-attack` for 1.Nf3 d5 2.g3, `n-reti-opening` for
  1.Nf3 d5 2.c4, `n-zukertort-opening` for the other 1.Nf3 lines). A table opening with no line keeps its no-line entry. Every
  opening is open (no unlock chain). Mastery (stay on book, depth against line length, drill accuracy) is
  `src/chess/openstats.js` (`repertoireStat`, `openingStats`), shown on the Progress mastery card as a meter per opening that
  expands to its lines.
- Opening pages (built 2026-12-11, design `docs/superpowers/specs/2026-12-11-opening-pages-design.md`):
  - Content: `content/opening_lessons.json` version 2, per group `{overview: {title?, about, plan, by}, wikibooks: {text,
    source} | null, lines: {lineId: {title?, chapters: [{title, fromPly, toPly, remember}], notes: {ply: text},
    deviations: [{atPly, moves, note}], by}}}`. Plies count from 1. `by: "claude"` marks Claude-written text: the screen
    adds " *" and the footer "* Written by Claude.". `tools/check_content.mjs` validates it (`validateLessonLine`);
    `tools/wikibooks_to_lessons.mjs` writes only `wikibooks`; `tools/migrate_opening_lessons.mjs` did the v1 to v2 move.
    Written (2026-12-14): an overview for all 39 groups, and chapters, notes and deviations for all 39 lines (w01-w17,
    b01-b16, d01-d06). Lines w15-w17 and b10-b16 were added then; `b-e4-bishops` and `b-e4-center` are new Black groups.
    Since 2026-12-15 every opening has lines (102 in all, every one with Claude-written chapters, notes and deviations):
    White's flank openings w18-w31, Black against 1.c4 and 1.Nf3 f01-f06, Black's defenses against 1.e4 b18-b38 and
    against 1.d4 d07-d27 (b17 was added on 2026-12-14).
  - Index (`openingsScreen` in `src/ui/screens/opening.js`, `indexLists` in `openings.js`): White "Defenses you meet" and
    "Other first moves"; Black "Openings you meet" and "Defenses you could play" (`defense` groups).
  - One opening (`openingScreen`): tabs `.op-tabs` Overview · Line 1..n · Test, the page kept in `params.page` (a stale key
    opens the Overview). Pure logic in `src/chess/openingpages.js` (pages, chapters, notes, deviations, headings, the
    Test's state machine). Overview: what it is, your plan, the table rows, Wikibooks text collapsed in `.op-wiki` with its
    CC BY-SA line, the line list. Line page `src/ui/screens/openingline.js`: board (`game.renderLineStepper`,
    `src/chess/linestep.js`), ◀ ▶ and arrow keys, move chips `.op-chips`, chapter bar `.op-chapter` / `.op-remember`, note
    `.op-note`, deviations `.op-dev` and `.op-backline`. Test (`game.renderOpeningTest`, `src/chess/opentest.js`,
    `.gm-optest*`): every line once, two tries, the chapter's remember as the hint; records nothing. Opening the Test marks
    the opening taught (`app.markTaught`), which puts its drills in the queue. Smoke group: `run_openings`.
- Rush: the end-of-run review of every miss, with the full line, is in `summary.js`.
- Line check (built 2026-12-11): `npm run check:lines` (= `node tools/check_lines.mjs`) checks every opening line before it goes in. Each move is
  replayed with chess.js, scored by Stockfish 19 lite from node_modules at depth 18 (loss = eval before + eval after, for
  the mover), and looked up in the Lichess masters explorer (no token needed). With a Lichess token (`LICHESS_TOKEN`, else the file `~/.lichess_token`, outside the repo) it also asks the
  Lichess club database (1600-2000, rapid and classical); the user makes that token, never Claude. The default run also
  checks every deviation in `content/opening_lessons.json` (ids like `w07/dev@6-Ne4`: the line up to the move before, then
  the deviation's moves). A line FAILS on an
  illegal move or one of the learner's own moves losing 1.5 pawns; it is flagged ("check") for any move losing 0.7, or a
  move under 5% (or never played) in a position with 50+ master games. Opponent mistakes only warn: the notes must say how
  to punish them. First moves under 5% (1.c4, 1.Nf3, 1...f5, and Black's
  rarer answers to 1.e4 such as 1...d5 or 1...Nf6) make their lines "check" at move 1; that flag is expected. Pure logic in `tools/linecheck/core.mjs` (tested in `tests/chess/linecheck.test.mjs`); engine and
  explorer in `tools/linecheck/sources.mjs`, cached in `tools/cache/*.json` (committed, so `--offline` reruns need no
  network). Default writes `docs/line-check.md`; `--line "e4 c5 c3" --side white` checks one line in the terminal while
  writing; `--ids`, `--file`, `--depth`, `--offline`, `--no-report`. Exit code 1 when a line fails. Lichess etiquette: one
  request at a time, 60 s pause on 429. Every line Claude writes must pass this before it goes into content.
- Gap report: `tools/gap_report.mjs` (counting functions tested in `tests/chess/gap_report.test.mjs`) writes
  `docs/gap-report-2026-12-03.md`: what content still has to be supplied, with candidate sources.
