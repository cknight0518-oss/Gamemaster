import test from 'node:test';
import assert from 'node:assert/strict';
import {
  registerGame, getGames, getGame, buildQueue, createSession, resumeSession, isDue, SCHED, dueCount, placementQueue, moduleStatus,
} from '../../src/core/index.js';
import { unregisterGame } from '../../src/core/registry.js';
import { makeGame, makeCoinFlip, makeStore, makeClock, FakeStorage, runSession } from './helpers.mjs';

const midnightAfter = (t) => { const d = new Date(t); return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1).getTime(); };

test('missed item: re-queued 3-5 positions later, repeat leaves scheduler state alone, due tomorrow (local midnight) and not before', () => {
  const game = makeGame({ perModule: 60 });
  const seenOffsets = new Set();
  for (let trial = 0; trial < 60; trial++) {
    const { store, clock } = makeStore();
    const gs = store.gameState('chess');
    gs.settings.puzzleBand = { min: 0, max: 5000 };
    const queue = buildQueue({ game, gameState: gs, now: clock.t, length: 12, seed: trial });
    const s = createSession({ game, store, kind: 'quick', queue, now: clock.t });
    const first = s.current();
    const out = s.record({ correct: false, timeMs: 4000 });
    assert.equal(out.requeued, true);
    const offs = s.total - queue.length;
    assert.equal(offs, 1, 'queue grew by exactly one');
    // find where the repeat sits relative to the missed item (position 0)
    const persisted = store.gameState('chess').activeSession.queue;
    const at = persisted.indexOf(first.id, 1);
    assert.ok(at >= 3 && at <= 5, `repeat at offset ${at}`);
    seenOffsets.add(at);

    // item state right after the miss
    const afterMiss = { ...store.gameState('chess').items[first.id] };
    assert.equal(afterMiss.seen, 1);
    assert.equal(afterMiss.interval, 0);
    assert.equal(afterMiss.due, midnightAfter(clock.t), 'due tomorrow at local midnight');
    assert.equal(isDue(afterMiss, clock.t), false);
    assert.equal(isDue(afterMiss, afterMiss.due - 1), false, 'not before');
    assert.equal(isDue(afterMiss, afterMiss.due), true, 'and from midnight on');

    // play on until the repeat shows up; answer it correctly
    let d = s.next(), pos = 1, answeredRepeat = false;
    while (d) {
      if (s.isRetry) {
        assert.equal(d.id, first.id);
        assert.equal(pos, at);
        const attemptsBefore = store.gameState('chess').attempts.length;
        s.record({ correct: true, timeMs: 1500 });
        answeredRepeat = true;
        assert.equal(store.gameState('chess').attempts.length, attemptsBefore + 1, 'the repeat is logged as an attempt');
        assert.deepEqual(store.gameState('chess').items[first.id], afterMiss, 'but does not touch the scheduler state');
      } else {
        const r = s.record({ correct: true, timeMs: 1000 });
        void r;
      }
      d = s.next(); pos++;
    }
    assert.ok(answeredRepeat);
    // the repeat never re-queues again, even if missed; streak is unaffected by retries
  }
  assert.deepEqual([...seenOffsets].sort(), [3, 4, 5], 'all three offsets occur');
});

test('missed item near the end of the queue goes to the end; retry misses do not loop', () => {
  const game = makeGame();
  const { store, clock } = makeStore();
  const ids = game.drills.slice(0, 3).map((d) => d.id);
  const s = createSession({ game, store, kind: 'quick', queue: ids, now: clock.t });
  s.record({ correct: false, timeMs: 1 });
  assert.equal(store.gameState('chess').activeSession.queue.length, 4);
  assert.equal(store.gameState('chess').activeSession.queue[3], ids[0]);
  s.next(); s.record({ correct: true, timeMs: 1 }); s.next(); s.record({ correct: true, timeMs: 1 }); s.next();
  assert.equal(s.isRetry, true);
  const out = s.record({ correct: false, timeMs: 1 });
  assert.equal(out.requeued, false);
  assert.equal(out.ended, true);
  assert.equal(s.next(), null);
  assert.equal(s.done, true);
});

test('record(): attempts carry id/drillId/moduleId/tags/mode/sessionId; saves after every item; per-module best streak', () => {
  const game = makeGame();
  const { store, storage, clock } = makeStore();
  const ids = game.drills.slice(0, 6).map((d) => d.id);
  const s = createSession({ game, store, kind: 'learning', queue: ids, now: clock.t });
  const outs = [];
  for (let i = 0; i < 4; i++) { clock.tick(1000); outs.push(s.record({ correct: true, timeMs: 900 })); s.next(); }
  assert.deepEqual(outs.map((o) => o.newBest), [false, false, true, true], 'newBest from a streak of 3');
  const g = store.gameState('chess');
  assert.equal(g.attempts.length, 4);
  const a = g.attempts[0];
  assert.match(a.id, /^[0-9a-z]+-[0-9a-z]+$/);
  assert.deepEqual([a.drillId, a.moduleId, a.mode, a.sessionId, a.correct, a.timeMs], [ids[0], 'm1', 'learning', s.id, true, 900]);
  assert.ok(Array.isArray(a.tags) && a.tags.length > 0);
  assert.equal(g.bests.m1, 4);
  assert.equal(s.streak, 4);
  // saved synchronously to localStorage after every item
  const saved = JSON.parse(storage.getItem('gamemaster.v1'));
  assert.equal(saved.profiles.Chris.games.chess.attempts.length, 4);
  assert.equal(saved.profiles.Chris.games.chess.activeSession.pos, 4);
  s.record({ correct: false, timeMs: 1 });
  assert.equal(s.streak, 0);
  assert.equal(s.bestStreak, 4);
});

test('resume: closing the tab mid-session and reopening continues at the right item', () => {
  const game = makeGame();
  const storage = new FakeStorage();
  const clock = makeClock();
  const A = makeStore({ storage, clock });
  const gs = A.store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  const queue = buildQueue({ game, gameState: gs, now: clock.t, length: 10, seed: 4 });
  const s = createSession({ game, store: A.store, kind: 'quick', queue, now: clock.t });
  s.record({ correct: true, timeMs: 1 }); s.next();
  s.record({ correct: false, timeMs: 1 }); s.next();
  s.record({ correct: true, timeMs: 1 }); // answered but not advanced when the "tab closed"
  const expectedNext = s.next().id;
  const B = makeStore({ storage, clock });
  const r = resumeSession({ game, store: B.store });
  assert.ok(r);
  assert.equal(r.current().id, expectedNext);
  assert.equal(r.index, 3);
  assert.equal(r.total, 11, '10 items + 1 re-queued miss');
  assert.equal(r.streak, 1);
  assert.equal(r.bestStreak, 1);
  assert.equal(r.results.length, 3);
  runSession(r, () => true);
  const sum = r.end();
  assert.equal(sum.served, 10, 'retries are not counted as served');
  assert.equal(B.store.gameState('chess').activeSession.cleared, true);
  assert.equal(resumeSession({ game, store: B.store }), null);
  assert.equal(B.store.profile().sessions.length, 1);
});

test('summary: accuracy, best streak, missed tags, mastery change, last-session comparison, rush not resumable', () => {
  const game = makeGame();
  const { store, clock } = makeStore();
  const gs = store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  const ids = game.drills.filter((d) => d.moduleId === 'm1').slice(0, 10).map((d) => d.id);
  let s = createSession({ game, store, kind: 'quick', queue: ids, now: clock.t });
  const miss = new Set([ids[4], ids[9]]), tried = new Set();
  runSession(s, (d) => { const first = !tried.has(d.id); tried.add(d.id); return !(first && miss.has(d.id)); }); // 8/10 first attempts; retries correct
  let sum = s.end();
  assert.equal(sum.served, 10);
  assert.equal(sum.correct, 8);
  assert.equal(sum.accuracy, 0.8);
  assert.equal(sum.lastSession, null);
  assert.ok(sum.mostMissedTag);
  assert.equal(sum.missed.length, 2);
  assert.equal(sum.moduleChanges[0].moduleId, 'm1');
  assert.equal(sum.moduleChanges[0].before, 0);
  assert.ok(sum.moduleChanges[0].after > 0);
  assert.equal(s.end(), sum, 'end() is idempotent');
  assert.equal(store.profile().sessions.length, 1);
  clock.tick(60000);
  s = createSession({ game, store, kind: 'quick', queue: ids, now: clock.t });
  runSession(s, () => true);
  sum = s.end();
  assert.equal(sum.accuracy, 1);
  assert.equal(sum.lastSession.accuracy, 0.8, 'compared with the previous quick session');
  assert.equal(store.profile().sessions.length, 2);
  // empty sessions are not logged
  const e = createSession({ game, store, kind: 'quick', queue: ids, now: clock.t });
  e.end();
  assert.equal(store.profile().sessions.length, 2);
});

test('blocks(10) and fatigue(): last-10 accuracy >= 25 points below the earlier accuracy, min 20 items', () => {
  const game = makeGame({ perModule: 60 });
  const { store, clock } = makeStore();
  const ids = game.drills.slice(0, 30).map((d) => d.id);
  const s = createSession({ game, store, kind: 'learning', queue: ids, now: clock.t });
  // first 20 first-attempts: 18 right; last 10: 5 right. Retries (answered correct) must not count.
  let n = 0, fatigueAt = [];
  for (let d = s.current(); d; d = s.next()) {
    if (s.isRetry) { s.record({ correct: true, timeMs: 1 }); continue; }
    const correct = n < 20 ? n % 10 !== 9 : n % 2 === 0;
    s.record({ correct, timeMs: 1 });
    n++;
    fatigueAt.push(s.fatigue());
  }
  assert.equal(n, 30);
  const b = s.blocks(10);
  assert.deepEqual(b.map((x) => [x.n, x.correct]), [[10, 9], [10, 9], [10, 5]]);
  assert.equal(b[2].acc, 0.5);
  assert.equal(fatigueAt[18], false, 'under 20 items in: never');
  // earlier acc = 18/20 = .9; last 10 = .5 -> drop .4 >= .25
  assert.equal(s.fatigue(), true);
  assert.equal(s.summary().fatigue, true);
});

test('rush: no re-queue, three misses end it, high score and attempts logged with mode rush', () => {
  const game = makeGame({ perModule: 100 });
  const { store, clock } = makeStore();
  const gs = store.gameState('chess');
  gs.settings.puzzleBand = { min: 600, max: 1300 };
  const queue = (store.gameState('chess'), buildQueue({ game, gameState: gs, now: clock.t, length: 30, seed: 1 }));
  const s = createSession({ game, store, kind: 'rush', queue, now: clock.t });
  const outs = [];
  const pattern = [true, true, true, false, true, false, true, false];
  for (const c of pattern) { outs.push(s.record({ correct: c, timeMs: 800 })); if (outs.at(-1).ended) break; s.next(); }
  assert.deepEqual(outs.map((o) => o.ended), [false, false, false, false, false, false, false, true]);
  assert.ok(outs.every((o) => !o.requeued));
  assert.equal(s.current(), null);
  assert.equal(s.done, true);
  const sum = s.end();
  assert.equal(sum.rushScore, 5);
  assert.equal(sum.newRushRecord, true);
  assert.equal(store.gameState('chess').rush.high, 5);
  assert.ok(store.gameState('chess').attempts.every((a) => a.mode === 'rush'));
  assert.equal(store.gameState('chess').activeSession, null, 'rush never persists a live session');
  // a lower score does not replace the record
  const s2 = createSession({ game, store, kind: 'rush', queue, now: clock.t });
  s2.record({ correct: true, timeMs: 1 }); s2.next();
  const sum2 = s2.end();
  assert.equal(sum2.newRushRecord, undefined);
  assert.equal(sum2.highScore, 5);
  assert.equal(resumeSession({ game, store }), null);
});

test('placement session sets the estimate and puzzle band', () => {
  const spec = [];
  for (let i = 0; i < 300; i++) spec.push({ id: 'p' + i, moduleId: i % 2 ? 'm2' : 'm1', type: 'tactic', tags: ['fork'], difficulty: 600 + i * 6, payload: {} });
  const game = { id: 'chess', name: 'c', version: 1, drills: spec, drillTypes: ['tactic'], modules: [{ id: 'm1', title: 'a', level: 'adult', drillIds: [] }, { id: 'm2', title: 'b', level: 'adult', drillIds: [] }] };
  const { store, clock } = makeStore();
  const queue = placementQueue(game, store.gameState('chess'));
  const s = createSession({ game, store, kind: 'placement', queue, now: clock.t });
  runSession(s, (d, i) => i < 10);
  const sum = s.end();
  assert.deepEqual(sum.placement, { estimate: 1600, band: { min: 1300, max: 1900 } });
  const g = store.gameState('chess');
  assert.equal(g.placement.done, true);
  assert.equal(g.placement.estimate, 1600);
  assert.deepEqual(g.settings.puzzleBand, { min: 1300, max: 1900 });
  assert.ok(g.settings.updatedAt > 0);
});

test('unlocking happens as attempts accumulate (module 2 unlocks after module 1 is mastered)', () => {
  const game = makeGame({ perModule: 50 });
  const { store, clock } = makeStore();
  const gs = store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  assert.equal(moduleStatus(game, gs, 'm2'), 'locked');
  const ids = game.drills.filter((d) => d.moduleId === 'm1').map((d) => d.id); // 50 drills
  const s = createSession({ game, store, kind: 'learning', queue: ids.slice(0, 45), now: clock.t });
  runSession(s, () => true);
  assert.equal(moduleStatus(game, store.gameState('chess'), 'm1'), 'mastered');
  assert.equal(moduleStatus(game, store.gameState('chess'), 'm2'), 'unlocked');
  assert.equal(moduleStatus(game, store.gameState('chess'), 'm3'), 'locked');
});

test('a dummy second game registers and works with buildQueue/createSession without touching core', () => {
  const chess = makeGame();
  const coin = makeCoinFlip();
  registerGame(chess);
  registerGame(coin);
  try {
    assert.deepEqual(getGames().map((g) => g.id).sort(), ['chess', 'coinflip']);
    assert.equal(getGame('coinflip'), coin);
    // its renderer contract works
    const container = {}; const results = [];
    coin.render(coin.drills[0], container, (r) => results.push(r));
    container.buttons[0].click(); container.buttons[1].click();
    assert.equal(results.length, 1, 'onResult exactly once');
    assert.equal(results[0].correct, true);

    const { store, clock } = makeStore();
    const gs = store.gameState('coinflip');
    const queue = buildQueue({ game: coin, gameState: gs, now: clock.t, length: 2, seed: 1 });
    assert.deepEqual(queue.sort(), ['cf1', 'cf2']);
    const s = createSession({ game: coin, store, kind: 'quick', queue, now: clock.t });
    runSession(s, (d) => d.id === 'cf1');
    const sum = s.end();
    assert.equal(sum.served, 2);
    assert.equal(sum.accuracy, 0.5);
    assert.equal(store.gameState('coinflip').attempts.length, 3, '2 + 1 re-queued repeat');
    assert.equal(dueCount(coin, store.gameState('coinflip'), clock.t + 2 * 86400000), 2);
    // chess state untouched
    assert.equal(store.gameState('chess').attempts.length, 0);
    assert.equal(moduleStatus(coin, store.gameState('coinflip'), 'c1'), 'unlocked');
  } finally {
    unregisterGame('chess'); unregisterGame('coinflip');
  }
});

test('registerGame validates', () => {
  assert.throws(() => registerGame({}));
  assert.throws(() => registerGame({ id: 'x', modules: [], drills: [{ id: 'a' }, { id: 'a' }] }), /duplicate/);
  assert.equal(SCHED.requeueMin, 3);
});

test('record keeps detail.sheet on the result and in activeSession', () => {
  const game = makeGame({ perModule: 30 });
  const { store, clock } = makeStore();
  const gs = store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  const queue = buildQueue({ game, gameState: gs, now: clock.t, length: 5, seed: 3 });
  const s = createSession({ game, store, kind: 'quick', queue, now: clock.t });
  s.record({ correct: false, timeMs: 4000, detail: { sheet: { your: 'Nf6+', book: 'Ne7+' }, movesPlayed: ['a1a2'] } });
  assert.deepEqual(s.results[0].sheet, { your: 'Nf6+', book: 'Ne7+' });
  assert.deepEqual(store.gameState('chess').activeSession.results[0].sheet, { your: 'Nf6+', book: 'Ne7+' });
  assert.equal('movesPlayed' in s.results[0], false, 'only the sheet is kept, not the whole detail');
});

test('record without a sheet stores none', () => {
  const game = makeGame({ perModule: 30 });
  const { store, clock } = makeStore();
  const gs = store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  const queue = buildQueue({ game, gameState: gs, now: clock.t, length: 5, seed: 4 });
  const s = createSession({ game, store, kind: 'quick', queue, now: clock.t });
  s.record({ correct: true, timeMs: 2000, detail: { movesPlayed: [] } });
  s.next();
  s.record({ correct: true, timeMs: 2000 });
  assert.equal('sheet' in s.results[0], false);
  assert.equal('sheet' in s.results[1], false);
});

test('planned stays the first-attempt count when a miss is re-queued', () => {
  const game = makeGame({ perModule: 30 });
  const { store, clock } = makeStore();
  const gs = store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  const queue = buildQueue({ game, gameState: gs, now: clock.t, length: 6, seed: 5 });
  const s = createSession({ game, store, kind: 'quick', queue, now: clock.t });
  s.record({ correct: false, timeMs: 1000 });
  assert.equal(s.total, queue.length + 1);
  assert.equal(s.planned, queue.length);
});
