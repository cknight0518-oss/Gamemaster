import test from 'node:test';
import assert from 'node:assert/strict';
import { merge, migrate, defaultRecord, SCHEMA } from '../../src/core/index.js';
import { mulberry32 } from '../../src/core/util.js';

// Build a random-but-valid record from a seed so commutativity is checked on varied data.
function randomRecord(seed, { profiles = ['Chris', 'Julius'] } = {}) {
  const rng = mulberry32(seed);
  const ri = (n) => Math.floor(rng() * n);
  const rec = { schema: 1, activeProfile: profiles[ri(profiles.length)], updatedAt: ri(3) * 100, profiles: {} };
  for (const name of profiles) {
    if (rng() < 0.2) continue;
    const games = {};
    for (const gid of ['chess', 'coinflip']) {
      if (rng() < 0.3) continue;
      const attempts = Array.from({ length: ri(30) }, () => {
        const at = 1000 + ri(50); // many equal `at` values to exercise tie-breaking
        return { id: 'a' + ri(60), drillId: 'p:' + ri(40), moduleId: 'm' + (1 + ri(3)), tags: ['fork', 'pin'].slice(0, 1 + ri(2)), correct: rng() < 0.5, timeMs: ri(9000), at, sessionId: 's' + ri(4), mode: 'quick' };
      });
      const items = {};
      for (let i = 0; i < ri(20); i++) items['p:' + ri(40)] = { interval: ri(10), ease: 1.3 + ri(12) / 10, due: ri(5) * 1000, seen: ri(6), updatedAt: ri(6) * 10 };
      const modules = {};
      for (const m of ['m1', 'm2']) if (rng() < 0.6) modules[m] = { status: ['unlocked', 'mastered', 'locked'][ri(3)], unlockedAt: ri(9), manual: rng() < 0.3, updatedAt: ri(4) };
      const sessionLength = { quick: 10 + ri(3), learning: 20 };
      games[gid] = {
        attempts, items, modules,
        settings: { puzzleBand: { min: 800 + 100 * ri(3), max: 1600 }, sessionLength, updatedAt: ri(3) },
        bests: { m1: ri(9), m2: ri(9) }, bestsAt: { m1: 1000 + ri(50), m2: 1000 + ri(50) }, rush: { high: ri(12), at: ri(5) },
        placement: { done: rng() < 0.5, estimate: 800 + 50 * ri(20), at: ri(4), updatedAt: ri(4) },
        activeSession: rng() < 0.3 ? null : rng() < 0.5 ? { cleared: true, updatedAt: ri(5) } : { id: 's' + ri(3), queue: ['p:1'], pos: ri(3), updatedAt: ri(5) },
      };
      // user drills: a few live ones (some edited) and deletion tombstones, ids overlapping across records
      const ud = {};
      for (let i = 0; i < ri(6); i++) {
        const id = 'u:' + ri(8), t = 1000 + ri(50);
        ud[id] = rng() < 0.3 ? { deleted: true, updatedAt: t } : { id, moduleId: 'own', type: 'ownGame', tags: ['fork', 'ownGame'].slice(ri(2)), difficulty: null, payload: { fen: 'f' + ri(3), accepted: ['e2e4'] }, at: t - ri(5), updatedAt: t };
      }
      if (rng() < 0.8) games[gid].userDrills = ud;
    }
    rec.profiles[name] = {
      resetAt: rng() < 0.5 ? 0 : 1000 + ri(40),
      prefs: { theme: ['light', 'dark', 'system'][ri(3)], sound: rng() < 0.5, updatedAt: ri(3) },
      sessions: Array.from({ length: ri(8) }, () => ({ id: 'x' + ri(10), at: 1000 + ri(20), game: 'chess', kind: 'quick', served: ri(10), correct: ri(10), accuracy: rng(), bestStreak: ri(6), durationMs: ri(9999), missedTags: {} })),
      games,
    };
  }
  return rec;
}

test('merge is commutative (deep-equal, including array order) on random records', () => {
  for (let seed = 1; seed <= 300; seed++) {
    const a = randomRecord(seed), b = randomRecord(seed + 1000);
    assert.deepEqual(merge(a, b), merge(b, a), `seed ${seed}`);
  }
});

test('merge is idempotent and associative-ish (merge(a,a)=a, three-way order independent)', () => {
  for (let seed = 1; seed <= 100; seed++) {
    const a = randomRecord(seed), b = randomRecord(seed + 500), c = randomRecord(seed + 900);
    const m = merge(a, a);
    assert.deepEqual(merge(m, a), m);
    assert.deepEqual(merge(m, m), m);
    // (with reset markers in play, "max" bests are not associative; check three-way order only without them)
    const strip = (r) => { const x = JSON.parse(JSON.stringify(r)); for (const p of Object.values(x.profiles)) p.resetAt = 0; return x; };
    const [sa, sb, sc] = [strip(a), strip(b), strip(c)];
    assert.deepEqual(merge(merge(sa, sb), sc), merge(sa, merge(sb, sc)));
    assert.deepEqual(merge(merge(sa, sb), sc), merge(merge(sc, sa), sb));
  }
});

test('merge does not mutate its inputs', () => {
  const a = randomRecord(5), b = randomRecord(6);
  const a0 = JSON.stringify(a), b0 = JSON.stringify(b);
  merge(a, b);
  assert.equal(JSON.stringify(a), a0);
  assert.equal(JSON.stringify(b), b0);
});

test('merge rules: attempts union, items newer-wins (tie: seen), modules/settings by updatedAt, bests max, rush high', () => {
  const mk = (over) => ({ schema: 1, activeProfile: 'Chris', updatedAt: 0, profiles: { Chris: { games: { chess: over } } } });
  const A = mk({
    attempts: [{ id: 'a1', drillId: 'p:1', at: 10, correct: true }, { id: 'a2', drillId: 'p:2', at: 30, correct: false }],
    items: { 'p:1': { interval: 1, ease: 2.5, due: 5, seen: 1, updatedAt: 10 }, 'p:2': { interval: 3, ease: 2.5, due: 9, seen: 2, updatedAt: 50 }, 'p:9': { interval: 1, ease: 2.5, due: 1, seen: 3, updatedAt: 7 } },
    modules: { m1: { status: 'mastered', updatedAt: 5 } },
    settings: { puzzleBand: { min: 900, max: 1500 }, sessionLength: { quick: 12, learning: 20 }, updatedAt: 100 },
    bests: { m1: 4, m2: 9 }, rush: { high: 7, at: 1 },
  });
  const B = mk({
    attempts: [{ id: 'a3', drillId: 'p:1', at: 20, correct: false }, { id: 'a2', drillId: 'p:2', at: 30, correct: false }],
    items: { 'p:1': { interval: 3, ease: 2.5, due: 99, seen: 2, updatedAt: 20 }, 'p:2': { interval: 1, ease: 2.5, due: 1, seen: 1, updatedAt: 40 }, 'p:9': { interval: 4, ease: 2.5, due: 3, seen: 5, updatedAt: 7 } },
    modules: { m1: { status: 'unlocked', updatedAt: 9 }, m2: { status: 'unlocked', updatedAt: 1 } },
    settings: { puzzleBand: { min: 800, max: 1400 }, sessionLength: { quick: 10, learning: 20 }, updatedAt: 50 },
    bests: { m1: 6, m3: 2 }, rush: { high: 5, at: 9 },
  });
  const m = merge(A, B).profiles.Chris.games.chess;
  assert.deepEqual(m.attempts.map((a) => a.id), ['a1', 'a3', 'a2'], 'union by id, ordered by at');
  assert.equal(m.items['p:1'].due, 99, 'newer updatedAt wins');
  assert.equal(m.items['p:2'].interval, 3, 'newer updatedAt wins (A)');
  assert.equal(m.items['p:9'].seen, 5, 'tie on updatedAt -> larger seen');
  assert.equal(m.modules.m1.status, 'unlocked', 'module: larger updatedAt');
  assert.ok(m.modules.m2);
  assert.equal(m.settings.puzzleBand.min, 900, 'settings: whole object with larger updatedAt');
  assert.deepEqual(m.bests, { m1: 6, m2: 9, m3: 2 });
  assert.equal(m.rush.high, 7);
});

test('merge: attempts capped to newest 5000, sessions to newest 300', () => {
  const att = (i) => ({ id: 'a' + String(i).padStart(5, '0'), drillId: 'd' + (i % 50), at: i, correct: true });
  const A = { profiles: { Chris: { games: { chess: { attempts: Array.from({ length: 3000 }, (_, i) => att(i)) } } } } };
  const B = { profiles: { Chris: { games: { chess: { attempts: Array.from({ length: 3000 }, (_, i) => att(i + 2000)) } } } } };
  const m = merge(A, B).profiles.Chris.games.chess.attempts;
  assert.equal(m.length, 5000);
  assert.equal(m[0].at, 0, 'union is 0..4999 so nothing newer is dropped');
  const m2 = merge(B, { profiles: { Chris: { games: { chess: { attempts: Array.from({ length: 3000 }, (_, i) => att(i + 4000)) } } } } }).profiles.Chris.games.chess.attempts;
  assert.equal(m2.length, 5000);
  assert.equal(m2[0].at, 2000, 'B is 2000..4999, C is 4000..6999: union has exactly 5000');
  const sess = (i) => ({ id: 's' + i, at: i, game: 'chess' });
  const S = merge({ profiles: { Chris: { sessions: Array.from({ length: 200 }, (_, i) => sess(i)) } } }, { profiles: { Chris: { sessions: Array.from({ length: 200 }, (_, i) => sess(i + 150)) } } });
  assert.equal(S.profiles.Chris.sessions.length, 300);
  assert.equal(S.profiles.Chris.sessions.at(-1).at, 349);
});

test('merge: activeSession tombstone with a newer updatedAt beats an older live session, and vice versa', () => {
  const mk = (as) => ({ profiles: { Chris: { games: { chess: { activeSession: as } } } } });
  const live = { id: 's1', queue: ['a'], pos: 1, updatedAt: 10 };
  const tomb = { cleared: true, updatedAt: 20 };
  assert.equal(merge(mk(live), mk(tomb)).profiles.Chris.games.chess.activeSession.cleared, true);
  assert.equal(merge(mk(tomb), mk(live)).profiles.Chris.games.chess.activeSession.cleared, true);
  assert.equal(merge(mk(live), mk({ cleared: true, updatedAt: 5 })).profiles.Chris.games.chess.activeSession.id, 's1');
  assert.equal(merge(mk(live), mk(null)).profiles.Chris.games.chess.activeSession.id, 's1');
});

test('merge: profiles and games are unioned', () => {
  const a = { profiles: { Chris: { games: { chess: {} } } } };
  const b = { profiles: { Julius: { games: { coinflip: {} } } } };
  const m = merge(a, b);
  assert.deepEqual(Object.keys(m.profiles).sort(), ['Chris', 'Julius']);
  assert.ok(m.profiles.Chris.games.chess);
  assert.ok(m.profiles.Julius.games.coinflip);
  assert.equal(m.schema, SCHEMA);
});

test('defaultRecord is a valid migrate() fixed point', () => {
  assert.deepEqual(migrate(defaultRecord()), defaultRecord());
});

test('resetAt: merge drops everything older than the marker, keeps newer, takes the max marker', () => {
  const old = { schema: 1, profiles: { Chris: { prefs: { theme: 'dark', updatedAt: 50 }, sessions: [{ id: 's1', at: 50, game: 'chess' }], games: { chess: {
    attempts: [{ id: 'a1', drillId: 'p:1', at: 50, correct: true }],
    items: { 'p:1': { interval: 1, ease: 2.5, due: 1, seen: 1, updatedAt: 50 } },
    modules: { m1: { status: 'mastered', updatedAt: 50 } },
    settings: { puzzleBand: { min: 900, max: 1500 }, sessionLength: { quick: 12, learning: 20 }, updatedAt: 50 },
    placement: { done: true, estimate: 1200, at: 50, updatedAt: 50 },
    activeSession: { id: 's', queue: ['p:1'], updatedAt: 50 },
    bests: { m1: 9 }, bestsAt: { m1: 50 }, rush: { high: 7, at: 50 } } } }, Julius: { games: { chess: { attempts: [{ id: 'j1', drillId: 'p:1', at: 50, correct: true }] } } } } };
  const fresh = { schema: 1, profiles: { Chris: { resetAt: 100, prefs: { theme: 'light', updatedAt: 120 }, sessions: [{ id: 's2', at: 130, game: 'chess' }], games: { chess: {
    attempts: [{ id: 'a2', drillId: 'p:2', at: 130, correct: true }],
    items: { 'p:2': { interval: 1, ease: 2.5, due: 1, seen: 1, updatedAt: 130 } },
    bests: { m1: 2 }, bestsAt: { m1: 130 }, rush: { high: 1, at: 130 } } } } } };
  const m = merge(old, fresh), m2 = merge(fresh, old);
  assert.deepEqual(m, m2);
  const c = m.profiles.Chris;
  assert.equal(c.resetAt, 100);
  const g = c.games.chess;
  assert.deepEqual(g.attempts.map((a) => a.id), ['a2']);
  assert.deepEqual(Object.keys(g.items), ['p:2']);
  assert.deepEqual(g.modules, {});
  assert.equal(g.settings.updatedAt, 0);
  assert.equal(g.placement.done, false);
  assert.equal(g.activeSession, null);
  assert.deepEqual(g.bests, { m1: 2 });
  assert.deepEqual(g.rush, { high: 1, at: 130 });
  assert.equal(c.prefs.theme, 'light');
  assert.deepEqual(c.sessions.map((x) => x.id), ['s2']);
  assert.equal(m.profiles.Julius.games.chess.attempts.length, 1, 'other profile untouched');
  // a later reset marker wins over an earlier one
  assert.equal(merge(m, { profiles: { Chris: { resetAt: 200 } } }).profiles.Chris.games.chess.attempts.length, 0);
});
