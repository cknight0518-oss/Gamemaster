// Content gap report (change list item 10). Pure Node, no network, deterministic: the same content files always give the
// same Markdown. Writes docs/gap-report-2026-12-03.md.   node tools/gap_report.mjs
// It reports what is missing; it never writes chess content. Candidate sources come from "Gamemaster lesson sources"
// (Dec 3, 2026) and are matched by topic only: nothing here was fetched or checked.
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createChessGame } from '../src/chess/index.js';

export const THIN = 100; // a slot with fewer characters than this is listed as thin (e.g. a lone "Theory table" heading)
const NONE = 'no candidate in the sources doc';

// ---------- pure counting functions (unit tested) ----------

const filled = s => typeof s === 'string' && s.trim().length > 0;

/** Concepts whose teaching text or worked example is missing. Opening concepts ("op:") are covered by slotGaps instead. */
export function conceptGaps(concepts, motifs, moduleCards) {
  const motifById = new Map(((motifs && motifs.motifs) || []).map(m => [m.id, m]));
  const out = [];
  for (const c of concepts) {
    if (c.kind === 'opening') continue;
    let text, examples;
    if (c.kind === 'motif') {
      const m = motifById.get(c.motifId || c.id);
      text = !!(m && filled(m.body)) || filled(c.text);
      examples = ((m && m.examples) || []).length + (c.examples || []).length;
    } else {
      const card = moduleCards && moduleCards.get(c.moduleId);
      const paras = (c.cardParagraphs || []).length && card && filled(card.body);
      text = !!paras || filled(c.text);
      examples = (c.examples || []).length;
    }
    if (!text || !examples) out.push({ id: c.id, title: c.title, moduleId: c.moduleId, noText: !text, noExample: !examples });
  }
  return out;
}

/**
 * Per opening group (lessons = content/opening_lessons.json, version 2; lineMoves = {lineId: [san]}): the overview's state
 * ('empty' unless both about and plan are written, 'thin' when either is under THIN characters), whether Wikibooks text is
 * shown, and per line the notes written against the line's plies, whether it has chapters, and its deviations.
 */
export function slotGaps(groups, lessons, lineMoves = {}) {
  const all = (lessons && lessons.openings) || {};
  return groups.map(g => {
    const L = all[g.id] || {};
    const ov = L.overview || {};
    const overview = !(filled(ov.about) && filled(ov.plan)) ? 'empty'
      : (ov.about.trim().length < THIN || ov.plan.trim().length < THIN) ? 'thin' : 'ok';
    const perLine = g.lineIds.map(id => {
      const l = (L.lines || {})[id] || {};
      return {
        id, notes: Object.values(l.notes || {}).filter(filled).length, plies: (lineMoves[id] || []).length,
        chapters: Array.isArray(l.chapters) && l.chapters.length > 0, deviations: (l.deviations || []).length,
      };
    });
    return { id: g.id, name: g.name, side: g.side, first: g.first, lines: g.lineIds.length, overview, wikibooks: !!(L.wikibooks && filled(L.wikibooks.text)), perLine };
  });
}

/** Totals over slotGaps rows. */
export function slotTotals(rows) {
  const t = { groups: rows.length, overviewOk: 0, overviewThin: 0, wikibooks: 0, notes: 0, plies: 0, lines: 0, chaptered: 0, deviations: 0 };
  for (const r of rows) {
    if (r.overview === 'ok') t.overviewOk++; else if (r.overview === 'thin') t.overviewThin++;
    if (r.wikibooks) t.wikibooks++;
    for (const l of r.perLine) { t.lines++; t.notes += l.notes; t.plies += l.plies; if (l.chapters) t.chaptered++; t.deviations += l.deviations; }
  }
  return t;
}

const THEMED = new Set(['tactic', 'mate']);

/** The motif a puzzle drill belongs to for hints (the first motif lesson whose id is among its tags), or null. */
function motifOf(drill, motifs) {
  const list = (motifs && motifs.motifs) || [];
  return list.find(m => (drill.tags || []).includes(m.id)) || null;
}

/**
 * Hint and explanation coverage by drill category (mirrors renderer.js: puzzles get the motif's missTip as hint and
 * explanation; endgames and repertoire lines show their note after a miss; recognition shows the table's aim; intent
 * questions have their explanation field; multiple choice has no hint step; own-game drills are written at runtime).
 * Returns [{category, theme, drills, hint, explanation, hintApplies}] where hint/explanation count drills with written content.
 */
export function hintCoverage(drills, motifs) {
  const rows = new Map();
  const bump = (category, theme, hasHint, hasExpl, hintApplies) => {
    const key = category + '|' + theme;
    if (!rows.has(key)) rows.set(key, { category, theme, drills: 0, hint: 0, explanation: 0, hintApplies });
    const r = rows.get(key);
    r.drills++; if (hasHint) r.hint++; if (hasExpl) r.explanation++;
  };
  for (const d of drills) {
    const p = d.payload || {};
    if (THEMED.has(d.type)) {
      const m = motifOf(d, motifs);
      const tip = !!(m && filled(m.missTip));
      bump(d.type, m ? m.id : ((d.tags || [])[0] || 'untagged'), tip, tip, true);
    } else if (d.type === 'endgame') bump('endgame', '-', false, filled(p.note), true);
    else if (d.type === 'repertoire') bump('repertoire', '-', false, filled(p.note), true);
    else if (d.type === 'openingRecognition') bump('openingRecognition', '-', false, filled(p.aim), false);
    else if (d.type === 'openingIntent') bump('openingIntent', '-', false, filled(p.explanation), false);
    else if (d.type === 'ownGame') bump('ownGame', '-', false, false, true);
  }
  return [...rows.values()].sort((a, b) => a.category.localeCompare(b.category) || a.theme.localeCompare(b.theme));
}

/** Sum hintCoverage rows per category: {category: {drills, hint, explanation, hintApplies}}. */
export function categoryTotals(rows) {
  const out = {};
  for (const r of rows) {
    const t = out[r.category] || (out[r.category] = { drills: 0, hint: 0, explanation: 0, hintApplies: r.hintApplies });
    t.drills += r.drills; t.hint += r.hint; t.explanation += r.explanation;
  }
  return out;
}

/** Groups with 0 or 1 lines, by side: [{id, name, side, first, lines}] in group order. */
export function thinGroups(groups) {
  return groups.filter(g => g.lineIds.length <= 1).map(g => ({ id: g.id, name: g.name, side: g.side, first: g.first, lines: g.lineIds.length }));
}

/** Drills with no concept (should be none) or no content, for the headline. */
export function untaggedDrills(drills) {
  return drills.filter(d => !d.conceptId && d.moduleId !== 'own' && !d.user).length;
}

// ---------- source candidates (from the lesson sources doc, matched by topic) ----------

const ITALIAN = 'Wikibooks Italian Game, Giuoco Piano and Two Knights pages';
export const GROUP_SOURCES = {
  'w-e4-e5': 'Wikibooks 1.e4 e5 2.Nf3 page, Italian Game, Giuoco Piano, Two Knights (already used for the lesson text)',
  'w-e4-c5': 'Wikibooks Sicilian page and Alapin (2.c3) page; Blue Book (Staunton) for older Sicilian theory',
  'w-e4-e6': 'Wikibooks French page; Blue Book (Staunton) French section',
  'w-e4-c6': 'Wikibooks Caro-Kann page',
  'w-e4-d5': 'Wikibooks Scandinavian page; Blue Book (Staunton), where it is the Centre Counter',
  'w-e4-d6': NONE,
  'w-e4-g6': NONE,
  'w-e4-Nf6': NONE,
  'b-e4-italian': ITALIAN + ', read from Black\'s side',
  'b-e4-ruy': 'Wikibooks Ruy Lopez page',
  'b-e4-scotch': 'Wikibooks Scotch page (named in the sources doc as not yet found: URL not opened)',
  'b-e4-four-knights': 'Wikibooks Three/Four Knights (3.Nc3) page',
  'b-e4-kings-gambit': "Wikibooks King's Gambit pages (exist per the sources doc; URLs not opened)",
  'b-e4-vienna': 'Wikibooks Vienna (2.Nc3 Nf6) page',
  'b-d4-qgd': "Wikibooks Queen's Gambit and Queen's Gambit Declined pages",
  'b-d4-catalan': 'none, left unsourced on purpose',
  'b-d4-london': 'Wikibooks London page (named in the sources doc as not yet found: URL not opened)',
  'b-d4-colle': 'Wikibooks Colle page (named in the sources doc as not yet found: URL not opened)',
  'n-french-defense': 'Wikibooks French page (covers both sides); Blue Book (Staunton)',
  'n-caro-kann-defense': 'Wikibooks Caro-Kann page (covers both sides)',
  'n-scandinavian-defense': 'Wikibooks Scandinavian page (covers both sides); Blue Book (Staunton), Centre Counter',
  'n-sicilian-defense': 'Wikibooks Sicilian page (covers both sides); Blue Book (Staunton)',
  'n-queens-gambit-accepted': "Wikibooks Queen's Gambit page (a QGA page is not listed in the sources doc)",
};
const LINE_SOURCE_NOTE = 'Lichess opening explorer (terms unverified; pull at build time) and Wikibooks theory tables, after Chris picks the defense';
/** Needs a checked source before it is relied on: lesson text exists but is not specific to the group. */
export const NEEDS_CHECK = {
  'n-queens-gambit-accepted': "recognition is the generic Queen's Gambit (2.c4) page text, not a QGA page",
};

export function sourceFor(id) { return Object.prototype.hasOwnProperty.call(GROUP_SOURCES, id) ? GROUP_SOURCES[id] : NONE; }

// ---------- report ----------

const SOURCES_FOR = {
  concept: {
    'm3-kp-special': 'Capablanca, Chess Fundamentals (endings chapters; already in the project); Freeborough "Chess endings" (HathiTrust)',
    'm3-kp-defend': 'Capablanca, Chess Fundamentals; Freeborough "Chess endings" (HathiTrust)',
    'm3-lucena': 'Capablanca, Chess Fundamentals; Freeborough "Chess endings" (HathiTrust)',
    'm3-rook-defend': 'Capablanca, Chess Fundamentals; Freeborough "Chess endings" (HathiTrust)',
    'm3-kp-win': 'Capablanca, Chess Fundamentals; Freeborough "Chess endings" (HathiTrust)',
    'm4-principles': 'Capablanca, Lasker (both in the project), Mason',
    'm4-types': 'chess-openings TSVs + openings_table.json (already in the project) for worked examples; no book source for the player-type labels (teaching conventions)',
  },
};
const sourceForConcept = id => SOURCES_FOR.concept[id] || 'Capablanca, Lasker (both in the project), Mason';

const yn = s => (s === 'ok' ? 'ok' : s === 'thin' ? 'thin' : '-');
const esc = s => String(s).replace(/\|/g, '/');
const pct = (n, t) => (t ? Math.round((100 * n) / t) + '%' : '-');
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Build every section's data and the Markdown. content = the parsed content files (as createChessGame takes them). */
export function buildReport(content) {
  const game = createChessGame(content);
  const cards = new Map(((Array.isArray(content.lessonCards) ? content.lessonCards : (content.lessonCards && content.lessonCards.cards) || []))
    .map(c => ['m' + c.module, c]));
  const cg = conceptGaps(game.concepts, game.motifLessons, cards);
  const repLines = Array.isArray(content.repertoire) ? content.repertoire : content.repertoire.lines;
  const sg = slotGaps(game.openingGroups, content.openingLessons, Object.fromEntries(repLines.map(l => [l.id, l.moves])));
  const st = slotTotals(sg);
  const hc = hintCoverage(game.drills, game.motifLessons);
  const ct = categoryTotals(hc);
  const tg = thinGroups(game.openingGroups);
  const stats = {
    concepts: game.concepts.filter(c => c.kind !== 'opening').length, conceptGaps: cg.length,
    noText: cg.filter(c => c.noText).length, noExample: cg.filter(c => c.noExample).length,
    groups: sg.length, overviewsWritten: st.overviewOk, notes: st.notes, plies: st.plies,
    groupsNoLines: tg.filter(g => !g.lines).length, groupsOneLine: tg.filter(g => g.lines === 1).length,
    drills: game.drills.length, drillsNoConcept: untaggedDrills(game.drills),
  };
  const L = [];
  const p = s => L.push(s);

  p('# Gamemaster content gap report, 2026-12-03');
  p('');
  p('Made by `node tools/gap_report.mjs` from the content files. It lists gaps only; no chess content was written. Sources are candidates from "Gamemaster lesson sources" matched by topic: none fetched or checked.');
  p('');
  p('## Headline');
  p('');
  p('| What | Count |');
  p('|---|---|');
  p(`| Concepts missing text or a worked example | ${stats.conceptGaps} of ${stats.concepts} |`);
  p(`| Opening overviews written | ${st.overviewOk} of ${st.groups} (+${st.overviewThin} thin) |`);
  p(`| Opening move notes written | ${st.notes} of ${st.plies} plies, ${st.chaptered} of ${st.lines} lines with chapters |`);
  p(`| Opening groups with no lines | ${stats.groupsNoLines} of ${stats.groups} |`);
  p(`| Opening groups with one line | ${stats.groupsOneLine} of ${stats.groups} |`);
  const hintable = Object.values(ct).filter(t => t.hintApplies);
  const hintDrills = hintable.reduce((a, t) => a + t.drills, 0), hintDone = hintable.reduce((a, t) => a + t.hint, 0);
  const allDrills = Object.values(ct).reduce((a, t) => a + t.drills, 0), explDone = Object.values(ct).reduce((a, t) => a + t.explanation, 0);
  p(`| Drills with a written hint | ${hintDone} of ${hintDrills} that have a hint step |`);
  p(`| Drills with a written explanation | ${explDone} of ${allDrills} |`);
  p(`| Content drills with no concept | ${stats.drillsNoConcept} of ${stats.drills} |`);
  p('');

  p('## 1. Concepts');
  p('');
  p('A concept needs teaching text and at least one worked example. Motif concepts take both from content/motif_lessons.json; card concepts from lesson_cards.json paragraphs or their own text. Opening concepts are under section 2.');
  p('');
  if (!cg.length) p('None missing.');
  else {
    p('| Concept | Missing |');
    p('|---|---|');
    for (const c of cg) p(`| ${esc(c.title)} (${c.id}) | ${[c.noText ? 'text' : '', c.noExample ? 'example' : ''].filter(Boolean).join(' + ')} |`);
    p('');
    p('Sources:');
    p('');
    for (const c of cg) p(`- ${c.id}: ${sourceForConcept(c.id)}`);
  }
  p('');

  p('## 2. Opening lessons');
  p('');
  p(`${sg.length} groups, lesson format version 2. Overview: "ok" when both "What it is" and "Your plan" are written (each ${THIN}+ characters), "thin" when shorter, "-" when missing. Wikibooks: the recognition text shown under "Read more from Wikibooks". Notes: moves with a note / plies, over the group's lines. Chapters: lines cut into chapters / lines. Deviations: count over the lines.`);
  p('');
  const sum = (r, k) => r.perLine.reduce((a, l) => a + (typeof l[k] === 'boolean' ? (l[k] ? 1 : 0) : l[k]), 0);
  for (const side of ['white', 'black']) {
    p(`### ${side === 'white' ? 'You play White' : 'You play Black'}`);
    p('');
    p('| Group | Overview | Wikibooks | Notes | Chapters | Deviations |');
    p('|---|---|---|---|---|---|');
    for (const r of sg.filter(x => x.side === side)) {
      const lines = r.lines ? [`${sum(r, 'notes')}/${sum(r, 'plies')}`, `${sum(r, 'chapters')}/${r.lines}`, String(sum(r, 'deviations'))] : ['no lines', 'no lines', '-'];
      p(`| ${esc(r.name)} (${r.first}) | ${yn(r.overview)} | ${r.wikibooks ? 'yes' : '-'} | ${lines.join(' | ')} |`);
    }
    p('');
  }
  p('Source for the overview, chapters, notes and deviations: written by Claude (marked "* Written by Claude." on screen), every line and deviation checked by `tools/check_lines.mjs` first.');
  p('');
  const needs = sg.filter(r => NEEDS_CHECK[r.id]);
  if (needs.length) {
    p('**Needs a checked source:** ' + needs.map(r => `${r.name} (${NEEDS_CHECK[r.id]})`).join('; ') + '.');
    p('');
  }

  p('## 3. Hints and explanations');
  p('');
  p('Hint = first wrong move. Explanation = after the second wrong move. "Written" means the content files supply text (motif missTip, endgame and repertoire notes, the table aim, the intent explanation). Everything else is mechanical: the checker\'s flags and facts and the engine\'s numbers.');
  p('');
  p('| Category | Drills | Written hint | Written explanation |');
  p('|---|---|---|---|');
  const catOrder = ['tactic', 'mate', 'endgame', 'repertoire', 'openingRecognition', 'openingIntent', 'ownGame'];
  for (const c of catOrder) {
    const t = ct[c];
    if (!t) continue;
    const hintCell = !t.hintApplies ? 'n/a (multiple choice)' : `${t.hint} (${pct(t.hint, t.drills)})`;
    const explCell = c === 'ownGame' ? 'n/a (made from your game)' : `${t.explanation} (${pct(t.explanation, t.drills)})`;
    p(`| ${c} | ${t.drills} | ${hintCell} | ${explCell} |`);
  }
  p('');
  p('Mechanical only (no written text) = drills minus written. By theme for tactic and mate:');
  p('');
  p('| Theme | Drills | Written | Mechanical only |');
  p('|---|---|---|---|');
  for (const r of hc.filter(x => THEMED.has(x.category))) p(`| ${r.category}: ${r.theme} | ${r.drills} | ${r.hint} | ${r.drills - r.hint} |`);
  p('');
  const missing = hc.filter(x => THEMED.has(x.category) && x.hint < x.drills);
  if (missing.length) {
    p('Themes with puzzles but no written tip: ' + missing.map(x => `${x.theme} (${x.drills - x.hint})`).join(', ') + '. Source: engine and checker output only; the sources doc has no hint text (book text where it covers the position).');
  } else {
    p('Every tactic and mate puzzle belongs to a motif with a written tip, but the tip is one sentence per motif, not per position. Per-position hints and explanations would need book text that covers the position; the sources doc offers none beyond engine and checker output.');
  }
  p('');
  p('Endgames, repertoire lines, recognition and intent questions already carry written notes, so their gap is the hint step: for endgames and repertoire it is mechanical only ("Look for a check" and similar). Source: none in the sources doc.');
  p('');

  p('## 4. Lines per defense or opening');
  p('');
  p('Groups with 0 or 1 lines. Practice varies between lines only where a group has more than one (items 4 and 5).');
  p('');
  for (const side of ['white', 'black']) {
    p(`### ${side === 'white' ? 'You play White' : 'You play Black'}`);
    p('');
    const rows = tg.filter(g => g.side === side);
    if (!rows.length) { p('None.'); p(''); continue; }
    p('| Group | Lines |');
    p('|---|---|');
    for (const g of rows) p(`| ${esc(g.name)} (${g.first}) | ${g.lines === 0 ? 'none' : 'one'} |`);
    p('');
  }
  const multi = game.openingGroups.filter(g => g.lineIds.length > 1).map(g => `${g.name} (${g.lineIds.length})`);
  p(`Groups with more than one line (these vary): ${multi.join(', ') || 'none'}.`);
  p('');
  p('Source for more lines: ' + LINE_SOURCE_NOTE + '. Defenses with no Wikibooks page in the sources doc: ' + [...new Set(tg.filter(g => sourceFor(g.id) === NONE).map(g => g.name))].join(', ') + '.');
  p('');
  const markdown = L.join('\n').replace(/\n+$/, '') + '\n';
  return { markdown, stats, conceptGaps: cg, slotGaps: sg, hintRows: hc, categoryTotals: ct, thinGroups: tg };
}

// ---------- command line ----------

function readContent() {
  const read = f => JSON.parse(fs.readFileSync(new URL('../content/' + f, import.meta.url), 'utf8'));
  return {
    puzzles: read('gamemaster_puzzles.json'), endgames: read('endgames.json'), intent: read('intent_questions.json'),
    lessonCards: read('lesson_cards.json'), openings: read('openings_table.json'), repertoire: read('repertoire.json'),
    motifs: read('motif_lessons.json'), concepts: read('concepts.json'), openingLessons: read('opening_lessons.json'),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const r = buildReport(readContent());
  const out = fileURLToPath(new URL('../docs/gap-report-2026-12-03.md', import.meta.url));
  fs.mkdirSync(new URL('../docs/', import.meta.url), { recursive: true });
  fs.writeFileSync(out, r.markdown);
  console.log('wrote ' + out);
  console.log(JSON.stringify(r.stats));
}
