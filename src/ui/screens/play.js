// Play the computer: set-up (colour, clock, board help), the game itself (game.renderPlay), and the end panel with
// the rating change and the PGN (Review this game, Copy, Save). The rating and the last games live in the game's
// settings (gs.settings.cpu), so they sync and merge like the other settings.
import { h, helpToggle, dateLabel, copyText } from '../util.js';

const KEEP = 20;           // games kept in the record (with their PGN)
let paused = null;         // {gameId, state} of an unfinished game, kept while the page is open

export function cpuData(store, game) {
  const gs = store.gameState(game.id);
  const c = (gs.settings && gs.settings.cpu) || {};
  const start = game.cpu ? game.cpu.START_RATING : 800;
  return { rating: Number.isFinite(c.rating) ? c.rating : start, played: c.played || 0, games: Array.isArray(c.games) ? c.games : [] };
}

/** Is there a paused game to carry on? (Train shows "Carry on your game".) */
export function hasPausedGame(game) { return !!(paused && game && paused.gameId === game.id); }

export function playScreen(app, params, host) {
  const game = app.game();
  const wrap = h('div', { class: 'settings stack-gap playscreen' });
  host.appendChild(wrap);
  if (!game || !game.renderPlay) { wrap.append(app.backBar('Play the computer', 'train'), h('div', { class: 'card' }, h('p', null, 'This game has no computer opponent.'))); return; }
  if (app.libs.status !== 'ok') { wrap.append(app.backBar('Play the computer', 'train'), app.libs.status === 'error' ? app.libError() : h('div', { class: 'note' }, 'Loading chess libraries…')); return; }
  if (hasPausedGame(game) && !params.setup) return drawGame(app, game, wrap, paused.state);
  drawSetup(app, game, wrap, params);
}

function drawSetup(app, game, wrap, params) {
  const C = game.cpu;
  const data = cpuData(app.store, game);
  wrap.append(app.backBar('Play the computer', 'train'));
  let color = params.color || 'random';
  let clock = params.clock || 'none';
  const remember = () => { params.color = color; params.clock = clock; };
  const seg = (opts, cur, set, label) => {
    const el = h('div', { class: 'seg', role: 'group', 'aria-label': label });
    const draw = v => el.replaceChildren(...opts.map(([id, l]) => h('button', { 'aria-pressed': String(id === v), onClick: () => { set(id); remember(); draw(id); } }, l)));
    draw(cur);
    return el;
  };
  const sw = h('button', { class: 'switch', role: 'switch', 'aria-label': 'Board help', 'aria-checked': String(!!app.prefs().boardHelp), onClick: () => { const on = !app.prefs().boardHelp; app.setPref('boardHelp', on); sw.setAttribute('aria-checked', String(on)); } });
  const row = (label, ctl, sub) => h('div', { class: 'setrow' }, h('label', null, label, sub ? h('small', null, sub) : null), ctl);

  const card = h('div', { class: 'card playsetup' },
    h('div', { class: 'eyebrow' }, 'Your rating against the computer'),
    h('div', { class: 'playrating' }, String(data.rating)),
    h('p', { class: 'muted' }, data.played
      ? `The computer plays at your rating. Win and it gets stronger; lose and it eases off. ${data.played === 1 ? 'One game' : data.played + ' games'} played.`
      : 'The computer plays at your rating, starting at 800. Win and it gets stronger; lose and it eases off.'),
    row('Your colour', seg([['w', 'White'], ['random', 'Random'], ['b', 'Black']], color, v => { color = v; }, 'Your colour')),
    row('Clock', seg(C.CLOCKS.map(c => [c.id, c.id === 'none' ? 'None' : c.label]), clock, v => { clock = v; }, 'Clock')),
    row('Board help', sw, 'Rings threatened pieces and safe or risky captures. A win with board help on counts half.'),
    h('button', { class: 'btn primary block big', style: { marginTop: '12px' }, onClick: () => {
      const userColor = color === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : color;
      paused = { gameId: game.id, state: { userColor, rating: data.rating, clock } };
      app.go('play');
    } }, 'Play'));
  wrap.append(card);
  if (data.games.length) wrap.append(recentCard(app, data.games));
}

function recentCard(app, games) {
  const card = h('div', { class: 'card playrecent' }, h('h3', null, 'Recent games'));
  for (const g of games.slice(0, 10)) {
    const msg = h('span', { class: 'muted pr-msg' });
    const sign = g.delta > 0 ? '+' : '';
    card.append(h('div', { class: 'pr-row' },
      h('div', { class: 'pr-text' },
        h('b', null, g.line || g.result),
        h('span', { class: 'muted' }, `${dateLabel(g.at)} · as ${g.userColor === 'w' ? 'White' : 'Black'} · ${sign}${g.delta}${g.help ? ' · board help' : ''}${g.takebacks > 0 ? ` · ${g.takebacks} ${g.takebacks === 1 ? 'takeback' : 'takebacks'}` : ''}`)),
      h('div', { class: 'pr-btns' },
        h('button', { class: 'btn small', onClick: () => app.go('review', { pgn: g.pgn }) }, 'Review'),
        h('button', { class: 'btn small', onClick: async () => { const ok = await copyText(g.pgn); msg.textContent = ok ? 'Copied.' : 'Copy was blocked.'; } }, 'Copy PGN'), msg)));
  }
  return card;
}

function drawGame(app, game, wrap, state) {
  const C = game.cpu;
  let handle = null;
  const eye = helpToggle(app, () => handle && handle.noteHelp());
  const back = h('button', { class: 'iconbtn', 'aria-label': 'Back', onClick: () => app.go('train') }, h('span', { html: app.icon.back }));
  wrap.append(h('div', { class: 'homebar playbar', style: { justifyContent: 'flex-start', gap: '10px' } }, back, h('h2', { style: { flex: 1 } }, 'Play the computer'), eye));
  const host = h('div', { class: 'card playcard' });
  wrap.append(host);
  app.holdRefresh = true;
  handle = game.renderPlay(host, {
    ...app.ctx('play'),
    state, playerName: app.store.profileName(), allowUndo: true,
    helpOn: () => !!app.prefs().boardHelp,
    onEnd: (rec, panel) => {
      paused = null;
      const data = cpuData(app.store, game);
      const score = C.userScore(rec.result, rec.userColor);
      const r = C.rateGame(data.rating, rec.rating, score, { help: rec.helpUsed, played: data.played });
      const line = C.resultLine(rec.result, rec.reason, rec.userColor);
      const entry = { id: 'g' + rec.endedAt.toString(36), at: rec.endedAt, userColor: rec.userColor, result: rec.result, reason: rec.reason, line,
        opp: rec.rating, before: data.rating, after: r.rating, delta: r.delta, help: rec.helpUsed, takebacks: rec.takebacks || 0, clock: rec.clock, plies: rec.sans.length, pgn: rec.pgn };
      app.setGameSetting(s => { s.cpu = { rating: r.rating, played: data.played + 1, games: [entry, ...data.games].slice(0, KEEP) }; });
      app.store.saveNow();
      endPanel(app, panel, entry, score);
    },
  });
  // leaving mid-game pauses it (clocks stop); Train and this screen offer to carry on
  return () => {
    const st = handle && handle.state();
    paused = st ? { gameId: game.id, state: st } : null;
    try { handle && handle.destroy(); } catch (e) { /* ignore */ }
  };
}

function endPanel(app, panel, e, score) {
  const sign = e.delta > 0 ? '+' : '';
  const half = e.help && score === 1;
  const msg = h('div', { class: 'msg' });
  const ta = h('textarea', { class: 'pgnbox', readonly: true, 'aria-label': 'PGN of this game', rows: 6 });
  ta.value = e.pgn;
  const save = h('span');
  panel.append(h('div', { class: 'playend' },
    h('h2', null, e.line + '.'),
    h('p', { class: 'playdelta' }, `Rating ${e.before} → ${e.after} (${sign}${e.delta})`),
    half ? h('p', { class: 'muted' }, 'Board help was on, so the win counted half.') : null,
    h('div', { class: 'actions' },
      h('button', { class: 'btn primary', onClick: () => app.go('review', { pgn: e.pgn }) }, 'Review this game'),
      h('button', { class: 'btn', onClick: async () => { const ok = await copyText(e.pgn, ta); if (!ok) ta.select(); msg.textContent = ok ? 'PGN copied.' : 'Copy was blocked. The text is selected; copy it by hand.'; } }, 'Copy PGN'),
      save,
      h('button', { class: 'btn', onClick: () => app.go('play', { setup: true }) }, 'Play again')),
    msg,
    h('details', null, h('summary', null, 'PGN'), ta)));
  if (app.hooks.claudeUse) {
    app.hooks.claudeUse('downloads').then(dl => {
      if (!dl || !dl.save) return;
      save.append(h('button', { class: 'btn', onClick: async () => {
        try { await dl.save({ filename: `gamemaster-${new Date(e.at).toISOString().slice(0, 10)}.pgn`, data: e.pgn }); msg.textContent = 'Save requested.'; }
        catch (err) { msg.textContent = err && err.code === 'declined' ? 'Save declined.' : 'Could not save a file here. Use Copy PGN instead.'; }
      } }, 'Save PGN'));
    }).catch(() => {});
  }
}
