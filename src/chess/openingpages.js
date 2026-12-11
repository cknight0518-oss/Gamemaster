// Opening pages: pure logic for the Overview / line / Test pages (no DOM).
// Plies count from 1 (ply 1 = White's first move); ply 0 is the start position.

export function lessonFor(lessons, groupId) {
  const o = lessons?.openings?.[groupId] || {};
  return { overview: o.overview || {}, wikibooks: o.wikibooks || null, lines: o.lines || {} };
}

export function pagesFor(group) {
  const ids = group?.lineIds || [];
  if (!ids.length) return [{ kind: 'overview' }];
  return [{ kind: 'overview' }, ...ids.map((lineId, i) => ({ kind: 'line', lineId, n: i + 1 })), { kind: 'test' }];
}

export function pageKey(page) {
  return page.kind === 'line' ? page.lineId : page.kind;
}

export function pageIndex(pages, key) {
  if (typeof key === 'number') return Number.isInteger(key) && key >= 0 && key < pages.length ? key : 0;
  const i = pages.findIndex(p => pageKey(p) === key);
  return i < 0 ? 0 : i;
}

export function chapterAt(chapters, ply) {
  if (!Array.isArray(chapters) || !chapters.length) return null;
  const p = Math.max(1, ply);
  let index = chapters.findIndex(c => p >= c.fromPly && p <= c.toPly);
  if (index < 0) index = p < chapters[0].fromPly ? 0 : chapters.length - 1;
  return { index, count: chapters.length, chapter: chapters[index] };
}

export function noteAt(lessonLine, ply) {
  const n = lessonLine?.notes?.[String(ply)];
  return n ? n : null;
}

export function deviationsAt(lessonLine, ply) {
  return (lessonLine?.deviations || []).filter(d => d.atPly === ply);
}

export function deviationMoves(mainMoves, dev) {
  return mainMoves.slice(0, dev.atPly - 1).concat(dev.moves);
}

export function lineHeading(lessonLine, repLine) {
  if (lessonLine?.title) return lessonLine.title;
  if (repLine?.against) return 'Against ' + repLine.against;
  return 'Line ' + repLine?.id;
}

export function openingTitle(lesson, group) {
  return lesson?.overview?.title || group?.name || '';
}

export function isYourPly(ply, side) {
  return side === 'black' ? ply % 2 === 0 : ply % 2 === 1;
}

const bare = san => String(san).replace(/[+#]+$/, '');

export function validateLessonLine(Chess, moves, lessonLine, side = 'white') {
  const out = [];
  const n = moves.length;
  for (const k of Object.keys(lessonLine?.notes || {})) {
    const p = Number(k);
    if (!Number.isInteger(p) || p < 1 || p > n) out.push(`note for ply ${k}, but the line has ${n} plies`);
  }
  const ch = lessonLine?.chapters;
  if (ch !== undefined) {
    let ok = Array.isArray(ch) && ch.length > 0 && ch[0].fromPly === 1 && ch[ch.length - 1].toPly === n;
    if (ok) ch.forEach((c, i) => {
      if (c.toPly < c.fromPly || (i > 0 && c.fromPly !== ch[i - 1].toPly + 1)) ok = false;
    });
    if (!ok) out.push(`chapters must cover plies 1-${n} in order`);
    (Array.isArray(ch) ? ch : []).forEach((c, i) => {
      if (!c.title || !c.remember) out.push(`chapter ${i + 1} needs a title and a remember`);
    });
  }
  for (const d of lessonLine?.deviations || []) {
    const at = d.atPly;
    if (!Number.isInteger(at) || at < 1 || at > n) { out.push(`deviation at ply ${at} is outside the line`); continue; }
    if (isYourPly(at, side)) { out.push(`deviation at ply ${at} is not an opponent move`); continue; }
    if (!Array.isArray(d.moves) || !d.moves.length) { out.push(`deviation at ply ${at} has no moves`); continue; }
    if (bare(d.moves[0]) === bare(moves[at - 1])) { out.push(`deviation at ply ${at}: ${d.moves[0]} is the same as the line`); continue; }
    const g = new Chess();
    let legal = true;
    for (const m of moves.slice(0, at - 1)) { try { g.move(m); } catch { legal = false; break; } }
    if (!legal) { out.push(`deviation at ply ${at}: the main line is not legal before it`); continue; }
    for (const m of d.moves) {
      try { g.move(m); } catch { out.push(`deviation at ply ${at}: ${m} is not legal`); break; }
    }
  }
  return out;
}

// ---- The Test: every line once, in order, two tries a move. State is never mutated.

export function testStart(lines, side) {
  return {
    lines, side, li: 0, ply: 0, misses: 0, done: lines.length === 0,
    results: lines.map(l => ({ id: l.id, right: 0, total: 0 })),
  };
}

function endOfLine(s) {
  if (s.ply < s.lines[s.li].moves.length) return s;
  const li = s.li + 1;
  return li >= s.lines.length ? { ...s, done: true, misses: 0 } : { ...s, li, ply: 0, misses: 0 };
}

export function testAutoplay(state) {
  if (state.done) return { state, played: [] };
  const moves = state.lines[state.li].moves;
  const played = [];
  let ply = state.ply;
  while (ply < moves.length && !isYourPly(ply + 1, state.side)) { played.push(moves[ply]); ply++; }
  return { state: endOfLine({ ...state, ply }), played };
}

export function testAnswer(state, san) {
  if (state.done) throw new Error('the test is over');
  const expected = state.lines[state.li].moves[state.ply];
  const results = state.results.map(r => ({ ...r }));
  const res = results[state.li];
  if (bare(san) === bare(expected)) {
    res.total++; if (state.misses === 0) res.right++;
    return { state: endOfLine({ ...state, results, ply: state.ply + 1, misses: 0 }), outcome: 'right' };
  }
  if (state.misses + 1 >= 2) {
    res.total++;
    return { state: endOfLine({ ...state, results, ply: state.ply + 1, misses: 0 }), outcome: 'shown' };
  }
  return { state: { ...state, misses: state.misses + 1 }, outcome: 'retry' };
}

export function testSummary(state) {
  return state.results.map(r => ({ ...r }));
}
