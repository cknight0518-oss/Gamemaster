// Drills the user made (profiles[name].games[id].userDrills): storage, merge, deletion tombstones, caps, migrate,
// import/export, and scheduling through the normal queue as a standalone module.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  migrate, merge, SCHED, buildQueue, dueCount, createSession, moduleStatus, updateUnlocks, isDue, nextMidnight,
  liveUserDrills, addUserDrill, deleteUserDrill, syncUserDrills,
} from '../../src/core/index.js';
import { gameIndex } from '../../src/core/registry.js';
import { defaultGameState } from '../../src/core/schema.js';
import { FakeDb, makeClock, makeStore, makeGame, runSession } from './helpers.mjs';

const NOW = new Date(2026, 10, 17, 15, 30).getTime();
const DAY = 86400000;

/** A drill as the chess review tool makes it (payload is opaque to the core). */
const mkDrill = (i = 0, extra = {}) => ({
  moduleId: 'own', type: 'ownGame', tags: ['fork', 'ownGame'], difficulty: null,
  payload: { fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', played: 'g8f6', best: 'g7g6', accepted: ['g7g6', 'd8e7'], line: ['g7g6', 'h5f3', 'g8f6'], note: 'note ' + i },
  ...extra,
});

/** makeGame() plus a standalone 'own' module and a minimal setUserDrills (as the chess module implements it). */
function gameWithOwn() {
  const g = makeGame({ perModule: 30 });
  const base = g.drills.length;
  g.modules.push({ id: 'own', title: 'From your games', level: 'adult', lessonCard: null, drillIds: [], standalone: true });
  g.drillTypes.push('ownGame');
  g.drillsVersion = 0;
  g.setUserDrills = (list) => {
    g.drills.splice(base);
    for (const d of list) g.drills.push({ id: d.id, moduleId: d.moduleId, type: d.type, tags: d.tags.slice(), difficulty: null, payload: d.payload });
    g.drillsVersion++;
  };
  return g;
}

test('migrate: a record without userDrills loads with an empty map; malformed entries are dropped; valid ones kept', () => {
  const old = { schema: 1, profiles: { Chris: { games: { chess: { attempts: [], items: {} } } } } };
  const m = migrate(old);
  assert.deepEqual(m.profiles.Chris.games.chess.userDrills, {});
  assert.deepEqual(migrate({}).profiles.Chris.games, {});
  const legacy = migrate({ profiles: { Chris: { games: { chess: { attempts: [] } } } } }); // schema 0
  assert.deepEqual(legacy.profiles.Chris.games.chess.userDrills, {});
  const withDrills = migrate({ schema: 1, profiles: { Chris: { games: { chess: { userDrills: {
    'u:a': { id: 'u:a', ...mkDrill(), at: 5, updatedAt: 6 },
    'u:b': { deleted: true, updatedAt: 9 },
    'u:c': { type: 'ownGame' },            // no payload: dropped
    'u:d': 'nonsense',                     // dropped
  } } } } } });
  const ud = withDrills.profiles.Chris.games.chess.userDrills;
  assert.deepEqual(Object.keys(ud).sort(), ['u:a', 'u:b']);
  assert.equal(ud['u:a'].payload.best, 'g7g6');
  assert.deepEqual(ud['u:b'], { deleted: true, updatedAt: 9 });
  assert.deepEqual(migrate(JSON.parse(JSON.stringify(withDrills))), withDrills, 'migrate is idempotent');
});

test('addUserDrill: random id, creation time, item due at the next midnight (counts as a missed first encounter)', () => {
  const gs = defaultGameState();
  const r = addUserDrill(gs, mkDrill(), NOW);
  assert.equal(r.ok, true);
  assert.match(r.id, /^u:/);
  const d = gs.userDrills[r.id];
  assert.deepEqual([d.at, d.updatedAt, d.moduleId, d.type], [NOW, NOW, 'own', 'ownGame']);
  assert.deepEqual(gs.items[r.id], { interval: 0, ease: SCHED.startEase, due: nextMidnight(NOW, 1), seen: 1, updatedAt: NOW });
  assert.equal(isDue(gs.items[r.id], NOW), false, 'not due the day it is made');
  assert.equal(isDue(gs.items[r.id], NOW + DAY), true, 'due tomorrow');
  assert.equal(addUserDrill(gs, { type: 'x' }, NOW).ok, false, 'incomplete drill refused');
});

test('cap: the 301st drill is refused; merging two near-full lists keeps the newest 300; tombstones capped too', () => {
  const gs = defaultGameState();
  for (let i = 0; i < SCHED.userDrills.max; i++) assert.equal(addUserDrill(gs, mkDrill(i), NOW + i).ok, true);
  const r = addUserDrill(gs, mkDrill(999), NOW + 999);
  assert.deepEqual([r.ok, r.reason], [false, 'cap']);
  assert.match(r.error, /300/);
  assert.equal(liveUserDrills(gs).length, 300);
  // after a delete there is room again
  const first = liveUserDrills(gs)[0].id;
  assert.equal(deleteUserDrill(gs, first, NOW + 2000), true);
  assert.equal(addUserDrill(gs, mkDrill(1000), NOW + 2001).ok, true);

  // two devices with 200 drills each, created at interleaved times: the union is trimmed to the newest 300
  const recOf = (offset) => {
    const ud = {};
    for (let i = 0; i < 200; i++) ud['u:' + offset + '-' + i] = { id: 'u:' + offset + '-' + i, ...mkDrill(i), at: 1000 + 2 * i + offset, updatedAt: 1000 + 2 * i + offset };
    return { schema: 1, profiles: { Chris: { games: { chess: { userDrills: ud } } } } };
  };
  const m1 = merge(recOf(0), recOf(1)), m2 = merge(recOf(1), recOf(0));
  assert.deepEqual(m1, m2, 'commutative at the cap');
  const live = liveUserDrills(m1.profiles.Chris.games.chess);
  assert.equal(live.length, 300);
  assert.equal(Math.min(...live.map((d) => d.at)), 1000 + 100, 'the 100 oldest were dropped');

  const many = {};
  for (let i = 0; i < SCHED.userDrills.maxTombstones + 50; i++) many['u:t' + i] = { deleted: true, updatedAt: i };
  const t = migrate({ schema: 1, profiles: { Chris: { games: { chess: { userDrills: many } } } } }).profiles.Chris.games.chess.userDrills;
  assert.equal(Object.keys(t).length, SCHED.userDrills.maxTombstones);
  assert.equal(t['u:t0'], undefined, 'oldest deletions forgotten first');
});

test('merge: union by id, commutative; an edit with a newer updatedAt wins; a tombstone always wins', () => {
  const live = (id, at, upd, note) => ({ id, ...mkDrill(0, { payload: { ...mkDrill().payload, note } }), at, updatedAt: upd });
  const A = { schema: 1, profiles: { Chris: { games: { chess: { userDrills: { 'u:1': live('u:1', 10, 10, 'a'), 'u:2': live('u:2', 20, 20, 'old') } } } } } };
  const B = { schema: 1, profiles: { Chris: { games: { chess: { userDrills: { 'u:3': live('u:3', 30, 30, 'b'), 'u:2': live('u:2', 20, 25, 'edited'), 'u:1': { deleted: true, updatedAt: 5 } } } } } } };
  const ab = merge(A, B), ba = merge(B, A);
  assert.deepEqual(ab, ba);
  const ud = ab.profiles.Chris.games.chess.userDrills;
  assert.deepEqual(Object.keys(ud).sort(), ['u:1', 'u:2', 'u:3']);
  assert.equal(ud['u:1'].deleted, true, 'deleted even though the live copy has a newer timestamp than the tombstone');
  assert.equal(ud['u:2'].payload.note, 'edited');
  assert.deepEqual(liveUserDrills(ab.profiles.Chris.games.chess).map((d) => d.id), ['u:2', 'u:3']);
});

test('two devices over the account: a drill made on A shows up on B; deleted on A, it never comes back from B', async () => {
  const db = new FakeDb();
  const clock = makeClock(NOW);
  const A = makeStore({ db, clock });
  await A.store.connectAccount();
  let id;
  A.store.update(() => { id = addUserDrill(A.store.gameState('chess'), mkDrill(1), clock.t).id; });
  await A.store.flush();
  assert.ok(db.paths().some((p) => /-chess-udrills-\d$/.test(p)), 'written to a user-drill shard');

  const B = makeStore({ db, clock: makeClock(NOW + 1000) });
  await B.store.connectAccount();
  assert.deepEqual(liveUserDrills(B.store.gameState('chess')).map((d) => d.id), [id], 'B sees it');
  assert.ok(B.store.gameState('chess').items[id], 'with its schedule');

  // A deletes it. B still holds the live copy, edits it (newer timestamp than the deletion), and writes.
  clock.tick(5000);
  A.store.update(() => { deleteUserDrill(A.store.gameState('chess'), id, clock.t); });
  await A.store.flush();
  B.clock.t = clock.t + 60000;
  B.store.update(() => { const d = B.store.gameState('chess').userDrills[id]; d.payload = { ...d.payload, note: 'edited on B' }; d.updatedAt = B.clock.t; });
  await B.store.flush();
  assert.equal(B.store.gameState('chess').userDrills[id].deleted, true, 'B picked up the deletion when it wrote');
  // A reconnects (reads B's writes); a fresh device C reads everything
  await A.store.connectAccount();
  assert.equal(liveUserDrills(A.store.gameState('chess')).length, 0, 'not resurrected on A');
  const C = makeStore({ db, clock: makeClock(B.clock.t + 1000) });
  await C.store.connectAccount();
  assert.equal(liveUserDrills(C.store.gameState('chess')).length, 0, 'not resurrected on a fresh device');
  assert.equal(C.store.gameState('chess').userDrills[id].deleted, true);

  // a stale local copy (made before the deletion, never synced since) merged in later does not bring it back either
  const stale = JSON.parse(JSON.stringify(B.store.record));
  stale.profiles.Chris.games.chess.userDrills[id] = { id, ...mkDrill(1), at: NOW, updatedAt: NOW + 999999 };
  assert.equal(C.store.importJSON(JSON.stringify(stale)).ok, true);
  assert.equal(liveUserDrills(C.store.gameState('chess')).length, 0, 'import of a stale export keeps it deleted');
});

test('export/import round trip and profile reset keep user drills consistent', async () => {
  const clock = makeClock(NOW);
  const A = makeStore({ clock });
  A.store.update(() => { addUserDrill(A.store.gameState('chess'), mkDrill(1), clock.t); addUserDrill(A.store.gameState('chess'), mkDrill(2), clock.t + 1); });
  const text = A.store.exportJSON();
  const B = makeStore({ clock: makeClock(NOW + 10) });
  assert.equal(B.store.importJSON(text).ok, true);
  assert.deepEqual(B.store.gameState('chess').userDrills, A.store.gameState('chess').userDrills);
  // a reset clears progress but keeps the drills the user made, scheduled again as if just made
  A.store.update(() => { deleteUserDrill(A.store.gameState('chess'), liveUserDrills(A.store.gameState('chess'))[0].id, clock.t + 2); });
  A.store.update(() => { addUserDrill(A.store.gameState('chess'), mkDrill(3), clock.t + 3); });
  clock.tick(1000);
  await A.store.resetProfile('Chris');
  const gs = A.store.gameState('chess');
  const live = liveUserDrills(gs);
  assert.equal(live.length, 2, 'live drills survive the reset');
  assert.equal(Object.values(gs.userDrills).filter((d) => d.deleted).length, 1, 'the deletion tombstone survives too');
  assert.equal(gs.attempts.length, 0, 'progress is cleared');
  for (const d of live) {
    assert.equal(gs.items[d.id].seen, 1);
    assert.equal(gs.items[d.id].due, nextMidnight(clock.t, 1), 'rescheduled for the next day');
  }
  // merging with a stale record from before the reset neither drops them nor brings the deleted one back
  const merged = merge(A.store.record, JSON.parse(text));
  assert.equal(liveUserDrills(merged.profiles.Chris.games.chess).length, 2);
  // a device that only hears about the reset through the merge marker keeps its drills too
  const stale = JSON.parse(text);
  const viaMarker = merge(stale, { schema: stale.schema, profiles: { Chris: { resetAt: clock.t } } });
  assert.equal(liveUserDrills(viaMarker.profiles.Chris.games.chess).length, 2);
});

test('shard sizes stay under 256 KiB with 300 large user drills and 1,000 tombstones', async () => {
  const long = (n) => 'x'.repeat(n);
  const ud = {};
  for (let i = 0; i < 300; i++) {
    const id = 'u:' + (NOW + i).toString(36) + '-' + (i * 7919).toString(36).padStart(6, '0');
    ud[id] = {
      id, moduleId: 'own', type: 'ownGame', tags: ['discoveredAttack', 'ownGame'], difficulty: null, at: NOW + i, updatedAt: NOW + i,
      payload: {
        fen: 'r1bqkbnr/pppp1ppp/2n5/4p2Q/2B1P3/8/PPPP1PPP/RNB1K1NR b KQkq - 3 3', played: 'g8f6', playedSan: 'Nf6', best: 'g7g6',
        accepted: ['g7g6', 'd8e7', 'd8f6', 'g8h6', 'e8e7'], line: Array.from({ length: 12 }, () => 'e7e8q'),
        bestScore: { cp: -12345 }, playedScore: { mate: -12 }, theme: 'discoveredAttack', note: long(300),
        game: { white: long(60), black: long(60), date: '2026.11.17', event: long(80), result: '1/2-1/2', moveNumber: 123, color: 'b', ply: 246 },
        engine: { depth: 18, movetime: 1500, marginCp: 40 },
      },
    };
  }
  for (let i = 0; i < 1000; i++) ud['u:' + (NOW - i).toString(36) + '-d' + i] = { deleted: true, updatedAt: NOW - i };
  const big = { schema: 1, activeProfile: 'Chris', updatedAt: 0, profiles: { Chris: { games: { chess: { userDrills: ud } } } } };
  const db = new FakeDb({ latency: 0 }); // throws for any document over 256 KiB
  const A = makeStore({ db, accountTimeoutMs: 5000 });
  await A.store.connectAccount();
  assert.equal(A.store.importJSON(JSON.stringify(big)).ok, true);
  await A.store.flush();
  assert.equal(A.store.syncStatus, 'synced', 'no write was rejected');
  const sizes = db.paths().filter((p) => p.includes('-udrills-')).map((p) => Buffer.byteLength(JSON.stringify(db.raw(p))));
  assert.equal(sizes.length, 4);
  const max = Math.max(...sizes);
  console.log('# largest user-drill doc: %d bytes', max);
  assert.ok(max < 160 * 1024, 'comfortably under 256 KiB: ' + max);
  const B = makeStore({ db, accountTimeoutMs: 5000 });
  await B.store.connectAccount();
  assert.deepEqual(B.store.gameState('chess').userDrills, A.store.gameState('chess').userDrills);
});

test('scheduling: a standalone module is always open and outside the unlock chain; own drills join mixed sessions once due', () => {
  const game = gameWithOwn();
  const gs = defaultGameState();
  gs.settings.puzzleBand = { min: 0, max: 3000 };
  assert.equal(moduleStatus(game, gs, 'own'), 'unlocked');
  assert.deepEqual(updateUnlocks(game, gs, NOW), []);
  assert.equal(gs.modules.own, undefined, 'updateUnlocks leaves the standalone module alone');
  assert.equal(moduleStatus(game, gs, 'm2'), 'locked', 'and it does not unlock anything');

  const a = addUserDrill(gs, mkDrill(1), NOW).id;
  const b = addUserDrill(gs, mkDrill(2), NOW).id;
  delete gs.items[b]; // an own drill without a schedule (e.g. its item state not synced yet) stays out of mixed sessions
  const ix0 = gameIndex(game);
  assert.equal(syncUserDrills(game, gs), true);
  const ix = gameIndex(game);
  assert.notEqual(ix, ix0, 'index rebuilt after setUserDrills');
  assert.equal(ix.byId.get(a).moduleId, 'own');

  const mixed = (now) => buildQueue({ game, gameState: gs, now, length: 10, seed: 3 });
  assert.ok(!mixed(NOW).includes(a), 'not served on the day it was made');
  assert.ok(!mixed(NOW + DAY).includes(b));
  assert.equal(dueCount(game, gs, NOW + DAY), 1);
  assert.ok(mixed(NOW + DAY).includes(a), 'served in a mixed session once due');
  assert.deepEqual(buildQueue({ game, gameState: gs, now: NOW + DAY, length: 5, dueOnly: true, seed: 1 }), [a]);
  // reachable on its own at any time, new or not
  const own = buildQueue({ game, gameState: gs, now: NOW, length: 10, moduleId: 'own', seed: 1 });
  assert.deepEqual(own.slice().sort(), [a, b].sort());
});

test('scheduling: playing a due own drill in a session updates its item state and logs a tagged attempt', () => {
  const game = gameWithOwn();
  const clock = makeClock(NOW + DAY + 3600000);
  const { store } = makeStore({ clock });
  let id;
  store.update(() => { id = addUserDrill(store.gameState('chess'), mkDrill(1), NOW).id; });
  syncUserDrills(game, store.gameState('chess'));
  const q = buildQueue({ game, gameState: store.gameState('chess'), now: clock.t, length: 10, dueOnly: true });
  assert.deepEqual(q, [id]);
  const s = createSession({ game, store, kind: 'quick', queue: q, now: clock.t });
  assert.equal(runSession(s, () => true), 1);
  s.end();
  const g = store.gameState('chess');
  assert.deepEqual([g.items[id].seen, g.items[id].interval], [2, 1]);
  assert.equal(g.attempts.at(-1).drillId, id);
  assert.deepEqual(g.attempts.at(-1).tags, ['fork', 'ownGame']);
  assert.equal(g.modules.own, undefined, 'still outside the unlock chain');
  // deleting it removes it from the game's drills on the next sync
  store.update(() => { deleteUserDrill(store.gameState('chess'), id, clock.t); });
  syncUserDrills(game, store.gameState('chess'));
  assert.equal(gameIndex(game).byId.get(id), undefined);
});
