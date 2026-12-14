// "Review a game" tool: paste a PGN (chess.com / Lichess export), validate it with chess.js, step through it,
let lastPgnText = '';
// mark moves to discuss, copy the marks as text. "Analyse game" runs Stockfish (engine.js) over every position and flags
// inaccuracies / mistakes / blunders (analysis.js); an optional coach panel (mounted by the screen via ctx.mountCoach) can talk about the game.

import { GmBoard } from './board.js';
import { installCss } from './css.js';
import { h, clear, Timers, safe } from './dom.js';
import { parsePgn, formatMark, sideName, START_FEN } from './logic.js';
import { getEngine } from './engine.js';
import { analyseGame, gameKey, cacheGet, cachePut, formatScore, winPct, pvToSan, MARKS, DEFAULTS } from './analysis.js';
import { makeCoachTools } from './coachtools.js';
import { userSide, splitMoveRefs, readableMoveRefs } from './moveref.js';
import { analyseForDrill, buildOwnDrill, suggestTheme, THEMES, THEME_LABELS, LIMITS as OWN_LIMITS } from './owndrills.js';

const LABEL_TEXT = { inaccuracy: 'Inaccuracy', mistake: 'Mistake', blunder: 'Blunder' };
const LINE_AUTOPLAY = 6;     // "Show the better line" plays this many half-moves by itself (3 each side), then waits
const LINE_STEP_MS = 1000;   // pause between autoplayed moves

const REVIEW_CSS = `
.gm-ana{margin:14px 0;padding:14px 16px;border:0;border-radius:18px;background:var(--surface,#fff);box-shadow:var(--shadow-card,none)}
.gm-ana h4{margin:0 0 6px;font:800 17px/1.2 var(--display,sans-serif);font-stretch:112%}
.gm-ana p{margin:4px 0;font-size:14px;line-height:1.5}
.gm-ana .gm-bar{height:10px;border-radius:6px;background:var(--trackCard,#e2dfd7);overflow:hidden;margin:8px 0}
.gm-ana .gm-bar>i{display:block;height:100%;width:0;background:var(--green,#1f6b3b);transition:width .2s}
.gm-ana table{border-collapse:collapse;font-size:14px;margin:6px 0}
.gm-ana th,.gm-ana td{padding:3px 12px 3px 0;text-align:left;font-weight:400}
.gm-ana th{font-weight:600}
.gm-mvref{display:inline;margin:0;padding:0 4px;border:0;border-radius:6px;font:inherit;font-weight:700;color:inherit;background:var(--trackCard,#e2dfd7);cursor:pointer}
.gm-mvref:hover,.gm-mvref:focus-visible{text-decoration:underline}
span.gm-mvref{cursor:default}
.gm-mv.f-inaccuracy{box-shadow:inset 0 -3px 0 #c9a227}
.gm-mv.f-mistake{box-shadow:inset 0 -3px 0 #d9822b}
.gm-mv.f-blunder{box-shadow:inset 0 -3px 0 var(--bad,#9b3b2e)}
.gm-mv.f-inaccuracy:not(.cur){color:#8a6d00}
.gm-mv.f-mistake:not(.cur){color:#a85a10}
.gm-mv.f-blunder:not(.cur){color:var(--bad,#9b3b2e)}
.gm-verdict{margin:10px 0;padding:10px 14px;border-left:4px solid var(--line,#ccc);background:var(--surface,#fff);border-radius:0 14px 14px 0;box-shadow:var(--shadow-soft,none);font-size:14px;line-height:1.5}
.gm-verdict.f-inaccuracy{border-left-color:#c9a227}.gm-verdict.f-mistake{border-left-color:#d9822b}.gm-verdict.f-blunder{border-left-color:var(--bad,#9b3b2e)}
.gm-verdict .gm-vh{font-weight:700}
.gm-verdict .gm-pv{font-variant-numeric:tabular-nums;margin:4px 0}
.gm-verdict .gm-flag{display:inline-block;margin-right:8px;padding:3px 10px;border-radius:12px;font-size:13px;font-weight:700;background:var(--pillBg,#ecebe3);color:var(--ink,#1c1f1e);vertical-align:1px}
.gm-verdict.f-inaccuracy .gm-flag{background:#F6EBC4;color:#5E4A00}
.gm-verdict.f-mistake .gm-flag{background:#F8DEC4;color:#6E3A06}
.gm-verdict.f-blunder .gm-flag{background:#F6D3CE;color:#7E1E12}
/* layout: header, then board | this move + tabs (one column on a phone) */
.gm-rv-head{display:flex;flex-wrap:wrap;align-items:center;gap:8px 14px;margin:0 0 12px}
.gm-rv-title{flex:1 1 0;min-width:0}
.gm-rv-head>.gm-btn{flex:none}
.gm-rv-head .gm-game-head{margin:0}
.gm-rv-grid{display:grid;grid-template-columns:minmax(0,1fr);gap:18px;align-items:start}
.gm-rv-board,.gm-rv-side{min-width:0}
.gm-rv-board>.gm-ctrls{margin-top:12px}
.gm-rv-side{display:flex;flex-direction:column;gap:14px}
.gm-rv-move,.gm-rv-tabs{border-radius:18px;background:var(--surface,#fff);box-shadow:var(--shadow-card,none)}
.gm-rv-move{padding:14px 16px}
.gm-rv-move .gm-verdict{margin:0 0 12px;padding:0;border:0;border-radius:0;background:none;box-shadow:none;font-size:15px}
.gm-rv-move .gm-verdict .gm-vh{font-size:18px;font-weight:800;margin-bottom:4px}
.gm-rv-mark input[type=text]{width:100%;box-sizing:border-box}
.gm-rv-tabs{overflow:hidden}
.gm-rv-tablist{display:flex;gap:4px;padding:6px 8px 0;border-bottom:1.5px solid var(--line,#e5e2da)}
.gm-rv-tab{appearance:none;-webkit-appearance:none;min-height:46px;padding:0 14px;border:0;background:transparent;font:600 15px/1 var(--display,sans-serif);color:var(--muted,#4e5552);cursor:pointer}
.gm-rv-tab[aria-selected=true]{font-weight:800;color:var(--ink,#1c1f1e);box-shadow:inset 0 -3px 0 var(--green,#1f6b3b)}
.gm-rv-tab:focus-visible{outline:3px solid var(--chalk,#f4d23e);outline-offset:-3px}
.gm-rv-panel{padding:12px 16px 16px}
.gm-rv-panel .gm-ana{margin:0;padding:0;border-radius:0;background:none;box-shadow:none}
.gm-rv-panel .gm-coach{margin:0;padding:0;border:0;background:none}
.gm-rv-panel .gm-coach-head h3{font-size:16px}
.gm-review .gm-coach-log{max-height:300px}
@media (min-width:900px){
  .gm-rv-grid{grid-template-columns:minmax(0,1.05fr) minmax(0,1fr);gap:24px}
  .gm-rv-board{position:sticky;top:12px}
}
@media (max-width:899px){.gm-rv-keys{display:none}}
.gm-credit{margin:14px 2px 0;font-size:12px;color:var(--muted,#4e5552)}
.gm-drillbox{margin:12px 0;padding:14px 16px;border:0;border-radius:18px;background:var(--surface,#fff);box-shadow:var(--shadow-card,none);font-size:14px;line-height:1.5}
.gm-drillbox h4{margin:0 0 4px;font:800 17px/1.2 var(--display,sans-serif);font-stretch:112%}
.gm-drillbox p{margin:4px 0}
.gm-drillbox label{display:block;margin:8px 0 2px;font-weight:600}
.gm-drillbox select,.gm-drillbox input{width:100%;max-width:420px;box-sizing:border-box}
`;
function installReviewCss() {
  if (typeof document === 'undefined' || document.getElementById('gm-review-css')) return;
  const st = document.createElement('style');
  st.id = 'gm-review-css';
  st.textContent = REVIEW_CSS;
  document.head.appendChild(st);
}

/** "12. Nf3 Nc6 13. Bb5" for a SAN list starting from the position `fen`. */
function numberedLine(fen, sans) {
  const parts = fen.split(' ');
  let black = parts[1] === 'b', n = parseInt(parts[5], 10) || 1;
  const out = [];
  sans.forEach((s, i) => {
    if (!black) out.push(n + '. ' + s); else out.push((i === 0 ? n + '... ' : '') + s);
    if (black) n++;
    black = !black;
  });
  return out.join(' ');
}

function isTypingTarget(t) {
  if (!t || !t.tagName) return false;
  const tag = t.tagName.toLowerCase();
  return tag === 'input' || tag === 'textarea' || tag === 'select' || t.isContentEditable;
}

export function reviewTool(game) {
  return {
    id: 'review',
    title: 'Review a game',
    fact: 'Paste a PGN', // the Home row's right-hand text
    render(container, ctx = {}) {
      const deps = game.deps;
      if (!deps) throw new Error('chess: init(deps) has not been called');
      installCss(ctx.theme);
      installReviewCss();
      const timers = new Timers();
      const snd = safe(k => ctx.sound && ctx.sound(k));
      const status = safe((t, p) => ctx.onStatus && ctx.onStatus(t, p));
      let dead = false;
      let parsed = null;     // result of parsePgn when ok
      let ply = 0;           // 0 = start position, n = after move n
      let board = null;
      let flipped = false;
      let side = null;         // the side the user played ('w' | 'b'), or null when the PGN does not say
      const marks = new Map(); // ply -> note
      let analysis = null;     // result of analyseGame for the loaded game (or null)
      let anaState = 'idle';   // idle | running | unavailable | error | cancelled | done
      let anaProgress = [0, 0];
      let anaCancel = false, anaStartedAt = 0;
      let anaToken = 0;        // bumps when a new game loads, so a late result for the old game is dropped
      let anaMsg = '';
      let lineIdx = null;      // null = normal game view; 0..n = stepping through the engine's better line for the current ply
      let lineTok = 0, lineAuto = false;   // the better line's autoplay: a token to stop it, and whether it is playing
      /** ◀ ▶ and the arrow keys: step the better line while it is on the board, else the game. */
      const stepOrGo = d => { const a = lineMove(); if (a) stepLine(a, d); else goto(ply + d, true); };
      let coachHandle = null;
      const own = ctx.ownDrills || null; // {max, count(), find(fen, uci), add(drill), open()} from the screen; null: no drill button
      let drillToken = 0;        // bumps whenever the drill panel is closed or the position changes

      const root = h('div', { class: 'gm-chess gm-review' });
      container.appendChild(root);
      status('Review a game', 'Paste a PGN, step through it, let the engine find the mistakes, and mark moves to discuss.');

      // ---- input area ----
      const ta = h('textarea', {
        id: 'gm-pgn-input', 'aria-label': 'PGN text', spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off',
        placeholder: '[Event "Live Chess"]\n[White "you"]\n[Black "opponent"]\n\n1. e4 e5 2. Nf3 Nc6 ...',
      });
      const errBox = h('div', { class: 'gm-err', role: 'alert', hidden: true });
      errBox.hidden = true;
      const loadBtn = h('button', { type: 'button', class: 'gm-btn primary', text: 'Load game', onclick: () => load() });
      const clearBtn = h('button', { type: 'button', class: 'gm-btn', text: 'Clear', onclick: () => { ta.value = ''; lastPgnText = ''; reset(); ta.focus(); } });
      const inputArea = h('div', null,
        h('p', { class: 'gm-hint', text: 'Paste a PGN exported from chess.com or Lichess. Step through the game, run the engine over it to find the mistakes, and mark moves to talk over afterwards.' }),
        ta,
        h('div', { class: 'gm-ctrls' }, loadBtn, clearBtn),
        errBox);
      root.appendChild(inputArea);

      const gameArea = h('div', { hidden: true });
      gameArea.hidden = true;
      root.appendChild(gameArea);

      function showError(msg) { errBox.textContent = msg; errBox.hidden = !msg; }

      function resetAnalysis() {
        anaToken++; anaCancel = true;
        try { getEngine().stop(); } catch (e) { /* ignore */ }
        analysis = null; anaState = 'idle'; anaProgress = [0, 0]; anaMsg = ''; lineIdx = null;
        if (coachHandle) { coachHandle.destroy(); coachHandle = null; }
      }

      function reset() {
        resetAnalysis();
        closeDrill();
        parsed = null; ply = 0; marks.clear(); flipped = false; side = null;
        if (board) { board.destroy(); board = null; }
        clear(gameArea); gameArea.hidden = true;
        inputArea.hidden = false;
        showError('');
      }

      function load() {
        const r = parsePgn(deps.Chess, ta.value);
        if (!r.ok) { reset(); showError(r.error); return; }   // drop the old game so the error clearly applies to what was pasted
        showError('');
        lastPgnText = ta.value;   // kept for this page visit so leaving Review and coming back restores the game
        if (board) { board.destroy(); board = null; }
        resetAnalysis();
        closeDrill();
        parsed = r; ply = 0; marks.clear();
        side = userSide(r.headers, ctx.playerName);
        flipped = side === 'b';   // review from the side the user played
        const hit = cacheGet(gameKey(r, { movetime: DEFAULTS.movetime, depth: ctx.engineDepth || DEFAULTS.depth }));
        if (hit) { analysis = hit; anaState = 'done'; }
        inputArea.hidden = true;   // "Load another game" in the header brings it back
        buildGame();
        if (r.note) gameArea.insertBefore(h('div', { class: 'gm-note', text: r.note }), gameArea.children[1] || null);
      }

      // ---- game area ----
      let anaBox, verdictEl, coachHost, moveListEl, commentEl, stepEl, noteInput, markBtn, unmarkBtn, marksEl, copyBtn, copyStatus, fallbackBox, drillBtn, drillBox;
      const navBtns = {};
      let tabBtns = {}, tabPanels = {};

      function showTab(k) {
        for (const key of Object.keys(tabPanels)) {
          const on = key === k;
          tabPanels[key].hidden = !on;
          tabBtns[key].setAttribute('aria-selected', String(on));
          tabBtns[key].tabIndex = on ? 0 : -1;
        }
      }

      function buildGame() {
        clear(gameArea);
        gameArea.hidden = false;
        const hd = parsed.headers;
        const players = (hd.White || 'White') + ' vs ' + (hd.Black || 'Black');
        const metaBits = [hd.Event, hd.Date, hd.White && hd.WhiteElo ? hd.White + ' ' + hd.WhiteElo : null, hd.Black && hd.BlackElo ? hd.Black + ' ' + hd.BlackElo : null,
          hd.TimeControl ? 'TC ' + hd.TimeControl : null, hd.Termination].filter(Boolean);
        // header: who played, and a way back to the PGN box (hidden while a game is loaded)
        const otherBtn = h('button', { type: 'button', class: 'gm-btn', id: 'gm-load-other', text: 'Load another game',
          onclick: () => { inputArea.hidden = false; try { ta.focus(); ta.select(); } catch (e) { /* ignore */ } } });
        gameArea.appendChild(h('div', { class: 'gm-rv-head' },
          h('div', { class: 'gm-rv-title' },
            h('h3', { class: 'gm-game-head', text: players + (parsed.result && parsed.result !== '*' ? '  ·  ' + parsed.result : '') }),
            metaBits.length ? h('div', { class: 'gm-game-meta', text: metaBits.join('  ·  ') }) : ''),
          otherBtn));

        // two columns on a wide screen: the board and its controls stay put beside this move's verdict and the coach
        const boardCol = h('div', { class: 'gm-rv-board' });
        const sideCol = h('div', { class: 'gm-rv-side' });
        gameArea.appendChild(h('div', { class: 'gm-rv-grid' }, boardCol, sideCol));

        board = new GmBoard(deps, boardCol, { fen: parsed.startFen, orientation: flipped ? 'black' : 'white', theme: ctx.theme, calm: ctx.calm, interactive: false });

        stepEl = h('span', { class: 'gm-step', 'aria-live': 'polite' });
        const mk = (key, label, aria, fn, cls) => (navBtns[key] = h('button', { type: 'button', class: 'gm-btn' + (cls ? ' ' + cls : ''), 'aria-label': aria, text: label, onclick: fn }));
        boardCol.appendChild(h('div', { class: 'gm-ctrls', role: 'group', 'aria-label': 'Step through the game' },
          mk('first', '⏮', 'First position', () => goto(0)),
          mk('prev', '◀', 'Previous move', () => stepOrGo(-1)),
          mk('next', '▶', 'Next move', () => stepOrGo(+1), 'primary'),
          mk('last', '⏭', 'Last position', () => goto(parsed.moves.length)),
          mk('flip', 'Flip', 'Flip the board', () => { flipped = !flipped; board.setOrientation(flipped ? 'black' : 'white', true); }),
          stepEl));

        commentEl = h('div', { class: 'gm-comment', hidden: true });
        commentEl.hidden = true;
        moveListEl = h('div', { class: 'gm-movelist', role: 'list', 'aria-label': 'Moves' });
        parsed.moves.forEach((m, i) => {
          if (m.color === 'w' || i === 0) moveListEl.appendChild(h('span', { class: 'gm-num', text: m.moveNumber + (m.color === 'w' ? '.' : '…') }));
          moveListEl.appendChild(h('button', { type: 'button', class: 'gm-mv', role: 'listitem', 'data-ply': m.ply, text: m.san, onclick: () => goto(m.ply) }));
        });
        boardCol.appendChild(moveListEl);
        boardCol.appendChild(commentEl);
        boardCol.appendChild(h('div', { class: 'gm-hint gm-rv-keys', text: 'Arrow keys step through the game, or through the better line while it is shown (Home / End jump to the ends).' }));

        // this move: the engine's verdict and better line, then mark / drill
        const moveCard = h('section', { class: 'gm-rv-move', 'aria-label': 'This move' });
        sideCol.appendChild(moveCard);
        verdictEl = h('div', { class: 'gm-verdict', hidden: true, 'aria-live': 'polite' });
        verdictEl.hidden = true;
        moveCard.appendChild(verdictEl);

        noteInput = h('input', {
          type: 'text', 'aria-label': 'Note for this move', placeholder: 'Note (optional): why did you mark this move?',
          onkeydown: e => { if (e.key === 'Enter') { e.preventDefault(); saveMark(); } },
        });
        markBtn = h('button', { type: 'button', class: 'gm-btn primary', text: 'Mark this move', onclick: () => saveMark() });
        unmarkBtn = h('button', { type: 'button', class: 'gm-btn', text: 'Remove mark', hidden: true, onclick: () => removeMark(ply) });
        unmarkBtn.hidden = true;
        drillBtn = own ? h('button', { type: 'button', class: 'gm-btn', id: 'gm-drill-make', text: 'Make this a drill', onclick: () => openDrill() }) : null;
        drillBox = h('div', { class: 'gm-drillbox', hidden: true, 'aria-live': 'polite' });
        drillBox.hidden = true;
        moveCard.appendChild(h('div', { class: 'gm-rv-mark' }, noteInput, h('div', { class: 'gm-ctrls' }, markBtn, unmarkBtn, drillBtn), drillBox));

        // tabs: Coach, Engine (analysis, mistake summary and jumps), Marks
        coachHost = h('div');
        anaBox = h('div', { class: 'gm-ana', 'aria-label': 'Engine analysis' });
        marksEl = h('ul', { class: 'gm-marks', 'aria-label': 'Marked moves' });
        copyStatus = h('span', { class: 'gm-step', 'aria-live': 'polite' });
        copyBtn = h('button', { type: 'button', class: 'gm-btn', text: 'Copy marks', onclick: () => copyMarks() });
        fallbackBox = h('div', { hidden: true });
        fallbackBox.hidden = true;
        const panels = {
          coach: h('div', null, coachHost),
          engine: h('div', null, anaBox),
          marks: h('div', null, marksEl, h('div', { class: 'gm-ctrls' }, copyBtn, copyStatus), fallbackBox),
        };
        const labels = { coach: 'Coach', engine: 'Engine', marks: 'Marks' };
        tabBtns = {};
        const tablist = h('div', { class: 'gm-rv-tablist', role: 'tablist', 'aria-label': 'Coach, engine and marks' });
        const tabsBox = h('section', { class: 'gm-rv-tabs' }, tablist);
        for (const k of Object.keys(panels)) {
          const id = 'gm-tab-' + k;
          tabBtns[k] = h('button', { type: 'button', class: 'gm-rv-tab', role: 'tab', id, 'aria-controls': id + '-panel', text: labels[k], onclick: () => showTab(k) });
          tablist.appendChild(tabBtns[k]);
          const p = panels[k];
          p.className = 'gm-rv-panel'; p.id = id + '-panel'; p.setAttribute('role', 'tabpanel'); p.setAttribute('aria-labelledby', id);
          tabsBox.appendChild(p);
        }
        tabPanels = panels;
        sideCol.appendChild(tabsBox);
        showTab(analysis ? 'coach' : 'engine');
        goto(0, false);
        renderMarks();
        decorateMoves();
        renderAna();
        mountCoach();
      }

      // ---- engine analysis ----
      const depthCap = () => ctx.engineDepth || DEFAULTS.depth;

      function renderAna() {
        if (!anaBox) return;
        clear(anaBox);
        const total = parsed.moves.length + 1;
        if (anaState === 'running') {
          const [d, t] = anaProgress;
          anaBox.append(h('h4', { text: 'Analysing…' }),
            h('div', { class: 'gm-bar', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(t || total), 'aria-valuenow': String(d), 'aria-label': 'Analysis progress' }, h('i', { style: 'width:' + (t ? Math.round(100 * d / t) : 0) + '%' })),
            h('p', { class: 'gm-hint', 'aria-live': 'polite', text: 'Position ' + d + ' of ' + (t || total) + '. You can keep stepping through the game meanwhile.' }),
            h('div', { class: 'gm-ctrls' }, h('button', { type: 'button', class: 'gm-btn', id: 'gm-ana-cancel', text: 'Cancel', onclick: () => cancelAnalysis() })));
          return;
        }
        if (anaState === 'done' && analysis) { renderSummary(); return; }
        const secs = Math.max(5, Math.round(total * (analysisMovetime() + 60) / 1000));
        anaBox.append(h('h4', { text: 'Find the mistakes' }));
        if (anaState === 'unavailable') anaBox.append(h('p', { class: 'gm-err', role: 'alert', text: 'The engine couldn’t start here. You can still step through the game and mark moves.' }));
        else if (anaState === 'error') anaBox.append(h('p', { class: 'gm-err', role: 'alert', text: anaMsg || 'The analysis stopped because the engine stopped answering.' }));
        else if (anaState === 'cancelled') anaBox.append(h('p', { class: 'gm-hint', text: 'Analysis cancelled.' }));
        else anaBox.append(h('p', { class: 'gm-hint', text: 'Stockfish looks at every position (about ' + secs + ' seconds for this game) and flags inaccuracies, mistakes and blunders.' }));
        if (anaState !== 'unavailable') anaBox.append(h('div', { class: 'gm-ctrls' }, h('button', { type: 'button', class: 'gm-btn primary', id: 'gm-ana-start', text: 'Analyse game', onclick: () => startAnalysis() })));
      }

      const analysisMovetime = () => ctx.engineMovetime || DEFAULTS.movetime;

      async function startAnalysis() {
        if (!parsed || anaState === 'running') return;
        const token = ++anaToken;
        const mine = parsed;
        anaCancel = false; anaMsg = '';
        anaState = 'running'; anaStartedAt = Date.now(); anaProgress = [0, mine.moves.length + 1];
        renderAna();
        const engine = getEngine();
        let ok = false;
        try { ok = await engine.ready(); } catch (e) { ok = false; }
        if (token !== anaToken) return;
        if (!ok) { anaState = 'unavailable'; renderAna(); return; }
        try {
          const res = await analyseGame(engine, mine, {
            Chess: deps.Chess, movetime: analysisMovetime(), depth: depthCap(),
            onProgress: (d, t) => { if (token !== anaToken) return; anaProgress = [d, t]; updateProgress(); },
            isCancelled: () => anaCancel || token !== anaToken,
          });
          if (token !== anaToken) return;
          cachePut(res.key, res);
          analysis = res; anaState = 'done';
        } catch (e) {
          if (token !== anaToken) return;
          if (e && e.cancelled) anaState = 'cancelled';
          else { anaState = 'error'; anaMsg = e && e.timeout ? 'The engine stopped answering, so the analysis was abandoned. Try again.' : ''; }
        }
        renderAna(); decorateMoves(); renderVerdict();
      }

      function updateProgress() {
        const bar = anaBox && anaBox.querySelector('.gm-bar');
        if (!bar) return;
        const [d, t] = anaProgress;
        bar.setAttribute('aria-valuenow', String(d));
        bar.firstChild.style.width = Math.round(100 * d / t) + '%';
        const p = anaBox.querySelector('.gm-hint');
        if (p) p.textContent = 'Position ' + d + ' of ' + t + '. You can keep stepping through the game meanwhile.';
      }

      function cancelAnalysis() {
        if (Date.now() - anaStartedAt < 450) return;   // a double tap on "Analyse game" must not land on Cancel
        anaCancel = true;
        try { getEngine().stop(); } catch (e) { /* ignore */ }
      }

      function countsText(c) {
        const bits = [];
        for (const k of ['blunder', 'mistake', 'inaccuracy']) bits.push(c[k] + ' ' + (c[k] === 1 ? k : k === 'inaccuracy' ? 'inaccuracies' : k + 's'));
        return bits.join(', ');
      }

      function flaggedPlies(minLevel, color) {
        const rank = { inaccuracy: 1, mistake: 2, blunder: 3 };
        return analysis.moves.filter(m => m.label && rank[m.label] >= minLevel && (!color || m.color === color)).map(m => m.ply);
      }

      function jumpNext(minLevel, color) {
        const list = flaggedPlies(minLevel, color);
        if (!list.length) return;
        const nxt = list.find(p => p > ply) || list[0];
        goto(nxt, true);
      }

      function renderSummary() {
        const hd = parsed.headers, c = analysis.counts;
        const wn = hd.White ? hd.White + ' (White)' : 'White', bn = hd.Black ? hd.Black + ' (Black)' : 'Black';
        anaBox.append(h('h4', { text: 'Engine review' }));
        anaBox.append(h('table', { 'aria-label': 'Mistakes per side' },
          h('tr', null, h('th', { text: wn }), h('td', { class: 'gm-sum-w', text: countsText(c.w) })),
          h('tr', null, h('th', { text: bn }), h('td', { class: 'gm-sum-b', text: countsText(c.b) }))));
        const mk = (label, lvl, color, id) => h('button', { type: 'button', class: 'gm-btn', id, text: label, disabled: flaggedPlies(lvl, color).length === 0, onclick: () => jumpNext(lvl, color) });
        anaBox.append(h('div', { class: 'gm-ctrls', role: 'group', 'aria-label': 'Jump to mistakes' },
          mk('Next mistake: White', 2, 'w', 'gm-next-w'), mk('Next mistake: Black', 2, 'b', 'gm-next-b'), mk('Next flagged move', 1, null, 'gm-next-any')));
        anaBox.append(h('p', { class: 'gm-hint', text: 'Marks: ?! inaccuracy, ? mistake, ?? blunder. Based on the drop in win chance after the move, the way Lichess does it. Engine: ' + analysis.movetime + ' ms per position, depth cap ' + analysis.depth + '.' }));
      }

      function decorateMoves() {
        if (!moveListEl) return;
        moveListEl.querySelectorAll('.gm-mv').forEach(b => {
          const p = Number(b.getAttribute('data-ply'));
          const m = parsed.moves[p - 1];
          const a = analysis && analysis.moves[p - 1];
          b.classList.remove('f-inaccuracy', 'f-mistake', 'f-blunder');
          if (a && a.label) {
            b.classList.add('f-' + a.label);
            b.textContent = m.san + MARKS[a.label];
            b.setAttribute('aria-label', m.san + ', ' + LABEL_TEXT[a.label].toLowerCase());
          } else { b.textContent = m.san; b.removeAttribute('aria-label'); }
        });
      }

      function evalChange(a) { return formatScore(a.before) + ' → ' + formatScore(a.after); }

      function renderVerdict() {
        if (!verdictEl) return;
        clear(verdictEl);
        verdictEl.className = 'gm-verdict';
        const a = analysis && ply > 0 ? analysis.moves[ply - 1] : null;
        if (!a) { verdictEl.hidden = true; return; }
        const m = parsed.moves[ply - 1];
        verdictEl.hidden = false;
        const who = m.moveNumber + (m.color === 'w' ? '. ' : '... ') + m.san;
        if (a.label) {
          verdictEl.classList.add('f-' + a.label);
          verdictEl.append(h('div', { class: 'gm-vh' }, h('span', { class: 'gm-flag', text: MARKS[a.label] + ' ' + LABEL_TEXT[a.label] }), ' ' + who + MARKS[a.label]));
          verdictEl.append(h('div', { text: 'Win chance for ' + sideName(m.color) + ': ' + winPct(a.before, m.color) + '% → ' + winPct(a.after, m.color) + '%. Eval (White’s view) ' + evalChange(a) + '.' }));
          if (a.best) {
            verdictEl.append(h('div', { class: 'gm-better' }, h('b', { text: 'Better was ' + a.best.san }), ' (' + formatScore(a.best.score) + ')'));
            const before = parsed.moves[ply - 1].before;
            verdictEl.append(h('div', { class: 'gm-pv', text: 'Engine line: ' + numberedLine(before, a.best.pvSan) }));
            verdictEl.append(lineControls(a));
          }
        } else {
          verdictEl.append(h('div', { class: 'gm-vh', text: who }));
          verdictEl.append(h('div', { text: a.playedBest ? 'The engine’s top choice. Eval (White’s view) ' + formatScore(a.after) + '.'
            : 'Fine. Eval (White’s view) ' + evalChange(a) + (a.best ? '; the engine slightly preferred ' + a.best.san + '.' : '.') }));
        }
      }

      function lineControls(a) {
        const wrap = h('div', { class: 'gm-ctrls', role: 'group', 'aria-label': 'Step through the better line' });
        const n = a.best.pvSan.length;
        const info = h('span', { class: 'gm-step', 'aria-live': lineAuto ? 'off' : 'polite', id: 'gm-line-step' });
        const prev = h('button', { type: 'button', class: 'gm-btn', id: 'gm-line-prev', text: '◀', 'aria-label': 'Previous move of the better line', onclick: () => stepLine(a, -1) });
        const next = h('button', { type: 'button', class: 'gm-btn primary', id: 'gm-line-next', text: lineIdx == null ? 'Show the better line' : '▶', 'aria-label': 'Next move of the better line', onclick: () => (lineIdx == null ? enterLine(a) : stepLine(a, +1)) });
        const back = h('button', { type: 'button', class: 'gm-btn', id: 'gm-line-back', text: 'Back to the game', onclick: () => goto(ply) });
        if (lineIdx == null) wrap.append(next);
        else {
          prev.disabled = lineIdx <= 0; next.disabled = lineIdx >= n;
          info.textContent = lineIdx === 0 ? 'Position before the move'
            : (lineIdx + ' of ' + n + ': ' + numberedLine(parsed.moves[ply - 1].before, a.best.pvSan.slice(0, lineIdx)));
          wrap.append(prev, next, back, info);
        }
        return wrap;
      }

      function showLine(a) {
        const m = parsed.moves[ply - 1];
        const idx = lineIdx;
        board.clearAllMarks();
        board.setPosition(idx === 0 ? m.before : a.best.pvFens[idx - 1], true);
        if (idx === 0) { board.mark('answer', [a.best.uci.slice(0, 2), a.best.uci.slice(2, 4)]); }
        else { const u = a.best.pvUci[idx - 1]; board.showLast(u.slice(0, 2), u.slice(2, 4)); }
        stepEl.textContent = 'Better line from move ' + m.moveNumber + (m.color === 'w' ? '' : '…') + (idx ? ' (' + idx + ' of ' + a.best.pvSan.length + ')' : ' (start)');
        // while in the line, the game's ◀ ▶ step the line (see lineMove)
        navBtns.prev.disabled = idx <= 0;
        navBtns.next.disabled = idx >= a.best.pvSan.length;
        if (idx) snd(/x/.test(a.best.pvSan[idx - 1]) ? 'capture' : 'move');
        renderVerdict();
      }

      /** The analysed move whose better line is on the board, or null in the normal game view. */
      function lineMove() {
        if (lineIdx == null || !analysis || ply < 1) return null;
        const a = analysis.moves[ply - 1];
        return a && a.best ? a : null;
      }

      // "Show the better line" plays its first few moves by itself, then waits; any step or leaving stops it
      function enterLine(a) {
        lineIdx = 0;
        const tok = ++lineTok;
        const stop = Math.min(LINE_AUTOPLAY, a.best.pvSan.length);
        lineAuto = true;
        showLine(a);
        const tick = () => {
          if (dead || tok !== lineTok || lineIdx == null) return;
          lineIdx++;
          if (lineIdx >= stop) lineAuto = false;
          showLine(a);
          if (lineAuto) timers.later(tick, LINE_STEP_MS);
        };
        timers.later(tick, LINE_STEP_MS);
        const btn = verdictEl.querySelector('#gm-line-next');
        if (btn) try { btn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }

      function stepLine(a, d) {
        if (!a || !a.best) return;
        lineTok++; lineAuto = false;
        const n = a.best.pvSan.length;
        lineIdx = Math.max(0, Math.min(n, (lineIdx == null ? 0 : lineIdx) + d));
        showLine(a);
        const btn = verdictEl.querySelector('#gm-line-next');
        if (btn && lineIdx >= 1) try { btn.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }

      // ---- coach ----
      function stateSummary() {
        const lines = [];
        const hd = parsed.headers;
        lines.push('Game: ' + (hd.White || 'White') + ' (White' + (hd.WhiteElo ? ', ' + hd.WhiteElo : '') + ') vs ' + (hd.Black || 'Black') + ' (Black' + (hd.BlackElo ? ', ' + hd.BlackElo : '') + ')'
          + (hd.Event ? ', ' + hd.Event : '') + (hd.Date ? ', ' + hd.Date : '') + (parsed.result && parsed.result !== '*' ? ', result ' + parsed.result : '') + (hd.Termination ? ' (' + hd.Termination + ')' : ''));
        if (side) lines.push('Chris played ' + sideName(side) + '.');
        lines.push('Moves: ' + numberedLine(parsed.startFen, parsed.moves.map(m => m.san)));
        const m = ply ? parsed.moves[ply - 1] : null;
        const fen = fenAt(ply);
        lines.push('Chris is looking at ply ' + ply + ' of ' + parsed.moves.length + (m ? ' (after ' + m.moveNumber + (m.color === 'w' ? '. ' : '... ') + m.san + ')' : ' (start position)') + '. FEN: ' + fen + '. ' + (fen.split(' ')[1] === 'b' ? 'Black' : 'White') + ' to move.');
        if (analysis) {
          if (m) {
            const a = analysis.moves[ply - 1];
            let t = 'Engine verdict on ' + m.san + ': eval before ' + formatScore(a.before) + ', after ' + formatScore(a.after) + ' (White’s view, pawns); label: ' + (a.label ? LABEL_TEXT[a.label] : 'none') + '; win chance for ' + sideName(m.color) + ' ' + winPct(a.before, m.color) + '% → ' + winPct(a.after, m.color) + '%.';
            if (a.playedBest) t += ' It was the engine’s top choice.';
            else if (a.best) t += ' Engine’s best move there: ' + a.best.san + ' (' + formatScore(a.best.score) + '), line: ' + numberedLine(m.before, a.best.pvSan) + '.';
            lines.push(t);
          }
          const fl = analysis.moves.filter(x => x.label).map(x => { const mm = parsed.moves[x.ply - 1]; return mm.moveNumber + (mm.color === 'w' ? '. ' : '... ') + mm.san + MARKS[x.label] + (x.best ? ' (better: ' + x.best.san + ', eval ' + formatScore(x.before) + ' → ' + formatScore(x.after) + ')' : ''); });
          lines.push('Flagged moves (' + analysis.movetime + ' ms per position, depth cap ' + analysis.depth + '): ' + (fl.length ? fl.join('; ') : 'none') + '.');
        } else lines.push('The engine has not analysed this game yet (Chris has not pressed “Analyse game”), so you have no engine data except what your tools return.');
        const mk = [...marks.keys()].sort((x, y) => x - y).map(p => { const mm = parsed.moves[p - 1]; return mm.moveNumber + (mm.color === 'w' ? '. ' : '... ') + mm.san + (marks.get(p) ? ' — "' + marks.get(p) + '"' : ''); });
        lines.push('Moves Chris marked to discuss: ' + (mk.length ? mk.join('; ') : 'none') + '.');
        return lines.join('\n');
      }

      const COACH_SYSTEM = [
        'You are a patient chess teacher for Chris, an adult relearning chess (club level). He is reviewing one of his own games and may be reading or listening to your answers.',
        'Explain WHY moves are good or bad in plain words. Ground every concrete claim in the engine data below and in your tools. Never invent variations: before you state any line or position, call a tool to check it (play_line to verify moves, engine_analyse for what is best, legal_moves for what is possible). If a tool disagrees with your intuition, trust the tool and say so.',
        'When the engine data shows a better move, explain the idea behind it (the threat, tactic or plan) and the thinking process that would have found it, such as looking at checks, captures and threats for both sides.',
        'Keep answers under 150 words unless Chris asks for more, because they may be read aloud. Use SAN for moves, say “White” and “Black”, and write no tables or long lists. If the data does not cover something, say so rather than guessing.',
        'Chris finds dotted move numbers like “14...Nxe5” hard to read. When you mention a move from the game, say whose move it was and its number in words, then the move with what it does, for example “your 14th move, Nxe5 (knight takes on e5)” or “White’s reply on move 15, Bb5+”. For a line of several moves, describe it in a short sentence rather than a string of notation.',
      ].join('\n');

      function mountCoach() {
        if (!ctx.mountCoach || !coachHost || coachHandle) return;
        try {
          coachHandle = ctx.mountCoach(coachHost, {
            title: 'Ask the coach about this game',
            system: COACH_SYSTEM,
            context: () => (parsed ? stateSummary() : ''),
            tools: makeCoachTools({ Chess: deps.Chess, getEngine }),
            formatReply: text => coachReply(text),
            speechText: text => readableMoveRefs(text, refOpts()),
            starters: ['Why was this move bad?', 'What should I have been thinking here?', 'Where did the game turn?'],
            speakReplies: false,
          }) || null;
        } catch (e) { if (typeof console !== 'undefined') console.error(e); }
      }

      // the coach's move references ("14...Nxe5") as "your move 14, ♘xe5"; ones from this game jump the board there
      const refOpts = () => ({ moves: parsed ? parsed.moves : [], side, headers: parsed ? parsed.headers : {} });
      function coachReply(text) {
        const frag = document.createDocumentFragment();
        for (const p of splitMoveRefs(text, refOpts())) {
          if (typeof p === 'string') { frag.append(p); continue; }
          frag.append(p.ply
            ? h('button', { type: 'button', class: 'gm-mvref fig', title: 'Show ' + p.raw + ' on the board', text: p.label, onclick: () => goto(p.ply) })
            : h('span', { class: 'gm-mvref fig', title: p.raw, text: p.label }));
        }
        return frag;
      }

      function fenAt(n) { return n === 0 ? parsed.startFen : parsed.moves[n - 1].fen; }

      function goto(n, sound) {
        if (!parsed) return;
        const nextPly = Math.max(0, Math.min(parsed.moves.length, n));
        if (nextPly !== ply) closeDrill();
        ply = nextPly;
        lineIdx = null; lineTok++; lineAuto = false;
        board.clearAllMarks();
        board.setPosition(fenAt(ply), true);
        board.clearLast();
        const m = ply ? parsed.moves[ply - 1] : null;
        if (m) {
          const from = m.uci.slice(0, 2), to = m.uci.slice(2, 4);
          board.showLast(from, to);
          if (sound) snd(m.captured ? 'capture' : 'move');
        }
        stepEl.textContent = m ? (m.moveNumber + (m.color === 'w' ? '. ' : '... ') + m.san + '  (' + ply + ' of ' + parsed.moves.length + ')') : 'Start position  (0 of ' + parsed.moves.length + ')';
        navBtns.first.disabled = navBtns.prev.disabled = ply === 0;
        navBtns.next.disabled = navBtns.last.disabled = ply === parsed.moves.length;
        moveListEl.querySelectorAll('.gm-mv').forEach(b => {
          const p = Number(b.getAttribute('data-ply'));
          b.classList.toggle('cur', p === ply);
          if (p === ply) b.setAttribute('aria-current', 'true'); else b.removeAttribute('aria-current');
        });
        const cur = moveListEl.querySelector('.gm-mv.cur');
        if (cur && cur.scrollIntoView) { try { cur.scrollIntoView({ block: 'nearest', inline: 'nearest' }); } catch (e) { /* ignore */ } }
        commentEl.textContent = m && m.comment ? m.comment : '';
        commentEl.hidden = !(m && m.comment);
        renderVerdict();
        syncMarkControls();
      }

      // ---- make a drill from the move at `ply` (the position before it, the mover to play) ----
      function closeDrill() {
        drillToken++;
        if (drillBox) { clear(drillBox); drillBox.hidden = true; }
      }

      function drillMsg(title, text, cls, extra) {
        clear(drillBox);
        drillBox.hidden = false;
        drillBox.append(h('h4', { text: title }), text ? h('p', { class: cls || '', text }) : '', extra || '');
      }

      async function openDrill() {
        if (!own || !parsed || ply === 0) return;
        closeDrill();
        const token = drillToken;
        const m = parsed.moves[ply - 1];
        const who = m.moveNumber + (m.color === 'w' ? '. ' : '... ') + m.san;
        const openBtn = () => h('button', { type: 'button', class: 'gm-btn', id: 'gm-drill-open', text: 'Open my drills', onclick: () => own.open() });
        if (own.find(m.before, m.uci)) { drillMsg('Already a drill', 'You already have a drill for ' + who + '.', 'gm-hint', h('div', { class: 'gm-ctrls' }, openBtn())); return; }
        if (own.count() >= own.max) { drillMsg('No room for more drills', 'You have ' + own.max + ' drills from your games, the most there is room for. Delete some you know well, then try again.', 'gm-err', h('div', { class: 'gm-ctrls' }, openBtn())); return; }
        // the engine runs one job at a time, so a whole-game analysis in progress goes first
        drillMsg('Make a drill from ' + who, anaState === 'running'
          ? 'Stockfish is still analysing the whole game (progress above). The drill’s analysis starts as soon as that finishes…'
          : 'Asking Stockfish for the best moves in the position before ' + who + ' (a couple of seconds)…', 'gm-hint');
        const engine = getEngine();
        let ok = false;
        try { ok = await engine.ready(); } catch (e) { ok = false; }
        if (token !== drillToken || dead) return;
        if (!ok) { drillMsg('No drill made', 'The engine couldn’t start here, and a drill needs it to know which moves are right. Try again later.', 'gm-err'); return; }
        let eng;
        try { eng = await analyseForDrill(engine, deps.Chess, m.before, m.uci, ctx.drillEngine || {}); }
        catch (e) {
          if (token !== drillToken || dead) return;
          drillMsg('No drill made', e && e.cancelled ? 'The engine was interrupted. Try again.' : 'The engine stopped answering. Try again.', 'gm-err');
          return;
        }
        if (token !== drillToken || dead) return;
        const note = (marks.get(ply) || noteInput.value || '').trim();
        const base = { fen: m.before, played: m.uci, engine: eng, headers: parsed.headers, move: m };
        const first = buildOwnDrill(deps.Chess, { ...base, theme: suggestTheme(eng.lines, m.color), note });
        if (!first.ok) { drillMsg('No drill made', first.message, first.reason === 'best' ? 'gm-hint' : 'gm-err'); return; }
        const sel = h('select', { id: 'gm-drill-theme' }, THEMES.map(t => h('option', { value: t, text: THEME_LABELS[t] })));
        sel.value = first.drill.payload.theme;
        const noteIn = h('input', { type: 'text', id: 'gm-drill-note', maxlength: String(OWN_LIMITS.note), placeholder: 'What did you miss? (optional)' });
        noteIn.value = first.drill.payload.note;
        const info = first.info;
        clear(drillBox);
        drillBox.hidden = false;
        drillBox.append(
          h('h4', { text: 'Make a drill from ' + who }),
          h('p', { text: 'The drill shows the position before ' + who + ' with ' + sideName(m.color) + ' to move.' }),
          h('p', { class: 'gm-drill-best' }, h('b', { text: 'Engine’s best: ' + info.bestSan }), info.acceptedSan.length > 1 ? ' · also accepted: ' + info.acceptedSan.slice(1).join(', ') : ''),
          info.lineText ? h('p', { class: 'gm-hint', text: 'Engine line: ' + info.lineText }) : '',
          h('label', { for: 'gm-drill-theme', text: 'Theme (shown only after you answer)' }), sel,
          h('label', { for: 'gm-drill-note', text: 'Your note' }), noteIn,
          h('div', { class: 'gm-ctrls' },
            h('button', { type: 'button', class: 'gm-btn primary', id: 'gm-drill-save', text: 'Save drill', onclick: () => save() }),
            h('button', { type: 'button', class: 'gm-btn', id: 'gm-drill-cancel', text: 'Cancel', onclick: () => closeDrill() })));
        function save() {
          if (token !== drillToken) return;
          const r = buildOwnDrill(deps.Chess, { ...base, theme: sel.value, note: noteIn.value });
          const res = r.ok ? own.add(r.drill) : { ok: false, error: r.message };
          if (!res || !res.ok) { drillMsg('Not saved', (res && res.error) || 'The drill could not be saved.', 'gm-err', h('div', { class: 'gm-ctrls' }, openBtn())); return; }
          drillToken++;
          drillMsg('Drill saved', 'The position before ' + who + ' is now a drill in “From your games” (' + own.count() + ' of ' + own.max + '). It comes back in your sessions from tomorrow, or practise it there now.', 'gm-hint', h('div', { class: 'gm-ctrls' }, openBtn()));
        }
        try { sel.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      }

      function syncMarkControls() {
        if (drillBtn) drillBtn.disabled = ply === 0;
        const has = marks.has(ply);
        noteInput.value = has ? marks.get(ply) : '';
        markBtn.textContent = has ? 'Save note' : 'Mark this move';
        markBtn.disabled = ply === 0;
        noteInput.disabled = ply === 0;
        unmarkBtn.hidden = !has;
      }

      function saveMark() {
        if (!parsed || ply === 0) return;
        marks.set(ply, noteInput.value.trim());
        renderMarks();
        syncMarkControls();
      }

      function removeMark(p) {
        marks.delete(p);
        renderMarks();
        syncMarkControls();
      }

      function markObj(p) {
        const m = parsed.moves[p - 1];
        return { ply: p, san: m.san, color: m.color, moveNumber: m.moveNumber, fen: m.fen, note: marks.get(p) || '' };
      }

      function marksText() {
        return [...marks.keys()].sort((a, b) => a - b).map(p => formatMark(markObj(p))).join('\n');
      }

      function renderMarks() {
        clear(marksEl);
        moveListEl.querySelectorAll('.gm-mv').forEach(b => b.classList.toggle('marked', marks.has(Number(b.getAttribute('data-ply')))));
        const keys = [...marks.keys()].sort((a, b) => a - b);
        if (tabBtns.marks) tabBtns.marks.textContent = keys.length ? 'Marks (' + keys.length + ')' : 'Marks';
        if (!keys.length) {
          marksEl.appendChild(h('li', null, h('span', { class: 'gm-mk-text', text: 'No marked moves yet. Step to a move and press “Mark this move”.' })));
        }
        for (const p of keys) {
          const m = parsed.moves[p - 1];
          marksEl.appendChild(h('li', null,
            h('div', { class: 'gm-mk-text' },
              h('div', { class: 'gm-mk-move', text: m.moveNumber + (m.color === 'w' ? '. ' : '... ') + m.san + ' (' + sideName(m.color) + ')' }),
              marks.get(p) ? h('div', { text: marks.get(p) }) : null),
            h('button', { type: 'button', class: 'gm-btn', text: 'Go', 'aria-label': 'Go to move ' + m.san, onclick: () => goto(p) }),
            own ? h('button', { type: 'button', class: 'gm-btn', text: 'Drill', 'aria-label': 'Make a drill from ' + m.san, onclick: () => { goto(p); openDrill(); } }) : '',
            h('button', { type: 'button', class: 'gm-btn', text: 'Remove', 'aria-label': 'Remove mark on ' + m.san, onclick: () => removeMark(p) })));
        }
        copyBtn.disabled = keys.length === 0;
        clear(fallbackBox); fallbackBox.hidden = true;
      }

      function showFallback(text) {
        clear(fallbackBox);
        const box = h('textarea', { readonly: true, 'aria-label': 'Marked moves, selected for copying', style: 'min-height:110px' });
        box.value = text;
        fallbackBox.appendChild(h('p', { class: 'gm-hint', text: 'Copying isn’t available here. The text is selected below: copy it by hand.' }));
        fallbackBox.appendChild(box);
        fallbackBox.hidden = false;
        box.focus();
        box.select();
        try { if (document.execCommand) document.execCommand('copy'); } catch (e) { /* ignore */ }
      }

      function copyMarks() {
        const text = marksText();
        if (!text) return;
        const done = msg => { copyStatus.textContent = msg; timers.later(() => { copyStatus.textContent = ''; }, 2200); };
        // call clipboard.writeText directly from the click handler (no await before it)
        try {
          if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(text).then(() => done('Copied'), () => showFallback(text));
            return;
          }
        } catch (e) { /* fall through */ }
        showFallback(text);
      }

      function onKey(e) {
        if (dead || !parsed || e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
        if (isTypingTarget(e.target) || (board && board.promoOpen)) return;
        if (e.key === 'ArrowRight') { e.preventDefault(); stepOrGo(+1); }
        else if (e.key === 'ArrowLeft') { e.preventDefault(); stepOrGo(-1); }
        else if (e.key === 'Home') { e.preventDefault(); goto(0); }
        else if (e.key === 'End') { e.preventDefault(); goto(parsed.moves.length); }
      }
      document.addEventListener('keydown', onKey);
      if (lastPgnText) { ta.value = lastPgnText; load(); }

      return {
        destroy() {
          if (dead) return;
          dead = true;
          document.removeEventListener('keydown', onKey);
          anaToken++; anaCancel = true;
          try { getEngine().stop(); } catch (e) { /* ignore */ }
          if (coachHandle) { coachHandle.destroy(); coachHandle = null; }
          timers.destroy();
          if (board) board.destroy();
          if (root.parentNode) root.parentNode.removeChild(root);
        },
        // for tests and for the shell if it ever wants to preload a game
        loadPgn(text) { ta.value = text; load(); return !!parsed; },
        marksText: () => (parsed ? marksText() : ''),
        analysis: () => analysis,
      };
    },
  };
}
