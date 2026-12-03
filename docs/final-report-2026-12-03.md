# Gamemaster changes 2026-12-03: final report

Branch `dec3-teaching-and-openings` (not merged to main, not published). Plan: `docs/superpowers/plans/2026-12-03-teaching-and-openings.md`.
Gap list: `docs/gap-report-2026-12-03.md` (run `node tools/gap_report.mjs` to refresh).

## Checks on the final branch

| Check | Result |
|---|---|
| `npm test` | 250 passed, 0 failed |
| `npm run check` | all checks passed |
| `python tools/check_puzzles.py` | 9,033 puzzles, 0 problems |
| Chess browser smoke | ALL OK |
| App smoke (`tests/ui/smoke.py`) | 712 passed, 4 failed. All 4 are one game-review check ("Show the better line") that fails when Stockfish returns a 2-move line. It fails the same way on `main` (3 runs: 1, 4 and 1 failures), so it is not from this branch. |
| Size | page 2.7 MB, all files 4.46 MB (limits 8 / 15 MB) |

## Items against acceptance

| # | Item | Status |
|---|---|---|
| 1 | One concept at a time | Met. Every drill has a concept (0 of 9,158 without). No drill is served before its concept's teaching step, and concept sessions use only that concept. Existing profiles keep their drills: concepts they already practised count as taught. Exception: Placement is not gated (logged as a spec conflict). |
| 2 | Two tries, hint, then answer and why | Met for move drills in sessions and lessons. First miss: board resets, the piece is highlighted, and a hint shows (motif tip from content, else the mechanical "Look for a check / capture / quiet move"). Second miss: correct move, checker facts, the content line or note, and the engine's rating when it answers within 4 s. Rush and Placement keep one try. Multiple-choice opening questions keep one try. |
| 3 | Opening lesson structure | Met. Each opening page has three sections: Recognition; the opponent's main lines and aims; your objectives and counters. Black is organised by White's first move. Empty slots say "Not written yet". Text comes verbatim from your Wikibooks file, with a CC BY-SA link under each slot. |
| 4 | Practice as White vs a chosen defense | Met. The computer follows your lines (the least-practised line first) and then plays at your rating. When you leave the book it shows "Off the book. The line plays X here." with Take back / Play on. Defenses with one line are in the gap report. |
| 5 | Practice as Black vs a chosen opening | Met. Openings with no lines show "No lines yet" instead of being hidden. Caveat below: no 1.c4 / 1.Nf3 section on the Black tab. |
| 6 | Undo | Met. Free play and book practice only. Takes back your move and the reply, with no confirmation. |
| 7 | Rush end-of-run review | Met. Every miss, with board, theme, your move and the full correct line. |
| 8 | Openings open, mastery per opening and line | Met. All openings are open. Progress has an Openings card with three meters per opening (stays on book, depth vs line length, drill accuracy), which expands to its lines, for both colours. |
| 9 | More puzzles | Met. 3,030 kept unchanged, 9,033 total, about 600 per theme, all replayed by the checker. The 3 MB stop was lifted by you. |
| 10 | Final report | This file, plus the gap report and the "Changes 2026-12-03" section in SPEC.md. |

## Spec conflicts (also at the top of SPEC.md)

- Look: the Park table look was kept; the change list says Walnut Club.
- Page size: no 3 MB cap; the build enforces 8 MB page / 15 MB total.
- Lessons: one concept at a time, not one lesson card per module.
- Unlocking: every opening open, no unlock chain.
- Wrong moves: two tries in sessions and lessons, instead of "a wrong move fails the item".
- Puzzles: about 600 per theme, not about 200.
- Repertoire drills: two tries per move, plus book practice games.
- Placement: not gated by concepts (it calibrates before any teaching).

## Concepts I set (rename or regroup freely)

- m1: The fork, The pin, The skewer, The discovered attack, Double check, Hanging pieces, Deflection, Attraction (decoy)
- m2: Back-rank mate, Smothered mate, Mate in one, Mate in two, Mate in three
- m3: King and pawn: opposition and key squares; King and pawn: stalemate, the square, rook pawns; King and pawn: defending; Rook endings: the Lucena position; Rook endings: the Philidor and defending
- m4: Opening principles; The five player types; and one concept per opening with lines

The m3/m4 titles are my labels.

"King and pawn: defending" also holds all 609 pawn-ending puzzles, which are mostly winning tactics, so its sessions are mostly puzzles.

## Open questions for you

1. Queen's Gambit Accepted: decided. Recognition now uses the "Accept the gambit" (2...dxc4) paragraph of the 2. c4 page (`RECOGNITION_SECTION` in `tools/wikibooks_to_lessons.mjs`).
2. A drill solved on the second try counts as a miss: the scheduler brings it back sooner. Keep, or count it as half?
3. Takebacks in games against the computer do not change the rating; the game only shows "· N takebacks". Keep?
4. The Black tab has no 1.c4 / 1.Nf3 section (English, Réti, Zukertort and KIA appear only on the White tab). Add Black-side entries for them?
5. Multiple-choice opening questions keep one try. Fine?

## Before publishing

- After you publish, reload any open Gamemaster tabs. A tab still on the old build can drop the "taught" markers from the synced copy until a device with them syncs again.
- Publishing needs your OK. Nothing has been published.

## Content still needed (details and candidate sources in the gap report)

- Concepts: "King and pawn: stalemate, the square, rook pawns" has no text and no example. "King and pawn: defending" and "The five player types" have no worked example.
  - Sources: Capablanca, *Chess Fundamentals*; Freeborough, *Chess Endings*.
- Opening slots: 75 of 126 are empty. Every "your objectives" and "counters" slot is empty; the sources doc has nothing for them, so they need your own notes.
- Recognition is also empty for openings with no Wikibooks page: Benko, King's Indian Attack, Dutch, King's Indian Defense, Grünfeld, Nimzo-Indian, English, Zukertort, Réti, plus the Catalan (left empty on purpose).
- Lines: 17 openings have no lines and 13 have one. Practice only varies in the 1...e5 group, Sicilian, Italian, Ruy Lopez and QGD.
  - Sources: Lichess opening explorer, Wikibooks theory tables.
- Hints: pawn-ending and rook-ending puzzles (1,217), the 30 endgame drills and the 28 repertoire lines have only the mechanical hint. The sources doc has no hint text for them.
