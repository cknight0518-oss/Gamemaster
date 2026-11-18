import { h, humanize, pct01, fmtSeconds, dayLabel } from '../util.js';
import { icon } from '../icons.js';
import { play } from '../sound.js';
import { lessonLinkLabel } from './motifutil.js';

// Uses the summary object returned by session.end() (see src/core/session.js computeSummary).
export function summaryScreen(app, params, host) {
  const { store } = app;
  const game = app.game();
  const { session, kind } = params;
  let minis = [];
  const S = params.summaryRaw || (session && session.summary && session.summary()) || {};
  const gs = store.gameState(game.id);
  const served = S.served || 0, correct = S.correct || 0, acc = S.accuracy || 0;
  const bestStreak = S.bestStreak || 0;
  const wrap = h('div', { class: 'summary stack-gap ' + (kind === 'learning' ? 'full' : 'quick') });
  host.appendChild(wrap);

  const modId = params.moduleId || (session && session.moduleId) || null;
  const again = () => { if (kind === 'rush') app.startRush(); else if (kind === 'learning') app.go('train', { moduleId: modId }); else app.startQuick(modId, params.tag ? { tag: params.tag, length: 10 } : {}); };
  const buttons = h('div', { class: 'actions' },
    kind === 'placement' ? null : h('button', { class: 'btn primary big block', onClick: again }, 'Another round'),
    h('button', { class: kind === 'placement' ? 'btn primary big block' : 'btn block', onClick: () => app.go('home') }, kind === 'placement' ? 'Continue' : 'Home'));
  const statBox = (v, l) => h('div', { class: 'card stat' }, h('b', null, v), h('span', null, l));
  // missed tactic/mate patterns that have a lesson, with a link to each
  const lessonsCard = () => {
    const by = new Map();
    for (const m of (S.missed || [])) {
      const d = app.drill(game, m.drillId);
      if (!d || (d.type !== 'tactic' && d.type !== 'mate')) continue;
      const mo = app.motifForTags(game, d.tags);
      if (mo) by.set(mo.id, { mo, n: (by.has(mo.id) ? by.get(mo.id).n : 0) + 1 });
    }
    if (!by.size) return null;
    return h('div', { class: 'card lessonlinks' }, h('h3', { style: { marginBottom: '6px' } }, 'Lessons for what you missed'),
      h('ul', { class: 'list' }, [...by.values()].sort((a, b) => b.n - a.n).map(({ mo, n }) => h('li', null,
        h('span', null, `${mo.title} \u00b7 ${n} missed`),
        h('button', { class: 'linkbtn', onClick: () => app.openMotif(mo.id, { from: 'home' }) }, lessonLinkLabel(mo.title))))));
  };
  const last = S.lastSession;
  const diff = last ? Math.round(acc * 100) - Math.round((last.accuracy || 0) * 100) : null;
  const vsLast = diff == null ? 'First session of this kind' : diff === 0 ? 'Same accuracy as last session' : `${diff > 0 ? '+' : ''}${diff} points vs last session (${pct01(last.accuracy)}%)`;

  if (!served) {
    wrap.append(h('h1', null, 'No items answered'), h('p', { class: 'muted' }, 'Nothing was recorded for this session.'), h('div', { class: 'actions' }, h('button', { class: 'btn primary big block', onClick: () => app.go('home') }, 'Home')));
    return;
  }

  if (kind === 'placement' && !S.placement) {
    wrap.append(h('div', { class: 'eyebrow' }, 'Placement'), h('h1', null, 'Placement not finished'),
      h('p', null, `You answered ${served} of 15. Nothing was changed: your puzzle band stays where it was. Run the placement again from Home when you have a few minutes, or set the band yourself in Settings.`), buttons);
    return;
  }
  if (kind === 'placement') {
    const pl = S.placement || {}; const band = pl.band || (gs.settings || {}).puzzleBand || {};
    wrap.append(h('div', { class: 'eyebrow' }, 'Placement'), h('h1', null, 'Starting level set'),
      h('p', null, `You solved ${correct} of ${served}. Estimated starting level about ${pl.estimate || '?'}. Your puzzle band is ${band.min}–${band.max}.`),
      h('p', { class: 'muted' }, 'This is a rough linear estimate, not a rating. Change the band any time in Settings.'), buttons);
    return;
  }

  if (kind === 'rush') {
    const score = S.rushScore != null ? S.rushScore : correct;
    const record = !!S.newRushRecord;
    wrap.append(h('div', { class: 'eyebrow' }, 'Rush'), h('h1', null, record ? 'New rush record' : 'Rush finished'),
      h('div', { class: 'stats' }, statBox(score, 'Score'), statBox(S.highScore != null ? S.highScore : score, 'High score'), statBox(pct01(acc) + '%', 'Accuracy'), statBox(bestStreak, 'Best streak')),
      S.mostMissedTag ? h('p', { class: 'muted' }, 'Most missed: ' + humanize(S.mostMissedTag)) : null, buttons);
    if (record) {
      if (app.prefs().calm) app.toast(`New rush record: ${score}`);
      else { play('trophy'); app.dialog((box, close) => { box.append(h('div', { class: 'trophy' }, h('span', { html: icon.trophy }), h('h2', null, 'New rush record'), h('p', null, `${score} solved.`)), h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: close }, 'Nice'))); }); }
    }
    return;
  }

  if (kind !== 'learning') {
    wrap.append(h('div', { class: 'eyebrow' }, 'Session complete'), h('h1', null, `${correct} of ${served} correct`), h('p', { class: 'muted' }, vsLast),
      h('div', { class: 'stats' }, statBox(pct01(acc) + '%', 'Accuracy'), statBox(bestStreak, 'Best streak'), statBox(S.mostMissedTag ? humanize(S.mostMissedTag) : 'None', 'Most missed')),
      lessonsCard() || [], buttons);
    return;
  }

  // learning: full breakdown
  const bestEver = Math.max(0, ...Object.values(gs.bests || {}));
  wrap.append(h('div', { class: 'eyebrow' }, 'Learning session complete'), h('h1', null, `${correct} of ${served} correct`), h('p', { class: 'muted' }, vsLast),
    h('div', { class: 'stats' }, statBox(pct01(acc) + '%', 'Accuracy'), statBox(bestStreak, bestEver ? `Best streak (record ${bestEver})` : 'Best streak'), statBox(S.avgTimeMs ? fmtSeconds(S.avgTimeMs) : '–', 'Average time'), statBox(served, 'Items')));

  const blocks = S.blocks || [];
  const chart = h('div', { class: 'blocks', role: 'img', 'aria-label': 'Accuracy per block of 10 items' },
    blocks.map((b, i) => h('div', { class: 'col' }, h('span', null, pct01(b.acc)), h('i', { style: { height: Math.max(2, b.acc * 80) + '%' } }), h('span', null, String(i + 1)))));
  const c1 = h('div', { class: 'card' }, h('h3', { style: { marginBottom: '6px' } }, 'Accuracy by block of 10'), blocks.length ? chart : h('p', { class: 'muted' }, 'Not enough items for blocks.'),
    S.fatigue ? h('p', { class: 'muted', style: { marginTop: '10px' } }, 'Accuracy dropped late in the session. A shorter session or a break may help next time.') : null);
  const changes = (S.moduleChanges || []).filter(c => Math.round(c.before) !== Math.round(c.after) && !(app.module(game, c.moduleId) || {}).standalone);
  const c2 = h('div', { class: 'card' }, h('h3', { style: { marginBottom: '6px' } }, 'Module mastery'),
    changes.length ? h('ul', { class: 'list' }, changes.map(c => { const m = app.module(game, c.moduleId); return h('li', null, h('span', null, m ? m.title : c.moduleId), h('span', null, `${Math.round(c.before)}% → ${Math.round(c.after)}%`)); }))
      : h('p', { class: 'muted' }, 'No change in module mastery this session.'));
  wrap.append(h('div', { class: 'two-col' }, c1, c2));

  const missed = S.missed || [];
  const byTag = {};
  for (const m of missed) { const t = (m.tags && m.tags[0]) || 'other'; const e = byTag[t] || (byTag[t] = { n: 0, due: Infinity }); e.n++; if (m.dueAt && m.dueAt < e.due) e.due = m.dueAt; }
  wrap.append(h('div', { class: 'card' }, h('h3', { style: { marginBottom: '6px' } }, 'Weak spots from this session'),
    Object.keys(byTag).length ? h('ul', { class: 'list' }, Object.entries(byTag).sort((a, b) => b[1].n - a[1].n).map(([t, e]) => h('li', null, h('span', null, `${humanize(t)} · ${e.n} missed`), h('span', { class: 'muted' }, e.due === Infinity ? '' : 'returns ' + dayLabel(e.due).toLowerCase())))) : h('p', { class: 'muted' }, 'Nothing missed.')));

  const uniq = [...new Set(missed.map(m => m.drillId))].map(id => app.drill(game, id)).filter(Boolean);
  if (uniq.length) {
    const grid = h('div', { class: 'missed' });
    minis = minis || [];
    for (const d of uniq) {
      const mini = h('div', { class: 'mini' });
      grid.append(h('button', { 'aria-label': 'Replay ' + humanize((d.tags || [])[0] || d.type), onClick: () => replay(d) }, mini, h('b', null, humanize((d.tags || [])[0] || d.type)), h('small', null, 'Tap to replay')));
      if (game.renderMini) { try { const mh = game.renderMini(d, mini, app.ctx('lesson')); if (mh) minis.push(mh); } catch (e) { /* */ } }
    }
    wrap.append(h('div', { class: 'card' }, h('h3', { style: { marginBottom: '10px' } }, 'Missed items'), grid));
  }
  const lc = lessonsCard();
  if (lc) wrap.append(lc);
  wrap.append(buttons);

  function replay(d) {
    app.dialog((box, close, onClose) => {
      const bh = h('div', { class: 'boardwrap' });
      const st = h('p', { class: 'muted' }, '');
      box.append(h('h2', null, humanize((d.tags || [])[0] || d.type)), st, bh);
      let hd; try { hd = game.render(d, bh, () => {}, app.ctx('lesson', t => { st.textContent = t; })); } catch (e) { bh.append('Could not draw this item.'); }
      onClose(() => { try { hd && hd.destroy && hd.destroy(); } catch (e) { /* */ } });
      box.append(h('div', { class: 'row' }, h('button', { class: 'btn', onClick: close }, 'Close')));
    }, { wide: true });
  }
  return () => minis.forEach(m => { try { m.destroy && m.destroy(); } catch (e) { /* */ } });
}
