import { h, paragraphs } from '../util.js';
import { motifScreen } from './motif.js';

// The teaching step for a concept that is not a motif lesson (card and opening concepts); motif concepts use the
// motif screen. params: {conceptId, moduleId, from, then:{kind,...}}. The button marks the concept learned and starts
// its drills.
export function conceptScreen(app, params, host) {
  const game = app.game();
  const c = game && game.conceptById ? game.conceptById(params.conceptId) : null;
  if (c && c.kind === 'motif' && app.motifById(game, c.motifId || c.id)) return motifScreen(app, { ...params, motifId: c.motifId || c.id }, host);
  const wrap = h('div', { class: 'lesson concept stack-gap' });
  host.appendChild(wrap);
  const goBack = () => (params.from === 'train' ? app.go('train') : app.go('lesson', { moduleId: params.moduleId || (c && c.moduleId), from: params.from || 'home' }));
  wrap.append(h('div', { class: 'homebar', style: { justifyContent: 'flex-start', gap: '10px' } },
    h('button', { class: 'iconbtn', 'aria-label': 'Back', onClick: goBack }, '←'),
    h('h2', null, c ? c.title : 'Lesson')));
  if (!c) { wrap.append(h('p', null, 'Lesson not found.')); return; }
  const module = app.module(game, c.moduleId);
  const kind = (params.then && params.then.kind) || 'quick';
  const drillCount = Object.values(c.drills || {}).some(v => Array.isArray(v) && v.length);
  const handles = [];
  let dead = false;

  // text: the lesson card's paragraphs this concept uses, then its own text
  const cardParas = module && module.lessonCard ? paragraphs(module.lessonCard.body) : [];
  const paras = [...(c.cardParagraphs || []).map(i => cardParas[i]).filter(Boolean), ...paragraphs(c.text)];
  const text = h('div', { class: 'card' },
    h('div', { class: 'eyebrow' }, module ? module.title : 'Lesson'),
    h('h1', { style: { marginBottom: '10px' } }, c.title));
  if (paras.length) paras.forEach(p => text.append(h('p', null, p)));
  else text.append(h('p', { class: 'muted' }, "Lesson text for this concept hasn't been added yet."));
  wrap.append(text);

  if (c.kind === 'opening') {
    const group = (game.openingGroups || []).find(g => 'op:' + g.id === c.id);
    const lines = h('ul', { class: 'spotlist' });
    for (const id of (c.drills && c.drills.repertoire) || []) {
      const d = app.drill(game, id); const p = d && d.payload;
      if (p) lines.append(h('li', null, (p.note ? p.note + ': ' : '') + (p.moves || []).join(' ')));
    }
    wrap.append(h('div', { class: 'card' },
      h('div', { class: 'eyebrow' }, group ? (group.side === 'white' ? 'As White' : 'As Black') : 'Opening'),
      h('h3', { style: { marginBottom: '8px' } }, 'Lines to learn'), lines));
  }

  // worked examples
  const ready = !app.needsLibs(game) || app.libs.status === 'ok';
  for (const ex of c.examples || []) {
    let card = null;
    if (ex.kind === 'card') card = module && module.lessonCard && module.lessonCard.example ? module.lessonCard : null;
    else if (ex.kind === 'endgame') {
      const d = app.drill(game, ex.id); const p = d && d.payload;
      if (p) card = { title: p.title, example: { fen: p.fen, solution: p.line, notation: 'san', caption: p.note } };
    }
    if (!card) continue;
    const bh = h('div', { class: 'lessonboard' });
    wrap.append(h('div', { class: 'card' }, h('div', { class: 'eyebrow' }, 'Worked example'), bh));
    if (!ready) { bh.append(app.libs.status === 'error' ? app.libError() : h('p', { class: 'muted' }, 'Loading chess libraries…')); continue; }
    try { const hd = game.renderLesson(card, bh, { ...app.ctx('lesson'), noBody: true }); if (hd) handles.push(hd); }
    catch (e) { console.error(e); bh.append(h('p', { class: 'muted' }, 'This example could not be drawn.')); }
  }

  wrap.append(h('div', { class: 'actions' }, drillCount
    ? h('button', { class: 'btn primary big block', onClick: () => app.startConcept(c.id, { kind, moduleId: c.moduleId, length: 10 }) }, 'Start drills on this concept')
    : h('button', { class: 'btn primary big block', onClick: () => app.markLearned(c.id, c.moduleId) }, 'Mark as learned')));

  return () => { dead = true; handles.forEach(x => { try { x.destroy && x.destroy(); } catch (e) { /* */ } }); };
}
