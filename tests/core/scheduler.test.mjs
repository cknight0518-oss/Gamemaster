import test from 'node:test';
import assert from 'node:assert/strict';
import {
  newItem, applyResult, isDue, nextMidnight, buildQueue, placementQueue, estimatePlacement, rushQueue,
  tagAccuracy, mostMissedTags, moduleMastery, updateUnlocks, unlockManually, moduleStatus, dueCount, dayStreak, SCHED,
} from '../../src/core/index.js';
import { variety } from '../../src/core/queue.js';
import { defaultGameState } from '../../src/core/schema.js';
import { makeGame } from './helpers.mjs';

const NOW = new Date(2026, 10, 17, 15, 30).getTime(); // Tue 17 Nov 2026, 15:30 local
const at = (y, m, d, h = 0) => new Date(y, m, d, h).getTime();

test('newItem matches the brief', () => {
  assert.deepEqual(newItem(), { interval: 0, ease: 2.5, due: 0, seen: 0 });
});

test('SM-2: correct answers give intervals 1, 3, round(prev*ease); ease unchanged', () => {
  let it = newItem();
  const seq = [];
  for (let i = 0; i < 5; i++) { it = applyResult(it, true, NOW); seq.push(it.interval); }
  assert.deepEqual(seq, [1, 3, 8, 20, 50]); // 3*2.5=7.5 -> 8, 8*2.5=20, 20*2.5=50
  assert.equal(it.ease, 2.5);
  assert.equal(it.seen, 5);
  assert.equal(it.updatedAt, NOW);
});

test('SM-2: due is the local midnight that starts the day `interval` days out', () => {
  let it = applyResult(newItem(), true, NOW);
  assert.equal(it.due, at(2026, 10, 18));
  it = applyResult(it, true, NOW);
  assert.equal(it.due, at(2026, 10, 20)); // 3 days
  assert.equal(nextMidnight(NOW), at(2026, 10, 18));
  assert.equal(nextMidnight(NOW, 0), at(2026, 10, 17));
  // late evening is still "today"
  assert.equal(nextMidnight(at(2026, 10, 17, 23) + 59 * 60000), at(2026, 10, 18));
});

test('SM-2: a miss lowers ease by 0.2 (floor 1.3), resets interval, due tomorrow', () => {
  let it = applyResult(applyResult(newItem(), true, NOW), true, NOW);
  it = applyResult(it, false, NOW);
  assert.equal(it.ease, 2.3);
  assert.equal(it.interval, 0);
  assert.equal(it.due, at(2026, 10, 18));
  const eases = [];
  for (let i = 0; i < 8; i++) { it = applyResult(it, false, NOW); eases.push(it.ease); }
  assert.deepEqual(eases, [2.1, 1.9, 1.7, 1.5, 1.3, 1.3, 1.3, 1.3]);
  // after a miss the next correct answer restarts at 1 day
  assert.equal(applyResult(it, true, NOW).interval, 1);
  // pure: input untouched
  const frozen = Object.freeze({ ...newItem() });
  assert.doesNotThrow(() => applyResult(frozen, true, NOW));
});

test('isDue needs seen>0 and due<=now', () => {
  const it = applyResult(newItem(), true, NOW);
  assert.equal(isDue(it, NOW), false);
  assert.equal(isDue(it, it.due - 1), false);
  assert.equal(isDue(it, it.due), true);
  assert.equal(isDue({ ...newItem() }, NOW), false); // never seen
  assert.equal(isDue(undefined, NOW), false);
});

// ---- queue -----------------------------------------------------------------------------------

function simpleGame(spec) {
  // spec: [{id, tags, type?, moduleId?}]
  const drills = spec.map((s) => ({ type: 'tactic', moduleId: 'm1', difficulty: null, payload: {}, ...s }));
  const mods = [...new Set(drills.map((d) => d.moduleId))].map((id) => ({ id, title: id, level: 'adult', lessonCard: null, drillIds: drills.filter((d) => d.moduleId === id).map((d) => d.id) }));
  return { id: 'g', name: 'g', version: 1, modules: mods, drills, drillTypes: ['tactic'] };
}
const att = (drillId, tags, correct, t, moduleId = 'm1') => ({ id: `a${t}-${drillId}`, drillId, moduleId, tags, correct, timeMs: 1, at: t, sessionId: 's', mode: 'quick' });
const seenItem = (due, seen = 1) => ({ interval: 1, ease: 2.5, due, seen, updatedAt: 1 });

test('buildQueue: 50/30/20 mix, oldest due first, round-robin weak tags, no duplicates', () => {
  const spec = [];
  for (let i = 0; i < 30; i++) spec.push({ id: 'd' + i, tags: ['dt'] }); // due items
  for (const w of ['w1', 'w2', 'w3', 'w4']) for (let i = 0; i < 6; i++) spec.push({ id: `${w}_${i}`, tags: [w] }); // weak-tag items
  for (let i = 0; i < 20; i++) spec.push({ id: 'n' + i, tags: ['nt'] }); // new
  const game = simpleGame(spec);
  const gs = defaultGameState();
  const past = NOW - 86400000;
  for (let i = 0; i < 30; i++) gs.items['d' + i] = seenItem(past - i * 3600000); // d29 is the oldest due
  let t = 1;
  for (const [w, acc] of [['w1', 0], ['w2', 0.2], ['w3', 0.4], ['w4', 0.8]]) {
    for (let i = 0; i < 5; i++) gs.attempts.push(att(`${w}_${i}`, [w], i < acc * 5, t++));
    for (let i = 0; i < 6; i++) gs.items[`${w}_${i}`] = seenItem(NOW + 5 * 86400000);
  }
  gs.attempts.push(att('d0', ['dt'], true, t++));
  const q = buildQueue({ game, gameState: gs, now: NOW, length: 20, seed: 1 });
  assert.equal(q.length, 20);
  assert.equal(new Set(q).size, 20, 'no duplicates');
  const due = q.filter((id) => id.startsWith('d'));
  assert.equal(due.length, 10);
  assert.deepEqual(new Set(due), new Set(Array.from({ length: 10 }, (_, i) => 'd' + (29 - i))), 'the ten oldest due items');
  const weak = q.filter((id) => id.startsWith('w'));
  assert.equal(weak.length, 6);
  const byTag = (tag) => weak.filter((id) => id.startsWith(tag + '_')).length;
  assert.deepEqual([byTag('w1'), byTag('w2'), byTag('w3'), byTag('w4')], [2, 2, 2, 0], 'round-robin over the 3 weakest tags (w4 is not among them)');
  assert.equal(q.filter((id) => id.startsWith('n')).length, 4);
  // deterministic for a seed
  assert.deepEqual(buildQueue({ game, gameState: gs, now: NOW, length: 20, seed: 1 }), q);
});

test('buildQueue: weak tags need >= 5 attempts', () => {
  const spec = [];
  for (let i = 0; i < 10; i++) spec.push({ id: 'a' + i, tags: ['few'] });
  for (let i = 0; i < 10; i++) spec.push({ id: 'b' + i, tags: ['other'] });
  const gs = defaultGameState();
  for (let i = 0; i < 4; i++) gs.attempts.push(att('a' + i, ['few'], false, i + 1)); // only 4 attempts: not ranked
  const q = buildQueue({ game: simpleGame(spec), gameState: gs, now: NOW, length: 10, seed: 3 });
  assert.equal(q.length, 10);
  // everything is unseen so all of it is "new" via spillover; the point: no crash, no dupes
  assert.equal(new Set(q).size, 10);
});

test('buildQueue spillover: empty due bucket goes to new items first', () => {
  const spec = [];
  for (let i = 0; i < 12; i++) spec.push({ id: 'w' + i, tags: ['wk'] });
  for (let i = 0; i < 30; i++) spec.push({ id: 'n' + i, tags: ['nt'] });
  const gs = defaultGameState();
  for (let i = 0; i < 12; i++) gs.items['w' + i] = seenItem(NOW + 3 * 86400000);
  for (let i = 0; i < 6; i++) gs.attempts.push(att('w' + i, ['wk'], false, i + 1));
  const q = buildQueue({ game: simpleGame(spec), gameState: gs, now: NOW, length: 10, seed: 9 });
  assert.equal(q.filter((id) => id.startsWith('w')).length, 3, '30% weak');
  assert.equal(q.filter((id) => id.startsWith('n')).length, 7, '20% new + the empty 50% due share');
});

test('buildQueue spillover: no new items -> not-yet-due reviews, soonest due first', () => {
  const spec = Array.from({ length: 15 }, (_, i) => ({ id: 'r' + i, tags: ['t' + (i % 3)] }));
  const gs = defaultGameState();
  for (let i = 0; i < 15; i++) gs.items['r' + i] = seenItem(NOW + (15 - i) * 86400000); // r14 is soonest
  const q = buildQueue({ game: simpleGame(spec), gameState: gs, now: NOW, length: 10, seed: 2 });
  assert.deepEqual(new Set(q), new Set(Array.from({ length: 10 }, (_, i) => 'r' + (14 - i))));
});

test('buildQueue: short pool returns what exists, never duplicates; moduleId restricts; locked modules excluded', () => {
  const spec = [
    ...Array.from({ length: 5 }, (_, i) => ({ id: 'a' + i, tags: ['x'], moduleId: 'm1' })),
    ...Array.from({ length: 5 }, (_, i) => ({ id: 'b' + i, tags: ['x'], moduleId: 'm2' })),
  ];
  const game = simpleGame(spec);
  const gs = defaultGameState();
  const q = buildQueue({ game, gameState: gs, now: NOW, length: 20, seed: 1 });
  assert.deepEqual(new Set(q), new Set(['a0', 'a1', 'a2', 'a3', 'a4']), 'm2 is locked');
  const q2 = buildQueue({ game, gameState: gs, now: NOW, length: 20, seed: 1, moduleId: 'm2' });
  assert.deepEqual(new Set(q2), new Set(['b0', 'b1', 'b2', 'b3', 'b4']));
});

test('buildQueue: new items come from the current (first unlocked, non-mastered) module', () => {
  const spec = [
    ...Array.from({ length: 30 }, (_, i) => ({ id: 'a' + i, tags: ['x'], moduleId: 'm1' })),
    ...Array.from({ length: 30 }, (_, i) => ({ id: 'b' + i, tags: ['y'], moduleId: 'm2' })),
  ];
  const game = simpleGame(spec);
  const gs = defaultGameState();
  gs.modules.m1 = { status: 'mastered', updatedAt: 1 };
  gs.modules.m2 = { status: 'unlocked', updatedAt: 1 };
  // 5 seen+due items in m1 so the due share is partly filled
  for (let i = 0; i < 5; i++) gs.items['a' + i] = seenItem(NOW - 1000);
  const q = buildQueue({ game, gameState: gs, now: NOW, length: 10, seed: 5 });
  assert.equal(q.filter((id) => id.startsWith('a')).length, 5);
  assert.equal(q.filter((id) => id.startsWith('b')).length, 5, 'the remaining slots are new items from m2');
});

test('buildQueue: no more than 5 of the same primary tag in a row when alternatives exist', () => {
  const spec = [];
  for (let i = 0; i < 25; i++) spec.push({ id: 'f' + i, tags: ['fork'] });
  for (let i = 0; i < 25; i++) spec.push({ id: 'p' + i, tags: ['pin'] });
  for (let i = 0; i < 8; i++) spec.push({ id: 'e' + i, tags: ['pawnEndgame'], type: 'endgame' });
  const game = simpleGame(spec);
  const prim = new Map(game.drills.map((d) => [d.id, d.tags[0]]));
  for (let seed = 0; seed < 40; seed++) {
    const q = buildQueue({ game, gameState: defaultGameState(), now: NOW, length: 40, seed });
    assert.equal(q.length, 40);
    assert.equal(new Set(q).size, 40);
    let run = 1, max = 1;
    for (let i = 1; i < q.length; i++) { run = prim.get(q[i]) === prim.get(q[i - 1]) ? run + 1 : 1; max = Math.max(max, run); }
    assert.ok(max <= 5, `seed ${seed}: run of ${max}`);
  }
});

test('variety(): an over-long run is broken by the nearest different tag, preferring another drill type', () => {
  const D = (id, tag, type = 'tactic') => ({ id, tags: [tag], type });
  const input = [D('f1', 'fork'), D('f2', 'fork'), D('f3', 'fork'), D('f4', 'fork'), D('f5', 'fork'), D('f6', 'fork'), D('p1', 'pin'), D('e1', 'pawnEndgame', 'endgame'), D('f7', 'fork')];
  const out = variety(input).map((d) => d.id);
  assert.deepEqual(out.slice(0, 7), ['f1', 'f2', 'f3', 'f4', 'f5', 'e1', 'f6'], 'endgame item pulled forward past the nearer pin');
  // without another type available, the nearest different tag is used
  const out2 = variety([D('f1', 'fork'), D('f2', 'fork'), D('f3', 'fork'), D('f4', 'fork'), D('f5', 'fork'), D('f6', 'fork'), D('p1', 'pin')]).map((d) => d.id);
  assert.deepEqual(out2, ['f1', 'f2', 'f3', 'f4', 'f5', 'p1', 'f6']);
  // no alternative at all: left as is
  assert.equal(variety([D('a', 'x'), D('b', 'x'), D('c', 'x'), D('d', 'x'), D('e', 'x'), D('f', 'x'), D('g', 'x')]).length, 7);
});

// ---- stats ------------------------------------------------------------------------------------

test('tagAccuracy: each tag uses its last 50 attempts', () => {
  const atts = [];
  for (let i = 0; i < 60; i++) atts.push(att('d' + i, ['t'], i >= 10, i + 1)); // first 10 wrong, last 50 right
  atts.push(att('x', ['u'], false, 100));
  const acc = tagAccuracy(atts);
  assert.deepEqual(acc.t, { n: 50, correct: 50, acc: 1 });
  assert.deepEqual(acc.u, { n: 1, correct: 0, acc: 0 });
});

test('mostMissedTags matches a hand-computed attempts log', () => {
  // chronological log; (tags, result)
  const log = [
    [['fork'], 1], [['fork'], 0], [['pin'], 0], [['fork', 'pin'], 0], [['skewer'], 1], [['pin'], 1],
    [['fork'], 0], [['skewer'], 0], [['mateIn1'], 1], [['pin'], 0], [['fork'], 1], [['fork'], 1],
  ];
  const atts = log.map(([tags, ok], i) => att('d' + i, tags, !!ok, i + 1));
  // hand count over all 12 (window is 200):
  //  fork   attempts #1,2,4,7,11,12 -> 6 total, misses #2,4,7 = 3, acc 3/6 = 0.5
  //  pin    attempts #3,4,6,10      -> 4 total, misses #3,4,10 = 3, acc 1/4 = 0.25
  //  skewer attempts #5,8           -> 2 total, misses #8 = 1,   acc 0.5
  //  mateIn1: no misses -> omitted
  assert.deepEqual(mostMissedTags(atts, 10), [
    { tag: 'pin', misses: 3, acc: 0.25 }, // ties fork on misses, lower accuracy ranks first
    { tag: 'fork', misses: 3, acc: 0.5 },
    { tag: 'skewer', misses: 1, acc: 0.5 },
  ]);
  assert.deepEqual(mostMissedTags(atts, 1), [{ tag: 'pin', misses: 3, acc: 0.25 }]);
});

test('mostMissedTags only looks at the last 200 attempts', () => {
  const atts = [];
  for (let i = 0; i < 50; i++) atts.push(att('o' + i, ['old'], false, i + 1)); // 50 old misses, outside the window
  for (let i = 0; i < 200; i++) atts.push(att('n' + i, ['new'], i % 4 !== 0, 100 + i)); // 50 misses of 200
  assert.deepEqual(mostMissedTags(atts), [{ tag: 'new', misses: 50, acc: 0.75 }]);
});

function masteryGame(drills = 50) {
  return simpleGame(Array.from({ length: drills }, (_, i) => ({ id: 'd' + i, tags: ['x'] })));
}
function logFor(ids, pattern) { return ids.map((id, i) => att(id, ['x'], pattern(i), i + 1)); }

test('mastery: 85% over the last 40 attempts AND >= 40 distinct drills', () => {
  const game = masteryGame(50);
  const ids = Array.from({ length: 40 }, (_, i) => 'd' + i);
  let gs = defaultGameState();
  gs.attempts = logFor(ids, (i) => i % 40 >= 6); // 34/40 = 85% exactly
  let m = moduleMastery(game, gs, 'm1');
  assert.equal(m.mastered, true);
  assert.equal(m.distinct, 40);
  assert.equal(m.acc, 0.85);
  assert.equal(m.pct, 100);
  gs.attempts = logFor(ids, (i) => i >= 7); // 33/40 = 82.5%
  m = moduleMastery(game, gs, 'm1');
  assert.equal(m.mastered, false);
  assert.equal(m.pct, Math.round((0.825 / 0.85) * 100));
  gs.attempts = logFor(ids.slice(0, 39), () => true); // 100% but 39 distinct
  m = moduleMastery(game, gs, 'm1');
  assert.equal(m.mastered, false);
  assert.equal(m.pct, Math.round((39 / 40) * 100));
  // only the LAST 40 count for accuracy; distinct counts the module's whole log
  gs.attempts = logFor([...Array.from({ length: 10 }, (_, i) => 'd' + (40 + i)), ...ids], (i) => i >= 10); // 10 early misses, then 40 right
  m = moduleMastery(game, gs, 'm1');
  assert.equal(m.acc, 1);
  assert.equal(m.distinct, 50);
  assert.equal(m.mastered, true);
  // other modules' attempts are ignored
  gs.attempts = logFor(ids, () => true).map((a) => ({ ...a, moduleId: 'other' }));
  assert.equal(moduleMastery(game, gs, 'm1').distinct, 0);
});

test('unlocking: module 0 open, i+1 unlocks when i is mastered, manual unlock works', () => {
  const spec = [
    ...Array.from({ length: 45 }, (_, i) => ({ id: 'a' + i, tags: ['x'], moduleId: 'm1' })),
    ...Array.from({ length: 45 }, (_, i) => ({ id: 'b' + i, tags: ['x'], moduleId: 'm2' })),
    ...Array.from({ length: 45 }, (_, i) => ({ id: 'c' + i, tags: ['x'], moduleId: 'm3' })),
  ];
  const game = simpleGame(spec);
  const gs = defaultGameState();
  assert.equal(moduleStatus(game, gs, 'm1'), 'unlocked');
  assert.equal(moduleStatus(game, gs, 'm2'), 'locked');
  assert.deepEqual(updateUnlocks(game, gs, NOW), []);
  assert.equal(gs.modules.m1.status, 'unlocked');
  gs.attempts = Array.from({ length: 40 }, (_, i) => att('a' + i, ['x'], true, i + 1));
  assert.deepEqual(updateUnlocks(game, gs, NOW + 1), ['m2']);
  assert.equal(gs.modules.m1.status, 'mastered');
  assert.equal(gs.modules.m1.masteredAt, NOW + 1);
  assert.equal(gs.modules.m2.status, 'unlocked');
  assert.equal(gs.modules.m2.unlockedAt, NOW + 1);
  assert.equal(moduleStatus(game, gs, 'm3'), 'locked');
  unlockManually(gs, 'm3', NOW + 2);
  assert.equal(gs.modules.m3.status, 'unlocked');
  assert.equal(gs.modules.m3.manual, true);
  assert.deepEqual(updateUnlocks(game, gs, NOW + 3), []); // idempotent
});

test('dayStreak counts consecutive local days ending today or yesterday', () => {
  const S = (d) => ({ at: new Date(2026, 10, d, 9).getTime() });
  assert.equal(dayStreak([], NOW), 0);
  assert.equal(dayStreak([S(17), S(16), S(15), S(12)], NOW), 3);
  assert.equal(dayStreak([S(16), S(15)], NOW), 2, 'yesterday still counts');
  assert.equal(dayStreak([S(15)], NOW), 0, 'gap');
  assert.equal(dayStreak([S(17), S(17), S(17)], NOW), 1);
});

test('dueCount counts due reviews in the pool', () => {
  const game = simpleGame(Array.from({ length: 6 }, (_, i) => ({ id: 'd' + i, tags: ['x'] })));
  const gs = defaultGameState();
  gs.items.d0 = seenItem(NOW - 1); gs.items.d1 = seenItem(NOW - 5); gs.items.d2 = seenItem(NOW + 1000);
  assert.equal(dueCount(game, gs, NOW), 2);
});

// ---- placement / rush ----------------------------------------------------------------------------

test('placementQueue: 15 ascending puzzles spread 800..2000 from modules 1-2, preferring unseen', () => {
  // 2 modules x 150 puzzles, ratings 600..2400 (module 3 must be ignored)
  const spec = [];
  for (let i = 0; i < 300; i++) spec.push({ id: 'p' + i, tags: ['x'], moduleId: i % 2 ? 'm2' : 'm1', difficulty: 600 + i * 6 });
  spec.push({ id: 'far', tags: ['x'], moduleId: 'm3', difficulty: 1400 });
  const game = simpleGame(spec);
  const gs = defaultGameState();
  const q = placementQueue(game, gs);
  assert.ok(!q.includes('far'));
  assert.equal(q.length, 15);
  const byId = new Map(game.drills.map((d) => [d.id, d]));
  const ratings = q.map((id) => byId.get(id).difficulty);
  for (let i = 1; i < ratings.length; i++) assert.ok(ratings[i] >= ratings[i - 1]);
  q.forEach((id, i) => {
    const d = byId.get(id);
    assert.ok(['m1', 'm2'].includes(d.moduleId));
    assert.ok(Math.abs(d.difficulty - (800 + (i * 1200) / 14)) <= 40, `slot ${i} rating ${d.difficulty}`);
  });
  // mark the picks as seen: the next placement uses different puzzles
  for (const id of q) gs.items[id] = seenItem(NOW);
  const q2 = placementQueue(game, gs);
  assert.equal(q2.filter((id) => q.includes(id)).length, 0);
});

test('estimatePlacement: 800 + 1200*correct/15 to nearest 50; band +-300 clamped to [800, 2200]', () => {
  assert.deepEqual(estimatePlacement(Array(15).fill(false)), { estimate: 800, band: { min: 800, max: 1100 } });
  assert.deepEqual(estimatePlacement(Array(15).fill(true)), { estimate: 2000, band: { min: 1700, max: 2200 } });
  const seven = estimatePlacement([...Array(7).fill(true), ...Array(8).fill(false)]); // 800+560 = 1360 -> 1350
  assert.deepEqual(seven, { estimate: 1350, band: { min: 1050, max: 1650 } });
  assert.equal(estimatePlacement(Array(15).fill(0).map((_, i) => ({ correct: i < 10 }))).estimate, 1600);
});

test('rushQueue: in-band puzzles of unlocked modules, ascending by rating', () => {
  const game = makeGame({ perModule: 100 });
  const gs = defaultGameState();
  gs.settings.puzzleBand = { min: 1000, max: 1500 };
  const q = rushQueue(game, gs, 7);
  const byId = new Map(game.drills.map((d) => [d.id, d]));
  assert.ok(q.length > 20 && q.length <= SCHED.rush.queueLength);
  const r = q.map((id) => byId.get(id));
  for (const d of r) { assert.ok(d.difficulty >= 1000 && d.difficulty <= 1500); assert.equal(d.moduleId, 'm1'); }
  for (let i = 1; i < r.length; i++) assert.ok(r[i].difficulty >= r[i - 1].difficulty);
  assert.deepEqual(rushQueue(game, gs, 7), q, 'deterministic per seed');
});
