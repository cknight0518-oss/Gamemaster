import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url'; // works with Windows drive letters and spaces in folder names
const here = path.dirname(fileURLToPath(import.meta.url));
const out = path.join(here, 'out');
fs.mkdirSync(out, { recursive: true });
await esbuild.build({
  entryPoints: [path.join(here, 'entry.js')], bundle: true, format: 'iife', outfile: path.join(out, 'bundle.js'),
  loader: { '.svg': 'text' }, nodePaths: [path.join(here, '../../../node_modules')], logLevel: 'warning', target: 'es2020',
});
fs.writeFileSync(path.join(out, 'index.html'), `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<style>body{margin:0;background:#F2EDE3;font-family:system-ui}*{box-sizing:border-box}#stage{width:min(100vw,480px);margin:0 auto;padding:8px}</style></head>
<body><div id="stage"></div><script src="bundle.js"></script></body></html>`);
console.log('built', fs.statSync(path.join(out, 'bundle.js')).size, 'bytes');
