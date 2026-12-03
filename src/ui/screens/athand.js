// What the Home board shows, and playing it in place (Park table redesign).
// The board always shows the next puzzle of the session at hand: a paused quick or learning session's next item,
// otherwise today's warm-up. An answer on Home is a real attempt: the warm-up starts its session on the first
// answer, and a paused session records into itself. Never a new session while one is paused (createSession would
// replace it).
import { h, humanize, plural, moduleShort } from '../util.js';
import { readMeta, writeMeta, masterySnapshot } from './session.js';

const WARMUP_ITEMS = 5;
/** Drill types answered with a move on the board; anything else (multiple choice) is not played on Home. */
const MOVE_TYPES = new Set(['tactic', 'mate', 'endgame', 'ownGame']);

function moduleWord(app, game, drill) {
  const m = drill && app.module(game, drill.moduleId);
  return m ? moduleShort(m) : (drill ? humanize(drill.type) : '');
}

/**
 * Today's warm-up: a short session (5 items) of due reviews (oldest first), or of mate-in-1 puzzles inside the
 * puzzle band, starting with the drill shown. Returns
 * {drill, label, n, title?, line, start, queue, moduleId, tag, dueTotal} or null.
 */
export function warmup(app, game, gs, now = Date.now()) {
  const { core } = app;
  const N = WARMUP_ITEMS;
  let dueQ = [];
  try { dueQ = core.buildQueue({ game, gameState: gs, now, length: N, dueOnly: true, seed: 1 }); } catch (e) { dueQ = []; }
  if (dueQ.length) {
    let total = dueQ.length;
    try { total = core.dueCount(game, gs, now) || dueQ.length; } catch (e) { /* */ }
    const n = dueQ.length;
    return {
      drill: app.drill(game, dueQ[0]), label: 'Due for review', n, title: moduleWord(app, game, app.drill(game, dueQ[0])),
      line: (total > n ? `${n} of your ${total} due reviews` : plural(n, 'due review')) + ', starting with this one',
      start: () => app.startQuick(null, { dueOnly: true, length: n, first: dueQ[0] }),
      queue: dueQ.slice(), moduleId: null, tag: null, dueOnly: true, dueTotal: total,
    };
  }
  const m1 = game.drills.find(d => (d.tags || []).includes('mateIn1'));
  if (m1) {
    let q = [];
    try { q = core.buildQueue({ game, gameState: gs, now, length: N, moduleId: m1.moduleId, tag: 'mateIn1', seed: Math.floor(now / 3600000) }); } catch (e) { q = []; }
    if (q.length) {
      const n = q.length;
      return { drill: app.drill(game, q[0]), label: 'Warm-up: mate in 1', n, line: `${plural(n, 'mate-in-1 puzzle')}, starting with this one`,
        start: () => app.startQuick(m1.moduleId, { tag: 'mateIn1', length: n, first: q[0] }),
        queue: q.slice(), moduleId: m1.moduleId, tag: 'mateIn1', dueTotal: 0 };
    }
  }
  // the fallback board must not show a drill whose concept has not been taught
  const d = [m1, game.drills[0]].find(x => x && core.drillReady(x, gs));
  return d ? { drill: d, label: 'Warm-up', n: 0, line: 'Tap to start a session', start: () => app.startQuick(), queue: [], moduleId: null, tag: null, dueTotal: 0 } : null;
}

/**
 * What the Home board shows. mode:
 *  'paused'  a paused quick/learning session's next item, played in place (records into that session)
 *  'warmup'  today's warm-up, played in place (the first answer starts the warm-up session)
 *  'static'  a drill that is not answered with a move: a small board; tapping it opens the session
 *  'none'    nothing to show
 * Returns {mode, drill, heading, sub, session?, warm?, start?}.
 */
export function atHand(app, game, gs, now = Date.now()) {
  const { core, store } = app;
  const noun = game.itemNoun || 'Item';
  let sess = null;
  try { const a = gs.activeSession; if (a && !a.cleared) sess = core.resumeSession({ game, store }); } catch (e) { sess = null; }
  if (sess && sess.kind !== 'rush' && !sess.done) {
    const d = sess.current();
    if (d) {
      const mm = readMeta();
      const open = mm && mm.sessionId === sess.id && mm.openEnded;
      const heading = open ? `${noun} ${(mm.carried || 0) + sess.index + 1} is waiting.` : `${noun} ${sess.index + 1} of ${sess.total} is waiting.`;
      if (MOVE_TYPES.has(d.type)) return { mode: 'paused', drill: d, session: sess, heading, sub: 'Make the move on the board, or resume below.' };
      return { mode: 'static', drill: d, session: sess, heading, sub: 'Tap the board to pick up where you left off.', start: () => app.resume() };
    }
  }
  const w = warmup(app, game, gs, now);
  if (!w || !w.drill) return { mode: 'none' };
  const d = w.drill;
  const due = w.dueTotal > 0;
  const mate1 = !due && (d.tags || []).includes('mateIn1');
  const side = game.solverName ? game.solverName(d) : null;
  const heading = due ? 'A review is due.' : mate1 && side ? `${side} mates in one.` : 'Today’s warm-up.';
  if (!MOVE_TYPES.has(d.type) || !w.queue.length) {
    return { mode: 'static', drill: d, warm: w, heading, start: w.start,
      sub: due ? `Today’s warm-up, from your ${plural(w.dueTotal, 'due review')}. Tap the board to start.` : 'Tap the board to start.' };
  }
  return { mode: 'warmup', drill: d, warm: w, heading,
    sub: due ? `Today’s warm-up, from your ${plural(w.dueTotal, 'due review')}. Make the move on the board.` : 'Today’s warm-up. Make the move on the board.' };
}

/**
 * Draw `at.drill` into `host` and play it in place. On the answer, record it (starting the warm-up session first
 * when needed) and call onDone({res, session, r}). Returns the renderer handle (destroy() it on leave).
 */
export function playInPlace(app, game, at, host, onDone) {
  const { core, store } = app;
  let recorded = false;
  const ctx = app.ctx('session');
  return game.render(at.drill, host, res => {
    if (recorded) return;
    recorded = true;
    res = res || {};
    let session = at.session || null, r = {};
    try {
      if (at.mode === 'warmup') {
        const now = Date.now();
        const before = masterySnapshot(app, game);
        session = core.createSession({ game, store, kind: 'quick', queue: at.warm.queue, now, moduleId: at.warm.moduleId });
        writeMeta({ kind: 'quick', before, openEnded: false, carried: 0, moduleId: at.warm.moduleId, tag: at.warm.tag, startedAt: now, rushHigh: 0, sessionId: session.id });
      }
      if (session) r = session.record({ correct: !!res.correct, timeMs: res.timeMs || 0, detail: res.detail || null }) || {};
    } catch (e) { console.error(e); }
    onDone({ res, session, r });
  }, ctx) || {};
}

/** The line under the board after an in-place answer, with the button that carries on. */
export function resultLine(app, game, at, { res, session, r }) {
  const fb = (res.detail && res.detail.feedback) || {};
  const body = [].concat(fb.body || []).filter(Boolean);
  const line = body.slice().reverse().find(t => /line:/i.test(t)) || '';
  const text = res.correct ? 'Solved.' : ('Not this time.' + (line ? ' ' + line : ''));
  let label = 'Continue';
  if (session) {
    const left = Math.max(0, session.total - (session.index + 1));
    if (r && r.ended) label = 'See how it went';
    else if (at.mode === 'warmup') label = `Keep warming up (${left} more)`;
    else label = `Continue the session (${session.index + 2} of ${session.total})`;
  }
  return h('div', { class: 'warm-result ' + (res.correct ? 'ok' : 'no'), role: 'status' },
    h('p', { class: 'fig' }, h('b', { class: 'mark', 'aria-hidden': 'true' }, res.correct ? '!' : '?'), ' ', text),
    session ? h('button', { class: 'btn primary block', 'data-keep': '', onClick: () => (r && r.ended ? finishHere(app, game, session) : app.resume()) }, label) : null);
}

/** The session ended on Home's board: end it here and show its summary (resuming a finished session returns null). */
function finishHere(app, game, session) {
  const meta = readMeta();
  let summaryRaw = null;
  try { summaryRaw = session.end(); } catch (e) { console.error(e); }
  writeMeta(null);
  const own = meta && meta.sessionId === session.id ? meta : null;
  app.go('summary', { session, summaryRaw, meta: own, kind: session.kind || 'quick', gameId: game.id, moduleId: session.moduleId || (own && own.moduleId) || null, tag: (own && own.tag) || null });
}
