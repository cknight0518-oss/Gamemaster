// Chess game module. `createChessGame(content)` builds the game object the shell registers.
//   content = {puzzles, endgames, intent, openings, repertoire, lessonCards, motifs?, concepts?, openingLessons?}  (the JSON files, as written;
//   `motifs` is content/motif_lessons.json and may be missing or null)
// The shell calls `await game.init(deps)` once with the libraries it loaded from the CDN:
//   deps = {Chess, Chessboard, COLOR, INPUT_EVENT_TYPE, Markers, MARKER_TYPE, PromotionDialog,
//           PROMOTION_DIALOG_RESULT_TYPE, spriteHost}
// Importing this module (or creating the game) needs neither chess.js nor cm-chessboard.

import { buildDrills, buildModules, eligible, DRILL_TYPES } from './drills.js';
import { renderDrill } from './renderer.js';
import { renderLesson, renderMini, renderMotifExample, describeMotifExample, chessCoachTools } from './lesson.js';
import { reviewTool } from './review.js';
import { installCss, boardCss } from './css.js';
import { ensureHosts, setBoardHelp, boardHelpOn } from './board.js';
import { isOwnDrill, OWN_MODULE } from './owndrills.js';
import { figurine, figurineLine } from './figurine.js';
import { renderPlay } from './play.js';
import { renderLineStepper } from './linestep.js';
import { renderOpeningTest } from './opentest.js';
import * as cpuLogic from './cpu.js';
import * as bookLogic from './book.js';
import { buildConcepts, attachConcepts } from './concepts.js';
import { openingGroups } from './openings.js';
import * as openstatsLogic from './openstats.js';

export { boardCss, installCss } from './css.js';
export * as logic from './logic.js';
export * as drills from './drills.js';
export { playLine, legalMoves, chessCoachTools, describeMotifExample, motifShowPlan } from './lesson.js';
export * as owndrills from './owndrills.js';
export { figurine, figurineLine } from './figurine.js';
export * as cpu from './cpu.js';
export * as book from './book.js';
export * as concepts from './concepts.js';
export * as openings from './openings.js';
export * as openstats from './openstats.js';
export { canMate, newPlayState, undoPlan } from './play.js';

const REQUIRED = ['Chess', 'Chessboard', 'COLOR', 'INPUT_EVENT_TYPE', 'Markers', 'MARKER_TYPE', 'PromotionDialog', 'PROMOTION_DIALOG_RESULT_TYPE'];

/** Keep only well-formed motif lessons: {routine:{title,steps[]}|null, motifs:[...sorted by moduleId/order]} or null. */
export function normalizeMotifs(raw) {
  if (!raw || !Array.isArray(raw.motifs)) return null;
  const motifs = raw.motifs.filter(m => m && typeof m.id === 'string' && typeof m.title === 'string' && typeof m.moduleId === 'string')
    .map(m => ({ ...m, spot: Array.isArray(m.spot) ? m.spot : [], examples: (Array.isArray(m.examples) ? m.examples : []).filter(e => e && e.fen && Array.isArray(e.moves) && e.moves.length >= 2) }))
    .sort((a, b) => (a.order || 0) - (b.order || 0));
  if (!motifs.length) return null;
  const r = raw.routine;
  return { routine: r && Array.isArray(r.steps) ? r : null, motifs };
}

export function createChessGame(content) {
  const drills = buildDrills(content);
  const modules = buildModules(content, drills);
  const m4 = modules.find(m => m.id === 'm4');
  if (m4) m4.open = true; // the opening module is open from the start; its concepts still gate their drills
  const groups = openingGroups(content.repertoire, content.openings);
  const motifLessons = normalizeMotifs(content && content.motifs);
  const concepts = buildConcepts(content.concepts, groups);
  if (concepts.length) attachConcepts(drills, concepts, groups, motifLessons);
  const conceptMap = new Map(concepts.map(c => [c.id, c]));
  const byId = new Map(drills.map(d => [d.id, d]));
  const lineGroup = new Map();
  for (const g of groups) for (const id of g.lineIds) lineGroup.set(id, g);
  const repLines = new Map(((content.repertoire && content.repertoire.lines) || (Array.isArray(content.repertoire) ? content.repertoire : [])).map(l => [l.id, l]));
  const contentCount = drills.length;
  const contentIds = new Set(byId.keys());
  let userSig = '';

  const game = {
    id: 'chess',
    name: 'Chess',
    version: 1,
    modules,
    drills,
    drillTypes: DRILL_TYPES.slice(),
    deps: null,
    eligible,
    getDrill: id => byId.get(id) || null,
    drillsVersion: 0,

    /**
     * Replace the user's own drills (live ones from the saved record, see core/userdrills.js). They are appended to
     * game.drills after the content drills; malformed ones are skipped. Bumps drillsVersion so indexes rebuild.
     */
    setUserDrills(list) {
      const ok = (list || []).filter(d => isOwnDrill(d) && d.moduleId === OWN_MODULE && !contentIds.has(d.id)); // never shadow a content drill
      const sig = ok.map(d => d.id + '@' + (d.updatedAt || 0)).join('|');
      if (sig === userSig) return false;
      userSig = sig;
      for (const d of drills.splice(contentCount)) byId.delete(d.id);
      const own = modules.find(m => m.id === OWN_MODULE);
      if (own) own.drillIds = [];
      for (const d of ok) {
        if (byId.has(d.id)) continue; // duplicate id in the list
        const copy = { id: d.id, moduleId: OWN_MODULE, type: d.type, tags: (d.tags || []).slice(), difficulty: null, payload: d.payload, at: d.at, user: true };
        drills.push(copy);
        byId.set(copy.id, copy);
        if (own) own.drillIds.push(copy.id);
      }
      game.drillsVersion++;
      return true;
    },
    /** content/motif_lessons.json ({routine, motifs}) or null when the page has none. */
    motifLessons,
    /** Ordered concepts (content/concepts.json plus one per opening group with lines). */
    concepts,
    conceptById: id => conceptMap.get(id) || null,
    conceptsFor: moduleId => concepts.filter(c => c.moduleId === moduleId),
    openingGroups: groups,
    /** The opening group a repertoire line belongs to, or null. */
    groupOfLine: lineId => lineGroup.get(lineId) || null,
    /** A repertoire line as written in content/repertoire.json (against, note, deepestNamedPosition...), or null. */
    repertoireLine: lineId => repLines.get(lineId) || null,
    /** content/openings_table.json rows. */
    openingsTable: Array.isArray(content.openings) ? content.openings : (content.openings && content.openings.rows) || [],
    openstats: openstatsLogic,
    /** content/opening_lessons.json (parsed) or null. */
    openingLessons: content.openingLessons || null,

    /** Receives the CDN libraries. Throws if one is missing. */
    async init(deps) {
      const missing = REQUIRED.filter(k => !deps || deps[k] == null);
      if (missing.length) throw new Error('chess: missing library pieces: ' + missing.join(', '));
      game.deps = deps;
      ensureHosts(deps);
      installCss('light');
    },

    render(drill, container, onResult, ctx) { return renderDrill(game, drill, container, onResult, ctx); },
    renderLesson(card, container, ctx) { return renderLesson(game, card, container, ctx); },
    /** A non-interactive board stepping through a line: {show(moves, ply), destroy()} (src/chess/linestep.js). */
    renderLineStepper(container, opts) { return renderLineStepper(game, container, opts); },
    /** The opening Test board: every line once, two tries a move (src/chess/opentest.js). */
    renderOpeningTest(container, opts) { return renderOpeningTest(game, container, opts); },
    /** What the session header calls one item ("Puzzle 3 of 10"). */
    itemNoun: 'Puzzle',
    // a placement test before open-ended sessions and Rush; `band` adds the puzzle-rating band to Settings
    placement: { minutes: 8, band: true },
    /** 'White' or 'Black': the side the user plays in this drill (puzzles: the side after the opponent's set-up move). */
    solverName(drill) {
      const p = (drill && drill.payload) || {};
      const turn = String(p.fen || '').split(' ')[1];
      if (turn !== 'w' && turn !== 'b') return null;
      const setup = drill.type === 'tactic' || drill.type === 'mate';
      return (turn === 'w') !== setup ? 'White' : 'Black';
    },
    /** Display helpers for the shell: a SAN move or a numbered line in figurine notation. */
    formatMove: san => figurine(san),
    formatLine: line => figurineLine(line),
    renderMini(drill, container, ctx) { return renderMini(game, drill, container, ctx); },
    renderMotifExample(example, container, ctx) { return renderMotifExample(game, example, container, ctx); },
    describeMotifExample(example) { return game.deps ? describeMotifExample(game.deps.Chess, example) : null; },
    /** play_line + legal_moves for the lesson coach (needs init). */
    coachTools() { return game.deps ? chessCoachTools(game.deps.Chess) : []; },
    /** Play the computer: the board, clocks and moves of one game (play.js); rating and saving live in the shell. */
    renderPlay(container, ctx) { return renderPlay(game, container, ctx); },
    cpu: cpuLogic,
    /** Opening practice: pickLine, bookStep, createBook, practiceAttempt (pure; book.js). */
    book: bookLogic,
    /** Board help (threat rings, safe/risky capture rings) on every board that takes part; see board.js. */
    setBoardHelp,
    boardHelpOn,
    boardCss,
    installCss,
  };
  game.tools = [reviewTool(game)];
  return game;
}
