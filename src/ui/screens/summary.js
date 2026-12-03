// Session summary (ParkSummary): the clipboard scoresheet and a floating summary card. Rush, placement and empty
// sessions get the summary card alone. No stat tiles. Uses the summary object from session.end()
// (src/core/session.js computeSummary) and the session's results (for the scoresheet).
import { h, humanize, pct01, fmtSeconds, dayLabel, numberWord, cap } from '../util.js';
import { icon } from '../icons.js';
import { play } from '../sound.js';
import { lessonLinkLabel } from './motifutil.js';
import { scoresheet } from './scoresheet.js';

const sameDay = (a, b) => { const x = new Date(a), y = new Date(b); return x.getFullYear() === y.getFullYear() && x.getMonth() === y.getMonth() && x.getDate() === y.getDate(); };

export function summaryScreen(app, params, host) {
  const { store } = app;
  const game = app.game();
  const { session, kind } = params;
  const minis = [];
  const S = params.summaryRaw || (session && session.summary && session.summary()) || {};
  const gs = store.gameState(game.id);
  const served = S.served || 0, correct = S.correct || 0, acc = S.accuracy || 0;
  const bestStreak = S.bestStreak || 0;
  const wrap = h('div', { class: 'summary ' + (kind === 'learning' ? 'full' : 'quick') });
  host.appendChild(wrap);

  const modId = params.moduleId || (session && session.moduleId) || null;
  const mod = modId ? app.module(game, modId) : null;
  const again = () => { if (kind === 'rush') app.startRush(); else if (kind === 'learning' && !conceptId) app.go('train', { moduleId: modId }); else if (mod && mod.standalone) app.startOwn(); else if (conceptId) app.go('session', { kind, moduleId: modId, concept: conceptId, length: 10 }); else app.startQuick(modId, params.tag ? { tag: params.tag, length: 10 } : {}); };
  const conceptId = params.concept || (params.meta && params.meta.concept) || null;
  const nextC = conceptId && modId && kind !== 'rush' ? app.nextConcept(modId) : null;
  const buttons = () => h('div', { class: 'sum-actions' },
    nextC ? h('button', { class: 'btn primary big', onClick: () => app.teach(nextC.id, { then: { kind: kind === 'learning' ? 'learning' : 'quick', moduleId: modId, length: 10 } }) }, `Next concept: ${nextC.title}`) : null,
    kind === 'placement' ? null : h('button', { class: 'btn primary big', onClick: again }, 'Another round'),
    h('button', { class: kind === 'placement' ? 'btn primary big' : 'btn big', onClick: () => app.go('home') }, kind === 'placement' ? 'Continue' : 'Home'));
  const card = (...kids) => h('div', { class: 'sumcard card lift' }, ...kids);

  if (!served) {
    wrap.append(card(h('h1', null, 'No items answered'), h('p', { class: 'muted' }, 'Nothing was recorded for this session.'), buttons()));
    return;
  }

  if (kind === 'placement' && !S.placement) {
    wrap.append(card(h('div', { class: 'eyebrow' }, 'Placement'), h('h1', null, 'Placement not finished'),
      h('p', null, `You answered ${served} of 15. Nothing was changed: your puzzle band stays where it was. Run the placement again from Home when you have a few minutes, or set the band yourself in Settings.`), buttons()));
    return;
  }
  if (kind === 'placement') {
    const pl = S.placement || {}; const band = pl.band || (gs.settings || {}).puzzleBand || {};
    wrap.append(card(h('div', { class: 'eyebrow' }, 'Placement'), h('h1', null, 'Starting level set'),
      h('p', null, `You solved ${correct} of ${served}. Estimated starting level about ${pl.estimate || '?'}. Your puzzle band is ${band.min}–${band.max}.`),
      h('p', { class: 'muted' }, 'This is a rough linear estimate, not a rating. Change the band any time in Settings.'), buttons()));
    return;
  }

  if (kind === 'rush') {
    const score = S.rushScore != null ? S.rushScore : correct;
    const record = !!S.newRushRecord;
    const high = S.highScore != null ? S.highScore : score;
    wrap.append(h('div', { class: 'sumcard card lift rush-end', 'data-score': String(score) },
      h('div', { class: 'eyebrow' }, 'Rush'),
      h('h1', null, record ? 'New rush record.' : `${cap(numberWord(score))} solved.`),
      h('ul', { class: 'lines' },
        h('li', null, record ? `${cap(numberWord(score))} solved, your best yet.` : `Your record is ${high}.`),
        h('li', null, `Accuracy ${pct01(acc)}%.`),
        bestStreak >= 2 ? h('li', null, `Best run: ${numberWord(bestStreak)} in a row.`) : null,
        S.mostMissedTag ? h('li', null, `Most missed: ${humanize(S.mostMissedTag).toLowerCase()}.`) : null),
      buttons()));
    if (record) {
      if (app.prefs().calm) app.toast(`New rush record: ${score}`);
      else { play('trophy'); app.dialog((box, close) => { box.append(h('div', { class: 'trophy' }, h('span', { html: icon.trophy }), h('h2', null, 'New rush record'), h('p', null, `${score} solved.`)), h('div', { class: 'row' }, h('button', { class: 'btn primary', onClick: close }, 'Nice'))); }); }
    }
    return rushReview();
  }

  // The run's misses, in order, each with the board, what you played and the full correct line from the puzzle data.
  function rushReview() {
    const misses = ((session && session.results) || []).filter(r => !r.correct && !r.retry);
    if (!misses.length) return () => {};
    const box = h('div', { class: 'sumcard card rush-review' }, h('h2', null, 'Review your misses'));
    for (const r of misses) {
      const d = app.drill(game, r.drillId);
      if (!d || !d.payload || !Array.isArray(d.payload.moves)) continue;
      const ex = { fen: d.payload.fen, moves: d.payload.moves, puzzleId: d.id };
      const info = game.describeMotifExample ? game.describeMotifExample(ex) : null;
      const theme = humanize((d.tags || [])[0] || (d.payload.themes || [])[0] || d.type);
      const host = h('div', { class: 'rr-board' });
      const entry = h('div', { class: 'rr-item' }, host,
        h('div', { class: 'rr-text' },
          h('b', { class: 'rr-theme' }, theme),
          r.sheet && r.sheet.your ? h('p', { class: 'rr-your' }, 'Your move: ', h('span', { class: 'fig', text: game.formatMove ? game.formatMove(r.sheet.your) : r.sheet.your })) : null,
          info ? h('p', { class: 'rr-line' }, 'The line: ', h('span', { class: 'fig', text: game.formatLine ? game.formatLine(info.line) : info.line })) : null));
      box.append(entry);
      try { const mh = game.renderMotifExample(ex, host, app.ctx('lesson')); if (mh) minis.push(mh); }
      catch (e) { try { const mh = game.renderMini(d, host, app.ctx('lesson')); if (mh) minis.push(mh); } catch (e2) { /* */ } }
    }
    if (box.children.length > 1) wrap.append(box);
    return () => minis.forEach(m => { try { m.destroy && m.destroy(); } catch (e) { /* */ } });
  }

  // ---- quick and learning sessions: the clipboard scoresheet beside the summary card
  const results = (session && session.results) || [];
  const at = S.at || Date.now();
  const round = Math.max(1, (store.profile().sessions || []).filter(x => x.game === game.id && sameDay(x.at, at)).length);
  const event = kind === 'learning' ? 'Learning session' : mod && mod.standalone ? cap(mod.short || mod.title) : 'Quick session';
  const sheet = scoresheet(app, game, { results, event, at, round, result: `${correct}–${served - correct}` });

  // comparison with last time
  const last = S.lastSession;
  // older saves may hold accuracy as a percentage (see progress.js)
  const lastAcc = last ? ((last.accuracy || 0) > 1 ? last.accuracy / 100 : (last.accuracy || 0)) : 0;
  let vs;
  if (!last) vs = 'Your first session of this kind.';
  else if (last.served === served) {
    const d = correct - Math.round(lastAcc * last.served);
    vs = d === 0 ? 'The same as last time.' : `${cap(numberWord(Math.abs(d)))} ${d > 0 ? 'better' : 'fewer'} than last time.`;
  } else {
    const d = Math.round(acc * 100) - Math.round(lastAcc * 100);
    vs = d === 0 ? 'The same accuracy as last time.' : `Accuracy ${d > 0 ? 'up' : 'down'} ${Math.abs(d)} points from last time.`;
  }
  // The headline counts first tries only; say so, and name the misses solved when they came back (retries).
  const retrySolved = results.filter(r => r.retry && r.correct).length;
  const firsts = retrySolved
    ? `Counted on first tries. You solved ${numberWord(retrySolved)} more when ${retrySolved === 1 ? 'it' : 'they'} came back.`
    : 'Counted on first tries.';
  const runLine = [bestStreak >= 2 ? `Best run: ${numberWord(bestStreak)} in a row.` : '', Object.keys(S.newBests || {}).length && bestStreak >= app.core.SCHED.newBestMinStreak ? 'A new best for this module.' : '',
    S.avgTimeMs ? `Average time ${fmtSeconds(S.avgTimeMs)} per item.` : ''].filter(Boolean).join(' ');

  // coming back: each missed theme and the day it returns
  const byTag = new Map();
  for (const m of (S.missed || [])) {
    const t = (m.tags || []).filter(x => x !== 'ownGame')[0] || 'other';
    const e = byTag.get(t) || { n: 0, due: Infinity };
    e.n++; if (m.dueAt && m.dueAt < e.due) e.due = m.dueAt; byTag.set(t, e);
  }
  const coming = byTag.size ? h('div', { class: 'sec coming' }, h('h2', null, 'Coming back'),
    h('ul', null, [...byTag.entries()].sort((a, b) => a[1].due - b[1].due).map(([t, e]) => h('li', null, h('span', null, humanize(t) + (e.n > 1 ? ` (${e.n})` : '')), h('span', { class: 'when' }, e.due === Infinity ? '' : dayLabel(e.due))))))
    : h('div', { class: 'sec coming' }, h('h2', null, 'Coming back'), h('p', { class: 'muted' }, 'Nothing missed. Nothing comes back early.'));

  // module mastery, before and after, with the gain in chalk
  const changes = (S.moduleChanges || []).filter(c => !(app.module(game, c.moduleId) || {}).standalone).slice(0, 3);
  const mastery = changes.length ? h('div', { class: 'sec mastery' }, changes.map(c => {
    const m = app.module(game, c.moduleId); const b = Math.round(c.before), a = Math.round(c.after);
    return h('div', { class: 'mrow' },
      h('div', { class: 'mline' }, h('span', null, m ? m.title : c.moduleId), h('b', null, b === a ? `${a}% mastered` : `${b}% to ${a}% mastered`)),
      h('div', { class: 'mbar', 'aria-hidden': 'true' }, h('i', { style: { width: Math.min(a, b) + '%' } }), a > b ? h('i', { class: 'gain', style: { left: b + '%', width: (a - b) + '%' } }) : null));
  })) : null;

  // lessons for missed tactics/mates
  const by = new Map();
  for (const m of (S.missed || [])) {
    const d = app.drill(game, m.drillId);
    if (!d || (d.type !== 'tactic' && d.type !== 'mate')) continue;
    const mo = app.motifForTags(game, d.tags);
    if (mo) by.set(mo.id, { mo, n: (by.has(mo.id) ? by.get(mo.id).n : 0) + 1 });
  }
  const lessons = by.size ? h('div', { class: 'sec lessonlinks' }, h('h2', null, 'Lessons for what you missed'),
    h('ul', { class: 'list' }, [...by.values()].sort((a, b) => b.n - a.n).map(({ mo, n }) => h('li', null,
      h('span', null, `${mo.title} · ${n} missed`),
      h('button', { class: 'linkbtn', onClick: () => app.openMotif(mo.id, { from: 'home' }) }, lessonLinkLabel(mo.title)))))) : null;

  const sum = card(
    h('div', { class: 'sec head' }, h('h1', null, `${cap(numberWord(correct))} of ${numberWord(served)}.`), h('p', { class: 'firsts' }, firsts), h('p', { class: 'vs' }, vs + (runLine ? ' ' + runLine : ''))),
    coming, mastery, lessons, buttons());
  wrap.append(h('div', { class: 'sum-grid' }, sheet, sum));

  if (kind !== 'learning') return () => {};

  // ---- learning sessions also keep the block chart, the fatigue note and the missed-item replays
  const blocks = S.blocks || [];
  const chart = h('div', { class: 'blocks', role: 'img', 'aria-label': 'Accuracy per block of 10 items' },
    blocks.map((b, i) => h('div', { class: 'col' }, h('span', null, pct01(b.acc)), h('i', { style: { height: Math.max(2, b.acc * 80) + '%' } }), h('span', null, String(i + 1)))));
  const extra = h('div', { class: 'sum-extra' });
  extra.append(h('div', { class: 'card' }, h('h3', { style: { marginBottom: '6px' } }, 'Accuracy by block of 10'), blocks.length ? chart : h('p', { class: 'muted' }, 'Not enough items for blocks.'),
    S.fatigue ? h('p', { class: 'muted', style: { marginTop: '10px' } }, 'Accuracy dropped late in the session. A shorter session or a break may help next time.') : null));
  const uniq = [...new Set((S.missed || []).map(m => m.drillId))].map(id => app.drill(game, id)).filter(Boolean);
  if (uniq.length) {
    const grid = h('div', { class: 'missed' });
    for (const d of uniq) {
      const mini = h('div', { class: 'mini' });
      grid.append(h('button', { 'aria-label': 'Replay ' + humanize((d.tags || [])[0] || d.type), onClick: () => replay(d) }, mini, h('b', null, humanize((d.tags || [])[0] || d.type)), h('small', null, 'Tap to replay')));
      if (game.renderMini) { try { const mh = game.renderMini(d, mini, app.ctx('lesson')); if (mh) minis.push(mh); } catch (e) { /* */ } }
    }
    extra.append(h('div', { class: 'card' }, h('h3', { style: { marginBottom: '10px' } }, 'Missed items'), grid));
  }
  wrap.append(extra);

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
