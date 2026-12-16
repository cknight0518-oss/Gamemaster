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

test('white 1.e4 groups: by Black reply', () => {
  const w = groups.filter(g => g.side === 'white' && g.lineIds.length && g.first === 'e4');
  assert.equal(w.length, 8);
  assert.ok(w.every(g => g.id.startsWith('w-e4-')));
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

test('black groups: fixed table, twenty-seven with lines', () => {
  const b = groups.filter(g => g.side === 'black' && g.lineIds.length);
  assert.equal(b.length, 27);
  assert.deepEqual(byId['b-e4-italian'].lineIds, ['b01', 'b02', 'b10', 'b03']);
  assert.deepEqual(byId['b-d4-qgd'].lineIds, ['d01', 'd02', 'd03']);
  assert.equal(byId['b-d4-qgd'].name, "Queen's Gambit Declined");
  assert.equal(byId['b-e4-ruy'].first, 'e4');
  assert.equal(byId['b-d4-london'].first, 'd4');
});

test('white flank groups: one group per table opening, by the longest table row the line starts with', () => {
  const flank = groups.filter(g => g.side === 'white' && (g.first === 'c4' || g.first === 'Nf3'));
  assert.deepEqual(flank.map(g => g.id).sort(), ['n-english-opening', 'n-kings-indian-attack', 'n-reti-opening', 'n-zukertort-opening']);
  assert.deepEqual(byId['n-english-opening'].lineIds, ['w18', 'w19', 'w20', 'w21']);
  assert.deepEqual(byId['n-kings-indian-attack'].lineIds, ['w22', 'w23', 'w24']);
  assert.deepEqual(byId['n-reti-opening'].lineIds, ['w25', 'w26', 'w27', 'w28']);
  assert.deepEqual(byId['n-zukertort-opening'].lineIds, ['w29', 'w30', 'w31']);
  assert.equal(byId['n-english-opening'].name, 'English Opening');
  assert.equal(byId['n-kings-indian-attack'].name, "King's Indian Attack");
  assert.deepEqual(byId['n-english-opening'].prefix, ['c4']);
  assert.deepEqual(byId['n-kings-indian-attack'].prefix.slice(0, 3), ['Nf3', 'd5', 'g3']);
  for (const g of flank) { assert.equal(g.defense, undefined); assert.ok(!g.id.startsWith('w-'), g.id); }
  // no group by Black's reply for flank lines (no w-c4-e5, w-Nf3-d5 ...)
  assert.ok(!groups.some(g => /^w-(c4|Nf3)-/.test(g.id)));
});

test('white flank grouping on a made-up repertoire: longest row wins, empty openings keep their no-line entry', () => {
  const L = (id, moves) => ({ id, side: 'white', moves: moves.split(' ') });
  const rep = { lines: [L('a', 'e4 e5 Nf3'), L('k', 'Nf3 d5 g3 Nf6'), L('z', 'Nf3 Nf6 g3'), L('e1', 'c4 e5 Nc3'), L('e2', 'c4 c5 Nc3')] };
  const gs = openingGroups(rep, table), id = Object.fromEntries(gs.map(g => [g.id, g]));
  assert.deepEqual(id['n-kings-indian-attack'].lineIds, ['k']);
  assert.deepEqual(id['n-zukertort-opening'].lineIds, ['z']);
  assert.deepEqual(id['n-english-opening'].lineIds, ['e1', 'e2']);
  assert.deepEqual(id['n-english-opening'].prefix, ['c4']);
  assert.deepEqual(id['n-reti-opening'].lineIds, []);
  assert.deepEqual(id['n-reti-opening'].prefix, ['Nf3', 'd5', 'c4']);
  assert.deepEqual(id['w-e4-e5'].lineIds, ['a']);
  assert.equal(gs.filter(g => g.lineIds.includes('k')).length, 1);
  assert.equal(new Set(gs.map(g => g.id)).size, gs.length);
  // Black's 1.c4 and 1.Nf3 entries are still there
  assert.ok(id['b-c4-english-opening'] && id['b-nf3-zukertort-opening']);
});

test('every opening has lines; without lines the table entries are still listed', () => {
  assert.deepEqual(groups.filter(g => !g.lineIds.length).map(g => g.id), []);
  const empty = openingGroups({ lines: [] }, table), e = Object.fromEntries(empty.map(g => [g.id, g]));
  for (const id of ['n-dutch-defense', 'n-kings-indian-defense', 'n-queens-gambit-accepted', 'n-french-defense', 'n-sicilian-defense']) {
    assert.ok(e[id], id); assert.deepEqual(e[id].lineIds, []); assert.equal(e[id].defense, true);
  }
  for (const id of ['n-english-opening', 'n-reti-opening', 'b-c4-english-opening', 'b-nf3-zukertort-opening']) { assert.ok(e[id], id); assert.equal(e[id].defense, undefined); }
  const names = empty.map(g => g.name);
  assert.ok(!names.includes("Queen's Gambit Declined"));
  assert.ok(!names.includes("Petrov's Defense"));
  assert.deepEqual(byId['n-reti-opening'].prefix, ['Nf3', 'd5', 'c4']);
  assert.equal(new Set(groups.map(g => g.id)).size, groups.length);
  assert.equal(new Set(empty.map(g => g.id)).size, empty.length);
});

test('Black has one group for 1.c4 and one for 1.Nf3, with the QGD-style lines', () => {
  const eng = byId['b-c4-english-opening'], zuk = byId['b-nf3-zukertort-opening'];
  assert.ok(eng && zuk);
  for (const g of [eng, zuk]) { assert.equal(g.side, 'black'); assert.equal(g.defense, undefined); }
  assert.deepEqual(eng.lineIds, ['f01', 'f02', 'f03']);
  assert.deepEqual(zuk.lineIds, ['f04', 'f05', 'f06']);
  assert.equal(eng.name, 'English Opening'); assert.equal(eng.first, 'c4'); assert.deepEqual(eng.prefix.slice(0, 2), ['c4', 'e6']);
  assert.equal(zuk.name, 'Zukertort Opening'); assert.equal(zuk.first, 'Nf3'); assert.deepEqual(zuk.prefix.slice(0, 2), ['Nf3', 'd5']);
  assert.equal(groups.filter(g => g.side === 'black' && (g.first === 'c4' || g.first === 'Nf3')).length, 2);
});

test('Black defenses against 1.e4 have lines, keep the table ids and are flagged defense', () => {
  const want = {
    'n-sicilian-defense': ['Sicilian Defense', ['b18', 'b19', 'b20', 'b21'], ['e4', 'c5']],
    'n-french-defense': ['French Defense', ['b22', 'b23', 'b24', 'b25'], ['e4', 'e6', 'd4', 'd5']],
    'n-caro-kann-defense': ['Caro-Kann Defense', ['b26', 'b27', 'b28'], ['e4', 'c6', 'd4', 'd5']],
    'n-scandinavian-defense': ['Scandinavian Defense', ['b29', 'b30'], ['e4', 'd5', 'exd5', 'Qxd5']],
    'n-pirc-defense': ['Pirc Defense', ['b31', 'b32', 'b33'], ['e4', 'd6', 'd4', 'Nf6', 'Nc3', 'g6']],
    'n-modern-defense': ['Modern Defense', ['b34', 'b35'], ['e4', 'g6', 'd4', 'Bg7']],
    'n-alekhine-defense': ['Alekhine Defense', ['b36', 'b37', 'b38'], ['e4', 'Nf6']],
  };
  for (const [id, [name, ids, prefix]] of Object.entries(want)) {
    const g = byId[id];
    assert.ok(g, id);
    assert.equal(g.name, name); assert.deepEqual(g.lineIds, ids); assert.deepEqual(g.prefix, prefix, id);
    assert.equal(g.side, 'black'); assert.equal(g.defense, true); assert.equal(g.first, 'e4');
  }
});

test('Black defenses against 1.d4 have lines, keep the table ids and are flagged defense', () => {
  const want = {
    'n-kings-indian-defense': ["King's Indian Defense", ['d07', 'd08', 'd09'], ['d4', 'Nf6']],
    'n-grunfeld-defense': ['Grünfeld Defense', ['d10', 'd11', 'd12'], ['d4', 'Nf6', 'c4', 'g6', 'Nc3', 'd5']],
    'n-nimzo-indian-defense': ['Nimzo-Indian Defense', ['d13', 'd14', 'd15', 'd16'], ['d4', 'Nf6', 'c4', 'e6', 'Nc3', 'Bb4']],
    'n-queens-gambit-accepted': ["Queen's Gambit Accepted", ['d17', 'd18', 'd19', 'd20'], ['d4', 'd5', 'c4', 'dxc4']],
    'n-dutch-defense': ['Dutch Defense', ['d21', 'd22', 'd23', 'd24'], ['d4', 'f5']],
    'n-benko-gambit': ['Benko Gambit', ['d25', 'd26', 'd27'], ['d4', 'Nf6', 'c4', 'c5', 'd5', 'b5']],
  };
  for (const [id, [name, ids, prefix]] of Object.entries(want)) {
    const g = byId[id];
    assert.ok(g, id);
    assert.equal(g.name, name); assert.deepEqual(g.lineIds, ids); assert.deepEqual(g.prefix, prefix, id);
    assert.equal(g.side, 'black'); assert.equal(g.defense, true); assert.equal(g.first, 'd4');
  }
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
  for (const id of ['n-english-opening', 'n-kings-indian-attack', 'n-reti-opening', 'n-zukertort-opening']) assert.deepEqual(where(w, id), ['Other first moves'], id);
  for (const [side, lists] of [['white', w], ['black', b]]) {
    const ids = lists.flatMap(l => l.groups.map(g => g.id)).sort();
    assert.deepEqual(ids, groups.filter(g => g.side === side).map(g => g.id).sort(), side);
  }
});
