import { h, humanize, pct01, dateLabel, plural } from '../util.js';
import { modStatusText } from './home.js';

export function progressScreen(app, params, host) {
  const { store, core } = app;
  const game = app.game();
  const wrap = h('div', { class: 'settings stack-gap' });
  host.appendChild(wrap);
  wrap.append(app.backBar('Progress'));
  if (!game) return;
  const gs = store.gameState(game.id);
  const prof = store.profile();
  const now = Date.now();
  const attempts = gs.attempts || [];

  let streak = 0; try { streak = core.dayStreak(prof.sessions || [], now); } catch (e) { /* */ }
  const high = (gs.rush && gs.rush.high) || 0;
  wrap.append(h('div', { class: 'stats', style: { gridTemplateColumns: 'repeat(3,1fr)' } },
    h('div', { class: 'card stat' }, h('b', null, streak), h('span', null, 'Day streak')),
    h('div', { class: 'card stat' }, h('b', null, high), h('span', null, 'Rush high score')),
    h('div', { class: 'card stat' }, h('b', null, attempts.length), h('span', null, 'Attempts logged'))));

  const mods = h('div', { class: 'card' }, h('h3', { style: { marginBottom: '6px' } }, 'Mastery by module'));
  for (const m of game.modules) {
    if (m.standalone) continue; // drills from the user's own games: listed on their own screen, no mastery
    const s = modStatusText(app, game, m, gs); const best = (gs.bests || {})[m.id];
    mods.append(h('div', { style: { padding: '8px 0' } },
      h('div', { class: 'row', style: { display: 'flex', justifyContent: 'space-between', gap: '8px' } }, h('span', null, m.title), h('span', { class: 'muted' }, s.text)),
      h('div', { class: 'bar' }, h('i', { style: { width: (s.pct || 0) + '%' } })),
      best ? h('small', { class: 'muted' }, `Best streak ${best}`) : null));
  }
  wrap.append(mods);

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
