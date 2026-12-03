import { h, paragraphs } from '../util.js';
import { tagAccuracyText, routineBlock } from './motifutil.js';

// Lesson card page. params: {moduleId, from, then:{...session params}} ; if `then` given, the button starts drills.
export function lessonScreen(app, params, host) {
  const game = app.game();
  const m = app.module(game, params.moduleId);
  const wrap = h('div', { class: 'lesson stack-gap' });
  host.appendChild(wrap);
  wrap.append(app.backBar(m ? m.title : 'Lesson', params.from === 'train' || params.from === 'progress' ? params.from : 'home'));
  if (!m) { wrap.append(h('p', null, 'Module not found.')); return; }
  const card = m.lessonCard;
  const body = h('div', { class: 'card' });
  wrap.append(body);
  if (!card) body.append(h('p', null, 'No lesson card for this module yet.'));
  else {
    body.append(h('div', { class: 'eyebrow' }, 'Lesson card'), h('h2', { style: { marginBottom: '10px' } }, card.title || m.title));
    paragraphs(card.body).forEach(p => body.append(h('p', null, p)));
    if (card.example && game.renderLesson) {
      body.append(h('div', { class: 'eyebrow', style: { marginTop: '14px' } }, 'Worked example'));
      const bh = h('div', { class: 'lessonboard' });
      body.append(bh);
      let handle;
      if (!app.needsLibs(game) || app.libs.status === 'ok') {
        try { handle = game.renderLesson(card, bh, { ...app.ctx('lesson'), noBody: true }); } catch (e) { bh.append(h('p', { class: 'muted' }, 'The example board could not be drawn.')); }
      } else body.append(app.libError());
      // a drawn example board carries the caption itself (shown once its last move is reached);
      // add it here only when the board could not include it
      if (card.example.caption && !bh.querySelector('.gm-caption')) body.append(h('p', { class: 'muted', style: { fontSize: '14px' } }, card.example.caption));
      var cleanup = () => { try { handle && handle.destroy && handle.destroy(); } catch (e) { /* */ } };
    }
  }
  // lesson index: the search routine, then the module's concepts in order (not in the learning-session flow, which has `then`)
  const motifs = params.then ? [] : app.motifsFor(game, m.id);
  const concepts = params.then || !game.conceptsFor ? [] : game.conceptsFor(m.id);
  const gs = app.store.gameState(game.id);
  const nextC = concepts.length ? app.nextConcept(m.id) : null;
  const learned = concepts.filter(c => app.conceptTaught(c.id));
  if (motifs.length) {
    const data = app.motifData(game);
    const rb = data && routineBlock(data.routine);
    if (rb) wrap.append(h('div', { class: 'card routine' }, h('div', { class: 'eyebrow' }, 'The search routine'), data.routine.title ? h('h3', { style: { marginBottom: '8px' } }, data.routine.title) : null, rb));
  }
  if (concepts.length) {
    const list = h('div', { class: 'card motiflist concepts' }, h('div', { class: 'eyebrow' }, 'Concepts'));
    for (const c of concepts) {
      const done = app.conceptTaught(c.id);
      const acc = done ? app.conceptAccuracy(c.id) : null;
      const status = done ? (acc ? `Learned \u00b7 ${acc.pct}%` : 'Learned') : 'Not learned yet';
      const mo = c.kind === 'motif' ? app.motifById(game, c.motifId || c.id) : null;
      const isNext = !!nextC && nextC.id === c.id;
      list.append(h('button', { class: 'motifrow' + (isNext ? ' next' : ''), 'aria-label': `${c.title}. ${status}${isNext ? '. Next' : ''}`, onClick: () => app.teach(c.id, { from: params.from || 'home' }) },
        h('span', { class: 'mt' }, c.title, isNext ? h('span', { class: 'nextchip' }, 'Next') : null),
        h('span', { class: 'ms' }, (mo && mo.summary) || ''), h('span', { class: 'ma' }, status)));
    }
    wrap.append(list);
  } else if (motifs.length) {
    const list = h('div', { class: 'card motiflist' }, h('div', { class: 'eyebrow' }, 'Pattern lessons'));
    for (const mo of motifs) {
      const acc = tagAccuracyText(app, gs, mo.id);
      list.append(h('button', { class: 'motifrow', 'aria-label': `${mo.title}. ${acc ? 'Accuracy ' + acc : 'Not tried yet'}`, onClick: () => app.go('motif', { moduleId: m.id, motifId: mo.id, from: params.from || 'home' }) },
        h('span', { class: 'mt' }, mo.title), h('span', { class: 'ms' }, mo.summary || ''), h('span', { class: 'ma' }, acc ? `Your accuracy: ${acc}` : 'Not tried yet')));
    }
    wrap.append(list);
  }
  const locked = app.core.moduleStatus(game, app.store.gameState(game.id), m.id) === 'locked';
  const row = h('div', { class: 'actions' });
  if (params.then) row.append(h('button', { class: 'btn primary big block', onClick: () => app.go('session', params.then) }, 'Start drills'));
  else if (!locked && concepts.length) {
    if (nextC) row.append(h('button', { class: 'btn ' + (learned.length ? 'big block' : 'primary big block'), onClick: () => app.teach(nextC.id, { from: params.from || 'home' }) }, `Learn next: ${nextC.title}`));
    if (learned.length) row.append(h('button', { class: 'btn primary big block', onClick: () => app.startQuick(m.id) }, "Practice what you've learned"));
  }
  else if (!locked) row.append(h('button', { class: 'btn primary big block', onClick: () => app.startQuick(m.id) }, 'Practice this module'));
  else row.append(h('p', { class: 'muted' }, 'This module is locked. It opens when the one before it is mastered, or you can unlock it in Settings.'));
  wrap.append(row);
  return cleanup;
}
