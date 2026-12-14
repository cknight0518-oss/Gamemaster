import { h, clear, humanize, fmtDuration, paragraphs, shuffleSeed, moduleShort, helpToggle } from '../util.js';
import { icon } from '../icons.js';
import { play } from '../sound.js';
import { lessonLinkLabel } from './motifutil.js';

const PROMPTS = { tactic: 'Find the best move.', mate: 'Find the checkmate.', endgame: 'Play the best move.', openingRecognition: 'Watch the moves, then name the family and the player type.', openingIntent: 'Read the position, then choose the best answer.', repertoire: 'Play your line from memory.', ownGame: 'Find the best move.' };
const META_KEY = 'gamemaster.ui.sessionMeta';
const WORDS = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
const capWord = n => WORDS[n] || String(n);

export function readMeta() { try { return JSON.parse(localStorage.getItem(META_KEY) || 'null'); } catch (e) { return null; } }
export function writeMeta(m) { try { m ? localStorage.setItem(META_KEY, JSON.stringify(m)) : localStorage.removeItem(META_KEY); } catch (e) { /* */ } }
export function masterySnapshot(app, game) {
  const gs = app.store.gameState(game.id); const o = {};
  for (const m of game.modules) { try { o[m.id] = Math.round(app.core.moduleMastery(game, gs, m.id).pct || 0); } catch (e) { o[m.id] = 0; } }
  return o;
}
// The lesson paragraph for this item. `tag` is the theme it may be matched by (null = not yet revealed:
// only the lesson's opening paragraph, so the box does not name the pattern before the attempt).
function whyText(game, drill, tag) {
  const m = game.modules.find(x => x.id === drill.moduleId);
  const card = m && m.lessonCard; if (!card) return null;
  const ps = paragraphs(card.body); if (!ps.length) return null;
  const pl = drill.payload || {};
  const terms = [];
  if (tag) {
    const full = humanize(tag).toLowerCase();
    terms.push(full, full.replace(/ (mate|endgame|piece|attack|check)$/, ''), full.split(' ')[0]);
    const extra = String((pl.title || '') + ' ' + (pl.family || '')).toLowerCase();
    for (const k of ['opposition', 'lucena', 'philidor']) if (extra.includes(k)) terms.unshift(k);
  }
  let hit = null;
  for (const t of terms) { if (t.length < 3) continue; hit = ps.find(p => p.toLowerCase().includes(t)); if (hit) break; }
  return { label: 'From the lesson \u00b7 ' + m.title, text: hit || ps[0] };
}

export function sessionScreen(app, params, host) {
  const { store, core } = app;
  const game = app.game();
  const kind0 = params.kind;
  const RUSH_MS = core.SCHED.rush.durationMs, RUSH_MISSES = core.SCHED.rush.maxMisses;
  let session = null, meta = null;
  const gs = store.gameState(game.id);

  if (params.resume) {
    try { session = core.resumeSession(params.resumeKind ? { game, store, kind: params.resumeKind } : { game, store }); } catch (e) { session = null; }
    meta = readMeta();
    if (meta && session && meta.sessionId !== session.id) meta = null;
  } else {
    const now = Date.now(), seed = shuffleSeed();
    let queue = [];
    try {
      if (kind0 === 'rush') queue = core.rushQueue(game, gs, seed);
      else if (kind0 === 'placement') queue = core.placementQueue(game, gs);
      else queue = core.buildQueue({ game, gameState: gs, now, length: params.length || 10, moduleId: params.moduleId || undefined, seed, tag: params.tag || undefined, concept: params.concept || undefined, dueOnly: !!params.dueOnly, first: params.first || undefined });
    } catch (e) { console.error(e); queue = []; }
    if (!queue || !queue.length) {
      if (params.concept && app.conceptTaught(params.concept)) {
        host.append(app.backBar('Nothing to drill yet', 'train'), h('div', { class: 'card learnfirst' }, h('p', null, 'No drills for this concept right now.'),
          h('p', { class: 'muted' }, 'Your puzzle rating band may leave none in range.'),
          h('button', { class: 'btn', onClick: () => app.go('train') }, 'Back')));
        return;
      }
      const learn = kind0 !== 'placement' && app.firstUnlearned();
      if (learn) {
        host.append(app.backBar('Nothing to drill yet'), h('div', { class: 'card learnfirst' }, h('p', null, 'Nothing to drill yet: learn a concept first.'),
          h('p', { class: 'muted' }, `Next up: ${learn.title}.`),
          h('button', { class: 'btn primary', onClick: () => app.teach(learn.id, { then: { kind: 'quick', moduleId: learn.moduleId, length: 10 } }) }, 'Start the lesson')));
        return;
      }
      host.append(app.backBar('Nothing to practice'), h('div', { class: 'card' }, h('p', null, 'There are no items to serve right now. Check the puzzle band in Settings, or unlock another module.'),
        h('button', { class: 'btn', onClick: () => app.go('settings') }, 'Open Settings')));
      return;
    }
    session = core.createSession({ game, store, kind: kind0, queue, now, moduleId: params.moduleId || null });
    meta = { kind: kind0, before: masterySnapshot(app, game), openEnded: !!params.openEnded, carried: params.carried || 0, moduleId: params.moduleId || null, tag: params.tag || null, concept: params.concept || null, startedAt: now, rushHigh: (gs.rush && gs.rush.high) || 0 };
    meta.sessionId = session.id;
    writeMeta(kind0 === 'rush' ? null : meta);
    if (kind0 === 'rush') meta.rushHigh = (gs.rush && gs.rush.high) || 0;
  }
  if (!session) { app.go('home'); return; }
  const kind = session.kind || kind0 || (meta && meta.kind) || 'quick';
  meta = meta || { kind, before: null, openEnded: false, startedAt: Date.now(), rushHigh: 0 };
  app.session = session;

  // ---------- DOM ----------
  const crumb = h('div', { class: 'crumb' });
  const count = h('div', { class: 'count' });
  const streakNum = h('span', null, '0');
  const pill = h('span', { class: 'pill', 'aria-label': 'Streak' }, h('span', { html: icon.bolt }), streakNum);
  const soundBtn = h('button', { class: 'iconbtn flat', 'aria-label': 'Toggle sound', onClick: toggleSound });
  const flipBtn = h('button', { class: 'iconbtn flat', 'aria-label': 'Flip board', hidden: true, onClick: () => handle && handle.flip && handle.flip() }, h('span', { html: icon.flip }));
  const backBtn = h('button', { class: 'iconbtn', 'aria-label': 'Leave session', onClick: leaveDialog }, h('span', { html: icon.back }));
  const eyeBtn = kind === 'rush' || kind === 'placement' ? null : helpToggle(app);
  const helpBtn = (kind === 'quick' || kind === 'placement') ? app.tutorial.button(kind, 'iconbtn flat') : null; // no "?" in Rush: the clock is running
  const head = h('div', { class: 'sess-head' }, backBtn, crumb, count, flipBtn, eyeBtn, helpBtn, soundBtn, kind === 'placement' ? null : pill);
  const barFill = h('i', { style: { width: '0%' } });
  // Ten segments (one per planned item) when the session is short enough; a plain bar for long and open-ended ones.
  const segs = h('div', { class: 'segs', 'aria-hidden': 'true' });
  const useSegs = () => kind !== 'rush' && !meta.openEnded && (session.planned || 0) > 0 && session.planned <= 20;
  const bar = h('div', { class: 'sess-bar' }, h('div', { class: 'bar' }, barFill));
  const status = h('h1', null, '');
  const prompt = h('p', null, '');
  const diagNo = h('div', { class: 'diagno' }); // "Diagram 4": the position's number in this session, never its theme
  const title = h('div', { class: 'sess-title' }, diagNo, status, prompt);
  const boardHost = h('div', { class: 'boardwrap' });
  const board = h('div', { class: 'sess-board' }, boardHost);
  const fbIcon = h('div', { class: 'ic', 'aria-hidden': 'true' }), fbTitle = h('div', { class: 'ft' }), fbText = h('div', { class: 'fx' });
  const feedback = h('div', { class: 'feedback card', hidden: true, 'aria-live': 'polite' }, fbIcon, h('div', { class: 'fb-body' }, fbTitle, fbText));
  const noteHost = h('div');
  const why = h('div', { class: 'why card' });
  const keys = h('div', { class: 'keys' }, h('kbd', null, 'H'), ' hint  ', h('kbd', null, 'F'), ' flip  ', h('kbd', null, 'N'), '/', h('kbd', null, 'Enter'), ' next  ', h('kbd', null, 'Esc'), ' leave  ', h('kbd', null, '1'), '–', h('kbd', null, '5'), ' answers');
  const side = h('div', { class: 'sess-side' }, noteHost, feedback, why, keys);
  const hintBtn = h('button', { class: 'btn', onClick: () => (answered ? doReplay() : doHint()) });
  const drawHintBtn = replay => { clear(hintBtn); if (replay) hintBtn.append('Replay'); else hintBtn.append(h('span', { html: icon.hint }), 'Hint'); };
  drawHintBtn(false);
  const nextBtn = h('button', { class: 'btn primary', disabled: true, onClick: onNext }, 'Next puzzle');
  const actions = h('div', { class: 'sess-actions' }, kind === 'rush' ? null : hintBtn, kind === 'rush' ? null : nextBtn);
  if (kind === 'rush') actions.style.display = 'none';

  // rush header
  let clockEl, pipsEl, scoreEl, timeBar;
  if (kind === 'rush') {
    // The Rush timer (Study book): a printed timer, your time and score on the left, the record to beat on the right,
    // a thin red bar for the time left, and the mistakes as three boxes. (Class names kept from the Park chess clock.)
    clockEl = h('span', { class: 'digits clock', role: 'timer', 'aria-label': 'Time left' }, fmtDuration(RUSH_MS));
    pipsEl = h('span', { class: 'pips', 'aria-label': `0 of ${RUSH_MISSES} mistakes used` }, Array.from({ length: RUSH_MISSES }, () => h('i')));
    scoreEl = h('span', { class: 'lcd-l score' }, 'You, 0 solved');
    timeBar = h('i', { style: { width: '100%' } });
    title.prepend(h('div', { class: 'rushclock lift' },
      h('div', { class: 'lever-row', 'aria-hidden': 'true' }, h('span', { class: 'lever' })),
      h('div', { class: 'case' },
        h('div', { class: 'lcd you' }, scoreEl, clockEl),
        h('div', { class: 'lcd rec' }, h('span', { class: 'lcd-l' }, 'Record to beat'), h('span', { class: 'digits' }, String(meta.rushHigh || 0))),
        h('div', { class: 'timebar', 'aria-hidden': 'true' }, timeBar),
        h('div', { class: 'case-foot' }, h('span', null, 'Rush'), h('span', { class: 'lights' }, h('span', { 'aria-hidden': 'true' }, 'Mistakes'), pipsEl)))));
    side.prepend(h('p', { class: 'rush-rules' }, `Each solve starts the next puzzle at once. ${capWord(RUSH_MISSES)} mistakes or a flag at 0:00 ends the run.`));
  }
  const sess = h('div', { class: 'sess' + (kind === 'rush' ? ' rush' : '') }, head, bar, title, board, side, actions);
  host.appendChild(sess);
  drawSound();

  // ---------- state ----------
  let outcomeEnded = false, handle = null, answered = false, finished = false, lastCp = 0, fatigueDismissed = false, shimmers = 0, advTimer = null, laterTok = 0;
  let rushStart = 0, rushTimer = null, misses = 0, score = 0;
  const startedAt = meta.startedAt || Date.now();
  let nudges = 0;
  const nudgeTimer = setInterval(() => {
    if (!app.prefs().breakNudge || finished) return;
    if (Date.now() - startedAt > (nudges + 1) * 25 * 60000) { nudges++; app.toast('You have been going for a while. A short break could help.', 6000); }
  }, 30000);

  function drawSound() { soundBtn.innerHTML = (app.prefs().sound !== false && !app.prefs().calm) ? icon.sound : icon.mute; }
  function toggleSound() { app.setPref('sound', app.prefs().sound === false); drawSound(); }
  const total = () => session.total || 0;
  // The item's theme, or null while it should stay hidden. A theme gives half the solution away, so it shows only
  // once the attempt has a result, unless the session was started for that theme (pattern practice).
  function shownTag(drill, revealed) {
    if (meta.tag) return meta.tag;
    // 'ownGame' only says where the drill came from, which the module name already shows
    return revealed ? (drill.tags || []).filter(t => t !== 'ownGame')[0] || null : null;
  }
  // The header never names the theme (it gives the answer away); the feedback names it after the attempt.
  function drawCrumb(drill) {
    const m = app.module(game, drill.moduleId);
    crumb.textContent = kind === 'placement' ? 'Placement' : kind === 'rush' ? 'Rush' : (m && m.standalone) ? moduleShort(m) : (game.itemNoun || 'Item');
  }
  function drawSegs() {
    if (!useSegs()) { segs.remove(); return; }
    if (!segs.isConnected) { bar.replaceChildren(segs); }
    const firsts = (session.results || []).filter(x => !x.retry);
    const n = session.planned;
    if (segs.children.length !== n) { clear(segs); for (let i = 0; i < n; i++) segs.append(h('i')); }
    [...segs.children].forEach((el, i) => { el.className = i < firsts.length ? (firsts[i].correct ? 'ok' : 'no') : ''; });
    bar.setAttribute('aria-label', `${firsts.filter(x => x.correct).length} right, ${firsts.filter(x => !x.correct).length} missed, ${Math.max(0, n - firsts.length)} to go`);
  }
  function drawWhy(drill, revealed) {
    const w = kind === 'rush' ? null : whyText(game, drill, shownTag(drill, revealed));
    clear(why);
    if (w) why.append(h('div', { class: 'eyebrow' }, w.label), h('p', { class: 'muted', style: { margin: '4px 0 0', fontSize: '14px' } }, w.text));
    why.style.display = w ? '' : 'none';
  }
  function updateHeader(drill) {
    drawCrumb(drill);
    drawSegs();
    if (kind === 'rush') count.textContent = '';
    else if (meta.openEnded) count.textContent = `${(meta.carried || 0) + session.index} done`;
    else count.textContent = `${Math.min(session.index + 1, total())} of ${total()}`;
    barFill.style.width = (kind === 'rush' ? 0 : Math.min(100, (session.index / Math.max(1, total())) * 100)) + '%';
    streakNum.textContent = String(session.streak || 0); pill.classList.toggle('zero', !session.streak);
    prompt.textContent = PROMPTS[drill.type] || '';
    diagNo.textContent = kind === 'rush' ? '' : `Diagram ${(meta.openEnded ? (meta.carried || 0) : 0) + session.index + 1}`;
    drawWhy(drill, false);
  }

  function showDrill() {
    clearTimeout(advTimer);
    const drill = session.current();
    if (!drill) return finish();
    answered = false; laterTok++;
    drawHintBtn(false);
    if (handle) { try { handle.destroy && handle.destroy(); } catch (e) { /* */ } handle = null; }
    clear(boardHost); feedback.hidden = true; nextBtn.disabled = true; status.textContent = '';
    updateHeader(drill);
    const ctx = app.ctx(kind === 'rush' ? 'rush' : kind === 'placement' ? 'placement' : 'session', t => { status.textContent = t; });
    try {
      handle = game.render(drill, boardHost, onResult, ctx) || {};
    } catch (e) {
      console.error(e);
      boardHost.append(h('div', { class: 'errpanel' }, h('b', null, 'This item could not be drawn'), String(e && e.message || e)));
      handle = {};
    }
    hintBtn.hidden = !(handle && handle.hint); flipBtn.hidden = !(handle && handle.flip);
    if (kind === 'rush' && !rushStart) startRush();
  }

  function onResult(res) {
    if (answered || finished) return;
    answered = true;
    res = res || {};
    const answeredDrill = session.current(); // before record(): current() is null once the session has ended
    let r = {};
    try { r = session.record({ correct: !!res.correct, timeMs: res.timeMs || 0, detail: res.detail || null }) || {}; }
    catch (e) { console.error(e); }
    outcomeEnded = !!r.ended;
    play(res.correct ? 'good' : 'bad');
    const d = res.detail || {};
    streakNum.textContent = String(session.streak || 0); pill.classList.toggle('zero', !session.streak);
    if (res.correct && [3, 5, 10].includes(session.streak) && !app.prefs().calm) {
      pill.classList.remove('shimmer', 'quiet'); void pill.offsetWidth;
      pill.classList.add('shimmer'); if (shimmers++ > 0) pill.classList.add('quiet');
    }
    barFill.style.width = Math.min(100, ((session.index + 1) / Math.max(1, total())) * 100) + '%';
    drawSegs();
    const drill = session.current() || {};
    if (answeredDrill) drawWhy(answeredDrill, true); // the result is in: the why box may name the theme
    const fb = d.feedback || null;
    let body = [];
    if (fb && Array.isArray(fb.body)) body = fb.body.slice();
    else if (fb && fb.body) body = [String(fb.body)];
    else if (d.note || d.explanation) body = [d.note || d.explanation];
    else body = [res.correct ? humanize((drill.tags || [])[0] || '') : 'The right answer is shown above.'];
    if (!res.correct && r.requeued) body.push('This one comes back in a few items.');
    if (r.newBest && res.correct) body.push('New best streak for this module.');
    fbTitle.textContent = (fb && fb.title) || (res.correct ? 'Correct' : 'Not quite');
    clear(fbText);
    body.forEach(t => t && fbText.append(h('p', null, t)));
    const revealed = answeredDrill ? shownTag(answeredDrill, true) : null;
    if (revealed) fbText.append(h('p', { class: 'fb-theme' }, `Theme: ${humanize(revealed)}.`));
    if (fb && fb.fine) fbText.append(h('div', { class: 'fine' }, fb.fine));
    if (!res.correct && kind !== 'rush') addMissTeaching(drill);
    // a sentence that arrives later (the engine's view of a missed move): added to this card if it is still the one on screen
    if (d.explainLater && typeof d.explainLater.then === 'function') {
      const tok = laterTok;
      d.explainLater.then(t => { if (t && tok === laterTok && !finished) fbText.append(h('p', { class: 'engine-line' }, t)); }, () => {});
    }
    fbIcon.textContent = res.correct ? '!' : '?';
    feedback.className = 'feedback card ' + (res.correct ? 'ok' : 'no'); feedback.hidden = false;
    if (kind === 'rush') {
      if (res.correct) score++; else { misses++; [...pipsEl.children].forEach((p, i) => p.classList.toggle('on', i < misses)); pipsEl.setAttribute('aria-label', `${misses} of ${RUSH_MISSES} mistakes used`); }
      scoreEl.textContent = `You, ${score} solved`;
      if (r.ended || misses >= RUSH_MISSES) { advTimer = setTimeout(finish, 1100); return; }
      advTimer = setTimeout(() => { handle && handle.skipDemo && handle.skipDemo(); core_next(); }, res.correct ? 450 : 1500);
      return;
    }
    nextBtn.disabled = false;
    nextBtn.textContent = r.ended ? 'Finish' : 'Next puzzle';
    const canReplay = !!(handle && handle.canReplay && handle.canReplay());
    drawHintBtn(canReplay); hintBtn.hidden = !canReplay;
    if (!app.prefs().calm || !res.correct) { try { nextBtn.focus({ preventScroll: true }); } catch (e) { /* */ } }
    if (kind === 'learning' && !fatigueDismissed && session.index + 1 >= 20) {
      let tired = false; try { tired = session.fatigue(); } catch (e) { /* */ }
      if (tired && !noteHost.firstChild) {
        noteHost.append(h('div', { class: 'fatigue' }, h('span', null, 'Your last 10 are running below your earlier pace. This could be a good place to stop. Keep going if you like.'),
          h('button', { class: 'btn small', onClick: () => { fatigueDismissed = true; clear(noteHost); } }, 'Dismiss')));
      }
    }
    if (res.correct && app.prefs().fastMode) { advTimer = setTimeout(onNext, 250); }
  }

  // After a missed tactic/mate: the pattern's tip and a link to its lesson (nothing extra in Rush; link only in fast mode).
  function addMissTeaching(drill) {
    if (drill.type !== 'tactic' && drill.type !== 'mate') return;
    const mo = app.motifForTags(game, drill.tags);
    if (!mo) return;
    if (mo.missTip && !app.prefs().fastMode) fbText.append(h('p', { class: 'misstip' }, mo.missTip));
    fbText.append(h('button', { class: 'linkbtn', onClick: () => {
      cleanup();
      app.openMotif(mo.id, { backTo: 'session', resumeKind: kind === 'placement' ? 'placement' : null });
    } }, lessonLinkLabel(mo.title)));
  }

  function core_next() {
    if (finished) return;
    const n = session.next();
    if (!n || session.done) return (kind === 'learning' && meta.openEnded) ? rollover() : finish();
    showDrill();
  }
  function onNext() {
    if (!answered || finished) return;
    clearTimeout(advTimer);
    if (handle && handle.skipDemo) { try { handle.skipDemo(); } catch (e) { /* */ } }
    const results = (session.results || []).filter(x => !x.retry);
    const n = results.length;
    if (kind === 'learning' && !outcomeEnded && n > 0 && n % 20 === 0 && lastCp !== n) {
      lastCp = n;
      const ok = results.filter(x => x.correct).length;
      app.dialog((box, close) => {
        box.append(h('h2', null, `Checkpoint: ${n} items`), h('p', null, `${Math.round(100 * ok / n)}% correct so far (${ok} of ${n}).`),
          h('div', { class: 'row' }, h('button', { class: 'btn', onClick: () => { close(); finish(); } }, 'Finish session'), h('button', { class: 'btn primary', onClick: () => { close(); core_next(); } }, 'Keep going')));
      }, { modal: true });
      return;
    }
    core_next();
  }
  function doHint() { if (handle && handle.hint && !answered) handle.hint(); }
  function doReplay() { if (handle && handle.replay && answered) handle.replay(); }

  function finish() {
    if (finished) return;
    finished = true; clearTimeout(advTimer); clearInterval(rushTimer);
    if (handle) { try { handle.destroy && handle.destroy(); } catch (e) { /* */ } handle = null; }
    let summaryRaw = null;
    try { summaryRaw = session.end(); } catch (e) { console.error(e); }
    writeMeta(null);
    app.session = null;
    app.go('summary', { session, summaryRaw, meta, kind, gameId: game.id, rushScore: score, moduleId: session.moduleId || params.moduleId || meta.moduleId || null, tag: params.tag || meta.tag || null, concept: params.concept || meta.concept || null });
  }

  // Open-ended learning: when a batch of 100 runs out, log it and continue with a fresh batch (same module).
  function rollover() {
    if (finished) return;
    finished = true; clearTimeout(advTimer);
    if (handle) { try { handle.destroy && handle.destroy(); } catch (e) { /* */ } handle = null; }
    const served = (session.results || []).filter(x => !x.retry).length;
    try { session.end(); } catch (e) { console.error(e); }
    writeMeta(null); app.session = null;
    app.toast('Next batch loaded');
    app.go('session', { kind: 'learning', moduleId: meta.moduleId || params.moduleId || null, length: 100, openEnded: true, carried: (meta.carried || 0) + served });
  }

  function startRush() {
    rushStart = Date.now();
    rushTimer = setInterval(() => {
      const left = RUSH_MS - (Date.now() - rushStart);
      clockEl.textContent = fmtDuration(Math.max(0, left));
      clockEl.classList.toggle('low', left < 15000);
      timeBar.style.width = Math.max(0, Math.min(100, (left / RUSH_MS) * 100)) + '%';
      if (left <= 0) { clearTimeout(advTimer); finish(); }
    }, 200);
  }

  function leaveDialog() {
    app.dialog((box, close) => {
      const rush = kind === 'rush';
      box.append(h('h2', null, rush ? 'End this run?' : 'Leave session?'),
        h('p', { class: 'muted' }, rush ? 'Your score so far counts.' : 'Progress is saved after every item. You can pick this up from Home.'),
        h('div', { class: 'row' },
          h('button', { class: 'btn primary', onClick: close }, 'Keep going'),
          rush ? h('button', { class: 'btn', onClick: () => { close(); finish(); } }, 'End run')
            : [h('button', { class: 'btn', onClick: () => { close(); cleanup(); app.go('home'); } }, 'Pause'),
              h('button', { class: 'btn', onClick: () => { close(); finish(); } }, 'End and see summary')]));
    });
  }

  // keyboard
  const onKey = e => {
    if (document.querySelector('.overlay')) return;
    const t = e.target; if (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)) return;
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    const k = e.key;
    if (k === 'h' || k === 'H') doHint();
    else if (k === 'f' || k === 'F') handle && handle.flip && handle.flip();
    else if (k === 'n' || k === 'N' || (k === 'Enter' && !(t && t.tagName === 'BUTTON'))) { if (kind !== 'rush') onNext(); }
    else if (k === 'Escape') leaveDialog();
    else if (/^[1-5]$/.test(k)) {
      const btns = [...boardHost.querySelectorAll('button')].filter(b => !b.disabled && b.offsetParent !== null);
      const b = btns[Number(k) - 1]; if (b) { e.preventDefault(); b.click(); }
    }
  };
  document.addEventListener('keydown', onKey);

  function cleanup() {
    document.removeEventListener('keydown', onKey);
    clearInterval(nudgeTimer); clearInterval(rushTimer); clearTimeout(advTimer);
    if (handle) { try { handle.destroy && handle.destroy(); } catch (e) { /* */ } handle = null; }
    if (!finished && kind === 'rush') {
      // leaving a rush any other way (nav bar, Back) ends it: log the session and the high score
      finished = true;
      try { const sm = session.end(); if (sm && sm.served) app.toast(`Rush ended. Score ${sm.rushScore != null ? sm.rushScore : sm.correct}.`, 3500); } catch (e) { console.error(e); }
    }
    app.session = null;
  }

  showDrill();
  return cleanup;
}
