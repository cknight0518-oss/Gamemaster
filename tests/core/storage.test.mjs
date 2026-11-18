import test from 'node:test';
import assert from 'node:assert/strict';
import { createStore, createSession, migrate, merge, SCHEMA, defaultRecord, registerGame } from '../../src/core/index.js';
import { unregisterGame } from '../../src/core/registry.js';
import { FakeDb, FakeStorage, fakeClaudeUse, makeClock, makeStore, makeGame, sleep, runSession } from './helpers.mjs';

const game = makeGame({ perModule: 60 });
const chessIds = (n, from = 0) => game.drills.slice(from, from + n).map((d) => d.id);

/** Play `ids` through a real session on `store`; correct(d, n) decides each answer. */
function play(store, clock, ids, correct = () => true, kind = 'quick') {
  const s = createSession({ game, store, kind, queue: ids, now: clock.t });
  runSession(s, (d, n) => { clock.tick(500); return correct(d, n); });
  s.end();
  return s;
}
const attemptIds = (store, g = 'chess') => store.gameState(g).attempts.map((a) => a.id).sort();

async function connected(opts) {
  const x = makeStore(opts);
  await x.store.connectAccount();
  return x;
}

test('progress survives a reload (localStorage) and shows up on a second device (account)', async () => {
  const db = new FakeDb();
  const A = await connected({ db });
  assert.equal(A.store.syncStatus, 'synced');
  play(A.store, A.clock, chessIds(8), (d, n) => n !== 2);
  await A.store.flush();
  const rec = JSON.parse(JSON.stringify(A.store.record));

  // reload: new store over the same storage, no account at all
  const R = makeStore({ storage: A.storage });
  assert.deepEqual(R.store.record, rec);
  assert.equal(R.store.syncStatus, 'local');

  // second device: empty storage, same account
  const B = await connected({ db, clock: makeClock(A.clock.t + 10) });
  assert.deepEqual(attemptIds(B.store), attemptIds(A.store));
  assert.deepEqual(B.store.gameState('chess').items, A.store.gameState('chess').items);
  assert.equal(B.store.profile().sessions.length, 1);
  assert.deepEqual(B.store.record.profiles.Chris, rec.profiles.Chris);
});

test('writes only the shards that changed', async () => {
  const db = new FakeDb();
  const A = await connected({ db });
  play(A.store, A.clock, chessIds(10));
  await A.store.flush();
  db.clearLog();
  const s = createSession({ game, store: A.store, kind: 'quick', queue: chessIds(3, 20), now: A.clock.t });
  A.clock.tick(10);
  s.record({ correct: true, timeMs: 1 });
  await A.store.flush();
  const written = db.writes.map((w) => w.path.split('/').pop()).sort();
  // one attempt -> one att shard, one items shard, and the core doc (activeSession); nothing else
  assert.equal(written.length, 3, written.join(','));
  assert.ok(written.some((p) => /-att-\d$/.test(p)));
  assert.ok(written.some((p) => /-items-\d$/.test(p)));
  assert.ok(written.some((p) => /-chess-core$/.test(p)));
  // nothing changed -> no writes
  db.clearLog();
  await A.store.saveNow();
  assert.equal(db.writes.length, 0);
});

test('one write at a time per doc', async () => {
  const db = new FakeDb({ latency: 8 });
  const A = await connected({ db });
  let inFlight = 0, maxInFlight = 0;
  const orig = db.doc.bind(db);
  db.doc = (path) => {
    const d = orig(path);
    const set = d.set.bind(d);
    d.set = async (o) => { inFlight++; maxInFlight = Math.max(maxInFlight, inFlight); try { return await set(o); } finally { inFlight--; } };
    return d;
  };
  // hammer saveNow while writes are in flight; each doc has at most one write running at a time
  const perDoc = new Map();
  const origSetDoc = db.doc;
  db.doc = (path) => {
    const d = origSetDoc(path);
    const set = d.set.bind(d);
    d.set = async (o) => {
      perDoc.set(path, (perDoc.get(path) || 0) + 1);
      assert.equal(perDoc.get(path), 1, 'concurrent writes to ' + path);
      try { return await set(o); } finally { perDoc.set(path, perDoc.get(path) - 1); }
    };
    return d;
  };
  const s = createSession({ game, store: A.store, kind: 'quick', queue: chessIds(12), now: A.clock.t });
  for (let d = s.current(); d; d = s.next()) { A.clock.tick(5); const o = s.record({ correct: true, timeMs: 1 }); if (o.ended) break; }
  await A.store.flush();
  await sleep(40);
  assert.equal(attemptIds(A.store).length, 12);
  const B = await connected({ db });
  assert.deepEqual(attemptIds(B.store), attemptIds(A.store));
});

test('two devices: offline progress on A + new progress on B both survive after A syncs (attempts union, items newer-wins)', async () => {
  const db = new FakeDb();
  const clockA = makeClock(), clockB = makeClock();
  const A = await connected({ db, clock: clockA });
  play(A.store, clockA, chessIds(6)); // synced baseline: items 0..5 seen once, correct
  await A.store.flush();

  const B = await connected({ db, clock: clockB });
  assert.equal(attemptIds(B.store).length, 6);

  // A goes offline and keeps playing: re-does items 0..2 (miss), plays new 10..13
  db.readMode = 'fail'; db.writeMode = 'fail';
  clockA.t += 3600_000;
  play(A.store, clockA, [...chessIds(3), ...chessIds(4, 10)], (d) => !chessIds(3).includes(d.id));
  await A.store.flush();
  assert.equal(A.store.syncStatus, 'offline');
  const offlineAttempts = attemptIds(A.store);

  // B (still online... the db is down for it too, so bring it back for B only by flipping modes)
  db.readMode = 'ok'; db.writeMode = 'ok';
  clockB.t += 7200_000; // B's play is LATER than A's offline play
  play(B.store, clockB, [...chessIds(2), ...chessIds(4, 30)]); // re-does items 0..1 (correct, later), plays 30..33
  await B.store.flush();
  const bAttempts = attemptIds(B.store);

  // A comes back online and syncs
  await A.store.retryAccount();
  assert.equal(A.store.syncStatus, 'synced');
  const union = [...new Set([...offlineAttempts, ...bAttempts])].sort();
  assert.deepEqual(attemptIds(A.store), union, 'every attempt from both devices survives on A');

  const items = A.store.gameState('chess').items;
  const id = (i) => chessIds(i + 1)[i];
  // items 0,1: B's later answer wins (correct -> interval 3... second correct = 3); item 2: A's miss (interval 0) is newest
  assert.equal(items[id(0)].interval, 3, 'B was later, its state wins');
  assert.equal(items[id(1)].interval, 3);
  assert.equal(items[id(2)].interval, 0, 'only A touched item 2 again (a miss)');
  assert.ok(items[id(10)] && items[id(30)], 'new items from both devices');

  // and the account now holds everything: a third device sees the union
  await A.store.flush();
  const C = await connected({ db, clock: makeClock(clockB.t + 1000) });
  assert.deepEqual(attemptIds(C.store), union);
  assert.deepEqual(C.store.gameState('chess').items, items);
  // B syncs its view too (refresh)
  await B.store.retryAccount();
  assert.deepEqual(attemptIds(B.store), union);
});

test('read-before-write: a device with a stale view does not overwrite a shard another device changed', async () => {
  const db = new FakeDb();
  const A = await connected({ db });
  const B = await connected({ db, clock: makeClock(A.clock.t + 5) });
  play(A.store, A.clock, chessIds(5));
  await A.store.flush();
  // B has NOT refreshed; it plays other items and writes
  play(B.store, B.clock, chessIds(5, 40));
  await B.store.flush();
  const C = await connected({ db, clock: makeClock(A.clock.t + 99999) });
  assert.equal(attemptIds(C.store).length, 10, 'A\'s attempts were not clobbered by B\'s write');
});

test('account read timeout: works on local, NO account write until a read succeeds, no data lost when it returns', async () => {
  const db = new FakeDb();
  // another device already put data in the account
  const other = await connected({ db, clock: makeClock() });
  play(other.store, other.clock, chessIds(5, 20));
  await other.store.flush();
  const accountDocsBefore = db.paths().length;

  const statuses = [];
  const A = makeStore({ db, accountTimeoutMs: 30 });
  A.store.onStatus((s) => statuses.push(s));
  db.readMode = 'hang';
  db.clearLog();
  await A.store.connectAccount(); // resolves (never throws) after the timeout
  assert.equal(A.store.syncStatus, 'offline');
  assert.deepEqual(statuses, ['connecting', 'offline']);
  // the page keeps working on local data
  play(A.store, A.clock, chessIds(6));
  await A.store.flush();
  await sleep(60);
  assert.equal(A.store.gameState('chess').attempts.length, 6);
  assert.equal(JSON.parse(A.storage.getItem('gamemaster.v1')).profiles.Chris.games.chess.attempts.length, 6);
  assert.equal(db.writes.length, 0, 'no account write while the read has not succeeded');

  // a slow read that lands after the timeout is ignored too (still no writes, still offline)
  db.readMode = 'ok'; db.readLatency = 120;
  await A.store.connectAccount();
  assert.equal(A.store.syncStatus, 'offline');
  await sleep(200);
  assert.equal(db.writes.length, 0);
  db.readLatency = null;

  // read errors behave the same
  db.readMode = 'fail';
  await A.store.connectAccount();
  assert.equal(A.store.syncStatus, 'offline');
  assert.equal(db.writes.length, 0);

  // the account comes back: merge, then write
  db.readMode = 'ok';
  await A.store.retryAccount();
  assert.equal(A.store.syncStatus, 'synced');
  assert.equal(A.store.gameState('chess').attempts.length, 11, 'local + the other device\'s attempts');
  assert.ok(db.writes.length > 0);
  assert.ok(db.paths().length >= accountDocsBefore);
  const C = await connected({ db, clock: makeClock(A.clock.t + 1000) });
  assert.deepEqual(attemptIds(C.store), attemptIds(A.store));
  assert.equal(C.store.gameState('chess').attempts.length, 11);
});

test('a failed write turns account writes off until a later read succeeds', async () => {
  const db = new FakeDb();
  const A = await connected({ db });
  db.writeMode = 'fail';
  play(A.store, A.clock, chessIds(3));
  await A.store.flush();
  assert.equal(A.store.syncStatus, 'offline');
  const n = db.writes.length;
  db.writeMode = 'ok';
  play(A.store, A.clock, chessIds(3, 5)); // no read has succeeded since the failure
  await A.store.flush();
  assert.equal(db.writes.length, n, 'no write attempts while offline');
  await A.store.retryAccount();
  assert.equal(A.store.syncStatus, 'synced');
  const C = await connected({ db });
  assert.equal(C.store.gameState('chess').attempts.length, 6);
});

test('hung writes time out instead of blocking forever', async () => {
  const db = new FakeDb();
  const A = await connected({ db });
  db.writeMode = 'hang';
  play(A.store, A.clock, chessIds(2));
  await A.store.flush();
  assert.equal(A.store.syncStatus, 'offline');
});

test('account unavailable (no claudeUse / db null / user null / uid null) = local only', async () => {
  const none = makeStore();
  await none.store.connectAccount();
  assert.equal(none.store.syncStatus, 'local');
  for (const use of [async () => null, async (n) => (n === 'db' ? new FakeDb() : null), async (n) => (n === 'db' ? new FakeDb() : { id: async () => null })]) {
    const store = createStore({ claudeUse: use, storage: new FakeStorage(), accountTimeoutMs: 30 });
    store.loadLocal();
    await store.connectAccount();
    assert.equal(store.syncStatus, 'local');
    store.update((r) => { r.profiles.Chris.prefs.sound = false; });
    await store.flush();
  }
  const throwing = createStore({ claudeUse: async () => { throw new Error('boom'); }, storage: new FakeStorage(), accountTimeoutMs: 30 });
  throwing.loadLocal();
  await throwing.connectAccount(); // never throws
  assert.equal(throwing.syncStatus, 'offline');
});

test('localStorage quota errors never break the page', async () => {
  const x = makeStore();
  x.storage.quota = 10;
  play(x.store, x.clock, chessIds(3));
  assert.equal(x.store.localError, true);
  assert.equal(x.store.gameState('chess').attempts.length, 3);
});

test('update() stamps updatedAt on changed prefs/settings only and never stamps untouched defaults', () => {
  const { store, clock } = makeStore();
  const gs = store.gameState('chess'); // created outside update
  clock.tick(1000);
  store.update((r) => { r.profiles.Chris.prefs.theme = 'dark'; });
  assert.equal(store.profile().prefs.updatedAt, clock.t);
  assert.equal(gs.settings.updatedAt, 0);
  assert.equal(gs.placement.updatedAt, 0);
  clock.tick(1000);
  store.update(() => { store.gameState('coinflip'); }); // game state created inside fn, untouched
  assert.equal(store.gameState('coinflip').settings.updatedAt, 0);
  clock.tick(1000);
  store.update(() => { store.gameState('chess').settings.puzzleBand.min = 1100; });
  assert.equal(store.gameState('chess').settings.updatedAt, clock.t);
  store.update(() => { store.gameState('chess').activeSession = { id: 's' }; });
  clock.tick(5);
  store.update(() => { store.gameState('chess').activeSession = null; });
  assert.deepEqual(store.gameState('chess').activeSession, { cleared: true, updatedAt: clock.t }, 'null becomes a tombstone');
});

test('debounced save + flush; onChange fires; unsubscribe works', async () => {
  const x = makeStore();
  let n = 0;
  const off = x.store.onChange(() => n++);
  x.store.update((r) => { r.profiles.Chris.prefs.sound = false; });
  assert.equal(n, 1);
  assert.equal(x.storage.getItem('gamemaster.v1'), null, 'not saved yet (debounced)');
  await x.store.flush();
  assert.equal(JSON.parse(x.storage.getItem('gamemaster.v1')).profiles.Chris.prefs.sound, false);
  off();
  x.store.update((r) => { r.profiles.Chris.prefs.sound = true; });
  assert.equal(n, 1);
  await sleep(30); // debounce timer fires on its own
  assert.equal(JSON.parse(x.storage.getItem('gamemaster.v1')).profiles.Chris.prefs.sound, true);
});

// ---- export / import / reset -------------------------------------------------------------------

test('export then import restores the same record', async () => {
  const A = makeStore();
  play(A.store, A.clock, chessIds(10), (d, n) => n % 3 !== 0);
  A.store.addProfile('Julius');
  A.store.setActiveProfile('Julius');
  A.store.update((r) => { r.profiles.Julius.prefs.theme = 'dark'; });
  A.store.setActiveProfile('Chris');
  const text = A.store.exportJSON();
  const B = makeStore();
  const res = B.store.importJSON(text);
  assert.equal(res.ok, true);
  assert.deepEqual(B.store.record, A.store.record);
  // JSON round trip of the export itself
  assert.deepEqual(migrate(JSON.parse(text)), A.store.record);
  // importing twice changes nothing
  B.store.importJSON(text);
  assert.deepEqual(B.store.record, A.store.record);
});

test('import merges and never deletes', () => {
  const A = makeStore();
  play(A.store, A.clock, chessIds(5, 0));
  const B = makeStore({ clock: makeClock(A.clock.t + 100000) });
  play(B.store, B.clock, chessIds(5, 20));
  B.store.update((r) => { r.profiles.Chris.prefs.theme = 'light'; });
  const before = attemptIds(B.store);
  const res = B.store.importJSON(A.store.exportJSON());
  assert.equal(res.ok, true);
  assert.deepEqual(attemptIds(B.store), [...new Set([...before, ...attemptIds(A.store)])].sort());
  assert.equal(B.store.profile().prefs.theme, 'light', 'newer local prefs kept');
  assert.equal(B.store.profile().sessions.length, 2);
  // an import with fewer data cannot shrink anything
  const tiny = JSON.stringify({ schema: 1, profiles: { Chris: { games: { chess: { attempts: [], items: {} } } } } });
  B.store.importJSON(tiny);
  assert.equal(attemptIds(B.store).length, 10, 'nothing deleted');
  assert.equal(B.store.gameState('chess').attempts.length, attemptIds(B.store).length);
  // invalid input is rejected and changes nothing
  const snapshot = JSON.stringify(B.store.record);
  for (const bad of ['', 'nope', '[]', '{"a":1}', '{"profiles":[]}', JSON.stringify({ schema: 99, profiles: {} })]) {
    const r = B.store.importJSON(bad);
    assert.equal(r.ok, false, bad);
    assert.equal(typeof r.error, 'string');
  }
  assert.equal(JSON.stringify(B.store.record), snapshot);
});

test('import accepts a schema-0 export too', () => {
  const { store } = makeStore();
  const legacy = { profiles: { Chris: { games: { chess: { attempts: [{ drillId: 'p:AxbEx', correct: true, at: 5, tags: ['fork'] }], items: { 'p:AxbEx': { interval: 1, ease: 2.5, due: 9, seen: 1 } } } } } } };
  assert.equal(store.importJSON(JSON.stringify(legacy)).ok, true);
  assert.equal(store.gameState('chess').attempts.length, 1);
  store.importJSON(JSON.stringify(legacy)); // same legacy file again: no duplicates
  assert.equal(store.gameState('chess').attempts.length, 1);
});

test('reset clears only the current profile; account shards for it are emptied; other profile intact', async () => {
  const db = new FakeDb();
  const A = await connected({ db });
  play(A.store, A.clock, chessIds(10));
  A.store.addProfile('Julius');
  A.store.setActiveProfile('Julius');
  A.store.update(() => { A.store.profile().prefs.theme = 'dark'; });
  play(A.store, A.clock, chessIds(6, 30));
  await A.store.flush();
  const julius = JSON.parse(JSON.stringify(A.store.record.profiles.Julius));
  const base = 'data/users/user-1/';
  const chrisDocsBefore = db.paths(base + 'gm-chris-');
  assert.ok(chrisDocsBefore.length > 0);

  A.store.setActiveProfile('Chris');
  const res = await A.store.resetProfile('Chris');
  assert.equal(res.ok, true);
  assert.equal(res.accountCleared, true);
  assert.deepEqual(A.store.record.profiles.Chris.games, {});
  assert.deepEqual(A.store.record.profiles.Julius, julius, 'other profile untouched locally');
  // account: every Chris doc is now empty content
  for (const p of db.paths(base + 'gm-chris-')) {
    const d = db.raw(p);
    if (p.includes('-items-')) assert.deepEqual(d.items, {}, p);
    else if (p.includes('-att-')) assert.deepEqual(d.attempts, [], p);
    else if (p.endsWith('-chess-core')) { assert.equal(d.activeSession, null); assert.deepEqual(d.bests, {}); assert.deepEqual(d.modules, {}); }
    else if (p.endsWith('-_profile-core')) assert.deepEqual(d.sessions, []);
  }
  // Julius docs intact in the account
  const juliusAtt = db.paths(base + 'gm-julius-chess-att-').flatMap((p) => db.raw(p).attempts);
  assert.equal(juliusAtt.length, julius.games.chess.attempts.length);
  // a fresh device sees Chris empty, Julius full
  const C = await connected({ db, clock: makeClock(A.clock.t + 1000) });
  for (const g of Object.values(C.store.record.profiles.Chris.games)) {
    assert.deepEqual([g.attempts.length, Object.keys(g.items).length, Object.keys(g.bests).length, g.activeSession], [0, 0, 0, null]);
  }
  assert.equal(C.store.record.profiles.Julius.games.chess.attempts.length, 6);
  assert.deepEqual(A.store.record.profiles.Julius, julius);
  // local copy was cleared too
  assert.deepEqual(JSON.parse(A.storage.getItem('gamemaster.v1')).profiles.Chris.games, {});
});

test('reset done while offline is applied to the account on reconnect and old data is not resurrected', async () => {
  const db = new FakeDb();
  const A = await connected({ db });
  play(A.store, A.clock, chessIds(8));
  await A.store.flush();
  db.readMode = 'fail';
  await A.store.retryAccount();
  assert.equal(A.store.syncStatus, 'offline');
  const res = await A.store.resetProfile('Chris');
  assert.deepEqual(res, { ok: true, accountCleared: false });
  assert.equal(A.store.gameState('chess').attempts.length, 0);
  db.readMode = 'ok';
  await A.store.retryAccount();
  assert.equal(A.store.gameState('chess').attempts.length, 0, 'account copy was not merged back');
  const C = await connected({ db });
  assert.equal(C.store.gameState('chess').attempts.length, 0);
  // and the reset survives a reload of the offline device
  const R = makeStore({ storage: A.storage, db });
  await R.store.connectAccount();
  assert.equal(R.store.gameState('chess').attempts.length, 0);
});

test('profiles: add / switch / list; names that collide after key normalisation are refused', () => {
  const { store } = makeStore();
  assert.deepEqual(store.listProfiles(), ['Chris']);
  assert.deepEqual(store.addProfile('Julius'), { ok: true, name: 'Julius' });
  assert.equal(store.addProfile('  ').ok, false);
  assert.equal(store.addProfile('JULIUS').ok, false, 'same account key as Julius');
  assert.equal(store.addProfile('J u l i u s').ok, true, 'different key');
  assert.deepEqual(store.addProfile('Julius'), { ok: true, name: 'Julius' }, 'idempotent');
  assert.equal(store.setActiveProfile('Julius'), true);
  assert.equal(store.profileName(), 'Julius');
  assert.equal(store.setActiveProfile('Nobody'), false);
  assert.deepEqual(store.listProfiles().sort(), ['Chris', 'J u l i u s', 'Julius']);
});

test('a second profile created on another device appears after sync', async () => {
  const db = new FakeDb();
  const A = await connected({ db });
  const B = await connected({ db });
  B.store.addProfile('Julius');
  B.store.setActiveProfile('Julius');
  play(B.store, B.clock, chessIds(4));
  await B.store.flush();
  await A.store.retryAccount();
  assert.ok(A.store.listProfiles().includes('Julius'));
  assert.equal(A.store.record.profiles.Julius.games.chess.attempts.length, 4);
  assert.equal(A.store.profileName(), 'Chris', 'active profile is a local choice');
});

// ---- migrate ---------------------------------------------------------------------------------------

const SCHEMA0_FIXTURE = {
  profiles: {
    Chris: {
      games: {
        chess: {
          attempts: [
            { drillId: 'p:AxbEx', moduleId: 'm1', tags: ['fork'], correct: true, timeMs: 4100, at: 1700000000000 },
            { drillId: 'p:QrsTu', tags: ['pin'], correct: false, at: 1700000100000 },
          ],
          items: { 'p:AxbEx': { interval: 1, ease: 2.5, due: 1700086400000, seen: 1 } },
        },
      },
    },
  },
};

test('a schema-0 save loads via migrate() and via the store', () => {
  const m = migrate(SCHEMA0_FIXTURE);
  assert.equal(m.schema, SCHEMA);
  assert.equal(m.activeProfile, 'Chris');
  const p = m.profiles.Chris;
  assert.deepEqual(Object.keys(p.prefs).sort(), ['breakNudge', 'calm', 'fastMode', 'pieceSet', 'sound', 'subtleTexture', 'theme', 'updatedAt']);
  assert.deepEqual(p.sessions, []);
  const g = p.games.chess;
  assert.equal(g.attempts.length, 2);
  for (const a of g.attempts) { assert.equal(typeof a.id, 'string'); assert.ok(a.id.length > 2); assert.ok(Array.isArray(a.tags)); assert.equal(typeof a.timeMs, 'number'); }
  assert.deepEqual(g.attempts[1].tags, ['pin']);
  assert.equal(g.attempts[1].moduleId, '');
  assert.equal(g.items['p:AxbEx'].updatedAt, 0);
  assert.deepEqual(g.settings.puzzleBand, { min: 1000, max: 1600 });
  assert.deepEqual(g.settings.sessionLength, { quick: 10, learning: 20 });
  assert.deepEqual(g.modules, {});
  assert.deepEqual(g.bests, {});
  assert.deepEqual(g.rush, { high: 0, at: 0 });
  assert.equal(g.placement.done, false);
  assert.equal(g.activeSession, null);
  // deterministic + idempotent, and doesn't mutate the input
  assert.deepEqual(migrate(SCHEMA0_FIXTURE), m);
  assert.deepEqual(migrate(m), m);
  assert.equal(JSON.stringify(SCHEMA0_FIXTURE).includes('"id"'), false);

  const storage = new FakeStorage();
  storage.setItem('gamemaster.v1', JSON.stringify(SCHEMA0_FIXTURE));
  const store = createStore({ storage });
  store.loadLocal();
  assert.deepEqual(store.record, m);
  assert.equal(storage.getItem('gamemaster.v1.schema0') !== null, true, 'original kept as a backup');
  // it also migrates when it comes back from a JSON string, and a bad type throws
  assert.deepEqual(migrate(JSON.stringify(SCHEMA0_FIXTURE)), m);
  assert.throws(() => migrate(42), TypeError);
  assert.deepEqual(migrate(null), defaultRecord());
});

test('an unknown future schema loads best-effort and is never written back', async () => {
  const storage = new FakeStorage();
  const future = JSON.stringify({ schema: 7, profiles: { Chris: { games: { chess: { attempts: [{ id: 'a', drillId: 'p:1', at: 1, correct: true }], items: {} } } } }, newThing: 1 });
  storage.setItem('gamemaster.v1', future);
  const db = new FakeDb();
  const store = createStore({ claudeUse: fakeClaudeUse(db), storage, accountTimeoutMs: 50 });
  store.loadLocal();
  assert.equal(store.readOnly, true);
  assert.equal(store.gameState('chess').attempts.length, 1);
  store.update((r) => { r.profiles.Chris.prefs.sound = false; });
  await store.connectAccount();
  await store.flush();
  assert.equal(storage.getItem('gamemaster.v1'), future, 'local untouched');
  assert.equal(db.writes.length, 0, 'account untouched');
});

test('a corrupt localStorage value is backed up, not lost, and the store starts fresh', () => {
  const storage = new FakeStorage();
  storage.setItem('gamemaster.v1', '{oops');
  const store = createStore({ storage });
  store.loadLocal();
  assert.deepEqual(store.record, defaultRecord());
  assert.equal(storage.getItem('gamemaster.v1.corrupt'), '{oops');
});

// ---- shard sizes -----------------------------------------------------------------------------------

test('shard sizes stay under 256 KiB with 5,000 attempts and 3,200 items', async () => {
  const letters = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789';
  const rid = (n) => Array.from({ length: n }, (_, i) => letters[(Math.imul(i + 7, 2654435761) >>> 5) % 62]).join('');
  let seed = 12345;
  const rnd = () => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed / 4294967296; };
  const tagsPool = [['fork'], ['pin'], ['skewer'], ['discoveredAttack'], ['backRankMate', 'mateIn1'], ['smotheredMate'], ['pawnEndgame'], ['hangingPiece'], ['mateIn2'], ['deflection']];
  const r36 = () => Math.floor(rnd() * 36 ** 6).toString(36).padStart(6, '0');
  const t0 = 1_760_000_000_000;
  const attempts = Array.from({ length: 5000 }, (_, i) => ({
    id: `${(t0 + i * 90000).toString(36)}-${r36()}`, drillId: 'p:' + Array.from({ length: 5 }, () => letters[Math.floor(rnd() * 62)]).join(''),
    moduleId: 'm' + (1 + Math.floor(rnd() * 3)), tags: tagsPool[Math.floor(rnd() * tagsPool.length)], correct: rnd() < 0.7,
    timeMs: Math.floor(rnd() * 30000), at: t0 + i * 90000, sessionId: 's-' + (t0 + Math.floor(i / 10) * 900000).toString(36) + '-' + r36(), mode: 'quick',
  }));
  const items = {};
  for (let i = 0; i < 3200; i++) items['p:' + Array.from({ length: 5 }, () => letters[Math.floor(rnd() * 62)]).join('')] = { interval: Math.floor(rnd() * 40), ease: 1.3 + Math.round(rnd() * 12) / 10, due: t0 + Math.floor(rnd() * 5e9), seen: 1 + Math.floor(rnd() * 8), updatedAt: t0 + Math.floor(rnd() * 5e9) };
  const sessions = Array.from({ length: 300 }, (_, i) => ({ id: 's-' + i.toString(36) + '-' + r36(), at: t0 + i * 3600000, game: 'chess', kind: 'quick', served: 10, correct: 7, accuracy: 0.7, bestStreak: 5, durationMs: 400000, missedTags: { fork: 2, pin: 1, backRankMate: 1 } }));
  const bigRecord = { schema: 1, activeProfile: 'Chris', updatedAt: 0, profiles: { Chris: { sessions, games: { chess: { attempts, items } } } } };

  const db = new FakeDb({ latency: 0 }); // the fake db throws for any document over 256 KiB
  const A = makeStore({ db, accountTimeoutMs: 5000 });
  await A.store.connectAccount();
  assert.equal(A.store.importJSON(JSON.stringify(bigRecord)).ok, true);
  assert.equal(A.store.gameState('chess').attempts.length, 5000);
  assert.equal(Object.keys(A.store.gameState('chess').items).length, 3200);
  await A.store.flush();
  assert.equal(A.store.syncStatus, 'synced', 'no write was rejected');
  const sizes = db.paths().map((p) => [p.split('/').pop(), Buffer.byteLength(JSON.stringify(db.raw(p)))]);
  const max = Math.max(...sizes.map((s) => s[1]));
  console.log('# largest account doc: %d bytes (%s); %d docs; local mirror %d bytes', max, sizes.find((s) => s[1] === max)[0], sizes.length, A.storage.getItem('gamemaster.v1').length);
  assert.ok(max < 256 * 1024, 'max shard ' + max);
  assert.ok(max < 128 * 1024, 'and comfortably under half the cap: ' + max);
  // it round-trips completely from the account
  const B = await connected({ db, accountTimeoutMs: 5000 });
  assert.equal(B.store.gameState('chess').attempts.length, 5000);
  assert.equal(Object.keys(B.store.gameState('chess').items).length, 3200);
  assert.equal(B.store.profile().sessions.length, 300);
  assert.deepEqual(B.store.record.profiles.Chris, A.store.record.profiles.Chris);
});

test('a session on top of a full 5,000-attempt log keeps the cap and stays quick', async () => {
  const t0 = 1_760_000_000_000;
  const attempts = Array.from({ length: 5000 }, (_, i) => ({ id: `a${String(i).padStart(5, '0')}`, drillId: game.drills[i % game.drills.length].id, moduleId: 'm1', tags: ['fork'], correct: true, timeMs: 1, at: t0 + i, sessionId: 's', mode: 'quick' }));
  const { store, clock } = makeStore();
  clock.t = t0 + 10000;
  store.importJSON(JSON.stringify({ schema: 1, profiles: { Chris: { games: { chess: { attempts } } } } }));
  const start = performance.now();
  play(store, clock, chessIds(10));
  const ms = performance.now() - start;
  assert.equal(store.gameState('chess').attempts.length, 5000);
  assert.equal(store.gameState('chess').attempts[0].id, 'a00010', 'oldest ten dropped');
  console.log('# 10 recorded items on a full log: %d ms', Math.round(ms));
  assert.ok(ms < 2000);
});

test('reset on A is not undone by device B holding old data; B keeps only progress made after the reset', async () => {
  const db = new FakeDb();
  const clockA = makeClock(), clockB = makeClock();
  const A = await connected({ db, clock: clockA });
  play(A.store, clockA, chessIds(8));
  A.store.addProfile('Julius');
  A.store.setActiveProfile('Julius');
  play(A.store, clockA, chessIds(5, 30));
  A.store.setActiveProfile('Chris');
  await A.store.flush();
  const B = await connected({ db, clock: clockB });
  assert.equal(B.store.gameState('chess').attempts.length, 8);
  const juliusBefore = JSON.parse(JSON.stringify(A.store.record.profiles.Julius));

  // B goes offline, still holds old Chris data; A resets Chris
  db.readMode = 'fail';
  await B.store.retryAccount();
  assert.equal(B.store.syncStatus, 'offline');
  db.readMode = 'ok';
  clockA.t += 60_000;
  assert.equal((await A.store.resetProfile('Chris')).accountCleared, true);
  // B makes new progress after the reset (its clock is later than the reset marker)
  clockB.t = clockA.t + 60_000;
  B.store.setActiveProfile('Chris');
  play(B.store, clockB, chessIds(3, 45));
  const postReset = attemptIds(B.store).filter((id) => !A.store.gameState('chess').attempts.some((a) => a.id === id));
  assert.equal(B.store.gameState('chess').attempts.length, 11);

  await B.store.retryAccount(); // B syncs: old data must go, new progress stays
  assert.equal(B.store.syncStatus, 'synced');
  const bAtt = B.store.gameState('chess').attempts;
  assert.equal(bAtt.length, 3, 'only post-reset attempts remain');
  assert.ok(bAtt.every((a) => a.at >= A.store.record.profiles.Chris.resetAt));
  assert.deepEqual(Object.keys(B.store.gameState('chess').items).length, 3);
  assert.deepEqual(B.store.record.profiles.Julius, juliusBefore, 'other profile untouched');
  await B.store.flush();

  // account and a third device agree; A picks up B's new progress
  const C = await connected({ db, clock: makeClock(clockB.t + 1000) });
  assert.equal(C.store.gameState('chess').attempts.length, 3);
  assert.deepEqual(C.store.record.profiles.Julius, juliusBefore);
  await A.store.retryAccount();
  assert.equal(A.store.gameState('chess').attempts.length, 3);
  assert.deepEqual(A.store.record.profiles.Julius, juliusBefore);
  void postReset;
});

test('reset marker survives in the account docs (profile-core and meta) and is picked up by an online device mid-session', async () => {
  const db = new FakeDb();
  const A = await connected({ db });
  const B = await connected({ db });
  play(B.store, B.clock, chessIds(6));
  await B.store.flush();
  A.clock.t += 1000;
  await A.store.retryAccount(); // A sees B's attempts
  assert.equal(A.store.gameState('chess').attempts.length, 6);
  A.clock.t += 100000;
  await A.store.resetProfile('Chris');
  const base = 'data/users/user-1/';
  assert.equal(db.raw(base + 'gm-chris-_profile-core').resetAt, A.store.record.profiles.Chris.resetAt);
  assert.equal(db.raw(base + 'gm-meta').profiles.chris.resetAt, A.store.record.profiles.Chris.resetAt);
  // B is online but stale; its next write pulls the marker in instead of overwriting
  B.clock.t = A.clock.t + 5000;
  play(B.store, B.clock, chessIds(2, 40));
  await B.store.flush();
  await B.store.retryAccount();
  assert.equal(B.store.gameState('chess').attempts.length, 2);
  const C = await connected({ db });
  assert.equal(C.store.gameState('chess').attempts.length, 2);
});
