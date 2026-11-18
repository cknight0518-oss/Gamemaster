// User-made drills (game-agnostic): drills the user created, e.g. from mistakes in their own games.
// They live in the saved record at profiles[name].games[gameId].userDrills, keyed by drill id:
//   live:      {id, moduleId, type, tags, difficulty, payload, at, updatedAt}   (a normal drill + creation time)
//   tombstone: {deleted: true, updatedAt}                                        (left behind by a delete)
// Merge: union by id. A tombstone always beats a live copy (ids are random and never reused, so a deleted drill
// can never come back from a device that still holds it). Two live copies: newer updatedAt wins.
// Caps (SCHED.userDrills): at most `max` live drills (oldest by `at` dropped on merge) and `maxTombstones`
// tombstones (oldest deletions dropped). The shell refuses to create a drill at the cap, so merge only trims
// when two devices both created drills near the cap.
// The game sees the live drills through game.setUserDrills(list) (see syncUserDrills).
import { SCHED } from './constants.js';
import { nextMidnight } from './scheduler.js';
import { stableStringify, randomId } from './util.js';

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);

/** Normalise one stored entry; null drops it. */
export function normUserDrill(id, d) {
  if (typeof id !== 'string' || !id || !isObj(d)) return null;
  const updatedAt = num(d.updatedAt);
  if (d.deleted) {
    const t = { deleted: true, updatedAt };
    if (typeof d.imp === 'number') t.imp = d.imp;
    return t;
  }
  if (typeof d.type !== 'string' || typeof d.moduleId !== 'string' || !isObj(d.payload)) return null;
  return {
    ...d, id, tags: Array.isArray(d.tags) ? d.tags.filter((t) => typeof t === 'string') : [],
    difficulty: typeof d.difficulty === 'number' ? d.difficulty : null, at: num(d.at, updatedAt), updatedAt,
  };
}

/** Keep the newest SCHED.userDrills.max live drills and maxTombstones tombstones. Deterministic. */
export function capUserDrills(map) {
  const C = SCHED.userDrills;
  const live = [], dead = [];
  for (const [k, v] of Object.entries(map)) (v.deleted ? dead : live).push([k, v]);
  if (live.length <= C.max && dead.length <= C.maxTombstones) return map;
  live.sort((a, b) => (b[1].at - a[1].at) || cmp(a[0], b[0]));
  dead.sort((a, b) => (b[1].updatedAt - a[1].updatedAt) || cmp(a[0], b[0]));
  const out = {};
  for (const [k, v] of live.slice(0, C.max)) out[k] = v;
  for (const [k, v] of dead.slice(0, C.maxTombstones)) out[k] = v;
  return out;
}

/** Normalise the whole map (missing or malformed: empty). */
export function normUserDrills(raw) {
  const out = {};
  if (isObj(raw)) for (const [id, d] of Object.entries(raw)) { const n = normUserDrill(id, d); if (n) out[id] = n; }
  return capUserDrills(out);
}

/** Same id on both sides: a tombstone wins; otherwise newer updatedAt, ties by serialized text (commutative). */
export function pickUserDrill(a, b) {
  if (!a) return b;
  if (!b) return a;
  if (a.deleted || b.deleted) {
    if (a.deleted && b.deleted) return (a.updatedAt !== b.updatedAt ? a.updatedAt > b.updatedAt : stableStringify(a) >= stableStringify(b)) ? a : b;
    return a.deleted ? a : b;
  }
  const w = a.updatedAt !== b.updatedAt ? (a.updatedAt > b.updatedAt ? a : b) : (stableStringify(a) >= stableStringify(b) ? a : b);
  const imp = Math.max(a.imp || 0, b.imp || 0);
  return imp && w.imp !== imp ? { ...w, imp } : w;
}

export function mergeUserDrills(a, b) {
  const out = {};
  for (const k of Object.keys(a || {})) out[k] = a[k];
  for (const k of Object.keys(b || {})) out[k] = k in out ? pickUserDrill(out[k], b[k]) : b[k];
  return capUserDrills(out);
}

/** Live drills of a game state, oldest first (by creation time, then id). */
export function liveUserDrills(gs) {
  const m = (gs && gs.userDrills) || {};
  return Object.values(m).filter((d) => d && !d.deleted).sort((a, b) => (a.at - b.at) || cmp(a.id, b.id));
}

/**
 * Add a drill (mutates gs; call inside store.update). The drill gets a fresh id unless it has one, and an item
 * state that makes it due at the next local midnight: the mistake in the game counts as a first, missed encounter.
 * Returns {ok:true, id} or {ok:false, reason:'cap'|'invalid', error}.
 */
export function addUserDrill(gs, drill, now) {
  if (!isObj(drill) || typeof drill.type !== 'string' || typeof drill.moduleId !== 'string' || !isObj(drill.payload)) {
    return { ok: false, reason: 'invalid', error: 'That drill is incomplete.' };
  }
  gs.userDrills = gs.userDrills || {};
  const n = liveUserDrills(gs).length;
  if (n >= SCHED.userDrills.max) {
    return { ok: false, reason: 'cap', error: `You already have ${SCHED.userDrills.max} drills of your own. Delete some before adding more.` };
  }
  let id = typeof drill.id === 'string' && drill.id ? drill.id : 'u:' + randomId();
  while (gs.userDrills[id]) id = 'u:' + randomId();
  gs.userDrills[id] = { ...drill, id, tags: (drill.tags || []).slice(), difficulty: drill.difficulty ?? null, at: now, updatedAt: now };
  gs.items = gs.items || {};
  gs.items[id] = firstItem(now);
  return { ok: true, id };
}

/** Item state for a newly made drill: due at the next local midnight, the game mistake counted as one missed try. */
const firstItem = (now) => ({ interval: 0, ease: SCHED.startEase, due: nextMidnight(now, 1), seen: 1, updatedAt: now });

/**
 * A profile reset clears progress, not the drills the user made. Carry the user drills (live ones and tombstones)
 * from the old game state into the fresh one, and schedule each live drill again as if just made, so it comes back
 * in mixed sessions. Mutates and returns `fresh`.
 */
export function carryUserDrills(old, fresh, now) {
  const m = (old && old.userDrills) || {};
  if (!Object.keys(m).length) return fresh;
  fresh.userDrills = { ...m };
  fresh.items = fresh.items || {};
  for (const [id, d] of Object.entries(m)) if (!d.deleted) fresh.items[id] = firstItem(now);
  return fresh;
}

/** Delete a drill: leaves a tombstone so no other device can bring it back. Its attempts stay in the log. */
export function deleteUserDrill(gs, id, now) {
  const m = gs.userDrills || (gs.userDrills = {});
  if (!m[id] || m[id].deleted) return false;
  m[id] = { deleted: true, updatedAt: now };
  gs.userDrills = capUserDrills(m);
  return true;
}

/** Hand the live drills to the game (games without setUserDrills ignore them). Returns true if the game took them. */
export function syncUserDrills(game, gs) {
  if (!game || typeof game.setUserDrills !== 'function') return false;
  game.setUserDrills(liveUserDrills(gs));
  return true;
}
