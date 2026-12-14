// One set of colour tokens: the chess CSS (src/chess/css.js, src/chess/review.js) only reads CSS variables that the
// shell defines in src/ui/styles.css, and the themed tokens are set for both light and dark.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { boardCss, VARS } from '../../src/chess/css.js';

const styles = fs.readFileSync(new URL('../../src/ui/styles.css', import.meta.url), 'utf8');

/** The declarations of every top-level block whose selector is exactly `sel`. */
function block(sel) {
  const out = [];
  let i = 0;
  while ((i = styles.indexOf(sel + '{', i)) !== -1) {
    const start = i + sel.length + 1;
    out.push(styles.slice(start, styles.indexOf('}', start)));
    i = start;
  }
  return out.join(';');
}
const declared = text => new Set([...text.matchAll(/(--[A-Za-z0-9-]+)\s*:/g)].map(m => m[1]));
const used = text => new Set([...text.matchAll(/var\((--[A-Za-z0-9-]+)/g)].map(m => m[1]));

const light = declared(block(':root'));
const dark = declared(block(':root[data-theme=dark]'));
const aliases = declared(block(':root,:root[data-theme=dark]'));
const all = new Set([...light, ...dark, ...aliases]);

test('the chess CSS reads only variables the shell defines', () => {
  const review = fs.readFileSync(new URL('../../src/chess/review.js', import.meta.url), 'utf8');
  const own = declared(boardCss()); // local helpers such as --gm-flash-peak are set inside the chess CSS itself
  const missing = [...new Set([...used(boardCss()), ...used(review)])].filter(n => !all.has(n) && !own.has(n));
  assert.deepEqual(missing, [], 'undefined CSS variables: ' + missing.join(', '));
});

test('every themed token the board reads is set for light and for dark', () => {
  const themed = [...used(Object.values(VARS).join(' '))].filter(n => !aliases.has(n));
  for (const n of themed) {
    assert.ok(light.has(n), n + ' is missing from :root');
    assert.ok(dark.has(n), n + ' is missing from :root[data-theme=dark]');
  }
});

test('boardCss no longer depends on the theme argument', () => {
  assert.equal(boardCss('light'), boardCss('dark'));
  assert.doesNotMatch(boardCss(), /#56645C|#46544D/, 'Park board colours are gone');
});
