# Task 8 report: practice against a chosen defense or opening

## Done
- `src/chess/book.js` (pure): `pickLine`, `bookStep`, `createBook` (book-phase tracker, resolves exactly once), `practiceAttempt`. Tested in `tests/chess/book.test.mjs` (8 tests: rotation, follow, branch switch, end of line, deviation, one event per game incl. deviate-then-takeback).
- `src/chess/play.js`: `ctx.book` / `ctx.onBookEvent`; computer plays book moves while in book; user deviation raises a flag (board marked with showMiss, book move ringed), engine waits until Take back or Play on; undo rewinds the book without a second event. CSS `.gm-bookflag` in css.js.
- `src/chess/index.js`: `game.book` exposes book.js. `src/ui/app.js`: `practice` route (and Train nav highlight). `src/ui/screens/train.js`: "Practice an opening" card.
- `src/ui/screens/practice.js`: list (side switch, groups by first move, line counts, disabled "No lines yet") and the game screen; writes the attempt via `app.store.update` + `saveNow`; never touches `gs.settings.cpu`.
- `tests/ui/smoke.py`: `run_practice` (not run: the classifier blocked running the browser suite; Python parses). CLAUDE.md note added.

## Tests
`npm test`: 216 pass, 0 fail (run before the CLAUDE.md edit). `npm run build` OK.

## New user-visible strings
- Train card: "Practice an opening" (heading and button); "Pick a defense or an opening and play it against the computer, which follows your repertoire lines while it can. Not rated."
- Screen title "Practice an opening"; "This game has no openings to practise."; "Loading chess libraries…"
- "You play"; seg "White" / "Black"
- "Pick the defense Black plays against you. The computer follows one of your lines for it, then plays on at your rating." / "Pick the opening White plays against you. ..." (same with White)
- Headings "1.e4" etc.; rows "<name>", "1 line", "N lines", "No lines yet"
- Game: "You play White. The computer follows your repertoire." (or Black); after the book phase "You played the whole line." / "You left the book at move N."
- Flag: "Off the book. The line plays <san> here." with buttons "Take back", "Play on"
- End panel: result line, "Review this game", "Copy PGN", "PGN copied.", "Copy was blocked. The text is selected; copy it by hand.", "Practice again", "Choose another", "PGN"

## Notes / concerns
- The logged attempt also has `at` (Date.now()) beyond the brief's shape, since core normalises and merges on it.
- Attempts with `moduleId:'practice'` are in the log with correct = stayed; stats by module ignore unknown modules, but a tag-less attempt is not counted in tag accuracy.
- Browser behaviour of the flag and screen is untested; run `python3 tests/ui/smoke.py run_practice` after merging.
- Files keep CRLF where they were (play.js, css.js, index.js, app.js, train.js).
