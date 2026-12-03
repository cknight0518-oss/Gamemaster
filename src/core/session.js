// Session runner: serves a queue, records attempts, re-queues misses, persists after every item.
import { SCHED } from './constants.js';
import { applyResult, newItem } from './scheduler.js';
import { estimatePlacement } from './queue.js';
import { moduleMastery, updateUnlocks } from './stats.js';
import { clone, mulberry32, seedFrom, randomId } from './util.js';
import { gameIndex } from './registry.js';

/** A game's per-attempt stat: a plain object of at most 8 number/string/boolean values, else null. */
function plainStat(x) {
  if (x === null || typeof x !== 'object' || Array.isArray(x)) return null;
  const e = Object.entries(x);
  if (e.length > 8 || !e.every(([, v]) => ['number', 'string', 'boolean'].includes(typeof v))) return null;
  return { ...x };
}

const pct = (n, d) => (d ? n / d : 0);

/** The persisted/in-memory state shape (also what gameState.activeSession holds, plus updatedAt). */
function freshState({ game, kind, queue, moduleId, startedAt, startPct }) {
  return {
    v: 1, id: 's-' + randomId(), game: game.id, kind, moduleId: moduleId || null, startedAt, planned: queue.length,
    queue: queue.slice(), retry: queue.map(() => false), pos: 0,
    results: [], streak: 0, bestStreak: 0, misses: 0,
    startPct, newBests: {},
  };
}

/** Which gameState field holds a resumable session of this kind (null: never persisted). */
const slotFor = (kind) => (kind === 'quick' || kind === 'learning' ? 'activeSession' : kind === 'placement' ? 'activePlacement' : null);

function build(game, store, state, clock) {
  const ix = gameIndex(game);
  const drillAt = (i) => (i >= 0 && i < state.queue.length ? ix.byId.get(state.queue[i]) || null : null);
  let pos = state.pos;        // position being shown (persisted pos = first unanswered position)
  let answered = false;       // current item already recorded
  let lastOutcome = null;
  let ended = false;
  let finalSummary = null;
  const gs = () => store.gameState(game.id);
  // quick/learning persist in gameState.activeSession, placement in its own gameState.activePlacement
  // (so neither clobbers the other); rush is never persisted.
  const slot = slotFor(state.kind);
  const persistable = () => !!slot;

  function skipMissing() { while (pos < state.queue.length && !drillAt(pos)) pos++; }
  skipMissing();

  const firsts = () => state.results.filter((r) => !r.retry);
  const rushOver = () => state.kind === 'rush' && state.misses >= SCHED.rush.maxMisses;

  function blocks(size = SCHED.fatigue.block) {
    const f = firsts(), out = [];
    for (let i = 0; i < f.length; i += size) {
      const c = f.slice(i, i + size);
      const correct = c.filter((r) => r.correct).length;
      out.push({ n: c.length, correct, acc: pct(correct, c.length) });
    }
    return out;
  }

  /** Gentle fatigue signal: last-10 accuracy >= 25 points below the earlier accuracy, min 20 items in. */
  function fatigue() {
    const F = SCHED.fatigue, f = firsts();
    if (f.length < F.minItems) return false;
    const last = f.slice(-F.block), earlier = f.slice(0, -F.block);
    if (!earlier.length) return false;
    const acc = (a) => pct(a.filter((r) => r.correct).length, a.length);
    return acc(earlier) - acc(last) >= F.drop - 1e-9;
  }

  function summary() {
    if (finalSummary) return finalSummary;
    return computeSummary();
  }

  function computeSummary() {
    const f = firsts(), g = gs();
    const correct = f.filter((r) => r.correct).length;
    const durationMs = state.results.reduce((s, r) => s + (r.timeMs || 0), 0);
    const missedTags = {};
    const missed = [];
    for (const r of f) {
      if (r.correct) continue;
      const d = ix.byId.get(r.drillId);
      const tags = d ? d.tags : [];
      for (const t of new Set(tags)) missedTags[t] = (missedTags[t] || 0) + 1;
      const it = g.items[r.drillId];
      missed.push({ drillId: r.drillId, moduleId: d ? d.moduleId : '', tags, dueAt: it ? it.due : null });
    }
    const top = Object.entries(missedTags).sort((a, b) => (b[1] - a[1]) || (a[0] < b[0] ? -1 : 1))[0];
    const prev = [...store.profile().sessions].reverse().find((x) => x.game === game.id && x.kind === state.kind && x.id !== state.id);
    const touched = [...new Set(f.map((r) => r.moduleId))];
    return {
      id: state.id, game: game.id, kind: state.kind, at: state.startedAt,
      served: f.length, correct, accuracy: pct(correct, f.length),
      bestStreak: state.bestStreak, durationMs, avgTimeMs: f.length ? Math.round(durationMs / f.length) : 0,
      missedTags, mostMissedTag: top ? top[0] : null, missed,
      blocks: blocks(), fatigue: fatigue(),
      newBests: { ...state.newBests },
      moduleChanges: touched.map((mid) => ({ moduleId: mid, before: state.startPct[mid] || 0, after: moduleMastery(game, g, mid).pct })),
      lastSession: prev ? { id: prev.id, at: prev.at, served: prev.served, accuracy: prev.accuracy, bestStreak: prev.bestStreak } : null,
    };
  }

  const session = {
    get id() { return state.id; },
    get kind() { return state.kind; },
    get moduleId() { return state.moduleId; },
    get index() { return pos; },
    get total() { return state.queue.length; },
    /** First-attempt items planned at the start (re-queued repeats not counted). */
    get planned() { return state.planned || state.queue.filter((_, i) => !state.retry[i]).length; },
    get streak() { return state.streak; },
    get bestStreak() { return state.bestStreak; },
    get results() { return state.results; },
    get misses() { return state.misses; },
    get isRetry() { return !!state.retry[pos]; },
    get done() { return ended || rushOver() || !drillAt(pos); },
    get startedAt() { return state.startedAt; },
    current() { return ended || rushOver() ? null : drillAt(pos); },
    blocks, fatigue,

    /** Record the answer for current(); see BRIEF "Session runner". Does not advance; call next(). */
    record({ correct, timeMs, detail } = {}) {
      const drill = session.current();
      if (!drill) return { requeued: false, newBest: false, ended: true };
      if (answered) return lastOutcome; // double submit guard
      correct = !!correct;
      const retry = !!state.retry[pos];
      const at = clock();
      const mode = state.kind;
      let requeued = false, newBest = false;

      const entry = { drillId: drill.id, moduleId: drill.moduleId, correct, timeMs: Math.max(0, Math.round(timeMs || 0)), at, retry };
      // what the game wants on the scoresheet (opaque to core): {your, book}, kept with the result so it survives a resume
      const sh = detail && detail.sheet;
      if (sh) entry.sheet = { your: sh.your == null ? null : String(sh.your), book: sh.book == null ? null : String(sh.book) };
      state.results.push(entry);
      if (!retry) {
        if (correct) {
          state.streak++;
          state.bestStreak = Math.max(state.bestStreak, state.streak);
        } else {
          state.streak = 0;
          state.misses++;
        }
        if (!correct && (mode === 'quick' || mode === 'learning')) {
          // re-queue 3..5 positions after this one (or at the end if fewer items remain)
          const rng = mulberry32(seedFrom(state.id + ':' + state.results.length));
          const k = SCHED.requeueMin + Math.floor(rng() * (SCHED.requeueMax - SCHED.requeueMin + 1));
          const at2 = Math.min(pos + k, state.queue.length);
          state.queue.splice(at2, 0, drill.id);
          state.retry.splice(at2, 0, true);
          requeued = true;
        }
      }
      state.pos = pos + 1;

      store.update(() => {
        const g = gs();
        g.attempts.push({
          id: randomId(), drillId: drill.id, moduleId: drill.moduleId, tags: (drill.tags || []).slice(),
          correct, timeMs: Math.max(0, Math.round(timeMs || 0)), at, sessionId: state.id, mode,
        });
        const stat = plainStat(detail && detail.stat);
        if (stat) g.attempts[g.attempts.length - 1].stat = stat;
        if (g.attempts.length > SCHED.maxAttempts) g.attempts.splice(0, g.attempts.length - SCHED.maxAttempts);
        // A re-queued repeat is logged but must not touch scheduler state, so the item stays due tomorrow.
        if (!retry) g.items[drill.id] = applyResult(g.items[drill.id] || newItem(), correct, at);
        if (!retry && correct && state.streak > (g.bests[drill.moduleId] || 0)) {
          newBest = state.streak >= SCHED.newBestMinStreak;
          g.bests[drill.moduleId] = state.streak;
          g.bestsAt[drill.moduleId] = at;
          state.newBests[drill.moduleId] = state.streak;
        }
        updateUnlocks(game, g, at);
        if (persistable()) g[slot] = { ...clone(state), updatedAt: at };
      });
      store.saveNow();

      lastOutcome = { requeued, newBest, ended: rushOver() || !drillAt(nextPos()) };
      answered = true;
      return lastOutcome;
    },

    /** Advance to the next item (or null when the session is over). */
    next() {
      if (ended || rushOver()) return null;
      pos = answered ? state.pos : pos + 1;
      answered = false;
      skipMissing();
      return drillAt(pos);
    },

    summary,

    /** Finalise once: log the session, update rush/placement results, clear activeSession. Idempotent. */
    end() {
      if (finalSummary) return finalSummary;
      ended = true;
      const s = computeSummary();
      store.update(() => {
        const g = gs(), p = store.profile();
        const at = clock();
        if (s.served > 0) {
          p.sessions.push({
            id: state.id, at: state.startedAt, game: game.id, kind: state.kind, served: s.served, correct: s.correct,
            accuracy: s.accuracy, bestStreak: s.bestStreak, durationMs: s.durationMs, missedTags: s.missedTags,
          });
          if (p.sessions.length > SCHED.maxSessions) p.sessions.splice(0, p.sessions.length - SCHED.maxSessions);
        }
        if (state.kind === 'rush' && s.served > 0) {
          s.rushScore = s.correct;
          s.highScore = g.rush.high;
          if (s.correct > g.rush.high) { g.rush = { high: s.correct, at }; s.newRushRecord = true; s.highScore = s.correct; }
        }
        // placement completes only when every planned puzzle was answered; an abandoned one changes nothing
        if (state.kind === 'placement' && s.served > 0 && s.served >= (state.planned || SCHED.placement.count)) {
          const est = estimatePlacement(firsts().map((r) => r.correct));
          g.placement = { done: true, estimate: est.estimate, at, updatedAt: at };
          g.settings.puzzleBand = { ...est.band };
          g.settings.updatedAt = at;
          s.placement = { estimate: est.estimate, band: est.band };
        }
        updateUnlocks(game, g, at);
        const a = slot && g[slot];
        if (a && !a.cleared && a.id === state.id) g[slot] = { cleared: true, updatedAt: at };
      });
      s.moduleChanges = s.moduleChanges.map((c) => ({ ...c, after: moduleMastery(game, gs(), c.moduleId).pct }));
      finalSummary = s;
      store.saveNow();
      return s;
    },
  };

  function nextPos() { // first playable position after the current one
    let i = state.pos;
    while (i < state.queue.length && !drillAt(i)) i++;
    return i;
  }
  return session;
}

/**
 * Start a session over `queue` (drill ids). `now` may be a timestamp or a clock function; attempt
 * times always come from the live clock (store.now()). Any older unfinished session for this game is
 * discarded (its attempts stay logged).
 */
export function createSession({ game, store, kind = 'quick', queue, now, moduleId }) {
  const clock = typeof now === 'function' ? now : () => store.now();
  const startedAt = typeof now === 'number' ? now : clock();
  const g = store.gameState(game.id);
  const startPct = {};
  for (const m of game.modules) startPct[m.id] = moduleMastery(game, g, m.id).pct;
  const state = freshState({ game, kind, queue, moduleId, startedAt, startPct });
  const slot = slotFor(kind), old = slot && g[slot];
  if (old && !old.cleared) { // replaces only a paused session of the same family; rush never replaces anything
    store.update(() => { store.gameState(game.id)[slot] = null; }); // update() turns this into a tombstone
  }
  return build(game, store, state, clock);
}

/**
 * Rebuild a paused session; null if none/finished/invalid. A fully answered one is finalised first.
 * resumeSession({game, store}) resumes the quick/learning session; kind:'placement' resumes the
 * calibration. Rush is never resumable.
 */
export function resumeSession({ game, store, kind }) {
  const slot = slotFor(kind || 'quick');
  if (!slot) return null;
  const a = store.gameState(game.id)[slot];
  if (!a || a.cleared || a.game !== game.id || !Array.isArray(a.queue) || slotFor(a.kind) !== slot) return null;
  const { updatedAt, ...state } = clone(a);
  void updatedAt;
  const s = build(game, store, state, () => store.now());
  if (s.done) { s.end(); return null; }
  return s;
}
