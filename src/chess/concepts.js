// Concepts: the units a drill belongs to. content/concepts.json lists the motif and card concepts; the opening
// concepts (one per group with lines) are generated from the opening groups.

export const EXAMPLE_ID = '__example__'; // never taught, so a drill carrying it never enters a drill queue

const MODULE_ORDER = ['m1', 'm2', 'm3', 'm4'];

/** raw = content/concepts.json (or null); groups = openingGroups(). Returns the ordered concept list. */
export function buildConcepts(raw, groups) {
  const base = raw && Array.isArray(raw.concepts) ? raw.concepts : null;
  if (!base) return [];
  const list = base.map(c => ({ ...c, examples: c.examples || [], drills: c.drills || {}, text: c.text || '' }));
  let order = Math.max(2, ...list.filter(c => c.moduleId === 'm4').map(c => c.order || 0));
  for (const g of groups || []) {
    if (!g.lineIds.length) continue;
    list.push({
      id: 'op:' + g.id, moduleId: 'm4', order: ++order, title: g.name, kind: 'opening', text: '', examples: [],
      drills: { repertoire: g.lineIds.slice() },
    });
  }
  const mi = m => { const i = MODULE_ORDER.indexOf(m); return i < 0 ? MODULE_ORDER.length : i; };
  return list.sort((a, b) => mi(a.moduleId) - mi(b.moduleId) || (a.order || 0) - (b.order || 0));
}

const isPuzzle = d => d.type === 'tactic' || d.type === 'mate';

function matches(c, d) {
  if (c.moduleId !== d.moduleId) return false;
  const r = c.drills || {};
  if (isPuzzle(d)) return (r.tags || []).some(t => (d.tags || []).includes(t));
  if (d.type === 'endgame') return (r.endgames || []).includes(d.id);
  if (d.type === 'repertoire') return (r.repertoire || []).includes(d.id);
  return (r.types || []).includes(d.type);
}

/**
 * Sets drill.conceptIds (matching concepts of the drill's module plus what they require, in concept order) and
 * drill.conceptId (the last). Drills shown as a worked example get EXAMPLE_ID instead. Own drills are left alone.
 * `motifs` = normalized motif lessons (their example puzzles are worked examples too).
 */
export function attachConcepts(drills, concepts, groups, motifs) {
  const byId = new Map(concepts.map(c => [c.id, c]));
  const pos = new Map(concepts.map((c, i) => [c.id, i]));
  const example = new Set();
  for (const c of concepts) for (const e of c.examples) if (e && e.kind === 'endgame') example.add(e.id);
  if (motifs) for (const m of motifs.motifs || []) for (const e of m.examples || []) if (e.puzzleId) example.add('p:' + e.puzzleId);
  const addRequired = (id, set) => {
    if (set.has(id) || !byId.has(id)) return;
    set.add(id);
    for (const r of byId.get(id).requires || []) addRequired(r, set);
  };
  for (const d of drills) {
    if (d.user || d.moduleId === 'own') continue;
    if (example.has(d.id)) { d.conceptId = EXAMPLE_ID; d.conceptIds = [EXAMPLE_ID]; continue; }
    const set = new Set();
    for (const c of concepts) if (matches(c, d)) addRequired(c.id, set);
    if (!set.size) continue;
    d.conceptIds = [...set].sort((a, b) => pos.get(a) - pos.get(b));
    d.conceptId = d.conceptIds[d.conceptIds.length - 1];
  }
  return drills;
}
