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
