// Play the computer: one game on a full board against Stockfish, weakened to the user's rating (cpu.js chooses among
// the engine's candidate moves). The shell's screen owns the rating, saving and the end-of-game panel; this file owns
// the board, the clocks and the moves.
//
//   const g = renderPlay(game, container, ctx)
//   ctx: theme, calm, sound(k), state (a snapshot from g.state() to carry on a paused game, or a new game's
//        {userColor:'w'|'b', rating, clock}), helpOn() -> bool, onEnd(record, panelHost)
//   g: {destroy(), state(), noteHelp(), resign()}
//   record: {userColor, rating, clock, sans, result, reason, helpUsed, startedAt, endedAt, pgn}

import { GmBoard, boardHelpOn } from './board.js';
import { h, clear, Timers, safe } from './dom.js';
import { installCss } from './css.js';
import { getEngine } from './engine.js';
import { figurine } from './figurine.js';
import * as cpu from './cpu.js';

const other = c => (c === 'w' ? 'b' : 'w');

/** Whether `color` still has enough material to mate (for a time forfeit: no mating material means a draw). */
export function canMate(chess, color) {
  let minors = 0, heavy = 0;
  for (const row of chess.board()) for (const p of row) {
    if (!p || p.color !== color || p.type === 'k') continue;
    if (p.type === 'n' || p.type === 'b') minors++; else heavy++;
  }
  return heavy > 0 || minors > 1;
}

export function newPlayState({ userColor, rating, clock }) {
  const clk = cpu.clockById(clock);
  const ms = clk.min ? clk.min * 60000 : null;
  return { userColor: userColor === 'b' ? 'b' : 'w', rating: Math.round(rating), clock: clk.id, sans: [], clocks: { w: ms, b: ms }, helpUsed: false, startedAt: Date.now() };
}

export function renderPlay(game, container, ctx = {}) {
  const deps = game.deps;
  if (!deps) throw new Error('chess: init(deps) has not been called');
  const Chess = deps.Chess;
  installCss(ctx.theme);
  const snd = safe(k => ctx.sound && ctx.sound(k));
  const helpOn = () => (ctx.helpOn ? !!ctx.helpOn() : boardHelpOn());
  const s = JSON.parse(JSON.stringify(ctx.state && ctx.state.sans ? ctx.state : newPlayState(ctx.state || {})));
  const clk = cpu.clockById(s.clock);
  const chess = new Chess();
  for (const san of s.sans) chess.move(san);
  const you = s.userColor;
  const str = cpu.strength(s.rating);
  const timers = new Timers();
  let dead = false, over = null, token = 0, tick = null, last = 0, confirmResign = false;

  const root = h('div', { class: 'gm-chess gm-play' + (ctx.calm ? ' gm-calm' : '') });
  container.appendChild(root);
  const clockEl = () => h('span', { class: 'gm-clock', role: 'timer', 'aria-live': 'off' });
  const themClock = clockEl(), youClock = clockEl();
  const them = h('div', { class: 'gm-player them' }, h('span', { class: 'gm-pname', text: `Computer · ${s.rating}` }), clk.min ? themClock : null);
  const me = h('div', { class: 'gm-player you' }, h('span', { class: 'gm-pname', text: 'You' }), clk.min ? youClock : null);
  const boardHost = h('div', { class: 'gm-play-board' });
  const status = h('div', { class: 'gm-statusline', 'aria-live': 'polite' });
  const moves = h('div', { class: 'gm-play-moves', 'aria-label': 'Moves' });
  const resignBtn = h('button', { type: 'button', class: 'gm-btn', text: 'Resign', onclick: () => onResign() });
  const ctrls = h('div', { class: 'gm-ctrls' }, resignBtn);
  const panel = h('div', { class: 'gm-play-end' });
  root.append(them, boardHost, me, status, moves, ctrls, panel);

  const board = new GmBoard(deps, boardHost, { fen: chess.fen(), orientation: you === 'w' ? 'white' : 'black', theme: ctx.theme, calm: ctx.calm, interactive: true });
  const lastMove = chess.history({ verbose: true }).slice(-1)[0];
  if (lastMove) board.showLast(lastMove.from, lastMove.to);
  board.enableInput({ color: you, getMoves: () => (over ? [] : chess.moves({ verbose: true })), onMove: u => onUserMove(u) });

  const say = t => { status.textContent = t || ''; };
  function drawMoves() {
    const parts = s.sans.map((san, i) => (i % 2 === 0 ? `${i / 2 + 1}. ` : '') + figurine(san));
    moves.textContent = parts.join(' ');
    moves.scrollLeft = moves.scrollWidth;
  }
  function drawClocks() {
    if (!clk.min) return;
    themClock.textContent = cpu.fmtClock(s.clocks[other(you)]);
    youClock.textContent = cpu.fmtClock(s.clocks[you]);
    const run = !over && tick ? chess.turn() : null;
    themClock.classList.toggle('run', run === other(you));
    youClock.classList.toggle('run', run === you);
    themClock.classList.toggle('low', s.clocks[other(you)] < 20000);
    youClock.classList.toggle('low', s.clocks[you] < 20000);
  }

  // ---- clocks ----
  function startClock() {
    if (!clk.min || tick || over || dead) return;
    last = Date.now();
    tick = setInterval(step, 100);
    drawClocks();
  }
  function stopClock() { if (tick) { step(); clearInterval(tick); tick = null; } drawClocks(); }
  function step() {
    if (!clk.min || over || dead) return;   // no clock: nothing to charge, and no flag
    const now = Date.now(), side = chess.turn();
    s.clocks[side] -= now - last;
    last = now;
    if (s.clocks[side] <= 0) {
      s.clocks[side] = 0;
      if (canMate(chess, other(side))) finish(side === 'w' ? '0-1' : '1-0', 'time');
      else finish('1/2-1/2', 'timeout with no mating material');
      return;
    }
    drawClocks();
  }
  function addIncrement(side) { if (clk.min) s.clocks[side] += clk.inc * 1000; }

  // ---- turns ----
  function next() {
    if (over || dead) return;
    const end = cpu.gameOver(chess);
    if (end) return finish(end.result, end.reason);
    startClock();
    if (chess.turn() === you) {
      if (helpOn()) s.helpUsed = true;
      board.setAccepting(true);
      say(chess.inCheck() ? 'Check. Your move.' : 'Your move.');
    } else {
      board.setAccepting(false);
      computerMove();
    }
  }

  function onUserMove(uci) {
    if (over || dead || chess.turn() !== you) return;
    step();                       // charge the thinking time before the turn changes (may flag)
    if (over) return;
    let mv = null;
    try { mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }); } catch (e) { mv = null; }
    if (!mv) { board.setPosition(chess.fen(), true); return; }
    played(mv);
  }

  function played(mv) {
    addIncrement(mv.color);
    s.sans.push(mv.san);
    board.setPosition(chess.fen(), true);
    board.showLast(mv.from, mv.to);
    snd(mv.captured ? 'capture' : 'move');
    drawMoves();
    confirmResign = false; resignBtn.textContent = 'Resign';
    next();
  }

  function computerMove() {
    const my = ++token;
    say('The computer is thinking…');
    const t0 = Date.now();
    const fen = chess.fen();
    const legal = chess.moves({ verbose: true }).map(m => m.from + m.to + (m.promotion || ''));
    getEngine().analyse(fen, { movetime: str.movetime, depth: str.depth, multipv: str.multipv }).then(res => {
      if (dead || over || my !== token) return;
      const uci = cpu.pickMove(res.lines, chess.turn(), legal, str) || res.bestmove;
      const wait = Math.max(0, 450 - (Date.now() - t0));
      timers.later(() => {
        if (dead || over || my !== token || chess.fen() !== fen) return;
        step();
        if (over) return;
        let mv = null;
        try { mv = chess.move({ from: uci.slice(0, 2), to: uci.slice(2, 4), promotion: uci[4] || undefined }); } catch (e) { mv = null; }
        if (!mv) { mv = chess.move(chess.moves()[0]); }
        played(mv);
      }, wait);
    }).catch(err => {
      if (dead || over || my !== token || (err && err.cancelled)) return;
      stopClock();
      say("The computer couldn't move. The engine didn't answer.");
      clear(panel);
      panel.append(h('button', { type: 'button', class: 'gm-btn primary', text: 'Try again', onclick: () => { clear(panel); next(); } }));
    });
  }

  function onResign() {
    if (over || dead) return;
    if (!confirmResign) {
      confirmResign = true; resignBtn.textContent = 'Tap again to resign';
      timers.later(() => { confirmResign = false; if (!over) resignBtn.textContent = 'Resign'; }, 3000);
      return;
    }
    finish(you === 'w' ? '0-1' : '1-0', 'resignation');
  }

  function finish(result, reason) {
    if (over) return;
    over = { result, reason };
    token++;
    if (tick) { clearInterval(tick); tick = null; }
    try { getEngine().stop(); } catch (e) { /* ignore */ }
    board.setAccepting(false);
    drawClocks();
    resignBtn.hidden = true;
    say(cpu.resultLine(result, reason, you) + '.');
    const sc = cpu.userScore(result, you);
    if (sc !== 0.5) snd(sc === 1 ? 'good' : 'bad');
    const rec = {
      userColor: you, rating: s.rating, clock: s.clock, sans: s.sans.slice(), result, reason, helpUsed: !!s.helpUsed,
      startedAt: s.startedAt, endedAt: Date.now(),
    };
    rec.pgn = cpu.buildPgn(Chess, { ...rec, at: s.startedAt, name: ctx.playerName });
    clear(panel);
    try { ctx.onEnd && ctx.onEnd(rec, panel); } catch (e) { if (typeof console !== 'undefined') console.error(e); }
  }

  drawMoves();
  drawClocks();
  next();

  return {
    /** A snapshot to carry on later (clocks stopped at this moment); null once the game is over. */
    state() { if (over) return null; if (tick) step(); return JSON.parse(JSON.stringify(s)); },
    /** Board help was switched on: during the user's turn that counts as using it. */
    noteHelp() { if (!over && helpOn() && chess.turn() === you) s.helpUsed = true; },
    resign() { confirmResign = true; onResign(); },
    get over() { return over; },
    destroy() {
      if (dead) return;
      if (tick) { step(); clearInterval(tick); tick = null; }
      dead = true; token++;
      try { getEngine().stop(); } catch (e) { /* ignore */ }
      timers.destroy();
      board.destroy();
      if (root.parentNode) root.parentNode.removeChild(root);
    },
  };
}
