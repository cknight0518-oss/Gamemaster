// Home (Study book, a contents page): the wordmark and settings, a heading that is the warm-up itself, the warm-up board (playable in
// place), one primary pill and one floating card of rows. The module map lives at the top of Progress.
import { h, clear, plural, moduleShort } from '../util.js';
import { icon } from '../icons.js';
import { readMeta } from './session.js';
import { atHand, playInPlace, resultLine } from './athand.js';

export { warmup } from './athand.js';

export function modStatusText(app, game, m, gs) {
  const { core } = app;
  const st = core.moduleStatus(game, gs, m.id);
  if (st === 'locked') return { st, text: 'Locked' };
  const mm = core.moduleMastery(game, gs, m.id);
  if (st === 'mastered') return { st, text: 'Mastered', pct: 100 };
  const p = Math.round(mm.pct || 0);
  return { st, text: p > 0 ? `In progress · ${p}%` : 'Unlocked', pct: p };
}

/** Module-map row for a standalone module (drills from the user's own games): always open, no mastery bar. */
export function ownModRow(app, game, m, gs, now) {
  const { core } = app;
  const list = core.liveUserDrills(gs).filter(d => d.moduleId === m.id);
  const due = list.filter(d => core.isDue((gs.items || {})[d.id], now)).length;
  const text = list.length ? `${plural(list.length, 'drill')}${due ? ' · ' + due + ' due' : ''}` : 'Make drills in Review a game';
  return h('button', { class: 'mod own', onClick: () => app.go('own'), 'aria-label': `${m.title}. ${text}. Open the list` },
    h('div', { class: 'row' }, h('span', { class: 'name' }, m.title), h('span', { class: 'st' }, text)));
}

/** The module the Learning session row speaks for: the first unlocked one not yet mastered. */
function currentModule(app, game, gs) {
  const { core } = app;
  const open = game.modules.filter(m => !m.standalone && core.moduleStatus(game, gs, m.id) !== 'locked');
  return open.find(m => core.moduleStatus(game, gs, m.id) !== 'mastered') || open[0] || null;
}

/** "10 puzzles, 4 of them reviews": counted from a preview queue with the same parameters as Start session. */
function startSubtitle(app, game, gs, now) {
  if (app.needsPlacement(game)) return `Placement, ${plural(app.core.SCHED.placement.count, (game.itemNoun || 'item').toLowerCase())}, about ${game.placement.minutes || 8} minutes`;
  const n = app.quickLength();
  const noun = (game.itemNoun || 'item').toLowerCase();
  let reviews = 0;
  try {
    const q = app.core.buildQueue({ game, gameState: gs, now, length: n, seed: 1 });
    reviews = q.filter(id => app.core.isDue((gs.items || {})[id], now)).length;
    if (!q.length && app.firstUnlearned()) return 'Nothing taught yet: starts with a lesson';
  } catch (e) { reviews = 0; }
  return reviews ? `${plural(n, noun)}, ${reviews} of them reviews` : `${plural(n, noun)}, about ${Math.max(1, Math.round(n * 0.6))} minutes`;
}

export function homeScreen(app, params, host) {
  const { store, core } = app;
  const games = app.games();
  const game = app.game();
  const wrap = h('div', { class: 'home' });
  host.appendChild(wrap);

  wrap.append(h('div', { class: 'homebar' },
    h('span', { class: 'wordmark' }, 'Gamemaster'),
    h('button', { class: 'iconbtn', 'aria-label': 'Settings', onClick: () => app.go('settings') }, h('span', { html: icon.gear }))));

  if (!game) { wrap.append(h('p', null, 'No games installed.')); return; }

  if (games.length > 1) {
    wrap.append(h('div', { class: 'gametabs', role: 'group', 'aria-label': 'Games' },
      games.map(g => h('button', { class: 'chip', 'aria-pressed': String(g.id === game.id), onClick: () => { app.gameId = g.id; app.go('home'); } }, g.name))));
  }

  const gs = store.gameState(game.id);
  const now = Date.now();
  let streak = 0;
  try { streak = core.dayStreak(store.profile().sessions || [], now) || 0; } catch (e) { /* */ }

  const left = h('div', { class: 'home-left' }), right = h('div', { class: 'home-right' });
  wrap.append(h('div', { class: 'home-grid' }, left, right));

  if (app.needsLibs(game) && app.libs.status === 'error') left.append(app.libError());
  else if (app.needsLibs(game) && app.libs.status === 'loading') left.append(h('div', { class: 'note' }, 'Loading chess libraries…'));
  app.storageNotes().forEach(n => left.append(n));
  if (store.syncStatus === 'offline') left.append(h('div', { class: 'note' }, 'Saved on this device; account sync unavailable.'));

  // ---- the board: the session at hand, or today's warm-up
  let handle = null;
  const libsOk = app.libs.status === 'ok' || !app.needsLibs(game);
  const at = libsOk ? atHand(app, game, gs, now) : { mode: 'none' };
  if (at.mode !== 'none') {
    left.append(h('div', { class: 'home-head' }, h('h1', null, at.heading), h('p', { class: 'sub' }, at.sub)));
    const boardHost = h('div', { class: 'warmboard', 'data-drill': at.drill.id });
    const slot = h('div', { class: 'warm-slot' });
    left.append(boardHost, slot);
    if (at.mode === 'static') {
      if (game.renderMini) {
        const btn = h('button', { class: 'warm-static', 'aria-label': at.heading + ' Open it', onClick: () => at.start() });
        boardHost.append(btn);
        try { handle = game.renderMini(at.drill, btn, app.ctx('lesson')); } catch (e) { btn.remove(); }
      }
    } else {
      try {
        app.holdRefresh = true; // a background redraw would reset the board mid-attempt or wipe the result line
        // after the answer the session at hand exists (the warm-up starts it), so the pill becomes Resume
        handle = playInPlace(app, game, at, boardHost, out => { clear(slot); slot.append(resultLine(app, game, at, out)); drawPill(); });
      } catch (e) { console.error(e); boardHost.remove(); }
    }
  }

  let learnFirst = false;
  if (at.mode === 'none' && libsOk) {
    // nothing taught can be drilled: point at the next lesson instead of an empty board
    const learn = app.firstUnlearned();
    learnFirst = !!learn;
    if (learn) left.append(h('div', { class: 'home-head' }, h('h1', null, 'Time to learn something new.'), h('p', { class: 'sub' }, `Next up: ${learn.title}. Drills open once you have learned a concept.`)),
      h('div', { class: 'card learnfirst' }, h('button', { class: 'btn primary block', onClick: () => app.teach(learn.id, { then: { kind: 'quick', moduleId: learn.moduleId, length: 10 } }) }, `Start the lesson: ${learn.title}`)));
  }

  // ---- the primary pill: resume what is paused, otherwise start a session
  const startBtn = cls => h('button', { class: cls, onClick: () => app.startQuick() }, ...(cls.includes('primary') ? ['Start session', h('span', { class: 'sub' }, startSubtitle(app, game, gs, now))] : [h('span', null, 'Start session'), h('span', { class: 'fact' }, startSubtitle(app, game, gs, now))]));
  const pillSlot = h('div', { class: 'pill-slot' });
  const startRowSlot = h('div', { class: 'start-row', hidden: true });
  function drawPill() {
    // read the saved state without resuming it: resumeSession() ends a finished session as a side effect
    const open = a => (a && !a.cleared && a.game === game.id && Array.isArray(a.queue) && a.pos < a.queue.length ? { index: a.pos, total: a.queue.length, id: a.id } : null);
    const g = store.gameState(game.id);
    const sess = open(g.activeSession);
    const ap = app.placementDone(game) ? null : open(g.activePlacement);
    let pill;
    if (ap) pill = h('button', { class: 'btn primary big stack block primary-pill', onClick: () => app.resume('placement') }, `Resume placement (${Math.min(ap.index + 1, ap.total)} of ${ap.total})`);
    else if (sess) {
      const mm = readMeta();
      pill = h('button', { class: 'btn primary big stack block primary-pill', onClick: () => app.resume() },
        mm && mm.sessionId === sess.id && mm.openEnded ? `Resume session (${sess.index} done)` : `Resume session (${Math.min(sess.index + 1, sess.total)} of ${sess.total})`);
    } else pill = startBtn(learnFirst ? 'btn big stack block primary-pill' : 'btn primary big stack block primary-pill'); // one red button: the lesson card's, when a lesson comes first
    pillSlot.replaceChildren(pill);
    // with something to resume, Start session moves into the rows card
    startRowSlot.replaceChildren(...(ap || sess ? [startBtn('row')] : []));
    startRowSlot.hidden = !(ap || sess);
  }
  right.append(pillSlot);

  // ---- the other ways to train
  const row = (label, fact, onClick, cls = '') => h('button', { class: 'row' + cls, onClick }, h('span', null, label), h('span', { class: 'fact' }, fact));
  const rows = h('nav', { class: 'card rows', 'aria-label': 'More ways to train' });
  rows.append(startRowSlot);
  rows.append(row('Rush', `Record ${(gs.rush && gs.rush.high) || 0}`, () => app.startRush()));
  const cur = currentModule(app, game, gs);
  if (cur) {
    let pct = 0; try { pct = Math.round(core.moduleMastery(game, gs, cur.id).pct || 0); } catch (e) { /* */ }
    rows.append(row('Learning session', `${moduleShort(cur)}, ${pct}% mastered`, () => app.go('train')));
  } else rows.append(row('Learning session', '', () => app.go('train')));
  for (const t of game.tools || []) rows.append(row(t.title, t.fact || '', () => app.go('review')));
  const own = app.ownModule(game);
  if (own) {
    let list = []; try { list = core.liveUserDrills(gs).filter(d => d.moduleId === own.id); } catch (e) { list = []; }
    if (list.length) {
      const due = list.filter(d => core.isDue((gs.items || {})[d.id], now)).length;
      rows.append(row(moduleShort(own), `${plural(list.length, 'drill')}${due ? `, ${due} due` : ''}`, () => app.go('own')));
    }
  }
  rows.append(row('Progress', streak > 0 ? `Day ${streak} of your streak` : 'Start a streak today', () => app.go('progress')));
  right.append(rows);
  drawPill();

  app.tutorial.with('home', () => {});
  return () => { try { handle && handle.destroy && handle.destroy(); } catch (e) { /* */ } };
}
