# Park table redesign: design

Date: 2026-11-18. Branch: `park-table`.

## Intent

Give Gamemaster a new look and feel, "Park table", that **replaces** Walnut Club. Chris's words: it should
feel like it has depth: a stone table in a city park on an afternoon, with the board, clock, scoresheet and cards
floating above a soft, out-of-focus park. Dark mode is the same park at night.

This is a reskin. Every main feature stays: quick, learning, placement and rush sessions, resume, warm-up, motif
lessons and the lesson coach, Review a game with the engine and coach, drills from your games, tutorials,
keyboard shortcuts, calm mode, fast mode, piece sets, profiles, import and export, account sync.

## Sources of truth

- **Implementation brief** (tokens, type, shadow recipes, night values, screen-by-screen notes, data needs and
  the decisions Chris made on 18 Nov): https://claude.ai/artifact/FGDypiqjKyDipGHm9qJpxT. This doc doesn't repeat
  its tables. Build them as written.
- **Mockups**: the eight Park and Night artboards in https://claude.ai/artifact/SFY4nRodjYX6g7aFJCNsDF
  (`project/ParkHome|ParkDrill|ParkRush|ParkSummary.dc.html` and the `Night*` versions). Every other artboard is a
  rejected direction.
- The builder reads both artifacts directly (the Artifact tool's `read`). The brief holds the night values, the
  shadow and `.lift` recipes, the coordinate colours, the Rush rules line and the full Decisions list.

## Goals

- Every screen uses the park tokens, Archivo (with the width axis), the floating-card shadows, ground shadows
  and the blurred background, in light and dark.
- The four mocked screens (home, a missed puzzle, rush, session summary) match their artboards closely at
  390 × 844, and the summary also at 1280 wide.
- The unmocked screens (Train, lesson card, motif lessons, Review a game, Your games, Settings, Progress,
  placement intro, dialogs) are restyled with the same parts. They are not redesigned.
- The behaviour changes in the brief's Decisions section ship: the home tour sheet, no "?" buttons on home, the
  module map at the top of Progress, Subtle texture removed.
- `npm test`, `npm run check` and both smoke suites pass. Page size stays under the build limits.

## Non-goals

- No change to chess content, scheduling, queue building or the save format (the schema version stays the same).
- No new training modes.
- Walnut Club isn't kept as an option.

## Anti-goals (it fails even if it works)

- A feature from the list above disappears or stops working.
- White pieces are hard to see on light squares.
- Ground shadows cover text, the page scrolls sideways at 390px, or touching the board scrolls the page.
- The puzzle header names the theme before the attempt (it gives the answer away).

## Approaches

1. **Restyle in place (chosen).** Swap the tokens in `styles.css` and `TOKENS` in `css.js`, and rebuild the
   mocked screens in their existing files (`home.js`, `session.js`, `summary.js`, `progress.js`). Restyle the rest
   through shared classes. Keep the class names the smoke tests use, and add new ones where needed.
2. Park as a selectable theme next to Walnut Club. Rejected: Chris wants a replacement, and it would double the
   CSS and the testing.
3. Rewrite the UI layer. Rejected: it would put resume, tutorials, shortcuts and the own-games list at risk, and
   most of the smoke suite with them.

## Decided by Chris

Everything in the brief's Decisions section, plus:

- **Warm-up plays in place, and it counts (option A).** The warm-up board on Home is playable. Your move is a
  real attempt, saved and scheduled like any other. After the result, a line under the board gives the outcome,
  plus a "Keep warming up" link that continues with the rest of the warm-up (today's 5-item warm-up: due reviews
  first, otherwise mate-in-1 in your puzzle band).

## Design

### Shell and theme

- `styles.css`: replace the `:root` and `[data-theme=dark]` tokens with the park and night values. Shared parts
  become park parts: `.card` (surface, card shadow, radius 18, 22 on desktop, no border), `.btn` (surface pill
  with a soft shadow), `.btn.primary` (green pill with the green shadow), `.iconbtn` (44px floating circle),
  `.iconbtn.flat` (no background), `.dialog` (park card), and the inputs, switches and segmented controls.
- Type: Archivo replaces DM Serif Display and DM Sans everywhere, including the hard-coded families in `css.js`
  and `review.js`. Headings are 800 at 125% width. Add Noto Sans Symbols 2 to the font link in `build.mjs` for the
  figurines.
- Background: one fixed `.bokeh` layer (four blobs) added once by the app shell behind `#app`. The colours
  follow the theme. Phone and desktop sizes come from a media query. The felt texture in `theme.js` is removed,
  and `theme-color` is #E6E4DE light and #1C2724 dark.
- Ground shadow: a reusable `.lift` class (the brief's recipe) on the board frame, the clock, the scoresheet
  clipboard and the summary card. Each lifted item gets about 10px of extra space below it.
- Desktop top nav (at 900px and up): a floating surface bar with the wordmark at 800 / 125%. The current page
  is shown in park green.
- Remove the eyebrow labels on the mocked screens. Elsewhere, eyebrows become sentence-case small labels, not
  all caps.

### Board (`css.js`, `board.js`)

- Flat squares with the board light and dark tokens. Stop drawing the texture and delete `texture.js` and its
  export. `.gm-board-wrap` becomes the off-white floating frame (8px padding, radius 14, squares radius 6) with
  `.lift`. Mini boards use the same squares with a smaller shadow and no ground shadow.
- Coordinates use the brief's colours.
- Markers: last move in chalk yellow at low opacity; good flash in park green; bad flash and the missed move's
  squares in signal red at 45%; hint and the book-move square outlined in chalk yellow (3px, with a dark ring
  at 35% outside it).
- White pieces: check Staunty and Classic on #EEEBE4 and on the night light squares (#CBD0C8) at phone size.
  If either fades, add `drop-shadow(0 0 .6px #161616)` to the white pieces only.

### Home (`home.js`)

Layout as in ParkHome: the wordmark and settings button, a heading, the full-width warm-up board, the "Start
session" pill, then one card of rows.

- **Heading**: with a mate-in-1 warm-up, "White mates in one." (or "Black…", from the side to move) over
  "Today's warm-up. Make the move on the board." With a due review, "A review is due." over "Today's warm-up,
  from your N due reviews. Make the move on the board."
- **Warm-up in place**: the warm-up drill is drawn with `game.render` straight into the home board
  (interactive). On the result, home creates the warm-up quick session (the same 5-item queue `warmup()` builds
  today, with this drill first) and records the answer into it, so the attempt, the scheduler and the session
  meta work exactly as in a normal session. The result line reads "Solved." or "Not this time. The line: …" in
  figurines, followed by "Keep warming up (4 more)", which resumes that session at item 2. If you leave instead,
  the warm-up stays as the paused session, and Home's usual Resume button appears.
- **Paused session (my call)**: starting a session tombstones any paused one (`createSession`), so the warm-up
  must never start a new session while one is paused. Rule: the home board always shows **the next puzzle of the
  session at hand**.
  - If a quick or learning session is paused (a played warm-up included), the board is that session's current
    puzzle, playable in place, and the answer is recorded into that session. The heading reads "Puzzle 4 of 10
    is waiting." The primary pill reads "Resume session (4 of 10)". "Start session" moves into the rows card as
    the first row, so you can still start fresh (which replaces the paused one, as today).
  - Otherwise, the board is a fresh `warmup()` drill, as described above.
  - A paused **placement** takes the primary pill ("Resume placement (3 of 15)"). The board stays the warm-up,
    because placement and quick sessions use separate save slots. The warm-up stays playable before placement
    is done, as today (it skips the placement gate).
  - Non-move drills (opening recognition and intent) aren't played in place. They show as a static mini board,
    and tapping it opens the session.
- **Primary pill subtitle**: "10 puzzles, 4 of them reviews", counted from a preview queue with the same
  parameters. Before placement it says "Placement, 15 puzzles, about 8 minutes".
- **Rows**: Rush ("Record N"), Learning session (the current module's mastery, e.g. "Tactics, 34% mastered"),
  Review a game ("Paste a PGN"), Progress ("Day N of your streak", or "Start a streak today" at 0). A "Your games"
  row ("N drills, M due") appears once you have made any drills from your games.
- **Removed from home**: the greeting, the "reviews due and streak" line and its dialog, all "?" buttons and the
  module-map card (it moves to Progress). The library loading and error notes and the storage notes stay, as
  slim notes above the board.
- **Desktop**: two columns. The heading and board are on the left (board up to 520px); the pill and rows card
  are on the right.

### Session screen (`session.js`)

As in ParkDrill.

- **Header**: back circle, "Puzzle 3 of 10" (placement: "Placement 3 of 15"; open-ended learning: "12 done"),
  then the flip, sound and streak pill. The `.crumb` element stays, but it never names the theme. The theme
  appears in the feedback card after the attempt. The separate `.count` element is merged into the crumb.
- **Progress**: ten segments (one per planned item, up to 20; with more than 20, a plain bar), 6px tall, green
  for solved, red for missed, track for not yet played. Retries don't add segments.
- **Heading**: the renderer's status ("White to move.") in h1, with the prompt under it.
- **Feedback card**: on a miss, a big red "?" glyph instead of the round icon; on a solve, a big green "!".
  The title line puts the played move in figurines first ("♘f6+ isn't the move."). Then the existing body text,
  with the solution line in figurines at 18px, then the theme ("A fork.") and the requeue note, the lesson link
  and the miss tip. The text stays the existing generated text; content isn't touched.
- **Actions**: Hint or Replay (surface pill) and Next (green pill), 1 : 2, 56px. After the result, the Hint
  button becomes "Replay", which replays the solution demo (a new handle method `replay()`, available when the
  renderer supports it, otherwise hidden).
- **Why card and keyboard hints**: the desktop side column keeps them, restyled.

### Rush (`session.js`)

As in ParkRush: back circle and "Rush", then the chess clock (`.lift`): a black case, two LCD faces, a lever
tilted toward the running side, the left face "You, N solved" with the countdown, the right face dimmed with
"Record to beat" and the high score. "Gamemaster blitz" sits on the case, and three mistake lights replace the
pips. Under 15 seconds the left digits flash dark red. The existing `.clock`, `.clock.low` and `.pips i.on` hooks
stay on the new elements. Then "White to move.", the board and the rules line from the brief (numbers from
`SCHED`).

### Summary (`summary.js`)

- **Quick, warm-up, own-games and learning sessions**: the scoresheet on a clipboard (`.lift`, rotated −0.8° on
  desktop, flat on the phone), with the summary card beside it on desktop and below it on the phone.
  - Fields: Event (Quick session, Learning session, Your games), Date, Round (my call: this session's number
    among today's finished sessions of this game, as rounds in a one-day event; a lifetime count would stall at
    the 300-session log cap), Result ("7–3").
  - Result and the h1 count first attempts only, as the summary does today. Retry rows appear on the sheet,
    marked "again", but don't count. The legend says so.
  - Rows: one per answer, retries included and labelled "Fork, again". Theme, your move, book move, time
    (m:ss), mark ("!" if solved in under 10 s, "?" if missed; a missed move is struck through in red pen). With
    more than 20 rows, the sheet shows the first 20 and a "Show all N" toggle.
  - The legend line sits under the table.
- **Summary card**: the h1 in words up to twenty ("Seven of ten."), then a comparison line (the change in
  correct answers when the session length matches last time, otherwise the change in accuracy points, or
  "Your first session of this kind"), and a run line ("Best run: five in a row."), plus "New best for this
  module." when there is one. "Coming back" lists each missed theme and its return day (from `missed[].dueAt`).
  Mastery shows "31% to 36% mastered" with a green bar and the gain in chalk yellow, for the session's module
  (or each changed module in a mixed session). Then "Another round" and "Home". "Lessons for what you missed"
  stays as rows on the card.
- **Learning sessions** also keep the accuracy-by-block chart, the fatigue note and the missed-item replays
  under the sheet, on cards.
- **Rush end**: one park card with "Fourteen solved." (or "New rush record."), and text lines for the record,
  accuracy, best streak and most missed. No stat tiles. The trophy dialog stays.
- **Placement**: the same text, on a park card.

### Data for the scoresheet

- Core (`session.js`): `record()` keeps `detail.sheet` when the game provides one, as `sheet` on the result
  entry. This is opaque to core: `{your: string, book: string}`. It persists with `activeSession`, so resumed
  sessions keep earlier moves. Results with no `sheet` show "–".
- Chess (`renderer.js`): each run sets `detail.sheet`. Move drills use the first played move and the first
  expected move, in SAN. Choice drills use short option labels (recognition: the family). The UI converts SAN
  to figurines.
- `figurine(san)` in `src/chess/` (K ♔, Q ♕, R ♖, B ♗, N ♘, with outline glyphs for both sides; pawn moves are
  unchanged) is used in the feedback card, the scoresheet and the warm-up result line. `.fig` sets the font
  stack Archivo, then "Noto Sans Symbols 2".

### Progress (`progress.js`)

The heading, then one line of text ("6-day streak · rush record 14 · 412 attempts logged"), then the module map
card (moved from home: lesson-card taps, lock icons, the Your games row, and the line saying a tap opens the
lesson card), then accuracy by tag, most missed and recent sessions on their own cards. The stat tiles are gone.

### Tutorials (`tutorial.js`, Settings)

- Add a `home` sheet to `TUTORIAL_IDS`. It explains the warm-up board, Start session and the four rows. It shows
  the first time Home opens (via `withTutorial` after Home draws).
- Sheets become park cards with a green "Got it", and the eyebrow becomes a small label.
- Home loses its "?" buttons. **My call:** the session header's "?" (quick and placement) and the Review a game
  "?" stay as flat icon buttons, because they're the only way to reread a sheet in the middle of something.
- Settings: the "Show tutorials again" switch becomes a "Show the tour again" button that clears `tutorialsSeen`
  and turns `tutorialsOff` off, with a toast confirming it.

### Subtle texture removed

As in the brief: the row in Settings, `ctx.subtleTexture`, the `subtle` board option and its callers,
`data-subtle`, and its CSS all go. `subtleTexture` stays in the schema defaults.

## Tests

- Update the smoke checks that read changed UI: `.crumb` text (now "Puzzle N of M"), `.count`, `.stat b` (rush
  score), `.card.warm` (the warm-up), the home `[data-tutorial]` buttons, the Show tutorials switch, and Subtle
  texture. Theme-reveal checks move from the crumb to the feedback card. Each change gets a note in the commit
  saying why.
- New smoke checks: the warm-up plays in place and records one attempt, then "Keep warming up" resumes at 2 of 5;
  the scoresheet rows match the answers; the home tour shows once; "Show the tour again" brings it back; the
  module map is on Progress; no horizontal scroll at 390px on each main screen.
- Unit tests: `figurine()`; core `record()` keeps `sheet`.
- Screenshots in `shots/park-*.png`: home, a missed puzzle, rush and both summaries, at 390 × 844 and 1280
  wide, in light and dark.

## Left to the builder

- The look of unmocked screens, built from the shared park parts.
- Exact spacing on desktop for the session and home screens (the mockups are phone-only apart from the summary).
- Motion: keep the existing fade, and respect reduced motion.
