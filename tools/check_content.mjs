// Validates every bundled position/line with chess.js (puzzles, endgames, intent, openings, repertoire, lesson examples)
import { Chess } from 'chess.js';
import fs from 'fs';
import { validateLessonLine } from '../src/chess/openingpages.js';
const C = p => JSON.parse(fs.readFileSync(new URL('../content/'+p, import.meta.url)));
const uciMove = (g,u)=>g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]});
let bad=[], n=0, altMate=0, mateThemes=0;
for (const p of C('gamemaster_puzzles.json').puzzles){ n++;
  try{ const g=new Chess(p.fen);
    p.moves.forEach((u,i)=>{ if(i%2===1){ for(const m of g.moves({verbose:true})){ if(m.lan!==u){ const h=new Chess(g.fen()); h.move(m.lan); if(h.isCheckmate()){altMate++;break;} } } } uciMove(g,u); });
    if(p.sel.some(t=>/^mate|Mate$/.test(t))){ mateThemes++; if(!g.isCheckmate()) bad.push(['nomate',p.id]); }
  }catch(e){ bad.push(['puzzle',p.id,e.message]); } }
console.log('puzzles',n,'mate-theme',mateThemes,'alt-mate solver moves',altMate);
for (const e of C('endgames.json').items){ try{ const g=new Chess(e.fen);
  for(const u of [...e.accepted,...e.plausible]){ const h=new Chess(e.fen); uciMove(h,u); }
  e.line.forEach(s=>g.move(s)); }catch(x){ bad.push(['endgame',e.id,x.message]); } }
for (const q of C('intent_questions.json')){ try{ const g=new Chess(); q.moves.forEach(s=>g.move(s)); if(q.choices.length!==4||!(q.answer>=0&&q.answer<4)) bad.push(['intent-shape',q.id]); }catch(x){ bad.push(['intent',q.id,x.message]); } }
for (const o of C('openings_table.json')){ try{ const g=new Chess(); g.loadPgn(o.pgn); }catch(x){ bad.push(['opening',o.family,x.message]); } }
for (const l of C('repertoire.json').lines){ try{ const g=new Chess(); l.moves.forEach(s=>g.move(s)); }catch(x){ bad.push(['rep',l.id,x.message]); } }
for (const c of C('lesson_cards.json')){ try{ const g=new Chess(c.example.fen); c.example.solution.forEach(m=> c.example.notation==='uci'?uciMove(g,m):g.move(m)); }catch(x){ bad.push(['card',c.module,x.message]); } }
// opening lessons (version 2): every lesson line exists in the repertoire and its notes, chapters and deviations fit it
const repById = new Map(C('repertoire.json').lines.map(l => [l.id, l]));
const lessons = C('opening_lessons.json');
if (lessons.version !== 2) bad.push(['lesson', 'version', 'opening_lessons.json is not version 2']);
for (const [gid, o] of Object.entries(lessons.openings || {})) for (const [lid, ll] of Object.entries(o.lines || {})) {
  const rl = repById.get(lid);
  if (!rl) { bad.push(['lesson', gid + '/' + lid, 'no such repertoire line']); continue; }
  for (const m of validateLessonLine(Chess, rl.moves, ll, rl.side)) bad.push(['lesson', gid + '/' + lid, m]);
}
console.log('problems',bad.length, JSON.stringify(bad.slice(0,20)));
