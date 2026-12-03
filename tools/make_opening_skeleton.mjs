// Writes content/opening_lessons.json: an empty entry per opening group and line. Run once; later tasks fill the text.
// Refuses to overwrite an existing file unless --force is given.
import fs from 'node:fs';
import { openingGroups } from '../src/chess/openings.js';

const dir = new URL('../content/', import.meta.url);
const read = f => JSON.parse(fs.readFileSync(new URL(f, dir), 'utf8'));
const out = new URL('opening_lessons.json', dir);
if (fs.existsSync(out) && !process.argv.includes('--force')) {
  console.error('content/opening_lessons.json exists; pass --force to overwrite it');
  process.exit(1);
}
const openings = {};
for (const g of openingGroups(read('repertoire.json'), read('openings_table.json'))) {
  const perLine = () => Object.fromEntries(g.lineIds.map(id => [id, '']));
  openings[g.id] = { recognition: '', objectives: '', mainLines: perLine(), counters: perLine() };
}
fs.writeFileSync(out, JSON.stringify({ version: 1, openings }, null, 1) + '\n');
console.log('wrote', Object.keys(openings).length, 'groups');
