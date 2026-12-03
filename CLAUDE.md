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
  `python` on Windows, `python3` elsewhere)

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
  gets reported to the user first. `tools/gamemaster_filter.py` builds `gamemaster_puzzles.json`
  from the Lichess puzzle CSV; `tools/add_puzzles.mjs` tops it up from the .zst (existing puzzles kept) and
  `tools/check_puzzles.py` replays every puzzle with `checker/mini_chess.py`.
- chess.js and cm-chessboard load from jsDelivr at runtime (pinned versions in `src/main.js`).
  The build only reads cm-chessboard's CSS and piece sprites from node_modules.
- `SPEC.md` (the product plan) and `BRIEF.md` (the original build contracts) are background.
  Paths in them like `/home/claude/gm` refer to Cowork's sandbox.
- Size limits enforced by build.mjs: page 8 MB, all files 15 MB (artifact limit 16 MB).

## Working here

- Work on a branch off `main`; keep `npm test`, both smoke suites and `npm run check` passing.
- Never publish to the artifact without the user's explicit OK. The live artifact may lag `main`.
- Smoke tests find elements by role, text and class names (`.crumb`, `.sess-actions .btn.primary`,
  `.feedback`, `.lesson`, `.owndrills`, `#gm-drill-*` and more). A redesign that renames classes or
  button text must update `tests/ui/smoke.py` and `tests/chess/browser/smoke.py` to match.

## Look and feel

Current direction "Park table" (light) and "park at night" (dark), built 2026-11-18 from the brief at
https://claude.ai/artifact/FGDypiqjKyDipGHm9qJpxT and the Park/Night artboards in
https://claude.ai/artifact/SFY4nRodjYX6g7aFJCNsDF. Design doc: `docs/superpowers/specs/2026-11-18-park-table-design.md`.
Where the styling lives:

- `src/ui/styles.css`: tokens (CSS variables on `:root` and `:root[data-theme=dark]`; older Walnut names are kept
  as aliases), the blurred background (`.bokeh-layer`, added once by `app.js`), ground shadows (`.lift`), cards,
  pill buttons, the session screen, the Rush clock (`.rushclock`), the scoresheet (`.clipboard`, `.scoresheet`)
  and the summary card (`.sumcard`). Archivo and Noto Sans Symbols 2 load from Google Fonts in `build.mjs`.
- `src/chess/css.js`: board and drill UI (`.gm-*`), with `TOKENS` that must match the CSS variables. The board is
  flat squares in a floating frame; `.gm-m-miss` / `.gm-m-book` mark a missed move. `src/chess/review.js` adds
  its own rules, using the CSS variables.
- Screens: Home (`home.js`, warm-up played in place via `athand.js`), session and Rush (`session.js`), summary
  (`summary.js` + `scoresheet.js`), Progress with the module map (`progress.js`).
- Review a game (`src/chess/review.js`, built 2026-11-20 from the mockup at https://claude.ai/artifact/3nEW4Wp8FRio7VVho6uKSZ):
  board column (sticky on wide screens) beside a "this move" card (verdict, better line, mark/drill) and tabs
  Coach / Engine / Marks (`#gm-tab-*`, `.gm-rv-*`); one column on a phone. The PGN box hides once a game loads
  (`#gm-load-other` brings it back). "Show the better line" autoplays 6 half-moves; ◀ ▶ and arrow keys step the line.
  The board starts from the user's side (`userSide` in `src/chess/moveref.js`: the side that isn't "Computer (…)", or the
  profile name). Coach replies show "14...Nxe5" as "your move 14, ♘xe5" (`splitMoveRefs`, `.gm-mvref`; game moves jump the board).
- Figurines: `src/chess/figurine.js` (`game.formatMove` / `game.formatLine` for the shell; `.fig` for the font).
- Review screenshots: `.venv/Scripts/python.exe tests/ui/park_shots.py` (all screens, phone and desktop, light and
  dark, into `shots/park-*`) and `tests/ui/park_pieces.py` (white pieces on light squares).
- Smoke checks for the look are in `run_park` (`tests/ui/smoke.py run_park` runs just that group).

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
