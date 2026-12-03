// Openings: the index (White and Black tabs, grouped by first move) and the opening page, which is the teaching step
// for an opening concept ("op:<groupId>"). Content fields are shown as written; an empty slot reads "Not written yet".
import { h, paragraphs } from '../util.js';
import { groupsByFirst } from './practice.js';
import { pgnToSan } from '../../chess/drills.js';
import { recognitionRows } from '../../chess/openings.js';

const START_FEN = 'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1';

/** A labelled meter: label, a bar filled to pct (0..100, or null for "nothing yet") and the numbers as text. */
export function meter(label, pct, text) {
  return h('div', { class: 'meter', role: 'group', 'aria-label': `${label}: ${text}` },
    h('span', { class: 'ml' }, label),
    h('div', { class: 'bar' }, h('i', { style: { width: (pct == null ? 0 : Math.max(0, Math.min(100, pct))) + '%' } })),
    h('span', { class: 'mv' }, text));
}

// ---------------------------------------------------------------- index

export function openingsScreen(app, params, host) {
  const game = app.game();
  const wrap = h('div', { class: 'settings stack-gap playscreen openings' });
  host.appendChild(wrap);
  wrap.append(app.backBar('Openings', 'train'));
  if (!game || !game.openingGroups) { wrap.append(h('div', { class: 'card' }, h('p', null, 'This game has no openings.'))); return; }
  let side = params.side === 'black' ? 'black' : 'white';
  const lead = h('p', { class: 'muted' });
  const lists = h('div', { class: 'stack-gap' });
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'You play' });
  const draw = () => {
    params.side = side;
    seg.replaceChildren(...[['white', 'White'], ['black', 'Black']].map(([id, l]) => h('button', { 'aria-pressed': String(id === side), onClick: () => { side = id; draw(); } }, l)));
    lead.textContent = side === 'white' ? 'The defenses Black plays against you. Open one to read it, then drill it.' : 'The openings White plays against you. Open one to read it, then drill it.';
    lists.replaceChildren(...groupsByFirst(game, side).map(({ first, groups }) => {
      const card = h('div', { class: 'card motiflist' }, h('div', { class: 'eyebrow patgroup' }, `1.${game.formatMove(first)}`));
      for (const g of groups) {
        const n = g.lineIds.length;
        const info = n ? (n === 1 ? '1 line' : `${n} lines`) : 'No lines yet';
        const learned = n && app.conceptTaught('op:' + g.id);
        card.append(h('button', { class: 'motifrow', 'aria-label': `${g.name}. ${info}${learned ? '. Learned' : ''}`, onClick: () => app.go('opening', { groupId: g.id, from: 'openings' }) },
          h('span', { class: 'mt' }, g.name), h('span', { class: 'ma' }, info + (learned ? ' · Learned' : ''))));
      }
      return card;
    }));
  };
  draw();
  wrap.append(h('div', { class: 'card' }, h('div', { class: 'setrow' }, h('label', null, 'You play'), seg), lead), lists);
}

// ---------------------------------------------------------------- one opening

const NOT_WRITTEN = () => h('p', { class: 'muted notwritten' }, 'Not written yet');

/** A content slot: its paragraphs as written (bullet lines keep their line breaks), or the muted "Not written yet".
 *  When the text came from Wikibooks, `src` ({page,url,title}) adds the attribution line under it. */
function slot(text, src) {
  const ps = typeof text === 'string' ? paragraphs(text) : [];
  if (!ps.length) return NOT_WRITTEN();
  return h('div', { class: 'slot' }, ps.map(p => h('p', p.includes('\n') ? { style: { whiteSpace: 'pre-line' } } : null, p)),
    src && src.url ? h('p', { class: 'muted fromwiki' }, 'From Wikibooks: ',
      h('a', { href: src.url, target: '_blank', rel: 'noopener' }, src.title || src.page), ', CC BY-SA') : null);
}

export function openingScreen(app, params, host) {
  const game = app.game();
  const wrap = h('div', { class: 'lesson concept opening stack-gap' });
  host.appendChild(wrap);
  const group = game && game.openingGroups && game.openingGroups.find(g => g.id === params.groupId);
  const back = () => (params.from === 'home' || params.from === 'train' ? app.go(params.from) : app.go('openings', { side: group ? group.side : 'white' }));
  wrap.append(h('div', { class: 'homebar', style: { justifyContent: 'flex-start', gap: '10px' } },
    h('button', { class: 'iconbtn', 'aria-label': 'Back', onClick: back }, '←'),
    h('h2', null, group ? group.name : 'Opening')));
  if (!group) { wrap.append(h('p', null, 'Opening not found.')); return; }

  const handles = [];
  let dead = false;
  const lessons = (game.openingLessons && game.openingLessons.openings && game.openingLessons.openings[group.id]) || {};
  const table = game.openingsTable || [];
  const srcOf = key => (lessons.sources || []).find(x => (x.slots || []).includes(key));
  const ready = !app.needsLibs(game) || app.libs.status === 'ok';
  const hasLines = group.lineIds.length > 0;
  const board = (parent, sans, caption) => {
    if (!sans.length) return;
    const bh = h('div', { class: 'lessonboard' });
    parent.append(bh);
    if (!ready) { bh.append(app.libs.status === 'error' ? app.libError() : h('p', { class: 'muted' }, 'Loading chess libraries…')); return; }
    try {
      const hd = game.renderLesson({ example: { fen: START_FEN, solution: sans, notation: 'san', caption: caption || '', orientation: group.side } }, bh, { ...app.ctx('lesson'), noBody: true });
      if (hd) handles.push(hd);
    } catch (e) { console.error(e); bh.append(h('p', { class: 'muted' }, 'This board could not be drawn.')); }
  };
  const fmt = sans => game.formatLine(sans.map((s, i) => (i % 2 === 0 ? (i / 2 + 1) + '. ' + s : s)).join(' '));

  // 1. Recognition
  const rec = h('div', { class: 'card sec-recognition' },
    h('div', { class: 'eyebrow' }, group.side === 'white' ? 'As White' : 'As Black'),
    h('h1', { style: { marginBottom: '10px' } }, group.name),
    h('h3', { style: { marginBottom: '8px' } }, '1. Recognition'));
  if (group.prefix && group.prefix.length) rec.append(h('p', { class: 'moves' }, fmt(group.prefix)));
  board(rec, group.prefix || []);
  const rows = recognitionRows(group, table);
  if (rows.length) {
    rec.append(h('ul', { class: 'spotlist rowlist' }, rows.map(r => h('li', null,
      h('b', null, r.family), ' ', h('span', { class: 'muted' }, game.formatLine(r.pgn)),
      r.playerType ? h('div', null, 'Player type: ' + r.playerType) : null,
      r.aim ? h('div', null, 'Aim: ' + r.aim) : null))));
  }
  rec.append(slot(lessons.recognition, srcOf('recognition')));
  wrap.append(rec);

  // 2. The opponent's main lines and aims
  const main = h('div', { class: 'card sec-lines' }, h('h3', { style: { marginBottom: '8px' } }, "2. The opponent's main lines and aims"));
  if (!hasLines) main.append(h('p', { class: 'muted' }, 'No lines yet'));
  const lineInfo = id => {
    const d = game.getDrill(id); const p = d && d.payload;
    return p ? { id, moves: p.moves || [], against: p.against, note: p.note, raw: game.repertoireLine(id) } : null;
  };
  const infos = group.lineIds.map(lineInfo).filter(Boolean);
  for (const L of infos) {
    const aimRow = bestRow(table, L.moves);
    const box = h('div', { class: 'linebox' });
    box.append(h('h4', null, L.against ? 'Against ' + L.against : 'Line ' + L.id), h('p', { class: 'moves' }, fmt(L.moves)));
    board(box, L.moves);
    if (L.raw && L.raw.deepestNamedPosition) box.append(h('p', null, h('b', null, 'Deepest named position: '), L.raw.deepestNamedPosition));
    if (aimRow && aimRow.aim) box.append(h('p', null, h('b', null, 'Aim: '), aimRow.aim));
    box.append(slot(mainLinesOf(lessons)[L.id], srcOf('mainLines.' + L.id)));
    main.append(box);
  }
  wrap.append(main);

  // 3. Your objectives and counters
  const obj = h('div', { class: 'card sec-objectives' }, h('h3', { style: { marginBottom: '8px' } }, '3. Your objectives and counters'),
    h('h4', null, 'Your objectives'), slot(lessons.objectives));
  for (const L of infos) {
    obj.append(h('div', { class: 'linebox' }, h('h4', null, L.against ? 'Against ' + L.against : 'Line ' + L.id),
      L.note ? h('p', null, L.note) : h('p', { class: 'muted notwritten' }, 'Not written yet'),
      h('h5', null, 'Counters'), slot(countersOf(lessons)[L.id])));
  }
  wrap.append(obj);

  // actions
  const actions = h('div', { class: 'actions' });
  if (hasLines) {
    actions.append(
      h('button', { class: 'btn primary big block', onClick: () => app.startConcept('op:' + group.id, { kind: (params.then && params.then.kind) || 'quick', moduleId: 'm4', length: 10 }) }, 'Start drills on this opening'),
      h('button', { class: 'btn big block', onClick: () => { if (app.requireLibs(game)) app.go('practice', { side: group.side, groupId: group.id }); } }, 'Practice against the computer'));
  } else actions.append(h('p', { class: 'muted' }, 'No lines yet'));
  wrap.append(actions);

  return () => { dead = true; handles.forEach(x => { try { x.destroy && x.destroy(); } catch (e) { /* */ } }); };
}

const mainLinesOf = l => (l && l.mainLines && typeof l.mainLines === 'object' ? l.mainLines : {});
const countersOf = l => (l && l.counters && typeof l.counters === 'object' ? l.counters : {});

/** The longest openings-table row whose moves are the start of this line, or null. */
function bestRow(table, moves) {
  let best = null, bestLen = 0;
  for (const r of table) {
    const m = pgnToSan(r.pgn);
    if (m.length > bestLen && m.length <= moves.length && m.every((s, i) => moves[i] === s)) { best = r; bestLen = m.length; }
  }
  return best;
}
