# Gamemaster content gap report, 2026-12-03

Made by `node tools/gap_report.mjs` from the content files. It lists gaps only; no chess content was written. Sources are candidates from "Gamemaster lesson sources" matched by topic: none fetched or checked.

## Headline

| What | Count |
|---|---|
| Concepts missing text or a worked example | 3 of 20 |
| Opening overviews written | 39 of 39 (+0 thin) |
| Opening move notes written | 1434 of 1434 plies, 102 of 102 lines with chapters |
| Opening groups with no lines | 0 of 39 |
| Opening groups with one line | 8 of 39 |
| Drills with a written hint | 7816 of 9165 that have a hint step |
| Drills with a written explanation | 8015 of 9232 |
| Content drills with no concept | 0 of 9232 |

## 1. Concepts

A concept needs teaching text and at least one worked example. Motif concepts take both from content/motif_lessons.json; card concepts from lesson_cards.json paragraphs or their own text. Opening concepts are under section 2.

| Concept | Missing |
|---|---|
| King and pawn: stalemate, the square, rook pawns (m3-kp-special) | text + example |
| King and pawn: defending (m3-kp-defend) | example |
| The five player types (m4-types) | example |

Sources:

- m3-kp-special: Capablanca, Chess Fundamentals (endings chapters; already in the project); Freeborough "Chess endings" (HathiTrust)
- m3-kp-defend: Capablanca, Chess Fundamentals; Freeborough "Chess endings" (HathiTrust)
- m4-types: chess-openings TSVs + openings_table.json (already in the project) for worked examples; no book source for the player-type labels (teaching conventions)

## 2. Opening lessons

39 groups, lesson format version 2. Overview: "ok" when both "What it is" and "Your plan" are written (each 100+ characters), "thin" when shorter, "-" when missing. Wikibooks: the recognition text shown under "Read more from Wikibooks". Notes: moves with a note / plies, over the group's lines. Chapters: lines cut into chapters / lines. Deviations: count over the lines.

### You play White

| Group | Overview | Wikibooks | Notes | Chapters | Deviations |
|---|---|---|---|---|---|
| 1...e5 (e4) | ok | yes | 58/58 | 5/5 | 14 |
| Sicilian Defense (e4) | ok | yes | 29/29 | 3/3 | 7 |
| French Defense (e4) | ok | yes | 24/24 | 2/2 | 4 |
| Caro-Kann Defense (e4) | ok | yes | 22/22 | 2/2 | 3 |
| Scandinavian Defense (e4) | ok | yes | 20/20 | 2/2 | 6 |
| Pirc Defense (e4) | ok | yes | 11/11 | 1/1 | 3 |
| Modern Defense (e4) | ok | yes | 7/7 | 1/1 | 2 |
| Alekhine Defense (e4) | ok | yes | 7/7 | 1/1 | 2 |
| King's Indian Attack (Nf3) | ok | - | 41/41 | 3/3 | 9 |
| English Opening (c4) | ok | - | 62/62 | 4/4 | 12 |
| Zukertort Opening (Nf3) | ok | - | 37/37 | 3/3 | 8 |
| Réti Opening (Nf3) | ok | - | 54/54 | 4/4 | 10 |

### You play Black

| Group | Overview | Wikibooks | Notes | Chapters | Deviations |
|---|---|---|---|---|---|
| Italian Game (e4) | ok | yes | 52/52 | 4/4 | 12 |
| Ruy Lopez (e4) | ok | yes | 26/26 | 2/2 | 4 |
| Scotch Game (e4) | ok | yes | 30/30 | 2/2 | 6 |
| Four Knights Game (e4) | ok | yes | 40/40 | 3/3 | 7 |
| King's Gambit (e4) | ok | yes | 8/8 | 1/1 | 2 |
| Vienna Game (e4) | ok | yes | 18/18 | 2/2 | 5 |
| Bishop's Opening (e4) | ok | - | 28/28 | 2/2 | 5 |
| Center Game (e4) | ok | - | 14/14 | 1/1 | 3 |
| Queen's Gambit Declined (d4) | ok | yes | 36/36 | 3/3 | 6 |
| Catalan Opening (d4) | ok | - | 12/12 | 1/1 | 2 |
| London System (d4) | ok | yes | 12/12 | 1/1 | 3 |
| Colle System (d4) | ok | yes | 12/12 | 1/1 | 3 |
| English Opening (c4) | ok | - | 40/40 | 3/3 | 8 |
| Zukertort Opening (Nf3) | ok | - | 44/44 | 3/3 | 9 |
| Sicilian Defense (e4) | ok | yes | 74/74 | 4/4 | 11 |
| French Defense (e4) | ok | yes | 62/62 | 4/4 | 10 |
| Caro-Kann Defense (e4) | ok | yes | 50/50 | 3/3 | 8 |
| Scandinavian Defense (e4) | ok | yes | 28/28 | 2/2 | 5 |
| Pirc Defense (e4) | ok | yes | 48/48 | 3/3 | 7 |
| Modern Defense (e4) | ok | yes | 24/24 | 2/2 | 4 |
| Alekhine Defense (e4) | ok | yes | 44/44 | 3/3 | 8 |
| King's Indian Defense (d4) | ok | - | 56/56 | 3/3 | 9 |
| Grünfeld Defense (d4) | ok | - | 64/64 | 3/3 | 7 |
| Nimzo-Indian Defense (d4) | ok | - | 70/70 | 4/4 | 10 |
| Queen's Gambit Accepted (d4) | ok | yes | 64/64 | 4/4 | 9 |
| Dutch Defense (d4) | ok | - | 56/56 | 4/4 | 10 |
| Benko Gambit (d4) | ok | - | 50/50 | 3/3 | 9 |

Source for the overview, chapters, notes and deviations: written by Claude (marked "* Written by Claude." on screen), every line and deviation checked by `tools/check_lines.mjs` first.

**Needs a checked source:** Queen's Gambit Accepted (recognition is the generic Queen's Gambit (2.c4) page text, not a QGA page).

## 3. Hints and explanations

Hint = first wrong move. Explanation = after the second wrong move. "Written" means the content files supply text (motif missTip, endgame and repertoire notes, the table aim, the intent explanation). Everything else is mechanical: the checker's flags and facts and the engine's numbers.

| Category | Drills | Written hint | Written explanation |
|---|---|---|---|
| tactic | 6089 | 4872 (80%) | 4872 (80%) |
| mate | 2944 | 2944 (100%) | 2944 (100%) |
| endgame | 30 | 0 (0%) | 30 (100%) |
| repertoire | 102 | 0 (0%) | 102 (100%) |
| openingRecognition | 27 | n/a (multiple choice) | 27 (100%) |
| openingIntent | 40 | n/a (multiple choice) | 40 (100%) |

Mechanical only (no written text) = drills minus written. By theme for tactic and mate:

| Theme | Drills | Written | Mechanical only |
|---|---|---|---|
| mate: backRankMate | 609 | 609 | 0 |
| mate: mateIn1 | 608 | 608 | 0 |
| mate: mateIn2 | 607 | 607 | 0 |
| mate: mateIn3 | 607 | 607 | 0 |
| mate: smotheredMate | 513 | 513 | 0 |
| tactic: attraction | 609 | 609 | 0 |
| tactic: deflection | 609 | 609 | 0 |
| tactic: discoveredAttack | 609 | 609 | 0 |
| tactic: doubleCheck | 607 | 607 | 0 |
| tactic: fork | 609 | 609 | 0 |
| tactic: hangingPiece | 609 | 609 | 0 |
| tactic: mateIn2 | 1 | 1 | 0 |
| tactic: pawnEndgame | 609 | 0 | 609 |
| tactic: pin | 609 | 609 | 0 |
| tactic: rookEndgame | 608 | 0 | 608 |
| tactic: skewer | 609 | 609 | 0 |
| tactic: smotheredMate | 1 | 1 | 0 |

Themes with puzzles but no written tip: pawnEndgame (609), rookEndgame (608). Source: engine and checker output only; the sources doc has no hint text (book text where it covers the position).

Endgames, repertoire lines, recognition and intent questions already carry written notes, so their gap is the hint step: for endgames and repertoire it is mechanical only ("Look for a check" and similar). Source: none in the sources doc.

## 4. Lines per defense or opening

Groups with 0 or 1 lines. Practice varies between lines only where a group has more than one (items 4 and 5).

### You play White

| Group | Lines |
|---|---|
| Pirc Defense (e4) | one |
| Modern Defense (e4) | one |
| Alekhine Defense (e4) | one |

### You play Black

| Group | Lines |
|---|---|
| King's Gambit (e4) | one |
| Center Game (e4) | one |
| Catalan Opening (d4) | one |
| London System (d4) | one |
| Colle System (d4) | one |

Groups with more than one line (these vary): 1...e5 (5), Sicilian Defense (3), French Defense (2), Caro-Kann Defense (2), Scandinavian Defense (2), Italian Game (4), Ruy Lopez (2), Scotch Game (2), Four Knights Game (3), Vienna Game (2), Bishop's Opening (2), Queen's Gambit Declined (3), English Opening (3), Zukertort Opening (3), Sicilian Defense (4), French Defense (4), Caro-Kann Defense (3), Scandinavian Defense (2), Pirc Defense (3), Modern Defense (2), Alekhine Defense (3), King's Indian Defense (3), Grünfeld Defense (3), Nimzo-Indian Defense (4), Queen's Gambit Accepted (4), Dutch Defense (4), Benko Gambit (3), King's Indian Attack (3), English Opening (4), Zukertort Opening (3), Réti Opening (4).

Source for more lines: Lichess opening explorer (terms unverified; pull at build time) and Wikibooks theory tables, after Chris picks the defense. Defenses with no Wikibooks page in the sources doc: Pirc Defense, Modern Defense, Alekhine Defense, Center Game.
