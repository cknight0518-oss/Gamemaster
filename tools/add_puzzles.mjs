// Adds puzzles from the Lichess puzzle CSV (.zst) to content/gamemaster_puzzles.json.
//   node tools/add_puzzles.mjs --src <lichess_db_puzzle.csv.zst> --target <perBand> [--out <file>]
// Same filters, bands, themes and sel/module rules as tools/gamemaster_filter.py. Existing puzzles are
// kept unchanged and first; they count toward their (theme, band) cell, so a cell is topped up to
// <perBand>. New rows never reuse an existing id. Sampling is seeded reservoir sampling (seed 17).
// Run it on the original file (git checkout the content file first) so the result depends only on --target.
import fs from 'node:fs';
import zlib from 'node:zlib';
import readline from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = Object.fromEntries(process.argv.slice(2).reduce((a, x, i, v) => (x.startsWith('--') ? a.concat([[x.slice(2), v[i + 1]]]) : a), []));
const SRC = args.src, TARGET = Number(args.target);
const OUT = args.out || path.join(ROOT, 'content', 'gamemaster_puzzles.json');
if (!SRC || !(TARGET > 0)) { console.error('usage: node tools/add_puzzles.mjs --src <file.csv.zst> --target <perBand> [--out file]'); process.exit(2); }

const MODULES = {
  1: ['fork', 'pin', 'skewer', 'discoveredAttack', 'doubleCheck', 'hangingPiece', 'deflection', 'attraction'],
  2: ['mateIn1', 'mateIn2', 'mateIn3', 'backRankMate', 'smotheredMate'],
  3: ['pawnEndgame', 'rookEndgame'],
};
const THEME_MOD = {};
for (const [m, ts] of Object.entries(MODULES)) for (const t of ts) THEME_MOD[t] = Number(m);
const BANDS = [800, 1000, 1200, 1400, 1600, 1800, 2000];

// mulberry32, seeded with 17
let st = 17 >>> 0;
const rnd = () => { st = (st + 0x6D2B79F5) >>> 0; let t = st; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };

const old = JSON.parse(fs.readFileSync(OUT, 'utf8'));
const existingIds = new Set(old.puzzles.map(p => p.id));
const bandOf = r => 800 + Math.floor((r - 800) / 200) * 200;

const filled = {}, res = {}, seen = {};
for (const t of Object.keys(THEME_MOD)) for (const b of BANDS) { filled[t + '|' + b] = 0; res[t + '|' + b] = []; seen[t + '|' + b] = 0; }
for (const p of old.puzzles) for (const t of p.sel) filled[t + '|' + bandOf(p.rating)]++;
const need = k => Math.max(0, TARGET - filled[k]);

const rl = readline.createInterface({ input: fs.createReadStream(SRC).pipe(zlib.createZstdDecompress()), crlfDelay: Infinity });
let n = 0, header = true;
for await (const line of rl) {
  if (header) { header = false; if (!line.startsWith('PuzzleId,FEN,Moves,Rating,RatingDeviation,Popularity,NbPlays,Themes')) throw new Error('unexpected header: ' + line); continue; }
  if (!line) continue;
  n++;
  const row = line.split(',');
  const rating = parseInt(row[3], 10);
  if (!(rating >= 800 && rating < 2200) || parseInt(row[4], 10) > 90 || parseInt(row[5], 10) < 85 || parseInt(row[6], 10) < 500) continue;
  if (existingIds.has(row[0])) continue;
  const b = bandOf(rating);
  let rec = null;
  for (const t of row[7].split(' ')) {
    if (!(t in THEME_MOD)) continue;
    const k = t + '|' + b;
    const cap = need(k);
    seen[k]++;
    if (!cap) continue;
    rec ||= { id: row[0], fen: row[1], moves: row[2].split(' '), rating, themes: row[7].split(' ') };
    const L = res[k];
    if (L.length < cap) L.push(rec);
    else { const j = Math.floor(rnd() * seen[k]); if (j < cap) L[j] = rec; }
  }
}

const out = new Map();
const added = {};
for (const [k, L] of Object.entries(res)) {
  const t = k.split('|')[0];
  for (const rec of L) {
    if (!out.has(rec.id)) out.set(rec.id, { ...rec, sel: [t] }); else out.get(rec.id).sel.push(t);
    added[t] = (added[t] || 0) + 1;
  }
}
const fresh = [...out.values()].map(p => ({ id: p.id, fen: p.fen, moves: p.moves, rating: p.rating, themes: p.themes, sel: p.sel, module: Math.min(...p.sel.map(t => THEME_MOD[t])) }));
const result = { source: old.source, rowsScanned: n, puzzles: old.puzzles.concat(fresh) };
fs.writeFileSync(OUT, JSON.stringify(result, null, 1));
console.log('rows scanned', n, 'added', fresh.length, 'total', result.puzzles.length);
const perTheme = {};
for (const p of result.puzzles) for (const t of p.sel) perTheme[t] = (perTheme[t] || 0) + 1;
console.log('cell picks added per theme', JSON.stringify(added));
console.log('puzzles per theme (sel)', JSON.stringify(perTheme));
