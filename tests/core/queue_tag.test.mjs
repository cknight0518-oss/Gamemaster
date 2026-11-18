import test from 'node:test';
import assert from 'node:assert/strict';
import { buildQueue, SCHED } from '../../src/core/index.js';
import { makeGame, makeStore } from './helpers.mjs';

const setup = (perModule = 60) => {
  const game = makeGame({ perModule });
  const { store, clock } = makeStore();
  const gs = store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  return { game, gs, clock, byId: new Map(game.drills.map((d) => [d.id, d])) };
};

test('tag filter: every queued drill carries the tag, no duplicates, requested length', () => {
  const { game, gs, clock, byId } = setup();
  for (let seed = 0; seed < 20; seed++) {
    const q = buildQueue({ game, gameState: gs, now: clock.t, length: 10, tag: 'fork', seed });
    assert.equal(q.length, 10);
    assert.equal(new Set(q).size, q.length);
    for (const id of q) assert.ok(byId.get(id).tags.includes('fork'), id);
  }
});

test('tag filter combines with moduleId', () => {
  const { game, gs, clock, byId } = setup();
  const q = buildQueue({ game, gameState: gs, now: clock.t, length: 10, moduleId: 'm2', tag: 'pin', seed: 3 });
  assert.ok(q.length > 0);
  for (const id of q) { const d = byId.get(id); assert.equal(d.moduleId, 'm2'); assert.ok(d.tags.includes('pin')); }
});

test('fewer matching drills than the length: returns what exists', () => {
  const { game, gs, clock, byId } = setup();
  const rare = game.drills.slice(0, 4);
  rare.forEach((d) => { d.tags = ['rareTag', 'fork']; });
  const q = buildQueue({ game, gameState: gs, now: clock.t, length: 10, tag: 'rareTag', seed: 1 });
  assert.equal(q.length, 4);
  assert.deepEqual(new Set(q), new Set(rare.map((d) => d.id)));
  assert.deepEqual(buildQueue({ game, gameState: gs, now: clock.t, length: 10, tag: 'noSuchTag', seed: 1 }), []);
  void byId;
});

test('tag filter respects the puzzle band', () => {
  const { game, gs, clock, byId } = setup();
  gs.settings.puzzleBand = { min: 1000, max: 1200 };
  const q = buildQueue({ game, gameState: gs, now: clock.t, length: 10, tag: 'fork', seed: 2 });
  assert.ok(q.length > 0);
  for (const id of q) { const d = byId.get(id); if (d.type === 'tactic') assert.ok(d.difficulty >= 1000 && d.difficulty <= 1200, id); }
});

test('mix rules still apply inside the tag pool: due reviews are served first (about half), then new items', () => {
  const { game, gs, clock, byId } = setup();
  const pool = game.drills.filter((d) => d.tags.includes('skewer') && d.moduleId === 'm1');
  assert.ok(pool.length >= 12);
  const dueIds = pool.slice(0, 8).map((d) => d.id);
  dueIds.forEach((id, i) => { gs.items[id] = { interval: 1, ease: 2.5, due: clock.t - 1000 * (i + 1), seen: 2 }; });
  const q = buildQueue({ game, gameState: gs, now: clock.t, length: 10, moduleId: 'm1', tag: 'skewer', seed: 5 });
  assert.equal(q.length, 10);
  const nDue = q.filter((id) => dueIds.includes(id)).length;
  assert.ok(nDue >= Math.round(SCHED.mix.due * 10), `due items in queue: ${nDue}`);
  // the oldest-due ones are the ones picked
  for (const id of dueIds.slice(-Math.round(SCHED.mix.due * 10))) assert.ok(q.includes(id), 'oldest due item ' + id);
  for (const id of q) assert.ok(byId.get(id).tags.includes('skewer'));
});

test('dueOnly serves only due reviews, oldest first; first moves a drill to the front', () => {
  const { game, gs, clock } = setup();
  const some = game.drills.filter((d) => d.moduleId === 'm1').slice(0, 9);
  some.forEach((d, i) => { gs.items[d.id] = { interval: 1, ease: 2.5, due: clock.t - 1000 * (i + 1), seen: 1 }; });
  gs.items[some[8].id].due = clock.t + 86400000; // not due
  const q = buildQueue({ game, gameState: gs, now: clock.t, length: 5, dueOnly: true, seed: 1 });
  assert.equal(q.length, 5);
  assert.deepEqual(q, [some[7], some[6], some[5], some[4], some[3]].map((d) => d.id));
  const q2 = buildQueue({ game, gameState: gs, now: clock.t, length: 5, dueOnly: true, first: some[7].id, seed: 1 });
  assert.equal(q2[0], some[7].id);
  const q3 = buildQueue({ game, gameState: gs, now: clock.t, length: 5, dueOnly: true, first: some[0].id, seed: 1 });
  assert.equal(q3[0], some[0].id);
  assert.equal(q3.length, 5);
  assert.equal(new Set(q3).size, 5);
  const none = buildQueue({ game, gameState: gs, now: clock.t + 0, length: 5, dueOnly: true, tag: 'noSuchTag', seed: 1 });
  assert.deepEqual(none, []);
  // `first` outside the pool is ignored
  const q4 = buildQueue({ game, gameState: gs, now: clock.t, length: 5, dueOnly: true, first: 'nope', seed: 1 });
  assert.deepEqual(q4, q);
});

test('tag + first for a normal queue', () => {
  const { game, gs, clock } = setup();
  const target = game.drills.find((d) => d.tags.includes('pin') && d.moduleId === 'm1');
  const q = buildQueue({ game, gameState: gs, now: clock.t, length: 5, tag: 'pin', first: target.id, seed: 9 });
  assert.equal(q[0], target.id);
  assert.equal(q.length, 5);
  assert.equal(new Set(q).size, 5);
});
