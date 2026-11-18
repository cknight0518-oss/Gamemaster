// Browser harness entry: bundles the chess module with the real libraries from node_modules (the shell loads them
// from the CDN instead) and exposes everything on window.GM for the Playwright smoke test.
import { Chess } from 'chess.js';
import { Chessboard, COLOR, INPUT_EVENT_TYPE } from 'cm-chessboard/src/Chessboard.js';
import { Markers, MARKER_TYPE } from 'cm-chessboard/src/extensions/markers/Markers.js';
import { PromotionDialog, PROMOTION_DIALOG_RESULT_TYPE } from 'cm-chessboard/src/extensions/promotion-dialog/PromotionDialog.js';
import staunty from 'cm-chessboard/assets/pieces/staunty.svg';
import { createChessGame } from '../../../src/chess/index.js';
import puzzles from '../../../content/gamemaster_puzzles.json';
import endgames from '../../../content/endgames.json';
import intent from '../../../content/intent_questions.json';
import openings from '../../../content/openings_table.json';
import repertoire from '../../../content/repertoire.json';
import lessonCards from '../../../content/lesson_cards.json';

const spriteHost = document.createElement('div');
spriteHost.id = 'cm-chessboard-sprite';
spriteHost.setAttribute('aria-hidden', 'true');
spriteHost.style.cssText = 'position:absolute;transform:scale(0)';
spriteHost.innerHTML = staunty;
document.body.appendChild(spriteHost);

const game = createChessGame({ puzzles, endgames, intent, openings, repertoire, lessonCards });
const deps = { Chess, Chessboard, COLOR, INPUT_EVENT_TYPE, Markers, MARKER_TYPE, PromotionDialog, PROMOTION_DIALOG_RESULT_TYPE, spriteHost };
window.GM = { game, deps, Chess, content: { puzzles, endgames, intent, openings, repertoire, lessonCards } };
window.GM.ready = game.init(deps).then(() => true);
