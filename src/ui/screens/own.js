import { h, plural, dayLabel } from '../util.js';

// "From your games": the drills made from the user's own games (Review a game > Make this a drill).
// Lists them, plays all or one, and deletes them (a deletion syncs and is never undone by another device).
export function ownScreen(app, params, host) {
  const { store, core } = app;
  const game = app.game();
  const wrap = h('div', { class: 'settings stack-gap owndrills' });
  host.appendChild(wrap);
  wrap.append(app.backBar('From your games', params.back || 'home'));
  if (!game) return;
  const mod = app.ownModule(game);
  if (!mod) { wrap.append(h('div', { class: 'card' }, h('p', null, `${game.name} has no drills from your games.`))); return; }
  const gs = store.gameState(game.id);
  const list = core.liveUserDrills(gs).filter(d => d.moduleId === mod.id).reverse(); // newest first
  const max = core.SCHED.userDrills.max;
  const now = Date.now();
  const due = list.filter(d => core.isDue((gs.items || {})[d.id], now)).length;

  wrap.append(h('div', { class: 'card' },
    h('p', null, 'Positions from your own games where you missed something, saved from Review a game with “Make this a drill”. ',
      'Each one comes back on a spaced schedule, mixed into your sessions once it is due. They don’t count toward unlocking modules.'),
    h('p', { class: 'muted', id: 'own-count' }, `${plural(list.length, 'drill')} · ${due} due today · room for ${max}`),
    list.length ? h('div', { class: 'actions', style: { marginTop: '10px' } },
      h('button', { class: 'btn primary block', id: 'own-play-all', onClick: () => app.startOwn({ length: Math.min(list.length, app.quickLength()) }) },
        `Practise ${plural(Math.min(list.length, app.quickLength()), 'drill')}`)) : null));

  if (!list.length) {
    wrap.append(h('div', { class: 'card' }, h('p', { class: 'muted' }, 'No drills yet. Load a game in Review a game, step to a move you want to get right next time, and press “Make this a drill”.')));
    return;
  }
  const ul = h('ul', { class: 'list', 'aria-label': 'Drills from your games' });
  for (const d of list) {
    const p = d.payload || {};
    const gm = p.game || {};
    const it = (gs.items || {})[d.id];
    const when = it && it.seen > 0 ? (core.isDue(it, now) ? 'due now' : 'next ' + dayLabel(it.due).toLowerCase()) : 'new';
    const who = gm.white || gm.black ? `${gm.white || 'White'} vs ${gm.black || 'Black'}` : 'Your game';
    const mv = (gm.moveNumber || '') + (gm.color === 'b' ? '... ' : '. ') + (p.playedSan || '');
    ul.append(h('li', { 'data-drill': d.id, style: { alignItems: 'center', flexWrap: 'wrap' } },
      h('span', { style: { flex: '1 1 220px' } }, h('b', null, `${who}${gm.date ? ' · ' + gm.date : ''}`), h('br'),
        h('small', { class: 'muted' }, `Instead of ${mv} · ${when}`), p.note ? [h('br'), h('small', null, p.note)] : null),
      h('span', { style: { display: 'flex', gap: '6px' } },
        h('button', { class: 'btn small', 'aria-label': 'Play this drill', onClick: () => app.startOwn({ first: d.id, length: 1 }) }, 'Play'),
        h('button', { class: 'btn small', 'aria-label': 'Delete this drill', onClick: () => confirmDelete(d) }, 'Delete'))));
  }
  wrap.append(h('div', { class: 'card' }, ul));

  function confirmDelete(d) {
    app.dialog((box, close) => {
      box.append(h('h2', null, 'Delete this drill?'),
        h('p', { class: 'muted' }, 'It is removed on all your devices and can’t be brought back. Your past answers on it stay in your stats.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn', onClick: close }, 'Keep it'),
          h('button', { class: 'btn primary', id: 'own-delete-confirm', onClick: () => {
            close();
            store.update(() => { core.deleteUserDrill(store.gameState(game.id), d.id, Date.now()); });
            store.saveNow();
            app.toast('Drill deleted');
            app.go('own', params);
          } }, 'Delete')));
    });
  }
}
