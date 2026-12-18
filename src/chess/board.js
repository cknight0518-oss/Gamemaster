// GmBoard: a thin wrapper around cm-chessboard 8.15.7 that gives the drills what they need:
//  - flat park squares in a floating frame, touch-action:none (no page scroll/zoom while touching the board)
//  - tap-to-move (default) and drag, legal-move dots, promotion dialog
//  - illegal drops / off-board drops / drops on the start square just snap back and are never reported as answers
//  - flash / last-move / hint / "answer" markers that clean up after themselves
// The libraries come in through `deps` (loaded by dynamic import in the UI layer); nothing here imports a CDN.

import { installCss } from './css.js';
import { MARKERS_SVG } from './markers-sprite.js';
import { h, Timers, prefersReducedMotion } from './dom.js';
import { threatenedSquares, captureVerdicts } from './boardhelp.js';

// Board help (Settings, and the eye button on drill screens) is one switch for every live board. A board takes part
// when it was built with opts.help !== false and has move input on: threats are shown for the side it lets the user move.
const HELP = { on: false };
const LIVE = new Set();
/** Turn board help on or off everywhere; live boards redraw at once. */
export function setBoardHelp(on) {
  HELP.on = !!on;
  for (const b of LIVE) b._drawHelp();
}
export function boardHelpOn() { return HELP.on; }

/** Make sure the two sprite hosts exist before any board is built, so cm-chessboard never tries an XHR. */
export function ensureHosts(deps) {
  if (typeof document === 'undefined') return;
  let sprite = (deps && deps.spriteHost) || document.getElementById('cm-chessboard-sprite');
  if (!sprite) {
    sprite = document.createElement('div');
    sprite.id = 'cm-chessboard-sprite';
    sprite.setAttribute('aria-hidden', 'true');
    sprite.style.cssText = 'position:absolute;transform:scale(0)';
    document.body.appendChild(sprite);
  }
  if (!document.getElementById('cm-chessboard-markers')) {
    const mk = document.createElement('div');
    mk.id = 'cm-chessboard-markers';
    mk.setAttribute('aria-hidden', 'true');
    mk.style.cssText = 'position:absolute;transform:scale(0)';
    mk.innerHTML = MARKERS_SVG;
    document.body.appendChild(mk);
  }
  // the hatching for dark squares (a printed diagram): CSS fill can't take a gradient, so it's an SVG pattern that every
  // board's squares reference with fill:url(#gm-hatch). Its colours come from the board CSS, so it follows the theme.
  if (!document.getElementById('gm-board-defs')) {
    const defs = document.createElement('div');
    defs.id = 'gm-board-defs';
    defs.setAttribute('aria-hidden', 'true');
    defs.style.cssText = 'position:absolute;width:0;height:0;overflow:hidden';
    defs.innerHTML = '<svg width="0" height="0" focusable="false"><defs><pattern id="gm-hatch" patternUnits="userSpaceOnUse" width="4" height="4" patternTransform="rotate(45)">'
      + '<rect class="gm-hatch-bg" width="4" height="4"/><rect class="gm-hatch-ln" width="1" height="4"/></pattern></defs></svg>';
    document.body.appendChild(defs);
  }
}

/**
 * Draw the printed-diagram cut-away into the piece sprite: under each piece, a copy of its shapes stroked wide in
 * var(--halo) (the dark square's ground colour, so hatching never runs into a piece), and for black pieces a narrower
 * copy in var(--pieceEdge) (the dark board's light outline; transparent on the light board).
 * This used to be stacked CSS drop-shadow filters on every piece, which made the browser re-rasterise each filtered
 * piece on every animation frame: about 8x the raster work, and visibly choppy piece moves on phones.
 * Call it after the sprite's SVG is put in `root`. Safe to call again: pieces that have a halo are skipped.
 */
export function addPieceHalos(root, haloWidth = 6.5, edgeWidth = 3.6) {
  if (!root || !root.querySelectorAll) return;
  const layer = (piece, cls, color, width) => {
    const g = piece.ownerDocument.createElementNS('http://www.w3.org/2000/svg', 'g');
    g.setAttribute('class', cls);
    g.setAttribute('aria-hidden', 'true');
    for (const ch of [...piece.childNodes]) if (ch.nodeType === 1 && !ch.classList.contains('gm-halo') && !ch.classList.contains('gm-edge')) g.appendChild(ch.cloneNode(true));
    for (const el of g.querySelectorAll('path,rect,circle,ellipse,polygon,polyline,line')) {
      el.removeAttribute('id');
      el.setAttribute('style', `fill:${color};stroke:${color};stroke-width:${width}px;stroke-linejoin:round;stroke-linecap:round;opacity:1;fill-opacity:1;stroke-opacity:1`);
    }
    for (const el of g.querySelectorAll('[id]')) el.removeAttribute('id');
    return g;
  };
  for (const piece of root.querySelectorAll('g[id]')) {
    if (!/^[wb][kqrbnp]$/.test(piece.id) || piece.querySelector(':scope > .gm-halo')) continue;
    const halo = layer(piece, 'gm-halo', 'var(--halo,#FFFFFF)', haloWidth);
    if (piece.id[0] === 'b') piece.insertBefore(layer(piece, 'gm-edge', 'var(--pieceEdge,transparent)', edgeWidth), piece.firstChild);
    piece.insertBefore(halo, piece.firstChild);
  }
}

const EMPTY_FEN = '8/8/8/8/8/8/8/8 w - - 0 1';

export class GmBoard {
  /**
   * @param deps  {Chessboard, COLOR, INPUT_EVENT_TYPE, Markers, MARKER_TYPE, PromotionDialog, PROMOTION_DIALOG_RESULT_TYPE, spriteHost}
   * @param host  element to put the board in
   * @param opts  {fen, orientation:'white'|'black', theme, calm, mini, interactive, animationMs, coordinates}
   */
  constructor(deps, host, opts = {}) {
    this.deps = deps;
    this.opts = opts;
    this.dead = false;
    this.timers = new Timers();
    this.theme = opts.theme === 'dark' ? 'dark' : 'light';
    this.accepting = false;
    this.promoOpen = false;
    this.inputOn = false;
    this.fenNow = opts.fen || EMPTY_FEN;

    installCss(this.theme);
    ensureHosts(deps);

    const { Chessboard, COLOR, Markers, MARKER_TYPE, PromotionDialog } = deps;
    this.COLOR = COLOR;
    this.markerTypes = {
      last: { class: 'gm-m-last', slice: 'markerSquare' },
      good: { class: 'gm-m-good', slice: 'markerSquare' },
      bad: { class: 'gm-m-bad', slice: 'markerSquare' },
      answer: { class: 'gm-m-answer', slice: 'markerSquare' },
      hint: { class: 'gm-m-hint', slice: 'markerCircle' },
      miss: { class: 'gm-m-miss', slice: 'markerSquare' },
      book: { class: 'gm-m-book', slice: 'markerInset' },
      bookRing: { class: 'gm-m-book-ring', slice: 'markerInsetRing' },
      threat: { class: 'gm-m-threat', slice: 'markerCircle' },
      capSafe: { class: 'gm-m-cap-safe', slice: 'markerCircle' },
      capRisky: { class: 'gm-m-cap-risky', slice: 'markerCircle' },
    };
    this.helpAllowed = opts.help !== false;
    this.helpColor = null;

    this.el = h('div', { class: 'gm-board' });
    this.wrap = h('div', { class: 'gm-board-wrap' + (opts.mini ? ' gm-mini' : ' lift') + (opts.calm ? ' gm-calm' : '') }, this.el);
    host.appendChild(this.wrap);

    const extensions = [{ class: Markers, props: { autoMarkers: opts.interactive ? MARKER_TYPE.frame : null } }];
    if (opts.interactive) extensions.push({ class: PromotionDialog });
    const animationMs = opts.animationMs != null ? opts.animationMs : 260;

    this.board = new Chessboard(this.el, {
      position: this.fenNow,
      orientation: opts.orientation === 'black' ? COLOR.black : COLOR.white,
      assetsCache: true,
      style: {
        cssClass: 'gm',
        showCoordinates: opts.coordinates !== false,
        borderType: 'none',
        pieces: { file: opts.pieceFile || 'pieces/staunty.svg' },
        animationDuration: prefersReducedMotion() ? 0 : animationMs,
      },
      extensions,
    });
    this._skin();
    LIVE.add(this);
  }

  _skin() {
    const svg = this.board.view && this.board.view.svg;
    if (!svg) return;
    svg.style.touchAction = 'none';
    this.el.style.touchAction = 'none';
    this.wrap.style.touchAction = 'none';
  }

  setTheme(theme) {
    if (this.dead) return;
    this.theme = theme === 'dark' ? 'dark' : 'light';
    installCss(this.theme);
    this._skin();
  }

  get orientation() { return this.board.getOrientation() === this.COLOR.black ? 'black' : 'white'; }

  setPosition(fen, animated = true) {
    if (this.dead) return Promise.resolve();
    this.fenNow = fen;
    this._drawHelp();
    try { return this.board.setPosition(fen, animated).catch(() => {}); } catch (e) { return Promise.resolve(); }
  }

  // ---- board help ----

  /** Whether this board shows help right now. */
  get helping() { return HELP.on && this.helpAllowed && !!this.helpColor && !this.dead; }
  /** Allow or forbid help on this one board (e.g. Rush). */
  setHelpAllowed(on) { this.helpAllowed = !!on; this._drawHelp(); }
  _drawHelp() {
    if (this.dead) return;
    this._remove('threat');
    if (!this.helping) { this._clearCaps(); return; }
    const Chess = this.deps && this.deps.Chess;
    if (!Chess) return;
    for (const sq of threatenedSquares(Chess, this.fenNow, this.helpColor)) this._add('threat', sq);
  }
  _clearCaps() { this._remove('capSafe'); this._remove('capRisky'); }
  _showCaps(moves) {
    this._clearCaps();
    if (!this.helping || !this.deps.Chess) return;
    for (const v of captureVerdicts(this.deps.Chess, this.fenNow, moves)) this._add(v.safe ? 'capSafe' : 'capRisky', v.to);
  }

  setOrientation(color, animated = true) {
    if (this.dead) return Promise.resolve();
    try { return this.board.setOrientation(color === 'black' ? this.COLOR.black : this.COLOR.white, animated) || Promise.resolve(); } catch (e) { return Promise.resolve(); }
  }

  flip() { return this.setOrientation(this.orientation === 'white' ? 'black' : 'white', true); }

  // ---- markers ----

  _add(kind, sq) { if (!this.dead && sq) try { this.board.addMarker(this.markerTypes[kind], sq); } catch (e) { /* ignore */ } }
  _remove(kind, sq) { if (!this.dead) try { this.board.removeMarkers(this.markerTypes[kind], sq); } catch (e) { /* ignore */ } }

  /** Short green/red flash on squares; removes itself. */
  flash(squares, kind /* 'good' | 'bad' */, ms = 950) {
    if (this.dead) return;
    const list = [...new Set(squares.filter(Boolean))];
    for (const s of list) { this._remove(kind, s); this._add(kind, s); }
    this.timers.later(() => list.forEach(s => this._remove(kind, s)), ms);
  }

  showLast(from, to) { this.clearLast(); this._add('last', from); this._add('last', to); }
  clearLast() { this._remove('last'); }
  mark(kind, squares) { squares.forEach(s => this._add(kind, s)); }
  clearMarks(kind) { this._remove(kind); }
  showHint(square) { this.clearHint(); this._add('hint', square); }
  clearHint() { this._remove('hint'); }
  /** After a miss: the played move's squares tinted red, the book move's square outlined in chalk. Stays until cleared. */
  showMiss(from, to, bookSquare) { this.clearMiss(); this._add('miss', from); this._add('miss', to); this._add('bookRing', bookSquare); this._add('book', bookSquare); }
  clearMiss() { this._remove('miss'); this._remove('book'); this._remove('bookRing'); }
  clearAllMarks() { if (!this.dead) try { this.board.removeMarkers(); } catch (e) { /* ignore */ } }

  // ---- move input ----

  /**
   * Turn on tap/drag input for one colour.
   * @param color     'w' | 'b'
   * @param getMoves  () => chess.js verbose moves for the position on the board
   * @param onMove    (uci) => void, called once per legal move the user completes (promotion piece included)
   */
  enableInput({ color, getMoves, onMove }) {
    if (this.dead) return;
    this.getMoves = getMoves;
    this.onMove = onMove;
    this.helpColor = color === 'b' ? 'b' : 'w';
    this._drawHelp();
    if (this.inputOn) { try { this.board.disableMoveInput(); } catch (e) { /* ignore */ } }
    this.board.enableMoveInput(ev => this._handle(ev), color === 'b' ? this.COLOR.black : this.COLOR.white);
    this.inputOn = true;
  }

  /** While false, the board ignores touches (opponent's turn, animation, verdict shown). */
  setAccepting(on) {
    this.accepting = !!on;
    if (!on) this._clearDots();
  }

  _clearDots() { if (!this.dead) try { this.board.removeLegalMovesMarkers(); } catch (e) { /* ignore */ } this._clearCaps(); }

  _handle(ev) {
    const T = this.deps.INPUT_EVENT_TYPE;
    if (this.dead) return false;
    switch (ev.type) {
      case T.moveInputStarted: {
        if (!this.accepting || this.promoOpen) return false;
        const moves = this.getMoves().filter(m => m.from === ev.squareFrom);
        if (!moves.length) return false;            // a stuck piece: nothing to do, not an answer
        this.clearHint();
        this._clearDots();
        try { this.board.addLegalMovesMarkers(moves); } catch (e) { /* ignore */ }
        this._showCaps(moves);
        return true;
      }
      case T.validateMoveInput: {
        this._clearDots();
        if (!this.accepting || this.promoOpen) return false;
        const cands = this.getMoves().filter(m => m.from === ev.squareFrom && m.to === ev.squareTo);
        if (!cands.length) return false;            // illegal drop or tap: snap back, never an answer
        if (cands.some(m => m.promotion)) {
          this.promoOpen = true;
          const color = cands[0].color === 'b' ? this.COLOR.black : this.COLOR.white;
          const R = this.deps.PROMOTION_DIALOG_RESULT_TYPE;
          const from = ev.squareFrom, to = ev.squareTo;
          try {
            this.board.showPromotionDialog(to, color, res => {
              this.promoOpen = false;
              if (this.dead) return;
              if (res && res.type === R.pieceSelected) this._emit(from + to + res.piece.charAt(1));
              else this.setPosition(this.fenNow, true);        // cancelled: put the pawn back
            });
          } catch (e) { this.promoOpen = false; return false; }
          return true;
        }
        const uci = ev.squareFrom + ev.squareTo;
        // run after cm-chessboard has started moving the piece, so the board is in a settled state
        this.timers.later(() => this._emit(uci), 0);
        return true;
      }
      case T.moveInputCanceled:
      case T.moveInputFinished:
        this._clearDots();
        return undefined;
      default:
        return undefined;
    }
  }

  _emit(uci) {
    if (this.dead || !this.accepting) { this.setPosition(this.fenNow, true); return; }
    try { this.onMove && this.onMove(uci); } catch (e) { if (typeof console !== 'undefined') console.error(e); }
  }

  destroy() {
    if (this.dead) return;
    this.dead = true;
    LIVE.delete(this);
    this.accepting = false;
    this.timers.destroy();
    try { this.board.destroy(); } catch (e) { /* ignore */ }
    if (this.wrap && this.wrap.parentNode) this.wrap.parentNode.removeChild(this.wrap);
  }
}
