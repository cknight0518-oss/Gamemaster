// Wikibooks fill for the opening lessons: wiki markup stripped, pages matched to groups, Catalan left empty.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { wikiToPlain, parseWikibooks, pageMoves, deepestPage } from '../../tools/wikibooks_to_lessons.mjs';
import { openingGroups } from '../../src/chess/openings.js';

const read = f => fs.readFileSync(new URL('../../content/' + f, import.meta.url), 'utf8');
const lessons = JSON.parse(read('opening_lessons.json'));
const pages = parseWikibooks(read('gamemaster_wikibooks_openings.txt')).map(p => ({ ...p, moves: pageMoves(p.page) }));
const groups = openingGroups(JSON.parse(read('repertoire.json')), JSON.parse(read('openings_table.json')));

test('wikiToPlain: link forms', () => {
  assert.equal(wikiToPlain('See [[/2...Nc6|Normal variation]] and [[Chess/Ruy Lopez]] and [[../|Open game]].'), 'See Normal variation and Ruy Lopez and Open game.');
  assert.equal(wikiToPlain('[[w:Garry Kasparov|Kasparov]] [[wikipedia:Paul_Morphy]]'), 'Kasparov Paul_Morphy');
  assert.equal(wikiToPlain('A [https://example.org the site] link'), 'A the site link');
});
test('wikiToPlain: bold, italic, templates, refs, tags', () => {
  assert.equal(wikiToPlain("'''2...Nc6''' is the ''main'' line.{{Chess/not|+}}<ref>{{Cite book |title=X}}</ref>"), '2...Nc6 is the main line.');
  assert.equal(wikiToPlain('<div style="x">\n{{Chess/board|moves=1. e4|caption=[[a|b]]}}\n</div>\nText'), 'Text');
  assert.equal(wikiToPlain('{{A|{{B|c}}}}kept'), 'kept');
});
test('wikiToPlain: bullets kept, tables dropped or reduced to clean rows', () => {
  assert.equal(wikiToPlain('* one\n** two\n# three'), '• one\n• two\n• three');
  assert.equal(wikiToPlain("'''Label'''\n<table class=\"w\"><tr><td>x</td></tr></table>\nAfter"), 'After');
  const t = '{{Chess/theory table\n|name1=Good<br><small>(x)</small>\n|line1=3. d4 exd4\n|eval1={{Chess/not|+}}\n|name2=Bad\n|line2=2... ... 3. ... ...\n}}';
  assert.equal(wikiToPlain(t), '• Good (x): 3. d4 exd4');
});
test('parseWikibooks: pages, header and References dropped', () => {
  const t = 'Header\n\n' + '='.repeat(70) + '\nPAGE: Chess Opening Theory/1. e4/1...e5\nURL: http://u\nRevision: r\n' + '='.repeat(70) + '\n{{Pos|x}}\n== 1...e5 · Open ==\nIntro.\n=== Sub ===\nMore.\n== References ==\n{{reflist}}\n';
  const [p] = parseWikibooks(t);
  assert.equal(p.url, 'http://u');
  assert.equal(p.title, '1...e5 · Open');
  assert.deepEqual(p.sections.map(s => [s.heading, s.level, s.text]), [['1...e5 · Open', 2, 'Intro.'], ['Sub', 3, 'More.']]);
  assert.deepEqual(pageMoves(p.page), ['e4', 'e5']);
});
test('every page in the file parses with at least one section', () => {
  assert.ok(pages.length >= 20);
  for (const p of pages) assert.ok(p.sections.length >= 1, p.page);
});
test('every group with a matching page has at least one source; the Catalan has none', () => {
  for (const g of groups) {
    const e = lessons.openings[g.id];
    assert.ok(e, g.id);
    const page = g.id === 'b-d4-catalan' ? null : deepestPage(pages, g.prefix);
    if (page) assert.ok(e.sources && e.sources.length >= 1, g.id + ' has no source');
    else assert.equal(e.sources, undefined, g.id);
  }
  const cat = lessons.openings['b-d4-catalan'];
  assert.equal(cat.sources, undefined);
  assert.equal(cat.recognition, '');
  assert.ok(Object.values(cat.mainLines).every(v => v === ''));
});
test('sources carry page, url, revision and the slots they filled; those slots are not empty', () => {
  for (const e of Object.values(lessons.openings)) for (const s of e.sources || []) {
    assert.ok(s.page && /^https:\/\/en\.wikibooks\.org\//.test(s.url) && s.revision && s.title && s.slots.length, s.page);
    for (const k of s.slots) assert.ok(k === 'recognition' ? e.recognition : e.mainLines[k.replace('mainLines.', '')], k);
  }
});
test('no slot text contains wiki markup', () => {
  const bad = /\[\[|\]\]|\{\{|\}\}|'''|<\/?[a-z]/i;
  for (const [id, e] of Object.entries(lessons.openings)) {
    const texts = [e.recognition, e.objectives, ...Object.values(e.mainLines), ...Object.values(e.counters)];
    for (const t of texts) assert.ok(!bad.test(t), id + ': ' + (t.match(bad) || [])[0]);
  }
});
test('objectives and counters are left for the user', () => {
  for (const e of Object.values(lessons.openings)) {
    assert.equal(e.objectives, '');
    assert.ok(Object.values(e.counters).every(v => v === ''));
  }
});
