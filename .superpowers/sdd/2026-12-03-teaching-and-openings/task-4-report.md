# Task 4 report: teaching step first, then drills

Status: done. Branch worktree-agent-a5ecbae4f41df2eed.

## What changed
- `src/ui/app.js`: routes `concept`; helpers `conceptTaught`, `nextConcept(moduleId)`, `firstUnlearned()`, `conceptAccuracy(id)`, `teach(id, {from, then})`
  (motif concepts -> motif screen, others -> concept screen), `startConcept(id, {kind, moduleId, length})` (markTaught + saveNow + session with `concept`),
  `markLearned(id, moduleId)`.
- `src/ui/screens/concept.js` (new): teaching step for card and opening concepts (card paragraphs by index + concept text, worked examples
  via `renderLesson`, opening placeholder = group name side + line list + the CTA). Motif concepts delegate to the motif screen.
- `lesson.js`: lesson card stays on top, then "Concepts" list with status and a "Next" chip; practice button only when something is learned.
- `motif.js`: the CTA marks the concept taught and starts a concept session (honours `then.kind`).
- `train.js`: Learning session on a module with an unlearned concept goes to that concept's teaching step with `then: {kind: 'learning'}`;
  all learned -> unchanged flow.
- `session.js` (small): passes `concept` to buildQueue, stores it in meta and in the summary params; empty pool with something unlearned -> learn-first card.
- `summary.js`: "Next concept: <title>" when a concept session ends and the module has another unlearned concept; "Another round" repeats the concept.
- `home.js` / `athand.js`: the warm-up fallback never shows an untaught drill; with nothing drillable Home shows a lesson card; the Start session subtitle says so.
- `styles.css`: `.nextchip`.
- Tests: `tests/ui/smoke.py` seeds every concept as taught in every context by default (init script answers the first read of the save), `run_concepts` added
  (phone + desktop, 32 checks); `tests/chess/browser/smoke.py` needed no change (it renders drills directly, never through queues).

## New user-visible copy
- Concept screen: "Lesson text for this concept hasn't been added yet."; "Worked example"; "Lines to learn"; "As White" / "As Black" / "Opening";
  "Start drills on this concept"; "Mark as learned"; "Lesson not found."; "Loading chess libraries..."; "This example could not be drawn."
- Module page: "Concepts"; status "Learned", "Learned · 72%", "Not learned yet"; chip "Next"; buttons "Learn next: <title>" and "Practice what you've learned".
- Empty pool card (title "Nothing to drill yet"): "Nothing to drill yet: learn a concept first." / "Next up: <title>." / button "Start the lesson".
- Home: "Time to learn something new." / "Next up: <title>. Drills open once you have learned a concept." / button "Start the lesson: <title>";
  Start session subtitle "Nothing taught yet: starts with a lesson".
- Summary: "Next concept: <title>".

## Results
- `npm test`: 208 pass, 0 fail. `npm run build`: ok.
- chess browser smoke (build.mjs first): ALL OK.
- `tests/ui/smoke.py` full: 653 passed, 3 failed first run; after fixing a test bug, the failing rush-review checks pass, leaving 1 failure:
  desktop "review: Show the better line plays its first six half-moves" (engine line differs by run: "6. Nbc3" vs "6. d3"; Stockfish nondeterminism, unrelated).
  `run_concepts` alone: 32 passed, 0 failed.
- Test bug fixed: `run_rush_end` (from Task 6) read `window.__gm.app.session`, which session.js nulls before the summary; it now reads `app.params.session`.

## Notes / concerns
- Several files are CRLF in the repo (app.js, session.js, train.js, chess smoke); the Edit tool flips them, so edits went through a CRLF-preserving script. Diff is small.
- Fixture mode (no motif lessons) lists concepts whose motif is missing; they open the concept screen with the "not been added yet" text. Bundled content has all motifs.
- Opening concepts show a placeholder page until Task 9 adds the `opening` screen.
- Rush/placement: no change to placement (ungated). Rush with nothing taught shows the learn-first card.
- Home flaked once in `run_concepts` (page read before the lesson card drew); the test now waits for `.learnfirst`.
