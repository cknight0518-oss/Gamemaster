// Practice an opening: pick a defense (when you play White) or an opening (when you play Black), then play a full game
// against the computer, which follows one of your repertoire lines for that group while it can (game.renderPlay with
// a `book`). Unrated: nothing is written to the computer rating. Each game logs one attempt, when the book phase
// resolves (the line was played to its end, or the first move off the book, even if taken back).
import { h, copyText } from '../util.js';
import { cpuData } from './play.js';

const FIRSTS = ['e4', 'd4', 'c4', 'Nf3'];

export function practiceScreen(app, params, host) {
  const game = app.game();
  const wrap = h('div', { class: 'settings stack-gap playscreen' });
  host.appendChild(wrap);
  const title = 'Practice an opening';
  if (!game || !game.renderPlay || !game.openingGroups) { wrap.append(app.backBar(title, 'train'), h('div', { class: 'card' }, h('p', null, 'This game has no openings to practise.'))); return; }
  if (app.libs.status !== 'ok') { wrap.append(app.backBar(title, 'train'), app.libs.status === 'error' ? app.libError() : h('div', { class: 'note' }, 'Loading chess libraries…')); return; }
  const group = params.groupId && game.openingGroups.find(g => g.id === params.groupId && g.lineIds.length);
  if (group) return drawGame(app, game, wrap, group);
  drawList(app, game, wrap, params);
}

function drawList(app, game, wrap, params) {
  wrap.append(app.backBar('Practice an opening', 'train'));
  let side = params.side === 'black' ? 'black' : 'white';
  const lead = h('p', { class: 'muted' });
  const lists = h('div', { class: 'stack-gap' });
  const seg = h('div', { class: 'seg', role: 'group', 'aria-label': 'You play' });
  const draw = () => {
    params.side = side;
    seg.replaceChildren(...[['white', 'White'], ['black', 'Black']].map(([id, l]) => h('button', { 'aria-pressed': String(id === side), onClick: () => { side = id; draw(); } }, l)));
    lead.textContent = side === 'white'
      ? 'Pick the defense Black plays against you. The computer follows one of your lines for it, then plays on at your rating.'
      : 'Pick the opening White plays against you. The computer follows one of your lines for it, then plays on at your rating.';
    lists.replaceChildren(...groupLists(app, game, side));
  };
  draw();
  wrap.append(h('div', { class: 'card' }, h('div', { class: 'setrow' }, h('label', null, 'You play'), seg), lead), lists);
}

/** The side's openings grouped by first move, 1.e4 first; groups with lines come before those without. [{first, groups}] */
export function groupsByFirst(game, side) {
  return byFirst(game.openingGroups.filter(g => g.side === side));
}

/** Groups by first move (1.e4, 1.d4, 1.c4, 1.Nf3, then any other), groups with lines first within each. */
export function byFirst(groups) {
  const firsts = [...FIRSTS.filter(f => groups.some(g => g.first === f)), ...[...new Set(groups.map(g => g.first))].filter(f => !FIRSTS.includes(f))];
  return firsts.map(first => {
    const inFirst = groups.filter(g => g.first === first);
    return { first, groups: [...inFirst.filter(g => g.lineIds.length), ...inFirst.filter(g => !g.lineIds.length)] };
  });
}

function groupLists(app, game, side) {
  const gs = app.store.gameState(game.id);
  const stats = game.openstats ? game.openstats.openingStats(gs.attempts || [], game.openingGroups, id => app.drill(game, id)) : {};
  return groupsByFirst(game, side).map(({ first, groups }) => {
    const card = h('div', { class: 'card motiflist' }, h('div', { class: 'eyebrow patgroup' }, `1.${game.formatMove(first)}`));
    for (const g of groups) {
      const n = g.lineIds.length;
      const info = n ? (n === 1 ? '1 line' : `${n} lines`) : 'No lines yet';
      const st = stats[g.id];
      const stay = st && st.book.n ? Math.round(100 * st.book.stayed / st.book.n) : null;
      card.append(h('button', { class: 'motifrow', disabled: !n, 'aria-label': `${g.name}. ${info}${stay == null ? '' : `. Stays on book ${stay}%`}`, onClick: () => app.go('practice', { side, groupId: g.id }) },
        h('span', { class: 'mt' }, g.name), h('span', { class: 'ma' }, info),
        stay == null ? null : h('span', { class: 'bar thin', title: `Stays on book ${stay}%` }, h('i', { style: { width: stay + '%' } }))));
    }
    return card;
  });
}

function drawGame(app, game, wrap, group) {
  const side = group.side;
  const userColor = side === 'white' ? 'w' : 'b';
  const gs = app.store.gameState(game.id);
  const lineId = game.book.pickLine(group, gs.attempts, Math.random);
  const lines = group.lineIds.map(id => { const d = game.getDrill(id); return d && d.payload && Array.isArray(d.payload.moves) ? { id, moves: d.payload.moves } : null; }).filter(Boolean);
  let handle = null;
  const back = h('button', { class: 'iconbtn', 'aria-label': 'Back', onClick: () => app.go('practice', { side }) }, h('span', { html: app.icon.back }));
  wrap.append(h('div', { class: 'homebar playbar', style: { justifyContent: 'flex-start', gap: '10px' } }, back, h('h2', { style: { flex: 1 } }, group.name)));
  const note = h('p', { class: 'muted bookline', 'aria-live': 'polite' }, `You play ${side === 'white' ? 'White' : 'Black'}. The computer follows your repertoire.`);
  const host = h('div', { class: 'card playcard' });
  wrap.append(note, host);
  app.holdRefresh = true;
  handle = game.renderPlay(host, {
    ...app.ctx('play'),
    state: { userColor, rating: cpuData(app.store, game).rating, clock: 'none' },
    playerName: app.store.profileName(), allowUndo: true,
    helpOn: () => !!app.prefs().boardHelp,
    book: { lines, current: lineId, side },
    onBookEvent: ev => {
      recordAttempt(app, game, group, side, ev);
      note.textContent = ev.type === 'complete'
        ? 'You played the whole line.'
        : `You left the book at move ${Math.floor(ev.depth / 2) + 1}.`;
    },
    onEnd: (rec, panel) => endPanel(app, panel, rec, side, group),
  });
  return () => { try { handle && handle.destroy(); } catch (e) { /* ignore */ } };
}

/** One attempt per game, straight into the attempts log (not through a session, so no scheduling or rating changes). */
function recordAttempt(app, game, group, side, ev) {
  const gs = app.store.gameState(game.id);
  const a = game.book.practiceAttempt(ev, group, side, Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8), Date.now());
  app.store.update(() => { gs.attempts.push(a); });
  app.store.saveNow();
}

function endPanel(app, panel, rec, side, group) {
  const C = app.game().cpu;
  const msg = h('div', { class: 'msg' });
  const ta = h('textarea', { class: 'pgnbox', readonly: true, 'aria-label': 'PGN of this game', rows: 6 });
  ta.value = rec.pgn;
  panel.append(h('div', { class: 'playend' },
    h('h2', null, C.resultLine(rec.result, rec.reason, rec.userColor) + '.'),
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onClick: () => app.go('review', { pgn: rec.pgn }) }, 'Review this game'),
      h('button', { class: 'btn', onClick: async () => { const ok = await copyText(rec.pgn, ta); if (!ok) ta.select(); msg.textContent = ok ? 'PGN copied.' : 'Copy was blocked. The text is selected; copy it by hand.'; } }, 'Copy PGN'),
      h('button', { class: 'btn', onClick: () => app.go('practice', { side, groupId: group.id }) }, 'Practice again'),
      h('button', { class: 'btn', onClick: () => app.go('practice', { side }) }, 'Choose another')),
    msg,
    h('details', null, h('summary', null, 'PGN'), ta)));
}
