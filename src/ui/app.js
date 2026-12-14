// App shell: router, shared helpers, dialogs. Game-agnostic: talks to games only through the registry.
import { h, clear, humanize } from './util.js';
import { icon } from './icons.js';
import { applyTheme } from './theme.js';
import { sound, play, vibrate, installAudioUnlock } from './sound.js';
import * as core from '../core/index.js';
import { homeScreen } from './screens/home.js';
import { trainScreen, placementIntroScreen } from './screens/train.js';
import { sessionScreen } from './screens/session.js';
import { summaryScreen } from './screens/summary.js';
import { progressScreen } from './screens/progress.js';
import { settingsScreen } from './screens/settings.js';
import { lessonScreen } from './screens/lesson.js';
import { reviewScreen } from './screens/review.js';
import { motifScreen } from './screens/motif.js';
import { conceptScreen } from './screens/concept.js';
import { ownScreen } from './screens/own.js';
import { playScreen } from './screens/play.js';
import { practiceScreen } from './screens/practice.js';
import { openingScreen, openingsScreen } from './screens/opening.js';
import * as tutorial from './tutorial.js';

const SCREENS = {
  home: homeScreen, train: trainScreen, placement: placementIntroScreen, session: sessionScreen,
  summary: summaryScreen, progress: progressScreen, settings: settingsScreen, lesson: lessonScreen, review: reviewScreen, motif: motifScreen, own: ownScreen, concept: conceptScreen, play: playScreen, practice: practiceScreen, opening: openingScreen, openings: openingsScreen,
};
const NAV = [['home', 'Home'], ['train', 'Train'], ['rush', 'Rush'], ['review', 'Review a game'], ['progress', 'Progress'], ['settings', 'Settings']];
const LIVE_SCREENS = new Set(['home', 'progress', 'train', 'own']); // safe to redraw on account merge

export function createApp({ root, store, hooks = {} }) {
  const app = {
    store, core, hooks, root, h, humanize, icon,
    libs: { status: 'loading', error: null },
    gameId: null, screen: null, params: {}, session: null, cleanup: null,
    showTest: () => { try { return localStorage.getItem('gamemaster.ui.showTest') === '1'; } catch (e) { return false; } },
  };
  const nav = h('nav', { class: 'topnav', 'aria-label': 'Main' });
  const main = h('main', { class: 'screen', id: 'screen' });
  // the blurred park behind every screen: one fixed layer, drawn once
  if (!document.querySelector('.bokeh-layer')) document.body.prepend(h('div', { class: 'bokeh-layer', 'aria-hidden': 'true' }, h('i'), h('i'), h('i'), h('i')));
  root.append(nav, main);
  const mqDesktop = window.matchMedia('(min-width:900px)');
  app.isDesktop = () => mqDesktop.matches;

  // ---- games ----
  app.games = () => {
    const g = core.getGames();
    const arr = Array.isArray(g) ? g : Object.values(g || {});
    return arr.filter(x => !x.isTest || app.showTest());
  };
  app.game = () => {
    const list = app.games();
    return list.find(g => g.id === app.gameId) || list[0] || null;
  };
  const dmaps = new Map();
  app.drill = (game, id) => {
    let m = dmaps.get(game.id);
    if (!m || m.n !== game.drills.length || m.v !== (game.drillsVersion || 0)) { m = { n: game.drills.length, v: game.drillsVersion || 0, map: new Map(game.drills.map(d => [d.id, d])) }; dmaps.set(game.id, m); }
    return m.map.get(id);
  };
  app.module = (game, id) => game.modules.find(m => m.id === id);
  /** The game's standalone module for drills from the user's own games (chess: 'own'), or null. */
  app.ownModule = game => (game && game.modules.find(m => m.standalone)) || null;
  app.needsLibs = game => typeof game.init === 'function';

  // ---- prefs ----
  app.prefs = () => store.profile().prefs || {};
  app.setPref = (k, v) => {
    store.update(r => { const p = store.profile(); p.prefs = p.prefs || {}; p.prefs[k] = v; p.prefs.updatedAt = Date.now(); });
    app.applyPrefs();
  };
  app.setGameSetting = fn => {
    const game = app.game();
    store.update(() => { const gs = store.gameState(game.id); gs.settings = gs.settings || {}; fn(gs.settings, gs); gs.settings.updatedAt = Date.now(); });
  };
  app.theme = () => document.documentElement.dataset.theme || 'light';
  app.applyPrefs = () => {
    const p = app.prefs();
    applyTheme(p);
    sound.enabled = p.sound !== false && !p.calm;
    for (const g of app.games()) if (g && g.setBoardHelp) g.setBoardHelp(!!p.boardHelp);
  };
  app.ctx = (mode, onStatus) => {
    const p = app.prefs();
    return {
      theme: app.theme(), fastMode: !!p.fastMode, calm: !!p.calm, pieceSet: p.pieceSet || 'staunty',
      feedbackInRenderer: mode === 'lesson',
      sound: k => play(k), vibrate: ms => vibrate(ms), mode, onStatus: onStatus || (() => {}),
    };
  };
  mqDesktop.addEventListener && mqDesktop.addEventListener('change', () => { if (app.screen && app.screen !== 'session') app.refresh(); });
  try { window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => { if (app.prefs().theme === 'system') { app.applyPrefs(); app.refresh(); } }); } catch (e) { /* ignore */ }

  // ---- tutorials ----
  app.tutorial = {
    show: (id, opts) => tutorial.showTutorial(app, id, opts),
    with: (id, fn) => tutorial.withTutorial(app, id, fn),
    button: (id, cls) => tutorial.tutorialButton(app, id, cls),
    enabled: () => tutorial.tutorialsEnabled(app),
    setEnabled: on => tutorial.setTutorialsEnabled(app, on),
  };

  // ---- motif lessons (content/motif_lessons.json, optional) ----
  app.motifData = game => (game && game.motifLessons) || null;
  app.motifsFor = (game, moduleId) => { const d = app.motifData(game); return d ? d.motifs.filter(m => m.moduleId === moduleId) : []; };
  app.motifById = (game, id) => { const d = app.motifData(game); return d ? d.motifs.find(m => m.id === id) || null : null; };
  /** First motif lesson matching one of the drill's tags (in tag order), or null. */
  app.motifForTags = (game, tags) => { for (const t of tags || []) { const m = app.motifById(game, t); if (m) return m; } return null; };
  app.openMotif = (motifId, opts = {}) => { const game = app.game(); const m = game && app.motifById(game, motifId); if (m) app.go('motif', { moduleId: m.moduleId, motifId, ...opts }); };

  // ---- concepts: each is taught once (a teaching step), and only then are its drills served ----
  const conceptsOf = game => (game && Array.isArray(game.concepts) ? game.concepts : []);
  app.conceptTaught = conceptId => core.isTaught(store.gameState(app.game().id), conceptId);
  /** First concept of the module that has not been taught yet (in the module's order), or null. */
  app.nextConcept = moduleId => {
    const game = app.game(); const gs = store.gameState(game.id);
    return conceptsOf(game).find(c => c.moduleId === moduleId && !core.isTaught(gs, c.id)) || null;
  };
  /** The first untaught concept of the first unlocked module that has one, or null. */
  app.firstUnlearned = () => {
    const game = app.game(); if (!game) return null;
    const gs = store.gameState(game.id);
    for (const m of game.modules) {
      if (m.standalone || core.moduleStatus(game, gs, m.id) === 'locked') continue;
      const c = app.nextConcept(m.id); if (c) return c;
    }
    return null;
  };
  /** Recent accuracy on a concept's drills, {n, pct}, or null when none were tried. */
  app.conceptAccuracy = conceptId => {
    const game = app.game(); const gs = store.gameState(game.id);
    const rows = (gs.attempts || []).filter(a => { if (a.mode === 'practice') return false; const d = app.drill(game, a.drillId); return d && (d.conceptIds || []).includes(conceptId); }).slice(-20);
    if (!rows.length) return null;
    return { n: rows.length, pct: Math.round(100 * rows.filter(a => a.correct).length / rows.length) };
  };
  /** The teaching step for a concept: motif lessons use the motif screen, the rest the concept screen. opts: {from, then}. */
  app.teach = (conceptId, opts = {}) => {
    const game = app.game(); const c = game && game.conceptById ? game.conceptById(conceptId) : null;
    if (!c) return;
    if (c.kind === 'motif' && app.motifById(game, c.motifId || c.id)) app.go('motif', { moduleId: c.moduleId, motifId: c.motifId || c.id, ...opts });
    else if (c.kind === 'opening') app.go('opening', { moduleId: c.moduleId, conceptId, groupId: c.id.replace(/^op:/, ''), ...opts });
    else app.go('concept', { moduleId: c.moduleId, conceptId, ...opts });
  };
  /** Mark a concept taught and save, with no navigation (its drills enter the normal queue). */
  app.markTaught = conceptId => {
    const game = app.game(); if (!game) return;
    store.update(() => { core.markTaught(store.gameState(game.id), conceptId, Date.now()); });
    store.saveNow();
  };
  /** Mark the concept taught, then drill it: {kind ('quick' or 'learning'), moduleId, length}. */
  app.startConcept = (conceptId, opts = {}) => {
    const game = app.game(); if (!game || !app.requireLibs(game)) return;
    const c = game.conceptById ? game.conceptById(conceptId) : null;
    app.markTaught(conceptId);
    const kind = opts.kind || 'quick';
    const params = { kind, moduleId: opts.moduleId || (c && c.moduleId) || null, concept: conceptId, length: opts.length || 10 };
    if (kind === 'quick') tutorial.withTutorial(app, 'quick', () => app.go('session', params));
    else app.go('session', params);
  };
  /** Mark a concept with no drills as learned and go back to its module. */
  app.markLearned = (conceptId, moduleId) => {
    app.markTaught(conceptId);
    app.go('lesson', { moduleId });
  };

  // ---- small UI helpers ----
  app.toast = (text, ms = 2600) => {
    const t = h('div', { class: 'toast', role: 'status' }, text);
    document.body.appendChild(t); setTimeout(() => t.remove(), ms);
  };
  app.dialog = (build, opts = {}) => {
    const prevFocus = document.activeElement;
    const box = h('div', { class: 'dialog' + (opts.wide ? ' wide' : ''), role: 'dialog', 'aria-modal': 'true' });
    const ov = h('div', { class: 'overlay' }, box);
    const closers = [];
    let closed = false;
    const close = () => {
      if (closed) return; closed = true;
      closers.forEach(fn => { try { fn(); } catch (e) { /* */ } });
      ov.remove(); document.removeEventListener('keydown', onKey, true); if (prevFocus && prevFocus.focus) try { prevFocus.focus(); } catch (e) { /* */ }
    };
    const onKey = e => { if (e.key === 'Escape' && !opts.modal) { e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    build(box, close, fn => closers.push(fn));
    ov.addEventListener('pointerdown', e => { if (e.target === ov && !opts.modal) close(); });
    document.body.appendChild(ov);
    const f = box.querySelector('button,input,textarea'); if (f) f.focus();
    return close;
  };
  app.libError = () => h('div', { class: 'errpanel', role: 'alert' },
    h('b', null, 'Chess libraries did not load'),
    "Couldn't load the chess libraries (chess.js / cm-chessboard) from cdn.jsdelivr.net. Check your connection and reload.",
    h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn small', onClick: () => hooks.retryLibs && hooks.retryLibs() }, 'Try again')));
  app.storageNotes = () => {
    const out = [];
    if (store.readOnly) out.push(h('div', { class: 'note warn', role: 'status' }, "This save is from a newer version; changes won't be saved here."));
    if (store.localError) out.push(h('div', { class: 'note warn', role: 'status' }, "Couldn't save on this device. Changes may be lost when you close the page."));
    return out;
  };
  app.requireLibs = game => {
    if (!app.needsLibs(game)) return true;
    if (app.libs.status === 'ok') return true;
    if (app.libs.status === 'loading') app.toast('Still loading the chess libraries. One moment.');
    else { app.toast("The chess libraries didn't load. See the message on Home."); }
    return false;
  };

  // ---- navigation ----
  function drawNav() {
    clear(nav);
    nav.append(h('span', { class: 'wordmark' }, 'Gamemaster'));
    const g = app.game();
    const tools = (g && g.tools) || [];
    for (const [id, label0] of NAV) {
      if (id === 'review' && !tools.length) continue; // a game without review tools has no Review page
      const label = id === 'review' && tools.length === 1 ? tools[0].title : label0;
      const cur = app.screen === id || (id === 'train' && (app.screen === 'lesson' || app.screen === 'placement' || app.screen === 'motif' || app.screen === 'concept' || app.screen === 'play' || app.screen === 'practice' || app.screen === 'opening' || app.screen === 'openings')) ||
        (id === 'rush' && app.screen === 'session' && app.params.kind === 'rush');
      nav.append(h('button', { 'aria-current': cur ? 'page' : null, onClick: () => app.nav(id) }, label));
    }
  }
  app.nav = id => {
    if (id === 'rush') return app.startRush();
    app.go(id);
  };
  app.go = (name, params = {}) => {
    if (app.cleanup) { try { app.cleanup(); } catch (e) { /* ignore */ } app.cleanup = null; }
    app.screen = name; app.params = params; app.holdRefresh = false;
    clear(main);
    drawNav();
    try { app.cleanup = SCREENS[name](app, params, main) || null; }
    catch (e) { console.error(e); main.appendChild(h('div', { class: 'errpanel' }, h('b', null, 'Something went wrong drawing this screen'), String(e && e.message || e), h('div', { style: { marginTop: '10px' } }, h('button', { class: 'btn small', onClick: () => app.go('home') }, 'Home')))); }
    window.scrollTo(0, 0);
    main.focus && main.setAttribute('tabindex', '-1');
    if (name === 'review') {
      // Review is a separate screen; give it the "?" button and the first-time sheet from here.
      if (!main.querySelector('[data-tutorial]')) main.prepend(h('div', { class: 'helprow' }, h('span', { class: 'muted' }, 'How this works'), app.tutorial.button('review')));
      tutorial.withTutorial(app, 'review', () => {});
    }
  };
  // A screen can hold off background redraws while the user is mid-task on it (Home's in-place board); go() clears it.
  app.holdRefresh = false;
  app.refresh = () => { if (app.screen && LIVE_SCREENS.has(app.screen) && !app.holdRefresh) app.go(app.screen, app.params); else drawNav(); };
  app.refreshAlways = () => app.go(app.screen || 'home', app.params);
  app.backBar = (title, to = 'home') => h('div', { class: 'homebar', style: { justifyContent: 'flex-start', gap: '10px' } },
    h('button', { class: 'iconbtn', 'aria-label': 'Back', onClick: () => app.go(to) }, h('span', { html: icon.back })),
    h('h2', null, title));

  // ---- starting things ----
  app.quickLength = () => {
    const gs = store.gameState(app.game().id); const sl = (gs.settings && gs.settings.sessionLength) || {};
    return sl.quickSet ? (sl.quick || 10) : (app.isDesktop() ? 20 : (sl.quick || 10));
  };
  app.learningLength = () => { const gs = store.gameState(app.game().id); return ((gs.settings || {}).sessionLength || {}).learning || 20; };
  app.placementDone = game => { const gs = store.gameState(game.id); return !!(gs.placement && gs.placement.done); };
  /** A game that declares a placement test (game.placement) and hasn't taken it yet. */
  app.needsPlacement = game => !!(game && game.placement) && !app.placementDone(game);
  /**
   * Quick session. opts: {tag, length, dueOnly, first}. `tag` practises one pattern (only drills with that tag);
   * `dueOnly` serves due reviews only; `first` is a drill id to start with. See core buildQueue.
   */
  app.startQuick = (moduleId, opts = {}) => {
    const game = app.game(); if (!game || !app.requireLibs(game)) return;
    // placement first for open-ended sessions; a pattern practice or warm-up does what its button says (default band)
    if (app.needsPlacement(game) && !opts.tag && !opts.first && !opts.dueOnly) return app.go('placement');
    const params = { kind: 'quick', moduleId: moduleId || null, length: opts.length || app.quickLength() };
    if (opts.tag) params.tag = opts.tag;
    if (opts.dueOnly) params.dueOnly = true;
    if (opts.first) params.first = opts.first;
    tutorial.withTutorial(app, 'quick', () => app.go('session', params));
  };
  app.startRush = () => {
    const game = app.game(); if (!game || !app.requireLibs(game)) return;
    if (app.needsPlacement(game)) return app.go('placement');
    tutorial.withTutorial(app, 'rush', () => app.go('session', { kind: 'rush' }));
  };
  /** Play drills from the user's own games: {first, length}. No placement gate: these are the user's own positions. */
  app.startOwn = (opts = {}) => {
    const game = app.game(); const mod = app.ownModule(game);
    if (!game || !mod || !app.requireLibs(game)) return;
    const params = { kind: 'quick', moduleId: mod.id, length: opts.length || app.quickLength() };
    if (opts.first) params.first = opts.first;
    app.go('session', params);
  };
  app.startPlacement = () => { const game = app.game(); if (!game || !app.requireLibs(game)) return; tutorial.withTutorial(app, 'placement', () => app.go('session', { kind: 'placement' })); };
  app.resume = kind => app.go('session', { resume: true, resumeKind: kind || null });

  // ---- boot ----
  app.start = () => {
    installAudioUnlock();
    app.applyPrefs();
    app.gameId = (app.games()[0] || {}).id || null;
    app.go('home');
  };
  app.setLibs = (status, error) => { app.libs = { status, error: error || null }; if (app.screen && app.screen !== 'session') app.refreshAlways(); };
  // Drills the user made (saved in the record) are handed to each game whenever the record changes (edits, account
  // merges, profile switches). Games without setUserDrills ignore them.
  // The record changes on every answer, so a cheap fingerprint (profile, entry count, sum of updatedAt) skips the
  // hand-over when the user drills did not change: adds, deletions (tombstones get a new updatedAt), merges and caps
  // all change it.
  const udSig = new Map(); // game id -> last fingerprint
  const syncUserDrills = () => {
    const p = store.record.profiles[store.record.activeProfile];
    for (const g of core.getGames()) {
      const gs = (p && p.games && p.games[g.id]) || {};
      const m = gs.userDrills || {};
      let n = 0, sum = 0;
      for (const d of Object.values(m)) { n++; sum += (d && d.updatedAt) || 0; }
      const sig = store.record.activeProfile + '|' + n + '|' + sum;
      if (udSig.get(g.id) === sig) continue;
      try { if (core.syncUserDrills(g, gs)) udSig.set(g.id, sig); } catch (e) { console.error(e); }
    }
  };
  app.syncUserDrills = syncUserDrills;
  // Profiles with history from before concepts existed count as having been taught what they already drilled.
  // Re-checked after loads and merges (cheap fingerprint); only adds markers, so it is safe to repeat.
  const seedSig = new Map(); let seeding = false;
  const seedTaught = () => {
    if (seeding) return;
    const p = store.record.profiles[store.record.activeProfile];
    for (const g of core.getGames()) {
      const gs = p && p.games && p.games[g.id]; if (!gs) continue;
      const sig = store.record.activeProfile + '|' + (gs.attempts || []).length + '|' + Object.keys(gs.items || {}).length + '|' + Object.keys(gs.concepts || {}).length;
      if (seedSig.get(g.id) === sig) continue;
      seeding = true;
      try {
        let n = 0;
        store.update(() => { n = core.seedTaughtFromHistory(g, store.gameState(g.id), Date.now()); });
        if (n) store.saveNow();
      } catch (e) { console.error(e); } finally { seeding = false; }
      seedSig.set(g.id, store.record.activeProfile + '|' + (gs.attempts || []).length + '|' + Object.keys(gs.items || {}).length + '|' + Object.keys(gs.concepts || {}).length);
    }
  };
  app.seedTaught = seedTaught;
  seedTaught();
  store.onChange && store.onChange(seedTaught);
  syncUserDrills();
  store.onChange && store.onChange(syncUserDrills);
  store.onStatus && store.onStatus(() => { app.applyPrefs(); app.refresh(); });
  return app;
}
