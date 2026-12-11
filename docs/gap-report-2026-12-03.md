# Gamemaster content gap report, 2026-12-03

Made by `node tools/gap_report.mjs` from the content files. It lists gaps only; no chess content was written. Sources are candidates from "Gamemaster lesson sources" matched by topic: none fetched or checked.

## Headline

| What | Count |
|---|---|
| Concepts missing text or a worked example | 3 of 20 |
| Opening overviews written | 1 of 37 (+0 thin) |
| Opening move notes written | 29 of 313 plies, 3 of 29 lines with chapters |
| Opening groups with no lines | 19 of 37 |
| Opening groups with one line | 13 of 37 |
| Drills with a written hint | 7816 of 9092 that have a hint step |
| Drills with a written explanation | 7942 of 9159 |
| Content drills with no concept | 0 of 9159 |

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

37 groups, lesson format version 2. Overview: "ok" when both "What it is" and "Your plan" are written (each 100+ characters), "thin" when shorter, "-" when missing. Wikibooks: the recognition text shown under "Read more from Wikibooks". Notes: moves with a note / plies, over the group's lines. Chapters: lines cut into chapters / lines. Deviations: count over the lines.

### You play White

| Group | Overview | Wikibooks | Notes | Chapters | Deviations |
|---|---|---|---|---|---|
| 1...e5 (e4) | - | yes | 0/58 | 0/5 | 0 |
| Sicilian Defense (e4) | ok | yes | 29/29 | 3/3 | 6 |
| French Defense (e4) | - | yes | 0/11 | 0/1 | 0 |
| Caro-Kann Defense (e4) | - | yes | 0/9 | 0/1 | 0 |
| Scandinavian Defense (e4) | - | yes | 0/9 | 0/1 | 0 |
| Pirc Defense (e4) | - | yes | 0/11 | 0/1 | 0 |
| Modern Defense (e4) | - | yes | 0/7 | 0/1 | 0 |
| Alekhine Defense (e4) | - | yes | 0/7 | 0/1 | 0 |
| King's Indian Attack (Nf3) | - | - | no lines | no lines | - |
| English Opening (c4) | - | - | no lines | no lines | - |
| Zukertort Opening (Nf3) | - | - | no lines | no lines | - |
| Réti Opening (Nf3) | - | - | no lines | no lines | - |

### You play Black

| Group | Overview | Wikibooks | Notes | Chapters | Deviations |
|---|---|---|---|---|---|
| Italian Game (e4) | - | yes | 0/34 | 0/3 | 0 |
| Ruy Lopez (e4) | - | yes | 0/26 | 0/2 | 0 |
| Scotch Game (e4) | - | yes | 0/14 | 0/1 | 0 |
| Four Knights Game (e4) | - | yes | 0/10 | 0/1 | 0 |
| King's Gambit (e4) | - | yes | 0/8 | 0/1 | 0 |
| Vienna Game (e4) | - | yes | 0/8 | 0/1 | 0 |
| Queen's Gambit Declined (d4) | - | yes | 0/36 | 0/3 | 0 |
| Catalan Opening (d4) | - | - | 0/12 | 0/1 | 0 |
| London System (d4) | - | yes | 0/12 | 0/1 | 0 |
| Colle System (d4) | - | yes | 0/12 | 0/1 | 0 |
| Benko Gambit (d4) | - | - | no lines | no lines | - |
| Dutch Defense (d4) | - | - | no lines | no lines | - |
| Queen's Gambit Accepted (d4) | - | yes | no lines | no lines | - |
| French Defense (e4) | - | yes | no lines | no lines | - |
| Caro-Kann Defense (e4) | - | yes | no lines | no lines | - |
| Scandinavian Defense (e4) | - | yes | no lines | no lines | - |
| Sicilian Defense (e4) | - | yes | no lines | no lines | - |
| King's Indian Defense (d4) | - | - | no lines | no lines | - |
| Grünfeld Defense (d4) | - | - | no lines | no lines | - |
| Nimzo-Indian Defense (d4) | - | - | no lines | no lines | - |
| Pirc Defense (e4) | - | yes | no lines | no lines | - |
| Modern Defense (e4) | - | yes | no lines | no lines | - |
| Alekhine Defense (e4) | - | yes | no lines | no lines | - |
| English Opening (c4) | - | - | no lines | no lines | - |
| Zukertort Opening (Nf3) | - | - | no lines | no lines | - |

Source for the overview, chapters, notes and deviations: written by Claude (marked "* Written by Claude." on screen), every line and deviation checked by `tools/check_lines.mjs` first.

**Needs a checked source:** Queen's Gambit Accepted (recognition is the generic Queen's Gambit (2.c4) page text, not a QGA page).

## 3. Hints and explanations

Hint = first wrong move. Explanation = after the second wrong move. "Written" means the content files supply text (motif missTip, endgame and repertoire notes, the table aim, the intent explanation). Everything else is mechanical: the checker's flags and facts and the engine's numbers.

| Category | Drills | Written hint | Written explanation |
|---|---|---|---|
| tactic | 6089 | 4872 (80%) | 4872 (80%) |
| mate | 2944 | 2944 (100%) | 2944 (100%) |
| endgame | 30 | 0 (0%) | 30 (100%) |
| repertoire | 29 | 0 (0%) | 29 (100%) |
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
| French Defense (e4) | one |
| Caro-Kann Defense (e4) | one |
| Scandinavian Defense (e4) | one |
| Pirc Defense (e4) | one |
| Modern Defense (e4) | one |
| Alekhine Defense (e4) | one |
| King's Indian Attack (Nf3) | none |
| English Opening (c4) | none |
| Zukertort Opening (Nf3) | none |
| Réti Opening (Nf3) | none |

### You play Black

| Group | Lines |
|---|---|
| Scotch Game (e4) | one |
| Four Knights Game (e4) | one |
| King's Gambit (e4) | one |
| Vienna Game (e4) | one |
| Catalan Opening (d4) | one |
| London System (d4) | one |
| Colle System (d4) | one |
| Benko Gambit (d4) | none |
| Dutch Defense (d4) | none |
| Queen's Gambit Accepted (d4) | none |
| French Defense (e4) | none |
| Caro-Kann Defense (e4) | none |
| Scandinavian Defense (e4) | none |
| Sicilian Defense (e4) | none |
| King's Indian Defense (d4) | none |
| Grünfeld Defense (d4) | none |
| Nimzo-Indian Defense (d4) | none |
| Pirc Defense (e4) | none |
| Modern Defense (e4) | none |
| Alekhine Defense (e4) | none |
| English Opening (c4) | none |
| Zukertort Opening (Nf3) | none |

Groups with more than one line (these vary): 1...e5 (5), Sicilian Defense (3), Italian Game (3), Ruy Lopez (2), Queen's Gambit Declined (3).

Source for more lines: Lichess opening explorer (terms unverified; pull at build time) and Wikibooks theory tables, after Chris picks the defense. Defenses with no Wikibooks page in the sources doc: Pirc Defense, Modern Defense, Alekhine Defense, Benko Gambit, King's Indian Attack, Dutch Defense, King's Indian Defense, Grünfeld Defense, Nimzo-Indian Defense, English Opening, Zukertort Opening, Réti Opening.
