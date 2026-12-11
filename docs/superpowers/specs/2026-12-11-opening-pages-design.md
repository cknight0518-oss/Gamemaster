# Opening pages, one at a time: design

Date: 2026-12-11. Branch: `openings-linecheck` (the line check, `tools/check_lines.mjs`, is already on it).
Mockups: https://claude.ai/artifact/2LA1awYYDoqAinRTnAbecZ (A is the line page, B's chapters are folded into it, C is the
test). Agreed with Chris in conversation on 2026-12-11.

## Why

The opening page (`src/ui/screens/opening.js`) is one long scroll: Recognition, then a box per line, then objectives and
counters. The line boxes hold whole Wikibooks paragraphs pasted in, often the wrong ones (both Alapin lines show the same
"History" section), and 79 of 130 slots read "Not written yet". Chris wants to learn each line in a friendlier way, one
page at a time, and wants to see the plan behind the moves, not only the moves.

Success: Chris opens an opening, reads a short overview, steps through each line move by move with a reason for every
move and the plan always in view, then takes the test by playing their own moves on the board.

## Goals

1. An opening becomes a set of pages shown one at a time: Overview, one page per line, Test.
2. The line page steps through the line move by move (mockup A), with the line cut into 2 to 4 chapters (mockup B's
   "The setup", "The knight chase"...) whose title and "Remember" idea stay in view.
3. Opponent deviations ("counters") live inside the line, at the move where they happen.
4. The Test page has you play your moves on the board, two tries, hints from the move notes (mockup C, but on the board).
5. A content format for all of this, with every text marked as written by Claude or taken from a source.
6. The Alapin (group `w-e4-c5`, lines `w06`, `w07` and a new `w14`) fully written as the first real example.
7. The openings index stops mixing "openings you meet" with openings you could play yourself.

## Non-goals (this round)

- Writing the other 36 openings. That is the next round, in the new format, repertoire openings first (the 13 with one
  line before the 19 with none).
- New repertoire lines beyond `w14` (more lines per opening), changes to Practice against the computer, to mastery stats or Progress.
- The Lichess club database: optional in the line check; it turns on when Chris saves a token in `~/.lichess_token`.

## Anti-goals

- Paragraphs of prose on a line page. Notes are one or two sentences a move; anything longer belongs in the Overview.
- Any Claude-written text without its asterisk, or any line or deviation that has not passed `tools/check_lines.mjs`.
- Losing the Wikibooks attribution where its text is still shown.

## Constraints

- CLAUDE.md says not to rewrite chess content by hand. Chris has decided that for openings Claude writes the missing text,
  marked with an asterisk and a footer "\* Written by Claude." This doc records that decision; add it to CLAUDE.md.
- Every line and deviation passes the line check (no FAIL). A "check" flag on a move must be either fixed or explained in
  that move's note (for example, an opponent mistake: say how to punish it).
- Park table look (`src/ui/styles.css`, `src/chess/css.js`), light and dark, phone and desktop.
- Smoke tests find elements by role, text and class; `run_openings` in `tests/ui/smoke.py` checks today's three sections
  and must be rewritten with the page.

## Approaches considered

- **A. Step through the line** (picked as the base): board, ◀ ▶, the line's moves as tappable chips, a note card per
  move. Works for any line length and any number of lines.
- **B. The line as a short story**: chapters with the end position and a "Remember" idea. Chosen as an addition to A,
  not a page type of its own: Chris says it helps them see the plan. Alone it hides individual moves.
- **C. Guess the move first**: chosen as the Test page, not the learning page. On the board instead of buttons, since
  playing the move is the real skill and the drill machinery already does it.

## The pages

An opening's pages are in a tab row under the title: `Overview · Line 1 · Line 2 · … · Test`. One page shows at a time;
the tabs switch pages, and a Next button at the end of each page goes to the next one. The page is kept in the screen
params (`params.page`), so Back from the board and a reload land on the same page. An opening with no lines has only the
Overview page, which says "No lines yet" as today.

### Overview

- Eyebrow "As White" / "As Black", the opening name, the moves that define it (`group.prefix`) on a small board.
- **What it is and how to spot it\***: 2 to 4 sentences.
- **Your plan\***: 2 to 4 sentences, what you are aiming for in every line of this opening (today's empty "objectives").
- The openings-table rows (family, player type, aim) as today, compact.
- "Read more from Wikibooks", collapsed by default: the existing Wikibooks recognition text with its CC BY-SA attribution.
- The line list: one row per line, "Against 2...Nf6", tap opens that line page.
- Buttons: "Start with line 1" (primary) and "Practice against the computer" (as today).

### Line page

Top to bottom on a phone (desktop: board column on the left, sticky, as in Review a game; the rest on the right):

1. Eyebrow "Line 1 of 2 · as White", heading "Against 2...Nf6" (from the line's `against`).
2. Chapter bar: "Part 2 of 3: The knight chase" with dots, and a green "Remember" box with that chapter's one idea\*.
   It changes as you step into the next chapter.
3. The board, showing the position after the current move, last move highlighted, oriented to your side.
4. ◀ "Move 5 of 9" ▶ (and the arrow keys on desktop). Start position is move 0.
5. The moves as chips (`1.e4` `1...c5` …), the current one filled green; tap to jump.
6. The note card for the current move: the move, "You" or "Them", and its note\* (one or two sentences). Every move has
   a note. Below the note, any deviations at that move (next section).
7. At the end of the line: "Next: Line 2" (or "Next: Test") as the primary button.

### Deviations (the "counters")

At a move where the opponent often plays something else, the note card lists each alternative: "If 3...Ne4 instead"
with a short reply line and a sentence\*: "4.d3 and the knight has no safe square." Tapping it shows that position and
its reply moves on the board; ◀ ▶ step through the side line and a "Back to the line" button returns. Deviations are
for the opponent's moves only. A deviation's reply is a few moves (about 2 to 6 plies), not a second full line.

Which deviations to include: the opponent moves that the masters (or, with a token, club players) play often enough to
meet, from the line check's explorer data, plus well-known traps. Builder and writer judge; aim for 0 to 3 per line.

### Test page

- One run covers every line of the opening, in order. The board starts each line from the start position; the opponent's
  moves play themselves, you play yours.
- Two tries per move, as in the rest of Gamemaster (`src/chess/explain.js`, `triesFor`). First miss: the board resets
  and the hint shows; the hint is the chapter's "Remember" idea for that move. Second miss: the move is shown with its
  note.
- At the end: a short summary (moves right first time, per line) and "Practice against the computer".
- Starting the Test marks the opening taught (`app.markLearned` / today's "Start drills on this opening" behaviour), so
  its drills enter the normal queue. The builder decides whether the Test reuses the existing repertoire drill flow
  (`app.startConcept('op:' + groupId, …)`) with hints from the notes, or is its own screen; reuse is preferred.

## Content format

`content/opening_lessons.json` gets a new version (2). Per group:

```json
{
  "overview": { "about": "…", "plan": "…", "by": "claude" },
  "wikibooks": { "text": "…", "source": { "page": "…", "url": "…", "revision": "…", "title": "…" } },
  "lines": {
    "w07": {
      "chapters": [
        { "title": "The setup", "fromPly": 1, "toPly": 3, "remember": "c3 first, then d4." },
        { "title": "The knight chase", "fromPly": 4, "toPly": 6, "remember": "Knight hits e4: push e5." }
      ],
      "notes": { "1": "Your usual first move.", "2": "…" },
      "deviations": [
        { "atPly": 6, "moves": ["Ne4", "d3"], "note": "…" }
      ],
      "by": "claude"
    }
  }
}
```

- Plies count from 1 (ply 1 is White's first move). Chapters cover every ply of the line exactly once, in order.
- A deviation replaces the move at `atPly` (an opponent's ply) with `moves[0]` and continues with the rest.
- `by: "claude"` on a block marks all its text as Claude-written; the screen adds the asterisk after each such text and
  the footer "\* Written by Claude." on any page that shows one. Text with no `by` and a `source` is shown with its
  attribution and no asterisk. The asterisk is never stored inside the text.
- The old slots go: `recognition` becomes `wikibooks.text` (with its source); the Wikibooks `mainLines` text is dropped
  (it was misplaced history and theory-table text); the empty `objectives` and `counters` are replaced by `overview.plan`
  and `deviations`. `tools/wikibooks_to_lessons.mjs` and `tools/make_opening_skeleton.mjs` move to the new shape.

## Checks

- `tools/check_content.mjs` validates the new shape: every note ply exists in its line, chapters cover the line, every
  deviation is legal from its position.
- `tools/check_lines.mjs` also checks every deviation (as the main line up to `atPly - 1` plus the deviation's moves),
  under an id like `w07/dev@6`. All main lines and deviations of written openings pass with no FAIL before they ship.
- `tools/gap_report.mjs` counts the new slots: overview, notes per line, chapters per line.
- Unit tests for the new pure parts (chapter lookup by ply, deviation replay, page list for a group).
- `tests/ui/smoke.py` `run_openings`: page tabs, stepping, chapter bar change, a deviation and back, the Test page's
  two tries, the asterisk footer, and both index tabs. Phone and desktop, light and dark screenshots via `park_shots.py`.

## The openings index

The White and Black tabs each get two lists instead of one mixed list:

- White tab: "Defenses you meet" (today's `w-*` groups only: Black's replies to your 1.e4) and "Other first moves"
  (English, Zukertort, Réti, King's Indian Attack: openings you could play as White).
- Black tab: "Openings you meet" (White's systems, today's `b-*` groups, plus 1.c4 and 1.Nf3) and "Defenses you could
  play" (today's `defense: true` groups: French, Caro-Kann, Sicilian and the rest, which are Black's own choices).

Grouping by first move stays within each list.

## The first written opening

The Alapin, three lines: `w06` (2...d5), `w07` (2...Nf6) and a new `w14` (2...Nc6). Overview, chapters, a note for every
move, and deviations where they earn their place, all marked as Claude-written and all passing the line check. This is
the example the next round copies.

`w14` was added on 2026-12-11 (Chris approved it) because 2...Nc6 is club players' most common answer to 2.c3 (29% in the
Lichess club database, 1600-2000) though masters almost never play it (0.2%). Moves: 1.e4 c5 2.c3 Nc6 3.d4 cxd4 4.cxd4 d5
5.exd5 Qxd5 6.Nf3 (the Wikibooks main line; line check: no FAIL, flagged only for 2...Nc6 being rare among masters).
4...e6 is as common as 4...d5 among club players (32% to 31%) and gets a deviation. It goes into `content/repertoire.json`
with the same fields as `w07` (`against: "Sicilian (1...c5), 2...Nc6"`, a `note`, `verification` naming the line check),
so drills, practice and mastery pick it up with no code change.

## Calls made after the builder check (Claude's, for Chris to check)

1. **Openings not yet written.** Every opening with lines gets the same pages. A line page with nothing written still
   steps through its moves; it has no chapter bar and the note card reads "Not written yet". The Test page exists for
   every opening with lines (starting it is what puts the opening's drills in the queue); where a move has no chapter,
   the first-miss hint is today's mechanical hint (`hintFor` in `src/chess/explain.js`). All 37 groups move to version 2
   in one migration now: `recognition` becomes `wikibooks.text` with its source, the Wikibooks `mainLines` text is
   deleted, empty slots become absent keys.
2. **The index lists.** The `n-*` defense groups (`defense: true`, side black) appear only on the Black tab, under
   "Defenses you could play", opened "As Black" with the board turned to Black. The White tab shows only the `w-*` groups
   plus the four other first moves, so no opening is listed twice.
3. **The Test is its own screen** (not a drill session): every line once, in order, two tries, per-line summary. It
   records nothing this round: no attempts, no effect on mastery stats or scheduling. Starting it marks the opening
   taught, as "Start drills on this opening" does today, so the normal drills keep the record. The "Remember" hint is
   only shown in the Test, not in ordinary drills.
4. **Labels are content.** Version 2 adds an optional `title` per group overview ("Sicilian: the Alapin") and per line
   ("Against 2...Nf6"), both Claude-written. The screen falls back to `group.name` and to "Against " + the line's
   `against`. `content/repertoire.json` and the group names in code are not edited.

## Left to the builder

- Exact visual details within the Park table look (spacing, chip wrapping, how the deviation list looks).
- Whether the Test reuses the drill flow or is its own screen (reuse preferred, see above).
- Code structure: which parts become pure functions in `src/chess/` and how `opening.js` is split.
- How the line check reads deviations (a flag or by default).
