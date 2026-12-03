// Opening practice: following a repertoire line move by move. Pure (no DOM, no engine); play.js and the practice
// screen use it.
//   lines: [{id, moves:[san]}]   the lines of one opening group; the game follows one at a time

/** The group line with the fewest practice attempts (mode 'practice'); ties are broken at random. rng() is in [0,1). */
export function pickLine(group, attempts, rng = Math.random) {
  const ids = (group && group.lineIds) || [];
  if (!ids.length) return null;
  const n = new Map(ids.map(id => [id, 0]));
  for (const a of attempts || []) if (a && a.mode === 'practice' && n.has(a.drillId)) n.set(a.drillId, n.get(a.drillId) + 1);
  const least = Math.min(...n.values());
  const tied = ids.filter(id => n.get(id) === least);
  return tied[Math.min(tied.length - 1, Math.floor(rng() * tied.length))];
}

const starts = (moves, sans) => sans.length <= moves.length && sans.every((s, i) => moves[i] === s);

/**
 * Where the game stands against the book. `current` is kept while it still agrees with `sans`; otherwise another
 * line that agrees takes over. next / expected: the line's move at this point (the computer's book move, or the move
 * the user should play); null when the line has ended. inBook is false when no line continues with `sans`.
 */
export function bookStep(lines, current, sans) {
  const ok = (lines || []).filter(l => starts(l.moves, sans));
  if (!ok.length) return { inBook: false, current: null, next: null, expected: null };
  const line = ok.find(l => l.id === current) || ok[0];
  const san = sans.length < line.moves.length ? line.moves[sans.length] : null;
  return { inBook: true, current: line.id, next: san, expected: san };
}

/**
 * The book phase of one game. Resolves exactly once: when a line is completed, or at the first move the user makes
 * off the book (even if they take it back). After that, afterMove returns a null event.
 *   const t = createBook(lines, startLineId)
 *   t.computerMove(sans) -> san | null     the book move for the computer, while in book
 *   t.afterMove(sans, byUser) -> {status:'in'|'complete'|'off', event, bookSan}   sans includes the move just played
 *   t.rewind(sans)                          after a take-back: back in book if the shorter game agrees with a line
 *   t.stop()                                the user chose to play on past the book
 */
export function createBook(lines, current) {
  let cur = current || (lines[0] && lines[0].id) || null;
  let active = lines.length > 0;
  let resolved = false;
  const lineOf = id => lines.find(l => l.id === id);
  const resolve = event => { if (resolved) return null; resolved = true; return event; };
  return {
    get active() { return active; },
    get resolved() { return resolved; },
    get current() { return cur; },
    computerMove(sans) {
      if (!active) return null;
      const st = bookStep(lines, cur, sans);
      if (!st.inBook) { active = false; return null; }
      cur = st.current;
      return st.next;
    },
    afterMove(sans, byUser) {
      if (!active) return { status: 'off', event: null, bookSan: null };
      const before = bookStep(lines, cur, sans.slice(0, -1));
      const st = bookStep(lines, cur, sans);
      if (!st.inBook) {
        active = false;
        const lineId = before.current || cur;
        const line = lineOf(lineId);
        const event = byUser && before.expected ? resolve({ type: 'deviate', lineId, depth: sans.length - 1, len: line ? line.moves.length : 0, bookSan: before.expected }) : null;
        return { status: 'off', event, bookSan: before.expected };
      }
      cur = st.current;
      if (st.next === null) {
        active = false;
        const line = lineOf(cur);
        return { status: 'complete', event: resolve({ type: 'complete', lineId: cur, depth: sans.length, len: line.moves.length, bookSan: null }), bookSan: null };
      }
      return { status: 'in', event: null, bookSan: null };
    },
    rewind(sans) {
      const st = bookStep(lines, cur, sans);
      active = st.inBook && st.next !== null;
      if (st.inBook) cur = st.current;
    },
    stop() { active = false; },
  };
}

/** The attempt record for a resolved book phase (stored in the game's attempts log, never through a session). */
export function practiceAttempt(event, group, side, id, at) {
  return {
    id, drillId: event.lineId, moduleId: 'practice', tags: [], correct: event.type === 'complete', timeMs: 0, at, mode: 'practice',
    stat: { group: group.id, len: event.len, depth: event.depth, side },
  };
}
