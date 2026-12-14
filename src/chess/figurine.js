// Figurine notation for display: "Nf3" -> "♘f3". Outline figurines for both sides, as chess books print them.
// Pawn moves, castling and promotions are left as they are. Needs a font with the figurines: the UI's .fig class
// sets PT Serif with Noto Sans Symbols 2 as the fallback.
const FIG = { K: '♔', Q: '♕', R: '♖', B: '♗', N: '♘' };

/** One SAN move in figurines. */
export function figurine(san) {
  const s = san == null ? '' : String(san);
  return FIG[s.charAt(0)] && /^[KQRBN][a-h1-8x]/.test(s) ? FIG[s.charAt(0)] + s.slice(1) : s;
}

/** A space-separated line ("1. Ne7+ Kf8 2. Nxc6") in figurines; move numbers are kept. */
export function figurineLine(line) {
  return String(line == null ? '' : line).split(' ').map(t => (/^\d+\.(\.\.)?$/.test(t) ? t : figurine(t))).join(' ');
}
