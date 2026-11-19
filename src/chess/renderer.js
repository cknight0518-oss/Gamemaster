// Drill renderers: one class per drill type. Each calls onResult({correct, timeMs, detail}) exactly once, at the
// moment the verdict is known; any demonstration (solution playing out, book line) continues afterwards and is
// cancelled cleanly by destroy() or skipDemo().
//
// detail = {movesPlayed:[uci], failedAt: ply index | null, choice: idx | [i,j] | null, hinted?: true, feedback: {...}, ...}
// detail.feedback = {title, body:[string], fine?: string}: the explanation text, also drawn inside the container
// unless ctx.feedbackInRenderer === false. Moves in it are in figurines.
// detail.sheet = {your, book}: SAN (or a short label) for the session scoresheet.

import { GmBoard } from './board.js';
import { installCss } from './css.js';
import { h, Timers, safe, clear } from './dom.js';
import {
  START_FEN, createPuzzleMachine, createRepertoireMachine, gradeEndgame, gradeRecognition, gradeIntent,
  sanLineToUci, uciLine, formatSanLine, formatSanMoves, sideName, colorWord, turnOfFen, tryMove,
} from './logic.js';
import { intentOrientation } from './drills.js';
import { gradeOwnGame, ownFeedback } from './owndrills.js';
import { figurine, figurineLine } from './figurine.js';

const cap = s => (s ? s.charAt(0).toUpperCase() + s.slice(1) : s);
const clip = (s, n = 24) => { s = String(s == null ? '' : s); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };

// The instruction states the goal (mate, and in how many moves), never the pattern: naming a back-rank or
// smothered mate before the attempt gives half the solution away.
const PUZZLE_PROMPTS = {
  mateIn1: 'Find the checkmate in 1.',
  mateIn2: 'Find the checkmate in 2.',
  mateIn3: 'Find the checkmate in 3.',
};
const isMateTag = t => t === 'mate' || /Mate$/.test(t);

class Run {
  constructor(game, drill, container, onResult, ctx) {
    this.game = game;
    this.deps = game.deps;
    this.Chess = this.deps.Chess;
    this.drill = drill;
    this.p = drill.payload;
    this.ctx = ctx || {};
    this.onResult = onResult;
    this.timers = new Timers();
    this.dead = false;
    this.done = false;
    this.t0 = null;
    this.hinted = false;
    this.demo = null;
    this.board = null;
    this.fast = !!this.ctx.fastMode || this.ctx.mode === 'rush';
    this.snd = safe(k => this.ctx.sound && this.ctx.sound(k));
    this.vibrate = safe(ms => this.ctx.vibrate && this.ctx.vibrate(ms));
    this.status = safe((t, prompt) => this.ctx.onStatus && this.ctx.onStatus(t, prompt));
    installCss(this.ctx.theme);
    this.container = container;
    this.root = h('div', { class: 'gm-chess' + (this.ctx.calm ? ' gm-calm' : '') });
    container.appendChild(this.root);
    this.statusEl = null;
  }

  makeBoard(opts) {
    this.board = new GmBoard(this.deps, this.root, {
      theme: this.ctx.theme, calm: this.ctx.calm, help: this.ctx.mode !== 'rush' && this.ctx.mode !== 'placement', // no help where the score is a measurement
      animationMs: this.fast ? 140 : 260, ...opts,
    });
    this.statusEl = h('div', { class: 'gm-statusline', 'aria-live': 'polite' });
    this.root.appendChild(this.statusEl);
    return this.board;
  }

  say(text) { if (this.statusEl) this.statusEl.textContent = text || ''; }

  startClock() { if (!this.t0) this.t0 = Date.now(); }

  finish(correct, detail, fb) {
    if (this.done || this.dead) return;
    this.done = true;
    const timeMs = this.t0 ? Math.max(0, Date.now() - this.t0) : 0;
    if (this.hinted) detail.hinted = true;
    if (this.sheet) detail.sheet = this.sheet;
    detail.feedback = fb;
    if (this.ctx.feedbackInRenderer !== false && fb) this.renderFeedback(correct, fb);
    this.snd(correct ? 'good' : 'bad');
    this.onResult({ correct, timeMs, detail });
  }

  renderFeedback(correct, fb) {
    const body = [].concat(fb.body || []).filter(Boolean);
    const card = h('div', { class: 'gm-explain ' + (correct ? 'good' : 'bad'), role: 'status' },
      h('h4', { text: fb.title }),
      body.map(t => h('p', { text: t })),
      fb.fine ? h('div', { class: 'gm-fine', text: fb.fine }) : null);
    if (this.feedbackEl && this.feedbackEl.parentNode) this.feedbackEl.parentNode.removeChild(this.feedbackEl);
    this.feedbackEl = card;
    this.root.appendChild(card);
  }

  /** Play `ucis` from `startFen` on the board, one move per `gap` ms. If `revert` is set the board first returns to startFen. */
  playDemo(startFen, ucis, { gap, revert = false, after = 0 } = {}) {
    if (this.dead || !this.board) return;
    let items;
    try { items = uciLine(this.Chess, startFen, ucis); } catch (e) { return; }
    const g = gap || (this.fast ? 420 : 800);
    const demo = { ids: [], active: items.length > 0, final: items.length ? items[items.length - 1] : null, startFen };
    this.demo = demo;
    if (revert) { this.board.setPosition(startFen, true); this.board.clearLast(); }
    const lead = (revert ? 450 : 0) + after;
    items.forEach((it, i) => {
      demo.ids.push(this.timers.later(() => {
        this.board.setPosition(it.fenAfter, true);
        this.board.showLast(it.from, it.to);
        this.snd(it.captured ? 'capture' : 'move');
        if (i === items.length - 1) demo.active = false;
      }, lead + i * g));
    });
  }

  skipDemo() {
    const d = this.demo;
    if (!d || !d.active || this.dead) return false;
    d.ids.forEach(id => this.timers.cancel(id));
    d.active = false;
    if (d.final) { this.board.setPosition(d.final.fenAfter, false); this.board.showLast(d.final.from, d.final.to); }
    return true;
  }

  /** SAN of `uci` played from `fen`, or null. */
  sanAt(fen, uci) { try { const m = uci && tryMove(new this.Chess(fen), uci); return m ? m.san : null; } catch (e) { return null; } }

  /** After the result: play the solution again (this.replayLine = {fen, ucis}). */
  canReplay() { return !!(this.done && !this.dead && this.board && this.replayLine && this.replayLine.ucis.length); }
  replay() {
    if (!this.canReplay()) return false;
    const d = this.demo;
    if (d && d.active) { d.ids.forEach(id => this.timers.cancel(id)); d.active = false; }
    this.board.clearHint();
    this.playDemo(this.replayLine.fen, this.replayLine.ucis, { revert: true, gap: this.fast ? 420 : 700 });
    return true;
  }

  hint() { return false; }
  answer() { return false; }
  flip() { if (this.board) { this.board.flip(); return true; } return false; }

  destroy() {
    if (this.dead) return;
    this.dead = true;
    this.timers.destroy();
    if (this.board) this.board.destroy();
    if (this.root.parentNode) this.root.parentNode.removeChild(this.root);
  }

  handle() {
    return {
      destroy: () => this.destroy(),
      hint: () => this.hint(),
      flip: () => this.flip(),
      skipDemo: () => this.skipDemo(),
      answer: n => this.answer(n),
      replay: () => this.replay(),
      canReplay: () => this.canReplay(),
    };
  }
}

// ---------------------------------------------------------------- tactic / mate puzzles

class PuzzleRun extends Run {
  start() {
    const p = this.p;
    this.machine = createPuzzleMachine(this.Chess, p);
    this.solver = this.machine.solverColor;
    const board = this.makeBoard({ fen: p.fen, orientation: colorWord(this.solver), interactive: true });
    board.enableInput({ color: this.solver, getMoves: () => this.machine.chess.moves({ verbose: true }), onMove: u => this.onUserMove(u) });
    this.status(sideName(this.solver) + ' to move', this.prompt());
    this.timers.later(() => this.intro(), this.fast ? 220 : 420);
  }

  prompt() {
    const tags = this.drill.tags || [];
    for (const t of tags) if (PUZZLE_PROMPTS[t]) return PUZZLE_PROMPTS[t];
    if (tags.some(isMateTag)) return 'Find the checkmate.';
    return 'Find the best move.';
  }

  intro() {
    const r = this.machine.setup();
    this.setupFen = r.fenAfter;
    this.replayLine = { fen: r.fenAfter, ucis: this.p.moves.slice(1) };
    this.board.setPosition(r.fenAfter, true);
    this.board.showLast(r.move.from, r.move.to);
    this.snd(r.move.captured ? 'capture' : 'move');
    this.timers.later(() => this.beginTurn(), this.fast ? 200 : 380);
  }

  beginTurn() {
    if (this.done) return;
    this.startClock();
    this.board.setAccepting(true);
    this.status(sideName(this.solver) + ' to move', this.prompt());
  }

  solutionText() {
    try {
      const items = uciLine(this.Chess, this.p.fen, this.p.moves);
      return figurineLine(formatSanLine(items.slice(1)));
    } catch (e) { return ''; }
  }

  onUserMove(uci) {
    if (this.done) return;
    const b = this.board;
    b.setAccepting(false);
    b.clearHint();
    const r = this.machine.userMove(uci);
    if (r.type !== 'correct' && r.type !== 'wrong') { b.setPosition(this.machine.fen(), true); b.setAccepting(true); return; }
    const mv = r.move;
    if (!this.firstSan) this.firstSan = mv.san;
    b.setPosition(r.fenAfterMove, true);
    b.clearLast();
    this.snd(mv.captured ? 'capture' : 'move');
    if (r.type === 'correct') {
      b.flash([mv.from, mv.to], 'good');
      if (r.done) {
        this.sheet = { your: this.firstSan, book: this.sanAt(this.setupFen, this.p.moves[1]) };
        b.showLast(mv.from, mv.to);
        const line = this.solutionText();
        this.finish(true, this.machine.detail(), {
          title: r.alternativeMate ? 'Checkmate' : 'Correct',
          body: r.alternativeMate
            ? ['That is mate, a different mate from the one in the puzzle’s line, so it counts.', line ? 'The puzzle’s line: ' + line : '']
            : [line ? 'The line: ' + line : ''],
        });
      } else {
        this.timers.later(() => {
          b.setPosition(r.reply.fenAfter, true);
          b.showLast(r.reply.move.from, r.reply.move.to);
          this.snd(r.reply.move.captured ? 'capture' : 'move');
          this.timers.later(() => this.beginTurn(), this.fast ? 180 : 300);
        }, this.fast ? 300 : 480);
      }
      return;
    }
    // wrong move: the played squares stay tinted red, the book move's square outlined in chalk
    b.flash([mv.from, mv.to], 'bad');
    if (r.expected) b.showMiss(mv.from, mv.to, String(r.expected).slice(2, 4));
    this.sheet = { your: mv.san, book: this.sanAt(r.fenBefore, r.expected) };
    this.vibrate(60);
    const line = this.solutionText();
    this.finish(false, this.machine.detail(), {
      title: 'Not quite',
      body: ['The move ' + figurine(mv.san) + ' isn’t the one this puzzle wants.', line ? 'The puzzle’s line: ' + line : ''],
    });
    this.timers.later(() => {
      this.say('Here is the solution.');
      this.playDemo(r.fenBefore, this.machine.remaining(), { revert: true, gap: this.fast ? 420 : 800 });
    }, this.fast ? 500 : 900);
  }

  hint() {
    const exp = this.machine.expected();
    if (this.done || !exp || !this.board.accepting) return false;
    const square = exp.slice(0, 2);
    this.board.showHint(square);
    this.hinted = true;
    return { square };
  }
}

// ---------------------------------------------------------------- endgame

class EndgameRun extends Run {
  start() {
    const p = this.p;
    this.turn = turnOfFen(p.fen);
    let line = [];
    try { line = sanLineToUci(this.Chess, p.fen, p.line); } catch (e) { line = []; }
    this.lineUci = line;
    const board = this.makeBoard({ fen: p.fen, orientation: colorWord(this.turn), interactive: true });
    const legal = new this.Chess(p.fen).moves({ verbose: true });
    board.enableInput({ color: this.turn, getMoves: () => legal, onMove: u => this.onUserMove(u) });
    this.prompt = p.goal === 'win' ? 'Find the move that keeps the win.' : 'Find the move that holds the draw.';
    this.status(sideName(this.turn) + ' to move', this.prompt);
    this.timers.later(() => { this.startClock(); board.setAccepting(true); }, 120);
  }

  bookLineText() {
    try { return figurineLine(formatSanLine(uciLine(this.Chess, this.p.fen, this.lineUci))); } catch (e) { return ''; }
  }

  onUserMove(uci) {
    if (this.done) return;
    const p = this.p, b = this.board;
    b.setAccepting(false);
    b.clearHint();
    const probe = new this.Chess(p.fen);
    const mv = tryMove(probe, uci);
    if (!mv) { b.setPosition(p.fen, true); b.setAccepting(true); return; }
    const g = gradeEndgame(this.Chess, p, uci);
    b.setPosition(probe.fen(), true);
    this.snd(mv.captured ? 'capture' : 'move');
    b.flash([mv.from, mv.to], g.correct ? 'good' : 'bad');
    if (!g.correct) this.vibrate(60);
    const title = g.verdict === 'accepted' ? 'Correct' : g.verdict === 'plausible' ? 'A reasonable try' : g.verdict === 'other' ? 'Not the book move' : 'Not quite';
    const lineText = this.bookLineText();
    this.sheet = { your: mv.san, book: this.sanAt(p.fen, this.lineUci[0] || p.accepted[0]) };
    this.replayLine = { fen: p.fen, ucis: this.lineUci.slice() };
    this.finish(g.correct, { movesPlayed: [uci], failedAt: g.correct ? null : 0, choice: null, verdict: g.verdict }, {
      title,
      body: [g.message, p.note, lineText ? 'Book line: ' + lineText : ''],
      fine: p.verification ? 'Verification: ' + p.verification : '',
    });
    if (g.correct && this.fast) return;           // fast mode: no demonstration after a correct answer
    this.timers.later(() => {
      this.say('Book line');
      if (this.lineUci.length && this.lineUci[0] === uci) this.playDemo(probe.fen(), this.lineUci.slice(1), { gap: this.fast ? 420 : 800 });
      else this.playDemo(p.fen, this.lineUci, { revert: true, gap: this.fast ? 420 : 800 });
    }, this.fast ? 500 : 1000);
  }

  hint() {
    if (this.done || !this.board.accepting || !this.p.accepted.length) return false;
    const square = this.p.accepted[0].slice(0, 2);
    this.board.showHint(square);
    this.hinted = true;
    return { square };
  }
}

// ---------------------------------------------------------------- own games ("From your games")

// One move from a position in the user's own game, graded against the accepted list stored with the drill (see
// owndrills.js); then the engine's main line plays out. The prompt never names the theme: it is shown afterwards.
class OwnGameRun extends Run {
  start() {
    const p = this.p;
    this.turn = turnOfFen(p.fen);
    const board = this.makeBoard({ fen: p.fen, orientation: colorWord(this.turn), interactive: true });
    const legal = new this.Chess(p.fen).moves({ verbose: true });
    board.enableInput({ color: this.turn, getMoves: () => legal, onMove: u => this.onUserMove(u) });
    this.status(sideName(this.turn) + ' to move', 'A position from one of your games. Find the best move.');
    this.timers.later(() => { this.startClock(); board.setAccepting(true); }, 120);
  }

  onUserMove(uci) {
    if (this.done) return;
    const p = this.p, b = this.board;
    b.setAccepting(false);
    b.clearHint();
    const probe = new this.Chess(p.fen);
    const mv = tryMove(probe, uci);
    if (!mv) { b.setPosition(p.fen, true); b.setAccepting(true); return; }
    const g = gradeOwnGame(this.Chess, p, uci);
    b.setPosition(probe.fen(), true);
    this.snd(mv.captured ? 'capture' : 'move');
    b.flash([mv.from, mv.to], g.correct ? 'good' : 'bad');
    if (!g.correct) this.vibrate(60);
    const line = p.line && p.line.length ? p.line : [p.best || p.accepted[0]];
    this.sheet = { your: mv.san, book: this.sanAt(p.fen, p.best || p.accepted[0]) };
    this.replayLine = { fen: p.fen, ucis: line.slice() };
    this.finish(g.correct, { movesPlayed: [uci], failedAt: g.correct ? null : 0, choice: null, verdict: g.verdict }, ownFeedback(this.Chess, p, g));
    if (g.correct && this.fast) return;           // fast mode: no demonstration after a correct answer
    this.timers.later(() => {
      this.say('Engine line');
      if (line[0] === uci) this.playDemo(probe.fen(), line.slice(1), { gap: this.fast ? 420 : 800 });
      else this.playDemo(p.fen, line, { revert: true, gap: this.fast ? 420 : 800 });
    }, this.fast ? 500 : 1000);
  }

  hint() {
    if (this.done || !this.board.accepting) return false;
    const square = (this.p.best || this.p.accepted[0]).slice(0, 2);
    this.board.showHint(square);
    this.hinted = true;
    return { square };
  }
}

// ---------------------------------------------------------------- repertoire

class RepertoireRun extends Run {
  start() {
    const p = this.p;
    this.machine = createRepertoireMachine(this.Chess, p);
    this.mine = colorWord(this.machine.userColor);
    const board = this.makeBoard({ fen: START_FEN, orientation: this.mine, interactive: true });
    board.enableInput({ color: this.machine.userColor, getMoves: () => this.machine.chess.moves({ verbose: true }), onMove: u => this.onUserMove(u) });
    this.status('Your repertoire as ' + sideName(this.machine.userColor), p.against ? 'Against: ' + p.against : 'Play your line from memory.');
    const first = this.machine.start();
    this.playAutos(first, () => this.askUser(), this.fast ? 200 : 420);
  }

  /** Animate the opponent's moves that the machine already applied. */
  playAutos(list, then, firstDelay) {
    const gap = this.fast ? 300 : 520;
    if (!list.length) { this.timers.later(then, firstDelay != null ? Math.min(firstDelay, 160) : 60); return; }
    list.forEach((a, i) => {
      this.timers.later(() => {
        this.board.setPosition(a.fenAfter, true);
        this.board.showLast(a.from, a.to);
        this.snd(a.captured ? 'capture' : 'move');
        if (i === list.length - 1) this.timers.later(then, this.fast ? 160 : 260);
      }, (firstDelay || 0) + i * gap);
    });
  }

  askUser() {
    if (this.done) return;
    if (this.machine.done) { this.complete(); return; }
    this.startClock();
    this.board.setAccepting(true);
    const moveNo = Math.floor(this.machine.idx / 2) + 1;
    this.status('Your move as ' + sideName(this.machine.userColor), 'Move ' + moveNo + (this.p.against ? ' · ' + this.p.against : ''));
  }

  onUserMove(uci) {
    if (this.done) return;
    const b = this.board;
    b.setAccepting(false);
    b.clearHint();
    const r = this.machine.userMove(uci);
    if (r.type !== 'correct' && r.type !== 'wrong') { b.setPosition(this.machine.fen(), true); b.setAccepting(true); return; }
    const mv = r.move;
    b.setPosition(r.fenAfterMove, true);
    b.clearLast();
    this.snd(mv.captured ? 'capture' : 'move');
    if (r.type === 'correct') {
      b.flash([mv.from, mv.to], 'good');
      this.say('');
      this.playAutos(r.auto, () => this.askUser(), this.fast ? 250 : 420);
      return;
    }
    // wrong: flash, take the move back, show the book move, play it, carry on
    b.flash([mv.from, mv.to], 'bad');
    this.vibrate(60);
    if (!this.sheet) this.sheet = { your: mv.san, book: r.expected.san };
    this.say('Not in your line. The line plays ' + figurine(r.expected.san) + ' here.');
    this.timers.later(() => {
      b.setPosition(r.fenBefore, true);
      b.clearLast();
      b.mark('answer', [r.expected.from, r.expected.to]);
      this.timers.later(() => {
        b.setPosition(r.fenAfterBook, true);
        b.clearMarks('answer');
        b.showLast(r.expected.from, r.expected.to);
        this.snd('move');
        this.playAutos(r.auto, () => this.askUser(), this.fast ? 300 : 600);
      }, this.fast ? 650 : 1150);
    }, this.fast ? 450 : 800);
  }

  complete() {
    const m = this.machine;
    const n = m.mistakes.length;
    const ok = n === 0;
    this.board.setAccepting(false);
    this.say('');
    if (ok) { const first = this.p.moves[this.machine.userColor === 'w' ? 0 : 1]; this.sheet = { your: first || null, book: first || null }; }
    this.finish(ok, m.detail(), {
      title: ok ? 'Line played cleanly' : (n === 1 ? '1 wrong move in the line' : n + ' wrong moves in the line'),
      body: [this.p.against ? 'Against: ' + this.p.against : '', this.p.note, 'The line: ' + figurineLine(formatSanMoves(this.p.moves))],
    });
  }

  hint() {
    if (this.done || !this.board.accepting) return false;
    const exp = this.machine.expectedMove();
    if (!exp) return false;
    this.board.showHint(exp.from);
    this.hinted = true;
    return { square: exp.from };
  }
}

// ---------------------------------------------------------------- multiple choice (recognition, intent)

class ChoiceRun extends Run {
  optionButtons(labels, onPick, cls) {
    const wrap = h('div', { class: 'gm-opts' + (cls ? ' ' + cls : '') });
    const btns = labels.map((label, i) => {
      const b = h('button', { type: 'button', class: 'gm-opt', 'data-answer': i + 1, onclick: () => onPick(i) },
        h('span', { class: 'gm-key', 'aria-hidden': 'true', text: String(i + 1) }), label);
      wrap.appendChild(b);
      return b;
    });
    return { wrap, btns };
  }
  answer(n) {
    const set = this.activeSet;
    if (this.done || !set || !set.btns[n - 1] || set.btns[n - 1].disabled) return false;
    set.btns[n - 1].click();
    return true;
  }
}

class RecognitionRun extends ChoiceRun {
  start() {
    const p = this.p;
    this.asked = false;
    const board = this.makeBoard({ fen: START_FEN, orientation: p.side === 'black' ? 'black' : 'white', interactive: false });
    this.movesEl = h('div', { class: 'gm-moves', 'aria-label': 'Moves played' });
    this.askEl = h('div', { class: 'gm-ask' });
    this.root.appendChild(this.movesEl);
    this.root.appendChild(this.askEl);
    this.status('Name the opening', 'Watch the moves, then answer two questions.');
    this.items = uciLine(this.Chess, START_FEN, sanLineToUci(this.Chess, START_FEN, p.moves));
    this.shown = 0;
    this.stepIds = [];
    const gap = this.fast ? 130 : 360;
    this.items.forEach((it, i) => {
      this.stepIds.push(this.timers.later(() => this.showStep(i), (this.fast ? 160 : 420) + i * gap));
    });
    this.stepIds.push(this.timers.later(() => this.askFamily(), (this.fast ? 160 : 420) + this.items.length * gap + (this.fast ? 80 : 240)));
  }

  showStep(i) {
    const it = this.items[i];
    this.board.setPosition(it.fenAfter, true);
    this.board.showLast(it.from, it.to);
    this.snd(it.captured ? 'capture' : 'move');
    this.shown = i + 1;
    this.movesEl.textContent = formatSanLine(this.items.slice(0, i + 1));
  }

  skipDemo() {
    if (this.asked || this.dead) return false;
    this.stepIds.forEach(id => this.timers.cancel(id));
    const last = this.items[this.items.length - 1];
    this.board.setPosition(last.fenAfter, false);
    this.board.showLast(last.from, last.to);
    this.movesEl.textContent = formatSanLine(this.items);
    this.askFamily();
    return true;
  }

  askFamily() {
    if (this.asked || this.dead) return;
    this.asked = true;
    this.startClock();
    const p = this.p;
    this.status('Which opening family?', 'Pick the family these moves belong to.');
    this.famSet = this.optionButtons(p.familyChoices, i => this.onFamily(i), 'gm-two');
    this.famBlock = h('div', null, h('p', { class: 'gm-ask-title', text: 'Which opening family is this?' }), this.famSet.wrap);
    this.askEl.appendChild(this.famBlock);
    this.activeSet = this.famSet;
  }

  onFamily(i) {
    if (this.fIdx != null || this.done) return;
    this.fIdx = i;
    this.famSet.btns.forEach((b, j) => { b.disabled = true; if (j === i) b.classList.add('sel'); else b.classList.add('dim'); });
    this.status('What kind of player?', 'Your read, not graded. Pick the type you think fits.');
    this.timers.later(() => {
      this.typeSet = this.optionButtons(this.p.typeChoices.map(cap), j => this.onType(j));
      this.typeBlock = h('div', { style: 'margin-top:14px' },
        h('p', { class: 'gm-ask-title' }, 'What kind of player plays this? ', h('span', { class: 'gm-ask-note', text: '(your read, not graded)' })),
        this.typeSet.wrap);
      this.askEl.appendChild(this.typeBlock);
      this.activeSet = this.typeSet;
    }, this.fast ? 60 : 220);
  }

  onType(j) {
    if (this.done || this.fIdx == null) return;
    const p = this.p;
    const g = gradeRecognition(p, this.fIdx, j);
    this.activeSet = null;
    // Family: graded, so right/wrong colours.
    const famRight = p.familyChoices.indexOf(p.family);
    this.famSet.btns.forEach((b, k) => {
      b.disabled = true;
      b.classList.remove('sel', 'dim');
      if (k === famRight) b.classList.add('good');
      else if (k === this.fIdx) b.classList.add('bad');
      else b.classList.add('dim');
    });
    // Player type: not graded. Keep the user's pick neutral ('sel') and tag the table's type.
    const filed = p.typeChoices.indexOf(p.playerType);
    this.typeSet.btns.forEach((b, k) => {
      b.disabled = true;
      b.classList.remove('sel', 'dim');
      if (k === j) b.classList.add('sel');
      if (k === filed) { b.classList.add('filed'); b.appendChild(h('span', { class: 'gm-opt-tag', text: 'table' })); }
      if (k !== j && k !== filed) b.classList.add('dim');
    });
    if (!g.correct) this.vibrate(60);
    this.sheet = { your: clip(p.familyChoices[this.fIdx]), book: clip(p.family) };
    this.finish(g.correct, g.detail, recognitionFeedback(p, g));
  }
}

/** Feedback for a recognition answer: the family is graded; the player type is discussed, never marked wrong. */
function recognitionFeedback(p, g) {
  const what = p.name && p.name !== p.family ? 'These moves are the ' + p.name + ', from the ' + p.family + ' family.' : 'These moves are the ' + p.family + '.';
  const body = [g.familyOk ? what : 'You picked ' + p.familyChoices[g.detail.choice[0]] + '. ' + what];
  const type = cap(p.playerType);
  body.push('Player type: the table files this under ' + type + '. ' + (p.aim || ''));
  if (g.typePicked && !g.typeMatches) {
    body.push('You said ' + cap(g.typePicked) + ". That's a defensible read: labels like these are conventions, and openings can fit more than one.");
  } else if (g.typePicked) {
    body.push('You said ' + type + ' too.');
  }
  return { title: g.familyOk ? 'Right family' : 'Wrong family', body, fine: 'Only the family is graded. Player types are a way to think about an opening, not a fixed fact.' };
}

class IntentRun extends ChoiceRun {
  start() {
    const p = this.p;
    const sans = p.moves;
    const items = uciLine(this.Chess, START_FEN, sanLineToUci(this.Chess, START_FEN, sans));
    const last = items[items.length - 1];
    const board = this.makeBoard({ fen: last ? last.fenAfter : START_FEN, orientation: intentOrientation(p.question), interactive: false, animationMs: 0 });
    if (last) board.showLast(last.from, last.to);
    this.root.appendChild(h('div', { class: 'gm-moves', 'aria-label': 'Moves played', text: formatSanLine(items) }));
    this.set = this.optionButtons(p.choices, i => this.onChoose(i));
    this.root.appendChild(h('div', { class: 'gm-ask' }, h('p', { class: 'gm-ask-title', text: p.question }), this.set.wrap));
    this.activeSet = this.set;
    this.status('Read the opening', 'What is the opponent aiming for?');
    this.startClock();
  }

  onChoose(i) {
    if (this.done) return;
    const p = this.p;
    const g = gradeIntent(p, i);
    this.activeSet = null;
    this.set.btns.forEach((b, k) => {
      b.disabled = true;
      if (k === p.answer) b.classList.add('good');
      else if (k === i) b.classList.add('bad');
      else b.classList.add('dim');
    });
    if (!g.correct) this.vibrate(60);
    this.sheet = { your: clip(p.choices[i]), book: clip(p.choices[p.answer]) };
    this.finish(g.correct, g.detail, { title: g.correct ? 'Correct' : 'Not quite', body: [p.explanation] });
  }
}

const RUNS = {
  tactic: PuzzleRun,
  mate: PuzzleRun,
  endgame: EndgameRun,
  repertoire: RepertoireRun,
  openingRecognition: RecognitionRun,
  openingIntent: IntentRun,
  ownGame: OwnGameRun,
};

/** Draw a drill into `container`. Returns {destroy, hint, flip, skipDemo, answer}. */
export function renderDrill(game, drill, container, onResult, ctx) {
  const Cls = RUNS[drill.type];
  if (!Cls) throw new Error('chess: unknown drill type ' + drill.type);
  if (!game.deps) throw new Error('chess: init(deps) has not been called');
  const run = new Cls(game, drill, container, onResult, ctx);
  try { run.start(); } catch (e) { run.destroy(); throw e; }
  return run.handle();
}
