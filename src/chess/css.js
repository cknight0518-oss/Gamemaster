// All CSS the chess module needs: the Study book board (hatched dark squares, a printed frame), the two cm-chessboard extensions we use
// (Markers, PromotionDialog), and the components rendered inside a drill (answer buttons, feedback card, lesson, game
// review).
// The shell's own chessboard.css may also be present; nothing here depends on it.

const FONT = '"PT Serif",Georgia,"Times New Roman",serif';
const FIG = '"PT Serif","Noto Sans Symbols 2","Segoe UI Symbol",serif';

// Every colour is a reference to the shell's CSS variables (src/ui/styles.css), so a theme change needs no CSS rebuild
// and a second game reads the same tokens. The fallbacks are the light Study book values, for pages without the shell
// CSS (the chess browser harness). tests/chess/css_tokens.test.mjs checks every variable here is defined in styles.css.
const v = (name, fallback) => `var(--${name},${fallback})`;
export const VARS = {
  bg: v('page', '#EEF0EC'), surface: v('leaf', '#FFFFFF'), frame: v('leaf', '#FFFFFF'), line: v('rule', '#C9CDD1'),
  ink: v('ink', '#1A1A1A'), ink2: v('ink2', '#3A3F44'), muted: v('muted', '#5E646A'),
  accent: v('ink', '#1A1A1A'), accentInk: v('ink', '#1A1A1A'), pillBg: v('page', '#EEF0EC'), track: v('rule', '#C9CDD1'),
  good: v('good', '#1F6B3B'), goodInk: v('leaf', '#FFFFFF'), goodLine: v('rule', '#C9CDD1'),
  bad: v('answer', '#C8102E'), badLine: v('answer', '#C8102E'), btnBg: v('answer', '#C8102E'), btnInk: v('answerInk', '#FFFFFF'),
  chalk: v('ink', '#1A1A1A'), warn: v('warn', '#A8650A'), hint: v('answer', '#C8102E'), lastMove: v('mark', '#1A1A1A'),
  goodFlash: v('good', '#1F6B3B'), badFlash: v('answer', '#C8102E'),
  sqLight: v('sqLight', '#FFFFFF'), sqDark: v('sqDark', '#FFFFFF'), hatch: v('hatch', '#1A1A1A'), halo: v('halo', '#FFFFFF'),
  pieceEdge: v('pieceEdge', 'transparent'), boardEdge: v('boardEdge', '#1A1A1A'), coordOnLight: v('coord', '#5E646A'), coordOnDark: v('coord', '#5E646A'),
  shadowBoard: 'none', shadowMini: 'none', shadowSoft: 'none', shadowCard: 'none',
};

/** The chess CSS. `theme` is accepted for old callers and ignored: the colours follow the page's CSS variables. */
export function boardCss(theme) { // eslint-disable-line no-unused-vars
  const t = VARS;
  return `
/* ===== Gamemaster chess: board ===== */
.gm-chess{box-sizing:border-box;width:100%;color:${t.ink};font-family:${FONT};-webkit-tap-highlight-color:transparent}
.gm-chess *,.gm-chess *::before,.gm-chess *::after{box-sizing:border-box}
.gm-board-wrap,.gm-board{box-sizing:border-box}
.gm-board-wrap{position:relative;width:100%;max-width:640px;margin:0 auto;padding:0;border-radius:0;background:${t.sqLight};
  border:2px solid ${t.boardEdge};box-shadow:none;
  touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.gm-board-wrap.gm-mini{padding:0;border-radius:0;border-width:1.5px;box-shadow:none}
.gm-board{width:100%;line-height:0;touch-action:none}
.gm-board svg.cm-chessboard{display:block;touch-action:none;border-radius:0;overflow:hidden}
.gm-mini .gm-board svg.cm-chessboard{border-radius:0}
.cm-chessboard.gm .board .square.white{fill:${t.sqLight}}
.cm-chessboard.gm .board .square.black{fill:url(#gm-hatch)}
#gm-hatch .gm-hatch-bg{fill:${t.sqDark}}
#gm-hatch .gm-hatch-ln{fill:${t.hatch}}
.cm-chessboard.gm .board .border,.cm-chessboard.gm .board .border-inner{fill:rgba(0,0,0,0);stroke:none}
.cm-chessboard .board.input-enabled .square{cursor:pointer}
.cm-chessboard .coordinates,.cm-chessboard .markers-layer,.cm-chessboard .pieces-layer,.cm-chessboard .markers-top-layer{pointer-events:none}
.cm-chessboard.gm .coordinates{pointer-events:none;-webkit-user-select:none;user-select:none}
.cm-chessboard.gm .coordinates .coordinate{font-family:${FONT};font-style:italic;font-weight:400;cursor:default}
.cm-chessboard.gm .coordinates .coordinate.black{fill:${t.coordOnDark}}
.cm-chessboard.gm .coordinates .coordinate.white{fill:${t.coordOnLight}}
/* white pieces get a faint dark edge so they read on the pale squares (brief: white pieces easy to see) */
/* printed-diagram cut-away: a halo in the dark square's ground colour, so hatching never runs into a piece */
.cm-chessboard.gm .pieces g[data-piece]{filter:drop-shadow(0 0 1px ${t.halo}) drop-shadow(0 0 1px ${t.halo}) drop-shadow(0 0 1.5px ${t.halo}) drop-shadow(0 0 1.5px ${t.halo})}
/* dark board: black pieces get a crisp 1px light-grey outline (four unblurred shadows), then the same cut-away */
:root[data-theme=dark] .cm-chessboard.gm .pieces g[data-piece^="b"],:root[data-theme=dark] .cm-chessboard-draggable-piece[data-piece^="b"]{filter:drop-shadow(1px 0 0 ${t.pieceEdge}) drop-shadow(-1px 0 0 ${t.pieceEdge}) drop-shadow(0 1px 0 ${t.pieceEdge}) drop-shadow(0 -1px 0 ${t.pieceEdge}) drop-shadow(0 0 1px ${t.halo}) drop-shadow(0 0 1.5px ${t.halo})}
.cm-chessboard-draggable-piece{z-index:30;touch-action:none}
.cm-chessboard-accessibility.visually-hidden{width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}

/* ===== Markers extension (own colours) ===== */
.cm-chessboard .markers{pointer-events:none}
/* print marks: outlines and dots in ink, the answer red only for misses and hints */
.cm-chessboard .markers .marker.marker-frame{stroke:${t.ink};stroke-width:2.6px;opacity:.9}
.cm-chessboard .markers .marker.marker-dot{fill:${t.ink};opacity:.4}
.cm-chessboard .markers .marker.marker-bevel{fill:${t.ink};opacity:.3}
.cm-chessboard .markers .marker.gm-m-last{fill:${t.lastMove};opacity:.14}
.cm-chessboard .markers .marker.gm-m-good{fill:${t.goodFlash};opacity:.0;animation:gm-flash .95s ease-out forwards}
.cm-chessboard .markers .marker.gm-m-bad{fill:${t.badFlash};opacity:.0;animation:gm-flash .95s ease-out forwards}
.cm-chessboard .markers .marker.gm-m-answer{fill:none;stroke:${t.goodFlash};stroke-width:5px;opacity:1}
.cm-chessboard .markers .marker.gm-m-miss{fill:none;stroke:${t.badFlash};stroke-width:5px;stroke-dasharray:7 4;opacity:1}
.cm-chessboard .markers .marker.gm-m-book{fill:none;stroke:${t.chalk};stroke-width:3px}
.cm-chessboard .markers .marker.gm-m-book-ring{fill:none;stroke:${t.ink};stroke-opacity:.35;stroke-width:2px}
.cm-chessboard .markers .marker.gm-m-threat{fill:none;stroke:${t.badFlash};stroke-width:3.4px;stroke-dasharray:5 3;opacity:.95}
.cm-chessboard .markers .marker.gm-m-cap-safe{fill:none;stroke:${t.goodFlash};stroke-width:4px;opacity:.95}
.cm-chessboard .markers .marker.gm-m-cap-risky{fill:none;stroke:${t.warn};stroke-width:4px;opacity:.95}
.cm-chessboard .markers .marker.gm-m-hint{stroke:${t.hint};stroke-width:3.4px;opacity:.95;animation:gm-pulse 1.1s ease-in-out infinite alternate}
.gm-calm .cm-chessboard .markers .marker.gm-m-good,.gm-calm .cm-chessboard .markers .marker.gm-m-bad{--gm-flash-peak:.4}
@keyframes gm-flash{0%{opacity:var(--gm-flash-peak,.8)}55%{opacity:calc(var(--gm-flash-peak,.8) * .75)}100%{opacity:0}}
@keyframes gm-pulse{from{opacity:.45}to{opacity:1}}

/* ===== PromotionDialog extension ===== */
svg.cm-chessboard .promotion-dialog-group rect,svg.cm-chessboard .promotion-dialog-group g[data-piece]{animation:gm-fade-in .2s ease-in}
svg.cm-chessboard .promotion-dialog-group .promotion-dialog{fill:${t.surface};fill-opacity:.96;stroke:${t.line};stroke-width:1px}
svg.cm-chessboard .promotion-dialog-group .promotion-dialog-button-group{outline:none}
svg.cm-chessboard .promotion-dialog-group .promotion-dialog-button-group:focus .promotion-dialog-button{stroke:${t.accent};stroke-width:2px}
svg.cm-chessboard .promotion-dialog-group .promotion-dialog-button{fill:rgba(0,0,0,0);cursor:pointer;outline:none}
svg.cm-chessboard .promotion-dialog-group .promotion-dialog-button:hover{fill:rgba(31,107,59,.18)}
svg.cm-chessboard .promotion-dialog-group .piece{pointer-events:none}
@keyframes gm-fade-in{0%{opacity:0}100%{opacity:1}}

/* ===== drill components ===== */
.gm-statusline{margin:10px 2px 0;min-height:20px;font-size:14px;line-height:1.4;color:${t.muted}}
.gm-moves{margin:10px 2px 0;font-family:${FIG};font-size:15px;line-height:1.55;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.01em;color:${t.ink};word-spacing:.1em}
.gm-moves .gm-last{color:${t.accentInk}}
.gm-ask{margin-top:14px}
.gm-ask-title{margin:0 2px 8px;font-size:15px;font-weight:700;color:${t.ink}}
.gm-opts{display:grid;gap:8px;grid-template-columns:1fr}
.gm-opts.gm-two{grid-template-columns:1fr 1fr}
.gm-opt{appearance:none;-webkit-appearance:none;min-height:48px;padding:10px 14px;text-align:left;font:600 15px/1.3 ${FONT};
  color:${t.ink};background:${t.surface};border:1.5px solid transparent;border-radius:4px;box-shadow:${t.shadowSoft};cursor:pointer;touch-action:manipulation}
.gm-opt:hover:not(:disabled){border-color:${t.accent}}
.gm-opt:focus-visible,.gm-btn:focus-visible,.gm-mv:focus-visible,.gm-chess textarea:focus-visible,.gm-chess input:focus-visible{outline:3px solid ${t.chalk};outline-offset:2px}
.gm-opt:disabled{cursor:default}
.gm-opt.sel{border-color:${t.accent};background:${t.pillBg}}
.gm-opt.good{background:${t.good};border-color:${t.good};color:${t.goodInk}}
.gm-opt.bad{background:${t.badLine};border-color:${t.bad};color:${t.bad}}
.gm-opt.dim{opacity:.55}
.gm-opt.filed{border-style:dashed;border-color:${t.accent}}
.gm-opt.sel.filed{border-style:solid}
.gm-opt-tag{display:inline-block;margin-left:8px;padding:1px 7px;border-radius:4px;border:1px solid ${t.accent};font-size:11px;font-weight:600;letter-spacing:.02em;color:${t.accentInk};vertical-align:1px}
.gm-ask-note{font-weight:500;font-size:13px;color:${t.muted}}
.gm-opt .gm-key{display:inline-block;min-width:1.4em;margin-right:6px;opacity:.6;font-weight:700}
.gm-explain{margin-top:14px;padding:14px 16px;border-radius:4px;background:${t.surface};border:0;box-shadow:${t.shadowCard};font-family:${FIG}}
.gm-explain h4{margin:0 0 6px;font:800 20px/1.2 ${FONT};font-stretch:112%;color:${t.ink}}
.gm-explain.good h4{color:${t.good}}
.gm-explain.bad h4{color:${t.bad}}
.gm-explain p{margin:0 0 6px;font-size:15px;line-height:1.5}
.gm-explain p:last-child{margin-bottom:0}
.gm-fine{margin-top:8px;font-size:12px;line-height:1.45;color:${t.muted}}
.gm-chess .gm-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);border:0}

/* ===== buttons, lesson, review ===== */
.gm-play .gm-player{display:flex;align-items:center;justify-content:space-between;gap:10px;margin:6px 2px;min-height:36px;font-weight:700;font-size:15px}
.gm-play .gm-clock{font:700 18px/1 ${FONT};font-variant-numeric:tabular-nums;padding:6px 10px;border-radius:4px;background:${t.pillBg};color:${t.ink};min-width:72px;text-align:center}
.gm-play .gm-clock.run{background:${t.ink};color:${t.surface}}
.gm-play .gm-clock.low.run{background:${t.bad};color:#fff}
.gm-play-moves{margin:8px 2px 0;font:500 14px/1.5 ${FIG};color:${t.ink2};white-space:nowrap;overflow-x:auto;min-height:22px}
.gm-play-end:empty{display:none}
.gm-bookflag{margin:10px 0 0;padding:10px 12px;border-radius:4px;border:1px solid ${t.line};background:${t.surface};display:flex;flex-wrap:wrap;align-items:center;gap:10px;font-size:15px;line-height:1.4}
.gm-bookflag[hidden]{display:none}
.gm-bookflag-btns{display:flex;gap:8px;margin-left:auto}
.gm-ctrls{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
.gm-btn{appearance:none;-webkit-appearance:none;min-height:44px;min-width:44px;padding:8px 16px;font:600 15px/1.2 ${FONT};
  color:${t.ink};background:${t.surface};border:0;border-radius:4px;box-shadow:${t.shadowSoft};cursor:pointer;touch-action:manipulation}
.gm-btn:hover:not(:disabled){color:${t.accentInk}}
.gm-btn:disabled{opacity:.45;cursor:default}
.gm-btn.primary{background:${t.btnBg};color:${t.btnInk};font-weight:800}
.gm-btn.primary:hover:not(:disabled){color:${t.btnInk}}
.gm-lesson .gm-lesson-title{margin:0 0 10px;font:800 24px/1.15 ${FONT};font-stretch:125%;letter-spacing:-.4px}
.gm-lesson p{margin:0 0 .85em;font-size:16px;line-height:1.6}
.gm-lesson .gm-caption{margin:10px 2px 0;font-size:14px;line-height:1.5;color:${t.muted}}
.gm-lesson .gm-step{align-self:center;font-size:13px;color:${t.muted};margin-left:4px}
.gm-optest-line{display:flex;flex-direction:column;gap:2px;margin:0 0 10px;font-size:17px}
.gm-optest-line .eyebrow{font-size:12px;font-weight:600;color:${t.muted}}
.gm-optest-board{max-width:520px;margin:0 auto;touch-action:none}
.gm-optest-say{margin:12px 2px 0;min-height:44px;font-size:15px;line-height:1.5}
.gm-optest-end{margin-top:12px;padding-top:10px;border-top:1px solid ${t.line}}
.gm-optest-end h3{margin:0 0 6px;font:800 18px/1.2 ${FONT}}
.gm-optest-end ul{margin:0;padding-left:20px}
.gm-review textarea{display:block;width:100%;min-height:150px;padding:12px;font:14px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  color:${t.ink};background:${t.surface};border:1.5px solid ${t.line};border-radius:4px;resize:vertical}
.gm-review input[type=text]{display:block;width:100%;min-height:44px;padding:8px 12px;font:15px ${FONT};color:${t.ink};background:${t.surface};border:1.5px solid ${t.line};border-radius:4px}
.gm-review .gm-hint{margin:6px 2px 0;font-size:13px;color:${t.muted}}
.gm-review .gm-err{margin:10px 0 0;padding:10px 14px;border-radius:4px;background:${t.surface};border:1.5px solid ${t.badLine};color:${t.bad};font-size:14px;line-height:1.45}
.gm-review .gm-note{margin:10px 0 0;font-size:13px;color:${t.muted}}
.gm-review .gm-game-head{margin:0 0 10px;font:800 20px/1.2 ${FONT};font-stretch:112%}
.gm-review .gm-game-meta{margin:0 0 12px;font-size:13px;color:${t.muted}}
.gm-movelist{display:flex;flex-wrap:wrap;gap:4px 2px;margin:12px 0;max-height:220px;overflow:auto;padding:2px}
.gm-movelist .gm-num{align-self:center;padding:0 2px 0 6px;font-size:13px;color:${t.muted};font-variant-numeric:tabular-nums}
.gm-mv{appearance:none;-webkit-appearance:none;min-height:36px;padding:4px 9px;font:600 14px/1 ${FONT};color:${t.ink};background:transparent;border:1.5px solid transparent;border-radius:4px;cursor:pointer}
.gm-mv:hover{background:${t.pillBg}}
.gm-mv.cur{background:${t.btnBg};color:${t.btnInk}}
.gm-mv.marked{box-shadow:inset 0 -3px 0 ${t.hint}}
.gm-comment{margin:8px 2px;padding:8px 12px;border-left:3px solid ${t.line};font-size:14px;line-height:1.5;color:${t.muted};font-style:italic}
.gm-marks{list-style:none;margin:10px 0;padding:0}
.gm-marks li{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;margin-bottom:8px;border:0;border-radius:4px;background:${t.surface};box-shadow:${t.shadowSoft};font-size:14px;line-height:1.45}
.gm-marks li .gm-mk-text{flex:1;min-width:0;word-break:break-word}
.gm-marks li .gm-mk-move{font-weight:700}
.gm-marks li button{flex:none}

@media (prefers-reduced-motion:reduce){
  .cm-chessboard .markers .marker.gm-m-hint{animation:none}
  .cm-chessboard .markers .marker.gm-m-good,.cm-chessboard .markers .marker.gm-m-bad{animation:none;opacity:.5}
  svg.cm-chessboard .promotion-dialog-group rect,svg.cm-chessboard .promotion-dialog-group g[data-piece]{animation:none}
}
`;
}

let styleEl = null;

/** Insert the single <style id="gm-chess-css"> once. Safe to call on every render; `theme` is ignored (CSS variables). */
export function installCss(theme) { // eslint-disable-line no-unused-vars
  if (typeof document === 'undefined') return;
  if (styleEl && styleEl.isConnected) return;
  styleEl = document.getElementById('gm-chess-css');
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = 'gm-chess-css';
    document.head.appendChild(styleEl);
  }
  styleEl.textContent = boardCss();
}
