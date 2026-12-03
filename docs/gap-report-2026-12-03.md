# Gamemaster content gap report, 2026-12-03

Made by `node tools/gap_report.mjs` from the content files. It lists gaps only; no chess content was written. Sources are candidates from "Gamemaster lesson sources" matched by topic: none fetched or checked.

## Headline

| What | Count |
|---|---|
| Concepts missing text or a worked example | 3 of 20 |
| Opening lesson slots empty | 79 of 130 (+1 thin) |
| Opening groups with no lines | 19 of 37 |
| Opening groups with one line | 13 of 37 |
| Drills with a written hint | 7816 of 9091 that have a hint step |
| Drills with a written explanation | 7941 of 9158 |
| Content drills with no concept | 0 of 9158 |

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

37 groups. Slots: recognition (R), objectives (O), main lines (L, per line) and counters (C, per line). "ok" is filled, "thin" is under 100 characters, "-" is empty. L and C show filled/total.

### White: defenses you meet

| Group | R | O | L | C |
|---|---|---|---|---|
| 1...e5 (e4) | ok | - | 5/5 | 0/5 |
| Sicilian Defense (e4) | ok | - | 2/2 | 0/2 |
| French Defense (e4) | ok | - | 1/1 | 0/1 |
| Caro-Kann Defense (e4) | ok | - | 1/1 | 0/1 |
| Scandinavian Defense (e4) | ok | - | 1/1 | 0/1 |
| Pirc Defense (e4) | ok | - | 1/1 | 0/1 |
| Modern Defense (e4) | ok | - | 1/1 | 0/1 |
| Alekhine Defense (e4) | ok | - | 1/1 | 0/1 |
| King's Indian Attack (Nf3) | - | - | no lines | no lines |
| English Opening (c4) | - | - | no lines | no lines |
| Zukertort Opening (Nf3) | - | - | no lines | no lines |
| Réti Opening (Nf3) | - | - | no lines | no lines |

### Black: openings you meet

| Group | R | O | L | C |
|---|---|---|---|---|
| Italian Game (e4) | ok | - | 3/3 | 0/3 |
| Ruy Lopez (e4) | ok | - | 2/2 | 0/2 |
| Scotch Game (e4) | ok | - | 0/1 | 0/1 |
| Four Knights Game (e4) | ok | - | 1/1 | 0/1 |
| King's Gambit (e4) | ok | - | 1/1 | 0/1 |
| Vienna Game (e4) | ok | - | 0/1 | 0/1 |
| Queen's Gambit Declined (d4) | ok | - | 3/3 | 0/3 |
| Catalan Opening (d4) | - | - | 0/1 | 0/1 |
| London System (d4) | ok | - | 1/1 | 0/1 |
| Colle System (d4) | ok | - | 1/1 | 0/1 |
| Benko Gambit (d4) | - | - | no lines | no lines |
| Dutch Defense (d4) | - | - | no lines | no lines |
| Queen's Gambit Accepted (d4) | ok | - | no lines | no lines |
| French Defense (e4) | ok | - | no lines | no lines |
| Caro-Kann Defense (e4) | ok | - | no lines | no lines |
| Scandinavian Defense (e4) | ok | - | no lines | no lines |
| Sicilian Defense (e4) | ok | - | no lines | no lines |
| King's Indian Defense (d4) | - | - | no lines | no lines |
| Grünfeld Defense (d4) | - | - | no lines | no lines |
| Nimzo-Indian Defense (d4) | - | - | no lines | no lines |
| Pirc Defense (e4) | ok | - | no lines | no lines |
| Modern Defense (e4) | ok | - | no lines | no lines |
| Alekhine Defense (e4) | ok | - | no lines | no lines |
| English Opening (c4) | - | - | no lines | no lines |
| Zukertort Opening (Nf3) | - | - | no lines | no lines |

### Empty or thin slots, by group

Objectives and counters are empty everywhere, so they are listed once at the end.

**Scotch Game** (black). main lines b06.
Source: Wikibooks Scotch page (named in the sources doc as not yet found: URL not opened).

**Vienna Game** (black). main lines b09 (thin).
Source: Wikibooks Vienna (2.Nc3 Nf6) page.

**Catalan Opening** (black). recognition empty; main lines d04.
Source: none, left unsourced on purpose.

**Benko Gambit** (black). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**King's Indian Attack** (white). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Dutch Defense** (black). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Queen's Gambit Accepted** (black). no lines, so no main-line or counter slots; NEEDS A CHECKED SOURCE: recognition is the generic Queen's Gambit (2.c4) page text, not a QGA page.
Source: Wikibooks Queen's Gambit page (a QGA page is not listed in the sources doc).

**French Defense** (black). no lines, so no main-line or counter slots.
Source: Wikibooks French page (covers both sides); Blue Book (Staunton).

**Caro-Kann Defense** (black). no lines, so no main-line or counter slots.
Source: Wikibooks Caro-Kann page (covers both sides).

**Scandinavian Defense** (black). no lines, so no main-line or counter slots.
Source: Wikibooks Scandinavian page (covers both sides); Blue Book (Staunton), Centre Counter.

**Sicilian Defense** (black). no lines, so no main-line or counter slots.
Source: Wikibooks Sicilian page (covers both sides); Blue Book (Staunton).

**King's Indian Defense** (black). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Grünfeld Defense** (black). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Nimzo-Indian Defense** (black). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Pirc Defense** (black). no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Modern Defense** (black). no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Alekhine Defense** (black). no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**English Opening** (white). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**English Opening** (black). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Zukertort Opening** (white). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Zukertort Opening** (black). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Réti Opening** (white). recognition empty; no lines, so no main-line or counter slots.
Source: no candidate in the sources doc.

**Objectives:** empty in 37 of 37 groups. **Counters:** empty for 28 of 28 lines. Objectives and counters are Chris's; the sources doc has nothing for them (Wikibooks plan text for the same page may help, unchecked).

**Needs a checked source:** Queen's Gambit Accepted (recognition is the generic Queen's Gambit (2.c4) page text, not a QGA page).

## 3. Hints and explanations

Hint = first wrong move. Explanation = after the second wrong move. "Written" means the content files supply text (motif missTip, endgame and repertoire notes, the table aim, the intent explanation). Everything else is mechanical: the checker's flags and facts and the engine's numbers.

| Category | Drills | Written hint | Written explanation |
|---|---|---|---|
| tactic | 6089 | 4872 (80%) | 4872 (80%) |
| mate | 2944 | 2944 (100%) | 2944 (100%) |
| endgame | 30 | 0 (0%) | 30 (100%) |
| repertoire | 28 | 0 (0%) | 28 (100%) |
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

Groups with more than one line (these vary): 1...e5 (5), Sicilian Defense (2), Italian Game (3), Ruy Lopez (2), Queen's Gambit Declined (3).

Source for more lines: Lichess opening explorer (terms unverified; pull at build time) and Wikibooks theory tables, after Chris picks the defense. Defenses with no Wikibooks page in the sources doc: Pirc Defense, Modern Defense, Alekhine Defense, Benko Gambit, King's Indian Attack, Dutch Defense, King's Indian Defense, Grünfeld Defense, Nimzo-Indian Defense, English Opening, Zukertort Opening, Réti Opening.
