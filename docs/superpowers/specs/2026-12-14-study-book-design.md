# Study book redesign: design

Date: 2026-12-14. Branch: `design/study-book`. Replaces "Park table" (`2026-11-18-park-table-design.md`).

## Intent

Gamemaster should look like an old printed problem book, such as an endgame manual. Every position is a numbered
diagram with a caption, the text is set like a book, and one red marks the answer, a miss or the next step. Dark mode
is the same book printed in reverse: a dark page and a dark board with grey hatching.

The look also has to work for games other than chess. Strategy games of every kind have problem books (Go,
checkers, backgammon, bridge), so the shell owns the book (page, type, captions, the red) and each game owns its
diagram, which it draws with the shared ink colours.

This is a reskin plus three small multi-game fixes. Every feature stays: quick, learning, placement and rush
sessions, resume, warm-up, lessons, motifs, openings, play and practice, Review a game, drills from your games,
tutorials, shortcuts, calm mode, fast mode, piece sets, profiles, import and export, account sync.

## Decisions made with Chris (2026-12-14)

- Chosen over two park directions: a "deeper Central Park" CSS scene (stone table, park sign, table plates, bench
  slats) and a Canva "painted park" (a gouache illustration at the top of Home). Neither is kept.
- **Dark mode is "Dark B":** the board goes dark too, not a light board on a dark page.
- **White pieces on hatched squares:** solid white pieces, with the hatching cut away around each piece ("option B"
  in the concept round). Chris hasn't confirmed this explicitly. Confirm at the first screenshot review.
- Fix three places where the code assumes chess (see "Multi-game fixes").

## Tokens

They replace the Park values in `:root` and `:root[data-theme=dark]` in `src/ui/styles.css`. The older names stay as
aliases, as they did for Park.

| Token          | Light                    | Dark                     | Use                                         |
|----------------|--------------------------|--------------------------|---------------------------------------------|
| `--page`       | `#EEF0EC`                | `#1B1F24`                | page (`--paper` stays the scoresheet sheet)  |
| `--leaf`       | `#FFFFFF`                | `#22272D`                | raised surfaces: cards, dialogs, board frame |
| `--ink`        | `#1A1A1A`                | `#E4E6E3`                | text, rules, diagram lines                  |
| `--ink2`       | `#3A3F44`                | `#C4C9CE`                | secondary text                              |
| `--muted`      | `#5E646A`                | `#9AA1A8`                | captions, facts (4.5:1 on paper and leaf)   |
| `--rule`       | `#C9CDD1`                | `#3A4148`                | hairlines between rows                      |
| `--answer`     | `#C8102E`                | `#F0646A`                | the one red: answers, misses, primary button |
| `--answerInk`  | `#FFFFFF`                | `#1B1F24`                | text on `--answer`                          |
| `--good`       | `#1F6B3B`                | `#6FCB92`                | correct, used rarely (a tick, not fills)    |
| `--sqLight`    | `#FFFFFF`                | `#2A3037`                | board light squares                         |
| `--sqDark`     | `#FFFFFF`                | `#22272D`                | ground under the hatching                   |
| `--hatch`      | `#1A1A1A`                | `#7E868E`                | hatching lines on dark squares              |
| `--pieceEdge`  | none                     | `#AEB5BC`                | pale outline on black pieces (dark only)    |

- Type: **PT Serif** (400, 700, italic) for everything, with Noto Sans Symbols 2 for figurines, loaded from Google
  Fonts in `build.mjs` in place of Archivo. Scale: 30 / 22 / 18 / 16 / 13. Move numbers set in italic, as in a book.
- Flat print: no shadows, no blurred background, no ground shadows. Surfaces are separated by `--rule` hairlines and
  by `--leaf` against `--paper`. Corners are 2–4px. The primary button is a small red block, not a pill.
- `theme-color` meta: `#EEF0EC` light, `#1B1F24` dark.

## The board (`src/chess/css.js`, `src/chess/board.js`)

- Dark squares: 45° hatching, a 1px line every 4px, `--hatch` on `--sqDark`. cm-chessboard draws squares as SVG
  rects, and CSS `fill` can't take a gradient, so the board needs an SVG `<pattern id="gm-hatch">` in the document
  (next to the piece sprite host), with `fill: url(#gm-hatch)`. The pattern's colours come from the CSS variables, so
  it follows the theme.
- Cut-away around pieces: a halo in the square's ground colour, following the piece's outline. The first try is
  stacked CSS `drop-shadow` filters on pieces, which is cheap and needs no redraw on moves. The fallback is a halo
  marker under each piece on a dark square. Spike this before anything else, and judge it with
  `tests/ui/park_pieces.py`.
- Dark: black pieces get a pale `--pieceEdge` outline (the same filter trick) so they show on the dark board.
- Frame: a 2px `--ink` border, no floating frame and no shadow. Coordinates in `--muted`, PT Serif italic.
- Markers (last move, hint, miss, book, threat, safe/risky capture) are restyled as print marks: outlines and dots in
  `--ink` and `--answer`. No yellow chalk fills.

## Screens

Restyled in place. Class names the smoke tests use stay the same (`.crumb`, `.sess-actions .btn.primary`,
`.feedback`, `.lesson`, `.owndrills`, `#gm-drill-*` and the rest). Where a name must change, both smoke suites change
in the same commit.

- **Puzzle (session):** the board as "Diagram n" (n = the position in this session; it must never name the theme),
  a two-line caption ("White to play" / the goal), the move list set like a book, feedback in red text ("Not this one.
  One try left."), and "Show the idea" as the red button. This is the mocked screen.
- **Home:** the wordmark set in PT Serif bold, the start button, and the "more ways to train" rows as a contents list
  with `--rule` lines between rows and the fact right-aligned, like page numbers.
- **Rush clock (`.rushclock`):** the chess clock becomes a plain printed timer: large tabular digits and a thin red
  bar for time left. It's no longer chess-specific.
- **Scoresheet (`.clipboard`, `.scoresheet`):** the clipboard becomes an answers page, like the solutions at the back
  of a book. Each position is a numbered line, misses are in red, and second tries are marked.
- **Summary, Progress, Train, lessons, motifs, openings, Play, Practice, Review, Settings:** restyled with the same
  parts. Not redesigned.

## Multi-game fixes

1. **Placement is declared by the game, not by checking `game.id === 'chess'`.** Chess sets
   `game.placement = { length: 15, minutes: 8, band: true }`. `src/ui/app.js` (`startQuick`, `startRush`),
   `src/ui/screens/train.js` and `src/ui/screens/home.js` check `game.placement`. The Home subtitle is built from
   it and `game.itemNoun`. Settings shows "Puzzle band" and "Redo placement" when `game.placement.band` is true.
   No `game.id === 'chess'` is left in `src/ui/`.
2. **The Review row comes from the game's tools.** `reviewTool` gets a `fact` ("Paste a PGN"). Home shows one row per
   tool, using `tool.title` and `tool.fact`, and only when `game.tools` has tools. The `|| game.id === 'chess'` goes.
3. **One set of colour tokens.** `TOKENS` in `src/chess/css.js` goes away: `boardCss` writes `var(--…)` references to
   the shell's variables, so a theme change needs no CSS rebuild and a second game reads the same tokens. A unit test
   checks that every `var(--x)` used in `boardCss` and `review.js` is defined in `styles.css` for both themes.

Not in this branch (noted for later): game-owned start-up in `src/main.js`, a written game interface, and per-game
names for openings-like features.

## Goals

- Every screen uses the Study book tokens, PT Serif and flat print styling, in light and dark.
- White pieces read clearly on hatched squares in light mode, and black pieces on the dark board in dark mode.
- The three multi-game fixes ship. The coin-flip test game still runs a session, and it shows no Placement, Puzzle
  band or Review row.
- `npm test`, `npm run check` and both smoke suites pass. Page size stays under the build limits.

## Non-goals

- No change to chess content, scheduling, queue building or the save format.
- Park isn't kept as a theme option.
- No second game is built.

## Anti-goals (it fails even if it works)

- A feature stops working or disappears.
- A piece is hard to see on any square, in either theme.
- The hatching flickers or moirés at phone sizes (390px), or touching the board scrolls the page.
- The puzzle caption names the theme before the attempt.
- Red is used for more than answers, misses and the one primary action on a screen.

## Build order

1. Spike: the hatch pattern and the piece halo on a live board, in light and dark. Show Chris screenshots and confirm
   the white-piece treatment.
2. Tokens, fonts, and the `TOKENS` removal (fix 3), with its unit test.
3. The puzzle screen and Home, then screenshots for Chris (`tests/ui/park_shots.py`, renamed `study_shots.py`).
4. Fixes 1 and 2, with smoke checks that use the coin-flip game.
5. Rush timer, answers page, then the remaining screens.
6. Smoke updates: the `run_park` group becomes `run_study`. Then the full test, check and smoke runs.
7. Update CLAUDE.md's "Look and feel" section.
