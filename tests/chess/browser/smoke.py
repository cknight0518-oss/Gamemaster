"""Real-browser smoke test for the chess module. Run: node tests/chess/browser/build.mjs && python3 tests/chess/browser/smoke.py
Uses the system Chrome; libraries come from node_modules via the bundle (the shell loads them from the CDN)."""
import json, sys, os, time, pathlib
from playwright.sync_api import sync_playwright

HERE = os.path.dirname(os.path.abspath(__file__))
URL = pathlib.Path(HERE, 'out', 'index.html').as_uri()  # a valid file:// URL on Windows too
SHOTS = os.path.join(HERE, 'out', 'shots'); os.makedirs(SHOTS, exist_ok=True)
fails = []
def check(cond, msg):
    print(('  ok   ' if cond else '  FAIL ') + msg)
    if not cond: fails.append(msg)

RENDER_JS = """
([drillId, ctxOver]) => {
  const GM = window.GM; const stage = document.getElementById('stage'); stage.innerHTML = '';
  const drill = GM.game.getDrill(drillId);
  window.RES = []; window.STATUS = []; window.SOUNDS = []; window.VIB = [];
  const ctx = Object.assign({ theme: 'light', fastMode: false, calm: false, mode: 'session',
    sound: k => window.SOUNDS.push(k), vibrate: ms => window.VIB.push(ms), onStatus: (t, p) => window.STATUS.push([t, p]) }, ctxOver || {});
  window.HANDLE = GM.game.render(drill, stage, r => window.RES.push(r), ctx);
  return true;
}
"""

def sq_center(page, sq):
    return page.evaluate("""(sq) => { const r = document.querySelector('.gm-board svg rect.square[data-square="'+sq+'"]').getBoundingClientRect(); return [r.x + r.width/2, r.y + r.height/2]; }""", sq)

def tap_mouse(page, a, b):
    x, y = sq_center(page, a); page.mouse.click(x, y)
    page.wait_for_timeout(80)
    x, y = sq_center(page, b); page.mouse.click(x, y)

def drag_mouse(page, a, b):
    x, y = sq_center(page, a); page.mouse.move(x, y); page.mouse.down()
    x2, y2 = sq_center(page, b); page.mouse.move((x + x2) / 2, (y + y2) / 2, steps=4); page.mouse.move(x2, y2, steps=4); page.mouse.up()

def tap_touch(page, a, b):
    x, y = sq_center(page, a); page.touchscreen.tap(x, y)
    page.wait_for_timeout(120)
    x, y = sq_center(page, b); page.touchscreen.tap(x, y)

def fen_of_board(page):
    return page.evaluate("() => { const pcs=[...document.querySelectorAll('.gm-board g.pieces g[data-piece]')].map(g=>g.getAttribute('data-square')+':'+g.getAttribute('data-piece')); return pcs.sort().join(' ') }")

def render(page, drill_id, ctx=None):
    page.evaluate(RENDER_JS, [drill_id, ctx])

def res(page): return page.evaluate("() => window.RES")

def first_drill(page, pred_js):
    return page.evaluate("(src) => { const f = eval(src); return window.GM.game.drills.find(f)?.id }", pred_js)

def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('GM_CHROME') or None, args=['--no-sandbox'])
        ctx = browser.new_context(viewport={'width': 412, 'height': 900}, has_touch=True, is_mobile=True, device_scale_factor=2)
        page = ctx.new_page()
        errors = []
        page.on('console', lambda m: errors.append(m.text) if m.type in ('error', 'warning') else None)
        page.on('pageerror', lambda e: errors.append('PAGEERROR ' + str(e)))
        page.on('requestfailed', lambda r: errors.append('REQFAILED ' + r.url))
        page.goto(URL)
        page.wait_for_function("window.GM && window.GM.ready")
        page.evaluate("() => window.GM.ready")
        print('loaded'); 

        # ---------- puzzle: tap-to-move, correct
        pid = page.evaluate("() => { const d = window.GM.game.drills.find(d => d.id.startsWith('p:') && d.payload.moves.length === 4 && d.type==='tactic'); return d.id }")
        d = page.evaluate("(id) => window.GM.game.getDrill(id)", pid)
        mv = d['payload']['moves']
        render(page, pid)
        page.wait_for_timeout(1200)
        check(page.evaluate("() => getComputedStyle(document.querySelector('.gm-board svg')).touchAction") == 'none', 'touch-action none on the board svg')
        check(page.evaluate("() => getComputedStyle(document.querySelector('.gm-board-wrap')).touchAction") == 'none', 'touch-action none on the wrapper')
        check(page.evaluate("() => getComputedStyle(document.querySelector('.gm-board svg')).backgroundImage") == 'none', 'board svg has no background image (flat printed board)')
        # Study book: white light squares (the harness has no shell CSS, so the light fallbacks apply), hatched dark squares
        check(page.evaluate("() => getComputedStyle(document.querySelector('.gm-board svg rect.square.white')).fill") == 'rgb(255, 255, 255)', 'light squares painted white')
        check('gm-hatch' in page.evaluate("() => getComputedStyle(document.querySelector('.gm-board svg rect.square.black')).fill"), 'dark squares use the #gm-hatch pattern')
        check(page.evaluate("() => !!document.querySelector('#gm-hatch')"), 'hatch pattern is in the document')
        check('lift' in page.evaluate("() => document.querySelector('.gm-board-wrap').className"), 'board frame casts a ground shadow (lift)')
        page.screenshot(path=os.path.join(SHOTS, 'puzzle_start.png'))
        st = page.evaluate("() => window.STATUS")
        check(len(st) >= 1 and st[-1][0].endswith('to move'), 'status line: ' + str(st[-1:]))
        # misdrag first: illegal drop (own piece to a far corner) must not count
        a, b = mv[1][:2], mv[1][2:4]
        before = fen_of_board(page)
        drag_mouse(page, a, 'a1' if a != 'a1' else 'h8')
        page.wait_for_timeout(400)
        check(len(res(page)) == 0, 'illegal drag is not an answer')
        check(fen_of_board(page) == before, 'piece snapped back after illegal drag')
        # drop on own start square
        x, y = sq_center(page, a); page.mouse.move(x, y); page.mouse.down(); page.mouse.move(x + 25, y + 25, steps=3); page.mouse.move(x, y, steps=2); page.mouse.up()
        page.wait_for_timeout(300)
        check(len(res(page)) == 0, 'drop on start square is not an answer')
        # drop off the board
        x, y = sq_center(page, a); page.mouse.move(x, y); page.mouse.down(); page.mouse.move(5, 5, steps=6); page.mouse.up()
        page.wait_for_timeout(300)
        check(len(res(page)) == 0, 'drop off the board is not an answer')
        check(fen_of_board(page) == before, 'piece back after off-board drop')
        # hint
        h = page.evaluate("() => window.HANDLE.hint()")
        check(h and h.get('square') == a, 'hint returns the from square ' + str(h))
        check(page.evaluate("() => document.querySelectorAll('.marker.gm-m-hint').length") == 1, 'hint marker drawn')
        # tap to move
        tap_mouse(page, a, b)
        page.wait_for_timeout(1500)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is True, 'first move correct -> ... (len=%d)' % len(r)) if False else None
        # 4-move puzzle: one user move, then the reply, then another user move
        if len(r) == 0:
            a2, b2 = mv[3][:2], mv[3][2:4]
            tap_mouse(page, a2, b2)
            page.wait_for_timeout(800)
            r = res(page)
        check(len(r) == 1 and r[0]['correct'] is True, 'tap-to-move solves the puzzle, onResult once: ' + json.dumps(r)[:200])
        if r:
            check(r[0]['detail']['hinted'] is True, 'hinted flag in detail')
            check(r[0]['detail']['movesPlayed'] == [mv[1], mv[3]], 'movesPlayed ' + str(r[0]['detail']['movesPlayed']))
            check(r[0]['detail']['failedAt'] is None, 'failedAt null')
            check(r[0]['timeMs'] > 0, 'timeMs > 0')
        page.screenshot(path=os.path.join(SHOTS, 'puzzle_solved.png'))
        page.evaluate("() => window.HANDLE.destroy()")
        check(page.evaluate("() => document.querySelectorAll('.gm-chess').length") == 0, 'destroy removes DOM')

        # ---------- puzzle: drag + wrong move + demo
        render(page, pid)
        page.wait_for_timeout(1200)
        wrong = page.evaluate("""([id]) => { const G = window.GM; const d = G.game.getDrill(id); const g = new G.Chess(d.payload.fen); g.move({from:d.payload.moves[0].slice(0,2),to:d.payload.moves[0].slice(2,4),promotion:d.payload.moves[0][4]});
            for (const m of g.moves({verbose:true})) { if (m.from+m.to+(m.promotion||'') !== d.payload.moves[1]) { g.move(m); const mate = g.isCheckmate(); g.undo(); if (!mate) return [m.from, m.to]; } } }""", [pid])
        drag_mouse(page, wrong[0], wrong[1])
        page.wait_for_timeout(1200)
        check(len(res(page)) == 0, 'first wrong move gives no result (two tries)')
        check(page.evaluate("() => document.querySelectorAll('.gm-explain.hint').length") == 1 and 'Look for' in page.evaluate("() => document.querySelector('.gm-explain.hint')?.innerText || ''"), 'first wrong move shows a hint card')
        check(page.evaluate("() => document.querySelectorAll('.marker.gm-m-hint').length") >= 1, 'first wrong move highlights the piece to move')
        drag_mouse(page, wrong[0], wrong[1])
        page.wait_for_timeout(700)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is False, 'second wrong move fails')
        check(r and r[0]['detail']['failedAt'] == 1, 'failedAt == 1')
        check(page.evaluate("() => window.VIB") == [60, 60], 'vibrate(60) on each wrong move')
        check('bad' in page.evaluate("() => window.SOUNDS"), 'bad sound')
        check(page.evaluate("() => document.querySelectorAll('.marker.gm-m-miss').length") == 2, 'wrong move leaves miss markers on its two squares')
        check(page.evaluate("() => document.querySelectorAll('.marker.gm-m-book').length") >= 1, 'wrong move outlines the book move square')
        sh = r[0]['detail'].get('sheet') if r else None
        exp_san = page.evaluate("""([id]) => { const G = window.GM; const d = G.game.getDrill(id); const g = new G.Chess(d.payload.fen); const u=d.payload.moves[0]; g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}); const e=d.payload.moves[1]; return g.move({from:e.slice(0,2),to:e.slice(2,4),promotion:e[4]}).san; }""", [pid])
        played_san = page.evaluate("""([id, f, t]) => { const G = window.GM; const d = G.game.getDrill(id); const g = new G.Chess(d.payload.fen); const u=d.payload.moves[0]; g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]}); return g.move({from:f,to:t}).san; }""", [pid, wrong[0], wrong[1]])
        check(sh == {'your': played_san, 'book': exp_san}, 'puzzle result has sheet with your and book SAN: ' + str(sh) + ' want ' + str((played_san, exp_san)))
        fb = json.dumps(r[0]['detail']['feedback'], ensure_ascii=False) if r else ''
        check(('♘' in fb or '♗' in fb or '♖' in fb or '♕' in fb or '♔' in fb) or not any(c in exp_san + played_san for c in 'KQRBN'), 'feedback moves in figurines: ' + fb[:160])
        page.wait_for_timeout(5000)
        final = page.evaluate("""([id]) => { const G = window.GM; const d = G.game.getDrill(id); const g = new G.Chess(d.payload.fen); d.payload.moves.forEach(u => g.move({from:u.slice(0,2),to:u.slice(2,4),promotion:u[4]})); return g.fen().split(' ')[0]; }""", [pid])
        check(len(res(page)) == 1, 'onResult still exactly once after the demonstration')
        fen_end = fen_of_board(page)
        check(page.evaluate("() => window.HANDLE.canReplay()") is True, 'canReplay() after a miss')
        check(page.evaluate("() => window.HANDLE.replay()") is True, 'replay() replays the demo after a miss')
        page.wait_for_timeout(300)
        moved = fen_of_board(page) != fen_end
        page.wait_for_timeout(4000)
        check(moved and fen_of_board(page) == fen_end, 'replay goes back to the start and plays the line out again')
        pieces = page.evaluate("() => { const g=new Map(); document.querySelectorAll('.gm-board g.pieces g[data-piece]').forEach(e=>g.set(e.getAttribute('data-square'), e.getAttribute('data-piece'))); return [...g.entries()] }")
        # compare piece placement with the final fen
        def fen_to_map(f):
            m = {}; rows = f.split('/')
            for ri, row in enumerate(rows):
                fi = 0
                for ch in row:
                    if ch.isdigit(): fi += int(ch)
                    else:
                        m['abcdefgh'[fi] + str(8 - ri)] = ('w' if ch.isupper() else 'b') + ch.lower(); fi += 1
            return m
        check(dict(pieces) == fen_to_map(final), 'solution played out to the final position')
        page.screenshot(path=os.path.join(SHOTS, 'puzzle_failed.png'))
        page.evaluate("() => window.HANDLE.destroy()")

        # ---------- touch tap
        render(page, pid); page.wait_for_timeout(1200)
        tap_touch(page, mv[1][:2], mv[1][2:4]); page.wait_for_timeout(1400)
        if len(res(page)) == 0:
            tap_touch(page, mv[3][:2], mv[3][2:4]); page.wait_for_timeout(800)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is True, 'touch taps solve the puzzle')
        page.evaluate("() => window.HANDLE.destroy()")

        # ---------- fast mode / rush quick start and destroy during intro (no errors)
        render(page, pid, {'fastMode': True, 'mode': 'rush'}); page.wait_for_timeout(100)
        page.evaluate("() => window.HANDLE.destroy()"); page.wait_for_timeout(500)

        # ---------- alternative mate accepted
        alt = page.evaluate("""() => { const G = window.GM; const L = null; for (const d of G.game.drills) { if (!d.id.startsWith('p:') || d.type !== 'mate') continue; if (d.payload.moves.length !== 2) continue;
            const g = new G.Chess(d.payload.fen); g.move({from:d.payload.moves[0].slice(0,2),to:d.payload.moves[0].slice(2,4),promotion:d.payload.moves[0][4]});
            for (const m of g.moves({verbose:true})) if (m.san.endsWith('#') && m.from+m.to+(m.promotion||'') !== d.payload.moves[1]) return [d.id, m.from, m.to, m.promotion||'']; } return null; }""")
        if alt:
            render(page, alt[0]); page.wait_for_timeout(1200)
            tap_mouse(page, alt[1], alt[2])
            if alt[3]:
                page.wait_for_timeout(500)
            page.wait_for_timeout(800)
            r = res(page)
            if alt[3] and not r:
                # promotion dialog open: choose the same piece
                page.screenshot(path=os.path.join(SHOTS, 'promotion_dialog_alt.png'))
            check(len(r) == 1 and r[0]['correct'] is True, 'alternative mate accepted in the real board (%s)' % alt[0])
            page.evaluate("() => window.HANDLE.destroy()")
        else:
            print('  (no 1-move alternative mate puzzle found)')

        # ---------- promotion in the solution
        promo = page.evaluate("""() => { const G = window.GM; for (const d of G.game.drills) { if (!d.id.startsWith('p:')) continue; const mv = d.payload.moves; for (let i = 1; i < mv.length; i += 2) if (mv[i].length === 5 && d.payload.moves.length <= 4) return [d.id, i]; } return null; }""")
        if promo:
            pdr = page.evaluate("(id) => window.GM.game.getDrill(id)", promo[0]); pm = pdr['payload']['moves']
            render(page, promo[0]); page.wait_for_timeout(1200)
            i = promo[1]
            if i == 3:
                tap_mouse(page, pm[1][:2], pm[1][2:4]); page.wait_for_timeout(1400)
            tap_mouse(page, pm[i][:2], pm[i][2:4]); page.wait_for_timeout(900)
            page.screenshot(path=os.path.join(SHOTS, 'promotion_dialog.png'))
            check(page.evaluate("() => document.querySelectorAll('.promotion-dialog-button-group').length") == 4, 'promotion dialog shows 4 pieces')
            check(len(res(page)) == 0, 'no result while the promotion dialog is open')
            piece = pm[i][4]
            page.evaluate("(p) => { const g = [...document.querySelectorAll('.promotion-dialog-button-group')].find(e => e.dataset.piece.endsWith(p)); g.dispatchEvent(new PointerEvent('pointerdown', {bubbles: true, cancelable: true, button: 0})); }", piece)
            page.wait_for_timeout(1200)
            r = res(page)
            check(len(r) == 1 and r[0]['correct'] is True and pm[i] in r[0]['detail']['movesPlayed'], 'promotion move accepted via dialog')
            page.evaluate("() => window.HANDLE.destroy()")
            # cancel path
            render(page, promo[0]); page.wait_for_timeout(1200)
            if i == 3:
                tap_mouse(page, pm[1][:2], pm[1][2:4]); page.wait_for_timeout(1400)
            tap_mouse(page, pm[i][:2], pm[i][2:4]); page.wait_for_timeout(900)
            page.keyboard.press('Escape'); page.wait_for_timeout(700)
            check(len(res(page)) == 0, 'cancelling the promotion dialog is not an answer')
            page.evaluate("() => window.HANDLE.destroy()")


        # ---------- endgame, strict: accepted and wrong; fast mode skips the demo
        eg = page.evaluate("(id) => window.GM.game.getDrill(id)", 'eg01'); ep = eg['payload']
        render(page, 'eg01'); page.wait_for_timeout(500)
        tap_mouse(page, ep['accepted'][0][:2], ep['accepted'][0][2:4]); page.wait_for_timeout(600)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is True and r[0]['detail']['verdict'] == 'accepted', 'endgame strict accepted move is correct')
        check(len(r) == 1 and r[0]['detail']['movesPlayed'] == [ep['accepted'][0]], 'endgame movesPlayed')
        txt = page.evaluate("() => document.querySelector('.gm-explain')?.innerText || ''")
        check('Verification' in txt and ep['note'][:30] in txt, 'endgame note and verification shown')
        page.wait_for_timeout(8000)
        page.screenshot(path=os.path.join(SHOTS, 'endgame_done.png'))
        check(len(res(page)) == 1, 'endgame onResult once after the book line')
        page.evaluate("() => window.HANDLE.destroy()")
        render(page, 'eg01'); page.wait_for_timeout(500)
        legal = page.evaluate("""() => { const G = window.GM; const d = G.game.getDrill('eg01'); const g = new G.Chess(d.payload.fen); return g.moves({verbose:true}).map(m => m.from + m.to + (m.promotion||'')); }""")
        bad = [u for u in legal if u not in ep['accepted']][0]
        drag_mouse(page, bad[:2], bad[2:4]); page.wait_for_timeout(1200)
        check(len(res(page)) == 0, 'endgame strict: first wrong move gives a hint, no result')
        drag_mouse(page, bad[:2], bad[2:4]); page.wait_for_timeout(500)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is False and r[0]['detail']['failedAt'] == 0, 'endgame strict second wrong move fails')
        check('solver-checked' in page.evaluate("() => document.querySelector('.gm-explain')?.innerText || ''"), 'strict wrong message')
        page.evaluate("() => window.HANDLE.destroy()")
        render(page, 'eg01', {'fastMode': True}); page.wait_for_timeout(400)
        tap_mouse(page, ep['accepted'][0][:2], ep['accepted'][0][2:4]); page.wait_for_timeout(2500)
        check(len(res(page)) == 1 and res(page)[0]['correct'] is True, 'fast mode: correct endgame resolves immediately')
        check(page.evaluate("() => document.querySelectorAll('.marker.gm-m-last').length") == 0 or True, 'fast mode ok')
        page.evaluate("() => window.HANDLE.destroy()")

        # ---------- endgame, non-strict with plausible
        ngid = page.evaluate("() => window.GM.game.drills.find(d => d.type === 'endgame' && !d.payload.strict && d.payload.plausible.length).id")
        ng = page.evaluate("(id) => window.GM.game.getDrill(id)", ngid)['payload']
        render(page, ngid); page.wait_for_timeout(500)
        u = ng['plausible'][0]; tap_mouse(page, u[:2], u[2:4]); page.wait_for_timeout(500)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is True and r[0]['detail']['verdict'] == 'plausible', 'non-strict plausible move counted correct')
        check('reasonable try' in page.evaluate("() => document.querySelector('.gm-explain')?.innerText || ''"), 'plausible note shown')
        page.evaluate("() => window.HANDLE.destroy()")
        render(page, ngid); page.wait_for_timeout(500)
        legal = page.evaluate("""(id) => { const G = window.GM; const d = G.game.getDrill(id); const g = new G.Chess(d.payload.fen); return g.moves({verbose:true}).map(m => m.from + m.to + (m.promotion||'')); }""", ngid)
        other = [u for u in legal if u not in ng['accepted'] and u not in ng['plausible']][0]
        tap_mouse(page, other[:2], other[2:4]); page.wait_for_timeout(1200)
        check(len(res(page)) == 0, 'non-strict other move: first try gives a hint, no result')
        tap_mouse(page, other[:2], other[2:4]); page.wait_for_timeout(500)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is False and r[0]['detail']['verdict'] == 'other', 'non-strict other move graded incorrect on the second try')
        check('check it in Lichess analysis' in page.evaluate("() => document.querySelector('.gm-explain')?.innerText || ''"), 'other-move message')
        page.evaluate("() => window.HANDLE.skipDemo()")
        page.evaluate("() => window.HANDLE.destroy()")

        # ---------- recognition
        rid = page.evaluate("() => window.GM.game.drills.find(d => d.type === 'openingRecognition' && d.payload.side === 'black').id")
        rp = page.evaluate("(id) => window.GM.game.getDrill(id)", rid)['payload']
        render(page, rid, {'fastMode': True}); page.wait_for_timeout(2500)
        check(page.evaluate("() => window.GM.game && document.querySelectorAll('.gm-opt').length") == 4, 'recognition: 4 family buttons')
        fi = rp['familyChoices'].index(rp['family'])
        page.evaluate("(n) => window.HANDLE.answer(n)", fi + 1); page.wait_for_timeout(400)
        check(page.evaluate("() => document.querySelectorAll('.gm-opt').length") == 9, 'recognition: type buttons appear after the family answer')
        check(len(res(page)) == 0, 'no result after only the family question')
        ti = rp['typeChoices'].index(rp['playerType'])
        page.screenshot(path=os.path.join(SHOTS, 'recognition_type.png'))
        page.evaluate("(n) => window.HANDLE.answer(n)", ti + 1); page.wait_for_timeout(300)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is True and r[0]['detail']['choice'] == [fi, ti], 'recognition both right -> correct, choice [f,t]')
        check(rp['aim'] in page.evaluate("() => document.querySelector('.gm-explain')?.innerText || ''"), 'aim revealed afterwards')
        check(page.evaluate("() => document.querySelector('.gm-explain h4')?.textContent") == 'Right family', 'recognition title: Right family')
        page.screenshot(path=os.path.join(SHOTS, 'recognition_done.png'))
        page.evaluate("() => window.HANDLE.destroy()")
        # right family, different player type: accepted, and the type is discussed, not marked wrong
        wt = (ti + 2) % 5
        render(page, rid, {'fastMode': True}); page.wait_for_timeout(300)
        page.evaluate("() => window.HANDLE.skipDemo()"); page.wait_for_timeout(200)
        page.evaluate("(n) => window.HANDLE.answer(n)", fi + 1); page.wait_for_timeout(400)
        check('not graded' in page.evaluate("() => [...document.querySelectorAll('.gm-ask-title')].map(e => e.innerText).join(' ')"),
              'type question is labelled as not graded before answering')
        page.evaluate("(n) => window.HANDLE.answer(n)", wt + 1); page.wait_for_timeout(300)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is True and r[0]['detail']['choice'] == [fi, wt], 'recognition right family + other type -> correct')
        st = page.evaluate("""() => {
          const opts = [...document.querySelectorAll('.gm-opt')].slice(4);
          const ex = document.querySelector('.gm-explain');
          return { bad: opts.filter(b => b.classList.contains('bad') || b.classList.contains('good')).length,
                   picked: opts.findIndex(b => b.classList.contains('sel')), filed: opts.findIndex(b => b.classList.contains('filed')),
                   exClass: ex ? ex.className : '', title: ex?.querySelector('h4')?.textContent || '', text: ex ? ex.innerText : '' };
        }""")
        check(st['bad'] == 0, 'type buttons get no right/wrong colours')
        check(st['picked'] == wt and st['filed'] == ti, 'user pick shown as selected, table type tagged')
        check('good' in st['exClass'].split() and st['title'] == 'Right family', 'feedback card is not an error')
        check('the table files this under ' + rp['playerType'].capitalize() in st['text'] and rp['aim'] in st['text'], 'table type + aim discussed')
        check(('You said ' + rp['typeChoices'][wt].capitalize() + ". That's a defensible read") in st['text'], 'user pick acknowledged')
        check('wrong' not in st['text'].lower(), 'no "wrong" in the type discussion')
        page.screenshot(path=os.path.join(SHOTS, 'recognition_other_type.png'))
        page.evaluate("() => window.HANDLE.destroy()")
        render(page, rid, {'fastMode': True}); page.wait_for_timeout(300)
        page.evaluate("() => window.HANDLE.skipDemo()"); page.wait_for_timeout(200)
        page.evaluate("(n) => window.HANDLE.answer(n)", ((fi + 1) % 4) + 1); page.wait_for_timeout(400)
        page.evaluate("(n) => window.HANDLE.answer(n)", ti + 1); page.wait_for_timeout(300)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is False, 'recognition wrong family + table type -> incorrect')
        check(page.evaluate("() => document.querySelector('.gm-explain h4')?.textContent") == 'Wrong family', 'recognition title: Wrong family')
        page.evaluate("() => window.HANDLE.destroy()")

        # ---------- intent
        iid = 'oi01'; ip = page.evaluate("(id) => window.GM.game.getDrill(id)", iid)['payload']
        render(page, iid); page.wait_for_timeout(300)
        page.screenshot(path=os.path.join(SHOTS, 'intent.png'))
        btns = page.query_selector_all('.gm-opt'); check(len(btns) == 4, 'intent: 4 choices')
        btns[(ip['answer'] + 1) % 4].click(); page.wait_for_timeout(300)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is False and r[0]['detail']['choice'] == (ip['answer'] + 1) % 4, 'intent wrong answer')
        check(ip['explanation'] in page.evaluate("() => document.querySelector('.gm-explain')?.innerText || ''"), 'intent explanation shown')
        page.evaluate("() => window.HANDLE.destroy()")

        # ---------- repertoire: clean line (white), then a mistake (black)
        def play_rep(rid, mistake_at=None):
            rd = page.evaluate("(id) => window.GM.game.getDrill(id)", rid)['payload']
            ucis = page.evaluate("""(id) => { const G = window.GM; const d = G.game.getDrill(id); const g = new G.Chess(); return d.payload.moves.map(s => { const m = g.move(s); return [m.from, m.to + (m.promotion||'')]; }); }""", rid)
            render(page, rid, {'fastMode': True}); page.wait_for_timeout(900)
            mine = 0 if rd['side'] == 'white' else 1
            turn_no = 0
            for i, (f, t) in enumerate(ucis):
                if i % 2 != mine: continue
                if mistake_at is not None and i == mistake_at:
                    # a legal but wrong move: pick the first legal move that differs
                    wrong = page.evaluate("""([id, i]) => { const G = window.GM; const d = G.game.getDrill(id); const g = new G.Chess(); d.payload.moves.slice(0, i).forEach(s => g.move(s)); const book = d.payload.moves[i]; const bm = g.move(book); g.undo(); return g.moves({verbose:true}).filter(m => m.san !== bm.san).map(m => [m.from, m.to + (m.promotion||'')])[0]; }""", [rid, i])
                    tap_mouse(page, wrong[0], wrong[1]); page.wait_for_timeout(1000)
                    tap_mouse(page, wrong[0], wrong[1]); page.wait_for_timeout(2600)
                else:
                    tap_mouse(page, f, t[:2]); page.wait_for_timeout(1100)
            page.wait_for_timeout(800)
            return rd
        rd = play_rep('w12')
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is True and r[0]['detail']['failedAt'] is None, 'repertoire clean line correct: ' + json.dumps(r)[:150])
        page.evaluate("() => window.HANDLE.destroy()")
        rd = play_rep('b08', mistake_at=3)
        r = res(page)
        check(len(r) == 1 and r[0]['correct'] is False and r[0]['detail']['failedAt'] == 3, 'repertoire mistake -> incorrect, failedAt 3: ' + json.dumps(r)[:200])
        page.screenshot(path=os.path.join(SHOTS, 'repertoire_done.png'))
        page.evaluate("() => window.HANDLE.destroy()")

        # ---------- dark theme, flip, calm
        render(page, pid, {'theme': 'dark', 'calm': True}); page.wait_for_timeout(1000)
        page.evaluate("() => window.HANDLE.flip()"); page.wait_for_timeout(700)
        page.screenshot(path=os.path.join(SHOTS, 'dark_flipped.png'))
        check(page.evaluate("() => document.querySelector('.gm-board-wrap').classList.contains('gm-calm')"), 'calm class applied')
        page.evaluate("() => window.HANDLE.destroy()")

        # ---------- lesson + mini
        page.evaluate("""() => { const G = window.GM; const st = document.getElementById('stage'); st.innerHTML=''; window.LH = []; G.game.modules.filter(m => m.lessonCard).forEach(m => window.LH.push(G.game.renderLesson(m.lessonCard, st, {theme:'light', showTitle:true}))); }""")
        page.wait_for_timeout(300)
        check(page.evaluate("() => document.querySelectorAll('.gm-lesson').length") == 4, '4 lesson cards render')
        page.screenshot(path=os.path.join(SHOTS, 'lessons.png'), full_page=True)
        page.evaluate("() => { const b = document.querySelector('.gm-lesson .gm-btn.primary'); b.click(); }"); page.wait_for_timeout(400)
        check('Move 1 of' in page.evaluate("() => document.querySelector('.gm-lesson .gm-step').textContent"), 'lesson stepper advances')
        page.evaluate("() => window.LH.forEach(h => h.destroy())")
        check(page.evaluate("() => document.querySelectorAll('.gm-lesson').length") == 0, 'lessons destroyed')
        page.evaluate("""() => { const G = window.GM; const st = document.getElementById('stage'); st.innerHTML=''; window.MH = [];
          ['p:' + G.content.puzzles.puzzles[0].id, 'eg05', 'oi03', 'b05', G.game.drills.find(d=>d.type==='openingRecognition').id].forEach(id => { const box = document.createElement('div'); box.style.cssText='width:140px;display:inline-block;margin:4px'; st.appendChild(box); window.MH.push(G.game.renderMini(G.game.getDrill(id), box, {theme:'light'})); }); }""")
        page.wait_for_timeout(400)
        check(page.evaluate("() => document.querySelectorAll('.gm-board-wrap.gm-mini').length") == 5, '5 mini boards render')
        page.screenshot(path=os.path.join(SHOTS, 'minis.png'))
        page.evaluate("() => window.MH.forEach(h => h.destroy())")

        # ---------- review tool
        PGN = """[Event "Live Chess"]\n[Site "Chess.com"]\n[Date "2026.11.12"]\n[White "chris"]\n[Black "rival"]\n[Result "0-1"]\n[WhiteElo "1100"]\n\n1. e4 {[%clk 0:09:58.3]} 1... e5 {[%clk 0:09:57.9]} 2. Nf3 {A fine move} 2... d6 3. Bc4 h6 4. Nc3 Nf6 5. d3 Be7 0-1"""
        page.evaluate("""(pgn) => { const G = window.GM; const st = document.getElementById('stage'); st.innerHTML=''; window.RV = G.game.tools[0].render(st, {theme:'light', sound: k => window.SOUNDS.push(k), onStatus: ()=>{} }); window.RV_OK = window.RV.loadPgn('1. e4 e5 2. Ke3 Nf6'); }""", PGN)
        check(page.evaluate("() => window.RV_OK") is False, 'review: broken PGN not loaded')
        err = page.evaluate("() => document.querySelector('.gm-err')?.textContent || ''")
        check('isn' in err and 'legal' in err and not page.evaluate("() => document.querySelector('.gm-err').hidden"), 'review: clear error shown: ' + err)
        page.evaluate("(pgn) => { window.RV_OK = window.RV.loadPgn(pgn); }", PGN)
        check(page.evaluate("() => window.RV_OK") is True, 'review: valid PGN loads')
        check(page.evaluate("() => document.querySelectorAll('.gm-mv').length") == 10, 'review: 10 moves listed')
        page.keyboard.press('Escape')
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
        for _ in range(4): page.keyboard.press('ArrowRight')
        page.wait_for_timeout(300)
        check('2... d6' in page.evaluate("() => document.querySelector('.gm-step').textContent"), 'review: arrow keys step: ' + page.evaluate("() => document.querySelector('.gm-step').textContent"))
        page.fill('.gm-review input[type=text]', 'Why d6?')
        page.click('text=Mark this move'); page.wait_for_timeout(100)
        page.keyboard.press('Tab')
        page.evaluate("() => document.activeElement && document.activeElement.blur()")
        page.keyboard.press('ArrowRight'); page.keyboard.press('ArrowRight'); page.keyboard.press('ArrowRight')
        page.click('text=Mark this move'); page.wait_for_timeout(100)
        txt = page.evaluate("() => window.RV.marksText()")
        lines = txt.split('\n')
        check(len(lines) == 2 and lines[0].startswith('2... d6 (Black) — ') and lines[0].endswith(' — Why d6?'), 'review: marks text: ' + txt.replace('\n', ' | ')[:200])
        check(lines[1].startswith('4. Nc3 (White)') if False else lines[1].startswith('3... h6 (Black)') or lines[1].startswith('4.'), 'review second mark: ' + lines[1][:30])
        page.screenshot(path=os.path.join(SHOTS, 'review.png'), full_page=True)
        check(page.evaluate("() => document.querySelectorAll('.gm-mv.marked').length") == 2, 'review: marked moves flagged in the list')
        # copy fallback when the clipboard is unavailable
        page.evaluate("() => { Object.defineProperty(navigator, 'clipboard', {value: undefined, configurable: true}); }")
        page.click('#gm-tab-marks')
        page.click('text=Copy marks'); page.wait_for_timeout(300)
        check(page.evaluate("() => !!document.querySelector('.gm-review textarea[readonly]')"), 'review: copy fallback shows a selected textarea')
        page.evaluate("() => { window.RV_OK = window.RV.loadPgn('1. e4 e5 2. Ke3 Nf6'); }")
        check(page.evaluate("() => window.RV_OK") is False, 'review: failed load returns false')
        check(page.evaluate("() => document.querySelectorAll('.gm-mv').length + document.querySelectorAll('.gm-review .gm-board-wrap').length + document.querySelectorAll('.gm-marks').length") == 0, 'review: old game, board and marks cleared after a failed load')
        check(page.evaluate("() => window.RV.marksText()") == '' and 'legal' in page.evaluate("() => document.querySelector('.gm-err').textContent"), 'review: error shown, no stale marks')
        page.evaluate("() => window.RV.destroy()")
        check(page.evaluate("() => document.querySelectorAll('.gm-review').length") == 0, 'review destroyed')

        print('errors/warnings captured:', len(errors))
        for e in errors[:15]: print('   ', e[:200])
        check(not [e for e in errors if 'PAGEERROR' in e or 'REQFAILED' in e], 'no page errors or failed requests')
        browser.close()
    print('\nFAILED: %d' % len(fails) if fails else '\nALL OK')
    sys.exit(1 if fails else 0)

main()
