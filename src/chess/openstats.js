// Opening mastery numbers: pure (no DOM, no chess.js). Built from the attempts log.
//   Practice games (mode 'practice') and repertoire drills both carry stat = {group, len, depth, side}:
//   len = plies in the line, depth = plies played before the first mistake (len when clean).

const LAST = 50;

/** The `stat` a repertoire drill sends: depth is where the first mistake was (failedAt), or the whole line when clean. */
export function repertoireStat(groupId, len, failedAt, side) {
  if (!groupId) return null;
  const depth = failedAt == null ? len : Math.max(0, Math.min(len, failedAt));
  return { group: groupId, len, depth, side: side === 'black' ? 'black' : 'white' };
}

const blank = () => ({ book: { n: 0, stayed: 0 }, depth: { n: 0, avg: 0, len: 0 }, drills: { n: 0, correct: 0 } });
const isRep = (drillsById, id) => {
  const d = !drillsById ? null : typeof drillsById === 'function' ? drillsById(id) : typeof drillsById.get === 'function' ? drillsById.get(id) : drillsById[id];
  return !!d && d.type === 'repertoire';
};

/**
 * -> {[groupId]: {book:{n, stayed}, depth:{n, avg, len}, drills:{n, correct}, lines:{[lineId]: same shape}}}
 * book: attempts that carry a stat; stayed = the line was played to its end. depth: avg / len are the mean plies
 * reached and the mean line length over those attempts. drills: repertoire drill attempts (not practice games).
 * The last 50 attempts of each kind per line are used. Every group appears, with zeros when nothing was played.
 */
export function openingStats(attempts, groups, drillsById) {
  const out = {};
  const lineGroup = new Map();
  for (const g of groups || []) {
    out[g.id] = { ...blank(), lines: {} };
    for (const id of g.lineIds || []) { lineGroup.set(id, g.id); out[g.id].lines[id] = blank(); }
  }
  const stats = new Map(), drills = new Map(); // lineId -> attempts
  for (const a of attempts || []) {
    if (!a || !lineGroup.has(a.drillId)) continue;
    const s = a.stat;
    if (s && typeof s.len === 'number' && s.len > 0 && typeof s.depth === 'number') {
      if (!stats.has(a.drillId)) stats.set(a.drillId, []);
      stats.get(a.drillId).push(a);
    }
    if (a.mode !== 'practice' && isRep(drillsById, a.drillId)) {
      if (!drills.has(a.drillId)) drills.set(a.drillId, []);
      drills.get(a.drillId).push(a);
    }
  }
  for (const [lineId, gid] of lineGroup) {
    const G = out[gid], L = G.lines[lineId];
    const st = (stats.get(lineId) || []).slice(-LAST);
    let sd = 0, sl = 0;
    for (const a of st) {
      L.book.n++; if (a.stat.depth >= a.stat.len) L.book.stayed++;
      sd += Math.min(a.stat.depth, a.stat.len); sl += a.stat.len;
    }
    L.depth = { n: st.length, avg: st.length ? sd / st.length : 0, len: st.length ? sl / st.length : 0 };
    const dr = (drills.get(lineId) || []).slice(-LAST);
    L.drills = { n: dr.length, correct: dr.filter(a => a.correct).length };
    G.book.n += L.book.n; G.book.stayed += L.book.stayed;
    G.drills.n += L.drills.n; G.drills.correct += L.drills.correct;
    G._sd = (G._sd || 0) + sd; G._sl = (G._sl || 0) + sl; G.depth.n += st.length;
  }
  for (const g of Object.values(out)) {
    g.depth.avg = g.depth.n ? (g._sd || 0) / g.depth.n : 0;
    g.depth.len = g.depth.n ? (g._sl || 0) / g.depth.n : 0;
    delete g._sd; delete g._sl;
  }
  return out;
}
