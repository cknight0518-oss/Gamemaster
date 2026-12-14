// Opening groups: the repertoire lines gathered by the opening they belong to, plus table openings the user has no
// line for yet. Pure data, no chess.js.
//   group = {id, side:'white'|'black', first, name, lineIds:[], defense?:true, prefix:[san]}
import { pgnToSan, slug } from './drills.js';

const listOf = (x, key) => (Array.isArray(x) ? x : (x && x[key]) || []);

// Black side: the lines are answers to White's openings, so the grouping is by the opening White plays.
export const BLACK_GROUPS = [
  { id: 'b-e4-italian', name: 'Italian Game', lineIds: ['b01', 'b02', 'b10', 'b03'] },
  { id: 'b-e4-ruy', name: 'Ruy Lopez', lineIds: ['b04', 'b05'] },
  { id: 'b-e4-scotch', name: 'Scotch Game', lineIds: ['b06', 'b11'] },
  { id: 'b-e4-four-knights', name: 'Four Knights Game', lineIds: ['b07', 'b13', 'b14'] },
  { id: 'b-e4-kings-gambit', name: "King's Gambit", lineIds: ['b08'] },
  { id: 'b-e4-vienna', name: 'Vienna Game', lineIds: ['b09', 'b12'] },
  { id: 'b-e4-bishops', name: "Bishop's Opening", lineIds: ['b15', 'b17'] },
  { id: 'b-e4-center', name: 'Center Game', lineIds: ['b16'] },
  { id: 'b-d4-qgd', name: "Queen's Gambit Declined", lineIds: ['d01', 'd02', 'd03'] },
  { id: 'b-d4-catalan', name: 'Catalan Opening', lineIds: ['d04'] },
  { id: 'b-d4-london', name: 'London System', lineIds: ['d05'] },
  { id: 'b-d4-colle', name: 'Colle System', lineIds: ['d06'] },
];

function commonPrefix(seqs) {
  if (!seqs.length) return [];
  const out = [];
  for (let i = 0; i < seqs[0].length; i++) {
    if (seqs.every(s => s[i] === seqs[0][i])) out.push(seqs[0][i]); else break;
  }
  return out;
}

export function openingGroups(repertoire, openingsTable) {
  const lines = listOf(repertoire, 'lines');
  const rows = listOf(openingsTable, 'rows').map(r => ({ r, moves: pgnToSan(r.pgn) }));
  const lineById = new Map(lines.map(l => [l.id, l]));
  const groups = [];
  const prefixOf = ids => commonPrefix(ids.map(id => lineById.get(id).moves));

  // White: by Black's reply
  const white = new Map();
  for (const l of lines.filter(l => l.side === 'white')) {
    const key = l.moves[0] + '|' + l.moves[1];
    if (!white.has(key)) white.set(key, { first: l.moves[0], reply: l.moves[1], lineIds: [] });
    white.get(key).lineIds.push(l.id);
  }
  for (const w of white.values()) {
    const row = rows.find(x => x.r.side === 'black' && x.moves.length === 2 && x.moves[0] === w.first && x.moves[1] === w.reply);
    // no exact [first, reply] row: use the family of the shortest table row that starts with those two moves, as
    // written, unless the rows under those two moves belong to several families (1.e4 e5: then "1...e5" stays)
    let name = row ? row.r.family : null;
    if (!name) {
      const under = rows.filter(x => x.moves[0] === w.first && x.moves[1] === w.reply);
      let best = null;
      for (const x of under) if (!best || x.moves.length < best.moves.length) best = x;
      name = best && new Set(under.map(x => x.r.family)).size === 1 ? best.r.family : `1...${w.reply}`;
    }
    groups.push({
      id: `w-${w.first}-${w.reply}`, side: 'white', first: w.first, name,
      lineIds: w.lineIds, prefix: prefixOf(w.lineIds),
    });
  }

  // Black: fixed table
  for (const b of BLACK_GROUPS) {
    const ids = b.lineIds.filter(id => lineById.has(id));
    if (!ids.length) continue;
    const prefix = prefixOf(ids);
    groups.push({ id: b.id, side: 'black', first: prefix[0], name: b.name, lineIds: ids, prefix });
  }

  // Table openings without a line yet
  for (const { r, moves } of rows) {
    const first = moves[0];
    let defense = false;
    if (r.side === 'black') {
      const e4 = first === 'e4' && moves[1] !== 'e5';
      const d4 = first === 'd4' && !(moves[1] === 'd5' && moves[2] === 'c4' && moves[3] === 'e6'); // that one is the QGD group
      if (!e4 && !d4) continue;
      defense = true;
    } else if (first !== 'c4' && first !== 'Nf3') continue;
    const g = { id: 'n-' + slug(r.family), side: defense ? 'black' : 'white', first, name: r.family, lineIds: [], prefix: moves };
    if (defense) g.defense = true;
    groups.push(g);
    // Black also has to answer White's flank first moves (1.c4, 1.Nf3): one entry each, named as the table names the move
    if (!defense && moves.length === 1) {
      groups.push({ id: `b-${first.toLowerCase()}-${slug(r.family)}`, side: 'black', first, name: r.family, lineIds: [], prefix: moves });
    }
  }
  return groups;
}

/** Table rows that begin with the group's first two plies (shown as written). */
export function recognitionRows(group, openingsTable) {
  const head = group.prefix.slice(0, 2);
  return listOf(openingsTable, 'rows').filter(r => {
    const m = pgnToSan(r.pgn);
    return head.every((s, i) => m[i] === s);
  });
}

/**
 * The openings index, per side: what you meet apart from what you could play yourself. Empty lists are left out; groups
 * keep their order (the screen groups each list by first move).
 *   white: 'Defenses you meet' (w-* groups: Black's replies to your 1.e4), 'Other first moves' (other White groups)
 *   black: 'Openings you meet' (White's systems), 'Defenses you could play' (defense groups)
 */
export function indexLists(groups, side) {
  const mine = groups.filter(g => g.side === side);
  const lists = side === 'black'
    ? [{ title: 'Openings you meet', groups: mine.filter(g => !g.defense) }, { title: 'Defenses you could play', groups: mine.filter(g => g.defense) }]
    : [{ title: 'Defenses you meet', groups: mine.filter(g => g.id.startsWith('w-')) }, { title: 'Other first moves', groups: mine.filter(g => !g.id.startsWith('w-')) }];
  return lists.filter(l => l.groups.length);
}
