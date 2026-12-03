// Queue building: normal sessions (50/30/20 mix + variety), placement and rush.
import { SCHED } from './constants.js';
import { gameIndex } from './registry.js';
import { drillReady } from './concepts.js';
import { isDue } from './scheduler.js';
import { moduleStatus, weakestTags } from './stats.js';
import { mulberry32, seedFrom, shuffle } from './util.js';

const hasNum = (d) => typeof d.difficulty === 'number';

/**
 * Drills a session may draw from: unlocked modules (or just moduleId), filtered by game.eligible and, when given, by tag.
 * Without a moduleId, a standalone module (e.g. drills from the user's own games) contributes only items that are
 * already scheduled (seen > 0), so its drills show up in mixed sessions once they are due rather than as new material.
 */
export function poolFor(game, gs, moduleId, tag, concept) {
  const ix = gameIndex(game);
  const mods = moduleId ? [moduleId] : game.modules.filter((m) => moduleStatus(game, gs, m.id) !== 'locked').map((m) => m.id);
  const standalone = new Set(moduleId ? [] : game.modules.filter((m) => m.standalone).map((m) => m.id));
  const items = gs.items || {};
  const out = [];
  for (const mid of mods) {
    for (const d of ix.byModule.get(mid) || []) {
      if (tag && !(d.tags || []).includes(tag)) continue;
      if (concept && d.conceptId !== concept) continue;
      if (!drillReady(d, gs)) continue;
      if (standalone.has(mid) && !(items[d.id] && items[d.id].seen > 0)) continue;
      if (typeof game.eligible !== 'function' || game.eligible(d, gs.settings)) out.push(d);
    }
  }
  return out;
}

/** How many reviews are due right now (same pool the queue draws from). */
export function dueCount(game, gameState, now) {
  const items = gameState.items || {};
  return poolFor(game, gameState).filter((d) => isDue(items[d.id], now)).length;
}

const primary = (d) => (d.tags && d.tags[0]) || '';

/**
 * Variety pass: never more than SCHED.maxRun consecutive items with the same primary tag whenever
 * that is achievable. Normally items keep their (shuffled) order. When a run would exceed the limit,
 * the nearest item with a different primary tag is pulled forward, preferring one of a different
 * drill type than the run's (an endgame/opening item breaks a tactics run). A feasibility check
 * also pulls a tag forward early when leaving it too late would force a long run at the tail.
 */
export function variety(drills) {
  const K = SCHED.maxRun;
  const rest = drills.slice(), out = [];
  const counts = new Map();
  for (const d of rest) counts.set(primary(d), (counts.get(primary(d)) || 0) + 1);
  let runTag = null, runLen = 0;
  // can the remaining items (total) still be arranged without a run above K, given the current run?
  const feasible = (total, tag, len) => {
    for (const [t, c] of counts) {
      if (c > K * (total - c + 1) - (t === tag ? len : 0)) return false;
    }
    return true;
  };
  while (rest.length) {
    const order = rest.map((_, i) => i);
    if (out.length && primary(rest[0]) === runTag && runLen >= K) {
      const last = out[out.length - 1];
      const pref = order.find((i) => i > 0 && primary(rest[i]) !== runTag && rest[i].type !== last.type);
      if (pref !== undefined) order.splice(order.indexOf(pref), 1), order.unshift(pref);
    }
    const okRun = (i) => !(primary(rest[i]) === runTag && runLen >= K);
    let pick = -1, fallback = -1;
    for (const i of order) {
      if (!okRun(i)) continue;
      if (fallback < 0) fallback = i;
      const t = primary(rest[i]);
      const nextLen = t === runTag ? runLen + 1 : 1;
      counts.set(t, counts.get(t) - 1);
      const ok = feasible(rest.length - 1, t, nextLen);
      counts.set(t, counts.get(t) + 1);
      if (ok) { pick = i; break; }
    }
    if (pick < 0) pick = fallback >= 0 ? fallback : 0;
    const [d] = rest.splice(pick, 1);
    const t = primary(d);
    counts.set(t, counts.get(t) - 1);
    out.push(d);
    if (t === runTag) runLen++; else { runTag = t; runLen = 1; }
  }
  return out;
}

/**
 * Build a session queue (array of drill ids): 50% due reviews (oldest due first), 30% from the three
 * weakest tags (round-robin; prefer not-due/unseen items), 20% new items from the current module.
 * Short buckets spill into new items (any unlocked module), then into other reviews (soonest due first).
 * No duplicates; deterministic for a given seed.
 * Options: `concept` keeps only drills whose conceptId matches. Drills whose concepts are not yet taught are never served. `tag` keeps only drills carrying that tag (the mix rules apply inside that pool; a pool smaller than
 * the length gives a shorter queue). `dueOnly` serves only due reviews, oldest first. `first` (a drill id in the
 * pool) is moved to the front of the queue.
 */
export function buildQueue({ game, gameState, now = Date.now(), length, moduleId, seed, tag, concept, dueOnly, first }) {
  const gs = gameState;
  const L = length === undefined ? gs.settings.sessionLength.quick : length;
  let pool = poolFor(game, gs, moduleId, tag, concept);
  const items = gs.items || {};
  if (dueOnly) pool = pool.filter((d) => isDue(items[d.id], now));
  if (!pool.length || L <= 0) return [];
  const rng = mulberry32(seedFrom(seed === undefined ? now : seed));
  const toFront = (ids) => {
    if (first === undefined || first === null) return ids;
    const out = ids.filter((id) => id !== first);
    if (!pool.some((d) => d.id === first)) return ids;
    out.unshift(first);
    return out.slice(0, Math.max(L, 1));
  };
  const seen = (d) => (items[d.id] ? items[d.id].seen : 0);
  const dueAt = (d) => (items[d.id] ? items[d.id].due : 0);
  if (dueOnly) {
    const byDueOnly = pool.slice().sort((a, b) => (dueAt(a) - dueAt(b)) || (a.id < b.id ? -1 : 1));
    return toFront(byDueOnly.slice(0, L).map((d) => d.id));
  }
  const chosen = [], used = new Set();
  const take = (d) => { if (used.has(d.id)) return false; used.add(d.id); chosen.push(d); return true; };

  const nDue = Math.round(SCHED.mix.due * L);
  const nWeak = Math.round(SCHED.mix.weak * L);
  const nNew = Math.max(0, L - nDue - nWeak);

  // 1. due reviews, oldest due first
  const byDue = (a, b) => (dueAt(a) - dueAt(b)) || (a.id < b.id ? -1 : 1);
  const due = pool.filter((d) => isDue(items[d.id], now)).sort(byDue);
  for (const d of due) { if (chosen.length >= nDue) break; take(d); }

  // 2. weakest tags, round-robin; each tag's candidates: not-due first (shuffled), due ones last
  const target2 = Math.min(L, chosen.length + nWeak); // quota is nWeak; a short due bucket spills to NEW, not here
  const lists = weakestTags(gs.attempts).map(({ tag }) => {
    const cand = pool.filter((d) => d.tags.includes(tag) && !used.has(d.id));
    const fresh = shuffle(cand.filter((d) => !isDue(items[d.id], now)), rng);
    const overdue = shuffle(cand.filter((d) => isDue(items[d.id], now)), rng);
    return fresh.concat(overdue);
  });
  for (let progress = true; progress && chosen.length < target2;) {
    progress = false;
    for (const list of lists) {
      while (list.length && used.has(list[0].id)) list.shift();
      if (list.length && chosen.length < target2) { take(list.shift()); progress = true; }
    }
  }

  // 3. new items from the current module
  const current = moduleId || (game.modules.find((m) => moduleStatus(game, gs, m.id) === 'unlocked') || {}).id;
  const target3 = Math.min(L, chosen.length + nNew);
  const freshIn = (mid) => shuffle(pool.filter((d) => d.moduleId === mid && seen(d) === 0 && !used.has(d.id)), rng);
  if (current) for (const d of freshIn(current)) { if (chosen.length >= target3) break; take(d); }

  // 4. spillover: new items from any unlocked module (current first), then reviews, soonest due first
  if (chosen.length < L) {
    const order = [current, ...game.modules.map((m) => m.id)].filter((m, i, a) => m && a.indexOf(m) === i);
    for (const mid of order) {
      for (const d of freshIn(mid)) { if (chosen.length >= L) break; take(d); }
    }
  }
  if (chosen.length < L) {
    const reviews = pool.filter((d) => seen(d) > 0 && !used.has(d.id)).sort(byDue);
    for (const d of reviews) { if (chosen.length >= L) break; take(d); }
  }

  return toFront(variety(shuffle(chosen, rng)).map((d) => d.id));
}

/**
 * 15 puzzles (drills with a numeric difficulty) from the first two modules, targets spread evenly
 * 800..2000, nearest unseen puzzle to each target, returned ascending by difficulty.
 */
export function placementQueue(game, gameState) {
  const P = SCHED.placement;
  const ix = gameIndex(game);
  const items = (gameState && gameState.items) || {};
  const cands = [];
  for (const m of game.modules.slice(0, P.modules)) for (const d of ix.byModule.get(m.id) || []) if (hasNum(d)) cands.push(d);
  const picked = new Set();
  const out = [];
  for (let i = 0; i < P.count; i++) {
    const target = P.lo + (i * (P.hi - P.lo)) / (P.count - 1);
    let best = null, bestScore = Infinity;
    for (const d of cands) {
      if (picked.has(d.id)) continue;
      // unseen puzzles always beat seen ones; then nearest rating; then id for determinism
      const score = Math.abs(d.difficulty - target) + ((items[d.id] && items[d.id].seen > 0) ? 1e6 : 0);
      if (score < bestScore || (score === bestScore && best && d.id < best.id)) { best = d; bestScore = score; }
    }
    if (!best) break;
    picked.add(best.id);
    out.push(best);
  }
  return out.sort((a, b) => a.difficulty - b.difficulty || (a.id < b.id ? -1 : 1)).map((d) => d.id);
}

/** results: array of booleans or {correct}. estimate = 800 + 1200*correct/15, nearest 50; band = estimate +- 300 clamped. */
export function estimatePlacement(results) {
  const P = SCHED.placement;
  const correct = (results || []).filter((r) => (r && typeof r === 'object' ? r.correct : r)).length;
  const raw = P.lo + ((P.hi - P.lo) * correct) / P.count;
  const estimate = Math.round(raw / P.roundTo) * P.roundTo;
  return {
    estimate,
    band: { min: Math.max(P.bandFloor, estimate - P.bandPad), max: Math.min(P.bandCeil, estimate + P.bandPad) },
  };
}

/** Rush queue: in-band puzzles of unlocked modules, a seeded sample sorted ascending by rating. */
export function rushQueue(game, gameState, seed) {
  const band = (gameState.settings && gameState.settings.puzzleBand) || SCHED.defaultBand;
  const rng = mulberry32(seedFrom(seed === undefined ? Date.now() : seed));
  const pool = poolFor(game, gameState).filter((d) => hasNum(d) && d.difficulty >= band.min && d.difficulty <= band.max);
  const sample = shuffle(pool, rng).slice(0, SCHED.rush.queueLength);
  return sample.sort((a, b) => a.difficulty - b.difficulty).map((d) => d.id); // sort is stable: ties keep shuffled order
}
