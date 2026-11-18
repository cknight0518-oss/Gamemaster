// All CSS the chess module needs: the board (transparent squares over a generated wood texture), the two
// cm-chessboard extensions we use (Markers, PromotionDialog), and the components rendered inside a drill
// (answer buttons, feedback card, lesson, game review). Tokens are the Walnut Club values from BRIEF.md.
// The shell's own chessboard.css may also be present; nothing here depends on it.

export const TOKENS = {
  light: {
    bg: '#F2EDE3', surface: '#FFFDF8', line: '#DCD3C2', ink: '#1E2621', muted: '#56625B', accent: '#2F5D46', accentInk: '#2F5D46',
    pillBg: '#E2EADF', track: '#E4DCCB', good: '#2F5D46', goodInk: '#FFFFFF', goodLine: '#B9CCBE', bad: '#9B3B2E', badLine: '#E3BDB5',
    btnBg: '#2F5D46', btnInk: '#F7F1E5', frame: '#4B2F1D', hint: '#C9951F', lastMove: '#E3C066', goodFlash: '#3E9B63', badFlash: '#C4513F',
    sqLight: '#E8D5B5', sqDark: '#8A5D3B',
  },
  dark: {
    bg: '#102019', surface: '#17291F', line: '#2A4134', ink: '#EEE6D6', muted: '#A9B7AD', accent: '#CFA45A', accentInk: '#D9B26E',
    pillBg: '#2A3324', track: '#24392D', good: '#8CC09A', goodInk: '#0F1F16', goodLine: '#36584A', bad: '#E08A78', badLine: '#5A3530',
    btnBg: '#CFA45A', btnInk: '#102019', frame: '#2F1C11', hint: '#E3B455', lastMove: '#D9B26E', goodFlash: '#5DB47F', badFlash: '#D9604B',
    sqLight: '#D9BD92', sqDark: '#74492C',
  },
};

export function boardCss(theme) {
  const t = TOKENS[theme === 'dark' ? 'dark' : 'light'];
  return `
/* ===== Gamemaster chess: board ===== */
.gm-chess{box-sizing:border-box;width:100%;color:${t.ink};font-family:"DM Sans",system-ui,sans-serif;-webkit-tap-highlight-color:transparent}
.gm-chess *,.gm-chess *::before,.gm-chess *::after{box-sizing:border-box}
.gm-board-wrap,.gm-board{box-sizing:border-box}
.gm-board-wrap{position:relative;width:100%;max-width:640px;margin:0 auto;padding:6px;border-radius:10px;background:${t.frame};
  box-shadow:0 10px 26px rgba(24,14,6,.28),inset 0 0 0 1px rgba(255,255,255,.07);
  touch-action:none;-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}
.gm-board-wrap.gm-mini{padding:2px;border-radius:5px;box-shadow:0 3px 8px rgba(24,14,6,.2)}
.gm-board{width:100%;line-height:0;touch-action:none}
.gm-board svg.cm-chessboard{display:block;touch-action:none;background-repeat:no-repeat;background-size:100% 100%;border-radius:3px}
.cm-chessboard.gm .board .square.white,.cm-chessboard.gm .board .square.black{fill:rgba(0,0,0,0)}
.cm-chessboard.gm .board .border,.cm-chessboard.gm .board .border-inner{fill:rgba(0,0,0,0);stroke:none}
.cm-chessboard .board.input-enabled .square{cursor:pointer}
.cm-chessboard .coordinates,.cm-chessboard .markers-layer,.cm-chessboard .pieces-layer,.cm-chessboard .markers-top-layer{pointer-events:none}
.cm-chessboard.gm .coordinates{pointer-events:none;-webkit-user-select:none;user-select:none}
.cm-chessboard.gm .coordinates .coordinate{font-weight:700;opacity:.9;cursor:default}
.cm-chessboard.gm .coordinates .coordinate.black{fill:${t.sqLight}}
.cm-chessboard.gm .coordinates .coordinate.white{fill:${t.sqDark}}
.cm-chessboard-draggable-piece{z-index:30;touch-action:none}
.cm-chessboard-accessibility.visually-hidden{width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}

/* ===== Markers extension (own colours) ===== */
.cm-chessboard .markers{pointer-events:none}
.cm-chessboard .markers .marker.marker-frame{stroke:${t.hint};stroke-width:2.2px;opacity:.95}
.cm-chessboard .markers .marker.marker-dot{fill:#1d1008;opacity:.3}
.cm-chessboard .markers .marker.marker-bevel{fill:#1d1008;opacity:.34}
.cm-chessboard .markers .marker.gm-m-last{fill:${t.lastMove};opacity:.38}
.cm-chessboard .markers .marker.gm-m-good{fill:${t.goodFlash};opacity:.0;animation:gm-flash .95s ease-out forwards}
.cm-chessboard .markers .marker.gm-m-bad{fill:${t.badFlash};opacity:.0;animation:gm-flash .95s ease-out forwards}
.cm-chessboard .markers .marker.gm-m-answer{fill:${t.goodFlash};opacity:.55}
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
svg.cm-chessboard .promotion-dialog-group .promotion-dialog-button:hover{fill:rgba(120,90,40,.22)}
svg.cm-chessboard .promotion-dialog-group .piece{pointer-events:none}
@keyframes gm-fade-in{0%{opacity:0}100%{opacity:1}}

/* ===== drill components ===== */
.gm-statusline{margin:10px 2px 0;min-height:20px;font-size:14px;line-height:1.4;color:${t.muted}}
.gm-moves{margin:10px 2px 0;font-size:15px;line-height:1.55;font-weight:600;font-variant-numeric:tabular-nums;letter-spacing:.01em;color:${t.ink};word-spacing:.1em}
.gm-moves .gm-last{color:${t.accentInk}}
.gm-ask{margin-top:14px}
.gm-ask-title{margin:0 2px 8px;font-size:15px;font-weight:700;color:${t.ink}}
.gm-opts{display:grid;gap:8px;grid-template-columns:1fr}
.gm-opts.gm-two{grid-template-columns:1fr 1fr}
.gm-opt{appearance:none;-webkit-appearance:none;min-height:48px;padding:10px 14px;text-align:left;font:600 15px/1.3 "DM Sans",system-ui,sans-serif;
  color:${t.ink};background:${t.surface};border:1.5px solid ${t.line};border-radius:14px;cursor:pointer;touch-action:manipulation}
.gm-opt:hover:not(:disabled){border-color:${t.accent}}
.gm-opt:focus-visible,.gm-btn:focus-visible,.gm-mv:focus-visible,.gm-chess textarea:focus-visible,.gm-chess input:focus-visible{outline:3px solid ${t.accent};outline-offset:2px}
.gm-opt:disabled{cursor:default}
.gm-opt.sel{border-color:${t.accent};background:${t.pillBg}}
.gm-opt.good{background:${t.good};border-color:${t.good};color:${t.goodInk}}
.gm-opt.bad{background:${t.badLine};border-color:${t.bad};color:${t.bad}}
.gm-opt.dim{opacity:.55}
.gm-opt.filed{border-style:dashed;border-color:${t.accent}}
.gm-opt.sel.filed{border-style:solid}
.gm-opt-tag{display:inline-block;margin-left:8px;padding:1px 7px;border-radius:999px;border:1px solid ${t.accent};font-size:11px;font-weight:600;letter-spacing:.02em;color:${t.accentInk};vertical-align:1px}
.gm-ask-note{font-weight:500;font-size:13px;color:${t.muted}}
.gm-opt .gm-key{display:inline-block;min-width:1.4em;margin-right:6px;opacity:.6;font-weight:700}
.gm-explain{margin-top:14px;padding:14px 16px;border-radius:16px;background:${t.surface};border:1.5px solid ${t.line}}
.gm-explain.good{border-color:${t.goodLine}}
.gm-explain.bad{border-color:${t.badLine}}
.gm-explain h4{margin:0 0 6px;font:400 20px/1.2 "DM Serif Display",Georgia,serif;color:${t.ink}}
.gm-explain.good h4{color:${t.good}}
.gm-explain.bad h4{color:${t.bad}}
.gm-explain p{margin:0 0 6px;font-size:15px;line-height:1.5}
.gm-explain p:last-child{margin-bottom:0}
.gm-fine{margin-top:8px;font-size:12px;line-height:1.45;color:${t.muted}}
.gm-chess .gm-sr{position:absolute;width:1px;height:1px;margin:-1px;padding:0;overflow:hidden;clip:rect(0,0,0,0);border:0}

/* ===== buttons, lesson, review ===== */
.gm-ctrls{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}
.gm-btn{appearance:none;-webkit-appearance:none;min-height:44px;min-width:44px;padding:8px 16px;font:600 15px/1.2 "DM Sans",system-ui,sans-serif;
  color:${t.ink};background:${t.surface};border:1.5px solid ${t.line};border-radius:12px;cursor:pointer;touch-action:manipulation}
.gm-btn:hover:not(:disabled){border-color:${t.accent}}
.gm-btn:disabled{opacity:.45;cursor:default}
.gm-btn.primary{background:${t.btnBg};border-color:${t.btnBg};color:${t.btnInk}}
.gm-lesson .gm-lesson-title{margin:0 0 10px;font:400 24px/1.2 "DM Serif Display",Georgia,serif}
.gm-lesson p{margin:0 0 .85em;font-size:16px;line-height:1.6}
.gm-lesson .gm-caption{margin:10px 2px 0;font-size:14px;line-height:1.5;color:${t.muted}}
.gm-lesson .gm-step{align-self:center;font-size:13px;color:${t.muted};margin-left:4px}
.gm-review textarea{display:block;width:100%;min-height:150px;padding:12px;font:14px/1.45 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;
  color:${t.ink};background:${t.surface};border:1.5px solid ${t.line};border-radius:12px;resize:vertical}
.gm-review input[type=text]{display:block;width:100%;min-height:44px;padding:8px 12px;font:15px "DM Sans",system-ui,sans-serif;color:${t.ink};background:${t.surface};border:1.5px solid ${t.line};border-radius:12px}
.gm-review .gm-hint{margin:6px 2px 0;font-size:13px;color:${t.muted}}
.gm-review .gm-err{margin:10px 0 0;padding:10px 14px;border-radius:12px;background:${t.surface};border:1.5px solid ${t.badLine};color:${t.bad};font-size:14px;line-height:1.45}
.gm-review .gm-note{margin:10px 0 0;font-size:13px;color:${t.muted}}
.gm-review .gm-game-head{margin:0 0 10px;font:400 20px/1.25 "DM Serif Display",Georgia,serif}
.gm-review .gm-game-meta{margin:0 0 12px;font-size:13px;color:${t.muted}}
.gm-movelist{display:flex;flex-wrap:wrap;gap:4px 2px;margin:12px 0;max-height:220px;overflow:auto;padding:2px}
.gm-movelist .gm-num{align-self:center;padding:0 2px 0 6px;font-size:13px;color:${t.muted};font-variant-numeric:tabular-nums}
.gm-mv{appearance:none;-webkit-appearance:none;min-height:36px;padding:4px 9px;font:600 14px/1 "DM Sans",system-ui,sans-serif;color:${t.ink};background:transparent;border:1.5px solid transparent;border-radius:9px;cursor:pointer}
.gm-mv:hover{background:${t.pillBg}}
.gm-mv.cur{background:${t.btnBg};color:${t.btnInk}}
.gm-mv.marked{box-shadow:inset 0 -3px 0 ${t.hint}}
.gm-comment{margin:8px 2px;padding:8px 12px;border-left:3px solid ${t.line};font-size:14px;line-height:1.5;color:${t.muted};font-style:italic}
.gm-marks{list-style:none;margin:10px 0;padding:0}
.gm-marks li{display:flex;gap:10px;align-items:flex-start;padding:10px 12px;margin-bottom:6px;border:1.5px solid ${t.line};border-radius:12px;background:${t.surface};font-size:14px;line-height:1.45}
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
let styleTheme = null;

/** Insert/refresh the single <style id="gm-chess-css"> for the given theme. Safe to call on every render. */
export function installCss(theme) {
  const th = theme === 'dark' ? 'dark' : 'light';
  if (typeof document === 'undefined') return;
  if (!styleEl || !styleEl.isConnected) {
    styleEl = document.getElementById('gm-chess-css');
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = 'gm-chess-css';
      document.head.appendChild(styleEl);
    }
    styleTheme = styleEl.getAttribute('data-theme');
  }
  if (styleTheme !== th) {
    styleEl.textContent = boardCss(th);
    styleEl.setAttribute('data-theme', th);
    styleTheme = th;
  }
}
