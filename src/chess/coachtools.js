// Page tools the coach can call (sample() tools). Every answer comes from chess.js or the engine, never from the model's memory.
import { pvToSan, formatScore, winPct } from './analysis.js';

const MAX_MOVETIME = 1500;
const MAX_LEGAL = 60;

function load(Chess, fen) {
  try { return { g: new Chess(String(fen || '')) }; } catch (e) { return { error: 'That FEN is not a legal position: ' + (e && e.message ? e.message : 'invalid') }; }
}
function sideName(c) { return c === 'w' ? 'White' : 'Black'; }

export function makeCoachTools({ Chess, getEngine }) {
  return [
    {
      name: 'engine_analyse',
      description: 'Run the Stockfish engine on a position. Returns the best move in SAN, the evaluation (White\'s point of view, in pawns; M3 = White mates in 3), and the best line in SAN. Use it to check any claim about what is best or what a position is worth.',
      inputSchema: { type: 'object', properties: { fen: { type: 'string', description: 'Position as FEN' }, movetime: { type: 'integer', description: 'Milliseconds to think, default 600, max 1500' } }, required: ['fen'] },
      async execute({ fen, movetime } = {}) {
        const { g, error } = load(Chess, fen);
        if (error) return { error };
        const stm = g.turn();
        if (g.isGameOver()) return { fen: g.fen(), side_to_move: sideName(stm), game_over: g.isCheckmate() ? 'checkmate (' + sideName(stm) + ' is mated)' : 'draw', best_move: null };
        const mt = Math.max(100, Math.min(MAX_MOVETIME, Number(movetime) || 600));
        let r;
        try { const e = getEngine(); if (!(await e.ready())) return { error: 'The engine is not available here.' }; r = await e.analyse(g.fen(), { movetime: mt, depth: 18 }); }
        catch (e) { return { error: 'The engine did not answer: ' + (e && e.message ? e.message : 'failed') }; }
        const line = pvToSan(Chess, g.fen(), r.pv, 10);
        return {
          fen: g.fen(), side_to_move: sideName(stm), best_move_san: line.san[0] || null, eval_white_view: formatScore(r.score),
          win_chance_for_side_to_move_pct: winPct(r.score, stm), best_line_san: line.san, depth: r.depth,
        };
      },
    },
    {
      name: 'play_line',
      description: 'Play a sequence of moves (SAN like "Nf3" or UCI like "g1f3") from a position and report what happens: whether every move is legal, the resulting FEN, which moves give check or mate, and which capture. Use it to verify a variation before describing it.',
      inputSchema: { type: 'object', properties: { fen: { type: 'string' }, moves: { type: 'array', items: { type: 'string' }, description: 'Moves in order' } }, required: ['fen', 'moves'] },
      async execute({ fen, moves } = {}) {
        const { g, error } = load(Chess, fen);
        if (error) return { error };
        if (!Array.isArray(moves) || !moves.length) return { error: 'Give at least one move.' };
        const steps = [];
        for (let i = 0; i < Math.min(moves.length, 40); i++) {
          const raw = String(moves[i]).trim();
          let m = null;
          try {
            m = /^[a-h][1-8][a-h][1-8][qrbn]?$/i.test(raw) ? g.move({ from: raw.slice(0, 2).toLowerCase(), to: raw.slice(2, 4).toLowerCase(), promotion: raw[4] ? raw[4].toLowerCase() : undefined }) : g.move(raw);
          } catch (e) { m = null; }
          if (!m) {
            const legal = g.moves();
            return { legal: false, failed_at_index: i, failed_move: raw, played_so_far: steps.map(s => s.san), fen_before_failure: g.fen(), legal_moves_there: legal.slice(0, MAX_LEGAL) };
          }
          steps.push({ san: m.san, by: sideName(m.color), capture: m.captured ? { piece: m.captured } : null, check: g.isCheck() && !g.isCheckmate(), checkmate: g.isCheckmate() });
        }
        return {
          legal: true, moves_played: steps.map(s => s.san), steps, final_fen: g.fen(), side_to_move: sideName(g.turn()),
          checks: steps.filter(s => s.check).map(s => s.san), captures: steps.filter(s => s.capture).map(s => s.san),
          result: g.isCheckmate() ? 'checkmate' : g.isStalemate() ? 'stalemate' : g.isDraw() ? 'draw' : null,
        };
      },
    },
    {
      name: 'legal_moves',
      description: 'List the legal moves (SAN) in a position.',
      inputSchema: { type: 'object', properties: { fen: { type: 'string' } }, required: ['fen'] },
      async execute({ fen } = {}) {
        const { g, error } = load(Chess, fen);
        if (error) return { error };
        const all = g.moves();
        return { side_to_move: sideName(g.turn()), count: all.length, moves: all.slice(0, MAX_LEGAL), truncated: all.length > MAX_LEGAL, in_check: g.isCheck() };
      },
    },
  ];
}
