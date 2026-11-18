import { h, humanize, greeting, plural, pct01, moduleShort } from '../util.js';
import { icon } from '../icons.js';
import { readMeta } from './session.js';

export function modStatusText(app, game, m, gs) {
  const { core } = app;
  const st = core.moduleStatus(game, gs, m.id);
  if (st === 'locked') return { st, text: 'Locked' };
  const mm = core.moduleMastery(game, gs, m.id);
  if (st === 'mastered') return { st, text: 'Mastered', pct: 100 };
  const p = Math.round(mm.pct || 0);
  return { st, text: p > 0 ? `In progress · ${p}%` : 'Unlocked', pct: p };
}

/**
 * The warm-up card previews one drill and starts exactly what it says: a short session (5 items) of due reviews
 * ("Due for review", oldest first) or of mate-in-1 puzzles inside the puzzle band, starting with the previewed drill.
 * Returns {drill, label, line, start} or null.
 */
const WARMUP_ITEMS = 5;
function moduleWord(app, game, drill) {
  const m = drill && app.module(game, drill.moduleId);
  return m ? moduleShort(m) : (drill ? humanize(drill.type) : '');
}

export function warmup(app, game, gs, now = Date.now()) {
  const { core } = app;
  const N = WARMUP_ITEMS;
  let dueQ = [];
  try { dueQ = core.buildQueue({ game, gameState: gs, now, length: N, dueOnly: true, seed: 1 }); } catch (e) { dueQ = []; }
  if (dueQ.length) {
    let total = dueQ.length;
    try { total = core.dueCount(game, gs, now) || dueQ.length; } catch (e) { /* */ }
    const n = dueQ.length;
    return {
      // the card previews the first item of a mixed session, so it names the module, not the item's theme
      drill: app.drill(game, dueQ[0]), label: 'Due for review', n, title: moduleWord(app, game, app.drill(game, dueQ[0])),
      line: (total > n ? `${n} of your ${total} due reviews` : plural(n, 'due review')) + ', starting with this one',
      start: () => app.startQuick(null, { dueOnly: true, length: n, first: dueQ[0] }),
    };
  }
  const m1 = game.drills.find(d => (d.tags || []).includes('mateIn1'));
  if (m1) {
    let q = [];
    try { q = core.buildQueue({ game, gameState: gs, now, length: N, moduleId: m1.moduleId, tag: 'mateIn1', seed: Math.floor(now / 3600000) }); } catch (e) { q = []; }
    if (q.length) {
      const n = q.length;
      return { drill: app.drill(game, q[0]), label: 'Warm-up: mate in 1', n, line: `${plural(n, 'mate-in-1 puzzle')}, starting with this one`,
        start: () => app.startQuick(m1.moduleId, { tag: 'mateIn1', length: n, first: q[0] }) };
    }
  }
  const d = m1 || game.drills[0];
  return d ? { drill: d, label: 'Warm-up', n: 0, line: 'Tap to start a session', start: () => app.startQuick() } : null;
}

/** Module-map row for a standalone module (drills from the user's own games): always open, no mastery bar. */
function ownModRow(app, game, m, gs, now) {
  const { core } = app;
  const list = core.liveUserDrills(gs).filter(d => d.moduleId === m.id);
  const due = list.filter(d => core.isDue((gs.items || {})[d.id], now)).length;
  const text = list.length ? `${plural(list.length, 'drill')}${due ? ' · ' + due + ' due' : ''}` : 'Make drills in Review a game';
  return h('button', { class: 'mod own', onClick: () => app.go('own'), 'aria-label': `${m.title}. ${text}. Open the list` },
    h('div', { class: 'row' }, h('span', { class: 'name' }, m.title), h('span', { class: 'st' }, text)));
}

function explainDialog(app) {
  const S = app.core.SCHED;
  app.dialog((box, close) => {
    box.append(h('h2', null, 'Reviews due and streak'),
      h('p', null, h('b', null, 'Reviews due: '), `items you have already seen that are scheduled for another look today. After a correct answer an item comes back after ${plural(S.firstInterval, 'day')}, then ${plural(S.secondInterval, 'day')}, then after longer gaps. A miss brings it back tomorrow.`),
      h('p', null, h('b', null, 'Streak: '), 'the number of days in a row with at least one finished session. If you have not played yet today, yesterday still counts.'),
      h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: close }, 'Got it')));
  });
}

export function homeScreen(app, params, host) {
  const { store, core } = app;
  const games = app.games();
  const game = app.game();
  const name = store.profileName();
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
  let due = 0, streak = 0;
  try { due = core.dueCount(game, gs, now) || 0; } catch (e) { /* */ }
  try { streak = core.dayStreak(store.profile().sessions || [], now) || 0; } catch (e) { /* */ }

  const left = h('div'), right = h('div');
  const grid = h('div', { class: 'home-grid' }, left, right);
  wrap.appendChild(grid);

  left.append(
    h('div', { class: 'eyebrow' }, game.name.toUpperCase()),
    h('h1', null, `${greeting()}, ${name}`),
    h('div', { class: 'ledebar' },
      h('p', { class: 'lede' }, `${plural(due, 'review')} due today · ${streak}-day streak`),
      h('button', { class: 'iconbtn helpbtn', type: 'button', 'aria-label': 'What do reviews due and streak mean?', onClick: () => explainDialog(app) }, '?')));

  if (app.needsLibs(game) && app.libs.status === 'error') left.append(app.libError());
  else if (app.needsLibs(game) && app.libs.status === 'loading') left.append(h('div', { class: 'note' }, 'Loading chess libraries…'));
  app.storageNotes().forEach(n => left.append(n));
  if (store.syncStatus === 'offline') left.append(h('div', { class: 'note' }, 'Saved on this device; account sync unavailable.'));

  // resume
  let sess = null;
  try { const a = gs.activeSession; if (a && !a.cleared) sess = core.resumeSession({ game, store }); } catch (e) { sess = null; }
  if (sess && sess.kind !== 'rush' && !sess.done) {
    left.append(h('button', { class: 'btn block big', style: { marginBottom: '12px' }, onClick: () => app.resume() },
      (() => { const mm = readMeta(); return mm && mm.sessionId === sess.id && mm.openEnded ? `Resume session (${sess.index} done)` : `Resume session (${Math.min(sess.index + 1, sess.total)} of ${sess.total})`; })()));
  }

  let ap = null;
  try { const a = gs.activePlacement; if (a && !a.cleared && !app.placementDone(game)) ap = core.resumeSession({ game, store, kind: 'placement' }); } catch (e) { ap = null; }
  if (ap && !ap.done) {
    left.append(h('button', { class: 'btn block big', style: { marginBottom: '12px' }, onClick: () => app.resume('placement') },
      `Resume placement (${Math.min(ap.index + 1, ap.total)} of ${ap.total})`));
  }

  // warm-up
  let miniHandle = null;
    const w = app.libs.status === 'ok' || !app.needsLibs(game) ? warmup(app, game, gs) : null;
  if (w && game.renderMini) {
    const mini = h('div', { class: 'mini' });
    const card = h('button', { class: 'card warm', 'data-drill': w.drill.id, onClick: () => w.start() },
      mini,
      h('div', null, h('div', { class: 'eyebrow' }, w.label), h('div', { class: 't' }, w.title || humanize((w.drill.tags || [])[0] || w.drill.type)), h('small', { class: 'muted' }, w.line), h('small', { class: 'muted' }, w.n ? `${plural(w.n, 'item')} · tap to start` : '')));
    left.append(card);
    try { miniHandle = game.renderMini(w.drill, mini, app.ctx('lesson')); } catch (e) { mini.remove(); }
  }

  // actions
  const quickN = app.quickLength();
  const withHelp = (btn, id) => (game.id === 'chess' ? h('div', { class: 'withhelp' }, btn, app.tutorial.button(id)) : btn);
  const actions = h('div', { class: 'actions' },
    withHelp(h('button', { class: 'btn primary big stack block', onClick: () => app.startQuick() },
      'Start session', h('span', { class: 'sub' }, (game.id === 'chess' && !app.placementDone(game)) ? 'Placement · 15 puzzles · about 8 minutes' : `${quickN} puzzles · about ${Math.max(1, Math.round(quickN * 0.6))} minutes`)), 'quick'),
    h('div', { class: 'two' },
      withHelp(h('button', { class: 'btn', onClick: () => app.startRush() }, 'Rush'), 'rush'),
      withHelp(h('button', { class: 'btn', onClick: () => app.go('review') }, 'Review a game'), 'review')),
    h('div', { class: 'two' },
      h('button', { class: 'btn', onClick: () => app.go('train') }, 'Learning session'),
      h('button', { class: 'btn', onClick: () => app.go('progress') }, 'Progress')));
  left.append(actions);

  // module map
  right.append(h('div', { class: 'eyebrow' }, 'Module map'));
  const map = h('div', { class: 'card modmap' });
  for (const m of game.modules) {
    if (m.standalone) { map.append(ownModRow(app, game, m, gs, now)); continue; }
    const s = modStatusText(app, game, m, gs);
    map.append(h('button', { class: 'mod' + (s.st === 'locked' ? ' locked' : ''), onClick: () => app.go('lesson', { moduleId: m.id, from: 'home' }), 'aria-label': `${m.title}. ${s.text}. Open lesson card` },
      h('div', { class: 'row' }, h('span', { class: 'name' }, s.st === 'locked' ? [h('span', { html: icon.lock }), ' '] : '', m.title), h('span', { class: 'st' }, s.text)),
      s.st === 'locked' ? null : h('div', { class: 'bar' }, h('i', { style: { width: (s.pct || 0) + '%' } }))));
  }
  right.append(map);
  right.append(h('p', { class: 'muted', style: { fontSize: '13px' } }, 'Tap a module to read its lesson card.' + (app.ownModule(game) ? ' “From your games” lists the drills you made from your own games.' : '')));
  return () => { try { miniHandle && miniHandle.destroy && miniHandle.destroy(); } catch (e) { /* */ } };
}
