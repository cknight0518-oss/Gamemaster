import { h, clear, copyText, humanize } from '../util.js';

const seg = (opts, cur, on, label) => h('div', { class: 'seg', role: 'group', 'aria-label': label }, opts.map(([v, l]) => h('button', { 'aria-pressed': String(v === cur), onClick: () => on(v) }, l)));
const sw = (on, set, label) => h('button', { class: 'switch', role: 'switch', 'aria-checked': String(!!on), 'aria-label': label, onClick: () => set(!on) });
const row = (label, ctl, sub) => h('div', { class: 'setrow' }, h('label', null, label, sub ? h('small', null, sub) : null), ctl);

export function settingsScreen(app, params, host) {
  const { store, core } = app;
  const game = app.game();
  const wrap = h('div', { class: 'settings' });
  host.appendChild(wrap);
  const redraw = () => { const y = window.scrollY; app.go('settings'); window.scrollTo(0, y); };
  const P = app.prefs();
  wrap.append(app.backBar('Settings'));

  const sync = { synced: 'Account sync on', local: 'Saved on this device only', connecting: 'Syncing…', offline: 'Saved on this device; account sync unavailable' }[store.syncStatus] || 'Saved on this device only';
  app.storageNotes().forEach(n => wrap.append(n));
  wrap.append(h('div', { class: 'note' }, sync));

  // Look and sound
  wrap.append(h('h2', null, 'Look and sound'),
    h('div', { class: 'card' },
      row('Theme', seg([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], P.theme || 'system', v => { app.setPref('theme', v); redraw(); }, 'Theme')),
      row('Piece set', seg([['staunty', 'Staunty'], ['classic', 'Classic']], P.pieceSet || 'staunty', v => { app.setPref('pieceSet', v); app.hooks.setPieceSet && app.hooks.setPieceSet(v); redraw(); }, 'Piece set')),
      row('Sound', sw(P.sound !== false, v => { app.setPref('sound', v); redraw(); }, 'Sound'), 'Wooden clack on moves'),
      row('Calm mode', sw(P.calm, v => { app.setPref('calm', v); redraw(); }, 'Calm mode'), 'No sound, no shimmer, smaller feedback'),
      row('Board help', sw(P.boardHelp, v => { app.setPref('boardHelp', v); redraw(); }, 'Board help'), 'Rings your pieces that are under threat. When you pick up a piece, its captures get a green ring when safe and an amber one when the piece you take is defended and you lose material. Not used in Rush or Placement.')));

  // Sessions
  const gs = game ? store.gameState(game.id) : null;
  if (game) {
    const sl = (gs.settings && gs.settings.sessionLength) || {};
    const band = (gs.settings && gs.settings.puzzleBand) || { min: 1000, max: 1600 };
    const setSL = (k, v) => { app.setGameSetting(s => { s.sessionLength = Object.assign({}, s.sessionLength, { [k]: v }); if (k === 'quick') s.sessionLength.quickSet = true; }); redraw(); };
    const bandIn = k => h('input', { type: 'number', inputmode: 'numeric', min: 400, max: 3000, step: 50, value: band[k], 'aria-label': 'Puzzle band ' + k, onChange: e => {
      const v = Math.max(400, Math.min(3000, parseInt(e.target.value, 10) || band[k]));
      app.setGameSetting(s => { const b = Object.assign({}, s.puzzleBand || band, { [k]: v }); if (b.min > b.max) { if (k === 'min') b.max = b.min; else b.min = b.max; } s.puzzleBand = b; }); redraw();
    } });
    wrap.append(h('h2', null, 'Sessions'), h('div', { class: 'card' },
      row('Quick session length', seg([[5, '5'], [10, '10'], [15, '15'], [20, '20']], sl.quickSet ? sl.quick : null, v => setSL('quick', v), 'Quick session length'), 'Default is 10 on a phone, 20 on desktop'),
      row('Learning session length', seg([[20, '20'], [40, '40'], [60, '60']], sl.learning || 20, v => setSL('learning', v), 'Learning session length')),
      row('Fast mode', sw(P.fastMode, v => { app.setPref('fastMode', v); redraw(); }, 'Fast mode'), 'Skip the demonstration after a correct answer'),
      row('Break nudge', sw(P.breakNudge, v => { app.setPref('breakNudge', v); redraw(); }, 'Break nudge'), 'A reminder every 25 minutes'),
      row('Tour', h('button', { class: 'btn small', onClick: () => { app.tutorial.setEnabled(true); app.toast('The tour will show again.'); } }, 'Show the tour again'), 'The short explainers for Home, Rush, Placement, a quick session and Review a game, each the next time it opens')));
    if (game.placement && game.placement.band) { // every game's settings carry a default band, so only the game's own declaration counts
      wrap.append(h('div', { class: 'card', style: { marginTop: '12px' } },
        row('Puzzle band', h('div', { style: { display: 'flex', gap: '8px', alignItems: 'center' } }, bandIn('min'), '–', bandIn('max')), (gs.placement && gs.placement.done && gs.placement.estimate ? `Placement estimate ${gs.placement.estimate}. ` : '') + 'Puzzle ratings used in sessions and Rush'),
        row('Placement', h('button', { class: 'btn small', onClick: () => { if (!app.requireLibs(game)) return; app.go('placement'); } }, 'Redo placement'))));
    }
    // unlock
    const locked = game.modules.filter(m => core.moduleStatus(game, gs, m.id) === 'locked');
    wrap.append(h('h2', null, 'Modules'), h('div', { class: 'card' },
      locked.length ? locked.map(m => row(m.title, h('button', { class: 'btn small', onClick: () => { store.update(() => { core.unlockManually(store.gameState(game.id), m.id, Date.now()); }); store.saveNow(); redraw(); } }, 'Unlock'))) : h('p', { class: 'muted', style: { margin: 0 } }, 'All modules are unlocked.')));
  }

  // Profile
  const names = store.listProfiles(); const list = Array.isArray(names) ? names.map(n => (typeof n === 'string' ? n : n.name)) : Object.keys(names || {});
  const nameIn = h('input', { type: 'text', placeholder: 'New profile name', 'aria-label': 'New profile name', maxlength: 24 });
  wrap.append(h('h2', null, 'Profile'), h('div', { class: 'card' },
    row('Active profile', h('select', { 'aria-label': 'Active profile', style: { width: '160px' }, onChange: e => { store.setActiveProfile(e.target.value); app.applyPrefs(); app.go('home'); } }, list.map(n => h('option', { value: n, selected: n === store.profileName() }, n)))),
    h('div', { class: 'setrow' }, nameIn, h('button', { class: 'btn small', onClick: () => { const n = nameIn.value.trim(); if (!n) return; store.addProfile(n); store.setActiveProfile(n); app.applyPrefs(); app.go('home'); } }, 'Add'))));

  // Advanced
  wrap.append(h('h2', null, 'Advanced'), h('div', { class: 'card' },
    row('Show test game', sw(app.showTest(), v => { try { localStorage.setItem('gamemaster.ui.showTest', v ? '1' : '0'); } catch (e) { /* */ } app.hooks.setShowTest && app.hooks.setShowTest(v); if (!v && app.game() && app.game().isTest) app.gameId = (app.games()[0] || {}).id; redraw(); }, 'Show test game'), 'Adds a tiny coin-flip game to check the shell')));

  // Data
  const out = h('textarea', { 'aria-label': 'Exported data', readonly: true, hidden: true });
  const msg = h('div', { class: 'msg' });
  const saveSlot = h('span');
  const doExport = () => { out.hidden = false; out.value = store.exportJSON(); return out.value; };
  const exportCopy = h('button', { class: 'btn small', onClick: async () => { const t = doExport(); const ok = await copyText(t, out); if (!ok) { out.select(); } msg.className = 'msg'; msg.textContent = ok ? 'Copied to the clipboard.' : 'Copy was blocked. The text is selected; copy it by hand.'; } }, 'Copy export');
  const imp = h('textarea', { 'aria-label': 'Paste exported data', placeholder: 'Paste exported JSON here' });
  const impMsg = h('div', { class: 'msg' });
  const runImport = text => {
    let r; try { r = store.importJSON(text); } catch (e) { r = { ok: false, error: String(e && e.message || e) }; }
    impMsg.className = 'msg' + (r.ok ? '' : ' err');
    impMsg.textContent = r.ok ? 'Imported and merged. Nothing was deleted.' : 'Import failed: ' + (r.error || 'invalid data');
    if (r.ok) { app.applyPrefs(); store.saveNow(); }
  };
  const file = h('input', { type: 'file', accept: '.json,application/json', 'aria-label': 'Import file', onChange: async e => { const f = e.target.files[0]; if (f) { const t = await f.text(); imp.value = t; runImport(t); } } });
  wrap.append(h('h2', null, 'Data'), h('div', { class: 'card stack-gap' },
    h('div', null, h('h3', { style: { marginBottom: '8px' } }, 'Export'), h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap' } }, exportCopy, saveSlot), out, msg),
    h('div', null, h('h3', { style: { marginBottom: '8px' } }, 'Import'), imp, h('div', { style: { display: 'flex', gap: '8px', flexWrap: 'wrap', marginTop: '8px', alignItems: 'center' } }, h('button', { class: 'btn small', onClick: () => runImport(imp.value) }, 'Import and merge'), file), impMsg, h('p', { class: 'muted', style: { fontSize: '13px' } }, 'Import merges into the current record. It never deletes anything.')),
    h('div', null, h('h3', { style: { marginBottom: '8px' } }, 'Reset'), h('p', { class: 'muted', style: { fontSize: '13px' } }, `Clears only the profile "${store.profileName()}", on this device and in your account.`), h('button', { class: 'btn small danger', onClick: resetDialog }, 'Reset this profile'))));
  if (app.hooks.claudeUse) {
    app.hooks.claudeUse('downloads').then(dl => {
      if (!dl || !dl.save) return;
      saveSlot.append(h('button', { class: 'btn small', onClick: async () => {
        try { await dl.save({ filename: 'gamemaster-export.json', data: doExport() }); msg.className = 'msg'; msg.textContent = 'Save requested.'; }
        catch (e) { msg.className = 'msg err'; msg.textContent = e && e.code === 'declined' ? 'Save declined.' : 'Could not save a file here. Use Copy export instead.'; }
      } }, 'Save file'));
    }).catch(() => {});
  }

  wrap.append(h('p', { class: 'credits' }, 'Credits: chess.js (BSD-2-Clause), cm-chessboard (MIT), pieces (Staunty CC BY-NC-SA 4.0 / Wikimedia CC BY-SA 3.0), puzzles from the Lichess database (CC0), opening names from lichess-org/chess-openings. Opening explanations: Wikibooks, Chess Opening Theory (CC BY-SA), linked on each lesson.'));

  function resetDialog() {
    const name = store.profileName();
    app.dialog((box, close) => {
      const inp = h('input', { type: 'text', 'aria-label': 'Type the profile name', autocomplete: 'off' });
      const go = h('button', { class: 'btn danger', disabled: true, onClick: async () => { go.disabled = true; try { await store.resetProfile(name); } catch (e) { /* */ } close(); app.applyPrefs(); app.go('home'); app.toast('Profile reset.'); } }, 'Reset profile');
      inp.addEventListener('input', () => { go.disabled = inp.value.trim() !== name; });
      box.append(h('h2', null, 'Reset this profile?'), h('p', null, `This clears all progress for "${name}", here and in your account. Drills you made from your games are kept. Other profiles are not touched. Type the name to confirm.`), inp, h('div', { class: 'row' }, h('button', { class: 'btn', onClick: close }, 'Cancel'), go));
    });
  }
}
