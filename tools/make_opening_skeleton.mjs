// Writes content/opening_lessons.json: an empty entry per opening group and line. Run once; later tasks fill the text.
// Refuses to overwrite an existing file unless --force is given. --add-missing keeps the file as it is and only adds an
// empty entry for each group (and line) it does not have yet.
import fs from 'node:fs';
import { openingGroups } from '../src/chess/openings.js';

const dir = new URL('../content/', import.meta.url);
const read = f => JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
const out = new URL('opening_lessons.json', dir);
const addMissing = process.argv.includes('--add-missing');
if (fs.existsSync(out) && !addMissing && !process.argv.includes('--force')) {
  console.error('content/opening_lessons.json exists; pass --force to overwrite it, or --add-missing to add new groups');
  process.exit(1);
}
const doc = addMissing && fs.existsSync(out) ? read('opening_lessons.json') : { version: 1, openings: {} };
const openings = doc.openings;
let added = 0;
for (const g of openingGroups(read('repertoire.json'), read('openings_table.json'))) {
  if (!openings[g.id]) { openings[g.id] = { recognition: '', objectives: '', mainLines: {}, counters: {} }; added++; }
  const o = openings[g.id];
  for (const id of g.lineIds) {
    if (!(id in o.mainLines)) o.mainLines[id] = '';
    if (!(id in o.counters)) o.counters[id] = '';
  }
}
fs.writeFileSync(out, JSON.stringify(doc, null, 1) + '\n');
console.log('wrote', Object.keys(openings).length, 'groups', addMissing ? `(${added} added)` : '');
