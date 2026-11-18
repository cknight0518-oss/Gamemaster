// Chess game module. `createChessGame(content)` builds the game object the shell registers.
//   content = {puzzles, endgames, intent, openings, repertoire, lessonCards, motifs?}  (the JSON files, as written;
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
import { ensureHosts } from './board.js';

export { boardCss, installCss } from './css.js';
export { boardTexture } from './texture.js';
export * as logic from './logic.js';
export * as drills from './drills.js';
export { playLine, legalMoves, chessCoachTools, describeMotifExample, motifShowPlan } from './lesson.js';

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
  const byId = new Map(drills.map(d => [d.id, d]));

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
    /** content/motif_lessons.json ({routine, motifs}) or null when the page has none. */
    motifLessons: normalizeMotifs(content && content.motifs),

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
    renderMini(drill, container, ctx) { return renderMini(game, drill, container, ctx); },
    renderMotifExample(example, container, ctx) { return renderMotifExample(game, example, container, ctx); },
    describeMotifExample(example) { return game.deps ? describeMotifExample(game.deps.Chess, example) : null; },
    /** play_line + legal_moves for the lesson coach (needs init). */
    coachTools() { return game.deps ? chessCoachTools(game.deps.Chess) : []; },
    boardCss,
    installCss,
  };
  game.tools = [reviewTool(game)];
  return game;
}
