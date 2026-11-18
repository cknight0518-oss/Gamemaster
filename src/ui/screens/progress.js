// Progress (Park table): the module map first (moved here from Home), one line of facts, then accuracy by tag,
// most missed and recent sessions, each on its own card. No stat tiles.
import { h, humanize, pct01, dateLabel, plural } from '../util.js';
import { icon } from '../icons.js';
import { modStatusText, ownModRow } from './home.js';

/** The module map: each module's status and bar; tapping one opens its lesson card. */
function moduleMap(app, game, gs, now) {
  const map = h('div', { class: 'card modmap' });
  for (const m of game.modules) {
    if (m.standalone) { map.append(ownModRow(app, game, m, gs, now)); continue; }
    const s = modStatusText(app, game, m, gs);
    const best = (gs.bests || {})[m.id];
    map.append(h('button', { class: 'mod' + (s.st === 'locked' ? ' locked' : ''), onClick: () => app.go('lesson', { moduleId: m.id, from: 'progress' }), 'aria-label': `${m.title}. ${s.text}. Open lesson card` },
      h('div', { class: 'row' }, h('span', { class: 'name' }, s.st === 'locked' ? [h('span', { html: icon.lock }), ' '] : '', m.title), h('span', { class: 'st' }, s.text)),
      s.st === 'locked' ? null : h('div', { class: 'bar' }, h('i', { style: { width: (s.pct || 0) + '%' } })),
      best ? h('small', { class: 'best' }, `Best streak ${best}`) : null));
  }
  return map;
}

export function progressScreen(app, params, host) {
  const { store, core } = app;
  const game = app.game();
  const wrap = h('div', { class: 'settings progress stack-gap' });
  host.appendChild(wrap);
  wrap.append(app.backBar('Progress'));
  if (!game) return;
  const gs = store.gameState(game.id);
  const prof = store.profile();
  const now = Date.now();
  const attempts = gs.attempts || [];

  let streak = 0; try { streak = core.dayStreak(prof.sessions || [], now); } catch (e) { /* */ }
  const high = (gs.rush && gs.rush.high) || 0;
  wrap.append(h('p', { class: 'facts' }, `${streak}-day streak · rush record ${high} · ${plural(attempts.length, 'attempt')} logged`));

  wrap.append(moduleMap(app, game, gs, now));
  wrap.append(h('p', { class: 'muted maphint' }, 'Tap a module to read its lesson card.' + (app.ownModule(game) ? ' “From your games” lists the drills you made from your own games.' : '')));

  let tags = {}; try { tags = core.tagAccuracy(attempts) || {}; } catch (e) { /* */ }
  const rows = Object.entries(tags).sort((a, b) => a[1].acc - b[1].acc);
  const tagCard = h('div', { class: 'card' }, h('h3', { style: { marginBottom: '6px' } }, 'Accuracy by tag'), h('p', { class: 'muted', style: { fontSize: '13px' } }, 'Over each tag’s last 50 attempts.'));
  if (!rows.length) tagCard.append(h('p', { class: 'muted' }, 'Nothing yet. Finish a session first.'));
  for (const [t, v] of rows) tagCard.append(h('div', { class: 'rowbar' }, h('span', null, humanize(t)), h('div', { class: 'bar' }, h('i', { style: { width: pct01(v.acc) + '%' } })), h('span', { class: 'v' }, pct01(v.acc) + '%')));

  let missed = []; try { missed = core.mostMissedTags(attempts, 6) || []; } catch (e) { /* */ }
  const missCard = h('div', { class: 'card' }, h('h3', { style: { marginBottom: '6px' } }, 'Most missed'), h('p', { class: 'muted', style: { fontSize: '13px' } }, 'Over the last 200 attempts.'),
    missed.length ? h('ul', { class: 'list' }, missed.map(m => h('li', null, h('span', null, humanize(m.tag)), h('span', { class: 'muted' }, `${m.misses} missed · ${pct01(m.acc)}%`)))) : h('p', { class: 'muted' }, 'No misses logged.'));
  wrap.append(h('div', { class: 'two-col' }, tagCard, missCard));

  const rec = (prof.sessions || []).filter(s => s.game === game.id).sort((a, b) => b.at - a.at).slice(0, 10);
  wrap.append(h('div', { class: 'card' }, h('h3', { style: { marginBottom: '6px' } }, 'Recent sessions'),
    rec.length ? h('ul', { class: 'list' }, rec.map(s => h('li', null, h('span', null, `${dateLabel(s.at)} · ${humanize(s.kind)}`), h('span', { class: 'muted' }, `${s.correct}/${s.served} · ${pct01(s.accuracy > 1 ? s.accuracy / 100 : s.accuracy)}% · streak ${s.bestStreak}`)))) : h('p', { class: 'muted' }, 'No sessions yet.')));
}
