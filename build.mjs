// Bundles src/main.js + content + CSS + sprites into ONE file: dist/gamemaster.html
import { build } from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url'; // works with Windows drive letters and spaces in folder names

const root = path.dirname(fileURLToPath(import.meta.url));
const rd = p => fs.readFileSync(path.join(root, p), 'utf8');
const PAGE_LIMIT = 8 * 1024 * 1024;   // page HTML
const TOTAL_LIMIT = 15 * 1024 * 1024; // page + engine files (artifact limit is 16 MB)

const out = await build({
  entryPoints: [path.join(root, 'src/main.js')], bundle: true, write: false, format: 'esm', minify: true, target: 'es2020',
  legalComments: 'none', logLevel: 'warning',
});
let js = out.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

const jsonBlock = (id, file) => {
  const txt = JSON.stringify(JSON.parse(rd(file))).replace(/</g, '\\u003c');
  return `<script type="application/json" id="${id}">${txt}</script>`;
};
const stripXmlDecl = s => s.replace(/^\s*<\?xml[^?]*\?>\s*/i, '');
const spriteBlock = (id, file) => `<script type="text/plain" id="${id}">${stripXmlDecl(rd(file)).replace(/<\/script/gi, '<\\/script')}</script>`;

const css = [
  rd('node_modules/cm-chessboard/assets/chessboard.css'),
  rd('node_modules/cm-chessboard/assets/extensions/markers/markers.css'),
  rd('node_modules/cm-chessboard/assets/extensions/promotion-dialog/promotion-dialog.css'),
  rd('node_modules/cm-chessboard/assets/extensions/arrows/arrows.css'),
  rd('src/ui/styles.css'),
].join('\n').replace(/\/\*# sourceMappingURL=.*?\*\//g, '');

const bootScript = `(function(){var t=setTimeout(function(){if(window.__gmBooted)return;var l=document.getElementById('gm-loading');if(l){l.innerHTML='<b>Gamemaster did not start.</b><br>The page script did not run within 20 seconds. Reload the page; if it keeps happening, the app may be blocked in this view.';l.className='err';}},20000);})();`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Gamemaster</title>
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#EEF0EC" media="(prefers-color-scheme: light)"><meta name="theme-color" content="#1B1F24" media="(prefers-color-scheme: dark)">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=PT+Serif:ital,wght@0,400;0,700;1,400;1,700&family=Noto+Sans+Symbols+2&display=swap" rel="stylesheet">
<style>${css}
#gm-loading{margin:40vh auto 0;text-align:center;font-family:var(--display);font-weight:800;font-stretch:125%;font-size:24px;color:var(--muted)}
#gm-loading.err{font-family:system-ui,sans-serif;font-size:16px;color:var(--bad);padding:0 24px}
</style>
</head>
<body>
<div id="app"><div id="gm-loading">Loading…</div></div>
${jsonBlock('gm-puzzles', 'content/gamemaster_puzzles.json')}
${jsonBlock('gm-endgames', 'content/endgames.json')}
${jsonBlock('gm-intent', 'content/intent_questions.json')}
${jsonBlock('gm-lessons', 'content/lesson_cards.json')}
${jsonBlock('gm-openings', 'content/openings_table.json')}
${jsonBlock('gm-repertoire', 'content/repertoire.json')}
${jsonBlock('gm-motifs', 'content/motif_lessons.json')}
${jsonBlock('gm-concepts', 'content/concepts.json')}
${jsonBlock('gm-opening-lessons', 'content/opening_lessons.json')}
${spriteBlock('gm-sprite-staunty', 'node_modules/cm-chessboard/assets/pieces/staunty.svg')}
${spriteBlock('gm-sprite-classic', 'node_modules/cm-chessboard/assets/pieces/standard.svg')}
<script>${bootScript}</script>
<script type="module">${js}</script>
</body>
</html>
`;
fs.mkdirSync(path.join(root, 'dist/engine'), { recursive: true });
fs.writeFileSync(path.join(root, 'dist/gamemaster.html'), html);
// Stockfish 19 lite, single-threaded (no SharedArrayBuffer needed inside the artifact frame). GPLv3: credited in the review screen.
const SF = 'node_modules/stockfish/bin/';
fs.copyFileSync(path.join(root, SF + 'stockfish-19-lite-single.js'), path.join(root, 'dist/engine/stockfish.js'));
fs.copyFileSync(path.join(root, SF + 'stockfish-19-lite-single.wasm'), path.join(root, 'dist/engine/stockfish.wasm'));
const size = Buffer.byteLength(html);
const files = [['gamemaster.html', size], ...['stockfish.js', 'stockfish.wasm'].map(f => ['engine/' + f, fs.statSync(path.join(root, 'dist/engine', f)).size])];
const total = files.reduce((a, f) => a + f[1], 0);
console.log(`dist/gamemaster.html ${(size / 1024).toFixed(0)} KB (${(size / 1048576).toFixed(2)} MB); js ${(Buffer.byteLength(js) / 1024).toFixed(0)} KB`);
for (const [n, b] of files.slice(1)) console.log(`dist/${n} ${(b / 1024).toFixed(0)} KB`);
console.log(`dist total ${(total / 1048576).toFixed(2)} MB (limits: page 8 MB, total 15 MB)`);
if (size > PAGE_LIMIT) { console.error('FAIL: page exceeds 8 MB'); process.exit(1); }
if (total > TOTAL_LIMIT) { console.error('FAIL: dist exceeds 15 MB total'); process.exit(1); }
