# Gamemaster v1 — build brief for sub-agents

Read the spec first: /home/claude/gm/SPEC.md (Chess Learning Plan). This brief pins down the
contracts between parts so they can be built in parallel. Where this brief and the spec differ,
this brief wins (the differences are deliberate and listed under "Deviations").

Workspace: /home/claude/gm. No network except the npm registry. Libraries are already unpacked:
- node_modules/chess.js (1.4.0, BSD-2-Clause; ESM at dist/esm/chess.js)
- node_modules/cm-chessboard (8.15.7, MIT; ESM at src/Chessboard.js; CSS at assets/chessboard.css;
  sprites assets/pieces/standard.svg (Wikimedia, CC BY-SA 3.0) and staunty.svg (CC BY-NC-SA 4.0))
- esbuild, jsdom installed. Python playwright + /usr/bin/google-chrome available for browser tests.

Content (do NOT edit, do NOT rewrite chess content; if something looks wrong, report it):
/home/claude/gm/content/{gamemaster_puzzles.json, endgames.json, intent_questions.json,
lesson_cards.json, openings_table.json, repertoire.json}. All positions/lines already validate
under chess.js (tools/check_content.mjs).

## Layout

```
src/core/      game-agnostic shell logic, NO DOM (agent A)
src/chess/     chess game module + renderer (agent B)
src/ui/        screens, styles, app wiring (agent C)
src/main.js    entry (agent C)
build.mjs      bundler -> dist/gamemaster.html (agent C)
tests/         node tests (A, B), browser smoke tests (C)
```
All src files are ES modules. The build uses esbuild to bundle src/main.js into ONE inline
`<script type="module">` inside one HTML file. Content JSON, cm-chessboard CSS and the piece
sprites are inlined by the build. Published page must stay under 3 MB (target < 1.6 MB).

## Libraries at runtime (CDN, dynamic import only)

The artifact CSP allows scripts from cdn.jsdelivr.net/npm, unpkg, cdnjs. Stylesheets from other
hosts and remote images/fetch/XHR are blocked. So:
- Load libs ONLY with dynamic `import()` inside try/catch with a 15 s timeout:
  `https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js`
  `https://cdn.jsdelivr.net/npm/cm-chessboard@8.15.7/src/Chessboard.js` (+ extensions:
  `.../src/extensions/markers/Markers.js`, `.../src/extensions/promotion-dialog/PromotionDialog.js`)
  On failure show a plain, styled error message ("Couldn't load the chess libraries (chess.js /
  cm-chessboard) from cdn.jsdelivr.net. Check your connection and reload.") — never a blank
  screen. The shell (home, progress, settings, data controls) must still render without them.
- Never static-import CDN URLs (a failed static import blanks the page).
- cm-chessboard: inline its CSS from assets/chessboard.css (build step). Its sprite: create
  `<div id="cm-chessboard-sprite" style="position:absolute;transform:scale(0)" aria-hidden="true">`
  containing the sprite SVG BEFORE constructing any board, and pass `assetsCache: true`; then the
  library skips its XHR and `<use href="#wk">` resolves in-document. Both sprites are inlined;
  a setting picks Staunty (default) or Wikimedia ("Classic"). Switching sets: replace the div's
  contents and re-create boards.
- For local browser tests, intercept the CDN URLs (playwright `page.route`) and serve them from
  node_modules.
- Libs are passed to the chess module via `deps` (see below) so core and UI never import them.

## Storage (agent A) — deviation from the spec's single document

The db caps a document at 256 KiB; 5,000 attempts are ~500 KB, so one "progress" document can't
hold the record. Keep the spec's pattern (db + user, uid-keyed private path, localStorage mirror,
merge never replace, never write to the account after a read timeout), but shard:

```
data/users/<uid>/gm-meta                         {schema, profiles:{<key>:{name}}, updatedAt}
data/users/<uid>/gm-<pkey>-<gameId>-core         {schema, modules, settings, prefs, bests, rush,
                                                  placement, sessions(last 300), activeSession}
data/users/<uid>/gm-<pkey>-<gameId>-items-<0..3> items sharded by hash(drillId) % 4
data/users/<uid>/gm-<pkey>-<gameId>-att-<0..7>   attempts sharded by hash(attemptId) % 8
data/users/<uid>/gm-<pkey>-<gameId>-udrills-<0..3> user drills sharded by hash(drillId) % 4 (added 2026-11-18)
```
`pkey` = profile name lowercased, non `[a-z0-9]` -> `_` (store real name in meta).
Write only shards whose serialized content changed since the last successful write; one write at
a time per doc (serialize writes per doc). Debounce saves 1.5 s; flush on `visibilitychange`
hidden and `pagehide`. localStorage key `gamemaster.v1` holds the full logical record (wrap in
try/catch; quota errors must not break the page). If the account read times out (10 s) or errors:
use local only this visit, show a small "Saved on this device; account sync unavailable" note,
retry the read when the page becomes visible again or every 60 s; once a read succeeds, merge,
then resume account writes. Account unavailable (db or user null, uid null) = local only.

Logical record (in memory and in localStorage) — schema 1:
```
{ schema: 1,
  activeProfile: "Chris",
  profiles: { "Chris": {
     prefs: {theme:"system"|"light"|"dark", sound:true, calm:false, subtleTexture:false,
             fastMode:false, breakNudge:false, pieceSet:"staunty"|"classic", updatedAt},
     sessions: [ {id, at, game, kind:"quick"|"learning"|"rush"|"placement", served, correct,
                  accuracy, bestStreak, durationMs, missedTags:{tag:n}} ],   // newest 300
     games: { "<gameId>": {
        attempts: [ {id, drillId, moduleId, tags, correct, timeMs, at, sessionId, mode} ], // newest 5000
        items:   { <drillId>: {interval, ease, due, seen, updatedAt} },
        modules: { <moduleId>: {status:"locked"|"unlocked"|"mastered", unlockedAt, masteredAt,
                                manual:bool, updatedAt} },
        settings:{ puzzleBand:{min,max}, sessionLength:{quick:10, learning:20}, updatedAt },
        bests:   { <moduleId>: bestStreak },      // personal best streak per module
        rush:    { high, at },                    // rush-mode high score
        placement: { done, estimate, at },
        activeSession: { ...see session runner..., updatedAt } | null,
        userDrills: { <drillId>: {id, moduleId, type, tags, difficulty, payload, at, updatedAt}
                    | {deleted:true, updatedAt} }  // optional, added 2026-11-18: drills the user made
                    // (chess: from mistakes in reviewed games). Tombstone wins on merge; see src/core/userdrills.js
     } } } } }
```
`at`, `due`, `updatedAt` are epoch ms. Attempt id = `${Date.now().toString(36)}-${random}`.

migrate(raw): accepts schema 0 (a legacy shape: `{profiles:{Chris:{games:{chess:{attempts,items}}}}}`
with no schema field and no prefs/settings) and fills defaults; unknown future schema -> load
read-only best effort and don't write. Write a fixture for schema 0 in tests.

merge(a, b) — pure, deterministic, commutative:
- attempts: union by id, sort by `at`, keep newest 5000.
- items: per drillId keep the copy with larger updatedAt (tie: larger seen).
- modules: per id larger updatedAt.
- settings, prefs, activeSession, placement: whole object with larger updatedAt (activeSession
  null counts with its own `updatedAt` via a tombstone `{cleared:true, updatedAt}`).
- bests: per key max. rush: larger high.
- sessions: union by id, newest 300. profiles/games: union of keys.

## Scheduler and stats (agent A) — pure functions, tunable constants in one object

Per the spec, plus these clarifications:
- New item: {interval:0, ease:2.5, due:0, seen:0}.
- Correct: interval = 0→1, 1→3, else round(interval*ease); due = local midnight that starts the
  day `interval` days after today; seen++.
- Miss: ease = max(1.3, ease-0.2); interval = 0; due = next local midnight (tomorrow); seen++.
- In-session re-queue: a missed item is inserted again 3–5 positions later in the same session.
  The re-attempt is logged as an attempt but does NOT change the item's scheduler state, so the
  item still comes back tomorrow.
- `isDue(item, now)`: due <= now and seen > 0.
- Tag accuracy: over each tag's last 50 attempts; ranked weakest only if >= 5 attempts.
- Mastery (per module): last 40 attempts of that module, accuracy >= 85%, and >= 40 distinct
  drillIds seen in that module's attempts. Progress % for the UI = min(1, distinct/40) *
  min(1, acc/0.85) shown as 0–100.
- Unlocking: module index 0 unlocked by default; module i unlocks when module i-1 becomes mastered
  (status update + timestamps); `unlockManually(moduleId)` sets manual:true.
- buildQueue({game, gameState, now, length, moduleId?, bandFilter}) → array of drillIds:
  pool = drills in unlocked modules (or just moduleId if given) passing `game.eligible(drill,
  settings)` (chess: puzzles only within band; other drill types always eligible).
  50% due reviews (oldest due first), 30% weakest-tag items (tags from tagAccuracy, pick items with
  that tag, prefer unseen-or-not-due, round-robin over the 3 weakest tags), 20% new items (seen 0)
  from the current module (= moduleId, or the first unlocked non-mastered module). Shares use
  round(); an empty or short bucket's remainder goes to new items first (any unlocked module),
  then to not-yet-due reviews (soonest due first). No duplicates. Then reorder for variety: no
  more than 5 consecutive items sharing their primary tag (tags[0]); when a run would exceed 5,
  pull forward the nearest item with a different primary tag, preferring drill types other than
  the run's type (an endgame or opening item breaks a tactics run). Deterministic given a seed.
- placementQueue(game): 15 drills with ratings spread evenly 800→2000 (target 800 + i*1200/14,
  nearest unseen puzzle from modules 1–2), ascending. estimatePlacement(results) =
  800 + 1200*correct/15 rounded to nearest 50; band = estimate ± 300 clamped to [800, 2200].
  (Heuristic; label it as such in the UI copy.)
- Rush: queue of puzzles from unlocked puzzle modules within band, ascending rating from band.min,
  3:00 clock, 3 misses ends; score = correct count. Attempts logged with mode "rush" and update
  scheduling like normal attempts.
- Weakness view data: `mostMissedTags(attempts, n)` = tags ranked by miss count over the last 200
  attempts (ties by lower accuracy); `tagAccuracy`; `recentSessions`. These must match a
  hand-computed attempts log in tests.
- Day streak: consecutive local days (ending today or yesterday) with >= 1 session.

## Game registry and module interface (agents A + B)

`registerGame(gameObj)` — the shell imports nothing game-specific. A game object:
```
{ id, name, version,
  modules: [ {id, title, level, lessonCard, drillIds, masteryRule?} ],   // ordered
  drills:  [ {id, moduleId, type, tags, difficulty, payload} ],
  drillTypes: [...],
  eligible(drill, settings) -> bool,            // optional; default true
  async init(deps) -> void,                     // optional; chess loads libs here; may throw
  render(drill, container, onResult, ctx) -> handle,
  // optional extras the shell uses if present:
  renderLesson(card, container, ctx), renderMini(drill, container, ctx),
  tools: [ {id, title, render(container, ctx)} ]   // e.g. chess "Review a game"
}
```
`render` must call `onResult({correct, timeMs, detail})` EXACTLY ONCE. For chess, detail is
`{movesPlayed:[uci], failedAt: index|null, choice: index|[i,j]|null}`. `handle` =
`{destroy(), hint?(), flip?(), skipDemo?()}`. `ctx` = `{theme:"light"|"dark", fastMode, calm,
sound(kind) /* "move"|"capture"|"good"|"bad" */, vibrate(ms), mode:"session"|"rush"|"placement"
|"lesson", onStatus(text) /* header line like "White to move" */ }`. The shell never reads
payload. Tests must include a dummy second game (e.g. "Coin flip": one module, two drills,
renders two buttons) registered without touching shell code. The UI lists it when Settings >
Advanced > "Show test game" is on.

## Chess module (agent B)

Drill ids and tags:
- puzzles: id `p:<lichessId>`, moduleId `m<module>` (m1|m2|m3 from the file's `module` field,
  but any puzzle whose `sel` includes pawnEndgame/rookEndgame belongs to m3), type `tactic` (m1),
  `mate` (m2), `tactic` (m3); tags = `sel` (the selection themes) ; difficulty = rating;
  payload {fen, moves, rating, themes}.
- endgames: id = item id (`eg01`…), moduleId m3, type `endgame`, tags `["pawnEndgame"]` for
  king-and-pawn families, `["rookEndgame"]` for rook families; difficulty null; payload = the item
  fields named in the spec.
- opening recognition: one per openings_table row; id `or:<eco>-<slug(tsvName)>`, m4, type
  `openingRecognition`, tags `["openingRecognition", playerType]`; payload {moves (SAN from pgn),
  family, familyChoices (correct + 3 other families, prefer same side; deterministic order seeded
  by id), playerType, typeChoices:["gambit","system","classical","hypermodern","universal"], aim,
  side}. This is a mechanical transform of the table, not new content.
- intent: id = question id (`oi01`…), m4, type `openingIntent`, tags `["openingIntent",
  playerType]`, payload {moves, question, choices, answer, explanation}.
- repertoire: id = line id, m4, type `repertoire`, tags `["repertoire", side]`, payload
  {side, moves, note, against}.
- Modules: m1 "Tactics fundamentals", m2 "Checkmate patterns", m3 "Endgame essentials",
  m4 "Openings and repertoire"; level "adult" on all; lessonCard = lesson_cards.json entry.
- eligible: puzzles only if rating within settings.puzzleBand; everything else true.

Renderer behaviour (spec "Board UI", "Drill types", "Mobile"):
- Board faces the side the user plays. Puzzle: opponent's first move auto-plays (animate ~400 ms
  after render), later opponent replies auto-play; any user move that checkmates is correct and
  ends the puzzle; otherwise the move must equal the next solution move (UCI incl. promotion).
- Correct move: green flash on from/to squares; wrong: red flash, ctx.vibrate(60), then the
  solution plays out (unless detail already shown). Fast mode: after a correct finish, skip the
  demonstration and resolve immediately.
- Tap-to-move default and drag; a drop on the start square, off board, or an illegal move just
  snaps back and is NEVER a wrong answer. Promotion: cm-chessboard PromotionDialog.
- `touch-action: none` on the board so touching it never scrolls or zooms.
- Endgame drill: user plays ONE move. strict: correct iff the move is in accepted.
  Non-strict: in accepted -> correct; in plausible -> correct with the softer note ("The book
  move is X; yours is a reasonable try."); anything else -> correct:false with "The book move is
  X; yours may also work — check it in Lichess analysis." Then the `line` plays out as a
  demonstration with the `note` shown. Show `verification` in small print.
- Opening recognition: play the moves on the board (step animation, ~350 ms each), then two
  questions: family (4 buttons) then player type (5 buttons). correct iff both right;
  detail.choice = [familyIdx, typeIdx]; reveal aim afterwards.
- Opening intent: show final position after moves, the move list in SAN, question + 4 choices,
  explanation after.
- Repertoire: user plays their side's moves from the start position; opponent moves auto-play;
  wrong move → show the right move (arrow or highlight + play it), continue to the end;
  correct iff no mistakes; detail.failedAt = first miss ply index.
- hint(): highlight the from-square of the expected move (puzzle/repertoire/endgame first
  accepted move); a hinted solve still counts as correct but detail.hinted = true.
- Board texture: generate a wood-grain board image ONCE per theme with canvas (cream/honey
  light squares, walnut dark squares, light: #E8D5B5/#8A5D3B frame #4B2F1D; dark:
  #D9BD92/#74492C frame #2F1C11; grain via layered noise/sine streaks), cache as dataURL, set as
  the board background; make cm-chessboard square fills transparent via CSS so the texture
  shows; keep cm-chessboard's own coordinates. a1 is dark, so the same image works flipped.
  `subtleTexture` pref lowers grain contrast.
- renderMini(drill, container): small static board (for summary "missed puzzles" replay
  thumbnails and home warm-up card), no input.
- tools: "Review a game" — paste box, validate with chess.js loadPgn (clear error on failure),
  step through with buttons and arrow keys, mark moves with a note, list of marks, "Copy marks"
  copies text lines `12. Nf3 (White) — FEN — note` (navigator.clipboard.writeText from the click,
  with fallback: show a selected textarea). No analysis.
- Pure logic (move checking, drill state machines) must live in functions testable in Node with
  chess.js from node_modules, separate from DOM code.

## UI (agent C) — Walnut Club

Design tokens (from the approved canvas):
```
walnut-light: bg #F2EDE3 surface #FFFDF8 line #DCD3C2 ink #1E2621 muted #56625B accent #2F5D46
  accentInk #2F5D46 pillBg #E2EADF track #E4DCCB good #2F5D46 goodInk #FFFFFF goodLine #B9CCBE
  bad #9B3B2E badLine #E3BDB5 btnBg #2F5D46 btnInk #F7F1E5 btnShadow 0 8px 20px rgba(47,93,70,.28)
walnut-dark:  bg #102019 surface #17291F line #2A4134 ink #EEE6D6 muted #A9B7AD accent #CFA45A
  accentInk #D9B26E pillBg #2A3324 track #24392D good #8CC09A goodInk #0F1F16 goodLine #36584A
  bad #E08A78 badLine #5A3530 btnBg #CFA45A btnInk #102019 btnShadow 0 8px 22px rgba(207,164,90,.25)
display font "DM Serif Display", Georgia, serif; UI font "DM Sans", system-ui, sans-serif
(Google Fonts stylesheet link is allowed). Felt texture: subtle generated noise on the dark bg.
```
Phone (portrait, < 900 px): board full width, header row = back button, "Tactics · Forks",
"7 of 10", progress bar, streak pill (bolt icon); H1 "White to move" + one-line prompt; feedback
card (check icon, title, explanation); bottom row Hint (1fr) + primary Next (2fr), 56 px tall,
in thumb reach. Home: "Gamemaster" wordmark + settings button; eyebrow "CHESS"; H1 greeting by
time of day + profile name; "N reviews due · N-day streak"; warm-up card (mini board, first due
item or a mate-in-1); module map card (title, status text, progress bar; locked rows muted);
big primary "Start session" (one tap quick start, subtitle "10 puzzles · about 6 minutes"),
then Rush and "Review a game" buttons, then "Learning session" entry and "Progress".
Desktop (>= 900 px): top nav (Home, Train, Rush, Review a game, Progress, Settings); board left
(up to ~640 px), panel right with the same pieces + "Why this pattern" box + keyboard hints
(H hint, F flip, N/Enter next, Esc home, 1–5 answer buttons).

Screens/features (all from the spec):
- Home with installed games (chess; dummy game when enabled), module map with locked /
  unlocked(in progress %) / mastered.
- Placement: first chess session = 15-puzzle calibration (explain in one line, can skip → band
  1000–1600 default, changeable in Settings).
- Quick session (phone default 10, desktop default 20; adjustable) and Learning session
  (20/40/60/open-ended; lesson card + its worked example first; checkpoint card every 20 items
  with accuracy so far; fatigue note when last-10 accuracy is >= 25 points below the session's
  earlier accuracy (min 20 items in), gentle, dismissible; optional break nudge every 25 min
  if prefs.breakNudge).
- Session runner: serves the queue, re-queues misses 3–5 later, records each attempt and SAVES
  AFTER EVERY ITEM (activeSession persisted so closing the tab resumes; Home shows "Resume
  session (7 of 10)"), streak counter, per-module best streak, "24 of 40" progress.
- Effects: soft wooden clack (WebAudio, synthesized: short band-passed noise + low sine, ~40 ms)
  on moves; brass shimmer on streak pill at 3/5/10 (full first time, quieter after); trophy
  moment on new rush record; calm mode = sound off, no shimmer, small feedback. Sound toggle
  reachable from the session header. AudioContext created/resumed on first user gesture.
  vibrate via navigator.vibrate in try/catch.
- Summaries: quick/rush → short phone-style summary (accuracy vs last session, best streak,
  most-missed tag, Another round / Home). Learning → full desktop breakdown per spec: score vs
  last time, streak record, accuracy, best streak, average time; accuracy per block of 10 as a
  small bar chart with the fatigue note beside it; missed items on clickable mini boards
  (replay the drill), labelled by theme; this session's weak spots and when each returns
  (next due date); module mastery change (e.g. 62% → 68%); Another round, Home.
- Rush: 3:00 countdown, misses shown as 3 pips, score, high score, trophy on record.
- Progress view: mastery per module, accuracy per tag (table/bars), most-missed tags, recent
  sessions, rush high score, day streak.
- Lesson cards: per module, readable on its own from the module map; show body + worked example
  board (renderLesson).
- Settings: theme (system/light/dark), piece set (Staunty / Classic), sound, calm mode, subtle
  texture, fast mode, break nudge, session lengths, puzzle band (min/max, with "Redo placement"),
  unlock modules manually, profile switcher (add profile; default "Chris"), Advanced: show test
  game. Data: Export JSON (Copy to clipboard + show in textarea; if `claude.use("downloads")`
  resolves, also "Save file" via downloads.save), Import JSON (paste or file input; validates,
  migrates, MERGES into current record — import never deletes), Reset current profile (in-page
  confirm dialog requiring typing the profile name; clears only that profile everywhere incl.
  account shards, which are rewritten empty). No alert/confirm/prompt (blocked in the sandbox).
- Sync status line in Settings (Account sync on / Saved on this device only / Syncing…).
- Credits line in Settings: chess.js (BSD-2-Clause), cm-chessboard (MIT), pieces (Staunty CC
  BY-NC-SA 4.0 / Wikimedia CC BY-SA 3.0), puzzles from the Lichess database (CC0), opening names
  from lichess-org/chess-openings.
- Accessibility basics: buttons are buttons, 44 px targets, focus visible, aria-labels on icon
  buttons, prefers-reduced-motion respected.
- Boot: a tiny non-module inline script shows a styled "Loading…" and, if the app hasn't booted
  in 20 s, an error message. Storage init must not block first paint (render from localStorage
  immediately, merge account data when it arrives and re-render).

## Deviations from the spec (Opus to report to Chris)
1. Account record is sharded into several documents (256 KiB per-document limit).
2. Placement estimate is a simple linear heuristic.
3. Export uses Copy (+ Save file if the downloads capability is available), because the
   artifact sandbox blocks page-initiated downloads.

## Core API (agent A implements in src/core/index.js; agent C codes against exactly this)

```
// storage
createStore({ claudeUse /* (name)=>Promise<ns|null>, or null */, storage /* localStorage-like or null */,
              now = Date.now, accountTimeoutMs = 10000, debounceMs = 1500 }) -> store
store.loadLocal()            // sync: read localStorage, migrate; usable immediately
store.connectAccount()       // async: db+user, read shards, merge, start syncing; never throws
store.record                 // current logical record (read-only by convention)
store.profileName()          // active profile name
store.profile()              // record.profiles[active] (created with defaults if missing)
store.gameState(gameId)      // profile().games[gameId] (created with defaults if missing)
store.update(fn)             // fn(record) mutates; bumps updatedAt fields it touches via helpers;
                             // schedules debounced save; notifies onChange
store.saveNow()              // immediate local save + account write (used after every item)
store.flush()                // pending save now (visibility hidden / pagehide)
store.syncStatus             // "local" | "connecting" | "synced" | "offline"
store.onChange(cb) / store.onStatus(cb)   // return unsubscribe
store.exportJSON() -> string
store.importJSON(text) -> {ok, error?}    // validate, migrate, merge (never deletes)
store.resetProfile(name) -> Promise       // clears that profile locally and in account shards
store.addProfile(name), store.setActiveProfile(name), store.listProfiles()
migrate(raw) -> record ; merge(a, b) -> record ; SCHEMA = 1 ; defaultRecord()

// registry
registerGame(game) ; getGames() ; getGame(id)

// scheduler + stats (pure)
SCHED  // tunable constants
newItem() ; applyResult(item, correct, now) -> item ; isDue(item, now) ; nextMidnight(now, days)
buildQueue({ game, gameState, now, length, moduleId, seed }) -> drillIds
placementQueue(game, gameState) -> drillIds ; estimatePlacement(results) -> {estimate, band}
rushQueue(game, gameState, seed) -> drillIds
tagAccuracy(attempts) -> {tag:{n, correct, acc}} ; mostMissedTags(attempts, n) -> [{tag, misses, acc}]
moduleMastery(game, gameState, moduleId) -> {pct, acc, distinct, mastered}
updateUnlocks(game, gameState, now) -> [newlyUnlockedIds] ; unlockManually(gameState, moduleId, now)
moduleStatus(game, gameState, moduleId) -> "locked"|"unlocked"|"mastered"
dueCount(game, gameState, now) ; dayStreak(sessions, now)

// session runner
createSession({ game, store, kind /*quick|learning|rush|placement*/, queue, now, moduleId })
  .current() -> drill | null       .index  .total  .streak  .bestStreak  .results
  .record({correct, timeMs, detail}) -> {requeued:boolean, newBest:boolean, ended:boolean}
     // logs attempt (mode=kind), applies scheduler (not for re-queued repeats), re-queues a miss
     // 3–5 later (not in rush/placement), updates bests per module, persists activeSession,
     // calls store.saveNow(); rush ends at 3 misses
  .next() -> drill|null   .end() -> summary   .summary() -> {...}   .done
  .blocks(10) -> per-10 accuracy  .fatigue() -> boolean
resumeSession({ game, store }) -> session | null   // from gameState.activeSession
```
