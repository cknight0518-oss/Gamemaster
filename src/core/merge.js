// merge(a, b): pure, deterministic, commutative. Never deletes anything either side knows about
// (except the documented caps: newest 5000 attempts / 300 sessions / 300 user drills, and user drills
// the user deleted: their tombstones win, see userdrills.js).
import { SCHED } from './constants.js';
import { migrate, defaultGameState, defaultProfile, defaultPrefs, defaultSettings, defaultPlacement } from './schema.js';
import { stableStringify } from './util.js';
import { mergeUserDrills } from './userdrills.js';

const cmp = (x, y) => (x < y ? -1 : x > y ? 1 : 0);

/** Whole-object last-writer-wins by updatedAt; ties broken by serialized text so the result is order-independent. */
function pickNewer(a, b) {
  if (a === undefined || a === null) return b === undefined ? null : b;
  if (b === undefined || b === null) return a;
  const ua = a.updatedAt || 0, ub = b.updatedAt || 0;
  if (ua !== ub) return ua > ub ? a : b;
  return stableStringify(a) >= stableStringify(b) ? a : b;
}

/** Carry the import stamp across a pick: the entry survives a reset if either copy was imported. */
const withImp = (w, a, b) => {
  const imp = Math.max((a && a.imp) || 0, (b && b.imp) || 0);
  return imp && w.imp !== imp ? { ...w, imp } : w;
};

function pickItem(a, b) {
  if (!a) return b;
  if (!b) return a;
  return withImp(pickItem0(a, b), a, b);
}
function pickItem0(a, b) {
  if ((a.updatedAt || 0) !== (b.updatedAt || 0)) return a.updatedAt > b.updatedAt ? a : b;
  if ((a.seen || 0) !== (b.seen || 0)) return a.seen > b.seen ? a : b;
  return stableStringify(a) >= stableStringify(b) ? a : b;
}

/** Union by id (same id on both sides: deterministic pick), ascending by at then id, newest `cap` kept. */
function unionById(a, b, cap) {
  const m = new Map();
  for (const x of a) m.set(x.id, x);
  for (const y of b) {
    const x = m.get(y.id);
    m.set(y.id, x === undefined || x === y ? y : withImp(stableStringify(x) >= stableStringify(y) ? x : y, x, y));
  }
  const arr = [...m.values()].sort((p, q) => (p.at - q.at) || cmp(p.id, q.id));
  return arr.length > cap ? arr.slice(arr.length - cap) : arr;
}

function mergeMapBy(a, b, pick) {
  const out = {};
  for (const k of Object.keys(a)) out[k] = a[k];
  for (const k of Object.keys(b)) out[k] = k in out ? pick(out[k], b[k]) : b[k];
  return out;
}

function mergeGame(a, b) {
  const out = defaultGameState();
  out.attempts = unionById(a.attempts, b.attempts, SCHED.maxAttempts);
  out.items = mergeMapBy(a.items, b.items, pickItem);
  out.modules = mergeMapBy(a.modules, b.modules, (x, y) => withImp(pickNewer(x, y), x, y));
  out.concepts = mergeMapBy(a.concepts, b.concepts, pickNewer);
  out.settings = pickNewer(a.settings, b.settings);
  out.placement = pickNewer(a.placement, b.placement);
  out.activeSession = pickNewer(a.activeSession, b.activeSession); // null when neither side ever set one
  out.activePlacement = pickNewer(a.activePlacement, b.activePlacement); // same rule, separate slot
  out.userDrills = mergeUserDrills(a.userDrills, b.userDrills); // union by id; a deletion tombstone always wins
  // best streaks: larger value wins and carries its own timestamp (tie: later timestamp)
  for (const k of new Set([...Object.keys(a.bests), ...Object.keys(b.bests)])) {
    const va = a.bests[k], vb = b.bests[k], ta = a.bestsAt[k] || 0, tb = b.bestsAt[k] || 0;
    const useA = vb === undefined || (va !== undefined && (va !== vb ? va > vb : ta >= tb));
    out.bests[k] = useA ? va : vb;
    out.bestsAt[k] = useA ? ta : tb;
    const imp = Math.max(a.bestsImp[k] || 0, b.bestsImp[k] || 0);
    if (imp) out.bestsImp[k] = imp;
  }
  const ra = a.rush, rb = b.rush;
  out.rush = ra.high !== rb.high ? (ra.high > rb.high ? ra : rb) : (ra.at >= rb.at ? ra : rb);
  return out;
}

function mergeProfile(a, b) {
  // apply the newer reset marker to BOTH sides before combining (so e.g. an old best streak can't win by max)
  const r = Math.max(a.resetAt || 0, b.resetAt || 0);
  applyReset(a, r); applyReset(b, r);
  const out = defaultProfile();
  out.prefs = pickNewer(a.prefs, b.prefs) || defaultPrefs();
  out.sessions = unionById(a.sessions, b.sessions, SCHED.maxSessions);
  out.games = mergeMapBy(a.games, b.games, mergeGame);
  out.resetAt = r;
  return out;
}

/**
 * A profile reset leaves a marker (resetAt). Anything older than it is dropped after combining, so a
 * device that still holds pre-reset data cannot bring it back. Deterministic, so merge stays commutative.
 */
function applyReset(p, r) {
  if (!r) return p; // (inputs are private normalised copies, so mutating them is fine)
  // an entry survives if its own time, or the time it was deliberately imported, is at/after the marker
  const live = (own, x) => Math.max(own || 0, x.imp || 0) >= r;
  p.sessions = p.sessions.filter((s) => live(s.at, s));
  if ((p.prefs.updatedAt || 0) < r) p.prefs = defaultPrefs();
  for (const g of Object.values(p.games)) {
    g.attempts = g.attempts.filter((x) => live(x.at, x));
    for (const [k, v] of Object.entries(g.items)) if (!live(v.updatedAt, v)) delete g.items[k];
    for (const [k, v] of Object.entries(g.modules)) if (!live(v.updatedAt, v)) delete g.modules[k];
    for (const [k, v] of Object.entries(g.concepts)) if ((v.updatedAt || 0) < r) delete g.concepts[k];
    if ((g.settings.updatedAt || 0) < r) g.settings = defaultSettings();
    if ((g.placement.updatedAt || 0) < r) g.placement = defaultPlacement();
    if (g.activeSession && (g.activeSession.updatedAt || 0) < r) g.activeSession = null;
    if (g.activePlacement && (g.activePlacement.updatedAt || 0) < r) g.activePlacement = null;
    for (const k of Object.keys(g.bests)) if (Math.max(g.bestsAt[k] || 0, g.bestsImp[k] || 0) < r) { delete g.bests[k]; delete g.bestsAt[k]; delete g.bestsImp[k]; }
    if ((g.rush.at || 0) < r) g.rush = { high: 0, at: 0 };
  }
  return p;
}

/**
 * Merge two records (any supported schema; inputs are normalised copies and never mutated).
 * Commutative: merge(a,b) deep-equals merge(b,a), including array order.
 */
export function merge(a, b) {
  const ra = migrate(a), rb = migrate(b);
  const out = { schema: ra.schema, activeProfile: '', updatedAt: Math.max(ra.updatedAt, rb.updatedAt), profiles: {} };
  out.profiles = mergeMapBy(ra.profiles, rb.profiles, mergeProfile);
  // activeProfile is a local choice; for purity take the one from the record with the larger updatedAt.
  out.activeProfile = ra.updatedAt !== rb.updatedAt
    ? (ra.updatedAt > rb.updatedAt ? ra.activeProfile : rb.activeProfile)
    : (ra.activeProfile >= rb.activeProfile ? ra.activeProfile : rb.activeProfile);
  if (!out.profiles[out.activeProfile]) out.activeProfile = Object.keys(out.profiles).sort()[0];
  return out;
}
