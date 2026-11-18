import { h } from '../util.js';
import { createCoachPanel } from '../coach.js';

export function reviewScreen(app, params, host) {
  const game = app.game();
  const wrap = h('div', { class: 'toolwrap stack-gap' });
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
    try { const r = t.render(box, Object.assign(app.ctx('lesson'), { mountCoach: (el, spec) => createCoachPanel(el, spec) })); if (r) handles.push(r); } catch (e) { console.error(e); box.append(h('p', { class: 'muted' }, 'This tool could not be drawn.')); }
  }
  wrap.append(h('p', { class: 'muted', style: 'font-size:12px;margin:10px 2px 0' }, 'Engine: Stockfish 19 (GPLv3), stockfishchess.org'));
  return () => handles.forEach(x => { try { x.destroy && x.destroy(); } catch (e) { /* */ } });
}
