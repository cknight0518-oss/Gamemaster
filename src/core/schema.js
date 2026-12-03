// Record shape, defaults and migrate(). Schema 1 is described in BRIEF.md ("Logical record").
import { SCHED } from './constants.js';
import { clone, hash32, stableStringify } from './util.js';
import { normUserDrills } from './userdrills.js';

export const SCHEMA = 1;
export const DEFAULT_PROFILE = 'Chris';

export const defaultPrefs = () => ({
  theme: 'system', sound: true, calm: false, subtleTexture: false,
  fastMode: false, breakNudge: false, pieceSet: 'staunty', updatedAt: 0,
});

export const defaultSettings = () => ({
  puzzleBand: { ...SCHED.defaultBand },
  sessionLength: { ...SCHED.defaultLength },
  updatedAt: 0,
});

export const defaultPlacement = () => ({ done: false, estimate: null, at: 0, updatedAt: 0 });

export const defaultGameState = () => ({
  attempts: [], items: {}, modules: {}, settings: defaultSettings(),
  bests: {}, bestsAt: {}, bestsImp: {}, rush: { high: 0, at: 0 }, placement: defaultPlacement(), activeSession: null, activePlacement: null,
  concepts: {}, // { [conceptId]: { taughtAt, updatedAt } }, see concepts.js
  userDrills: {}, // optional (added after schema 1 shipped; absent in older saves): see userdrills.js
});

export const defaultProfile = () => ({ prefs: defaultPrefs(), sessions: [], games: {}, resetAt: 0 });

export const defaultRecord = () => ({
  schema: SCHEMA, activeProfile: DEFAULT_PROFILE, updatedAt: 0,
  profiles: { [DEFAULT_PROFILE]: defaultProfile() },
});

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const num = (x, d = 0) => (typeof x === 'number' && Number.isFinite(x) ? x : d);
const byAtThenId = (a, b) => (a.at - b.at) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

/** True if raw declares a schema newer than this code understands. */
export function isFutureSchema(raw) {
  return isObj(raw) && typeof raw.schema === 'number' && raw.schema > SCHEMA;
}

function normAttempt(a, i) {
  if (!isObj(a) || typeof a.drillId !== 'string') return null;
  const out = { ...a };
  // Legacy attempts had no ids: derive a stable one so re-importing the same file never duplicates.
  out.id = typeof a.id === 'string' && a.id ? a.id : 'L' + hash32(stableStringify(a) + '#' + i).toString(36);
  out.moduleId = typeof a.moduleId === 'string' ? a.moduleId : '';
  out.tags = Array.isArray(a.tags) ? a.tags.filter((t) => typeof t === 'string') : [];
  out.correct = !!a.correct;
  out.timeMs = num(a.timeMs);
  out.at = num(a.at);
  out.sessionId = typeof a.sessionId === 'string' ? a.sessionId : null;
  out.mode = typeof a.mode === 'string' ? a.mode : 'session';
  return out;
}

function normSession(s, i) {
  if (!isObj(s)) return null;
  const out = { ...s };
  out.id = typeof s.id === 'string' && s.id ? s.id : 'L' + hash32(stableStringify(s) + '#' + i).toString(36);
  out.at = num(s.at);
  out.game = typeof s.game === 'string' ? s.game : '';
  out.kind = typeof s.kind === 'string' ? s.kind : 'quick';
  out.served = num(s.served);
  out.correct = num(s.correct, Math.round(num(s.accuracy) * num(s.served)));
  out.accuracy = num(s.accuracy);
  out.bestStreak = num(s.bestStreak);
  out.durationMs = num(s.durationMs);
  out.missedTags = isObj(s.missedTags) ? s.missedTags : {};
  return out;
}

/** Dedupe by id (identical ids keep the later copy), sort ascending by at then id, keep the newest `cap`. */
function tidyList(list, norm, cap) {
  const byId = new Map();
  (Array.isArray(list) ? list : []).forEach((x, i) => {
    const n = norm(x, i);
    if (n) byId.set(n.id, n);
  });
  const arr = [...byId.values()].sort(byAtThenId);
  return arr.length > cap ? arr.slice(arr.length - cap) : arr;
}

function normItem(it) {
  if (!isObj(it)) return null;
  const out = {
    interval: num(it.interval), ease: num(it.ease, SCHED.startEase), due: num(it.due),
    seen: num(it.seen), updatedAt: num(it.updatedAt),
  };
  if (typeof it.imp === 'number') out.imp = it.imp; // import stamp, see storage.importJSON
  return out;
}

function normGame(g) {
  g = isObj(g) ? g : {};
  const out = defaultGameState();
  out.attempts = tidyList(g.attempts, normAttempt, SCHED.maxAttempts);
  if (isObj(g.items)) for (const [id, it] of Object.entries(g.items)) { const n = normItem(it); if (n) out.items[id] = n; }
  if (isObj(g.modules)) {
    for (const [id, m] of Object.entries(g.modules)) {
      if (!isObj(m)) continue;
      out.modules[id] = { ...m, status: ['locked', 'unlocked', 'mastered'].includes(m.status) ? m.status : 'locked',
        manual: !!m.manual, updatedAt: num(m.updatedAt) };
    }
  }
  if (isObj(g.settings)) {
    const s = g.settings, d = out.settings;
    // keep unknown keys (e.g. sessionLength.quickSet); only coerce the fields we know
    for (const [k, v] of Object.entries(s)) if (!(k in d)) d[k] = v;
    if (isObj(s.puzzleBand)) d.puzzleBand = { ...s.puzzleBand, min: num(s.puzzleBand.min, d.puzzleBand.min), max: num(s.puzzleBand.max, d.puzzleBand.max) };
    if (isObj(s.sessionLength)) d.sessionLength = { ...s.sessionLength, quick: num(s.sessionLength.quick, d.sessionLength.quick), learning: num(s.sessionLength.learning, d.sessionLength.learning) };
    d.updatedAt = num(s.updatedAt);
  }
  if (isObj(g.bests)) for (const [k, v] of Object.entries(g.bests)) if (typeof v === 'number') out.bests[k] = v;
  if (isObj(g.bestsAt)) for (const [k, v] of Object.entries(g.bestsAt)) if (typeof v === 'number') out.bestsAt[k] = v;
  if (isObj(g.bestsImp)) for (const [k, v] of Object.entries(g.bestsImp)) if (typeof v === 'number') out.bestsImp[k] = v;
  if (isObj(g.rush)) out.rush = { high: num(g.rush.high), at: num(g.rush.at) };
  if (isObj(g.placement)) out.placement = { ...defaultPlacement(), ...g.placement, updatedAt: num(g.placement.updatedAt, num(g.placement.at)) };
  // activeSession: null (never set), a live session object, or a tombstone {cleared:true, updatedAt}
  if (isObj(g.activeSession)) out.activeSession = { ...g.activeSession, updatedAt: num(g.activeSession.updatedAt) };
  if (isObj(g.activePlacement)) out.activePlacement = { ...g.activePlacement, updatedAt: num(g.activePlacement.updatedAt) };
  if (isObj(g.concepts)) {
    for (const [id, c] of Object.entries(g.concepts)) {
      if (!isObj(c)) continue;
      out.concepts[id] = { taughtAt: num(c.taughtAt), updatedAt: num(c.updatedAt, num(c.taughtAt)) };
      if (c.imp) out.concepts[id].imp = num(c.imp);
    }
  }
  out.userDrills = normUserDrills(g.userDrills);
  return out;
}

function normProfile(p) {
  p = isObj(p) ? p : {};
  const out = defaultProfile();
  out.resetAt = num(p.resetAt);
  if (isObj(p.prefs)) out.prefs = { ...defaultPrefs(), ...p.prefs, updatedAt: num(p.prefs.updatedAt) };
  out.sessions = tidyList(p.sessions, normSession, SCHED.maxSessions);
  if (isObj(p.games)) for (const [gid, g] of Object.entries(p.games)) out.games[gid] = normGame(g);
  return out;
}

/**
 * Accepts a record (object or JSON string) of schema 0 or 1 and returns a fresh, fully
 * defaulted schema-1 record. Never mutates its input. Throws TypeError for non-objects.
 * Schema 0 = legacy shape {profiles:{Chris:{games:{chess:{attempts,items}}}}} with no schema field.
 * A future schema loads best-effort; callers use isFutureSchema(raw) to decide not to write it back.
 */
export function migrate(raw) {
  if (raw === null || raw === undefined) return defaultRecord();
  if (typeof raw === 'string') raw = JSON.parse(raw);
  if (!isObj(raw)) throw new TypeError('Gamemaster record must be an object');
  raw = clone(raw);
  const out = { schema: SCHEMA, activeProfile: DEFAULT_PROFILE, updatedAt: num(raw.updatedAt), profiles: {} };
  if (isObj(raw.profiles)) for (const [name, p] of Object.entries(raw.profiles)) out.profiles[name] = normProfile(p);
  const names = Object.keys(out.profiles);
  if (!names.length) out.profiles[DEFAULT_PROFILE] = defaultProfile();
  out.activeProfile = typeof raw.activeProfile === 'string' && out.profiles[raw.activeProfile] ? raw.activeProfile
    : out.profiles[DEFAULT_PROFILE] ? DEFAULT_PROFILE : Object.keys(out.profiles)[0];
  return out;
}
