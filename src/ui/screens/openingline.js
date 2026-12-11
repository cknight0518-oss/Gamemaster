// The opening line page: one repertoire line stepped move by move, with its chapter ("Remember"), a note per move and the
// opponent's deviations at the move where they happen. Design: docs/superpowers/specs/2026-12-11-opening-pages-design.md.
import { h } from '../util.js';
import { chapterAt, noteAt, deviationsAt, deviationMoves, lineHeading, isYourPly } from '../../chess/openingpages.js';

const STAR = ' *';

/** "1.e4" / "1...c5" for the move at ply p (1-based). */
export function moveNumber(p) { return Math.ceil(p / 2) + (p % 2 ? '.' : '...'); }

/** The repertoire line's moves and data ({id, side, moves, against}) or null. */
export function lineData(game, lineId) {
  const raw = game.repertoireLine(lineId);
  if (raw && Array.isArray(raw.moves)) return raw;
  const d = game.getDrill(lineId); const p = d && d.payload;
  return p && p.moves ? { id: lineId, moves: p.moves, against: p.against } : null;
}

/**
 * Draws the line page into host. opts: {n, count, onNext, nextLabel}. Returns cleanup().
 */
export function renderLinePage(app, game, group, lesson, lineId, host, opts = {}) {
  const rep = lineData(game, lineId);
  const ll = (lesson.lines && lesson.lines[lineId]) || {};
  const claude = ll.by === 'claude';
  const side = group.side;
  const main = rep ? rep.moves : [];
  let ply = 0, dev = null;
  let stepper = null;

  const root = h('div', { class: 'op-line' });
  host.append(root);
  const head = h('div', { class: 'op-head' },
    h('div', { class: 'eyebrow' }, `Line ${opts.n || 1} of ${opts.count || 1} · as ${side === 'white' ? 'White' : 'Black'}`),
    h('h3', null, lineHeading(ll, rep || { id: lineId })));
  const chapterBox = h('div', { class: 'op-chapwrap' });
  const boardHost = h('div', { class: 'op-board lessonboard' });
  const back = h('button', { type: 'button', class: 'btn op-step', 'aria-label': 'Previous move' }, '◀');
  const fwd = h('button', { type: 'button', class: 'btn op-step', 'aria-label': 'Next move' }, '▶');
  const where = h('span', { class: 'op-where', 'aria-live': 'polite' });
  const nav = h('div', { class: 'op-nav' }, back, where, fwd);
  const boardCol = h('div', { class: 'op-boardcol' }, boardHost, nav);
  const chips = h('div', { class: 'op-chips', role: 'group', 'aria-label': 'Moves of the line' });
  const note = h('div', { class: 'op-note card' });
  const next = opts.onNext ? h('button', { type: 'button', class: 'btn primary big block op-next', onClick: opts.onNext }, opts.nextLabel || 'Next') : null;
  root.append(head, chapterBox, boardCol, chips, note, next || '');

  if (!rep) { note.append(h('p', null, 'This line could not be found.')); return () => root.remove(); }

  const ready = !app.needsLibs(game) || app.libs.status === 'ok';
  if (!ready) boardHost.append(app.libs.status === 'error' ? app.libError() : h('p', { class: 'muted' }, 'Loading chess libraries…'));
  else {
    try { stepper = game.renderLineStepper(boardHost, { moves: main, ply: 0, orientation: side, ...app.ctx('lesson') }); }
    catch (e) { console.error(e); boardHost.append(h('p', { class: 'muted' }, 'This board could not be drawn.')); }
  }

  const moves = () => (dev ? deviationMoves(main, dev) : main);
  const minPly = () => (dev ? dev.atPly : 0);
  const go = p => { ply = Math.max(minPly(), Math.min(moves().length, p)); draw(); };
  back.addEventListener('click', () => go(ply - 1));
  fwd.addEventListener('click', () => go(ply + 1));

  const chip = (p, san) => h('button', {
    type: 'button', class: 'op-chip' + (isYourPly(p, side) ? ' you' : ''), 'aria-current': String(p === ply),
    'aria-label': `${moveNumber(p)}${san}`, onClick: () => go(p),
  }, moveNumber(p), h('span', { class: 'fig' }, game.formatMove(san)));

  const written = (text, by) => (text
    ? h('p', null, text, by ? STAR : '')
    : h('p', { class: 'muted notwritten' }, 'Not written yet'));

  function drawChapter() {
    const c = chapterAt(ll.chapters, dev ? dev.atPly : ply);
    if (!c) { chapterBox.replaceChildren(); return; }
    chapterBox.replaceChildren(h('div', { class: 'op-chapter card' },
      h('div', { class: 'op-chaptop' },
        h('span', { class: 'op-part' }, `Part ${c.index + 1} of ${c.count}: `, h('b', null, c.chapter.title)),
        h('span', { class: 'op-dots', 'aria-hidden': 'true' }, ...Array.from({ length: c.count }, (_, i) => h('i', { class: i === c.index ? 'on' : '' })))),
      h('div', { class: 'op-remember' }, h('b', null, 'Remember: '), c.chapter.remember, claude ? STAR : '')));
  }

  function drawNote() {
    const ms = moves();
    if (ply === 0) {
      note.replaceChildren(h('p', { class: 'muted' }, 'Start position. Press ▶ or a move to step through the line.'));
      return;
    }
    const san = ms[ply - 1];
    const you = isYourPly(ply, side);
    const top = h('div', { class: 'op-notetop' },
      h('b', null, moveNumber(ply), h('span', { class: 'fig' }, game.formatMove(san))),
      h('span', { class: 'op-who' + (you ? ' you' : '') }, dev ? (you ? 'You · side line' : 'Them · side line') : (you ? 'You' : 'Them')));
    const body = dev ? written(dev.note, claude) : written(noteAt(ll, ply), claude);
    const devs = dev ? [] : deviationsAt(ll, ply);
    note.replaceChildren(top, body, ...(devs.length ? [h('div', { class: 'op-devs' }, ...devs.map(d => h('button', {
      type: 'button', class: 'btn op-dev', onClick: () => { dev = d; ply = d.atPly; draw(); },
    }, h('span', null, 'If ', moveNumber(d.atPly), h('span', { class: 'fig' }, game.formatMove(d.moves[0])), ' instead'))))] : []));
  }

  function drawChips() {
    if (!dev) { chips.replaceChildren(...main.map((san, i) => chip(i + 1, san))); return; }
    const ms = moves();
    const list = [];
    for (let p = dev.atPly; p <= ms.length; p++) list.push(chip(p, ms[p - 1]));
    chips.replaceChildren(h('div', { class: 'eyebrow' }, 'Side line'), ...list,
      h('button', { type: 'button', class: 'btn op-backline', onClick: () => { const at = dev.atPly; dev = null; ply = at; draw(); } }, 'Back to the line'));
  }

  function draw() {
    const ms = moves();
    if (stepper) stepper.show(ms, ply);
    back.disabled = ply <= minPly();
    fwd.disabled = ply >= ms.length;
    where.textContent = ply === 0 ? `Start · ${ms.length} moves` : `Move ${ply} of ${ms.length}`;
    drawChapter(); drawChips(); drawNote();
    const cur = chips.querySelector('[aria-current="true"]');
    if (cur && cur.scrollIntoView && chips.scrollWidth > chips.clientWidth) cur.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  const onKey = e => {
    if (!root.isConnected) return;
    const t = e.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.isContentEditable)) return;
    if (e.key === 'ArrowLeft') { go(ply - 1); e.preventDefault(); }
    else if (e.key === 'ArrowRight') { go(ply + 1); e.preventDefault(); }
  };
  document.addEventListener('keydown', onKey);
  draw();

  return () => {
    document.removeEventListener('keydown', onKey);
    try { stepper && stepper.destroy(); } catch (e) { /* */ }
    root.remove();
  };
}
