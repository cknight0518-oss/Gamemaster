// One-off: content/opening_lessons.json version 1 -> version 2 (docs/superpowers/specs/2026-12-11-opening-pages-design.md).
// v1 recognition becomes wikibooks.text with its source; the misplaced Wikibooks mainLines text and the empty objectives
// and counters are dropped. Run once: node tools/migrate_opening_lessons.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const filled = s => typeof s === 'string' && s.trim().length > 0;

export function migrateLessons(v1) {
  if (v1.version === 2) return v1;
  const openings = {};
  for (const [id, o] of Object.entries(v1.openings || {})) {
    let wikibooks = null;
    if (filled(o.recognition)) {
      const src = (o.sources || []).find(s => (s.slots || []).includes('recognition'));
      if (!src) throw new Error(id + ': recognition text with no source');
      const { slots, ...source } = src;
      wikibooks = { text: o.recognition, source };
    }
    openings[id] = { overview: {}, wikibooks, lines: {} };
  }
  return { version: 2, openings };
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const file = new URL('../content/opening_lessons.json', import.meta.url);
  const v2 = migrateLessons(JSON.parse(fs.readFileSync(file, 'utf8')));
  fs.writeFileSync(file, JSON.stringify(v2, null, 2) + '\n');
  const n = Object.values(v2.openings);
  console.log(`wrote version 2: ${n.length} groups, ${n.filter(o => o.wikibooks).length} with Wikibooks text`);
}
