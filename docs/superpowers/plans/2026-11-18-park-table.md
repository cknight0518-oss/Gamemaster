# Park Table Redesign Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Replace the Walnut Club look with "Park table" (light and night) across the whole app, keeping every feature, plus the behaviour changes Chris approved.

**Architecture:** Restyle in place. Tokens live in `src/ui/styles.css` (`:root`, `:root[data-theme=dark]`) and `TOKENS` in `src/chess/css.js`. Shared park parts (`.card`, `.btn`, `.iconbtn`, `.dialog`, `.lift`, `.bokeh`) restyle the unmocked screens. The four mocked screens are rebuilt in their existing files. A small, opaque `sheet` field on core session results feeds the scoresheet.

**Tech Stack:** Vanilla JS ES modules, esbuild (`build.mjs`), cm-chessboard 8.15.7, chess.js 1.4.0, node:test, Playwright (Python) smoke tests.

**Spec:** `docs/superpowers/specs/2026-11-18-park-table-design.md`. The brief it cites (tokens, shadow recipes, night values, the rules line) is https://claude.ai/artifact/FGDypiqjKyDipGHm9qJpxT. The mockups are `project/Park*.dc.html` and `project/Night*.dc.html` in https://claude.ai/artifact/SFY4nRodjYX6g7aFJCNsDF (copies in the session scratchpad). Read both before Task 1.

## Global Constraints

- Branch `park-table`. Commit after each task. Never publish the artifact.
- Do not edit anything in `content/`.
- Don't bump the schema version. `subtleTexture` stays in the `src/core/schema.js` defaults.
- Fonts link (in `build.mjs`): `https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,400..800&family=Noto+Sans+Symbols+2&display=swap`.
- Token values and shadow recipes are copied exactly from the brief. Light and dark tokens must match in `styles.css` and `css.js`.
- Copy is sentence case, with no all-caps labels.
- The page stays under the limits `build.mjs` enforces (8 MB page, 15 MB total).
- After every task: `npm test`, `npm run build`, then both smoke suites with `PYTHONIOENCODING=utf-8`:
  `.venv/Scripts/python.exe tests/ui/smoke.py`, and `node tests/chess/browser/build.mjs && .venv/Scripts/python.exe tests/chess/browser/smoke.py`.
  Run `npm run check` in Tasks 3 and 10.
- When a smoke check changes, its new name says what is now true, and the commit message says why it changed.
- Touch targets are at least 44px, and focus rings show on every button (3px chalk-yellow `outline` on `:focus-visible`).

## Review Focus

1. **The warm-up must not discard a paused session.** If a quick session is paused at 2 of 10, Home's board is that session's puzzle. Answering it records into that session (total still 10). Test in Task 6.
2. **Older saves without `sheet`.** A resumed session saved before this change has results with no `sheet`. Its scoresheet shows "–" and nothing throws. Test in Task 8.
3. **A long scoresheet on a phone.** With 20 rows and long theme names at 390px, nothing scrolls sideways (`document.documentElement.scrollWidth <= innerWidth`). Test in Task 8.
4. **The chess libraries failed to load.** Home shows the error panel instead of the board, and the rows still work. Test in Task 6.
5. **Night contrast.** In dark mode, the primary button's ink is #0B1A10 on #4CAF73, and body text on the surface is #ECEFEA. Assert the computed colours. Test in Task 1.

---

### Task 1: Park shell: tokens, type, background, shared parts

**Files:**
- Modify: `src/ui/styles.css` (tokens; `.card`, `.btn*`, `.iconbtn*`, `.dialog`, `.overlay`, inputs, `.seg`, `.switch`, `.note`, `.errpanel`, `.topnav`, `.eyebrow`, headings; add `.lift`, `.bokeh-layer`, `.fig`)
- Modify: `build.mjs` (fonts link, `theme-color` meta default #E6E4DE)
- Modify: `src/ui/theme.js` (drop `makeFelt`/`--felt`; `theme-color` #E6E4DE / #1C2724)
- Modify: `src/ui/app.js` (insert one `div.bokeh-layer[aria-hidden=true]` holding four `i` blobs before `nav` in `createApp`)
- Test: `tests/ui/smoke.py` (new checks in the first phone and desktop runs)

**Interfaces:**
- Produces CSS variables used by every later task: `--bg-top --bg-bottom --surface --frame --ink --ink2 --muted --line --track --trackCard --green --greenDark --greenInk --greenSub --link --linkHover --red --chalk --pen --redpen --print --rule --shadow-card --shadow-board --shadow-icon --shadow-btn --ground --display:"Archivo",system-ui,sans-serif --sym:"Noto Sans Symbols 2","Segoe UI Symbol",sans-serif`. Keep the old names (`--accent --accentInk --good --bad --btnBg --btnInk --pillBg --goodLine --badLine --r`) as aliases of the new ones, so screens not yet restyled keep working.
- Produces the classes `.lift` (ground shadow via `::after`, from the brief's recipe, in light and dark), `.fig` (font stack `var(--display),var(--sym)`), and `.bokeh-layer` (fixed, `z-index:0`, pointer-events none; `#app` is `position:relative; z-index:1`).

- [ ] **Step 1: Write the failing smoke checks** in the first phone and desktop runs (after Home loads), named:
  `'park: body font is Archivo'` (`getComputedStyle(document.body).fontFamily.startsWith('Archivo')` or `'"Archivo"'`),
  `'park: background layer present once'` (`document.querySelectorAll('.bokeh-layer').length === 1`),
  `'park: light primary button is park green'` (computed background of `.btn.primary` is `rgb(31, 107, 59)`),
  and in the dark-scheme run, `'park night: primary button #4CAF73 with ink #0B1A10'` and `'park night: card text #ECEFEA on #222D2A'`.
- [ ] **Step 2: Build and run the UI smoke.** Expected: the five new checks FAIL.
- [ ] **Step 3: Implement.** Tokens are from the brief's light and night tables. The body background is `linear-gradient(180deg,var(--bg-top),var(--bg-bottom)) fixed`. Blobs: phone 240×200 with `blur(38px)`, and at `min-width:900px`, 460×340 with `blur(60px)`. Use the brief's light and night colours, positioned as in ParkHome (left top, right top, sun or lamp, lower right). Headings are 800 with `font-stretch:125%` and `letter-spacing:-.8px`. `.btn` is a 999px pill. `.btn.primary` and `.iconbtn` follow the brief's recipes. `.card` has no border, radius 18 (22 at 900px and up). The desktop `.topnav` is a floating surface bar, and its current page is `color:var(--green)`. `.eyebrow` becomes 12px, 600 weight, `font-stretch:75%`, `color:var(--muted)`, and loses its uppercase.
- [ ] **Step 4: Run all suites.** Expected: everything passes. Fix any older check that read the removed felt texture or a Walnut colour.
- [ ] **Step 5: Commit** "Park shell: tokens, Archivo, background, shared parts".

### Task 2: Flat board, markers, Subtle texture removed

**Files:**
- Modify: `src/chess/css.js` (the `TOKENS` light and dark park values from the brief: `frame #FAF9F6 / #2A3532`, `sqLight #EEEBE4 / #CBD0C8`, `sqDark #56645C / #46544D`, `coordOnLight #56645C / #46544D`, `coordOnDark #E2E7E3 / #D5DCD7`, `hint` and `lastMove` = chalk #F4D23E, `goodFlash` = green, `badFlash` = signal red #D23A2A / #FF6B57; Archivo everywhere `DM Sans` / `DM Serif Display` appear now)
- Modify: `src/chess/board.js` (drop the texture import, `subtle` and the background image; `setTheme(theme)`; frame classes)
- Delete: `src/chess/texture.js`; remove its export from `src/chess/index.js`
- Modify: `src/chess/renderer.js`, `src/chess/lesson.js`, `src/chess/review.js` (drop `subtle:`; replace the `review.js` `.gm-drillbox` fonts and colours with tokens)
- Modify: `src/ui/app.js` (drop `subtleTexture` from `ctx`), `src/ui/theme.js` (drop `data-subtle`), `src/ui/styles.css` (drop `[data-subtle]` rules), `src/ui/screens/settings.js` (drop the row)
- Test: `tests/chess/browser/smoke.py:76-77`, `tests/ui/smoke.py`

**Interfaces:**
- Produces the `GmBoard` frame: `.gm-board-wrap` (padding 8, radius 14, the brief's board shadow) gets the class `lift` unless `opts.mini`. `.gm-mini` gets padding 3, radius 8 and a small shadow (`0 1px 2px rgba(20,30,20,.12),0 4px 10px rgba(20,30,20,.14)`). Board squares get radius 6 (`svg.cm-chessboard{border-radius:6px;overflow:hidden}`).
- Square fills: `.cm-chessboard.gm .board .square.white{fill:sqLight}` and `.square.black{fill:sqDark}`.
- Marker classes are unchanged: `gm-m-last|good|bad|answer|hint`. Add `gm-m-miss` (signal red, opacity .45) and `gm-m-book` (frame slice: chalk stroke 3px, plus a 5px dark ring at 35% drawn as a second, wider marker under it). `PuzzleRun` uses them on a wrong move: `miss` on the played from and to squares, `book` on the expected to-square, kept until destroy.

- [ ] **Step 1: Update the chess browser smoke.** Replace check 76 with `'board svg has no background image'` (`backgroundImage === 'none'`). Replace check 77 with `'light squares painted #EEEBE4'` (`fill === 'rgb(238, 235, 228)'`). Add `'wrong move leaves miss and book markers'` (after the existing wrong-move case: `.marker.gm-m-miss` count is 2 and `.marker.gm-m-book` count ≥ 1).
- [ ] **Step 2: In the UI smoke**, replace any Subtle texture check with `'Settings has no Subtle texture row'` (no `.setrow` contains `Subtle texture`).
- [ ] **Step 3: Run both smoke suites.** Expected: the new checks FAIL.
- [ ] **Step 4: Implement** the changes listed under Files.
- [ ] **Step 5: Check the white pieces.** Screenshot a position with white pieces on light squares, Staunty and Classic, light and dark, at 390px. Save the shots to `shots/park-pieces-*.png` and look at them. If white pieces fade, add `.cm-chessboard.gm .pieces .piece[data-piece^="w"]{filter:drop-shadow(0 0 .6px #161616)}` (check the attribute cm-chessboard 8.15.7 puts on piece `use` elements, and match that).
- [ ] **Step 6: Run all suites.** Expected: everything passes.
- [ ] **Step 7: Commit** "Flat park board, park markers; remove Subtle texture".

### Task 3: Figurines and scoresheet data

**Files:**
- Create: `src/chess/figurine.js`
- Modify: `src/chess/index.js` (game object gets `formatMove(san) => figurine(san)` and `formatLine(text) => figurineLine(text)`)
- Modify: `src/chess/renderer.js` (each run sets `detail.sheet`; puzzle and endgame feedback strings use `figurine`/`figurineLine` for moves; add `replay()` to the handle)
- Modify: `src/core/session.js:115-126` (`record` keeps `sheet`)
- Test: `tests/chess/figurine.test.mjs` (new), `tests/core/session.test.mjs`, `tests/chess/browser/smoke.py`

**Interfaces:**
- `figurine(san: string): string`: a leading K/Q/R/B/N becomes ♔/♕/♖/♗/♘. Anything else is returned unchanged.
- `figurineLine(line: string): string`: applies `figurine` to each space-separated token after stripping a move-number prefix (`/^\d+\.(\.\.)?$/` tokens are kept as they are).
- `detail.sheet: {your: string|null, book: string|null}`, in plain SAN or a short label.
  - Puzzle: `your` = SAN of the first wrong user move (or of the user's first move when correct); `book` = SAN of the expected move at the same ply.
  - Endgame: the user's move and the first book move.
  - Own-game: the user's move and the engine's best move.
  - Recognition: the picked and correct family names.
  - Intent and choice: the picked and correct option text, cut to 24 characters with "…".
  - Repertoire: the first wrong move and the book move.
- Core result entry: `{drillId, moduleId, correct, timeMs, at, retry, sheet?}`. `sheet` is present only when `detail && detail.sheet`, stored as `{your: String|null, book: String|null}`.
- Handle `replay(): boolean`: on puzzle and endgame runs, after the result, it plays the solution demo again from the position before the move. It returns false when it isn't available. Other runs don't define it.

- [ ] **Step 1: Write the failing unit tests.**
  `figurine('Nf3') === '♘f3'`, `figurine('Qxh7+') === '♕xh7+'`, `figurine('exd5') === 'exd5'`, `figurine('O-O') === 'O-O'`, `figurine('e8=Q') === 'e8=Q'`;
  `figurineLine('1. Ne7+ Kf8 2. Nxc6') === '1. ♘e7+ ♔f8 2. ♘xc6'`, `figurineLine('12... Rd8') === '12... ♖d8'`.
  In `session.test.mjs`, add `'record keeps detail.sheet on the result and in activeSession'` (record with `detail:{sheet:{your:'Nf6+',book:'Ne7+'}}`; `session.results[0].sheet` deep-equals it, and so does `store.gameState(id).activeSession.results[0].sheet`) and `'record without sheet stores none'`.
- [ ] **Step 2: Run** `npm test`. Expected: the new tests FAIL.
- [ ] **Step 3: Implement** `figurine.js` and the `record` change.
- [ ] **Step 4: Run** `npm test`. Expected: PASS.
- [ ] **Step 5: Add chess browser smoke checks** `'puzzle result has sheet with your and book SAN'` (on the wrong-move case, `r[0].detail.sheet.your` is the played SAN and `.book` is the expected SAN) and `'replay() replays the demo after a miss'` (it returns true, and the board FEN changes during the next 1.5 s).
- [ ] **Step 6: Implement** `detail.sheet`, the figurine feedback strings and `replay()` in `renderer.js`. Then run both smoke suites and update any check that compared feedback text with letter SAN. Expected: PASS.
- [ ] **Step 7: Run** `npm run check`. Expected: PASS.
- [ ] **Step 8: Commit** "Figurine notation, per-answer scoresheet data, replay".

### Task 4: Session screen (a missed puzzle)

**Files:**
- Modify: `src/ui/screens/session.js`, `src/ui/styles.css` (`.sess*`, `.feedback`, `.segs`)
- Modify: `src/chess/index.js` (game object `itemNoun: 'Puzzle'`)
- Test: `tests/ui/smoke.py` (the crumb and theme checks at 516-543, 1093-1097; new checks)

**Interfaces:**
- Consumes: `game.formatMove`, `game.formatLine`, the handle `replay()` (Task 3), and the parts from Task 1.
- Header: `.sess-head` = back `.iconbtn` (aria-label "Leave session") + `.crumb` + `.count` + flip + "?" (quick and placement only, `.iconbtn.flat`) + sound + streak `.pill`.
  - `.crumb` text: `game.itemNoun || 'Item'` for quick and learning, `'Placement'`, `'Rush'`, or the own module's title for own-game sessions. It never contains a theme.
  - `.count` keeps today's text (`3 of 10`, or `12 done`). The two are styled as one line.
- Progress: `.sess-bar` holds `.segs` with one `i` per planned item when `session.total <= 20` (class `ok`, `no`, or none). Retries don't add segments; the segment index comes from the first-attempt order. When there are more than 20, `.sess-bar` keeps today's `.bar`.
- Feedback: `.feedback.ok|.no` stays. `.ic` holds the text `!` (green) or `?` (red), at 52px, 800 weight, 125% width. A new `p.fb-theme` reads `Theme: ${humanize(tag)}.` for the revealed tag, or is omitted when there is no tag.
- Actions: `.sess-actions` = the first button (Hint before the result; after it, "Replay" if `handle.replay`, otherwise hidden) and the primary Next. 1 : 2, 56px.

- [ ] **Step 1: Update the smoke checks.**
  The checks at 520, 525 and 528 become `'{word} module session: crumb is the item noun, never the theme'` (crumb `== 'Puzzle'` before and after) and `'{word}: theme named in the feedback after the attempt'` (`.feedback .fb-theme` text starts with `Theme: `).
  The pattern-practice checks (533, 536) become crumb `== 'Puzzle'` and fb-theme `'Theme: Fork.'`.
  The own-game checks at 1093 and 1097 become crumb `== 'Your games'` before and after, with fb-theme `'Theme: Back rank mate.'`.
  Add `'progress segments: one per item, colored by result'` (after one wrong and one right answer in a 10-item session: 10 `.segs i`, the first `.no` and the second `.ok`) and `'Replay button appears after a miss and replays'`.
- [ ] **Step 2: Run the UI smoke.** Expected: those checks FAIL.
- [ ] **Step 3: Implement** to match ParkDrill. The desktop grid keeps the board on the left and the side column on the right. The status `h1` is 30px at 800 weight. The why card and the keyboard hints stay on desktop.
- [ ] **Step 4: Run all suites.** Expected: PASS.
- [ ] **Step 5: Commit** "Park session screen: segments, feedback card, Replay".

### Task 5: Rush clock

**Files:**
- Modify: `src/ui/screens/session.js` (rush header block), `src/ui/styles.css` (`.rushclock` and children)
- Test: `tests/ui/smoke.py:355,471` and new checks

**Interfaces:**
- DOM: `div.rushclock.lift` > `span.lever` + `div.case` > [`div.lcd.you` > `span.lcd-l.score` ("You, N solved") + `span.digits.clock`] + [`div.lcd.rec` > `span.lcd-l` ("Record to beat") + `span.digits` (high)] + `div.case-foot` > `span` ("Gamemaster blitz") + `span.pips[aria-label="N of 3 mistakes used"]` > three `i` (class `on` when used).
- `.clock.low` under 15 s turns the digits #7A1A12. No blinking under reduced motion or calm mode.
- Below the clock: an `h2.rush-turn` with the renderer status ("White to move."), then the board, then `p.rush-rules`, built from `SCHED`: `Each solve starts the next puzzle at once. ${Word(maxMisses)} mistakes or a flag at 0:00 ends the run.`
- Dark values come from the brief: the case #1A1B1B with its rim shadow, the LCD #C6D9A0, and a glow on `.lcd.you` only.

- [ ] **Step 1: Update the smoke checks.** The waits at 355 and 471 become `textContent==='You, 3 solved'` and `'You, 2 solved'`. Add `'rush clock: two faces, record shown, three lights'` and `'rush rules line from constants'` (it contains `Three mistakes`).
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** to match ParkRush and NightRush. The lever is tilted −3° toward the left face (the one that runs).
- [ ] **Step 4: Run all suites.** Expected: PASS.
- [ ] **Step 5: Commit** "Park rush: the digital chess clock".

### Task 6: Home and the warm-up in place

**Files:**
- Create: `src/ui/screens/athand.js` (what the home board shows, and playing it in place)
- Modify: `src/ui/screens/home.js` (layout; `warmup()` also returns `queue`, `moduleId` and `tag`; rows), `src/ui/screens/session.js` (export `writeMeta`), `src/ui/tutorial.js` (the `home` sheet), `src/ui/styles.css` (`.home*`, `.rows`, `.warmboard`)
- Test: `tests/ui/smoke.py` (133; the 742-790 warm-up and lede checks; 727-735 home "?"; new checks)

**Interfaces:**
- `warmup(app, game, gs, now)` returns `{drill, label, n, title?, line, start, queue: string[], moduleId: string|null, tag: string|null, dueTotal: number}`.
- `atHand(app, game, gs, now): {mode: 'paused'|'warmup'|'static'|'none', drill, heading, sub, session?, warm?}`:
  - `'paused'`: a quick or learning session resumes (`core.resumeSession({game, store})`, not done). Heading `Puzzle ${index+1} of ${total} is waiting.`; sub `Make the move on the board, or resume below.`
  - `'warmup'`: a move drill (type `tactic|mate|endgame|ownGame`) from `warmup()`. Heading `${side} mates in one.` for mate-in-1, otherwise `A review is due.`. Sub as in the spec.
  - `'static'`: a non-move drill. It's drawn with `renderMini`, and tapping it calls `warm.start()`.
  - `'none'`: no drill.
- `playInPlace(app, game, at, host, onDone)`: draws `game.render(drill, host, onResult, ctx)` with `ctx = app.ctx('session')`. On the result:
  - For `'warmup'`: `core.createSession({game, store, kind:'quick', queue: warm.queue, now, moduleId: warm.moduleId})`, `writeMeta({...})` (with `before: masterySnapshot`, `tag: warm.tag`, `sessionId`), then `session.record(res)`.
  - For `'paused'`: `at.session.record(res)`.
  - Then call `onDone({correct, session})`.
- Result line `div.warm-result[role=status]`: `Solved.` or `Not this time. The line: ${figurine line}`, plus `button.btn[data-keep]`, which reads `Keep warming up (${n} more)` (warm-up) or `Continue the session (${i} of ${t})` (paused) and calls `app.resume()`.
- Layout classes: `.homebar` (wordmark and settings), `.home-head h1` + `p.sub`, `.warmboard[data-drill]` (holds the board), `.primary-pill` (`.btn.primary.big.stack.block`), `nav.card.rows` > `button.row` > `span` + `span.fact`.
  - Rows in order: [Start session, only when the pill is a Resume], Rush (`Record ${high}`), Learning session (`${moduleShort(cur)}, ${pct}% mastered`), Review a game (`Paste a PGN`), [Your games (`N drills, M due`) when any exist], Progress (`Day ${n} of your streak` or `Start a streak today`).
- Pill: Resume placement > Resume session > Start session. The Start subtitle is `${n} puzzles, ${r} of them reviews` (r from `buildQueue({length:n, seed:1})` counted with `core.isDue`), `${n} puzzles` when r is 0, or the placement text.
- The `home` tutorial: add `'home'` to `TUTORIAL_IDS`, titled "Welcome to Gamemaster", with four short paragraphs on the warm-up board, Start session, the rows, and Progress holding the module map. Shown with `tutorial.withTutorial(app, 'home', () => {})` after Home draws.

- [ ] **Step 1: Write and update the smoke checks.**
  The check at 133 becomes `'home: warm-up board, start pill and rows'` (`.warmboard svg` exists, plus `.rows .row` count ≥ 4, and no `.mod` on Home).
  The lede and "?" explain checks (742-749) and the home "?" checks (727-735) are removed. Replace them with `'home has no ? buttons'` (`.home [data-tutorial]` count is 0).
  The warm-up checks become:
  - `'warm-up plays in place and records one attempt'`: solve via `window.__answer(true)` (or a move), then `attempts.length` grows by 1 and `activeSession.queue.length === 5`.
  - `'Keep warming up resumes at 2 of 5'`.
  - `'with due reviews the heading says A review is due and counts them'`.
  - Review Focus 1, `'paused session: home board is its puzzle; answering records into it'`: pause at 2 of 10; Home's `.warmboard[data-drill]` equals `session.current().id`; after answering, `activeSession.queue.length` is 10 plus any requeues, and its id is unchanged.
  - `'home tour shows once on first open'` (with tutorials on).
  - Review Focus 4, `'libs blocked: home shows the error panel and rows'`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** to match ParkHome and NightHome. On desktop at 900px and up, `.home-grid` puts the heading and board on the left (board `max-width:520px`) and the pill and rows on the right.
- [ ] **Step 4: Run all suites.** Expected: PASS.
- [ ] **Step 5: Commit** "Park home: warm-up in place, rows, home tour".

### Task 7: Progress with the module map; tutorials; Settings

**Files:**
- Modify: `src/ui/screens/progress.js` (takes the module-map block and `ownModRow` from `home.js`; export them from home or move them to `progress.js`), `src/ui/tutorial.js` (sheet styling: a `div.sheet-label` small label instead of the eyebrow), `src/ui/screens/settings.js` (the "Show the tour again" button), `src/ui/styles.css`
- Test: `tests/ui/smoke.py:717-723` and new checks

**Interfaces:**
- Progress order: the back bar "Progress"; `p.facts` (`${streak}-day streak · rush record ${high} · ${n} attempts logged`); `.card.modmap` (the same `.mod` rows and aria-labels as Home had, plus the lesson-card line); then the cards for accuracy by tag, most missed, and recent sessions. There are no `.stat` tiles.
- Settings: `button.btn.small` labelled `Show the tour again` calls `app.tutorial.setEnabled(true)` and then `app.toast('The tour will show again.')`.

- [ ] **Step 1: Update the smoke checks.** The switch checks (717-723) become `'Settings has a Show the tour again button'` and `'Show the tour again clears what was seen'` (`tutorialsOff` false, `tutorialsSeen` empty). Add `'Progress opens with the module map'` (the first `.card` on Progress is `.modmap`, with `.mod` count ≥ 4, and `.stat` count is 0), and `'tapping a module on Progress opens its lesson card'`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement.**
- [ ] **Step 4: Run all suites.** Expected: PASS.
- [ ] **Step 5: Commit** "Module map on Progress; tour sheets; Show the tour again".

### Task 8: Summary: scoresheet and summary card

**Files:**
- Create: `src/ui/screens/scoresheet.js`
- Modify: `src/ui/screens/summary.js`, `src/ui/util.js` (`numberWord`), `src/ui/styles.css`
- Test: `tests/ui/smoke.py:332-365` and new checks; `tests/core/...` is not needed (UI only)

**Interfaces:**
- `numberWord(n: number): string`: "zero" to "twenty", then digits. `Cap(s)` capitalises the first letter.
- `scoresheet(app, game, {results, kind, moduleTitle, at, round}): HTMLElement`, which returns `div.clipboard.lift` > `section.scoresheet[aria-label="Scoresheet for this session"]`:
  - The fields grid (Event, Date, Round, Result).
  - A `table` with `th` cells No., Theme, Your move, Book move, Time, and Mark (screen-reader text). Use a real `<table>`; the phone layout hides nothing and uses `table-layout:fixed` with ellipsis.
  - One `tr.sheet-row` per result: theme `humanize(firstTag)` (", again" on retries), your/book via `game.formatMove`, or "–" when there is no `sheet`. Time `m:ss`. Mark `!` (`correct && !retry && timeMs < 10000`) or `?` (`!correct`).
  - The first 20 rows show, then a `button.linkbtn` labelled `Show all ${n}` when there are more.
  - The legend `p.sheet-legend`: `! solved in under 10 seconds. ? missed; it comes back on the date at right. Rows marked "again" are retries and don't count.`
- `results` come from `session.results` (passed in summary params from `finish()`, which already passes `session`).
- Round: the number of `profile.sessions` with `game === game.id` and the same local date as `S.at`.
- `div.sumcard.card.lift`: the `h1` `${Cap(numberWord(correct))} of ${numberWord(served)}.`, the comparison line, the run line, "Coming back" (rows `span` theme + `span.when` `dayLabel(dueAt)`), mastery rows (`${before}% to ${after}% mastered`, with a green bar and the chalk gain segment), the lessons-for-what-you-missed rows, and the buttons "Another round" (primary) and "Home".
- Desktop at 900px and up: the clipboard (740px max, rotated −0.8°) and the sumcard sit side by side. On the phone, the clipboard is unrotated and the sumcard sits below.
- Rush end: `div.sumcard.card.rush-end[data-score=N]`, with the `h1` `${Cap(numberWord(score))} solved.` or `New rush record.`, then `p` lines for the record, accuracy, best streak and most missed. The trophy dialog stays.
- Placement: the same texts as today, on a `sumcard`.
- Learning: the scoresheet and sumcard, then the existing block chart, fatigue note and missed-items cards.

- [ ] **Step 1: Update and write the smoke checks.** Score read at 365 → `page.locator('.rush-end').get_attribute('data-score')`. Add:
  - `'quick summary: scoresheet rows match answers'` (after 1 wrong and 2 right in a 3-item session: 3 or more `tr.sheet-row`, one `?` mark, and the wrong row's your-move cell has the `struck` class).
  - `'summary headline in words'` (`Two of three.`).
  - `'Coming back lists the missed theme'`.
  - Review Focus 2, `'older session without sheet shows dashes'` (delete `sheet` from `activeSession.results` before resuming and finishing; the cells read `–`; no console errors).
  - Review Focus 3, `'no sideways scroll at 390px with 20 rows'`.
  - `'rush end has no stat tiles'`.
- [ ] **Step 2: Run.** Expected: FAIL.
- [ ] **Step 3: Implement** to match ParkSummary and NightSummary (the night paper is #F2F0EA, plus the lamp pool on desktop).
- [ ] **Step 4: Run all suites.** Expected: PASS.
- [ ] **Step 5: Commit** "Park summary: clipboard scoresheet and summary card".

### Task 9: The other screens

**Files:**
- Modify: `src/ui/styles.css` (`.settings`, `.lesson`, `.motif*`, `.gm-motif`, `.toolwrap`, `.owndrills`, `.missed`, `.list`, `.rowbar`, `.blocks`, `.fatigue`, `.toast`, `.trophy`), `src/chess/css.js` (the `.gm-opt`, `.gm-explain`, `.gm-btn`, `.gm-mv`, `.gm-marks`, `.gm-review` inputs, `.gm-ask-note`, `.gm-opt.filed`, `.gm-opt-tag`: tokens, Archivo, pill and card shapes), `src/chess/review.js` (`.gm-drillbox`)
- Test: screenshots only

- [ ] **Step 1: Restyle** Train, the lesson card, motif lessons and the coach, Review a game (including `.gm-drillbox`), Your games, Settings, the placement intro and all dialogs, using the shared parts. Coach and review text that shows moves uses `.fig`.
- [ ] **Step 2: Screenshot** each screen at 390 × 844 and 1280 × 860, light and dark, into `shots/park-other-*.png`, and look at them for contrast, overflow and stray Walnut colours. Run `grep -n "DM Sans\|DM Serif\|#2F5D46\|#CFA45A\|#F2EDE3" src` → expected: no matches.
- [ ] **Step 3: Run all suites.** Expected: PASS.
- [ ] **Step 4: Commit** "Park look for the remaining screens".

### Task 10: Verify, screenshots, review

- [ ] **Step 1: Run** `npm test`, `npm run check`, `npm run build` (note the page size it prints) and both smoke suites. Expected: everything passes, within the limits.
- [ ] **Step 2: Screenshot** home, a missed puzzle, rush, the quick summary and the learning summary at 390 × 844 and 1280 wide, in light and dark, as `shots/park-<screen>-<phone|desktop>-<light|dark>.png`. Compare them with the artboards.
- [ ] **Step 3: Check by eye:** white pieces on light squares (both sets and both themes), ground shadows not over text, focus rings, no sideways scroll at 390px, and the board not scrolling the page on touch (the existing check).
- [ ] **Step 4: Update** the CLAUDE.md "Look and feel" section to describe Park table and its files.
- [ ] **Step 5: Run `/code-review`** on the branch, then fix the confirmed findings and re-run all suites.
- [ ] **Step 6: Commit and show Chris the screenshots.** Do not publish.
