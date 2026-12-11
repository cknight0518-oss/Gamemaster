// A non-interactive board that shows a line of moves at a given ply (the opening line page steps it with show()).
import { GmBoard } from './board.js';
import { installCss } from './css.js';
import { h } from './dom.js';
import { START_FEN } from './logic.js';

/**
 * renderLineStepper(game, container, {moves, ply, orientation, theme, calm}) -> {show(moves, ply), destroy()}.
 * show replays `moves` (SAN) up to `ply` and sets the board, animating when the ply changes by one, with the last move
 * highlighted (none at ply 0). An illegal move stops the replay at the last legal ply.
 */
export function renderLineStepper(game, container, opts = {}) {
  const deps = game.deps;
  installCss(opts.theme);
  const root = h('div', { class: 'gm-chess gm-linestep' });
  container.appendChild(root);
  const board = new GmBoard(deps, root, { fen: START_FEN, orientation: opts.orientation === 'black' ? 'black' : 'white', theme: opts.theme, calm: opts.calm, interactive: false });
  let lastPly = 0, lastKey = '';
  const show = (moves, ply) => {
    const g = new deps.Chess();
    let last = null;
    const n = Math.max(0, Math.min(ply, moves.length));
    for (let i = 0; i < n; i++) {
      try { last = g.move(moves[i]); } catch (e) { console.error('line stepper: illegal move', moves[i], 'at ply', i + 1); break; }
    }
    const key = moves.slice(0, n).join(' ');
    const animated = Math.abs(n - lastPly) === 1 && (key.startsWith(lastKey) || lastKey.startsWith(key));
    board.setPosition(g.fen(), animated);
    if (last && n > 0) board.showLast(last.from, last.to); else board.clearLast();
    lastPly = n; lastKey = key;
  };
  show(opts.moves || [], opts.ply || 0);
  return { show, destroy() { board.destroy(); root.remove(); } };
}
