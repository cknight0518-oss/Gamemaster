// One-time explainer sheets (in-page dialogs): the Home tour, Rush, Placement, quick sessions and Review a game.
// Numbers come from the core constants (app.core.SCHED); nothing here is hard-coded twice.
// Remembered in profile prefs: prefs.tutorialsSeen = {id: true}, prefs.tutorialsOff = true ("Don't show again").
import { h } from './util.js';

const WORD = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten'];
const word = n => WORD[n] || String(n);
const Word = n => { const w = word(n); return w.charAt(0).toUpperCase() + w.slice(1); };

export const TUTORIAL_IDS = ['home', 'rush', 'placement', 'quick', 'review'];

function minutesText(ms) {
  const m = ms / 60000;
  return Number.isInteger(m) ? `${m} minute${m === 1 ? '' : 's'}` : `${Math.round(ms / 1000)} seconds`;
}

/** Content for each tutorial: {title, paras:[string], help (aria-label for the ? button)}. */
export function tutorialContent(app, id) {
  const S = app.core.SCHED;
  const pct = x => Math.round(x * 100);
  switch (id) {
    case 'home':
      return {
        title: 'Welcome to Gamemaster', help: 'How Home works',
        paras: [
          'The board at the top is today’s warm-up. Make your move right there: it counts like any other puzzle, and you can keep going from it.',
          'Start session gives you a short mix of reviews that are due, your weak spots and new puzzles.',
          'The card below has the other ways to train: Rush against the clock, a Learning session on one module, and Review a game to go through one of yours.',
          'Progress shows your streak and the module map. Tap a module there to read its lesson card.',
        ],
      };
    case 'rush':
      return {
        title: 'How Rush works', help: 'How Rush works',
        paras: [
          `You have ${minutesText(S.rush.durationMs)}. Solve as many puzzles as you can.`,
          'Puzzles come from your puzzle band and are ordered easiest first, so they get harder as you go.',
          `${Word(S.rush.maxMisses)} misses end the run. A miss is a wrong move. There are no hints, and the next puzzle appears by itself.`,
          'Your score is the number of puzzles you solved. Your high score is kept.',
        ],
      };
    case 'placement':
      return {
        title: 'How placement works', help: 'How placement works',
        paras: [
          `${S.placement.count} puzzles, from easy to hard.`,
          'How many you solve sets your puzzle band: the range of puzzle ratings Gamemaster serves you. It is a rough estimate, not a rating.',
          'You can redo placement later, or set the band yourself in Settings.',
        ],
      };
    case 'quick':
      return {
        title: 'How a quick session works', help: 'How a quick session works',
        paras: [
          `A quick session mixes three kinds of items: about ${pct(S.mix.due)}% reviews that are due, ${pct(S.mix.weak)}% from your weak spots, and ${pct(S.mix.fresh)}% new items.`,
          'If you miss a puzzle, it comes back a few items later in the same session, and again tomorrow.',
          'Progress is saved after every item, so you can pause and pick it up from Home.',
        ],
      };
    case 'review':
      return {
        title: 'How Review a game works', help: 'How reviewing a game works',
        paras: [
          'Paste a PGN of a game you played. The engine goes through it and marks the mistakes.',
          'Open a mistake and ask the coach why it was a mistake, by text or, where your device allows it, by voice.',
          'Everything runs inside this page. Nothing is uploaded except your questions to the coach.',
        ],
      };
    default:
      return null;
  }
}

const seenMap = app => { const s = app.prefs().tutorialsSeen; return s && typeof s === 'object' ? s : {}; };
const flagOff = () => { try { return localStorage.getItem('gamemaster.ui.noTutorials') === '1'; } catch (e) { return false; } };

/** Tutorials appear by themselves while this is true (Settings: "Show tutorials again"). */
export const tutorialsEnabled = app => app.prefs().tutorialsOff !== true;
export const shouldAutoShow = (app, id) => !flagOff() && tutorialsEnabled(app) && !seenMap(app)[id] && !!tutorialContent(app, id);

export function markSeen(app, id) {
  const s = Object.assign({}, seenMap(app), { [id]: true });
  app.setPref('tutorialsSeen', s);
}
/** On: forget what was seen and show tutorials again. Off: stop showing them. */
export function setTutorialsEnabled(app, on) {
  if (on) { app.setPref('tutorialsSeen', {}); app.setPref('tutorialsOff', false); }
  else app.setPref('tutorialsOff', true);
}

/** Show a tutorial sheet. opts.auto: first-time sheet with "Don't show again". opts.onClose runs once when it closes. */
export function showTutorial(app, id, opts = {}) {
  const t = tutorialContent(app, id);
  if (!t) { opts.onClose && opts.onClose(); return () => {}; }
  let fired = false;
  const done = () => { if (!fired) { fired = true; opts.onClose && opts.onClose(); } };
  return app.dialog((box, close, onClose) => {
    onClose(done);
    box.classList.add('tutorial');
    box.setAttribute('data-tut', id);
    box.setAttribute('aria-label', t.title);
    box.append(h('div', { class: 'eyebrow' }, opts.auto ? 'First time here' : 'Tutorial'), h('h2', null, t.title), ...t.paras.map(p => h('p', null, p)));
    const row = h('div', { class: 'row' });
    if (opts.auto) {
      row.append(h('button', { class: 'btn', onClick: () => { app.setPref('tutorialsOff', true); markSeen(app, id); close(); } }, "Don't show again"));
    }
    row.append(h('button', { class: 'btn primary', onClick: () => { if (opts.auto) markSeen(app, id); close(); } }, 'Got it'));
    box.append(row);
  }, { modal: !!opts.auto });
}

/** Run `fn` now, or after the first-time sheet for `id` closes. */
export function withTutorial(app, id, fn) {
  if (!shouldAutoShow(app, id)) return fn();
  // already open (a screen redrawn while its first-time sheet is up): the open sheet runs its own continuation
  if (typeof document !== 'undefined' && document.querySelector(`.dialog.tutorial[data-tut="${id}"]`)) return undefined;
  showTutorial(app, id, { auto: true, onClose: fn });
}

/** Small "?" button that opens a tutorial any time. */
export function tutorialButton(app, id, cls = 'iconbtn') {
  const t = tutorialContent(app, id);
  return h('button', { class: cls + ' helpbtn', type: 'button', 'aria-label': t ? t.help : 'Help', 'data-tutorial': id, onClick: () => showTutorial(app, id) }, '?');
}
