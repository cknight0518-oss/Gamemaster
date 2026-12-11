// Check opening lines: legal (chess.js), sound (Stockfish 19 lite) and really played (Lichess masters, and the Lichess
// club database when a Lichess token is set: LICHESS_TOKEN or the file ~/.lichess_token). See tools/linecheck/ and the "Line check" section of CLAUDE.md.
//
//   node tools/check_lines.mjs                      every line in content/repertoire.json, and every deviation in
//                                                   content/opening_lessons.json (id w07/dev@6-Ne4) -> docs/line-check.md
//   node tools/check_lines.mjs --ids w06,w07        only these lines (and their deviations)
//   node tools/check_lines.mjs --file lines.json    lines from another file ({lines:[{id,side,moves}]} or a bare array)
//   node tools/check_lines.mjs --line "e4 c5 c3 Nf6" --side white   one line, table to the terminal, no report file
//   --depth N (default 18)   --offline (caches only)   --no-report
//
// Exit code 1 when any line fails (illegal move, or one of your moves loses 1.5 pawns or more).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { replay, moveLosses, explorerFor, judgeMove, bookDepth, lineLevel, renderReport, fenKey, deviationLines } from './linecheck/core.mjs';
import { startEngine, explorer, cache, lichessToken } from './linecheck/sources.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const opt = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : undefined; };
const flag = n => args.includes(n);
const depth = Number(opt('--depth') || 18);
const offline = flag('--offline');
const clubOn = !!lichessToken();

function loadLines() {
  if (opt('--line')) return [{ id: 'line', side: opt('--side') || 'white', moves: opt('--line').trim().split(/\s+/).filter(s => !/^\d+\.+$/.test(s)).map(s => s.replace(/^\d+\.+/, '')) }];
  const file = opt('--file') ? path.resolve(opt('--file')) : path.join(ROOT, 'content', 'repertoire.json');
  const j = JSON.parse(fs.readFileSync(file, 'utf8'));
  let lines = Array.isArray(j) ? j : j.lines;
  if (!opt('--file')) {
    // the default run also checks every deviation written in the opening lessons (ids like w07/dev@6-Ne4)
    const lessons = JSON.parse(fs.readFileSync(path.join(ROOT, 'content', 'opening_lessons.json'), 'utf8'));
    lines = lines.concat(deviationLines(lines, lessons));
  }
  const ids = opt('--ids');
  if (ids) { const want = new Set(ids.split(',')); lines = lines.filter(l => want.has(l.id) || want.has(l.id.split('/')[0])); }
  return lines.map(l => ({ id: l.id, side: l.side, moves: l.moves, title: l.title || (l.against ? 'against ' + l.against : undefined) }));
}

async function main() {
  const lines = loadLines();
  const evalCache = cache('engine');
  const masters = explorer('masters', { offline });
  const club = clubOn ? explorer('club', { offline }) : null;
  let engine = null;
  const evaluate = async fen => {
    const k = depth + '|' + fenKey(fen);
    if (evalCache.has(k)) return evalCache.get(k);
    if (offline) return null;
    engine = engine || startEngine();
    const v = await engine.evaluate(fen, depth);
    evalCache.set(k, v);
    return v;
  };
  const results = [];
  try {
    for (const L of lines) {
      process.stderr.write(`${L.id} `);
      const rp = replay(L.moves);
      const base = { id: L.id, side: L.side, title: L.title, moves: L.moves };
      if (rp.error) { results.push({ ...base, error: rp.error, rows: [], level: 'fail' }); continue; }
      const fens = [...rp.plies.map(p => p.fenBefore), rp.finalFen];
      const evals = [];
      for (const f of fens) evals.push(await evaluate(f));
      const losses = moveLosses(evals);
      const rows = [];
      for (let i = 0; i < rp.plies.length; i++) {
        const p = rp.plies[i];
        const yours = (p.mover === 'w') === (L.side !== 'black');
        let m = null, c = null;
        try {
          m = explorerFor(await masters.lookup(p.fenBefore), p.uci, p.san);
          if (club) c = explorerFor(await club.lookup(p.fenBefore), p.uci, p.san);
        } catch (e) { console.error('\n' + e.message); }
        const j = judgeMove({ loss: losses[i], masters: m, club: c, yours });
        rows.push({ san: p.san, mover: p.mover, yours, loss: losses[i], masters: m, club: c, ...j });
      }
      const r = { ...base, rows };
      r.bookDepth = bookDepth(rows);
      r.level = lineLevel(r);
      results.push(r);
    }
  } finally {
    process.stderr.write('\n');
    evalCache.save(); masters.save(); club && club.save();
    engine && engine.quit();
  }
  const md = renderReport(results, { depth, clubOn });
  if (opt('--line') || flag('--no-report')) process.stdout.write(md);
  else { fs.writeFileSync(path.join(ROOT, 'docs', 'line-check.md'), md); console.log('wrote docs/line-check.md'); }
  const n = k => results.filter(r => r.level === k).length;
  console.log(`lines ${results.length}: ok ${n('ok')}, check ${n('warn')}, FAIL ${n('fail')}${clubOn ? '' : ' (club database off: no Lichess token)'}`);
  process.exitCode = n('fail') ? 1 : 0;
}

main().catch(e => { console.error(e); process.exit(2); });
