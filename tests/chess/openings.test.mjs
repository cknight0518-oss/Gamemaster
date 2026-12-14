// Opening groups: grouping of the repertoire lines, no-line entries, recognition rows, skeleton file.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { openingGroups, recognitionRows, indexLists } from '../../src/chess/openings.js';

const read = f => JSON.parse(fs.readFileSync(new URL('../../content/' + f, import.meta.url), 'utf8'));
const repertoire = read('repertoire.json');
const table = read('openings_table.json');
const lessons = read('opening_lessons.json');
const groups = openingGroups(repertoire, table);
const byId = Object.fromEntries(groups.map(g => [g.id, g]));

test('white groups: by Black reply', () => {
  const w = groups.filter(g => g.side === 'white' && g.lineIds.length);
  assert.equal(w.length, 8);
  assert.equal(byId['w-e4-e5'].lineIds.length, 5);
  assert.equal(byId['w-e4-c5'].lineIds.length, 3);
  assert.equal(byId['w-e4-c5'].name, 'Sicilian Defense');
  assert.equal(byId['w-e4-e5'].name, '1...e5');
  assert.equal(byId['w-e4-d5'].name, 'Scandinavian Defense');
  assert.equal(byId['w-e4-e6'].name, 'French Defense');
  assert.equal(byId['w-e4-c6'].name, 'Caro-Kann Defense');
  assert.equal(byId['w-e4-Nf6'].name, 'Alekhine Defense');
  for (const id of ['w-e4-d6', 'w-e4-g6', 'w-e4-Nf6']) assert.equal(byId[id].lineIds.length, 1, id);
  for (const id of ['w-e4-e6', 'w-e4-c6', 'w-e4-d5']) assert.equal(byId[id].lineIds.length, 2, id);
  assert.deepEqual(byId['w-e4-e5'].prefix.slice(0, 2), ['e4', 'e5']);
});

test('black groups: fixed table, twelve with lines', () => {
  const b = groups.filter(g => g.side === 'black' && g.lineIds.length);
  assert.equal(b.length, 12);
  assert.deepEqual(byId['b-e4-italian'].lineIds, ['b01', 'b02', 'b10', 'b03']);
  assert.deepEqual(byId['b-d4-qgd'].lineIds, ['d01', 'd02', 'd03']);
  assert.equal(byId['b-d4-qgd'].name, "Queen's Gambit Declined");
  assert.equal(byId['b-e4-ruy'].first, 'e4');
  assert.equal(byId['b-d4-london'].first, 'd4');
});

test('no-line entries', () => {
  const names = groups.filter(g => !g.lineIds.length).map(g => g.name);
  for (const n of ['French Defense', 'Caro-Kann Defense', 'Scandinavian Defense', 'Sicilian Defense', "Queen's Gambit Accepted",
    "King's Indian Defense", 'Grünfeld Defense', 'Nimzo-Indian Defense', 'Dutch Defense', 'Benko Gambit', 'English Opening',
    'Zukertort Opening', 'Réti Opening']) assert.ok(names.includes(n), n);
  assert.ok(!names.includes("Queen's Gambit Declined"));
  assert.ok(!names.includes("Petrov's Defense"));
  assert.equal(byId['n-english-opening'].defense, undefined);
  assert.equal(byId['n-dutch-defense'].defense, true);
  assert.deepEqual(byId['n-reti-opening'].prefix, ['Nf3', 'd5', 'c4']);
  assert.equal(new Set(groups.map(g => g.id)).size, groups.length);
});

test('Black has an entry for 1.c4 and for 1.Nf3, with no lines', () => {
  const eng = byId['b-c4-english-opening'], zuk = byId['b-nf3-zukertort-opening'];
  assert.ok(eng && zuk);
  for (const g of [eng, zuk]) { assert.equal(g.side, 'black'); assert.deepEqual(g.lineIds, []); assert.equal(g.defense, undefined); }
  assert.equal(eng.name, 'English Opening'); assert.equal(eng.first, 'c4'); assert.deepEqual(eng.prefix, ['c4']);
  assert.equal(zuk.name, 'Zukertort Opening'); assert.equal(zuk.first, 'Nf3'); assert.deepEqual(zuk.prefix, ['Nf3']);
  assert.equal(groups.filter(g => g.side === 'black' && (g.first === 'c4' || g.first === 'Nf3')).length, 2);
});

test('every repertoire line is in exactly one group', () => {
  for (const l of repertoire.lines) assert.equal(groups.filter(g => g.lineIds.includes(l.id)).length, 1, l.id);
});

test('recognition rows start with the first two plies', () => {
  const rows = recognitionRows(byId['b-d4-qgd'], table);
  assert.ok(rows.length >= 2);
  assert.ok(rows.some(r => r.family === "Queen's Gambit Declined"));
  assert.ok(rows.every(r => r.pgn.startsWith('1. d4 d5')));
  assert.ok(recognitionRows(byId['n-english-opening'], table).every(r => r.pgn.startsWith('1. c4')));
});

test('opening_lessons (version 2) has an entry for every group, and line entries only for its own lines', () => {
  assert.equal(lessons.version, 2);
  for (const g of groups) {
    const o = lessons.openings[g.id];
    assert.ok(o, g.id);
    assert.equal(typeof o.overview, 'object', g.id);
    assert.ok(o.wikibooks === null || typeof o.wikibooks.text === 'string', g.id);
    for (const id of Object.keys(o.lines)) assert.ok(g.lineIds.includes(id), g.id + ' has a lesson for ' + id);
  }
});

test('indexLists: what you meet apart from what you could play, every group once per side', () => {
  const w = indexLists(groups, 'white'), b = indexLists(groups, 'black');
  assert.deepEqual(w.map(l => l.title), ['Defenses you meet', 'Other first moves']);
  assert.deepEqual(b.map(l => l.title), ['Openings you meet', 'Defenses you could play']);
  assert.ok(w.every(l => l.groups.every(g => !g.defense && g.side === 'white')));
  assert.ok(w[0].groups.every(g => g.id.startsWith('w-')) && w[1].groups.every(g => !g.id.startsWith('w-')));
  const where = (lists, id) => lists.filter(l => l.groups.some(g => g.id === id)).map(l => l.title);
  assert.deepEqual(where(b, 'n-french-defense'), ['Defenses you could play']);
  assert.deepEqual(where(w, 'n-french-defense'), []);
  assert.deepEqual(where(b, 'b-c4-english-opening'), ['Openings you meet']);
  for (const [side, lists] of [['white', w], ['black', b]]) {
    const ids = lists.flatMap(l => l.groups.map(g => g.id)).sort();
    assert.deepEqual(ids, groups.filter(g => g.side === side).map(g => g.id).sort(), side);
  }
});
