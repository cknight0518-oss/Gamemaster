// Line check, the outside world: Stockfish 19 lite (from node_modules, over UCI) and the Lichess opening explorer,
// both behind JSON caches in tools/cache/ so reruns are fast and --offline works from the cache alone.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { fenKey, scoreToCp } from './core.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const CACHE_DIR = path.join(ROOT, 'tools', 'cache');
const ENGINE = path.join(ROOT, 'node_modules', 'stockfish', 'bin', 'stockfish-19-lite-single.js');
export const MOVETIME = 5000; // ms cap per position: sharp positions can take far longer to reach the depth
const UA = 'gamemaster-linecheck'; // generic client name, nothing about the user

/** A JSON file cache: get/set by key, saved on save() with sorted keys so diffs stay small. */
export function cache(name) {
  const file = path.join(CACHE_DIR, name + '.json');
  let data = {};
  try { data = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { /* new cache */ }
  let dirty = false;
  return {
    has: k => Object.prototype.hasOwnProperty.call(data, k),
    get: k => data[k],
    set: (k, v) => { data[k] = v; dirty = true; },
    save: () => {
      if (!dirty) return;
      fs.mkdirSync(CACHE_DIR, { recursive: true });
      const sorted = Object.fromEntries(Object.keys(data).sort().map(k => [k, data[k]]));
      fs.writeFileSync(file, JSON.stringify(sorted, null, 0).replace(/,"/g, ',\n"') + '\n');
      dirty = false;
    },
  };
}

/** Stockfish over stdin/stdout. evaluate(fen, depth) -> centipawns for the side to move. */
export function startEngine() {
  const proc = spawn(process.execPath, [ENGINE], { stdio: ['pipe', 'pipe', 'ignore'] });
  let buf = '', waiter = null, last = null;
  proc.stdout.on('data', d => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      const sc = / score (cp|mate) (-?\d+)/.exec(line);
      if (line.startsWith('info') && sc && !/ (lower|upper)bound/.test(line)) last = scoreToCp(sc[1], Number(sc[2]));
      if (waiter && waiter.test(line)) { const w = waiter; waiter = null; w.done(line); }
    }
  });
  const send = s => proc.stdin.write(s + '\n');
  const wait = re => new Promise(done => { waiter = { test: l => re.test(l), done }; });
  const ready = (async () => { const p = wait(/^uciok/); send('uci'); await p; send('setoption name Hash value 64'); const q = wait(/^readyok/); send('isready'); await q; })();
  let chain = ready;
  return {
    evaluate(fen, depth) {
      const run = chain.then(async () => {
        last = null;
        const p = wait(/^bestmove/);
        send('position fen ' + fen); send('go depth ' + depth + ' movetime ' + MOVETIME);
        const best = await p;
        // No legal moves: "bestmove (none)" and the engine reports mate 0 (mated) or cp 0 (stalemate).
        return last == null && /\(none\)/.test(best) ? 0 : last;
      });
      chain = run.catch(() => {});
      return run;
    },
    quit() { try { send('quit'); } catch (e) { /* */ } setTimeout(() => proc.kill(), 500); },
  };
}

/** The Lichess token: LICHESS_TOKEN, else the file ~/.lichess_token (outside the project, so it is never committed).
 *  Only sent to explorer.lichess.org. Returns '' when there is none. */
export function lichessToken() {
  if (process.env.LICHESS_TOKEN) return process.env.LICHESS_TOKEN.trim();
  try { return fs.readFileSync(path.join(os.homedir(), '.lichess_token'), 'utf8').replace(/^\uFEFF/, '').trim(); } catch (e) { return ''; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));

/** One explorer lookup with Lichess's etiquette: one request at a time, wait a minute on 429. Returns trimmed data. */
async function explorerGet(url, token) {
  for (let attempt = 0; attempt < 3; attempt++) {
    const res = await fetch(url, { headers: { 'User-Agent': UA, ...(token ? { Authorization: 'Bearer ' + token } : {}) } });
    if (res.status === 429) { console.error('Lichess asked us to slow down; waiting 60 s'); await sleep(60000); continue; }
    if (res.status === 401) throw new Error('the Lichess explorer refused the request (401): this database needs a Lichess token (LICHESS_TOKEN or ~/.lichess_token), or the token was refused');
    if (!res.ok) throw new Error(`the Lichess explorer answered ${res.status}`);
    const j = await res.json();
    return { white: j.white, draws: j.draws, black: j.black, moves: (j.moves || []).map(m => ({ uci: m.uci, san: m.san, white: m.white, draws: m.draws, black: m.black })) };
  }
  throw new Error('the Lichess explorer kept answering 429');
}

/** Explorer lookups by position. kind 'masters' (no token needed) or 'club' (Lichess games, needs a token). */
export function explorer(kind, { offline = false, token = lichessToken() } = {}) {
  const c = cache(kind === 'masters' ? 'explorer-masters' : 'explorer-club');
  const base = kind === 'masters'
    ? 'https://explorer.lichess.org/masters?moves=20&fen='
    : 'https://explorer.lichess.org/lichess?variant=standard&speeds=rapid,classical&ratings=1600,1800,2000&moves=20&fen=';
  let lastAt = 0;
  return {
    async lookup(fen) {
      const k = fenKey(fen);
      if (c.has(k)) return c.get(k);
      if (offline) return null;
      const wait = 250 - (Date.now() - lastAt); if (wait > 0) await sleep(wait);
      lastAt = Date.now();
      const d = await explorerGet(base + encodeURIComponent(fen), kind === 'club' ? token : null);
      c.set(k, d);
      return d;
    },
    save: c.save,
  };
}
