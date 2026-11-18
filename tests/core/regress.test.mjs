// Regression tests for the independent review's core findings.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createSession, resumeSession, migrate, merge, placementQueue, buildQueue } from '../../src/core/index.js';
import { FakeDb, FakeStorage, fakeClaudeUse, makeClock, makeStore, makeGame, sleep, runSession } from './helpers.mjs';
import { createStore } from '../../src/core/index.js';

const game = makeGame({ perModule: 60 });
const ids = (n, from = 0) => game.drills.slice(from, from + n).map((d) => d.id);
function play(store, clock, queue, fn = () => true, kind = 'quick') {
  const s = createSession({ game, store, kind, queue, now: clock.t });
  runSession(s, (d, n) => { clock.tick(500); return fn(d, n); });
  s.end();
  return s;
}
const connected = async (o) => { const x = makeStore(o); await x.store.connectAccount(); return x; };

test('1. import after a reset restores the data, and it survives stale devices, sync and reload', async () => {
  const db = new FakeDb();
  const clockA = makeClock(), clockB = makeClock();
  const A = await connected({ db, clock: clockA });
  play(A.store, clockA, ids(10));
  await A.store.flush();
  const exported = A.store.exportJSON();
  const before = A.store.gameState('chess').attempts.length;
  assert.equal(before, 10);
  const B = await connected({ db, clock: clockB }); // B holds the old data and stays stale
  assert.equal(B.store.gameState('chess').attempts.length, 10);

  clockA.t += 100000;
  await A.store.resetProfile('Chris');
  assert.equal(A.store.gameState('chess').attempts.length, 0);
  clockA.t += 1000;
  assert.equal(A.store.importJSON(exported).ok, true);
  const g = A.store.gameState('chess');
  assert.equal(g.attempts.length, 10, 'imported attempts survive the reset marker');
  assert.equal(Object.keys(g.items).length, 10);
  assert.equal(A.store.profile().sessions.length, 1);
  await A.store.flush();

  await B.store.retryAccount(); // stale device syncs
  assert.equal(B.store.gameState('chess').attempts.length, 10, 'no loss, no duplicates');
  await B.store.flush();
  await A.store.retryAccount();
  assert.equal(A.store.gameState('chess').attempts.length, 10);
  const C = await connected({ db });
  assert.equal(C.store.gameState('chess').attempts.length, 10);
  assert.equal(Object.keys(C.store.gameState('chess').items).length, 10);
  const R = makeStore({ storage: A.storage });
  assert.equal(R.store.gameState('chess').attempts.length, 10, 'after reload');
  // a later reset still wipes them
  clockA.t += 5000;
  await A.store.resetProfile('Chris');
  await B.store.retryAccount();
  assert.equal(B.store.gameState('chess').attempts.length, 0);
});

test('1b. export -> import into a fresh store is still an exact round trip (no stamps added)', () => {
  const A = makeStore();
  play(A.store, A.clock, ids(6));
  const B = makeStore();
  B.store.importJSON(A.store.exportJSON());
  assert.deepEqual(B.store.record, A.store.record);
});

test('2. a slow account (each op slower than half the timeout) still syncs: reads are parallel and timed out per get', async () => {
  const db = new FakeDb({ latency: 80 });
  const x = makeStore({ db, accountTimeoutMs: 120 }); // sequential meta+shards (160 ms) would exceed 120
  const t0 = Date.now();
  await x.store.connectAccount();
  assert.equal(x.store.syncStatus, 'synced');
  assert.ok(Date.now() - t0 < 400);
  play(x.store, x.clock, ids(3));
  await x.store.flush();
  assert.equal(x.store.syncStatus, 'synced');
  const y = await connected({ db, accountTimeoutMs: 120 });
  assert.equal(y.store.gameState('chess').attempts.length, 3);
  // a single op slower than the timeout still fails that read
  db.readLatency = 300;
  await x.store.retryAccount();
  assert.equal(x.store.syncStatus, 'offline');
});

function placementGame() {
  const drills = [];
  for (let i = 0; i < 300; i++) drills.push({ id: 'p' + i, moduleId: i % 2 ? 'm2' : 'm1', type: 'tactic', tags: ['fork'], difficulty: 600 + i * 6, payload: {} });
  return { id: 'chess', name: 'c', version: 1, drills, drillTypes: ['tactic'], modules: [{ id: 'm1', title: 'a', level: 'adult', drillIds: [] }, { id: 'm2', title: 'b', level: 'adult', drillIds: [] }] };
}

test('3. an abandoned placement leaves placement.done false and the band unchanged', () => {
  const pg = placementGame();
  const { store, clock } = makeStore();
  const band = { ...store.gameState('chess').settings.puzzleBand };
  const queue = placementQueue(pg, store.gameState('chess'));
  const s = createSession({ game: pg, store, kind: 'placement', queue, now: clock.t });
  for (let i = 0; i < 3; i++) { s.record({ correct: true, timeMs: 1 }); s.next(); }
  const sum = s.end();
  assert.equal(sum.placement, undefined);
  const g = store.gameState('chess');
  assert.equal(g.placement.done, false);
  assert.equal(g.placement.estimate, null);
  assert.deepEqual(g.settings.puzzleBand, band);
  // the full 15 completes it
  const s2 = createSession({ game: pg, store, kind: 'placement', queue: placementQueue(pg, g), now: clock.t });
  runSession(s2, (d, i) => i < 10);
  assert.equal(s2.end().placement.estimate, 1600);
  assert.equal(store.gameState('chess').placement.done, true);
});

test('4. migrate keeps unknown settings keys (e.g. sessionLength.quickSet)', () => {
  const raw = { schema: 1, profiles: { Chris: { games: { chess: { settings: { sessionLength: { quick: 12, learning: 40, quickSet: true }, puzzleBand: { min: 900, max: 1500 }, extra: { a: 1 }, updatedAt: 5 } } } } } };
  const s = migrate(raw).profiles.Chris.games.chess.settings;
  assert.deepEqual(s.sessionLength, { quick: 12, learning: 40, quickSet: true });
  assert.deepEqual(s.extra, { a: 1 });
  assert.equal(s.updatedAt, 5);
  assert.equal(merge(raw, raw).profiles.Chris.games.chess.settings.sessionLength.quickSet, true);
  const { store } = makeStore();
  store.update(() => { store.gameState('chess').settings.sessionLength.quickSet = true; });
  assert.equal(migrate(JSON.parse(store.exportJSON())).profiles.Chris.games.chess.settings.sessionLength.quickSet, true);
});

test('5. when claudeUse("db") resolves null at connect time, the account is retried on the timer', async () => {
  const db = new FakeDb();
  let ready = false;
  const claudeUse = async (n) => (n === 'db' ? (ready ? db : null) : n === 'user' ? { id: async () => 'user-1' } : null);
  const store = createStore({ claudeUse, storage: new FakeStorage(), accountTimeoutMs: 100, retryMs: 40, debounceMs: 5 });
  store.loadLocal();
  await store.connectAccount();
  assert.equal(store.syncStatus, 'local');
  ready = true;
  await sleep(150);
  assert.equal(store.syncStatus, 'synced');
  store.destroy();
});

test('8. session exposes moduleId', () => {
  const { store, clock } = makeStore();
  const s = createSession({ game, store, kind: 'learning', queue: ids(3), now: clock.t, moduleId: 'm2' });
  assert.equal(s.moduleId, 'm2');
  assert.equal(createSession({ game, store, kind: 'quick', queue: ids(3), now: clock.t }).moduleId, null);
});

test('9. rush and placement do not clobber a paused quick/learning session; another quick/learning does', () => {
  const pg = placementGame();
  const { store, clock } = makeStore();
  const gs = store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  const paused = createSession({ game, store, kind: 'learning', queue: ids(8), now: clock.t });
  paused.record({ correct: true, timeMs: 1 }); paused.next();
  const pausedId = paused.id;
  // rush
  const rush = createSession({ game, store, kind: 'rush', queue: ids(5), now: clock.t });
  rush.record({ correct: true, timeMs: 1 });
  rush.end();
  assert.equal(store.gameState('chess').activeSession.id, pausedId);
  // placement (separate game object, same game id)
  const pl = createSession({ game: pg, store, kind: 'placement', queue: placementQueue(pg, store.gameState('chess')), now: clock.t });
  pl.record({ correct: true, timeMs: 1 });
  pl.end();
  assert.equal(store.gameState('chess').activeSession.id, pausedId);
  const r = resumeSession({ game, store });
  assert.ok(r);
  assert.equal(r.id, pausedId);
  assert.equal(r.index, 1);
  // starting another learning/quick session replaces it
  const other = createSession({ game, store, kind: 'quick', queue: ids(4), now: clock.t });
  assert.equal(store.gameState('chess').activeSession.cleared, true);
  other.record({ correct: true, timeMs: 1 });
  assert.equal(store.gameState('chess').activeSession.id, other.id);
  // rush stays non-resumable
  assert.equal(resumeSession({ game, store }).id, other.id);
});

test('10. placement resumes from its own slot without touching a paused quick/learning session', () => {
  const pg = placementGame();
  const storage = new FakeStorage(), clock = makeClock();
  const A = makeStore({ storage, clock });
  const gs = A.store.gameState('chess');
  gs.settings.puzzleBand = { min: 0, max: 5000 };
  const quick = createSession({ game, store: A.store, kind: 'quick', queue: ids(6), now: clock.t });
  quick.record({ correct: true, timeMs: 1 }); quick.next();
  const pl = createSession({ game: pg, store: A.store, kind: 'placement', queue: placementQueue(pg, gs), now: clock.t });
  for (let i = 0; i < 4; i++) { pl.record({ correct: i < 3, timeMs: 1 }); pl.next(); }
  assert.equal(A.store.gameState('chess').activeSession.id, quick.id, 'quick session untouched');
  assert.equal(A.store.gameState('chess').activePlacement.id, pl.id);
  // "app closed": new store over the same storage
  const B = makeStore({ storage, clock });
  assert.equal(resumeSession({ game, store: B.store, kind: 'rush' }), null);
  const rp = resumeSession({ game: pg, store: B.store, kind: 'placement' });
  assert.ok(rp);
  assert.equal(rp.kind, 'placement');
  assert.equal(rp.index, 4);          // "Resume placement (5 of 15)" = index + 1 of total
  assert.equal(rp.total, 15);
  assert.equal(rp.current().id, pl.queue ? pl.queue[4] : rp.current().id);
  const rq = resumeSession({ game, store: B.store });
  assert.equal(rq.id, quick.id, 'default resume is still the quick/learning session');
  assert.equal(rq.index, 1);
  runSession(rp, (d, i) => i < 8);
  const sum = rp.end();
  assert.ok(sum.placement);
  assert.equal(B.store.gameState('chess').placement.done, true);
  assert.equal(B.store.gameState('chess').activePlacement.cleared, true, 'tombstone on finish');
  assert.equal(resumeSession({ game: pg, store: B.store, kind: 'placement' }), null);
  assert.equal(B.store.gameState('chess').activeSession.id, quick.id);
  // starting a new placement replaces only a paused placement
  const p2 = createSession({ game: pg, store: B.store, kind: 'placement', queue: placementQueue(pg, B.store.gameState('chess')), now: clock.t });
  p2.record({ correct: true, timeMs: 1 });
  assert.equal(B.store.gameState('chess').activePlacement.id, p2.id);
  assert.equal(B.store.gameState('chess').activeSession.id, quick.id);
});

test('10b. activePlacement syncs through the account (merge rule as activeSession)', async () => {
  const pg = placementGame();
  const db = new FakeDb();
  const A = await connected({ db });
  const pl = createSession({ game: pg, store: A.store, kind: 'placement', queue: placementQueue(pg, A.store.gameState('chess')), now: A.clock.t });
  pl.record({ correct: true, timeMs: 1 });
  await A.store.flush();
  const B = await connected({ db });
  const rp = resumeSession({ game: pg, store: B.store, kind: 'placement' });
  assert.ok(rp);
  assert.equal(rp.index, 1);
});
