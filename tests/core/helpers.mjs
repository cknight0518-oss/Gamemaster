// Test doubles: in-memory Firestore-like db (latency / failures / hang), fake localStorage, synthetic games.
import { createStore } from '../../src/core/index.js';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const SEGMENT = /^[A-Za-z0-9_\-.~:@+]+$/;

export class FakeDb {
  constructor({ latency = 1 } = {}) {
    this.docs = new Map(); // path -> JSON string
    this.latency = latency;
    this.readMode = 'ok'; // ok | fail | hang
    this.writeMode = 'ok';
    this.readLatency = null; // overrides latency for reads when set
    this.log = []; // {op, path}
  }
  get reads() { return this.log.filter((l) => l.op === 'get'); }
  get writes() { return this.log.filter((l) => l.op === 'set' || l.op === 'update'); }
  clearLog() { this.log = []; }
  raw(path) { const s = this.docs.get(path); return s === undefined ? undefined : JSON.parse(s); }
  paths(prefix = '') { return [...this.docs.keys()].filter((p) => p.startsWith(prefix)); }
  doc(path) {
    const segs = path.split('/');
    if (segs.length % 2 !== 0) throw new Error('not a document path: ' + path);
    for (const s of segs) if (!SEGMENT.test(s)) throw new Error('bad path segment: ' + s);
    const self = this;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    return {
      async get() {
        self.log.push({ op: 'get', path });
        if (self.readMode === 'hang') return new Promise(() => {});
        await wait(self.readLatency ?? self.latency);
        if (self.readMode === 'fail') throw new Error('db read failed');
        const s = self.docs.get(path);
        return { exists: s !== undefined, data: () => (s === undefined ? undefined : JSON.parse(s)) };
      },
      async set(obj) {
        self.log.push({ op: 'set', path });
        if (self.writeMode === 'hang') return new Promise(() => {});
        await wait(self.latency);
        if (self.writeMode === 'fail') throw new Error('db write failed');
        const s = JSON.stringify(obj);
        if (Buffer.byteLength(s) > 256 * 1024) throw new Error('document too large: ' + path + ' ' + Buffer.byteLength(s));
        self.docs.set(path, s);
      },
      async update(obj) {
        self.log.push({ op: 'update', path });
        await wait(self.latency);
        const cur = self.docs.get(path) ? JSON.parse(self.docs.get(path)) : {};
        self.docs.set(path, JSON.stringify({ ...cur, ...obj }));
      },
    };
  }
}

export class FakeStorage {
  constructor() { this.m = new Map(); this.quota = Infinity; }
  getItem(k) { return this.m.has(k) ? this.m.get(k) : null; }
  setItem(k, v) {
    if (String(v).length > this.quota) throw new Error('QuotaExceededError');
    this.m.set(k, String(v));
  }
  removeItem(k) { this.m.delete(k); }
}

export function fakeClaudeUse(db, uid = 'user-1') {
  return async (name) => {
    if (name === 'db') return db;
    if (name === 'user') return { id: async () => uid };
    return null;
  };
}

/** Controllable clock: clock.t is "now"; store gets clock.now. */
export function makeClock(t = new Date(2026, 10, 17, 15, 30).getTime()) {
  const c = { t, now: () => c.t, tick(ms = 1) { c.t += ms; return c.t; } };
  return c;
}

export function makeStore({ db = null, storage = new FakeStorage(), uid = 'user-1', clock = makeClock(), accountTimeoutMs = 60, debounceMs = 5, retryMs = 600000 } = {}) {
  const store = createStore({ claudeUse: db ? fakeClaudeUse(db, uid) : null, storage, now: clock.now, accountTimeoutMs, debounceMs, retryMs });
  store.loadLocal();
  return { store, storage, clock, db };
}

/**
 * A synthetic chess-shaped game: 3 puzzle modules + one written module. Puzzle ids "p:<5 letters>",
 * ratings spread 600..2400, tags from a small set; every 5th drill is an 'endgame'.
 */
export function makeGame({ id = 'chess', perModule = 60, tags = ['fork', 'pin', 'skewer', 'backRankMate'] } = {}) {
  const modules = [], drills = [];
  const letters = 'AbCdEfGhIjKlMnOpQrStUvWxYz';
  let n = 0;
  for (let m = 1; m <= 3; m++) {
    const ids = [];
    for (let i = 0; i < perModule; i++, n++) {
      const did = 'p:' + letters[n % 26] + letters[(n * 7 + 3) % 26] + letters[(n * 11 + 5) % 26] + n.toString(36); // unique via n
      const type = i % 5 === 4 ? 'endgame' : 'tactic';
      drills.push({
        id: did, moduleId: 'm' + m, type, tags: [tags[(i + m) % tags.length], tags[(i * 3 + 1) % tags.length]],
        difficulty: type === 'endgame' ? null : 600 + Math.round((n * 1800) / (perModule * 3)),
        payload: { fen: 'x' },
      });
      ids.push(did);
    }
    modules.push({ id: 'm' + m, title: 'Module ' + m, level: 'adult', lessonCard: null, drillIds: ids });
  }
  return {
    id, name: 'Test chess', version: 1, modules, drills, drillTypes: ['tactic', 'endgame'],
    eligible: (d, s) => d.type !== 'tactic' || (d.difficulty >= s.puzzleBand.min && d.difficulty <= s.puzzleBand.max),
    render() { return { destroy() {} }; },
  };
}

/** The dummy second game from the acceptance criteria: "Coin flip", one module, two drills. */
export function makeCoinFlip() {
  const drills = [
    { id: 'cf1', moduleId: 'c1', type: 'flip', tags: ['heads'], difficulty: null, payload: { answer: 'heads' } },
    { id: 'cf2', moduleId: 'c1', type: 'flip', tags: ['tails'], difficulty: null, payload: { answer: 'tails' } },
  ];
  return {
    id: 'coinflip', name: 'Coin flip', version: 1,
    modules: [{ id: 'c1', title: 'Flipping', level: 'adult', lessonCard: null, drillIds: ['cf1', 'cf2'] }],
    drills, drillTypes: ['flip'],
    render(drill, container, onResult) {
      let done = false;
      const answer = (guess) => { if (!done) { done = true; onResult({ correct: guess === drill.payload.answer, timeMs: 5, detail: { guess } }); } };
      container.buttons = ['heads', 'tails'].map((g) => ({ label: g, click: () => answer(g) }));
      return { destroy() {} };
    },
  };
}

/** Answer every item of a session (fn(drill, index) -> boolean) until it runs out. Returns the number recorded. */
export function runSession(session, fn) {
  let n = 0;
  for (let d = session.current(); d; d = session.next()) {
    const out = session.record({ correct: fn(d, n), timeMs: 1000 });
    n++;
    if (out.ended) break;
  }
  return n;
}

export const idSeq = (prefix, n) => Array.from({ length: n }, (_, i) => prefix + i);
