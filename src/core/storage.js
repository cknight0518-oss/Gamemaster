// Store: logical record + localStorage mirror + sharded account sync. No DOM.
//
// Account layout (per BRIEF.md), under data/users/<uid>/:
//   gm-meta                              {schema, profiles:{pkey:{name, games:[ids]}}, updatedAt}
//   gm-<pkey>-_profile-core              {schema, prefs, sessions}              (profile-level data)
//   gm-<pkey>-<game>-core                {schema, modules, settings, bests, rush, placement, activeSession}
//   gm-<pkey>-<game>-items-<0..3>        {schema, items}      hash(drillId) % 4
//   gm-<pkey>-<game>-att-<0..7>          {schema, attempts}   hash(attemptId) % 8
//   gm-<pkey>-<game>-udrills-<0..3>      {schema, userDrills} hash(drillId) % 4   (drills the user made; see userdrills.js)
//
// Safety rules implemented here:
//  * account writes only start after an account read SUCCEEDED this visit (acct.ok); any account
//    failure (read, write, timeout) turns writes off until a later read succeeds;
//  * every write is read-merge-write for its shard when the server copy changed behind our back;
//  * one write at a time per doc (promise chain), only shards whose serialization changed;
//  * merge, never replace (the only "replace" is an explicit profile reset).
import { merge } from './merge.js';
import { getGames } from './registry.js';
import {
  SCHEMA, defaultGameState, defaultPlacement, defaultPrefs, defaultProfile, defaultRecord, defaultSettings,
  isFutureSchema, migrate,
} from './schema.js';
import { hash32, stableStringify, withTimeout } from './util.js';
import { carryUserDrills } from './userdrills.js';

const LS_KEY = 'gamemaster.v1';
const LS_PENDING = 'gamemaster.v1.pendingReset';
const ITEM_SHARDS = 4, ATT_SHARDS = 8, UDRILL_SHARDS = 4;
const PROFILE_DOC_GAME = '_profile';
const META_ID = 'gm-meta';

const pkeyOf = (name) => String(name).toLowerCase().replace(/[^a-z0-9]/g, '_');
const gameKey = (gid) => String(gid).replace(/[^A-Za-z0-9_]/g, '_');
const uidKey = (uid) => String(uid).replace(/[^A-Za-z0-9_\-.~:@+]/g, '_');
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// ---- shards ---------------------------------------------------------------------------------

function coreData(g) {
  return { schema: SCHEMA, modules: g.modules, settings: g.settings, bests: g.bests, bestsAt: g.bestsAt, bestsImp: g.bestsImp, concepts: g.concepts, rush: g.rush, placement: g.placement, activeSession: g.activeSession, activePlacement: g.activePlacement };
}

/** What an absent/empty doc of a given kind looks like; a missing server doc is treated as equal to this. */
function emptyData(kind) {
  switch (kind) {
    case 'meta': return { schema: SCHEMA, profiles: {}, updatedAt: 0 };
    case 'pcore': return { schema: SCHEMA, prefs: defaultPrefs(), sessions: [], resetAt: 0 };
    case 'core': return coreData(defaultGameState());
    case 'items': return { schema: SCHEMA, items: {} };
    case 'udrills': return { schema: SCHEMA, userDrills: {} };
    default: return { schema: SCHEMA, attempts: [] };
  }
}
const emptySerCache = {};
const emptySer = (kind) => (emptySerCache[kind] ||= stableStringify(emptyData(kind)));

/** Split a record into account documents: Map(docId -> {info, data, ser}). */
function computeShards(rec, knownDocs) {
  const out = new Map();
  const add = (id, info, data) => out.set(id, { id, info, data, ser: stableStringify(data) });
  const metaProfiles = {};
  for (const [name, p] of Object.entries(rec.profiles)) {
    const pk = pkeyOf(name);
    // list every game we have ever seen for this profile (including ones only the account knew about)
    const games = new Set(Object.keys(p.games));
    for (const info of knownDocs.values()) if (info.pk === pk && info.gid !== undefined) games.add(info.gid);
    metaProfiles[pk] = { name, games: [...games].sort(), resetAt: p.resetAt || 0 };
    add(`gm-${pk}-${PROFILE_DOC_GAME}-core`, { kind: 'pcore', name, pk }, { schema: SCHEMA, prefs: p.prefs, sessions: p.sessions, resetAt: p.resetAt || 0 });
    for (const [gid, g] of Object.entries(p.games)) {
      const base = `gm-${pk}-${gameKey(gid)}`;
      add(`${base}-core`, { kind: 'core', name, pk, gid }, coreData(g));
      const items = Array.from({ length: ITEM_SHARDS }, () => ({}));
      for (const [id, it] of Object.entries(g.items)) items[hash32(id) % ITEM_SHARDS][id] = it;
      items.forEach((m, i) => add(`${base}-items-${i}`, { kind: 'items', name, pk, gid }, { schema: SCHEMA, items: m }));
      const atts = Array.from({ length: ATT_SHARDS }, () => []);
      for (const a of g.attempts) atts[hash32(a.id) % ATT_SHARDS].push(a);
      atts.forEach((l, i) => add(`${base}-att-${i}`, { kind: 'att', name, pk, gid }, { schema: SCHEMA, attempts: l }));
      const uds = Array.from({ length: UDRILL_SHARDS }, () => ({}));
      for (const [id, d] of Object.entries(g.userDrills || {})) uds[hash32(id) % UDRILL_SHARDS][id] = d;
      uds.forEach((m, i) => add(`${base}-udrills-${i}`, { kind: 'udrills', name, pk, gid }, { schema: SCHEMA, userDrills: m }));
    }
  }
  add(META_ID, { kind: 'meta' }, { schema: SCHEMA, profiles: metaProfiles, updatedAt: rec.updatedAt });
  return out;
}

/** Fold one document's content into a raw (not yet migrated) profile object. */
function applyDoc(prof, info, data) {
  switch (info.kind) {
    case 'pcore':
      if (isObj(data.prefs)) prof.prefs = data.prefs;
      if (Array.isArray(data.sessions)) prof.sessions = data.sessions;
      if (typeof data.resetAt === 'number') prof.resetAt = Math.max(prof.resetAt || 0, data.resetAt);
      break;
    case 'core': {
      const g = (prof.games[info.gid] ||= { attempts: [], items: {} });
      for (const k of ['modules', 'settings', 'bests', 'bestsAt', 'bestsImp', 'concepts', 'rush', 'placement', 'activeSession', 'activePlacement']) if (data[k] !== undefined) g[k] = data[k];
      break;
    }
    case 'items': {
      const g = (prof.games[info.gid] ||= { attempts: [], items: {} });
      if (isObj(data.items)) Object.assign(g.items, data.items);
      break;
    }
    case 'att': {
      const g = (prof.games[info.gid] ||= { attempts: [], items: {} });
      if (Array.isArray(data.attempts)) g.attempts = g.attempts.concat(data.attempts);
      break;
    }
    case 'udrills': {
      const g = (prof.games[info.gid] ||= { attempts: [], items: {} });
      if (isObj(data.userDrills)) g.userDrills = Object.assign(g.userDrills || {}, data.userDrills);
      break;
    }
    default:
  }
}

// ---- the store -------------------------------------------------------------------------------

export function createStore(opts = {}) {
  const {
    claudeUse = null, storage = null, now = Date.now,
    accountTimeoutMs = 10000, debounceMs = 1500, retryMs = 60000,
  } = opts;

  let record = defaultRecord();
  let version = 0; // bumped on every record change; invalidates the shard cache
  let status = 'local';
  let localBlocked = false; // local copy came from a newer schema: never overwrite it
  let localError = false;
  const changeCbs = new Set(), statusCbs = new Set();

  const acct = { ns: null, ok: false, blocked: false, connecting: null };
  const lastSer = new Map(); // docId -> serialization last known to be on the server
  const knownDocs = new Map(); // docId -> info (so reset can empty docs this device no longer has in memory)
  const chains = new Map(); // docId -> tail of the per-doc write chain
  const queued = new Set(); // docIds with a not-yet-started write task
  let shardCache = null;
  let saveTimer = null, retryTimer = null, dirty = false;

  // ---- plumbing
  const docPath = (id) => `data/users/${uidKey(acct.ns.uid)}/${id}`;
  const knownSer = (id, kind) => (lastSer.has(id) ? lastSer.get(id) : emptySer(kind));

  function shards() {
    if (!shardCache || shardCache.v !== version) {
      shardCache = { v: version, map: computeShards(record, knownDocs) };
      for (const [id, sh] of shardCache.map) knownDocs.set(id, sh.info);
    }
    return shardCache.map;
  }

  function notify() { for (const cb of [...changeCbs]) { try { cb(record); } catch { /* UI errors must not break storage */ } } }
  function setStatus(s) {
    if (s === status) return;
    status = s;
    for (const cb of [...statusCbs]) { try { cb(s); } catch { /* ignore */ } }
  }
  function changed() { version++; dirty = true; scheduleSave(); notify(); }
  function scheduleSave() {
    if (saveTimer) return; // trailing debounce with bounded latency: first change starts the clock
    saveTimer = setTimeout(() => { saveTimer = null; if (dirty) saveNow(); }, debounceMs);
  }

  function loadPending() {
    try { const a = JSON.parse(storage.getItem(LS_PENDING) || '[]'); return Array.isArray(a) ? a : []; } catch { return []; }
  }
  function savePending(list) { try { storage.setItem(LS_PENDING, JSON.stringify(list)); } catch { /* ignore */ } }

  function saveLocal() {
    if (!storage || localBlocked) return;
    try { storage.setItem(LS_KEY, JSON.stringify(record)); localError = false; } catch { localError = true; }
  }

  // ---- record access
  function profile() {
    if (!record.profiles[record.activeProfile]) record.profiles[record.activeProfile] = defaultProfile();
    return record.profiles[record.activeProfile];
  }
  function gameState(gameId) {
    const p = profile();
    return (p.games[gameId] ||= defaultGameState());
  }

  /** Small mutable objects whose updatedAt we maintain automatically (items are stamped by applyResult). */
  function smallObjects(rec) {
    const out = new Map();
    for (const [name, p] of Object.entries(rec.profiles)) {
      out.set(`${name}\u0000prefs`, p.prefs);
      for (const [gid, g] of Object.entries(p.games)) {
        out.set(`${name}\u0000${gid}\u0000settings`, g.settings);
        out.set(`${name}\u0000${gid}\u0000placement`, g.placement);
        out.set(`${name}\u0000${gid}\u0000activeSession`, g.activeSession);
        out.set(`${name}\u0000${gid}\u0000activePlacement`, g.activePlacement);
        for (const [mid, m] of Object.entries(g.modules)) out.set(`${name}\u0000${gid}\u0000m\u0000${mid}`, m);
      }
    }
    return out;
  }
  const body = (o) => { if (!o) return 'null'; const { updatedAt, ...rest } = o; void updatedAt; return stableStringify(rest); };

  function update(fn) {
    const before = new Map();
    for (const [k, o] of smallObjects(record)) before.set(k, body(o));
    fn(record);
    const t = now();
    // stamp updatedAt on anything that changed; turn "activeSession = null" into a tombstone so merges respect it
    for (const [name, p] of Object.entries(record.profiles)) {
      const check = (key, o, set, def) => {
        // objects created inside fn (e.g. a game state first touched there) are compared with their defaults
        const prev = before.has(key) ? before.get(key) : def ? body(def()) : undefined;
        if (prev === undefined ? o != null : body(o) !== prev) {
          if (o) o.updatedAt = t;
          else if (set) set({ cleared: true, updatedAt: t });
        }
      };
      check(`${name}\u0000prefs`, p.prefs, null, defaultPrefs);
      for (const [gid, g] of Object.entries(p.games)) {
        check(`${name}\u0000${gid}\u0000settings`, g.settings, null, defaultSettings);
        check(`${name}\u0000${gid}\u0000placement`, g.placement, null, defaultPlacement);
        check(`${name}\u0000${gid}\u0000activeSession`, g.activeSession, (v) => { g.activeSession = v; }, () => null);
        check(`${name}\u0000${gid}\u0000activePlacement`, g.activePlacement, (v) => { g.activePlacement = v; }, () => null);
        for (const [mid, m] of Object.entries(g.modules)) check(`${name}\u0000${gid}\u0000m\u0000${mid}`, m);
      }
    }
    changed();
    return record;
  }

  // ---- local load
  function loadLocal() {
    let raw = null;
    try { raw = storage ? storage.getItem(LS_KEY) : null; } catch { raw = null; }
    if (!raw) { record = defaultRecord(); version++; return record; }
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch {
      try { storage.setItem(LS_KEY + '.corrupt', raw); } catch { /* ignore */ }
    }
    if (parsed && typeof parsed === 'object') {
      localBlocked = isFutureSchema(parsed);
      if (!parsed.schema || parsed.schema < SCHEMA) {
        // keep the pre-migration save around once, in case migration ever turns out to be wrong
        try { if (!storage.getItem(LS_KEY + '.schema0')) storage.setItem(LS_KEY + '.schema0', raw); } catch { /* ignore */ }
      }
      try { record = migrate(parsed); } catch { record = defaultRecord(); }
    } else record = defaultRecord();
    version++;
    return record;
  }

  // ---- account: failure handling, writes
  function failAccount() {
    acct.ok = false;
    setStatus('offline');
    scheduleRetry();
  }
  function scheduleRetry() {
    if (retryTimer || typeof claudeUse !== 'function') return;
    retryTimer = setTimeout(() => { retryTimer = null; if (!acct.ok) connectAccount(); }, retryMs);
    if (retryTimer && retryTimer.unref) retryTimer.unref();
  }

  function enqueue(id, fn) {
    const prev = chains.get(id) || Promise.resolve();
    const p = prev.then(fn).catch(() => {});
    chains.set(id, p);
    return p;
  }

  /** Fold a server document into the in-memory record (never deletes anything local). */
  function mergeDoc(info, data) {
    const raw = { schema: SCHEMA, updatedAt: 0, activeProfile: record.activeProfile, profiles: { [info.name]: { sessions: [], games: {} } } };
    applyDoc(raw.profiles[info.name], info, data);
    const active = record.activeProfile;
    record = merge(record, migrate(raw));
    record.activeProfile = record.profiles[active] ? active : record.activeProfile;
    changed();
  }

  async function writeDoc(id) {
    if (!acct.ok || acct.blocked) return;
    let sh = shards().get(id);
    if (!sh || sh.ser === knownSer(id, sh.info.kind)) return;
    const kind = sh.info.kind;
    const ref = acct.ns.db.doc(docPath(id));
    try {
      // read-before-write: if another device changed this doc since we last saw it, merge it in first
      const snap = await withTimeout(ref.get(), accountTimeoutMs);
      const remote = snap && snap.exists ? snap.data() : null;
      if (remote && remote.schema > SCHEMA) { acct.blocked = true; return; }
      const remoteSer = remote ? stableStringify(remote) : emptySer(kind);
      if (remoteSer !== knownSer(id, kind) && remote && kind !== 'meta') {
        lastSer.set(id, remoteSer);
        mergeDoc(sh.info, remote);
        sh = shards().get(id);
      } else if (remoteSer !== knownSer(id, kind) && remote && kind === 'meta') {
        lastSer.set(id, remoteSer);
        mergeMeta(remote);
        sh = shards().get(id);
      }
      lastSer.set(id, remoteSer);
      if (!sh || sh.ser === remoteSer) return;
      await withTimeout(ref.set(JSON.parse(sh.ser)), accountTimeoutMs);
      lastSer.set(id, sh.ser);
    } catch {
      failAccount();
    }
  }

  function pump() {
    if (!acct.ok || acct.blocked || !acct.ns) return Promise.resolve();
    const tasks = [];
    for (const [id, sh] of shards()) {
      if (sh.ser === knownSer(id, sh.info.kind)) continue;
      if (queued.has(id)) { tasks.push(chains.get(id)); continue; }
      queued.add(id);
      tasks.push(enqueue(id, () => { queued.delete(id); return writeDoc(id); }));
    }
    return Promise.all(tasks).then(() => {});
  }

  function saveNow() {
    if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; }
    dirty = false;
    saveLocal();
    return pump();
  }
  function flush() { return dirty || saveTimer ? saveNow() : Promise.all([...chains.values()]).then(() => {}); }

  // ---- account: connect (read + merge + write)
  function mergeMeta(meta) {
    // profile names listed by another device: make sure they exist locally
    for (const [pk, v] of Object.entries(meta.profiles || {})) {
      const known = Object.keys(record.profiles).some((n) => pkeyOf(n) === pk);
      if (!known && v && typeof v.name === 'string' && v.name) { record.profiles[v.name] = defaultProfile(); }
    }
    record.updatedAt = Math.max(record.updatedAt, meta.updatedAt || 0);
    // a reset done on another device: fold its marker in through merge so older data is dropped
    const resets = {};
    for (const [pk, v] of Object.entries(meta.profiles || {})) {
      const name = Object.keys(record.profiles).find((n) => pkeyOf(n) === pk);
      if (name && v && v.resetAt > (record.profiles[name].resetAt || 0)) resets[name] = { resetAt: v.resetAt };
    }
    if (Object.keys(resets).length) {
      const active = record.activeProfile;
      record = merge(record, { schema: SCHEMA, profiles: resets });
      record.activeProfile = record.profiles[active] ? active : record.activeProfile;
    }
    changed();
  }

  async function readAccount() {
    // Every await is timed out on its own (spec: per ref.get), and the shards are read in parallel.
    const T = (p, what) => withTimeout(p, accountTimeoutMs, 'account ' + what + ' timed out');
    const db = await T(claudeUse('db'), 'db');
    if (!db) return null;
    const user = await T(claudeUse('user'), 'user');
    if (!user) return null;
    const uid = await T(user.id(), 'uid');
    if (!uid) return null;
    const get = async (id) => {
      const snap = await T(db.doc(`data/users/${uidKey(uid)}/${id}`).get(), 'read');
      return snap && snap.exists ? snap.data() : null;
    };
    // which profiles and games to look for: what we have locally and what is registered ...
    const profs = new Map(); // pk -> {name, games:Set, resetAt}
    const addProf = (pk, name, games, resetAt) => {
      const e = profs.get(pk) || { name, games: new Set(), resetAt: 0 };
      e.resetAt = Math.max(e.resetAt, resetAt || 0);
      for (const g of games || []) e.games.add(g);
      profs.set(pk, e);
    };
    for (const [name, p] of Object.entries(record.profiles)) addProf(pkeyOf(name), name, Object.keys(p.games));
    for (const e of profs.values()) for (const g of getGames()) e.games.add(g.id);
    const infosFor = (list) => {
      const out = [];
      for (const [pk, e] of list) {
        out.push({ id: `gm-${pk}-${PROFILE_DOC_GAME}-core`, kind: 'pcore', name: e.name, pk });
        for (const gid of e.games) {
          const base = `gm-${pk}-${gameKey(gid)}`;
          out.push({ id: `${base}-core`, kind: 'core', name: e.name, pk, gid });
          for (let i = 0; i < ITEM_SHARDS; i++) out.push({ id: `${base}-items-${i}`, kind: 'items', name: e.name, pk, gid });
          for (let i = 0; i < ATT_SHARDS; i++) out.push({ id: `${base}-att-${i}`, kind: 'att', name: e.name, pk, gid });
          for (let i = 0; i < UDRILL_SHARDS; i++) out.push({ id: `${base}-udrills-${i}`, kind: 'udrills', name: e.name, pk, gid });
        }
      }
      return out;
    };
    // round 1: meta and every shard we can guess, all in parallel
    const docs = new Map();
    let infos = infosFor(profs);
    const [meta] = await Promise.all([
      get(META_ID),
      ...infos.map(async (info) => { docs.set(info.id, await get(info.id)); }),
    ]);
    // round 2 (only when the account lists profiles/games we did not guess): fetch just the extras
    const before = new Set(infos.map((i) => i.id));
    const extra = new Map();
    if (meta && isObj(meta.profiles)) {
      for (const [pk, v] of Object.entries(meta.profiles)) {
        if (!isObj(v)) continue;
        const e = profs.get(pk) || { name: v.name || pk, games: new Set(), resetAt: 0 };
        e.resetAt = Math.max(e.resetAt, v.resetAt || 0);
        for (const g of v.games || []) e.games.add(g);
        profs.set(pk, e);
      }
    }
    infos = infosFor(profs);
    for (const info of infos) if (!before.has(info.id)) extra.set(info.id, info);
    await Promise.all([...extra.values()].map(async (info) => { docs.set(info.id, await get(info.id)); }));
    // local names win when two names share a pkey
    for (const name of Object.keys(record.profiles)) profs.get(pkeyOf(name)).name = name;
    for (const info of infos) info.name = profs.get(info.pk).name;
    return { db, uid, meta, profs, infos, docs };
  }

  async function connectAccountInner() {
    if (typeof claudeUse !== 'function') { setStatus('local'); return; }
    if (!acct.ok) setStatus('connecting');
    let res;
    try {
      res = await readAccount(); // each step has its own timeout
    } catch {
      failAccount();
      return;
    }
    if (!res) { acct.ok = false; setStatus('local'); scheduleRetry(); return; } // db/user/uid unavailable: local only, retry later
    try {
      const { meta, profs, infos, docs } = res;
      const future = [meta, ...docs.values()].some((d) => d && d.schema > SCHEMA);
      const raw = { schema: SCHEMA, updatedAt: (meta && meta.updatedAt) || 0, activeProfile: record.activeProfile, profiles: {} };
      for (const e of profs.values()) raw.profiles[e.name] = { sessions: [], games: {}, resetAt: e.resetAt };
      for (const info of infos) {
        const data = docs.get(info.id);
        if (data) applyDoc(raw.profiles[info.name], info, data);
      }
      const remote = migrate(raw);
      // a reset that never reached the account must not be undone by what the account still holds
      const pending = loadPending().filter((n) => record.profiles[n]);
      for (const n of pending) remote.profiles[n] = defaultProfile();
      const active = record.activeProfile;
      record = merge(record, remote);
      record.activeProfile = record.profiles[active] ? active : record.activeProfile;
      acct.ns = { db: res.db, uid: res.uid };
      for (const info of infos) knownDocs.set(info.id, info);
      lastSer.clear();
      for (const info of infos) {
        const d = docs.get(info.id);
        lastSer.set(info.id, d ? stableStringify(d) : emptySer(info.kind));
      }
      lastSer.set(META_ID, meta ? stableStringify(meta) : emptySer('meta'));
      acct.blocked = future || localBlocked;
      acct.ok = true;
      setStatus('synced');
      changed();
      saveLocal();
      if (pending.length && !acct.blocked) for (const n of pending) await clearRemoteProfile(n);
      await pump();
    } catch {
      failAccount();
    }
  }

  function connectAccount() {
    if (!acct.connecting) acct.connecting = connectAccountInner().catch(() => { failAccount(); }).finally(() => { acct.connecting = null; });
    return acct.connecting;
  }

  // ---- reset / import / export / profiles
  async function clearRemoteProfile(name) {
    const pk = pkeyOf(name);
    // user drills survive a reset, so their docs are left alone (the next save rewrites them as usual)
    const targets = [...knownDocs].filter(([, info]) => info.kind !== 'meta' && info.kind !== 'udrills' && info.pk === pk);
    let allOk = true;
    await Promise.all(targets.map(([id, info]) => enqueue(id, async () => {
      if (!acct.ok) { allOk = false; return; }
      try {
        const data = emptyData(info.kind);
        if (info.kind === 'pcore') data.resetAt = (record.profiles[name] && record.profiles[name].resetAt) || 0; // keep the marker
        await withTimeout(acct.ns.db.doc(docPath(id)).set(data), accountTimeoutMs);
        lastSer.set(id, stableStringify(data));
      } catch { allOk = false; failAccount(); }
    })));
    if (allOk) savePending(loadPending().filter((n) => n !== name));
    return allOk;
  }

  async function resetProfile(name) {
    if (!record.profiles[name]) return { ok: false, error: 'No such profile' };
    shards(); // make sure every doc of this profile is registered before its games disappear
    const oldGames = record.profiles[name].games || {};
    record.profiles[name] = defaultProfile();
    record.profiles[name].resetAt = record.updatedAt = now(); // marker: merge drops anything older than this
    // drills the user made are their content, not progress: they survive the reset (merge never drops them)
    for (const [gid, g] of Object.entries(oldGames)) {
      if (g && g.userDrills && Object.keys(g.userDrills).length) record.profiles[name].games[gid] = carryUserDrills(g, defaultGameState(), record.updatedAt);
    }
    changed();
    saveLocal();
    const pending = loadPending();
    if (!pending.includes(name)) savePending([...pending, name]);
    let accountCleared = false;
    if (acct.ok && !acct.blocked) {
      accountCleared = await clearRemoteProfile(name);
      await pump();
    }
    return { ok: true, accountCleared };
  }

  /**
   * Import is a deliberate restore: entries older than the profile's reset marker get an import stamp
   * (`imp`) so the reset filter keeps them, here and after syncing with stale devices. Entries that are
   * already newer than the marker are left untouched (so export -> import is an exact round trip).
   */
  function stampImport(incoming) {
    const t = now();
    for (const [name, p] of Object.entries(incoming.profiles)) {
      const r = Math.max(p.resetAt || 0, (record.profiles[name] && record.profiles[name].resetAt) || 0);
      if (!r) continue;
      const imp = Math.max(t, r);
      const old = (own) => (own || 0) < r;
      for (const s of p.sessions) if (old(s.at) && !(s.imp >= r)) s.imp = imp;
      for (const g of Object.values(p.games)) {
        for (const a of g.attempts) if (old(a.at) && !(a.imp >= r)) a.imp = imp;
        for (const it of Object.values(g.items)) if (old(it.updatedAt) && !(it.imp >= r)) it.imp = imp;
        for (const m of Object.values(g.modules)) if (old(m.updatedAt) && !(m.imp >= r)) m.imp = imp;
        for (const k of Object.keys(g.bests)) if (old(g.bestsAt[k]) && !(g.bestsImp[k] >= r)) g.bestsImp[k] = imp;
        for (const c of Object.values(g.concepts || {})) if (old(c.updatedAt) && !(c.imp >= r)) c.imp = imp;
        for (const d of Object.values(g.userDrills || {})) if (old(d.updatedAt) && !(d.imp >= r)) d.imp = imp;
      }
    }
  }

  function importJSON(text) {
    let parsed;
    try { parsed = JSON.parse(text); } catch { return { ok: false, error: 'That is not valid JSON.' }; }
    if (!isObj(parsed) || !isObj(parsed.profiles)) return { ok: false, error: 'That JSON is not a Gamemaster export (no profiles found).' };
    if (isFutureSchema(parsed)) return { ok: false, error: 'This export comes from a newer version of Gamemaster.' };
    let incoming;
    try { incoming = migrate(parsed); } catch { return { ok: false, error: 'Could not read that export.' }; }
    for (const name of Object.keys(incoming.profiles)) {
      const clash = Object.keys(record.profiles).find((n) => n !== name && pkeyOf(n) === pkeyOf(name));
      if (clash) return { ok: false, error: `Profile "${name}" clashes with existing profile "${clash}".` };
    }
    stampImport(incoming);
    const active = record.activeProfile;
    record = merge(record, incoming);
    record.activeProfile = record.profiles[active] ? active : record.activeProfile;
    changed();
    saveNow();
    return { ok: true, profiles: Object.keys(incoming.profiles) };
  }

  function addProfile(name) {
    name = typeof name === 'string' ? name.trim() : '';
    if (!name) return { ok: false, error: 'Enter a name.' };
    if (name.length > 40) return { ok: false, error: 'Names can be at most 40 characters.' };
    if (record.profiles[name]) return { ok: true, name };
    const clash = Object.keys(record.profiles).find((n) => pkeyOf(n) === pkeyOf(name));
    if (clash) return { ok: false, error: `Too similar to the existing profile "${clash}".` };
    record.profiles[name] = defaultProfile();
    record.updatedAt = now();
    changed();
    saveNow();
    return { ok: true, name };
  }

  function setActiveProfile(name) {
    if (!record.profiles[name]) return false;
    record.activeProfile = name;
    changed();
    saveLocal();
    return true;
  }

  function destroy() {
    clearTimeout(saveTimer); clearTimeout(retryTimer); saveTimer = retryTimer = null;
    changeCbs.clear(); statusCbs.clear();
  }

  const store = {
    loadLocal, connectAccount, update, saveNow, flush, destroy,
    retryAccount: connectAccount, // UI calls this when the page becomes visible again (also refreshes a synced store)
    get record() { return record; },
    profileName: () => record.activeProfile,
    profile, gameState,
    get syncStatus() { return status; },
    get localError() { return localError; },
    get readOnly() { return localBlocked; },
    now: () => now(),
    onChange(cb) { changeCbs.add(cb); return () => changeCbs.delete(cb); },
    onStatus(cb) { statusCbs.add(cb); return () => statusCbs.delete(cb); },
    exportJSON: () => JSON.stringify(record),
    importJSON, resetProfile, addProfile, setActiveProfile,
    listProfiles: () => Object.keys(record.profiles),
  };
  return store;
}

