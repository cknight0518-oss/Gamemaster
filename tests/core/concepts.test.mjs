import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildQueue, rushQueue, placementQueue, merge, migrate, moduleStatus, createSession, registerGame,
  isTaught, markTaught, drillReady, seedTaughtFromHistory, dueCount, mostMissedTags,
} from '../../src/core/index.js';
import { unregisterGame } from '../../src/core/registry.js';
import { makeGame, makeStore, makeClock, FakeDb, sleep } from './helpers.mjs';

const setup = () => {
  const game = makeGame({ perModule: 60 });
  const { store, clock, db, storage } = makeStore();
  const gs = store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  return { game, gs, store, clock, db, storage };
};
const tagConcepts = (game) => game.drills.forEach((d, i) => { d.conceptIds = ['c' + (i % 3)]; d.conceptId = 'c' + (i % 3); });

test('markTaught sets taughtAt and updatedAt, no-op when already taught', () => {
  const { gs } = setup();
  assert.deepEqual(gs.concepts, {});
  assert.equal(isTaught(gs, 'a'), false);
  assert.equal(markTaught(gs, 'a', 100), true);
  assert.deepEqual(gs.concepts.a, { taughtAt: 100, updatedAt: 100 });
  assert.equal(isTaught(gs, 'a'), true);
  assert.equal(markTaught(gs, 'a', 200), false);
  assert.deepEqual(gs.concepts.a, { taughtAt: 100, updatedAt: 100 });
});

test('drillReady: true without conceptIds, false until every id is taught', () => {
  const { gs } = setup();
  assert.equal(drillReady({ id: 'x' }, gs), true);
  assert.equal(drillReady({ id: 'x', conceptIds: [] }, gs), true);
  const d = { id: 'x', conceptIds: ['a', 'b'] };
  assert.equal(drillReady(d, gs), false);
  markTaught(gs, 'a', 1);
  assert.equal(drillReady(d, gs), false);
  markTaught(gs, 'b', 2);
  assert.equal(drillReady(d, gs), true);
});

test('buildQueue never returns an untaught drill; empty when nothing is taught', () => {
  const { game, gs, clock } = setup();
  tagConcepts(game);
  assert.deepEqual(buildQueue({ game, gameState: gs, now: clock.t, length: 10, seed: 1 }), []);
  markTaught(gs, 'c1', clock.t);
  const byId = new Map(game.drills.map((d) => [d.id, d]));
  for (let seed = 0; seed < 10; seed++) {
    const q = buildQueue({ game, gameState: gs, now: clock.t, length: 10, seed });
    assert.ok(q.length > 0);
    for (const id of q) assert.deepEqual(byId.get(id).conceptIds, ['c1']);
  }
});

test('concept option keeps only that concept; untaught concept gives []', () => {
  const { game, gs, clock } = setup();
  tagConcepts(game);
  assert.deepEqual(buildQueue({ game, gameState: gs, now: clock.t, length: 10, seed: 1, concept: 'c2' }), []);
  markTaught(gs, 'c0', 1); markTaught(gs, 'c2', 1);
  const byId = new Map(game.drills.map((d) => [d.id, d]));
  const q = buildQueue({ game, gameState: gs, now: clock.t, length: 10, seed: 1, concept: 'c2' });
  assert.ok(q.length > 0);
  for (const id of q) assert.equal(byId.get(id).conceptId, 'c2');
});

test('rushQueue is gated; placementQueue is not', () => {
  const { game, gs } = setup();
  tagConcepts(game);
  assert.deepEqual(rushQueue(game, gs, 1), []);
  assert.equal(placementQueue(game, gs).length, 15);
  markTaught(gs, 'c0', 1);
  const byId = new Map(game.drills.map((d) => [d.id, d]));
  const r = rushQueue(game, gs, 1);
  assert.ok(r.length > 0);
  for (const id of r) assert.deepEqual(byId.get(id).conceptIds, ['c0']);
});

const recWith = (concepts, extra = {}) => ({ schema: 1, updatedAt: 1, profiles: { Chris: { ...extra, games: { chess: { concepts } } } } });

test('merge: union of keys, newer updatedAt per key, commutative', () => {
  const a = recWith({ x: { taughtAt: 5, updatedAt: 5 }, y: { taughtAt: 1, updatedAt: 9 } });
  const b = recWith({ y: { taughtAt: 2, updatedAt: 3 }, z: { taughtAt: 4, updatedAt: 4 } });
  const ab = merge(a, b), ba = merge(b, a);
  assert.deepEqual(ab, ba);
  assert.deepEqual(ab.profiles.Chris.games.chess.concepts, {
    x: { taughtAt: 5, updatedAt: 5 }, y: { taughtAt: 1, updatedAt: 9 }, z: { taughtAt: 4, updatedAt: 4 },
  });
  const t1 = recWith({ k: { taughtAt: 1, updatedAt: 7 } }), t2 = recWith({ k: { taughtAt: 2, updatedAt: 7 } });
  assert.deepEqual(merge(t1, t2), merge(t2, t1));
});

test('applyReset drops markers older than resetAt', () => {
  const a = recWith({ old: { taughtAt: 1, updatedAt: 10 }, fresh: { taughtAt: 50, updatedAt: 50 } }, { resetAt: 30 });
  const m = merge(a, recWith({}));
  assert.deepEqual(Object.keys(m.profiles.Chris.games.chess.concepts), ['fresh']);
});

test('migrate of an old record yields concepts {}', () => {
  const r = migrate({ profiles: { Chris: { games: { chess: { attempts: [], items: {} } } } } });
  assert.deepEqual(r.profiles.Chris.games.chess.concepts, {});
  const r2 = migrate({ profiles: { Chris: { games: { chess: { concepts: { a: { taughtAt: 3, updatedAt: 4 }, bad: 5 } } } } } });
  assert.deepEqual(r2.profiles.Chris.games.chess.concepts, { a: { taughtAt: 3, updatedAt: 4 } });
});

test('storage round trip writes concepts in the core doc and reads them back', async () => {
  const db = new FakeDb();
  const A = makeStore({ db });
  await A.store.connectAccount();
  A.store.update(() => { markTaught(A.store.gameState('chess'), 'c1', A.clock.t); });
  await A.store.saveNow();
  await sleep(20);
  const path = db.paths().find((p) => p.endsWith('-chess-core'));
  assert.ok(path);
  assert.deepEqual(Object.keys(db.raw(path).concepts), ['c1']);
  const B = makeStore({ db });
  await B.store.connectAccount();
  assert.equal(isTaught(B.store.gameState('chess'), 'c1'), true);
});

test('session.record copies a plain detail.stat, drops other shapes', () => {
  const game = makeGame({ id: 'chess', perModule: 10 });
  registerGame(game);
  try {
    const run = (stat) => {
      const { store, clock } = makeStore();
      const s = createSession({ game, store, kind: 'quick', queue: [game.drills[0].id, game.drills[1].id], now: clock.t });
      s.record({ correct: true, timeMs: 10, detail: { stat } });
      const att = store.gameState('chess').attempts;
      return att[att.length - 1];
    };
    assert.deepEqual(run({ moves: 3, ok: true, kind: 'x' }).stat, { moves: 3, ok: true, kind: 'x' });
    assert.equal('stat' in run([1, 2]), false);
    assert.equal('stat' in run('str'), false);
    assert.equal('stat' in run(null), false);
    assert.equal('stat' in run({ a: { b: 1 } }), false);
    assert.equal('stat' in run(Object.fromEntries(Array.from({ length: 9 }, (_, i) => ['k' + i, i]))), false);
  } finally { unregisterGame(game.id); }
});

test('module with open: true is unlocked from the start', () => {
  const game = makeGame();
  game.modules[2].open = true;
  const { gs } = setup();
  assert.equal(moduleStatus(game, gs, 'm3'), 'unlocked');
  assert.equal(moduleStatus(game, gs, 'm2'), 'locked');
  gs.modules.m3 = { status: 'mastered', manual: false, updatedAt: 1 };
  assert.equal(moduleStatus(game, gs, 'm3'), 'mastered');
});

test('seedTaughtFromHistory: old record with history gets drills back; fresh stays untaught; idempotent', () => {
  const game = makeGame({ perModule: 30 });
  tagConcepts(game);
  game.conceptById = (id) => (id === 'c1' ? { id, requires: ['c2'] } : { id });
  const m1 = game.drills.filter((d) => d.moduleId === 'm1');
  const old = migrate({ profiles: { Chris: { games: { chess: {
    attempts: [{ id: 'a1', drillId: m1[0].id, correct: true, at: 5, tags: [] }],
    items: { [m1[1].id]: { seen: 3, correct: 2, updatedAt: 5, box: 1, due: 0 } },
  } } } } });
  const gs = old.profiles.Chris.games.chess;
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  assert.deepEqual(buildQueue({ game, gameState: gs, now: 1e12, length: 10, seed: 1 }), []);
  const n = seedTaughtFromHistory(game, gs, 100);
  assert.ok(n > 0);
  for (const id of [m1[0].conceptIds[0], m1[1].conceptIds[0]]) assert.equal(isTaught(gs, id), true);
  assert.ok(buildQueue({ game, gameState: gs, now: 1e12, length: 10, seed: 1 }).length > 0);
  assert.ok(dueCount(game, gs, 1e12) > 0);
  assert.ok(rushQueue(game, gs, 1).length > 0);
  assert.equal(seedTaughtFromHistory(game, gs, 200), 0);
  // requires: marking c1 via history also marks c2
  const gs2 = migrate({}).profiles ? { concepts: {}, items: { [game.drills.find((d) => d.conceptIds[0] === 'c1').id]: { seen: 1 } }, attempts: [] } : null;
  seedTaughtFromHistory(game, gs2, 1);
  assert.equal(isTaught(gs2, 'c1'), true);
  assert.equal(isTaught(gs2, 'c2'), true);
  // fresh record: nothing taught
  const fresh = migrate({ profiles: { Chris: { games: { chess: {} } } } }).profiles.Chris.games.chess;
  assert.equal(seedTaughtFromHistory(game, fresh, 1), 0);
  assert.deepEqual(fresh.concepts, {});
});

test('seedTaughtFromHistory: placement and practice answers do not count as taught', () => {
  const game = makeGame({ perModule: 30 });
  tagConcepts(game);
  const m1 = game.drills.filter((d) => d.moduleId === 'm1');
  const gs = migrate({ profiles: { Chris: { games: { chess: {
    attempts: [
      { id: 'p1', drillId: m1[0].id, correct: true, at: 5, tags: [], mode: 'placement' },
      { id: 'p2', drillId: m1[1].id, correct: true, at: 6, tags: [], mode: 'practice' },
    ],
    items: { [m1[0].id]: { seen: 1, correct: 1, updatedAt: 5, box: 1, due: 0 } },
  } } } } }).profiles.Chris.games.chess;
  assert.equal(seedTaughtFromHistory(game, gs, 1), 0);
  assert.deepEqual(gs.concepts, {});
  // a later quick-session attempt on the same drill does count
  gs.attempts.push({ id: 'q1', drillId: m1[0].id, correct: true, at: 7, tags: [], mode: 'quick' });
  assert.ok(seedTaughtFromHistory(game, gs, 2) > 0);
  assert.equal(isTaught(gs, m1[0].conceptIds[0]), true);
});

test('mostMissedTags ignores practice attempts', () => {
  const att = [
    { id: '1', at: 1, correct: false, tags: ['fork'], mode: 'practice' },
    { id: '2', at: 2, correct: false, tags: ['pin'] },
  ];
  assert.deepEqual(mostMissedTags(att).map((r) => r.tag), ['pin']);
});

test('reset then importing an older export keeps the taught markers', async () => {
  const { store, clock } = makeStore();
  const gs = () => store.gameState('chess');
  store.update(() => { markTaught(gs(), 'c1', clock.t); });
  const text = store.exportJSON();
  clock.t += 10000;
  await store.resetProfile(store.record.activeProfile);
  assert.deepEqual(gs().concepts || {}, {});
  clock.t += 10000;
  assert.equal(store.importJSON(text).ok, true);
  assert.equal(isTaught(gs(), 'c1'), true);
});
