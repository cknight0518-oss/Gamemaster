// Readable move references for Review a game: which side the user played, and the coach's "14...Nxe5" turned into
// "your move 14, ♘xe5". Pure functions (no DOM), so they can be unit-tested.
import { figurine } from './figurine.js';

const isCpu = name => /^Computer \(/.test(String(name || ''));
const same = (a, b) => !!a && !!b && String(a).trim().toLowerCase() === String(b).trim().toLowerCase();

/**
 * The side the user played in a loaded game: 'w', 'b' or null when it cannot tell.
 * A game from Play the computer names one side "Computer (rating)"; otherwise the user's profile name is matched.
 */
export function userSide(headers, playerName) {
  const w = headers && headers.White, b = headers && headers.Black;
  if (isCpu(w) && !isCpu(b)) return 'b';
  if (isCpu(b) && !isCpu(w)) return 'w';
  if (playerName && same(b, playerName) && !same(w, playerName)) return 'b';
  if (playerName && same(w, playerName) && !same(b, playerName)) return 'w';
  return null;
}

// "14. Nf3", "14...Nxe5", "14… Nxe5", "14 ... O-O": a move number, then a SAN move
const SAN = '(?:O-O(?:-O)?|[KQRBN][a-h]?[1-8]?x?[a-h][1-8]|[a-h](?:x[a-h])?[1-8](?:=?[QRBN])?)[+#]?[!?]{0,2}';
const REF = new RegExp('\\b(\\d{1,3})\\s?(\\.{3}|…|\\.)\\s?(' + SAN + ')(?![\\w-])', 'g');

const clean = san => String(san).replace(/[!?]+$/, '');
const bare = san => clean(san).replace(/[+#]$/, '');

/** "Black's" / "your" / "the computer's" for the side that moved. */
function owner(color, side, headers) {
  if (side) {
    if (color === side) return 'your';
    if (isCpu(headers && headers[color === 'w' ? 'White' : 'Black'])) return 'the computer’s';
  }
  return color === 'w' ? 'White’s' : 'Black’s';
}

/**
 * Split coach text into plain strings and move references:
 * [ 'text', {ref: true, label: 'your move 14, ♘xe5', ply: 27 | null, raw: '14...Nxe5'}, ... ].
 * `moves` are the game's moves ({moveNumber, color, san}); a reference that matches one gets its ply (1-based) so the
 * board can jump there; a move from a side line keeps ply null.
 */
export function splitMoveRefs(text, { moves = [], side = null, headers = {} } = {}) {
  const s = String(text == null ? '' : text);
  const out = [];
  let at = 0;
  REF.lastIndex = 0;
  let m;
  while ((m = REF.exec(s))) {
    const n = parseInt(m[1], 10);
    const color = m[2] === '.' ? 'w' : 'b';
    const san = clean(m[3]);
    const i = moves.findIndex(x => x.moveNumber === n && x.color === color && bare(x.san) === bare(san));
    // "Black's 14...Nxe5" would read "Black's Black's move 14": drop the owner word already in the text
    let before = s.slice(at, m.index);
    before = before.replace(/(?:^|\s)(?:white|black|your|the computer)['’]?s?\s+$/i, w => (/^\s/.test(w) ? ' ' : ''));
    if (before) out.push(before);
    out.push({ ref: true, raw: m[0], ply: i >= 0 ? i + 1 : null, label: owner(color, side, headers) + ' move ' + n + ', ' + figurine(san) });
    at = m.index + m[0].length;
  }
  if (at < s.length) out.push(s.slice(at));
  return out;
}

/** The same text with each reference spelled out, for reading aloud or copying. */
export function readableMoveRefs(text, opts) {
  return splitMoveRefs(text, opts).map(p => (typeof p === 'string' ? p : p.label)).join('');
}
