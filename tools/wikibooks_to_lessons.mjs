// Fills content/opening_lessons.json from content/gamemaster_wikibooks_openings.txt (Wikibooks, Chess Opening Theory,
// CC BY-SA). The text is copied as written; only wiki markup is stripped. Nothing is summarised or invented.
//   node tools/wikibooks_to_lessons.mjs
// Idempotent: it rewrites only the slots it filled before (or that are empty) and the per-group `sources`; objectives and
// counters are never touched (they stay for the user to write).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { openingGroups } from '../src/chess/openings.js';

/** Groups that must stay without a Wikibooks source, with the reason (reported by the tool). */
export const NO_PAGE = {
  'b-d4-catalan': 'the file has no Catalan page (only a theory-table row on the Queen\'s Gambit Declined page)',
};

/** Groups whose recognition is one named section of their page, not its first section (chosen by the user, 2026-12-03). */
export const RECOGNITION_SECTION = {
  'n-queens-gambit-accepted': 'Accept the gambit', // the 2. c4 page's paragraph on 2...dxc4
};

const DROP_HEADINGS = new Set(['references', 'see also', 'external links', 'further reading', 'notes', 'footnotes']);
const decode = s => s.replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
const lastPart = a => String(a).replace(/^:/, '').replace(/^(?:w|wikipedia):/i, '').split('/').filter(Boolean).pop() || String(a);

/** Wiki markup to plain text: links to their label, bold/italic and templates/tags removed, bullets kept as "• ". */
export function wikiToPlain(src) {
  let s = String(src == null ? '' : src).replace(/\r\n?/g, '\n');
  s = s.replace(/<!--[\s\S]*?-->/g, '');
  s = s.replace(/<ref\b[^>]*\/>/gi, '').replace(/<ref\b[^>]*>[\s\S]*?<\/ref>/gi, '');
  // theory tables: keep a row only when it parses cleanly (a name and/or a real move list, no "..." placeholders)
  s = s.replace(/\{\{\s*Chess\/theory table\s*\n([\s\S]*?)\n\}\}/gi, (m, body) => {
    const rows = {};
    for (const mm of body.matchAll(/^\|(name|line)(\d+)\s*=(.*)$/gim)) (rows[mm[2]] = rows[mm[2]] || {})[mm[1].toLowerCase()] = mm[3].trim();
    const out = [];
    for (const k of Object.keys(rows).sort((a, b) => a - b)) {
      const name = (rows[k].name || '').replace(/<br\s*\/?>/gi, ' ').replace(/<[^>]*>/g, '').replace(/\s+/g, ' ').replace(/\{\{[^{}]*\}\}/g, '').trim();
      const line = (rows[k].line || '').trim();
      if (!line || /\.\.\.\s+\.\.\.|\.\.\.\s*$/.test(line) || /\{\{|\[\[/.test(line)) continue;
      out.push('* ' + (name ? name + ': ' : '') + line);
    }
    return out.length ? '\n' + out.join('\n') + '\n' : '';
  });
  s = s.replace(/(^|\n)'''[^'\n]*'''[ \t]*\n(?=\s*<table)/g, '$1'); // the bold label of a dropped grid
  s = s.replace(/<table\b[\s\S]*?<\/table>/gi, '').replace(/\{\|[\s\S]*?\n\|\}/g, '');
  while (/\{\{[^{}]*\}\}/.test(s)) s = s.replace(/\{\{[^{}]*\}\}/g, '');
  s = s.replace(/__[A-Z]+__/g, '');
  s = s.replace(/<br\s*\/?>/gi, ' ').replace(/<\/?[a-zA-Z][^>\n]*>/g, '');
  s = s.replace(/^\[\[(?!w:|wikipedia:)[a-z-]{2,12}:[^\]|]*\]\]\s*$/gm, '');
  s = s.replace(/\[\[(?:Category|File|Image):[^\]]*\]\]/gi, '');
  s = s.replace(/\[\[([^\[\]|]*)(?:\|([^\[\]]*))?\]\]/g, (m, a, b) => (b && b.trim() ? b : lastPart(a)));
  s = s.replace(/\[(?:https?:)?\/\/[^\s\]]+\s+([^\]]+)\]/g, '$1').replace(/\[(?:https?:)?\/\/[^\s\]]+\]/g, '');
  s = s.replace(/^(={2,6})\s*(.*?)\s*\1[ \t]*$/gm, '$2');
  s = s.replace(/'{2,5}/g, '');
  s = s.replace(/^[ \t]*[*#]+[ \t]*/gm, '• ').replace(/^[;:]+[ \t]*/gm, '');
  s = decode(s);
  s = s.split('\n').map(l => l.replace(/[ \t]+$/, '').replace(/^[ \t]+/, '')).filter(l => l !== '•').join('\n');
  return s.replace(/\n{3,}/g, '\n\n').trim();
}

/** The file's pages: [{page, url, revision, title, sections:[{heading, level, text}]}]. Section text is plain text;
 *  the page header template and the References / See also sections are dropped; empty sections are dropped. */
export function parseWikibooks(text) {
  const src = String(text).replace(/\r\n?/g, '\n');
  const re = /^={20,}\nPAGE: (.*)\nURL: (.*)\nRevision: (.*)\n={20,}\n/gm;
  const heads = [...src.matchAll(re)];
  return heads.map((m, i) => {
    const body = src.slice(m.index + m[0].length, i + 1 < heads.length ? heads[i + 1].index : src.length);
    const parts = body.split(/^(={2,6})[ \t]*(.*?)[ \t]*\1[ \t]*$/m); // pre, eq, heading, text, eq, heading, text ...
    const sections = [];
    for (let k = 1; k < parts.length; k += 3) {
      const heading = wikiToPlain(parts[k + 1]);
      if (DROP_HEADINGS.has(heading.toLowerCase())) continue;
      const txt = wikiToPlain(parts[k + 2]);
      if (txt) sections.push({ heading, level: parts[k].length, text: txt });
    }
    return { page: m[1].trim(), url: m[2].trim(), revision: m[3].trim(), title: sections.length ? sections[0].heading : m[1].trim(), sections };
  });
}

/** "Chess Opening Theory/1. e4/1...e5/2. Nf3" to ['e4','e5','Nf3']. */
export function pageMoves(page) {
  return page.split('/').slice(1).map(seg => { const m = /^\d+\.{1,3}\s*(.+)$/.exec(seg.trim()); return m ? m[1].trim() : seg.trim(); });
}

const isPrefix = (a, b) => a.length <= b.length && a.every((x, i) => b[i] === x);

/** The deepest page whose moves are the start of (or equal to) `moves`, or null. */
export function deepestPage(pages, moves) {
  let best = null;
  for (const p of pages) if (p.moves.length && isPrefix(p.moves, moves) && (!best || p.moves.length > best.moves.length)) best = p;
  return best;
}

const sectionText = secs => secs.map(s => s.heading + '\n\n' + s.text).join('\n\n');

/** Fills `lessons` (the parsed opening_lessons.json) in place. Returns a report. */
export function fillLessons(lessons, groups, repertoire, pages) {
  const lineList = Array.isArray(repertoire) ? repertoire : repertoire.lines;
  const lineMoves = new Map(lineList.map(l => [l.id, l.moves]));
  const ps = pages.map(p => ({ ...p, moves: pageMoves(p.page) }));
  const report = { groups: {}, empty: [], unmatched: [] };
  for (const g of groups) {
    const entry = lessons.openings[g.id];
    if (!entry) continue;
    const owned = new Set(((entry.sources || []).flatMap(s => s.slots || [])));
    const mayWrite = (slot, cur) => !cur || owned.has(slot);
    const used = new Map(); // page -> {page, url, revision, title, slots}
    const use = (p, slot) => {
      if (!used.has(p.page)) used.set(p.page, { page: p.page, url: p.url, revision: p.revision, title: p.title, slots: [] });
      used.get(p.page).slots.push(slot);
    };
    const note = { recognition: null, mainLines: {} };
    // reset what this tool filled earlier, so a rerun is exact
    if (owned.has('recognition')) entry.recognition = '';
    for (const id of Object.keys(entry.mainLines || {})) if (owned.has('mainLines.' + id)) entry.mainLines[id] = '';
    let recPage = null;
    if (!NO_PAGE[g.id]) {
      recPage = deepestPage(ps, g.prefix);
      const recSec = recPage && (RECOGNITION_SECTION[g.id]
        ? recPage.sections.find(s => s.heading === RECOGNITION_SECTION[g.id])
        : recPage.sections[0]);
      if (recSec && mayWrite('recognition', entry.recognition)) {
        entry.recognition = recSec.text;
        use(recPage, 'recognition'); note.recognition = recPage.page;
      } else recPage = null;
      for (const id of g.lineIds) {
        const p = deepestPage(ps, lineMoves.get(id) || []);
        if (!p || !mayWrite('mainLines.' + id, entry.mainLines[id])) continue;
        const secs = p === recPage ? p.sections.slice(1) : p.sections;
        if (!secs.length) continue;
        entry.mainLines[id] = sectionText(secs);
        use(p, 'mainLines.' + id); note.mainLines[id] = p.page;
      }
    }
    const sources = [...used.values()];
    if (sources.length) entry.sources = sources; else delete entry.sources;
    report.groups[g.id] = note;
    if (!sources.length) report.unmatched.push(g.id + (NO_PAGE[g.id] ? ' (' + NO_PAGE[g.id] + ')' : ''));
    if (!entry.recognition) report.empty.push(g.id + ': recognition');
    for (const id of Object.keys(entry.mainLines)) if (!entry.mainLines[id]) report.empty.push(g.id + ': mainLines.' + id);
    if (!entry.objectives) report.empty.push(g.id + ': objectives');
    for (const id of Object.keys(entry.counters)) if (!entry.counters[id]) report.empty.push(g.id + ': counters.' + id);
  }
  return report;
}

function main() {
  const dir = new URL('../content/', import.meta.url);
  const read = f => fs.readFileSync(new URL(f, dir), 'utf8');
  const repertoire = JSON.parse(read('repertoire.json'));
  const groups = openingGroups(repertoire, JSON.parse(read('openings_table.json')));
  const lessons = JSON.parse(read('opening_lessons.json'));
  const pages = parseWikibooks(read('gamemaster_wikibooks_openings.txt'));
  const report = fillLessons(lessons, groups, repertoire, pages);
  fs.writeFileSync(new URL('opening_lessons.json', dir), JSON.stringify(lessons, null, 1) + '\n');
  const withSrc = Object.values(lessons.openings).filter(o => o.sources).length;
  console.log(`${pages.length} pages; ${withSrc} of ${groups.length} groups have a source; ${report.empty.length} slots still empty`);
  for (const [id, n] of Object.entries(report.groups)) if (n.recognition || Object.keys(n.mainLines).length) console.log(' ', id, '<-', n.recognition || '-', JSON.stringify(n.mainLines));
  for (const u of report.unmatched) console.log('  no page:', u);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
