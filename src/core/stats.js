// Pure stats derived from the attempts log: tag accuracy, weakness ranking, mastery, unlocking, streaks.
import { SCHED } from './constants.js';
import { gameIndex } from './registry.js';
import { dayStart } from './util.js';

/** Attempts in chronological order (stable); avoids a copy when the log is already sorted. */
function chrono(attempts) {
  const arr = attempts || [];
  for (let i = 1; i < arr.length; i++) {
    if (arr[i].at < arr[i - 1].at) return arr.slice().sort((a, b) => a.at - b.at);
  }
  return arr;
}

const uniqTags = (a) => (a.tags && a.tags.length > 1 ? [...new Set(a.tags)] : a.tags || []);

/** {tag: {n, correct, acc}} over each tag's last SCHED.tagWindow attempts. acc is a 0..1 fraction. */
export function tagAccuracy(attempts) {
  const by = new Map();
  for (const a of chrono(attempts)) {
    for (const t of uniqTags(a)) {
      let arr = by.get(t);
      if (!arr) by.set(t, (arr = []));
      arr.push(a.correct ? 1 : 0);
    }
  }
  const out = {};
  for (const [t, arr] of by) {
    const w = arr.slice(-SCHED.tagWindow);
    const correct = w.reduce((s, x) => s + x, 0);
    out[t] = { n: w.length, correct, acc: correct / w.length };
  }
  return out;
}

/** Weakest tags: >= tagMinAttempts attempts, lowest accuracy first (ties: more attempts, then name). */
export function weakestTags(attempts, k = SCHED.weakTagCount) {
  return Object.entries(tagAccuracy(attempts))
    .filter(([, v]) => v.n >= SCHED.tagMinAttempts)
    .map(([tag, v]) => ({ tag, ...v }))
    .sort((a, b) => (a.acc - b.acc) || (b.n - a.n) || (a.tag < b.tag ? -1 : 1))
    .slice(0, k);
}

/**
 * Tags ranked by miss count over the last SCHED.missedTagsWindow attempts; ties by lower accuracy
 * (within that same window), then tag name. Only tags with at least one miss. acc is a 0..1 fraction.
 */
export function mostMissedTags(attempts, n) {
  const win = chrono(attempts).slice(-SCHED.missedTagsWindow);
  const by = new Map();
  for (const a of win) {
    if (a.mode === 'practice') continue;
    for (const t of uniqTags(a)) {
      let r = by.get(t);
      if (!r) by.set(t, (r = { tag: t, total: 0, misses: 0 }));
      r.total++;
      if (!a.correct) r.misses++;
    }
  }
  const ranked = [...by.values()]
    .filter((r) => r.misses > 0)
    .map((r) => ({ tag: r.tag, misses: r.misses, acc: (r.total - r.misses) / r.total }))
    .sort((a, b) => (b.misses - a.misses) || (a.acc - b.acc) || (a.tag < b.tag ? -1 : 1));
  return n === undefined ? ranked : ranked.slice(0, n);
}

export const recentSessions = (sessions, n = 10) => (sessions || []).slice().reverse().slice(0, n);

/**
 * Mastery for one module, from the attempts log: accuracy over the module's last `window` attempts
 * must be >= accuracy AND >= `distinct` distinct drills seen. (If the module has fewer drills than
 * `distinct`, the requirement is capped at the module's size so tiny modules can still be mastered.)
 * pct = min(1, distinct/required) * min(1, acc/target) as 0..100.
 */
export function moduleMastery(game, gameState, moduleId) {
  const mod = game.modules.find((m) => m.id === moduleId);
  const rule = { ...SCHED.mastery, ...((mod && mod.masteryRule) || {}) };
  const atts = chrono(gameState.attempts).filter((a) => a.moduleId === moduleId);
  const distinct = new Set(atts.map((a) => a.drillId)).size;
  const last = atts.slice(-rule.window);
  const acc = last.length ? last.filter((a) => a.correct).length / last.length : 0;
  const size = gameIndex(game).byModule.get(moduleId)?.length || 0;
  const required = size > 0 ? Math.min(rule.distinct, size) : rule.distinct;
  const mastered = distinct >= required && last.length >= Math.min(rule.window, required) && acc >= rule.accuracy;
  const pct = Math.round(Math.min(1, distinct / required) * Math.min(1, acc / rule.accuracy) * 100);
  return { pct, acc, distinct, mastered };
}

/**
 * Stored status, with module 0 unlocked by default. A standalone module (module.standalone, e.g. drills made from the
 * user's own games) is always 'unlocked': it sits outside the unlock chain and is never mastered.
 */
export function moduleStatus(game, gameState, moduleId) {
  const e = gameState.modules && gameState.modules[moduleId];
  const i = game.modules.findIndex((m) => m.id === moduleId);
  if (i >= 0 && game.modules[i].standalone) return 'unlocked';
  if (e && e.status && e.status !== 'locked') return e.status;
  if (i >= 0 && game.modules[i].open) return 'unlocked'; // open module: available from the start
  return i === 0 ? 'unlocked' : 'locked';
}

/**
 * Bring module statuses up to date (mutates gameState.modules; callers do it inside store.update).
 * Module 0 starts unlocked; module i unlocks when module i-1 is mastered; mastered is sticky.
 * Returns ids of modules that became unlocked just now (module 0's initial unlock is not reported).
 * Standalone modules are skipped: they neither unlock nor block anything.
 */
export function updateUnlocks(game, gameState, now) {
  const newly = [];
  let prevMastered = true;
  game.modules.filter((m) => !m.standalone).forEach((m, i) => {
    let e = gameState.modules[m.id];
    if ((prevMastered || i === 0) && (!e || e.status === 'locked')) {
      gameState.modules[m.id] = e = { ...(e || {}), status: 'unlocked', unlockedAt: now, manual: !!(e && e.manual), updatedAt: now };
      if (i > 0) newly.push(m.id);
    }
    if (e && e.status === 'unlocked' && moduleMastery(game, gameState, m.id).mastered) {
      gameState.modules[m.id] = e = { ...e, status: 'mastered', masteredAt: now, updatedAt: now };
    }
    prevMastered = !!e && e.status === 'mastered';
  });
  return newly;
}

/** Settings > "unlock modules manually". Mutates gameState. */
export function unlockManually(gameState, moduleId, now) {
  const e = gameState.modules[moduleId] || {};
  gameState.modules[moduleId] = {
    ...e, status: e.status === 'mastered' ? 'mastered' : 'unlocked',
    unlockedAt: e.unlockedAt || now, manual: true, updatedAt: now,
  };
}

/** Consecutive local days (ending today or yesterday) with at least one session. */
export function dayStreak(sessions, now) {
  const days = new Set((sessions || []).map((s) => dayStart(s.at)));
  let day = dayStart(now);
  if (!days.has(day)) day = dayStart(now, -1);
  let n = 0;
  while (days.has(day)) { n++; day = dayStart(day, -1); }
  return n;
}
