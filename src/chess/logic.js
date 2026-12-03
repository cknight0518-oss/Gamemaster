// Pure chess drill logic. No DOM, no CDN imports. Every function that needs chess.js takes the
// `Chess` class as its first argument, so the browser passes the CDN copy and tests pass node_modules.

// ---------- small helpers ----------

export const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

export function parseUci(u) {
  return { from: u.slice(0, 2), to: u.slice(2, 4), promotion: u.length > 4 ? u[4] : undefined };
}
export function uciOf(m) { return m.from + m.to + (m.promotion || ''); }
export function sideName(c) { return c === 'w' || c === 'white' ? 'White' : 'Black'; }
export function turnOfFen(fen) { return fen.split(' ')[1] === 'b' ? 'b' : 'w'; }
export function opposite(c) { return c === 'w' ? 'b' : 'w'; }
export function colorWord(c) { return c === 'w' ? 'white' : 'black'; }

/** Play a UCI move on a chess.js instance. Returns the verbose move, or null if illegal (never throws). */
export function tryMove(chess, uci) {
  if (typeof uci !== 'string' || uci.length < 4) return null;
  const { from, to, promotion } = parseUci(uci);
  try { return chess.move({ from, to, promotion }); } catch (e) { return null; }
}

/** SAN of a UCI move in a position, or null if illegal. Does not mutate anything. */
export function sanOf(Chess, fen, uci) {
  const g = new Chess(fen);
  const m = tryMove(g, uci);
  return m ? m.san : null;
}

/** Convert a SAN line to UCI starting from fen. Throws on an illegal move. */
export function sanLineToUci(Chess, fen, sans) {
  const g = new Chess(fen);
  return sans.map(s => {
    const m = g.move(s);
    return uciOf(m);
  });
}

/** Play a UCI line from fen. Returns [{uci, san, color, num, fenAfter, from, to, captured}]. Throws on an illegal move. */
export function uciLine(Chess, fen, ucis) {
  const g = new Chess(fen);
  return ucis.map(u => {
    const num = g.moveNumber();
    const color = g.turn();
    const m = tryMove(g, u);
    if (!m) throw new Error('illegal move ' + u + ' in line from ' + fen);
    return { uci: u, san: m.san, color, num, fenAfter: g.fen(), from: m.from, to: m.to, captured: !!m.captured };
  });
}

/** "12. Nf3 Nc6 13. Bb5" or "12... Nc6 13. Bb5" from uciLine() items. */
export function formatSanLine(items) {
  return items.map((it, i) => {
    if (it.color === 'w') return it.num + '. ' + it.san;
    return i === 0 ? it.num + '... ' + it.san : it.san;
  }).join(' ');
}

/** "1. e4 e5 2. Nf3" from a SAN array that starts from the initial position. */
export function formatSanMoves(sans) {
  return sans.map((s, i) => (i % 2 === 0 ? (i / 2 + 1) + '. ' + s : s)).join(' ');
}

export function joinOr(list) {
  if (list.length <= 1) return list.join('');
  return list.slice(0, -1).join(', ') + ' or ' + list[list.length - 1];
}

// ---------- puzzle state machine ----------
// payload: {fen, moves:[uci...]}. moves[0] is the opponent's move and plays automatically; the user then
// plays moves[1], moves[3], ...; the opponent's replies (moves[2], ...) play automatically.
// Any user move that delivers checkmate is correct and ends the puzzle.
// Ply index (failedAt) is an index into payload.moves.

export function createPuzzleMachine(Chess, payload) {
  const chess = new Chess(payload.fen);
  const solution = payload.moves.slice();
  const initialTurn = turnOfFen(payload.fen);
  const m = {
    chess,
    solution,
    idx: 0,                 // ply index of the next move to be played (by whoever's turn it is)
    status: 'ready',        // ready | playing | solved | failed
    userMoves: [],          // UCIs the user played, including a final wrong one
    failedAt: null,
    retries: 0,             // wrong moves that were taken back by retry()
    alternativeMate: false,
    solverColor: opposite(initialTurn),
    fen() { return chess.fen(); },
    expected() { return m.status === 'playing' && m.idx < solution.length ? solution[m.idx] : null; },
    remaining() { return solution.slice(m.idx); },

    /** Play the opponent's first move. */
    setup() {
      if (m.status !== 'ready') throw new Error('already set up');
      const mv = tryMove(chess, solution[0]);
      if (!mv) throw new Error('illegal first move');
      m.idx = 1;
      m.status = solution.length > 1 ? 'playing' : 'solved';
      return { uci: solution[0], move: mv, fenAfter: chess.fen() };
    },

    /** Feed a user move (UCI). Returns one of:
     *  {type:'illegal'}                                     not a legal move: caller treats it as a misdrag
     *  {type:'over'}                                        puzzle already finished
     *  {type:'correct', done, alternativeMate, move, fenBefore, fenAfterMove, reply?}  reply = {uci, move, fenAfter}
     *  {type:'wrong', move, expected, failedAt, fenBefore, fenAfterMove}
     */
    userMove(uci) {
      if (m.status !== 'playing') return { type: 'over' };
      const fenBefore = chess.fen();
      const probe = new Chess(fenBefore);
      const mv = tryMove(probe, uci);
      if (!mv) return { type: 'illegal' };
      const expected = solution[m.idx];
      const fenAfterMove = probe.fen();
      m.userMoves.push(uci);
      if (uci === expected) {
        tryMove(chess, uci);
        m.idx++;
        if (m.idx >= solution.length) { m.status = 'solved'; return { type: 'correct', done: true, alternativeMate: false, move: mv, fenBefore, fenAfterMove }; }
        const rUci = solution[m.idx];
        const rMove = tryMove(chess, rUci);
        m.idx++;
        const reply = { uci: rUci, move: rMove, fenAfter: chess.fen() };
        if (m.idx >= solution.length) m.status = 'solved';
        return { type: 'correct', done: m.status === 'solved', alternativeMate: false, move: mv, fenBefore, fenAfterMove, reply };
      }
      if (probe.isCheckmate()) {
        tryMove(chess, uci);
        m.status = 'solved';
        m.alternativeMate = true;
        return { type: 'correct', done: true, alternativeMate: true, move: mv, fenBefore, fenAfterMove };
      }
      m.status = 'failed';
      m.failedAt = m.idx;
      return { type: 'wrong', move: mv, expected, failedAt: m.idx, fenBefore, fenAfterMove };
    },

    /** Take back a wrong move (two-try drills): the position is unchanged (a wrong move never reaches `chess`),
     *  the puzzle is playable again and the miss is remembered in `retries`. Returns the fen to show, or null if there was no wrong move. */
    retry() {
      if (m.status !== 'failed') return null;
      m.status = 'playing';
      m.retries++;
      m.failedAt = null;
      return chess.fen();
    },

    detail() {
      const d = { movesPlayed: m.userMoves.slice(), failedAt: m.failedAt, choice: null };
      if (m.retries) d.retries = m.retries;
      return d;
    },
  };
  return m;
}

/** Plays a puzzle's own solution through the state machine. Returns {status, machine, steps}. */
export function playPuzzleSolution(Chess, payload) {
  const m = createPuzzleMachine(Chess, payload);
  m.setup();
  const steps = [];
  for (let i = 1; i < payload.moves.length && m.status === 'playing'; i += 2) {
    const r = m.userMove(payload.moves[i]);
    steps.push(r);
    if (r.type !== 'correct') break;
  }
  return { status: m.status, machine: m, steps };
}

/** Legal alternative mates at each of the user's turns along the solution (mate moves that differ from the book move). */
export function findAlternativeMates(Chess, payload) {
  const g = new Chess(payload.fen);
  const out = [];
  payload.moves.forEach((u, i) => {
    if (i % 2 === 1) {
      const fen = g.fen();
      for (const mv of g.moves({ verbose: true })) {
        const uci = uciOf(mv);
        if (uci !== u && mv.san.endsWith('#')) out.push({ ply: i, fen, uci });   // chess.js marks mating moves with '#'
      }
    }
    tryMove(g, u);
  });
  return out;
}

// ---------- endgame grading ----------
// item: {fen, accepted:[uci], plausible:[uci], strict, line:[san], note, verification}

export function gradeEndgame(Chess, item, uci) {
  const accepted = item.accepted || [];
  const plausible = item.plausible || [];
  const bookSan = accepted.map(u => sanOf(Chess, item.fen, u));
  const book = joinOr(bookSan);
  const plural = bookSan.length > 1;
  const inAccepted = accepted.includes(uci);
  const inPlausible = plausible.includes(uci);
  if (inAccepted) {
    return { verdict: 'accepted', correct: true, bookSan, message: '' };
  }
  if (item.strict) {
    return {
      verdict: 'wrong', correct: false, bookSan,
      message: 'That move gives away the result. ' + (plural ? 'The moves that keep it are ' : 'The only move that keeps it is ') + book + '.',
    };
  }
  if (inPlausible) {
    return { verdict: 'plausible', correct: true, bookSan, message: 'The book move is ' + book + '; yours is a reasonable try.' };
  }
  return {
    verdict: 'other', correct: false, bookSan,
    message: (plural ? 'The book moves are ' : 'The book move is ') + book + '; yours may also work — check it in Lichess analysis.',
  };
}

// ---------- repertoire state machine ----------
// payload: {side:'white'|'black', moves:[san...]} played from the initial position.
// The user plays their side's moves; the opponent's moves auto-play. A wrong move shows the right one,
// which is then played, and the line continues. correct iff there were no mistakes.

export function createRepertoireMachine(Chess, payload) {
  const chess = new Chess();
  const moves = payload.moves;
  const userColor = payload.side === 'black' ? 'b' : 'w';
  const mistakes = [];     // ply indexes
  const userMoves = [];
  let idx = 0, retried = 0;
  const m = {
    chess, userColor,
    get idx() { return idx; },
    get done() { return idx >= moves.length; },
    get mistakes() { return mistakes.slice(); },
    fen() { return chess.fen(); },
    expectedMove() {
      if (idx >= moves.length) return null;
      const probe = new Chess(chess.fen());
      const mv = probe.move(moves[idx]);
      return { san: mv.san, uci: uciOf(mv), from: mv.from, to: mv.to, idx };
    },
    /** Play queued opponent moves until it is the user's turn (or the line ends). Returns [{uci, san, idx, from, to, fenAfter, captured}]. */
    autoPlay() {
      const out = [];
      while (idx < moves.length && chess.turn() !== userColor) {
        const mv = chess.move(moves[idx]);
        out.push({ uci: uciOf(mv), san: mv.san, idx, from: mv.from, to: mv.to, fenAfter: chess.fen(), captured: !!mv.captured });
        idx++;
      }
      return out;
    },
    start() { return m.autoPlay(); },
    /** Returns {type:'illegal'} | {type:'over'} | {type:'correct', ...} | {type:'wrong', expected, ...}; each non-illegal result has
     *  `auto` (the opponent's replies already applied), `done`, and fenBefore / fenAfterMove (the user's move) / fenAfterBook (wrong only). */
    userMove(uci) {
      if (idx >= moves.length || chess.turn() !== userColor) return { type: 'over' };
      const fenBefore = chess.fen();
      const probe = new Chess(fenBefore);
      const mv = tryMove(probe, uci);
      if (!mv) return { type: 'illegal' };
      const exp = m.expectedMove();
      const fenAfterMove = probe.fen();
      userMoves.push(uci);
      if (uci === exp.uci) {
        chess.move(moves[idx]);
        idx++;
        const auto = m.autoPlay();
        return { type: 'correct', move: mv, expected: exp, auto, done: m.done, fenBefore, fenAfterMove };
      }
      if (!mistakes.includes(idx)) mistakes.push(idx);
      chess.move(moves[idx]);
      const fenAfterBook = chess.fen();
      idx++;
      const auto = m.autoPlay();
      return { type: 'wrong', move: mv, expected: exp, failedAt: exp.idx, auto, done: m.done, fenBefore, fenAfterMove, fenAfterBook };
    },
    /** Two-try drills: judge a move without playing it. Returns 'illegal' | 'over' | 'correct' | 'wrong'. */
    check(uci) {
      if (idx >= moves.length || chess.turn() !== userColor) return 'over';
      const probe = new Chess(chess.fen());
      if (!tryMove(probe, uci)) return 'illegal';
      return uci === m.expectedMove().uci ? 'correct' : 'wrong';
    },
    /** Record a wrong first try without advancing the line (the position stays); the ply counts as a mistake. */
    retry(uci) {
      if (idx >= moves.length || chess.turn() !== userColor) return null;
      userMoves.push(uci);
      if (!mistakes.includes(idx)) mistakes.push(idx);
      retried++;
      return chess.fen();
    },
    get retried() { return retried; },
    correct() { return mistakes.length === 0; },
    detail() { return { movesPlayed: userMoves.slice(), failedAt: mistakes.length ? mistakes[0] : null, choice: null }; },
  };
  return m;
}

/** Non-interactive grading: userUcis = one UCI per user turn, in order. Illegal moves are skipped (treated as misdrags). */
export function gradeRepertoireLine(Chess, payload, userUcis) {
  const m = createRepertoireMachine(Chess, payload);
  m.start();
  for (const u of userUcis) {
    if (m.done) break;
    m.userMove(u);
  }
  return { correct: m.correct() && m.done, done: m.done, mistakes: m.mistakes, detail: m.detail() };
}

// ---------- recognition and intent grading ----------

// Only the family answer is graded. Player types are teaching conventions (SPEC "Opening intent
// module"): the first moves suggest a type, they do not prove one. The type pick is reported
// (typePicked, typeMatches) so the feedback can discuss it, but it never affects `correct`.
export function gradeRecognition(payload, familyIdx, typeIdx) {
  const familyOk = payload.familyChoices[familyIdx] === payload.family;
  const typePicked = typeIdx == null ? null : (payload.typeChoices[typeIdx] ?? null);
  const typeMatches = typePicked === payload.playerType;
  return {
    correct: familyOk, familyOk, typePicked, typeMatches,
    detail: { movesPlayed: [], failedAt: null, choice: [familyIdx, typeIdx] },
  };
}

export function gradeIntent(payload, choiceIdx) {
  const ok = choiceIdx === payload.answer;
  return { correct: ok, detail: { movesPlayed: [], failedAt: null, choice: choiceIdx } };
}

// ---------- PGN (game review) ----------

const SAN_SHAPE = /^(?:O-O(?:-O)?|[KQRBN]?[a-h]?[1-8]?x?[a-h][1-8](?:=?[QRBNqrbn])?)[+#]?$/;

function sanitizePgnTokens(text) {
  let t = text.replace(/\r/g, '');
  t = t.replace(/^\s*\[[^\]]*\]\s*$/gm, ' ');          // header lines
  t = t.replace(/\{[^}]*\}/g, ' ');                      // brace comments
  t = t.replace(/;[^\n]*/g, ' ');                        // rest-of-line comments
  let prev;
  do { prev = t; t = t.replace(/\([^()]*\)/g, ' '); } while (t !== prev);  // variations
  t = t.replace(/\$\d+/g, ' ');                          // NAGs
  return t.split(/\s+/).map(s => s.replace(/^\d+\.(\.\.)?/, '').replace(/[!?]+$/, '')).filter(s =>
    s && !/^\d+\.+$/.test(s) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(s) && s !== '...');
}

function explainPgnError(Chess, text, err) {
  try {
    const fenM = text.match(/^\s*\[FEN\s+"([^"]+)"\s*\]/m);
    const g = fenM ? new Chess(fenM[1]) : new Chess();
    const tokens = sanitizePgnTokens(text);
    for (const tok of tokens) {
      if (!SAN_SHAPE.test(tok)) {
        return 'Couldn’t read "' + tok + '" as a chess move. Is this a PGN exported from chess.com or Lichess?';
      }
      const num = g.moveNumber();
      const color = g.turn();
      try { g.move(tok); } catch (e) {
        return 'Move ' + num + (color === 'w' ? '. ' : '... ') + tok + ' isn’t legal in the position before it. Check the PGN near there.';
      }
    }
  } catch (e) { /* fall through */ }
  const first = String((err && err.message) || err || 'unknown error').split('\n')[0];
  return 'Couldn’t read this PGN: ' + (first.length > 160 ? first.slice(0, 157) + '...' : first);
}

function cleanComment(c) {
  return String(c || '').replace(/\[%[^\]]*\]/g, '').replace(/\s+/g, ' ').trim();
}

/** Parse a PGN as exported by chess.com or Lichess. Returns {ok:true, headers, moves, startFen, result, note?} or {ok:false, error}.
 *  moves: [{ply, san, uci, color, moveNumber, before, fen (after), comment, captured}] */
export function parsePgn(Chess, text) {
  const raw = String(text == null ? '' : text).replace(/^﻿/, '').replace(/\r\n?/g, '\n').trim();
  if (!raw) return { ok: false, error: 'Paste a PGN first.' };
  const games = raw.split(/\n\s*\n(?=\[Event\s)/);
  const game = games[0];
  const chess = new Chess();
  try {
    chess.loadPgn(game);
  } catch (e) {
    return { ok: false, error: explainPgnError(Chess, game, e) };
  }
  const hist = chess.history({ verbose: true });
  if (!hist.length) return { ok: false, error: 'That PGN has no moves in it.' };
  const comments = {};
  try { for (const c of chess.getComments()) comments[c.fen] = cleanComment(c.comment); } catch (e) { /* none */ }
  const hdr = chess.header();
  const headers = {};
  for (const k of Object.keys(hdr)) if (hdr[k] != null && hdr[k] !== '?' && hdr[k] !== '????.??.??') headers[k] = hdr[k];
  const moves = hist.map((mv, i) => ({
    ply: i + 1,
    san: mv.san,
    uci: uciOf(mv),
    color: mv.color,
    moveNumber: parseInt(mv.before.split(' ')[5], 10) || Math.floor(i / 2) + 1,
    before: mv.before,
    fen: mv.after,
    comment: comments[mv.after] || '',
    captured: !!mv.captured,
  }));
  const out = { ok: true, headers, moves, startFen: hist[0].before, result: headers.Result || '*' };
  if (games.length > 1) out.note = games.length + ' games were pasted; showing the first one.';
  return out;
}

/** One line of the "Copy marks" text: `12. Nf3 (White) — FEN — note` (FEN is the position after the move). */
export function formatMark(m) {
  const num = m.color === 'w' ? m.moveNumber + '.' : m.moveNumber + '...';
  let s = num + ' ' + m.san + ' (' + sideName(m.color) + ') — ' + m.fen;
  if (m.note && m.note.trim()) s += ' — ' + m.note.trim().replace(/\s*\n\s*/g, ' ');
  return s;
}
