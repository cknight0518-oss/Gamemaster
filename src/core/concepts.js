// Taught concepts: gs.concepts = { [conceptId]: { taughtAt, updatedAt } }. A drill that names concepts
// (drill.conceptIds) is only served once every one of them has been taught. Game-agnostic.

export const isTaught = (gs, id) => !!(gs && gs.concepts && gs.concepts[id]);

/** Mark a concept taught (mutates gs; callers run it inside store.update). False when it already was. */
export function markTaught(gs, id, now) {
  if (!gs.concepts || typeof gs.concepts !== 'object') gs.concepts = {};
  if (gs.concepts[id]) return false;
  gs.concepts[id] = { taughtAt: now, updatedAt: now };
  return true;
}

/** True when the drill names no concepts, or every one it names has been taught. */
export function drillReady(drill, gs) {
  const ids = drill && drill.conceptIds;
  return !Array.isArray(ids) || ids.every((id) => isTaught(gs, id));
}

/**
 * One-time migration helper: a profile with history from before concepts existed has already done these drills,
 * so the concepts they name (and the ones those require) count as taught. Only ever adds markers; returns how many.
 * Idempotent. Mutates gs (call inside store.update).
 */
export function seedTaughtFromHistory(game, gs, now) {
  if (!game || !gs || !Array.isArray(game.drills)) return 0;
  const items = gs.items || {};
  // Placement calibrates before any teaching step and practice games are not drills, so neither counts as having
  // learned a concept. A drill counts when it has a real attempt, or a seen item whose logged attempts (if any are
  // still in the capped log) are not all placement/practice.
  const NOT_TAUGHT = new Set(['placement', 'practice']);
  const tried = new Set(), other = new Set();
  for (const a of gs.attempts || []) {
    if (!a || !a.drillId) continue;
    if (NOT_TAUGHT.has(a.mode)) other.add(a.drillId); else tried.add(a.drillId);
  }
  const lookup = typeof game.conceptById === 'function' ? game.conceptById : null;
  const addWithRequires = (id, seen) => {
    if (seen.has(id)) return 0;
    seen.add(id);
    let n = markTaught(gs, id, now) ? 1 : 0;
    let c = null;
    try { c = lookup ? lookup(id) : null; } catch (e) { c = null; }
    for (const r of (c && c.requires) || []) n += addWithRequires(r, seen);
    return n;
  };
  let added = 0;
  const seen = new Set();
  for (const d of game.drills) {
    if (!Array.isArray(d.conceptIds) || !d.conceptIds.length) continue;
    const it = items[d.id];
    if (!(tried.has(d.id) || (it && it.seen > 0 && !other.has(d.id)))) continue;
    for (const id of d.conceptIds) added += addWithRequires(id, seen);
  }
  return added;
}
