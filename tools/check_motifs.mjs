// Verifies content/motif_lessons.json.
//   node tools/check_motifs.mjs
// Exits non-zero and prints every failure if anything is wrong.
//
// What is checked
//  - structure, motif ids, module ids, word counts, spot/missTip/steps shape
//  - each example's fen + moves are identical to the puzzle in gamemaster_puzzles.json,
//    and the puzzle's "sel" includes the motif id
//  - the full move line replays legally in chess.js and in checker/mini_chess.py (same SAN)
//  - every step's text contains the SAN of the move at its ply; every SAN-looking token in
//    lookFirst/steps is a real move of that line (or declared by a "legal" assertion)
//  - "<piece> on <square>" phrases in the text are backed by a "piece" assertion
//  - words about check / mate / double check / capture / forced / hanging in the text are backed
//    by an assertion of the matching type
//  - every assertion is true in the position it names
//
// Assertion vocabulary. "after" = index into moves; the position AFTER moves[after] (-1 = the FEN).
//   {type:"piece", after, square, piece:"N", color:"w"}         piece (K Q R B N P) of that color stands on square
//   {type:"attacks", after, from, target}                        piece on `from` attacks `target`, which holds an enemy piece (geometric, pins ignored)
//   {type:"covers", after, from, square}                         piece on `from` attacks `square` (empty or not, geometric); use for flight squares
//   {type:"clear", after, from, to, except:[sq,...]}             from and to share a rank/file/diagonal; every square strictly between is empty
//                                                                 except the squares in `except`, which must be occupied
//   {type:"attackerCount", after, square, by:"w"|"b", count}     number of pieces of color `by` attacking square (geometric); for an own piece = its defenders
//   {type:"line", after, from, through, to}                      from (a slider) -> through -> to are collinear on a line that slider can move along,
//                                                                 nothing between them; through and to hold the same color, opposite to from.
//                                                                 Pin or skewer is decided by the text/pieces; add "piece" assertions for the values.
//   {type:"check", after} / {type:"doubleCheck", after} / {type:"checkmate", after}
//   {type:"legalMovesFrom", after, square, count}                legal moves of the piece on square (side to move must own it)
//   {type:"legalReplies", after, count}                          number of legal moves for the side to move
//   {type:"legal", after, san}                                   move is legal in that position (side to move)
//   {type:"capture", ply, piece}                                 moves[ply] captured a piece of that type
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { Chess } from 'chess.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LESSONS = path.join(ROOT, 'content', 'motif_lessons.json');
const PUZZLES = path.join(ROOT, 'content', 'gamemaster_puzzles.json');
const MINI = path.join(ROOT, 'checker');

const failures = [];
const fail = (where, msg) => failures.push(`${where}: ${msg}`);
const words = s => (String(s).trim().match(/\S+/g) || []).length;
const stripCheck = s => s.replace(/[+#]/g, '');

const MOTIFS = {
  m1: ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'deflection', 'attraction'],
  m2: ['backRankMate', 'smotheredMate', 'mateIn1', 'mateIn2', 'mateIn3'],
};

let data, puzzles;
try { data = JSON.parse(fs.readFileSync(LESSONS, 'utf8')); } catch (e) { console.error('cannot read lessons: ' + e.message); process.exit(1); }
puzzles = new Map(JSON.parse(fs.readFileSync(PUZZLES, 'utf8')).puzzles.map(p => [p.id, p]));

// ---------- structure ----------
if (data.version !== 1) fail('root', 'version must be 1');
const R = data.routine;
if (!R || !R.title || !Array.isArray(R.steps) || R.steps.length < 5) fail('routine', 'needs title and at least 5 steps');
else R.steps.forEach((s, i) => { if (!s.name || words(s.text) < 15) fail(`routine.steps[${i}]`, 'needs name and a text of at least 15 words'); });

const seen = new Set();
const expected = [];
for (const [mod, ids] of Object.entries(MOTIFS)) ids.forEach((id, i) => expected.push({ id, mod, order: i + 1 }));
if (!Array.isArray(data.motifs)) fail('root', 'motifs must be an array');
for (const ex of expected) {
  const m = (data.motifs || []).find(x => x.id === ex.id);
  if (!m) { fail(ex.id, 'missing motif'); continue; }
  if (m.moduleId !== ex.mod) fail(ex.id, `moduleId should be ${ex.mod}`);
  if (m.order !== ex.order) fail(ex.id, `order should be ${ex.order}`);
}
for (const m of data.motifs || []) {
  if (!expected.some(e => e.id === m.id)) fail(m.id, 'unexpected motif id');
  if (seen.has(m.id)) fail(m.id, 'duplicate'); seen.add(m.id);
}

// ---------- chess helpers ----------
const FILES = 'abcdefgh';
const sqXY = s => [FILES.indexOf(s[0]), Number(s[1]) - 1];
const uci = u => ({ from: u.slice(0, 2), to: u.slice(2, 4), promotion: u[4] });
const NAMES = { king: 'K', queen: 'Q', rook: 'R', bishop: 'B', knight: 'N', pawn: 'P' };

function positions(fen, moves) {
  const g = new Chess(fen);
  const pos = [new Chess(fen)];
  const sans = [];
  for (const u of moves) {
    const mv = g.move(uci(u)); // throws if illegal
    sans.push(mv.san);
    pos.push(new Chess(g.fen()));
  }
  return { pos, sans, g };
}

function between(a, b) { // squares strictly between a and b if collinear, else null
  const [ax, ay] = sqXY(a), [bx, by] = sqXY(b);
  const dx = bx - ax, dy = by - ay;
  if (!(dx === 0 || dy === 0 || Math.abs(dx) === Math.abs(dy)) || (dx === 0 && dy === 0)) return null;
  const sx = Math.sign(dx), sy = Math.sign(dy), n = Math.max(Math.abs(dx), Math.abs(dy));
  const out = [];
  for (let i = 1; i < n; i++) out.push(FILES[ax + sx * i] + (ay + sy * i + 1));
  return { squares: out, straight: dx === 0 || dy === 0 };
}

function checkAssertion(a, ctx) {
  const { pos, sans, moves } = ctx;
  const needAfter = () => {
    if (!Number.isInteger(a.after) || a.after < -1 || a.after >= moves.length) throw new Error('bad "after"');
    return pos[a.after + 1];
  };
  switch (a.type) {
    case 'piece': {
      const g = needAfter(); const p = g.get(a.square);
      if (!p || p.type.toUpperCase() !== a.piece || p.color !== a.color)
        throw new Error(`expected ${a.color}${a.piece} on ${a.square}, found ${p ? p.color + p.type.toUpperCase() : 'nothing'}`);
      return;
    }
    case 'attacks': {
      const g = needAfter(); const p = g.get(a.from), t = g.get(a.target);
      if (!p) throw new Error(`nothing on ${a.from}`);
      if (!t || t.color === p.color) throw new Error(`${a.target} does not hold an enemy piece`);
      if (!g.attackers(a.target, p.color).includes(a.from)) throw new Error(`${a.from} does not attack ${a.target}`);
      return;
    }
    case 'covers': {
      const g = needAfter(); const p = g.get(a.from);
      if (!p) throw new Error(`nothing on ${a.from}`);
      if (!g.attackers(a.square, p.color).includes(a.from)) throw new Error(`${a.from} does not attack ${a.square}`);
      return;
    }
    case 'clear': {
      const g = needAfter(); const b = between(a.from, a.to);
      if (!b) throw new Error('squares are not on one line');
      const ex = a.except || [];
      for (const s of b.squares) {
        const occ = !!g.get(s);
        if (ex.includes(s) && !occ) throw new Error(`${s} is listed in except but is empty`);
        if (!ex.includes(s) && occ) throw new Error(`${s} is occupied`);
      }
      for (const s of ex) if (!b.squares.includes(s)) throw new Error(`${s} is not between ${a.from} and ${a.to}`);
      return;
    }
    case 'attackerCount': {
      const g = needAfter(); const n = g.attackers(a.square, a.by).length;
      if (n !== a.count) throw new Error(`${a.by} attackers of ${a.square}: ${n}, claimed ${a.count} (${g.attackers(a.square, a.by).join(',')})`);
      return;
    }
    case 'line': {
      const g = needAfter(); const f = g.get(a.from), m = g.get(a.through), t = g.get(a.to);
      if (!f || !m || !t) throw new Error('all three squares must be occupied');
      if (m.color === f.color || t.color !== m.color) throw new Error('through/to must be enemy pieces of the same color');
      const b1 = between(a.from, a.through), b2 = between(a.through, a.to);
      if (!b1 || !b2) throw new Error('squares are not on one line');
      const whole = between(a.from, a.to);
      if (!whole || whole.squares.length !== b1.squares.length + b2.squares.length + 1 || !whole.squares.includes(a.through))
        throw new Error('through is not between from and to');
      const ok = f.type === 'q' || (f.type === 'r' && b1.straight) || (f.type === 'b' && !b1.straight);
      if (!ok) throw new Error(`a ${f.type} cannot move along that line`);
      for (const s of [...b1.squares, ...b2.squares]) if (g.get(s)) throw new Error(`${s} is occupied`);
      return;
    }
    case 'check': if (!needAfter().isCheck()) throw new Error('not check'); return;
    case 'checkmate': if (!needAfter().isCheckmate()) throw new Error('not checkmate'); return;
    case 'doubleCheck': {
      const g = needAfter(); if (!g.isCheck()) throw new Error('not check');
      const k = g.board().flat().find(p => p && p.type === 'k' && p.color === g.turn());
      const n = g.attackers(k.square, g.turn() === 'w' ? 'b' : 'w').length;
      if (n !== 2) throw new Error(`${n} checking piece(s), not 2`);
      return;
    }
    case 'legalMovesFrom': {
      const g = needAfter(); const p = g.get(a.square);
      if (!p) throw new Error(`nothing on ${a.square}`);
      if (p.color !== g.turn()) throw new Error(`piece on ${a.square} is not the side to move`);
      const n = g.moves({ square: a.square, verbose: true }).length;
      if (n !== a.count) throw new Error(`legal moves from ${a.square}: ${n}, claimed ${a.count}`);
      return;
    }
    case 'legalReplies': {
      const n = needAfter().moves().length;
      if (n !== a.count) throw new Error(`legal moves: ${n}, claimed ${a.count}`);
      return;
    }
    case 'legal': {
      const g = needAfter();
      if (!g.moves().some(m => stripCheck(m) === stripCheck(a.san))) throw new Error(`${a.san} is not legal`);
      return;
    }
    case 'capture': {
      if (!Number.isInteger(a.ply) || a.ply < 0 || a.ply >= moves.length) throw new Error('bad ply');
      const g = pos[a.ply]; const mv = new Chess(g.fen()).move(uci(moves[a.ply]));
      if (!mv.captured || mv.captured.toUpperCase() !== a.piece) throw new Error(`moves[${a.ply}] captured ${mv.captured || 'nothing'}, claimed ${a.piece}`);
      return;
    }
    default: throw new Error(`unknown assertion type "${a.type}"`);
  }
}

// ---------- text checks ----------
const SAN_RE = /\b(O-O-O|O-O|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h]x[a-h][1-8](?:=[QRBN])?|[a-h][18]=[QRBN])[+#]?/g;
const ON_RE = /\b(?:(white|black)(?:'s)?\s+)?(king|queen|rook|bishop|knight|pawn)s? (?:on|at) ([a-h][1-8])\b/gi;

function textChecks(where, text, ex, ctx) {
  const lineSans = new Set(ctx.sans.map(stripCheck));
  const legalSans = new Set(ex.assertions.filter(a => a.type === 'legal').map(a => stripCheck(a.san)));
  for (const m of text.matchAll(SAN_RE)) {
    const t = stripCheck(m[0]);
    if (!lineSans.has(t) && !legalSans.has(t)) fail(where, `move "${m[0]}" in text is not a move of this line (add a "legal" assertion if it is a real alternative)`);
  }
  for (const m of text.matchAll(ON_RE)) {
    const color = m[1] ? m[1][0].toLowerCase() : null, piece = NAMES[m[2].toLowerCase()], sq = m[3];
    const ok = ex.assertions.some(a => a.type === 'piece' && a.square === sq && a.piece === piece && (!color || a.color === color));
    if (!ok) fail(where, `"${m[0]}" has no matching "piece" assertion`);
  }
  const has = (...types) => ex.assertions.some(a => types.includes(a.type));
  if (/\b(check ?mate|mates?|mated)\b/i.test(text) && !has('checkmate')) fail(where, 'mentions mate but the example has no checkmate assertion');
  if (/\bcheck(s|ing|ed)?\b/i.test(text) && !has('check', 'doubleCheck', 'checkmate')) fail(where, 'mentions check but the example has no check assertion');
  if (/double[- ]check/i.test(text) && !has('doubleCheck')) fail(where, 'mentions double check without a doubleCheck assertion');
  if (/\b(captur\w*|takes|taking|wins?)\b/i.test(text) && !has('capture')) fail(where, 'mentions a capture/win without a capture assertion');
  if (/\b(forced|only (legal )?move|only reply|no (flight|escape)|cannot move|can't move|no legal)\b/i.test(text) && !has('legalReplies', 'legalMovesFrom'))
    fail(where, 'claims a forced reply or no escape without a legalReplies/legalMovesFrom assertion');
  if (/\b(undefended|unprotected|hanging|loose|defended|protected|safe)\b/i.test(text) && !has('attackerCount'))
    fail(where, 'claims about defence/safety need an attackerCount assertion');
  if (/\bpinned|\bpins?\b|skewer|x-ray/i.test(text) && !has('line')) fail(where, 'mentions a pin/skewer but the example has no line assertion');
}

// ---------- mini_chess ----------
const miniJobs = [];
function runMini() {
  if (!miniJobs.length) return [];
  const code = `
import sys, json
sys.path.insert(0, ${JSON.stringify(MINI)})
import mini_chess as m
jobs = json.load(sys.stdin)
out = []
for j in jobs:
    p = m.Position(j["fen"]); sans = []; ok = True; err = ""
    for u in j["moves"]:
        mv = p.from_uci(u)
        if mv is None:
            ok = False; err = "illegal " + u; break
        sans.append(p.san(mv)); p = p.push(mv)
    out.append({"ok": ok, "err": err, "sans": sans, "mate": ok and p.is_checkmate()})
print(json.dumps(out))
`;
  // Windows installs Python as `python`, not `python3`
  const py = process.platform === 'win32' ? 'python' : 'python3';
  const res = execFileSync(py, ['-I', '-c', code], { input: JSON.stringify(miniJobs.map(j => ({ fen: j.fen, moves: j.moves }))), encoding: 'utf8' });
  return JSON.parse(res);
}

// ---------- per-motif checks ----------
let nAssert = 0, nExamples = 0;
for (const m of data.motifs || []) {
  const W = id => `${m.id}${id ? '.' + id : ''}`;
  for (const k of ['title', 'summary', 'body', 'missTip', 'verified']) if (typeof m[k] !== 'string' || !m[k].trim()) fail(W(), `missing ${k}`);
  const bw = words(m.body);
  if (bw < 120 || bw > 250) fail(W('body'), `${bw} words (need 120-250)`);
  if (!Array.isArray(m.spot) || m.spot.length < 3 || m.spot.length > 5 || m.spot.some(s => typeof s !== 'string' || !s.trim())) fail(W('spot'), 'need 3-5 non-empty items');
  const sentences = (m.missTip || '').split(/(?<=[.!?])\s+/).filter(Boolean).length;
  if (sentences < 1 || sentences > 2) fail(W('missTip'), `${sentences} sentences (need 1-2)`);
  if (/!/.test([m.body, m.summary, m.missTip].join(' '))) fail(W(), 'no exclamation marks');
  if (!Array.isArray(m.examples) || m.examples.length !== 2) { fail(W('examples'), 'need exactly 2 examples'); continue; }
  if (new Set(m.examples.map(e => e.puzzleId)).size !== 2) fail(W('examples'), 'examples must be different puzzles');

  for (const ex of m.examples) {
    const where = `${m.id}/${ex.puzzleId}`;
    nExamples++;
    const pz = puzzles.get(ex.puzzleId);
    if (!pz) { fail(where, 'puzzle not found'); continue; }
    if (pz.fen !== ex.fen) fail(where, 'fen differs from puzzle');
    if (JSON.stringify(pz.moves) !== JSON.stringify(ex.moves)) fail(where, 'moves differ from puzzle');
    if (!pz.sel.includes(m.id)) fail(where, `puzzle sel ${JSON.stringify(pz.sel)} does not include ${m.id}`);
    if (ex.source !== `lichess puzzle ${ex.puzzleId}`) fail(where, 'source should be "lichess puzzle <id>"');
    if (!(pz.rating >= 900 && pz.rating <= 1600)) fail(where, `rating ${pz.rating} outside 900-1600`);
    if (!ex.lookFirst || words(ex.lookFirst) < 12) fail(where, 'lookFirst missing or too short');
    if (!Array.isArray(ex.steps) || !ex.steps.length) { fail(where, 'no steps'); continue; }
    if (!Array.isArray(ex.assertions) || !ex.assertions.length) { fail(where, 'no assertions'); continue; }

    let ctx;
    try { const r = positions(pz.fen, pz.moves); ctx = { pos: r.pos, sans: r.sans, moves: pz.moves, g: r.g }; }
    catch (e) { fail(where, 'chess.js replay failed: ' + e.message); continue; }
    miniJobs.push({ where, fen: pz.fen, moves: pz.moves, sans: ctx.sans, mate: ctx.g.isCheckmate() });

    // steps
    const solverPlies = pz.moves.map((_, i) => i).filter(i => i % 2 === 1);
    const stepPlies = ex.steps.map(s => s.ply);
    for (const p of solverPlies) if (!stepPlies.includes(p)) fail(where, `no step for solver move at ply ${p}`);
    for (const s of ex.steps) {
      if (!Number.isInteger(s.ply) || s.ply < 1 || s.ply >= pz.moves.length) { fail(where, `bad step ply ${s.ply}`); continue; }
      if (!s.text || words(s.text) < 8) fail(`${where} step ${s.ply}`, 'text too short');
      else if (!stripCheck(s.text).includes(stripCheck(ctx.sans[s.ply]))) fail(`${where} step ${s.ply}`, `text does not contain the move ${ctx.sans[s.ply]}`);
    }
    // assertions
    for (const a of ex.assertions) {
      nAssert++;
      try { checkAssertion(a, ctx); } catch (e) { fail(`${where} assertion ${JSON.stringify(a)}`, e.message); }
    }
    // text
    textChecks(`${where} lookFirst`, ex.lookFirst, ex, ctx);
    for (const s of ex.steps) if (s.text && Number.isInteger(s.ply) && s.ply < pz.moves.length) textChecks(`${where} step ${s.ply}`, s.text, ex, ctx);
    if (/mateIn\d/.test(m.id) || m.id === 'backRankMate' || m.id === 'smotheredMate') {
      if (!ex.assertions.some(a => a.type === 'checkmate' && a.after === pz.moves.length - 1)) fail(where, 'mate motif: assert checkmate after the last move');
    }
    if (/Mate\d|mateIn/.test(m.id)) { /* length handled by puzzle sel */ }
  }
}

// mini_chess replay
try {
  const res = runMini();
  res.forEach((r, i) => {
    const j = miniJobs[i];
    if (!r.ok) fail(j.where, 'mini_chess: ' + r.err);
    else {
      if (JSON.stringify(r.sans.map(stripCheck)) !== JSON.stringify(j.sans.map(stripCheck))) fail(j.where, `mini_chess SAN differs: ${r.sans.join(' ')} vs ${j.sans.join(' ')}`);
      if (r.mate !== j.mate) fail(j.where, 'mini_chess and chess.js disagree on final checkmate');
    }
  });
  console.log(`mini_chess replayed ${res.length} example lines`);
} catch (e) { fail('mini_chess', 'could not run: ' + e.message); }

// verified string must say the checks were done
for (const m of data.motifs || []) if (typeof m.verified === 'string' && !/mini_chess/.test(m.verified)) fail(m.id, '"verified" should mention mini_chess');

console.log(`motifs: ${(data.motifs || []).length}, examples: ${nExamples}, assertions checked: ${nAssert}`);
if (failures.length) {
  console.error(`\nFAILED (${failures.length}):`);
  for (const f of failures) console.error('  - ' + f);
  process.exit(1);
}
console.log('OK: all checks passed');
