// Mechanical conversion of the content files into drills and modules. No chess.js needed here.
// Content text is never rewritten: only restructured (pgn -> SAN array, familyChoices built from the table).

export const TYPE_CHOICES = ['gambit', 'system', 'classical', 'hypermodern', 'universal'];
export const DRILL_TYPES = ['tactic', 'mate', 'endgame', 'openingRecognition', 'openingIntent', 'repertoire', 'ownGame'];

export const MODULE_TITLES = {
  m1: 'Tactics fundamentals',
  m2: 'Checkmate patterns',
  m3: 'Endgame essentials',
  m4: 'Openings and repertoire',
  own: 'From your games',
};

const listOf = (x, key) => (Array.isArray(x) ? x : (x && x[key]) || []);

export function slug(s) {
  return String(s)
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** "1. e4 e5 2. Nf3" -> ["e4","e5","Nf3"] (also tolerates "1...e5" and result tokens). */
export function pgnToSan(pgn) {
  return String(pgn)
    .replace(/\{[^}]*\}/g, ' ')
    .split(/\s+/)
    .map(t => t.replace(/^\d+\.(\.\.)?/, ''))
    .filter(t => t && !/^\d+\.+$/.test(t) && !/^(1-0|0-1|1\/2-1\/2|\*)$/.test(t));
}

// deterministic PRNG (FNV-1a hash -> mulberry32)
export function hashStr(str) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619) >>> 0; }
  return h >>> 0;
}
export function seededRng(seedStr) {
  let a = hashStr(seedStr);
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffled(arr, rng) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(rng() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}

// ---------- puzzles ----------

export function puzzleModuleNumber(p) {
  const sel = p.sel || [];
  if (sel.includes('pawnEndgame') || sel.includes('rookEndgame')) return 3;
  return p.module;
}

export function puzzleToDrill(p) {
  const mod = puzzleModuleNumber(p);
  return {
    id: 'p:' + p.id,
    moduleId: 'm' + mod,
    type: mod === 2 ? 'mate' : 'tactic',
    tags: (p.sel || []).slice(),
    difficulty: p.rating,
    payload: { fen: p.fen, moves: p.moves.slice(), rating: p.rating, themes: (p.themes || []).slice() },
  };
}

// ---------- endgames ----------

export function endgameToDrill(e) {
  const rook = /rook/i.test(e.family || '');
  return {
    id: e.id,
    moduleId: 'm3',
    type: 'endgame',
    tags: [rook ? 'rookEndgame' : 'pawnEndgame'],
    difficulty: null,
    payload: {
      fen: e.fen, goal: e.goal, accepted: e.accepted.slice(), plausible: (e.plausible || []).slice(),
      strict: !!e.strict, line: e.line.slice(), note: e.note, verification: e.verification, source: e.source,
      title: e.title, family: e.family, sideToMove: e.sideToMove,
    },
  };
}

// ---------- opening recognition ----------

export function familyChoicesFor(row, rows, id) {
  const sides = new Map();
  for (const r of rows) {
    if (!sides.has(r.family)) sides.set(r.family, new Set());
    sides.get(r.family).add(r.side);
  }
  const others = [...sides.keys()].filter(f => f !== row.family);
  const rng = seededRng(id);
  const same = shuffled(others.filter(f => sides.get(f).has(row.side)), rng);
  const diff = shuffled(others.filter(f => !sides.get(f).has(row.side)), rng);
  const picks = [...same, ...diff].slice(0, 3);
  return shuffled([row.family, ...picks], rng);
}

export function recognitionToDrill(row, rows) {
  const id = 'or:' + row.eco + '-' + slug(row.tsvName);
  return {
    id,
    moduleId: 'm4',
    type: 'openingRecognition',
    // no player-type tag: only the family is graded, so tag stats like "Gambit 40%" would measure family recall
    tags: ['openingRecognition'],
    difficulty: null,
    payload: {
      moves: pgnToSan(row.pgn),
      family: row.family,
      familyChoices: familyChoicesFor(row, rows, id),
      playerType: row.playerType,
      typeChoices: TYPE_CHOICES.slice(),
      aim: row.aim,
      side: row.side,
      name: row.tsvName,
    },
  };
}

// ---------- opening intent ----------

export function intentToDrill(q) {
  return {
    id: q.id,
    moduleId: 'm4',
    type: 'openingIntent',
    tags: ['openingIntent', q.playerType],
    difficulty: null,
    payload: {
      moves: q.moves.slice(), question: q.question, choices: q.choices.slice(), answer: q.answer, explanation: q.explanation,
    },
  };
}

/** Which side the question speaks to: "You are Black..." -> 'black'. Defaults to white. */
export function intentOrientation(question) {
  const m = /You are (White|Black)/i.exec(question || '');
  return m && m[1].toLowerCase() === 'black' ? 'black' : 'white';
}

// ---------- repertoire ----------

export function repertoireToDrill(l) {
  return {
    id: l.id,
    moduleId: 'm4',
    type: 'repertoire',
    tags: ['repertoire', l.side],
    difficulty: null,
    payload: { side: l.side, moves: l.moves.slice(), note: l.note, against: l.against },
  };
}

// ---------- whole game ----------

export function buildDrills(content) {
  const puzzles = listOf(content.puzzles, 'puzzles');
  const endgames = listOf(content.endgames, 'items');
  const intent = listOf(content.intent, 'questions');
  const openings = listOf(content.openings, 'rows');
  const repertoire = listOf(content.repertoire, 'lines');
  return [
    ...puzzles.map(puzzleToDrill),
    ...endgames.map(endgameToDrill),
    ...openings.map(r => recognitionToDrill(r, openings)),
    ...intent.map(intentToDrill),
    ...repertoire.map(repertoireToDrill),
  ];
}

export function buildModules(content, drills) {
  const cards = listOf(content.lessonCards, 'cards');
  const mods = [1, 2, 3, 4].map(n => {
    const id = 'm' + n;
    return {
      id,
      title: MODULE_TITLES[id],
      level: 'adult',
      lessonCard: cards.find(c => c.module === n) || null,
      drillIds: drills.filter(d => d.moduleId === id).map(d => d.id),
    };
  });
  // Drills made from the user's own games (src/chess/owndrills.js). Standalone: always open, outside the unlock
  // chain, never mastered; its drills come from the saved record (game.setUserDrills), not from content.
  mods.push({ id: 'own', title: MODULE_TITLES.own, short: 'Your games', level: 'adult', lessonCard: null, drillIds: [], standalone: true });
  return mods;
}

/** eligible(drill, settings): puzzles only inside the user's rating band; everything else always. */
export function eligible(drill, settings) {
  if (drill.type !== 'tactic' && drill.type !== 'mate') return true;
  const band = settings && settings.puzzleBand;
  if (!band || typeof band.min !== 'number' || typeof band.max !== 'number') return true;
  return drill.difficulty >= band.min && drill.difficulty <= band.max;
}
