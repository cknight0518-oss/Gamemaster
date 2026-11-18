import { h, pct01 } from '../util.js';

/** "70% (7 of 10 recent)" for a tag, or null when it has not been tried. */
export function tagAccuracyText(app, gs, tag) {
  let t = null;
  try { t = app.core.tagAccuracy(gs.attempts || [])[tag]; } catch (e) { t = null; }
  if (!t || !t.n) return null;
  return `${pct01(t.acc)}% (${t.correct} of ${t.n} recent)`;
}

export function routineBlock(routine) {
  if (!routine || !Array.isArray(routine.steps) || !routine.steps.length) return null;
  return h('ol', { class: 'routine-steps' }, routine.steps.map(s => h('li', null, h('b', null, s.name), s.name ? ' ' : '', s.text)));
}

/** "Review the pin lesson" from a lesson title like "The pin" (drops a leading "The ", lowercases a plain first word). */
export function lessonLinkLabel(title) {
  let t = String(title || '').trim().replace(/^the\s+/i, '');
  if (t.length > 1 && /^[A-Z][a-z]/.test(t)) t = t.charAt(0).toLowerCase() + t.slice(1);
  return `Review the ${t} lesson`;
}
