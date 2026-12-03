import { tagAccuracyText } from './motifutil.js';
import { h, plural } from '../util.js';
import { cpuData, hasPausedGame } from './play.js';

// Learning-session setup (also the "Train" nav target).
export function trainScreen(app, params, host) {
  const { store, core } = app;
  const game = app.game();
  const wrap = h('div', { class: 'settings stack-gap' });
  host.appendChild(wrap);
  wrap.append(app.backBar('Train'));
  if (!game) return;
  const gs = store.gameState(game.id);

  const unlocked = game.modules.filter(m => core.moduleStatus(game, gs, m.id) !== 'locked');
  const current = unlocked.find(m => core.moduleStatus(game, gs, m.id) !== 'mastered') || unlocked[0];
  // Choices are kept on `params` (the same object app.refresh redraws with), so a redraw on a
  // sync-status, theme or layout change keeps them. '' is a real choice: "Mixed".
  const fallback = (current && current.id) || '';
  let moduleId = params.moduleId != null ? params.moduleId : fallback;
  // a remembered module may have been locked since (e.g. a reset synced from another device)
  if (moduleId && !unlocked.some(m => m.id === moduleId)) moduleId = fallback;
  let length = params.length || app.learningLength();
  let openEnded = !!params.openEnded;
  const remember = () => { params.moduleId = moduleId; params.length = length; params.openEnded = openEnded; };

  wrap.append(h('div', { class: 'card' },
    h('h3', null, 'Quick session'),
    h('p', { class: 'muted' }, `${app.quickLength()} items mixed from reviews, weak spots and new material.`),
    h('button', { class: 'btn primary block', onClick: () => app.startQuick() }, 'Start quick session')));

  if (game.renderPlay) {
    const resume = hasPausedGame(game);
    const r = cpuData(store, game).rating;
    wrap.append(h('div', { class: 'card playcta' },
      h('h3', null, 'Play the computer'),
      h('p', { class: 'muted' }, resume ? 'Your game is waiting, with the clocks stopped.' : `A full game against a computer that plays at your level (now ${r}). You get the PGN afterwards for Review a game.`),
      h('button', { class: 'btn primary block', onClick: () => { if (!app.requireLibs(game)) return; app.go('play'); } }, resume ? 'Carry on your game' : 'Play the computer')));
  }

  if (game.renderPlay && game.openingGroups && game.openingGroups.length) {
    wrap.append(h('div', { class: 'card playcta' },
      h('h3', null, 'Practice an opening'),
      h('p', { class: 'muted' }, 'Pick a defense or an opening and play it against the computer, which follows your repertoire lines while it can. Not rated.'),
      h('button', { class: 'btn block', onClick: () => { if (!app.requireLibs(game)) return; app.go('practice'); } }, 'Practice an opening'),
      h('button', { class: 'btn block', style: { marginTop: '8px' }, onClick: () => app.go('openings') }, 'Browse the openings')));
  }

  const card = h('div', { class: 'card' });
  card.append(h('h3', null, 'Learning session'),
    h('p', { class: 'muted' }, 'Longer, for sitting down. Starts with the lesson card and worked example, then drills, with a checkpoint every 20 items.'));
  const sel = h('select', { 'aria-label': 'Module', onChange: e => { moduleId = e.target.value; remember(); } },
    [h('option', { value: '' }, 'Mixed (all unlocked modules)'), ...unlocked.map(m => h('option', { value: m.id, selected: m.id === moduleId }, m.title))]);
  card.append(h('div', { class: 'setrow' }, h('label', null, 'Module'), h('div', { style: { width: '60%' } }, sel)));
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'Length' });
  const lens = [[20, '20'], [40, '40'], [60, '60'], [0, 'Open']];
  const drawSeg = () => { seg.replaceChildren(...lens.map(([n, l]) => h('button', { 'aria-pressed': String(n === 0 ? openEnded : (!openEnded && n === length)), onClick: () => { if (n === 0) openEnded = true; else { openEnded = false; length = n; } remember(); drawSeg(); } }, l))); };
  drawSeg();
  card.append(h('div', { class: 'setrow' }, h('label', null, 'Length', h('small', null, 'Open-ended runs until you finish it')), seg));
  card.append(h('button', { class: 'btn primary block', style: { marginTop: '12px' }, onClick: () => {
    if (!app.requireLibs(game)) return;
    if (game.id === 'chess' && !app.placementDone(game)) return app.go('placement');
    const then = { kind: 'learning', moduleId: moduleId || null, length: openEnded ? 100 : length, openEnded };
    const mod = moduleId && app.module(game, moduleId);
    // a concept not yet taught comes first: its teaching step, then drills on it
    const next = moduleId ? app.nextConcept(moduleId) : null;
    if (next) app.teach(next.id, { from: 'train', then: { kind: 'learning', moduleId, length: 10 } });
    else if (mod && mod.lessonCard) app.go('lesson', { moduleId, from: 'train', then });
    else app.go('session', then);
  } }, 'Start learning session'));
  wrap.append(card);
  const pats = patternCard(app, game, gs);
  if (pats) wrap.append(pats);
}

/** Every pattern lesson (pin, skewer, fork...), grouped by module, one tap from Train. Each opens its lesson, which
 *  has the worked examples and "Practice this pattern". Locked modules' lessons can still be read, as on the lesson card. */
function patternCard(app, game, gs) {
  const groups = game.modules.map(m => ({ m, list: app.motifsFor(game, m.id) })).filter(g => g.list.length);
  if (!groups.length) return null;
  const card = h('div', { class: 'card motiflist train-patterns' }, h('h3', null, 'Pattern lessons'),
    h('p', { class: 'muted' }, 'Pick one pattern to study and practise on its own.'));
  for (const { m, list } of groups) {
    const locked = app.core.moduleStatus(game, gs, m.id) === 'locked';
    card.append(h('div', { class: 'eyebrow patgroup' }, m.title + (locked ? ' · locked' : '')));
    for (const mo of list) {
      const acc = tagAccuracyText(app, gs, mo.id);
      card.append(h('button', { class: 'motifrow', 'aria-label': `${mo.title}. ${acc ? 'Accuracy ' + acc : 'Not tried yet'}`, onClick: () => app.go('motif', { moduleId: m.id, motifId: mo.id, from: 'train' }) },
        h('span', { class: 'mt' }, mo.title), h('span', { class: 'ms' }, mo.summary || ''), h('span', { class: 'ma' }, acc ? `Your accuracy: ${acc}` : 'Not tried yet')));
    }
  }
  return card;
}

export function placementIntroScreen(app, params, host) {
  const game = app.game();
  const wrap = h('div', { class: 'settings stack-gap' });
  host.appendChild(wrap);
  wrap.append(app.backBar('Placement'));
  wrap.append(h('div', { class: 'card' },
    h('div', { class: 'eyebrow' }, 'First session'),
    h('h1', { style: { marginBottom: '8px' } }, 'Find your starting level'),
    h('p', null, '15 puzzles, easy to hard. How many you solve sets your puzzle band. This is a rough estimate, not a rating, and you can change the band in Settings.'),
    h('div', { class: 'actions', style: { marginTop: '12px' } },
      h('button', { class: 'btn primary big block', onClick: () => app.startPlacement() }, 'Start placement'),
      h('button', { class: 'btn block', onClick: () => {
        app.store.update(() => {
          const gs = app.store.gameState(game.id);
          gs.placement = { done: true, estimate: null, skipped: true, at: Date.now(), updatedAt: Date.now() };
          gs.settings = gs.settings || {}; gs.settings.puzzleBand = { min: 1000, max: 1600 }; gs.settings.updatedAt = Date.now();
        });
        app.store.saveNow();
        app.go('home');
      } }, 'Skip: use 1000–1600'))));
}
