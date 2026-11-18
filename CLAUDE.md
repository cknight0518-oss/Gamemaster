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

Set `PYTHONIOENCODING=utf-8` so the output's chess symbols print on Windows. Known failures as
of 2026-11-17: 8 checks in `tests/ui/smoke.py` around open-ended sessions (the length choice
"Open" is lost and a 20-item session starts). Not yet investigated.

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
  from the Lichess puzzle CSV.
- chess.js and cm-chessboard load from jsDelivr at runtime (pinned versions in `src/main.js`).
  The build only reads cm-chessboard's CSS and piece sprites from node_modules.
- `SPEC.md` (the product plan) and `BRIEF.md` (the original build contracts) are background.
  Paths in them like `/home/claude/gm` refer to Cowork's sandbox.
- Size limits enforced by build.mjs: page 8 MB, all files 15 MB (artifact limit 16 MB).
