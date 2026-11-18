// The session scoresheet on a clipboard (ParkSummary): printed fields (Event, Date, Round, Result) and one row per
// answer, written in ballpoint blue. A missed move is struck through in red pen with a red "?"; a solve under ten
// seconds gets a blue "!". Rows come from session.results; `sheet` ({your, book}) is there when the game provides
// it, and older saves without it show dashes.
import { h, humanize, fmtDuration } from '../util.js';

const SHOW = 20;
const FAST_MS = 10000;

export function sheetRows(app, game, results) {
  const fmt = game.formatMove ? s => game.formatMove(s) : s => s;
  return (results || []).map((r, i) => {
    const d = app.drill(game, r.drillId);
    const tag = d ? (d.tags || []).filter(t => t !== 'ownGame')[0] || d.type : '';
    const sh = r.sheet || null;
    return {
      n: i + 1, retry: !!r.retry, correct: !!r.correct,
      theme: humanize(tag) + (r.retry ? ', again' : ''),
      your: sh && sh.your ? fmt(sh.your) : '–', book: sh && sh.book ? fmt(sh.book) : '–',
      time: fmtDuration(r.timeMs || 0),
      mark: !r.correct ? '?' : (!r.retry && (r.timeMs || 0) < FAST_MS ? '!' : ''),
    };
  });
}

/** {results, event, at, round, result} -> the clipboard element. */
export function scoresheet(app, game, { results, event, at, round, result }) {
  const rows = sheetRows(app, game, results);
  const field = (label, value, strong) => h('div', { class: 'field' }, h('span', { class: 'head' }, label), h('span', { class: 'pen' + (strong ? ' strong' : '') }, value));
  const date = new Date(at || Date.now()).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
  const body = h('tbody');
  const draw = all => {
    body.replaceChildren(...rows.slice(0, all ? rows.length : SHOW).map(r => h('tr', { class: 'sheet-row' + (r.correct ? '' : ' miss') },
      h('td', { class: 'no' }, String(r.n)),
      h('td', { class: 'pen theme' }, r.theme),
      h('td', { class: 'pen fig mv' }, h('span', { class: r.correct ? '' : 'struck' }, r.your)),
      h('td', { class: 'pen fig mv' }, r.book),
      h('td', { class: 'pen time' }, r.time),
      h('td', { class: 'mark' + (r.mark === '?' ? ' red' : '') }, r.mark))));
  };
  draw(false);
  const more = rows.length > SHOW ? h('button', { class: 'linkbtn', onClick: () => { draw(true); more.remove(); } }, `Show all ${rows.length}`) : null;
  return h('div', { class: 'clipboard lift' },
    h('div', { class: 'clip', 'aria-hidden': 'true' }),
    h('section', { class: 'scoresheet', 'aria-label': 'Scoresheet for this session' },
      h('div', { class: 'fields' }, field('Event', event), field('Date', date), field('Round', String(round)), field('Result', result, true)),
      h('table', null,
        h('colgroup', null, h('col', { class: 'c-no' }), h('col', { class: 'c-theme' }), h('col', { class: 'c-mv' }), h('col', { class: 'c-mv' }), h('col', { class: 'c-time' }), h('col', { class: 'c-mark' })),
        h('thead', null, h('tr', null, h('th', null, 'No.'), h('th', null, 'Theme'), h('th', null, 'Your move'), h('th', null, 'Book move'), h('th', null, 'Time'), h('th', null, h('span', { class: 'sr' }, 'Mark')))),
        body),
      more,
      h('p', { class: 'sheet-legend' }, h('b', { class: 'blue' }, '!'), ' solved in under 10 seconds. ', h('b', { class: 'red' }, '?'), ' missed; it comes back on the day shown with the summary. Rows marked “again” are retries and don’t count.')));
}
