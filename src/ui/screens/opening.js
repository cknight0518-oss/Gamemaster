// Openings: the index (White and Black tabs, grouped by first move) and the opening page, which is the teaching step
// for an opening concept ("op:<groupId>"). Content fields are shown as written; an empty slot reads "Not written yet".
import { h, paragraphs } from '../util.js';
import { byFirst } from './practice.js';
import { recognitionRows, indexLists } from '../../chess/openings.js';
import { lessonFor, pagesFor, pageIndex, pageKey, openingTitle, lineHeading, chapterAt, noteAt } from '../../chess/openingpages.js';
import { renderLinePage } from './openingline.js';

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
    lead.textContent = side === 'white' ? 'The defenses Black plays against you, and other first moves you could try.' : 'The openings White plays against you, and defenses you could play.';
    lists.replaceChildren(...indexLists(game.openingGroups, side).map(list => h('section', { class: 'stack-gap oplist' },
      h('h3', { class: 'oplist-title' }, list.title),
      ...byFirst(list.groups).map(({ first, groups }) => {
        const card = h('div', { class: 'card motiflist' }, h('div', { class: 'eyebrow patgroup' }, `1.${game.formatMove(first)}`));
        for (const g of groups) {
          const n = g.lineIds.length;
          const info = n ? (n === 1 ? '1 line' : `${n} lines`) : 'No lines yet';
          const learned = n && app.conceptTaught('op:' + g.id);
          card.append(h('button', { class: 'motifrow', 'aria-label': `${g.name}. ${info}${learned ? '. Learned' : ''}`, onClick: () => app.go('opening', { groupId: g.id, from: 'openings' }) },
            h('span', { class: 'mt' }, g.name), h('span', { class: 'ma' }, info + (learned ? ' · Learned' : ''))));
        }
        return card;
      }))));
  };
  draw();
  wrap.append(h('div', { class: 'card' }, h('div', { class: 'setrow' }, h('label', null, 'You play'), seg), lead), lists);
}

// ---------------------------------------------------------------- one opening: Overview / Line 1..n / Test

const NOT_WRITTEN = () => h('p', { class: 'muted notwritten' }, 'Not written yet');
const STAR = ' *';

/** Wikibooks text: its paragraphs as written (bullet lines keep their breaks) and the attribution line. */
function wikiText(text, src) {
  const ps = typeof text === 'string' ? paragraphs(text) : [];
  if (!ps.length) return NOT_WRITTEN();
  return h('div', { class: 'slot' }, ps.map(p => h('p', p.includes('\n') ? { style: { whiteSpace: 'pre-line' } } : null, p)),
    src && src.url ? h('p', { class: 'muted fromwiki' }, 'From Wikibooks: ',
      h('a', { href: src.url, target: '_blank', rel: 'noopener' }, src.title || src.page), ', CC BY-SA') : null);
}

/** Claude-written (or other) text: paragraphs, with " *" after the last when by === 'claude'; or "Not written yet". */
function written(text, by) {
  const ps = typeof text === 'string' ? paragraphs(text) : [];
  if (!ps.length) return NOT_WRITTEN();
  return h('div', { class: 'slot' }, ps.map((p, i) => h('p', null, p, by === 'claude' && i === ps.length - 1 ? STAR : '')));
}

export function openingScreen(app, params, host) {
  const game = app.game();
  const wrap = h('div', { class: 'lesson concept opening stack-gap' });
  host.appendChild(wrap);
  const group = game && game.openingGroups && game.openingGroups.find(g => g.id === params.groupId);
  const lesson = lessonFor(game && game.openingLessons, group ? group.id : '');
  const back = () => (params.from === 'home' || params.from === 'train' ? app.go(params.from) : app.go('openings', { side: group ? group.side : 'white' }));
  wrap.append(h('div', { class: 'homebar', style: { justifyContent: 'flex-start', gap: '10px' } },
    h('button', { class: 'iconbtn', 'aria-label': 'Back', onClick: back }, '←'),
    h('h2', null, group ? openingTitle(lesson, group) : 'Opening')));
  if (!group) { wrap.append(h('p', null, 'Opening not found.')); return; }

  const pages = pagesFor(group);
  const tabs = h('nav', { class: 'op-tabs', 'aria-label': 'Pages of this opening' });
  const pageHost = h('div', { class: 'op-page' });
  const foot = h('p', { class: 'op-foot muted', hidden: true }, '* Written by Claude.');
  wrap.append(tabs, pageHost, foot);
  let cleanup = null;
  let cur = -1;

  const label = p => (p.kind === 'overview' ? 'Overview' : p.kind === 'test' ? 'Test' : 'Line ' + p.n);
  const show = (i, scroll) => {
    if (cleanup) { try { cleanup(); } catch (e) { console.error(e); } cleanup = null; }
    cur = i;
    const page = pages[i];
    params.page = pageKey(page);
    tabs.replaceChildren(...pages.map((p, k) => h('button', { type: 'button', class: 'op-tab', 'aria-current': k === i ? 'page' : false, onClick: () => { if (k !== cur) show(k, true); } }, label(p))));
    pageHost.replaceChildren();
    wrap.classList.toggle('op-wide', page.kind === 'line');
    const nextOf = () => (i + 1 < pages.length ? { onNext: () => show(i + 1, true), nextLabel: 'Next: ' + label(pages[i + 1]) } : {});
    let claude = false;
    if (page.kind === 'overview') { cleanup = overviewPage(app, game, group, lesson, pageHost, k => show(k, true), params); claude = lesson.overview.by === 'claude' && !!(lesson.overview.about || lesson.overview.plan); }
    else if (page.kind === 'line') {
      cleanup = renderLinePage(app, game, group, lesson, page.lineId, pageHost, { n: page.n, count: group.lineIds.length, ...nextOf() });
      claude = (lesson.lines[page.lineId] || {}).by === 'claude';
    } else { cleanup = testPage(app, game, group, lesson, pageHost, params); claude = group.lineIds.some(id => (lesson.lines[id] || {}).by === 'claude'); }
    foot.hidden = !claude;
    if (scroll && wrap.scrollIntoView) wrap.scrollIntoView({ block: 'start' });
  };
  show(pageIndex(pages, params.page), false);
  return () => { if (cleanup) try { cleanup(); } catch (e) { /* */ } };
}

function overviewPage(app, game, group, lesson, host, goTo, params) {
  const handles = [];
  const ov = lesson.overview;
  const table = game.openingsTable || [];
  const hasLines = group.lineIds.length > 0;
  const fmt = sans => game.formatLine(sans.map((s, i) => (i % 2 === 0 ? (i / 2 + 1) + '. ' + s : s)).join(' '));
  const card = h('div', { class: 'card op-overview' },
    h('div', { class: 'eyebrow' }, group.side === 'white' ? 'As White' : 'As Black'),
    h('h1', { style: { marginBottom: '6px' } }, group.name));
  if (group.prefix && group.prefix.length) {
    card.append(h('p', { class: 'moves' }, fmt(group.prefix)));
    const bh = h('div', { class: 'lessonboard' });
    card.append(bh);
    const ready = !app.needsLibs(game) || app.libs.status === 'ok';
    if (!ready) bh.append(app.libs.status === 'error' ? app.libError() : h('p', { class: 'muted' }, 'Loading chess libraries…'));
    else {
      try {
        const hd = game.renderLesson({ example: { fen: START_FEN, solution: group.prefix, notation: 'san', caption: '', orientation: group.side } }, bh, { ...app.ctx('lesson'), noBody: true });
        if (hd) handles.push(hd);
      } catch (e) { console.error(e); bh.append(h('p', { class: 'muted' }, 'This board could not be drawn.')); }
    }
  }
  card.append(h('h3', null, 'What it is and how to spot it'), written(ov.about, ov.by), h('h3', null, 'Your plan'), written(ov.plan, ov.by));
  const rows = recognitionRows(group, table);
  if (rows.length) {
    card.append(h('ul', { class: 'spotlist rowlist op-rows' }, rows.map(r => h('li', null,
      h('b', null, r.family), ' ', h('span', { class: 'muted' }, game.formatLine(r.pgn)),
      r.aim ? h('div', { class: 'muted' }, 'Aim: ' + r.aim) : null))));
  }
  if (lesson.wikibooks) card.append(h('details', { class: 'op-wiki' }, h('summary', null, 'Read more from Wikibooks'), wikiText(lesson.wikibooks.text, lesson.wikibooks.source)));
  host.append(card);

  const lines = h('div', { class: 'card motiflist op-linelist' }, h('h3', null, 'The lines'));
  if (!hasLines) lines.append(h('p', { class: 'muted' }, 'No lines yet'));
  group.lineIds.forEach((id, i) => {
    const rep = game.repertoireLine(id) || { id };
    lines.append(h('button', { class: 'motifrow', onClick: () => goTo(i + 1) },
      h('span', { class: 'mt' }, `Line ${i + 1}: ${lineHeading(lesson.lines[id], rep)}`),
      h('span', { class: 'ms' }, fmt(rep.moves || []))));
  });
  host.append(lines);

  const actions = h('div', { class: 'actions' });
  if (hasLines) {
    actions.append(
      h('button', { class: 'btn primary big block', onClick: () => goTo(1) }, 'Start with line 1'),
      // opened from the curriculum (teach then drill): the drills are one tap away, as before the pages existed
      ...(params && params.then ? [drillsButton(app, group, params)] : []),
      h('button', { class: 'btn big block', onClick: () => { if (app.requireLibs(game)) app.go('practice', { side: group.side, groupId: group.id }); } }, 'Practice against the computer'));
  } else actions.append(h('p', { class: 'muted' }, 'No lines yet'));
  host.append(actions);
  return () => handles.forEach(x => { try { x.destroy && x.destroy(); } catch (e) { /* */ } });
}

/** "Start drills on this opening": marks it taught and starts a session (the curriculum's kind when it sent us here). */
function drillsButton(app, group, params) {
  const then = (params && params.then) || {};
  return h('button', { class: 'btn big block', onClick: () => app.startConcept('op:' + group.id, { kind: then.kind || 'quick', moduleId: then.moduleId || 'm4', length: then.length || 10 }) }, 'Start drills on this opening');
}

function testPage(app, game, group, lesson, host, params) {
  app.markTaught('op:' + group.id);   // starting the Test puts the opening's drills in the normal queue
  const card = h('div', { class: 'card op-test' },
    h('p', { class: 'muted' }, 'Play your moves on the board. The other side plays itself. Two tries a move; nothing is recorded.'));
  host.append(card);
  let handle = null;
  const ready = !app.needsLibs(game) || app.libs.status === 'ok';
  if (!ready) card.append(app.libs.status === 'error' ? app.libError() : h('p', { class: 'muted' }, 'Loading chess libraries…'));
  else {
    const lines = group.lineIds.map(id => {
      const rep = game.repertoireLine(id) || {};
      return { id, heading: lineHeading(lesson.lines[id], { id, ...rep }), moves: rep.moves || [] };
    }).filter(l => l.moves.length);
    try {
      handle = game.renderOpeningTest(card, {
        lines, side: group.side, ...app.ctx('lesson'),
        // Claude-written text keeps its asterisk here too
        hintAt: (id, ply) => { const l = lesson.lines[id] || {}; const c = chapterAt(l.chapters, ply); return c ? c.chapter.remember + (l.by === 'claude' ? STAR : '') : null; },
        noteAt: (id, ply) => { const l = lesson.lines[id] || {}; const n = noteAt(l, ply); return n ? n + (l.by === 'claude' ? STAR : '') : null; },
        onDone: () => {},
      });
    } catch (e) { console.error(e); card.append(h('p', { class: 'muted' }, 'This board could not be drawn.')); }
  }
  // opening the Test marked the opening taught, so its drills are ready
  host.append(h('div', { class: 'actions' }, drillsButton(app, group, params),
    h('button', { class: 'btn big block', onClick: () => { if (app.requireLibs(game)) app.go('practice', { side: group.side, groupId: group.id }); } }, 'Practice against the computer')));
  return () => { if (handle) try { handle.destroy(); } catch (e) { /* */ } };
}
