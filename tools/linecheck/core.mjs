// Line check, pure part: replay a line, turn engine evaluations into per-move losses, read explorer counts,
// and decide a verdict per move and per line. No network, no engine, no files: tested in tests/chess/linecheck.test.mjs.
import { Chess } from 'chess.js';

export const LIMITS = {
  failCp: 150,      // one of YOUR moves that loses this many centipawns or more fails the line
  warnCp: 70,       // any move losing this much is flagged (about two-thirds of a pawn)
  minGames: 50,     // a position with fewer master games than this is "past master practice": no popularity verdict
  rareShare: 0.05,  // one of YOUR moves under 5% of the games in a well-played position is "rare"
  oppRareShare: 0.01, // opponent moves only under 1%: a line often exists to meet an uncommon defense (Alekhine 1.6%)
};
export const MATE = 10000;

/** FEN without the move counters: the key for caches and the explorer. */
export const fenKey = fen => fen.split(' ').slice(0, 4).join(' ');

/** Replay SAN moves from the start (or `startFen`). Returns { plies, illegalAt, error }.
 *  plies[i] = { fenBefore, san, uci, mover:'w'|'b' }; plies.length+1 positions exist (the last is plies' final fenAfter). */
export function replay(moves, startFen) {
  const g = startFen ? new Chess(startFen) : new Chess();
  const plies = [];
  for (let i = 0; i < moves.length; i++) {
    const fenBefore = g.fen();
    let m;
    try { m = g.move(moves[i]); } catch (e) { m = null; }
    if (!m) return { plies, illegalAt: i, error: `move ${i + 1} (${moves[i]}) is not legal here`, finalFen: fenBefore };
    plies.push({ fenBefore, san: m.san, uci: m.from + m.to + (m.promotion || ''), mover: m.color, fenAfter: g.fen() });
  }
  return { plies, illegalAt: -1, error: null, finalFen: g.fen() };
}

/** A UCI "score cp N" / "score mate N" (side to move) as centipawns; mate in N is MATE - N, mated is -(MATE - N). */
export function scoreToCp(kind, value) {
  if (kind === 'cp') return value;
  if (value === 0) return -MATE; // side to move is mated
  return value > 0 ? MATE - value : -MATE - value;
}

/** evals[i] is position i's score for the side to move there (i = 0..n). The mover of ply i gets evals[i] at best and
 *  -evals[i+1] after the move, so the loss is evals[i] + evals[i+1], never below 0. Capped so mates don't swamp tables. */
export function moveLosses(evals) {
  const out = [];
  for (let i = 0; i + 1 < evals.length; i++) {
    const a = evals[i], b = evals[i + 1];
    out.push(a == null || b == null ? null : Math.min(Math.max(0, a + b), 2000));
  }
  return out;
}

/** Explorer data { white, draws, black, moves:[{uci,san,white,draws,black}] } and a played move: games, share, rank.
 *  Matched by SAN as well as UCI: Lichess writes castling king-takes-rook (e1h1), chess.js king-two-squares (e1g1). */
export function explorerFor(data, uci, san) {
  if (!data) return null;
  const n = m => (m.white || 0) + (m.draws || 0) + (m.black || 0);
  const total = n(data);
  const sorted = (data.moves || []).slice().sort((x, y) => n(y) - n(x));
  const idx = sorted.findIndex(m => m.uci === uci || (san && m.san === san));
  const games = idx < 0 ? 0 : n(sorted[idx]);
  return { total, games, share: total ? games / total : 0, rank: idx < 0 ? null : idx + 1, top: sorted[0] ? sorted[0].san || sorted[0].uci : null };
}

/** Flags for one move. `yours` says whether the learner plays it. Returns { level:'ok'|'warn'|'fail', notes:[] }. */
export function judgeMove({ loss, masters, club, yours }, lim = LIMITS) {
  const notes = [];
  let level = 'ok';
  const up = l => { if (l === 'fail' || (l === 'warn' && level === 'ok')) level = l; };
  if (loss != null && loss >= lim.warnCp) {
    const pawns = (loss / 100).toFixed(1);
    if (yours && loss >= lim.failCp) { up('fail'); notes.push(`engine: loses ${pawns} pawns`); }
    else { up('warn'); notes.push(yours ? `engine: loses ${pawns} pawns` : `engine: an opponent mistake (${pawns} pawns); the notes should say how to punish it`); }
  }
  for (const [name, ex] of [['masters', masters], ['club', club]]) {
    if (!ex || ex.total < lim.minGames) continue;
    if (ex.games === 0) { up('warn'); notes.push(`${name}: never played here (${ex.total} games; usual move ${ex.top})`); }
    else if (ex.share < (yours ? lim.rareShare : lim.oppRareShare)) { up('warn'); notes.push(`${name}: rare, ${(ex.share * 100).toFixed(1)}% of ${ex.total} games`); }
  }
  return { level, notes };
}

/** The number of leading plies inside master practice: the position before the move had at least minGames master games
 *  and the move is not rare there (the same 5% / 1% cutoffs as judgeMove, by whose move it is). */
export function bookDepth(rows, lim = LIMITS) {
  let d = 0;
  for (const r of rows) { if (r.masters && r.masters.total >= lim.minGames && r.masters.games > 0 && r.masters.share >= (r.yours === false ? lim.oppRareShare : lim.rareShare)) d++; else break; }
  return d;
}

/** The worst level in a line: an illegal move fails it. */
export function lineLevel(result) {
  if (result.error) return 'fail';
  const ls = result.rows.map(r => r.level);
  return ls.includes('fail') ? 'fail' : ls.includes('warn') ? 'warn' : 'ok';
}

const pct = ex => (!ex ? '' : ex.total === 0 ? '0' : `${ex.games} / ${ex.total}${ex.total >= LIMITS.minGames ? ` (${Math.round(ex.share * 100)}%)` : ''}`);
const moveNo = (i, mover) => mover === 'w' ? `${Math.floor(i / 2) + 1}.` : `${Math.floor(i / 2) + 1}...`;

/** Markdown for a set of checked lines. Deterministic: no dates, so reruns only change when results change. */
export function renderReport(results, { depth, clubOn } = {}) {
  const icon = { ok: 'ok', warn: 'check', fail: 'FAIL' };
  const out = ['# Opening line check', '',
    'Made by `node tools/check_lines.mjs`. Every move is replayed for legality, scored by Stockfish 19 (lite)' +
    ` at depth ${depth} (at most 5 s a position), and looked up in the Lichess masters database` + (clubOn ? ' and the Lichess club database (1600-2000, rapid and classical)' : '') + '.', '',
    `- FAIL: an illegal move, or one of your moves loses ${(LIMITS.failCp / 100).toFixed(1)} pawns or more.`,
    `- check: a move loses ${(LIMITS.warnCp / 100).toFixed(1)} pawns or more, or is never played or rare in a position with ${LIMITS.minGames}+ games (your moves under ${LIMITS.rareShare * 100}%, the opponent's under ${LIMITS.oppRareShare * 100}%).`,
    '- Book depth: how many moves stay inside master practice.', '',
    '| Line | Side | Result | Book depth | Moves |', '|---|---|---|---|---|'];
  for (const r of results) out.push(`| ${r.id} | ${r.side || ''} | ${icon[r.level]} | ${r.error ? '' : `${r.bookDepth} of ${r.rows.length}`} | ${r.moves.length} |`);
  for (const r of results) {
    out.push('', `## ${r.id}${r.title ? ': ' + r.title : ''} (${icon[r.level]})`, '');
    if (r.error) { out.push(`Illegal: ${r.error}.`); continue; }
    out.push(`| Move | By | Loss (cp) | Masters games${clubOn ? ' | Club games' : ''} | Notes |`, `|---|---|---|---|${clubOn ? '---|' : ''}---|`);
    r.rows.forEach((x, i) => out.push(`| ${moveNo(i, x.mover)} ${x.san} | ${x.yours ? 'you' : 'them'} | ${x.loss == null ? '' : x.loss} | ${pct(x.masters)}${clubOn ? ' | ' + pct(x.club) : ''} | ${x.notes.join('; ')} |`));
  }
  return out.join('\n') + '\n';
}

/**
 * Every deviation in the opening lessons (version 2) as a line to check: the main line up to the move before atPly, then
 * the deviation's moves. id = lineId + '/dev@' + atPly + '-' + its first move (two can share a ply).
 */
export function deviationLines(repLines, lessons) {
  const byId = new Map(repLines.map(l => [l.id, l]));
  const out = [];
  for (const o of Object.values((lessons && lessons.openings) || {})) {
    for (const [lineId, ll] of Object.entries(o.lines || {})) {
      const rl = byId.get(lineId);
      if (!rl) continue;
      for (const d of ll.deviations || []) {
        const num = Math.ceil(d.atPly / 2) + (d.atPly % 2 ? '.' : '...');
        out.push({ id: lineId + '/dev@' + d.atPly + '-' + d.moves[0], side: rl.side, moves: rl.moves.slice(0, d.atPly - 1).concat(d.moves), title: 'deviation ' + num + d.moves[0] });
      }
    }
  }
  return out;
}
