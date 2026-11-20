import { h } from '../util.js';
import { createCoachPanel } from '../coach.js';

const fenKey = fen => String(fen).split(' ').slice(0, 4).join(' ');

/** What the review tool needs to save drills from the user's games (null when the game has no such module). */
function ownDrillsApi(app, game) {
  const { store, core } = app;
  const mod = app.ownModule(game);
  if (!mod) return null;
  const live = () => core.liveUserDrills(store.gameState(game.id)).filter(d => d.moduleId === mod.id);
  return {
    max: core.SCHED.userDrills.max,
    count: () => live().length,
    find: (fen, uci) => live().find(d => d.payload && d.payload.played === uci && fenKey(d.payload.fen) === fenKey(fen)) || null,
    add(drill) {
      let res = null;
      store.update(() => { res = core.addUserDrill(store.gameState(game.id), drill, Date.now()); });
      store.saveNow();
      return res;
    },
    open: () => app.go('own', { back: 'review' }),
  };
}

export function reviewScreen(app, params, host) {
  const game = app.game();
  const wrap = h('div', { class: 'toolwrap wide stack-gap' });
  host.appendChild(wrap);
  wrap.append(app.backBar('Review a game'));
  const tools = (game && game.tools) || [];
  if (!tools.length) { wrap.append(h('div', { class: 'card' }, h('p', null, `${game ? game.name : 'This game'} has no review tools yet.`))); return; }
  if (app.needsLibs(game) && app.libs.status !== 'ok') { wrap.append(app.libs.status === 'error' ? app.libError() : h('div', { class: 'note' }, 'Loading chess libraries…')); return; }
  const handles = [];
  for (const t of tools) {
    const box = h('div', { class: 'card' });
    wrap.append(box);
    if (tools.length > 1) box.append(h('h3', null, t.title));
    try {
      const r = t.render(box, Object.assign(app.ctx('lesson'), { mountCoach: (el, spec) => createCoachPanel(el, spec), ownDrills: ownDrillsApi(app, game), playerName: app.store.profileName() }));
      if (r) handles.push(r);
      // a game handed over from Play the computer (params.pgn) loads straight away
      if (r && params.pgn && r.loadPgn) { r.loadPgn(params.pgn); delete params.pgn; }
    } catch (e) { console.error(e); box.append(h('p', { class: 'muted' }, 'This tool could not be drawn.')); }
  }
  wrap.append(h('p', { class: 'muted', style: 'font-size:12px;margin:10px 2px 0' }, 'Engine: Stockfish 19 (GPLv3), stockfishchess.org'));
  return () => handles.forEach(x => { try { x.destroy && x.destroy(); } catch (e) { /* */ } });
}
