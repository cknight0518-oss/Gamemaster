import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createEngine, parseInfo, toWhite, parseBestmove } from '../../src/chess/engine.js';

const START = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';
const BLACK_TO_MOVE = 'rnbqkbnr/pppppppp/8/8/4P3/8/PPPP1PPP/RNBQKBNR b KQkq - 0 1';

test('parseInfo: cp, depth, multipv, pv', () => {
  const i = parseInfo('info depth 12 seldepth 18 multipv 2 score cp -35 nodes 1000 nps 500000 hashfull 3 tbhits 0 time 20 pv e7e5 g1f3 b8c6');
  assert.equal(i.depth, 12); assert.equal(i.multipv, 2);
  assert.deepEqual(i.score, { cp: -35 }); assert.deepEqual(i.pv, ['e7e5', 'g1f3', 'b8c6']); assert.equal(i.bound, null);
});
test('parseInfo: mate and bounds', () => {
  assert.deepEqual(parseInfo('info depth 5 score mate 3 pv a1a2').score, { mate: 3 });
  assert.equal(parseInfo('info depth 5 score cp 40 lowerbound pv a1a2').bound, 'lowerbound');
  assert.equal(parseInfo('info depth 5 score cp 40 upperbound nodes 5 pv a1a2').bound, 'upperbound');
});
test('parseInfo: ignores lines without a score', () => {
  assert.equal(parseInfo('info depth 3 currmove e2e4 currmovenumber 1'), null);
  assert.equal(parseInfo('info string NNUE evaluation using nn.nnue'), null);
  assert.equal(parseInfo('bestmove e2e4'), null);
});
test('toWhite flips for Black to move', () => {
  assert.deepEqual(toWhite({ cp: 30 }, 'w'), { cp: 30 });
  assert.deepEqual(toWhite({ cp: 30 }, 'b'), { cp: -30 });
  assert.deepEqual(toWhite({ mate: 2 }, 'b'), { mate: -2 });
  assert.deepEqual(toWhite({ mate: -2 }, 'b'), { mate: 2 });
  assert.deepEqual(toWhite({ mate: 0 }, 'w'), { mate: 0, mated: 'w' });
});
test('parseBestmove', () => {
  assert.equal(parseBestmove('bestmove e2e4 ponder e7e5'), 'e2e4');
  assert.equal(parseBestmove('bestmove (none)'), null);
  assert.equal(parseBestmove('info depth 1'), null);
});

// ---- fake worker ----
function fakeFactory(script) {
  const sent = [];
  const factory = () => {
    const w = {
      onmessage: null, onerror: null, terminated: false,
      emit(line) { setImmediate(() => w.onmessage && w.onmessage({ data: line })); },
      postMessage(cmd) { sent.push(cmd); script(cmd, w, sent); },
      terminate() { w.terminated = true; },
    };
    factory.last = w;
    return w;
  };
  factory.sent = sent;
  return factory;
}
const handshake = (cmd, w) => { if (cmd === 'uci') w.emit('uciok'); if (cmd === 'isready') w.emit('readyok'); };

test('engine: handshake, analyse, white-view conversion, queueing', async () => {
  const f = fakeFactory((cmd, w) => {
    handshake(cmd, w);
    if (cmd.startsWith('go ')) {
      const fen = f.sent.filter(c => c.startsWith('position fen ')).pop();
      const black = fen.includes(' b ');
      w.emit('info depth 8 score cp 50 pv ' + (black ? 'e7e5' : 'e2e4'));
      w.emit('info depth 10 score cp 60 lowerbound pv ' + (black ? 'e7e5' : 'e2e4'));   // bound line after an exact one is ignored
      w.emit('info depth 10 multipv 1 score cp 70 pv ' + (black ? 'e7e5 g1f3' : 'e2e4 e7e5'));
      w.emit('bestmove ' + (black ? 'e7e5' : 'e2e4'));
    }
  });
  const e = createEngine({ workerFactory: f });
  assert.equal(await e.ready(), true);
  const [a, b] = await Promise.all([e.analyse(START, { movetime: 100, depth: 9 }), e.analyse(BLACK_TO_MOVE, { movetime: 100 })]);
  assert.equal(a.bestmove, 'e2e4'); assert.deepEqual(a.score, { cp: 70 }); assert.deepEqual(a.pv, ['e2e4', 'e7e5']); assert.equal(a.depth, 10);
  assert.equal(b.bestmove, 'e7e5'); assert.deepEqual(b.score, { cp: -70 });
  // requests ran one after the other: position/go pairs never interleave
  const seq = f.sent.filter(c => c.startsWith('position') || c.startsWith('go')).map(c => c.split(' ')[0]);
  assert.deepEqual(seq, ['position', 'go', 'position', 'go']);
  assert.ok(f.sent.some(c => c === 'go movetime 100 depth 9'));
  e.destroy();
  assert.ok(f.last.terminated);
});

test('engine: mate score and checkmated position', async () => {
  const f = fakeFactory((cmd, w) => {
    handshake(cmd, w);
    if (cmd.startsWith('go')) { w.emit('info depth 0 score mate 0'); w.emit('bestmove (none)'); }
  });
  const e = createEngine({ workerFactory: f });
  const r = await e.analyse('7k/5Q2/6K1/8/8/8/8/8 b - - 0 1', { movetime: 50 });
  assert.equal(r.bestmove, null); assert.deepEqual(r.score, { mate: 0, mated: 'b' }); assert.deepEqual(r.pv, []);
  e.destroy();
});

// Stockfish prints lowerbound/upperbound lines mid-search: their score is only a bound and their PV is cut short
async function analyseWith(lines, opts = { movetime: 50 }) {
  const f = fakeFactory((cmd, w) => {
    handshake(cmd, w);
    if (cmd.startsWith('go')) { for (const l of lines) w.emit(l); }
  });
  const e = createEngine({ workerFactory: f });
  const r = await e.analyse(START, opts);
  e.destroy();
  return r;
}

test('engine: a deeper bound line after an exact one keeps the exact PV and score', async () => {
  const r = await analyseWith([
    'info depth 12 score cp 40 pv e2e4 e7e5 g1f3 b8c6 f1b5 a7a6',
    'info depth 13 score cp 55 lowerbound pv e2e4 e7e5',
    'info depth 14 score cp 20 upperbound pv e2e4 c7c5',
    'bestmove e2e4 ponder e7e5',
  ]);
  assert.deepEqual(r.score, { cp: 40 });
  assert.deepEqual(r.pv, ['e2e4', 'e7e5', 'g1f3', 'b8c6', 'f1b5', 'a7a6']);
  assert.equal(r.depth, 12);
});

test('engine: a deeper exact line still replaces a shallower exact one after bound lines', async () => {
  const r = await analyseWith([
    'info depth 12 score cp 40 pv e2e4 e7e5 g1f3',
    'info depth 13 score cp 55 lowerbound pv e2e4 e7e5',
    'info depth 13 score cp 50 pv d2d4 d7d5 c2c4 e7e6',
    'bestmove d2d4',
  ]);
  assert.deepEqual(r.score, { cp: 50 }); assert.deepEqual(r.pv, ['d2d4', 'd7d5', 'c2c4', 'e7e6']); assert.equal(r.depth, 13);
});

test('engine: bound lines are kept only until an exact line arrives', async () => {
  // only bound lines: the deepest one is used
  const a = await analyseWith([
    'info depth 5 score cp 10 lowerbound pv e2e4',
    'info depth 6 score cp 30 upperbound pv d2d4 d7d5',
    'bestmove d2d4',
  ]);
  assert.deepEqual(a.score, { cp: 30 }); assert.deepEqual(a.pv, ['d2d4', 'd7d5']); assert.equal(a.depth, 6);
  // an exact line replaces a bound one, even a shallower exact line
  const b = await analyseWith([
    'info depth 9 score cp 70 lowerbound pv e2e4 e7e5',
    'info depth 8 score cp 35 pv g1f3 d7d5 d2d4 g8f6',
    'bestmove g1f3',
  ]);
  assert.deepEqual(b.score, { cp: 35 }); assert.deepEqual(b.pv, ['g1f3', 'd7d5', 'd2d4', 'g8f6']); assert.equal(b.depth, 8);
});

test('engine: bound handling is per multipv', async () => {
  const r = await analyseWith([
    'info depth 10 multipv 1 score cp 40 pv e2e4 e7e5 g1f3',
    'info depth 10 multipv 2 score cp 30 pv d2d4 d7d5 c2c4',
    'info depth 11 multipv 1 score cp 60 lowerbound pv e2e4 e7e5',
    'info depth 11 multipv 2 score cp 35 pv d2d4 g8f6 c2c4 e7e6',
    'bestmove e2e4',
  ], { movetime: 50, multipv: 2 });
  assert.deepEqual(r.lines.map(l => [l.multipv, l.depth, l.score.cp, l.pv.length]), [[1, 10, 40, 3], [2, 11, 35, 4]]);
});

test('engine: ready() resolves false on worker error, never throws', async () => {
  const f = fakeFactory((cmd, w) => { if (cmd === 'uci') setImmediate(() => w.onerror && w.onerror({ message: 'boom' })); });
  const e = createEngine({ workerFactory: f });
  assert.equal(await e.ready(), false);
  await assert.rejects(e.analyse(START, { movetime: 10 }), /unavailable/);
});

test('engine: ready() resolves false when the factory throws', async () => {
  const e = createEngine({ workerFactory: () => { throw new Error('no Worker'); } });
  assert.equal(await e.ready(), false);
});

test('engine: ready() resolves false on startup timeout', async () => {
  const e = createEngine({ workerFactory: fakeFactory(() => {}), readyTimeout: 60 });
  assert.equal(await e.ready(), false);
});

test('engine: per-request timeout rejects and drops the worker', async () => {
  const f = fakeFactory(handshake);   // never answers "go"
  const e = createEngine({ workerFactory: f, slack: 50 });
  await assert.rejects(e.analyse(START, { movetime: 20 }), /timed out/);
  assert.ok(f.last.terminated);
  e.destroy();
});

test('engine: stop() sends stop and cancels queued requests', async () => {
  const f = fakeFactory((cmd, w) => {
    handshake(cmd, w);
    if (cmd === 'stop') { w.emit('info depth 3 score cp 5 pv e2e4'); w.emit('bestmove e2e4'); }
  });
  const e = createEngine({ workerFactory: f });
  const a = e.analyse(START, { movetime: 5000 });
  const b = e.analyse(START, { movetime: 5000 });
  b.catch(() => {});
  await e.ready(); await new Promise(r => setTimeout(r, 20));
  e.stop();
  const ra = await a;
  assert.equal(ra.bestmove, 'e2e4');
  await assert.rejects(b, err => err.cancelled === true);
  e.destroy();
});

// ---- real engine under Node (skipped if the package or its wasm won't load here) ----
let real = null;
try {
  const require = createRequire(import.meta.url);
  real = require('stockfish');
  real.findEngine('lite-single');
} catch (e) { real = null; }

function nodeWorkerFactory() {
  return () => {
    const w = { onmessage: null, onerror: null };
    // deliver asynchronously like a real Worker (the node engine is not re-entrant: commands sent from inside its output callback get lost)
    const eng = real('lite-single', line => setImmediate(() => { if (w.onmessage) w.onmessage({ data: line }); }));
    w.postMessage = cmd => eng.processCommand(cmd);
    w.terminate = () => { try { eng.terminate(); } catch (e) { /* ignore */ } };
    return w;
  };
}

test('real engine: finds mate in one, scores in White view', { skip: real ? false : 'stockfish package not available', timeout: 60000 }, async t => {
  const e = createEngine({ workerFactory: nodeWorkerFactory(), readyTimeout: 30000 });
  try {
    if (!(await e.ready())) { t.skip('stockfish could not start under this Node'); return; }
    // White: Qh5#-style position: Black king h8, White queen f7 would be mate; here White to move, Qg7#
    const w = await e.analyse('7k/5Q2/6K1/8/8/8/8/8 w - - 0 1', { movetime: 300, depth: 12 });
    assert.equal(w.bestmove, 'f7g7'); assert.equal(w.score.mate, 1);
    // same position with colours swapped: Black mates, score negative in White's view
    const b = await e.analyse('7K/5q2/6k1/8/8/8/8/8 b - - 0 1', { movetime: 300, depth: 12 });
    assert.equal(b.bestmove, 'f7g7'); assert.equal(b.score.mate, -1);
    // hanging queen: White up a queen is clearly positive
    const q = await e.analyse('4k3/8/8/8/8/8/8/Q3K3 w - - 0 1', { movetime: 200, depth: 10 });
    assert.ok(q.score.cp > 500 || q.score.mate > 0, JSON.stringify(q.score));
  } finally { e.destroy(); }
});
