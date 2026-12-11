// Serves the built app (dist/) on this computer only: http://127.0.0.1:8770 (GM_APP_PORT to change it).
// Stockfish runs in a Web Worker, which browsers refuse to load from a file:// page, so the app needs this small server.
//   node tools/serve.mjs          serve only
//   node tools/serve.mjs --open   serve and open the app in the default browser
// If Gamemaster is already running on the port, --open just opens another browser tab.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'dist');
const PORT = Number(process.env.GM_APP_PORT) || 8770;
const URL_ = `http://127.0.0.1:${PORT}/`;
const OPEN = process.argv.includes('--open');
const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.wasm': 'application/wasm', '.json': 'application/json', '.svg': 'image/svg+xml', '.css': 'text/css; charset=utf-8' };

if (!fs.existsSync(path.join(root, 'gamemaster.html'))) {
  console.error('dist/gamemaster.html is missing. Run Setup.cmd (or "npm run build") first.');
  process.exit(1);
}

function openBrowser() {
  const [cmd, args] = process.platform === 'win32' ? ['cmd', ['/c', 'start', '', URL_]]
    : process.platform === 'darwin' ? ['open', [URL_]] : ['xdg-open', [URL_]];
  spawn(cmd, args, { stdio: 'ignore', detached: true }).unref();
}

const server = http.createServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, URL_).pathname);
  if (p === '/' || p === '/index.html') p = '/gamemaster.html';
  const file = path.normalize(path.join(root, p));
  if (!file.startsWith(root + path.sep)) { res.writeHead(403).end(); return; }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404, { 'content-type': 'text/plain' }).end('Not found'); return; }
    res.writeHead(200, { 'content-type': TYPES[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
});

server.on('error', (e) => {
  if (e.code === 'EADDRINUSE') {
    console.log(`Something is already using port ${PORT}; if it's Gamemaster, it's at ${URL_}`);
    if (OPEN) openBrowser();
    process.exit(0);
  }
  throw e;
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`Gamemaster is running at ${URL_}`);
  console.log('Keep this window open while you play. Close it (or press Ctrl+C) to stop Gamemaster.');
  if (OPEN) openBrowser();
});
