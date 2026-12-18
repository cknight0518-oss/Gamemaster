// Entry point. Paints from local storage first, loads CDN libs without blocking, then connects the account.
import * as core from './core/index.js';
import { createChessGame } from './chess/index.js';
import { addPieceHalos } from './chess/board.js';
import { createDummyGame } from './ui/dummyGame.js';
import { createApp } from './ui/app.js';

const CDN = 'https://cdn.jsdelivr.net/npm/';
const URLS = {
  chess: CDN + 'chess.js@1.4.0/dist/esm/chess.js',
  board: CDN + 'cm-chessboard@8.15.7/src/Chessboard.js',
  markers: CDN + 'cm-chessboard@8.15.7/src/extensions/markers/Markers.js',
  promo: CDN + 'cm-chessboard@8.15.7/src/extensions/promotion-dialog/PromotionDialog.js',
};
const imp = u => import(u); // variable specifier: never bundled, never statically imported
const timeout = (p, ms, what) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error(what + ' timed out after ' + ms / 1000 + ' s')), ms))]);

function readJSON(id) {
  const el = document.getElementById(id);
  if (!el) throw new Error('Missing embedded content: ' + id);
  return JSON.parse(el.textContent);
}
/** Optional embedded JSON: null when the block is absent or unreadable (the app works without it). */
function readOptionalJSON(id) {
  const el = document.getElementById(id);
  if (!el) return null;
  try { return JSON.parse(el.textContent); } catch (e) { console.warn('Could not read embedded content ' + id, e); return null; }
}
function readText(id) { const el = document.getElementById(id); return el ? el.textContent : ''; }

function boot() {
  // The runtime may inject window.claude after our script starts: wait up to 5 s for it (never blocks first paint).
  const claudeUse = async n => {
    const t0 = Date.now();
    while (!(window.claude && window.claude.use)) {
      if (Date.now() - t0 >= 5000) return null;
      await new Promise(r => setTimeout(r, 100));
    }
    return window.claude.use(n);
  };
  let storage = null;
  try { storage = window.localStorage; storage.getItem('gamemaster.v1'); } catch (e) { storage = null; }
  const store = core.createStore({ claudeUse, storage });
  store.loadLocal();

  const content = {
    puzzles: readJSON('gm-puzzles'), endgames: readJSON('gm-endgames'), intent: readJSON('gm-intent'),
    lessonCards: readJSON('gm-lessons'), openings: readJSON('gm-openings'), repertoire: readJSON('gm-repertoire'),
    concepts: readOptionalJSON('gm-concepts'),
    openingLessons: readOptionalJSON('gm-opening-lessons'),
    motifs: readOptionalJSON('gm-motifs'),   // content/motif_lessons.json; the app runs without it
  };
  const chess = createChessGame(content);
  core.registerGame(chess);

  // sprite host (the sprite must be in-document before any board is built)
  const spriteHost = document.createElement('div');
  spriteHost.id = 'cm-chessboard-sprite';
  spriteHost.setAttribute('style', 'position:absolute;transform:scale(0)');
  spriteHost.setAttribute('aria-hidden', 'true');
  document.body.appendChild(spriteHost);
  const setSprite = name => { spriteHost.innerHTML = readText(name === 'classic' ? 'gm-sprite-classic' : 'gm-sprite-staunty'); addPieceHalos(spriteHost); };

  const hooks = {
    claudeUse,
    setPieceSet: setSprite,
    setShowTest: on => { if (on) ensureDummy(); },
    retryLibs: () => loadLibs(),
  };
  const ensureDummy = () => { if (!core.getGame('coinflip')) core.registerGame(createDummyGame()); };
  if (localStorage_flag()) ensureDummy();

  const root = document.getElementById('app');
  const app = createApp({ root, store, hooks });
  window.__gm = { app, store, core };
  app.start();
  window.__gmBooted = true;
  const ld = document.getElementById('gm-loading'); if (ld) ld.remove();

  let libsPromise = null;
  function loadLibs() {
    app.setLibs('loading');
    libsPromise = (async () => {
      try {
        const [c, b, m, p] = await timeout(Promise.all([imp(URLS.chess), imp(URLS.board), imp(URLS.markers), imp(URLS.promo)]), 15000, 'Loading libraries');
        setSprite(app.prefs().pieceSet);
        await chess.init({
          Chess: c.Chess, Chessboard: b.Chessboard, COLOR: b.COLOR, INPUT_EVENT_TYPE: b.INPUT_EVENT_TYPE,
          Markers: m.Markers, MARKER_TYPE: m.MARKER_TYPE, PromotionDialog: p.PromotionDialog,
          PROMOTION_DIALOG_RESULT_TYPE: p.PROMOTION_DIALOG_RESULT_TYPE, spriteHost,
        });
        app.setLibs('ok');
      } catch (e) {
        console.warn('Library load failed', e);
        app.setLibs('error', e);
      }
    })();
    return libsPromise;
  }
  loadLibs();

  store.connectAccount().then(() => { app.applyPrefs(); app.refresh(); }).catch(() => {});

  const flush = () => { try { store.flush(); } catch (e) { /* */ } };
  const retry = () => { try { store.retryAccount && store.retryAccount(); } catch (e) { /* */ } };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') flush(); else retry(); });
  // If window.claude shows up after our 5 s wait gave up, retry the account connection once it appears.
  let watch = 0;
  const watcher = setInterval(() => {
    watch += 500;
    if (window.claude && window.claude.use) { clearInterval(watcher); if (store.syncStatus === 'local' || store.syncStatus === 'offline') retry(); }
    else if (watch > 120000) clearInterval(watcher);
  }, 500);
  window.addEventListener('pagehide', flush);
}
function localStorage_flag() { try { return localStorage.getItem('gamemaster.ui.showTest') === '1'; } catch (e) { return false; } }

try { boot(); }
catch (e) {
  console.error(e);
  const root = document.getElementById('app') || document.body;
  root.innerHTML = '<div style="margin:24px;padding:16px;border:1px solid #E3BDB5;border-radius:12px;font-family:system-ui;color:#9B3B2E"><b>Gamemaster could not start.</b><br>' + String(e && e.message || e).replace(/</g, '&lt;') + '</div>';
  window.__gmBooted = true;
}
