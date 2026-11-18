// Lesson card (body + worked example board) and the static mini board used for thumbnails.

import { GmBoard } from './board.js';
import { installCss } from './css.js';
import { h, Timers, safe, clear } from './dom.js';
import { START_FEN, uciLine, sanLineToUci, turnOfFen, opposite, colorWord, tryMove, formatSanLine, createPuzzleMachine } from './logic.js';
import { intentOrientation } from './drills.js';

/**
 * renderLesson(game, card, container, ctx): card is a lesson_cards.json entry {title, body, example:{fen, solution, notation, caption}}.
 * The title is drawn only when ctx.showTitle is true (the shell normally shows the module title itself).
 * Returns {destroy}.
 */
export function renderLesson(game, card, container, ctx = {}) {
  const deps = game.deps;
  installCss(ctx.theme);
  const root = h('div', { class: 'gm-chess gm-lesson' });
  container.appendChild(root);
  const timers = new Timers();
  let board = null;
  const snd = safe(k => ctx.sound && ctx.sound(k));

  if (ctx.showTitle && card.title) root.appendChild(h('h3', { class: 'gm-lesson-title', text: card.title }));
  if (!ctx.noBody) String(card.body || '').split(/\n\s*\n/).map(s => s.trim()).filter(Boolean).forEach(par => root.appendChild(h('p', { text: par })));

  const ex = card.example;
  if (ex && ex.fen && deps && deps.Chess) {
    let items = [];
    try {
      const ucis = ex.notation === 'san' ? sanLineToUci(deps.Chess, ex.fen, ex.solution) : ex.solution;
      items = uciLine(deps.Chess, ex.fen, ucis);
    } catch (e) { items = []; }
    // uci examples come from Lichess puzzles: the first move is the opponent's, so the board faces the other side
    const turn = turnOfFen(ex.fen);
    const orientation = colorWord(ex.notation === 'san' ? turn : opposite(turn));
    board = new GmBoard(deps, root, { fen: ex.fen, orientation, theme: ctx.theme, subtle: ctx.subtleTexture, calm: ctx.calm, interactive: false });
    let k = 0;
    // the caption explains the solution, so it stays hidden until the last move is shown
    const caption = ex.caption ? h('div', { class: 'gm-caption', text: ex.caption }) : null;
    const stepLabel = h('span', { class: 'gm-step' });
    const back = h('button', { type: 'button', class: 'gm-btn', 'aria-label': 'Previous move', text: '◀ Back' });
    const next = h('button', { type: 'button', class: 'gm-btn primary', 'aria-label': 'Next move', text: 'Next ▶' });
    const reset = h('button', { type: 'button', class: 'gm-btn', 'aria-label': 'Back to the start', text: '↺ Start' });
    const go = (n, animated = true, sound = false) => {
      k = Math.max(0, Math.min(items.length, n));
      board.setPosition(k === 0 ? ex.fen : items[k - 1].fenAfter, animated);
      if (k === 0) board.clearLast(); else board.showLast(items[k - 1].from, items[k - 1].to);
      if (sound && k > 0) snd(items[k - 1].captured ? 'capture' : 'move');
      back.disabled = k === 0; reset.disabled = k === 0; next.disabled = k === items.length;
      if (caption) caption.hidden = items.length > 0 && k !== items.length;
      stepLabel.textContent = items.length ? (k === 0 ? 'Start position' : 'Move ' + k + ' of ' + items.length + ': ' + items[k - 1].san) : '';
    };
    back.addEventListener('click', () => go(k - 1, true, true));
    next.addEventListener('click', () => go(k + 1, true, true));
    reset.addEventListener('click', () => go(0, true));
    if (items.length) root.appendChild(h('div', { class: 'gm-ctrls' }, back, next, reset, stepLabel));
    if (caption) root.appendChild(caption);
    go(0, false);
  }

  return {
    destroy() {
      timers.destroy();
      if (board) board.destroy();
      if (root.parentNode) root.parentNode.removeChild(root);
    },
  };
}

/** What a mini board shows for a drill: {fen, orientation, last:[from,to]|null}. Needs chess.js. */
export function miniView(Chess, drill) {
  const p = drill.payload;
  const playSans = sans => {
    const g = new Chess();
    let last = null;
    for (const s of sans) { const m = g.move(s); last = [m.from, m.to]; }
    return { fen: g.fen(), last };
  };
  switch (drill.type) {
    case 'tactic':
    case 'mate': {
      const g = new Chess(p.fen);
      const m = g.move({ from: p.moves[0].slice(0, 2), to: p.moves[0].slice(2, 4), promotion: p.moves[0][4] });
      return { fen: g.fen(), orientation: colorWord(g.turn()), last: [m.from, m.to] };
    }
    case 'endgame':
    case 'ownGame':
      return { fen: p.fen, orientation: colorWord(turnOfFen(p.fen)), last: null };
    case 'openingRecognition': {
      const r = playSans(p.moves);
      return { fen: r.fen, orientation: p.side === 'black' ? 'black' : 'white', last: r.last };
    }
    case 'openingIntent': {
      const r = playSans(p.moves);
      return { fen: r.fen, orientation: intentOrientation(p.question), last: r.last };
    }
    case 'repertoire': {
      const r = playSans(p.moves);
      return { fen: r.fen, orientation: p.side === 'black' ? 'black' : 'white', last: r.last };
    }
    default:
      return { fen: START_FEN, orientation: 'white', last: null };
  }
}

/** Small static board, no input. Returns {destroy}. */
export function renderMini(game, drill, container, ctx = {}) {
  const deps = game.deps;
  if (!deps) throw new Error('chess: init(deps) has not been called');
  const v = miniView(deps.Chess, drill);
  const board = new GmBoard(deps, container, {
    fen: v.fen, orientation: v.orientation, theme: ctx.theme, subtle: ctx.subtleTexture, calm: ctx.calm,
    mini: true, interactive: false, coordinates: false, animationMs: 0,
  });
  if (v.last) board.showLast(v.last[0], v.last[1]);
  return { destroy: () => board.destroy() };
}

// ---------------------------------------------------------------- motif lessons

/**
 * Facts about a motif example, computed with chess.js (never typed in by hand):
 * {startFen, setupSan, solver:'white'|'black', solution:[san...], line} where startFen is the position after the
 * opponent's setup move (moves[0]) and `solution` is the SAN of moves[1..]. Returns null if the line is not legal.
 */
export function describeMotifExample(Chess, ex) {
  try {
    const g = new Chess(ex.fen);
    const m0 = tryMove(g, ex.moves[0]);
    if (!m0) return null;
    const startFen = g.fen();
    const solver = colorWord(g.turn());
    const items = uciLine(Chess, startFen, ex.moves.slice(1));
    return { startFen, setupSan: m0.san, setupMove: [m0.from, m0.to], solver, solution: items.map(i => i.san), line: formatSanLine(items), items };
  } catch (e) { return null; }
}

/**
 * Plan for the "Show me" walk: [{upto, san, text}] where `upto` is an index into ex.moves (the last move shown at
 * that stop) and text comes from ex.steps (a step's `ply` is the index into ex.moves it explains). Falls back to one
 * stop per solver move when steps are missing. The last stop always runs to the end of the line.
 */
export function motifShowPlan(ex, items) {
  const n = ex.moves.length;
  const steps = (ex.steps || []).filter(s => s && Number.isInteger(s.ply) && s.ply >= 1 && s.ply < n).sort((a, b) => a.ply - b.ply);
  let plan = steps.map(s => ({ upto: s.ply, text: s.text || '' }));
  if (!plan.length) plan = ex.moves.map((_, i) => i).filter(i => i >= 1 && i % 2 === 1).map(i => ({ upto: i, text: '' }));
  if (plan.length) plan[plan.length - 1].upto = n - 1;
  let prev = 0;
  return plan.map(p => {
    const seg = items.slice(prev, p.upto);       // items[i] is moves[i + 1]
    prev = p.upto;
    return { upto: p.upto, text: p.text, items: seg, san: seg.map(i => i.san).join(' ') };
  });
}

/**
 * renderMotifExample(game, ex, container, ctx): one worked example of a motif lesson (content/motif_lessons.json).
 * Board starts in the position after the opponent's setup move. "Try it": the player makes the move on the board
 * (any sequence the puzzle machine accepts, retry allowed). "Show me": steps through the solution with each step's text.
 * ctx.onState({mode:'look'|'try'|'show', step, solved}) is called on every change. Returns {destroy, tryIt, showMe, state}.
 */
export function renderMotifExample(game, ex, container, ctx = {}) {
  const deps = game.deps;
  if (!deps) throw new Error('chess: init(deps) has not been called');
  installCss(ctx.theme);
  const Chess = deps.Chess;
  const info = describeMotifExample(Chess, ex);
  if (!info) throw new Error('motif example is not a legal line: ' + (ex && ex.puzzleId));
  const root = h('div', { class: 'gm-chess gm-motif' });
  container.appendChild(root);
  const timers = new Timers();
  const snd = safe(k => ctx.sound && ctx.sound(k));
  const onState = safe(s => ctx.onState && ctx.onState(s));
  const solverCode = info.solver === 'white' ? 'w' : 'b';
  const plan = motifShowPlan(ex, info.items);
  const board = new GmBoard(deps, root, {
    fen: info.startFen, orientation: info.solver, theme: ctx.theme, subtle: ctx.subtleTexture, calm: ctx.calm,
    interactive: true, animationMs: ctx.fastMode ? 140 : 260,
  });
  board.showLast(info.setupMove[0], info.setupMove[1]);

  const status = h('div', { class: 'gm-statusline', 'aria-live': 'polite' });
  const ctrls = h('div', { class: 'gm-ctrls' });
  const look = h('div', { class: 'gm-look' }, h('div', { class: 'gm-look-h', text: 'Look first' }), h('p', { text: ex.lookFirst || '' }));
  const stepBox = h('div', { class: 'gm-stepbox', 'aria-live': 'polite' });
  root.append(status, ctrls, look, stepBox);

  let mode = 'look', step = 0, solved = false, machine = null, inputOn = false, dead = false;
  const say = t => { status.textContent = t || ''; };
  const emit = () => onState({ mode, step, solved });
  // controls are rebuilt in place, so a double tap would hit the next button: ignore taps within 350 ms of the last one
  let lastTap = 0;
  const btn = (label, fn, primary, extra) => h('button', { type: 'button', class: 'gm-btn' + (primary ? ' primary' : ''), onclick: e => { const t = Date.now(); if (t - lastTap < 350) return; lastTap = t; fn(e); }, ...(extra || {}), text: label });

  function drawCtrls() {
    clear(ctrls);
    if (mode === 'show') {
      const back = btn('◀ Back', () => goStep(step - 1), false, { 'aria-label': 'Previous step' });
      const next = btn('Next ▶', () => goStep(step + 1), true, { 'aria-label': 'Next step' });
      back.disabled = step === 0; next.disabled = step >= plan.length;
      ctrls.append(back, next, btn('Try it', () => startTry()), h('span', { class: 'gm-step', text: step === 0 ? 'Start position' : 'Step ' + step + ' of ' + plan.length }));
    } else {
      ctrls.append(btn(mode === 'try' ? 'Start over' : 'Try it', () => startTry(), mode === 'look'), btn('Show me', () => showMe(), mode !== 'look' && solved));
    }
  }

  function resetBoard() {
    board.setAccepting(false); board.clearHint();
    board.setPosition(info.startFen, false);
    board.clearLast(); board.showLast(info.setupMove[0], info.setupMove[1]);
  }

  function startTry() {
    if (dead) return;
    mode = 'try'; step = 0; solved = false;
    clear(stepBox);
    machine = createPuzzleMachine(Chess, { fen: ex.fen, moves: ex.moves });
    machine.setup();
    resetBoard();
    if (!inputOn) {
      board.enableInput({ color: solverCode, getMoves: () => machine.chess.moves({ verbose: true }), onMove: u => onUserMove(u) });
      inputOn = true;
    }
    board.setAccepting(true);
    say((info.solver === 'white' ? 'White' : 'Black') + ' to move. Make your move on the board.');
    drawCtrls(); emit();
  }

  function onUserMove(uci) {
    if (dead || mode !== 'try' || !machine) return;
    board.setAccepting(false); board.clearHint();
    const r = machine.userMove(uci);
    if (r.type !== 'correct' && r.type !== 'wrong') { board.setPosition(machine.fen(), true); board.setAccepting(true); return; }
    const mv = r.move;
    board.setPosition(r.fenAfterMove, true); board.clearLast();
    snd(mv.captured ? 'capture' : 'move');
    if (r.type === 'correct') {
      board.flash([mv.from, mv.to], 'good');
      if (r.done) {
        board.showLast(mv.from, mv.to);
        solved = true;
        say('Correct: ' + mv.san + '. Tap "Show me" to read why it works.');
        snd('good'); drawCtrls(); emit();
      } else {
        say('Correct: ' + mv.san + '. Keep going.');
        timers.later(() => {
          board.setPosition(r.reply.fenAfter, true); board.showLast(r.reply.move.from, r.reply.move.to);
          snd(r.reply.move.captured ? 'capture' : 'move');
          timers.later(() => { board.setAccepting(true); say('Your move again.'); }, 300);
        }, 480);
      }
      return;
    }
    board.flash([mv.from, mv.to], 'bad');
    snd('bad');
    say(mv.san + ' is not the move this example is about. Try again, or tap "Show me".');
    timers.later(() => { if (mode === 'try') startTry(); }, 1300);
  }

  function goStep(k, animated = true) {
    step = Math.max(0, Math.min(plan.length, k));
    board.setAccepting(false); board.clearHint(); board.clearLast();
    clear(stepBox);
    if (step === 0) {
      board.setPosition(info.startFen, animated);
      board.showLast(info.setupMove[0], info.setupMove[1]);
    } else {
      const p = plan[step - 1];
      const last = info.items[p.upto - 1];
      board.setPosition(last.fenAfter, animated);
      board.showLast(last.from, last.to);
      snd(last.captured ? 'capture' : 'move');
      stepBox.append(h('div', { class: 'gm-step-san', text: formatSanLine(p.items) }), p.text ? h('p', { text: p.text }) : null);
    }
    drawCtrls(); emit();
  }

  function showMe() {
    if (dead) return;
    mode = 'show';
    say('The solution, one step at a time.');
    machine = null;
    goStep(plan.length ? 1 : 0, false);
    say('The solution, one step at a time.');
  }

  drawCtrls();
  say((info.solver === 'white' ? 'White' : 'Black') + ' to move. Look at the board, then try it or tap "Show me".');
  emit();

  return {
    destroy() {
      if (dead) return;
      dead = true; timers.destroy(); board.destroy();
      if (root.parentNode) root.parentNode.removeChild(root);
    },
    tryIt: startTry,
    showMe,
    state: () => ({ mode, step, solved }),
  };
}

// ---------------------------------------------------------------- coach tools (chess.js)

const UCI_RE = /^[a-h][1-8][a-h][1-8][qrbn]?$/;

/** Try one move given as SAN or UCI. Returns the chess.js move or null. */
function anyMove(g, text) {
  const t = String(text).trim();
  if (!t) return null;
  if (UCI_RE.test(t)) {
    const m = tryMove(g, t);
    if (m) return m;
  }
  try { return g.move(t); } catch (e) { return null; }
}

/** play_line: play `moves` (SAN or UCI) from `fen`. Never throws. */
export function playLine(Chess, input) {
  const { fen, moves } = input || {};
  let g;
  try { g = new Chess(String(fen)); } catch (e) { return { ok: false, error: 'That FEN is not a valid position.' }; }
  if (!Array.isArray(moves)) return { ok: false, error: 'moves must be a list of moves in SAN or UCI.' };
  const played = [];
  for (let i = 0; i < moves.length; i++) {
    const m = anyMove(g, moves[i]);
    if (!m) {
      return { ok: false, error: 'Move ' + (i + 1) + ' ("' + moves[i] + '") is not legal here.', played, fenAtError: g.fen(), legalMoves: g.moves().slice(0, 80) };
    }
    played.push(m.san);
  }
  return {
    ok: true, played, finalFen: g.fen(), sideToMove: g.turn() === 'w' ? 'white' : 'black',
    inCheck: g.inCheck(), checkmate: g.isCheckmate(), stalemate: g.isStalemate(), draw: g.isDraw(),
  };
}

/** legal_moves: every legal move in `fen` as SAN. Never throws. */
export function legalMoves(Chess, input) {
  let g;
  try { g = new Chess(String((input || {}).fen)); } catch (e) { return { ok: false, error: 'That FEN is not a valid position.' }; }
  const moves = g.moves();
  return { ok: true, sideToMove: g.turn() === 'w' ? 'white' : 'black', count: moves.length, moves, inCheck: g.inCheck(), checkmate: g.isCheckmate(), stalemate: g.isStalemate() };
}

/** The two coach tools in the shape src/ui/coach.js expects: {name, description, inputSchema, execute}. */
export function chessCoachTools(Chess) {
  return [
    {
      name: 'play_line',
      description: 'Play a sequence of moves from a position with chess.js and report whether each is legal, the SAN of each move, the final FEN, and whether it ends in check or checkmate. Use it to check any line before you state it.',
      inputSchema: { type: 'object', properties: { fen: { type: 'string', description: 'Starting position as FEN.' }, moves: { type: 'array', items: { type: 'string' }, description: 'Moves in SAN (Nf3) or UCI (g1f3), in order.' } }, required: ['fen', 'moves'] },
      execute: input => playLine(Chess, input),
    },
    {
      name: 'legal_moves',
      description: 'List every legal move (SAN) for the side to move in a position, so you never suggest an illegal move.',
      inputSchema: { type: 'object', properties: { fen: { type: 'string', description: 'Position as FEN.' } }, required: ['fen'] },
      execute: input => legalMoves(Chess, input),
    },
  ];
}
