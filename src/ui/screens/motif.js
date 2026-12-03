import { h, clear, paragraphs, pct01 } from '../util.js';
import { icon } from '../icons.js';
import { tagAccuracyText, routineBlock } from './motifutil.js';

const COACH_SYSTEM = title => [
  `You are a patient chess teacher giving a spoken lesson on "${title}" to Chris, an adult who is relearning chess, at roughly club level.`,
  'Ground everything in the lesson text and worked examples supplied in the context below; do not add chess claims that are not supported by them.',
  'Ask him short questions, one at a time, and check his answers. Be direct and plain; no cheerleading.',
  'Keep each turn under 120 words so it can be read aloud. Use plain sentences, no tables, no long move lists.',
  'Never invent positions or lines. Before you state any line or say a move is legal, check it with the play_line and legal_moves tools. If a tool says a move is illegal, say so and correct yourself.',
  'Do not reveal the solution of the current example until he has tried it or asks for it.',
].join('\n');

// A motif lesson: body, how to spot it, the routine, worked examples (try it / show me), practice, and a voice coach.
export function motifScreen(app, params, host) {
  const game = app.game();
  const mo = game && app.motifById(game, params.motifId);
  const wrap = h('div', { class: 'lesson motif stack-gap' });
  host.appendChild(wrap);
  const goBack = () => (params.backTo === 'session' ? app.resume(params.resumeKind || null) : params.from === 'train' ? app.go('train') : app.go('lesson', { moduleId: params.moduleId || (mo && mo.moduleId), from: params.from || 'home' }));
  wrap.append(h('div', { class: 'homebar', style: { justifyContent: 'flex-start', gap: '10px' } },
    h('button', { class: 'iconbtn', 'aria-label': 'Back', onClick: goBack }, '←'),
    h('h2', null, mo ? mo.title : 'Lesson')));
  if (!mo) { wrap.append(h('p', null, 'Lesson not found.')); return; }
  const gs = app.store.gameState(game.id);
  const module = app.module(game, mo.moduleId);
  let dead = false, exHandle = null, coach = null, exIdx = 0, exState = { mode: 'look', step: 0, solved: false };
  const handles = [];

  if (params.backTo === 'session') {
    wrap.append(h('button', { class: 'btn primary block', onClick: goBack }, 'Back to your session'));
  }

  // overview
  const acc = tagAccuracyText(app, gs, mo.id);
  wrap.append(h('div', { class: 'card' },
    h('div', { class: 'eyebrow' }, module ? module.title : 'Pattern'),
    h('h1', { style: { marginBottom: '6px' } }, mo.title),
    mo.summary ? h('p', { class: 'muted' }, mo.summary) : null,
    h('p', { class: 'accline' }, acc ? `Your accuracy on this pattern: ${acc}` : 'You have not tried this pattern in a session yet.')));

  wrap.append(h('div', { class: 'card' }, paragraphs(mo.body).map(p => h('p', null, p))));

  if (mo.spot.length) {
    wrap.append(h('div', { class: 'card' }, h('h3', { style: { marginBottom: '8px' } }, 'How to spot it'),
      h('ul', { class: 'spotlist' }, mo.spot.map(t => h('li', null, t)))));
  }

  const data = app.motifData(game);
  const rb = data && routineBlock(data.routine);
  if (rb) {
    wrap.append(h('details', { class: 'card routine' }, h('summary', null, (data.routine.title) || 'The search routine'), rb));
  }

  // worked examples
  if (mo.examples.length) {
    const exTitle = h('h3', null, '');
    const exHost = h('div', { class: 'lessonboard motifboard' });
    const prev = h('button', { class: 'btn small', onClick: () => showEx(exIdx - 1) }, '◀ Previous example');
    const next = h('button', { class: 'btn small', onClick: () => showEx(exIdx + 1) }, 'Next example ▶');
    const nav = mo.examples.length > 1 ? h('div', { class: 'exnav' }, prev, next) : null;
    wrap.append(h('div', { class: 'card', id: 'motif-examples' }, h('div', { class: 'eyebrow' }, 'Worked examples'), exTitle, exHost, nav));
    const ready = !app.needsLibs(game) || app.libs.status === 'ok';
    const showEx = i => {
      exIdx = Math.max(0, Math.min(mo.examples.length - 1, i));
      if (exHandle) { try { exHandle.destroy(); } catch (e) { /* */ } exHandle = null; }
      clear(exHost);
      exState = { mode: 'look', step: 0, solved: false };
      exTitle.textContent = `Example ${exIdx + 1} of ${mo.examples.length}`;
      prev.disabled = exIdx === 0; next.disabled = exIdx === mo.examples.length - 1;
      if (!ready) { exHost.append(app.libs.status === 'error' ? app.libError() : h('p', { class: 'muted' }, 'Loading chess libraries…')); return; }
      try {
        exHandle = game.renderMotifExample(mo.examples[exIdx], exHost, Object.assign(app.ctx('lesson'), { onState: s => { exState = s; } }));
      } catch (e) { console.error(e); exHost.append(h('p', { class: 'muted' }, 'This example could not be drawn.')); }
    };
    showEx(0);
  }

  wrap.append(h('div', { class: 'actions' },
    h('button', { class: 'btn primary big block', onClick: () => (game.conceptById && game.conceptById(mo.id) ? app.startConcept(mo.id, { kind: (params.then && params.then.kind) || 'quick', moduleId: mo.moduleId, length: 10 }) : app.startQuick(mo.moduleId, { tag: mo.id, length: 10 })) }, 'Practice this pattern (10 puzzles)')));

  // voice / text coach
  const coachHost = h('div', { class: 'coachwrap' });
  wrap.append(coachHost);
  const context = () => {
    const L = [];
    L.push(`Lesson: ${mo.title} (pattern tag "${mo.id}")`, `Summary: ${mo.summary || ''}`, '', 'Lesson text:', paragraphs(mo.body).join('\n\n'));
    if (mo.spot.length) L.push('', 'How to spot it:', ...mo.spot.map(t => '- ' + t));
    if (data && data.routine && data.routine.steps) L.push('', 'The search routine:', ...data.routine.steps.map((s, i) => `${i + 1}. ${s.name}: ${s.text}`));
    const ex = mo.examples[exIdx];
    if (ex) {
      const d = game.describeMotifExample ? game.describeMotifExample(ex) : null;
      L.push('', `Current worked example (${exIdx + 1} of ${mo.examples.length}); on screen he is in "${exState.mode}" mode${exState.mode === 'show' ? ` at step ${exState.step}` : ''}${exState.solved ? ' and has solved it' : ''}.`);
      if (d) {
        L.push(`Position on the board (after the opponent's setup move ${d.setupSan}), FEN: ${d.startFen}`, `${d.solver === 'white' ? 'White' : 'Black'} to move. Solution (SAN): ${d.line}`);
      } else L.push(`Starting FEN: ${ex.fen}`, `Moves (UCI, the first is the opponent's setup move): ${ex.moves.join(' ')}`);
      if (ex.lookFirst) L.push(`What to look at first: ${ex.lookFirst}`);
      if (Array.isArray(ex.steps) && ex.steps.length) L.push('Explanation steps:', ...ex.steps.map(s => `- ply ${s.ply}: ${s.text}`));
    }
    const a = tagAccuracyText(app, gs, mo.id);
    L.push('', a ? `His accuracy on this pattern so far: ${a}.` : 'He has not practised this pattern yet.');
    return L.join('\n');
  };
  import('../coach.js').then(mod => {
    if (dead) return;
    if (!mod || typeof mod.createCoachPanel !== 'function') { coachHost.remove(); return; }
    let tools = [];
    try { tools = game.coachTools ? game.coachTools() : []; } catch (e) { tools = []; }
    coach = mod.createCoachPanel(coachHost, {
      title: 'Lesson coach', system: () => COACH_SYSTEM(mo.title), context, tools,
      starters: ['Teach me this lesson out loud', 'Quiz me on this pattern', 'What should I look for first?'],
      speakReplies: true,
    });
  }).catch(e => { console.warn('Coach panel unavailable', e); coachHost.remove(); });

  return () => {
    dead = true;
    if (exHandle) { try { exHandle.destroy(); } catch (e) { /* */ } }
    if (coach && coach.destroy) { try { coach.destroy(); } catch (e) { /* */ } }
    handles.forEach(x => { try { x.destroy(); } catch (e) { /* */ } });
  };
}
