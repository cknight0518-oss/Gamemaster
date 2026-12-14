#!/usr/bin/env python3
"""Browser smoke tests for dist/gamemaster.html. Run: python3 tests/ui/smoke.py  (after `node build.mjs`)."""
import http.server, threading, os, sys, json, mimetypes, time, traceback, functools
from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
DIST = os.path.join(ROOT, 'dist')
NM = os.path.join(ROOT, 'node_modules')
SHOTS = os.path.join(ROOT, 'shots')
os.makedirs(SHOTS, exist_ok=True)
PORT = int(os.environ.get("GM_PORT", 8765))
URL = f'http://127.0.0.1:{PORT}/gamemaster.html'
VIEWPORTS = {'phone': dict(viewport={'width': 412, 'height': 915}, has_touch=True, is_mobile=True, device_scale_factor=2),
             'desktop': dict(viewport={'width': 1440, 'height': 900})}

results = []
def check(name, ok, info=''):
    results.append((name, bool(ok), info))
    print(('PASS ' if ok else 'FAIL ') + name + (f'  [{info}]' if info else ''), flush=True)

class Q(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k): super().__init__(*a, directory=DIST, **k)
    def log_message(self, *a): pass

def serve():
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', PORT), Q)
    threading.Thread(target=srv.serve_forever, daemon=True).start()
    return srv

CDN = [('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/', os.path.join(NM, 'chess.js')),
       ('https://cdn.jsdelivr.net/npm/cm-chessboard@8.15.7/', os.path.join(NM, 'cm-chessboard'))]

def route_cdn(ctx, block=False, real_fonts=False):
    def handler(route):
        url = route.request.url
        if 'fonts.googleapis.com' in url:
            return route.fulfill(status=200, content_type='text/css', body='')
        if 'fonts.gstatic.com' in url:
            return route.fulfill(status=200, body='')
        if block:
            return route.abort()
        for prefix, base in CDN:
            if url.startswith(prefix):
                p = os.path.join(base, url[len(prefix):].split('?')[0])
                if os.path.isfile(p):
                    return route.fulfill(status=200, body=open(p, 'rb').read(), headers={'content-type': 'application/javascript', 'access-control-allow-origin': '*'})
                return route.fulfill(status=404, body='nf')
        route.continue_()
    ctx.route('https://cdn.jsdelivr.net/**', handler)
    if not real_fonts:
        ctx.route('https://fonts.googleapis.com/**', handler)
        ctx.route('https://fonts.gstatic.com/**', handler)

TAUGHT = []  # every concept id, found at start-up; contexts seed them as taught unless taught=False

def taught_script(ids):
    # a fresh browser has no save, so answer the first read of it with a profile that has every concept taught
    return ("(()=>{const ids=%s;const g=Storage.prototype.getItem;Storage.prototype.getItem=function(k){const v=g.call(this,k);"
            "if(k==='gamemaster.v1'&&v===null){const c={};ids.forEach(i=>c[i]={taughtAt:1,updatedAt:1});"
            "return JSON.stringify({schema:1,activeProfile:'Chris',updatedAt:1,profiles:{Chris:{prefs:{},sessions:[],games:{chess:{concepts:c}}}}})}return v}})()") % json.dumps(ids)

def discover_concepts(browser):
    ctx = browser.new_context(**VIEWPORTS['desktop']); route_cdn(ctx, False, False)
    page = ctx.new_page(); page.goto(URL); page.wait_for_selector('.home'); wait_libs(page)
    ids = page.evaluate("window.__gm.app.game().concepts.map(c=>c.id)")
    ctx.close()
    return ids

def new_ctx(browser, vp, scheme='light', block=False, claude_stub=True, storage_state=None, real_fonts=False, tutorials=False, taught=True):
    ctx = browser.new_context(color_scheme=scheme, **VIEWPORTS[vp], storage_state=storage_state)
    route_cdn(ctx, block, real_fonts)
    if taught and TAUGHT: ctx.add_init_script(taught_script(TAUGHT))
    if not tutorials:  # first-time tutorial sheets would block the other tests; run_c_features turns them on
        ctx.add_init_script("try{localStorage.setItem('gamemaster.ui.noTutorials','1')}catch(e){}")
    if claude_stub:
        ctx.add_init_script("window.claude={use:async(n)=>n==='downloads'?{save:async()=>({status:'saved'})}:null};")
    return ctx

def new_page(ctx, errors):
    page = ctx.new_page()
    def on_console(m):
        if m.type == 'error':
            t = m.text
            if 'Failed to load resource' in t and ('font' in t.lower() or 'net::ERR' in t): return
            errors.append('console: ' + t)
    page.on('console', on_console)
    page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
    return page

def shot(page, name):
    page.screenshot(path=os.path.join(SHOTS, name + '.png'))

def wait_libs(page):
    page.wait_for_function("window.__gm && window.__gm.app.libs.status!=='loading'", timeout=20000)

def tap(page, mobile, sq):
    loc = page.locator(f"svg.cm-chessboard rect[data-square='{sq}'], .cm-chessboard rect[data-square='{sq}']").first
    box = loc.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    if mobile: page.touchscreen.tap(x, y)
    else: page.mouse.click(x, y)

def cur(page):
    return page.evaluate("()=>{const s=window.__gm.app.session;const d=s&&s.current();return d?{id:d.id,type:d.type,moves:d.payload&&d.payload.moves,fen:d.payload&&d.payload.fen,idx:s.index,total:s.total}:null}")

def solve_puzzle(page, mobile):
    d = cur(page)
    assert d and d['type'] in ('tactic', 'mate'), d
    page.wait_for_timeout(1000)  # opponent's first move auto-plays
    mv = d['moves']
    for i in range(1, len(mv), 2):
        u = mv[i]
        tap(page, mobile, u[:2]); page.wait_for_timeout(150); tap(page, mobile, u[2:4])
        if len(u) == 5:
            page.wait_for_timeout(300)
            pr = page.locator('.cm-chessboard [data-piece], .promotion-dialog [data-square]').first
            try: pr.click(timeout=1500)
            except Exception: pass
        page.wait_for_timeout(900)
    page.wait_for_selector('.feedback.ok:not([hidden])', timeout=5000)

def wrong_move(page, mobile, two_tries=None):
    d = cur(page)
    if two_tries is None:   # Rush and Placement measure, so they give one try; other sessions give two
        two_tries = page.evaluate("()=>{const a=window.__gm.app;const k=(a.session&&a.session.kind)||(a.params&&a.params.kind)||'quick';return k!=='rush'&&k!=='placement';}")
    page.wait_for_timeout(1000)
    legal = page.evaluate("""async (a)=>{const m=await import('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js');
      const g=new m.Chess(a.fen); const f=a.moves[0]; g.move({from:f.slice(0,2),to:f.slice(2,4),promotion:f[4]});
      return g.moves({verbose:true}).filter(x=>x.lan!==a.moves[1]&&!x.promotion&&!x.san.includes('#')).map(x=>[x.from,x.to]);}""", {'fen': d['fen'], 'moves': d['moves']})
    f, t = legal[0]
    tap(page, mobile, f); page.wait_for_timeout(150); tap(page, mobile, t)
    if two_tries:   # session puzzles: the first wrong move shows a hint card and takes the move back; the second ends the puzzle
        page.wait_for_selector('.gm-explain.hint', timeout=5000)
        page.wait_for_timeout(300)
        tap(page, mobile, f); page.wait_for_timeout(150); tap(page, mobile, t)
    page.wait_for_selector('.feedback.no:not([hidden])', timeout=5000)

def skip_placement(page):
    page.get_by_role('button', name='Start session').first.click()
    page.wait_for_selector('text=Find your starting level')
    page.get_by_role('button', name='Skip: use 1000–1600').click()
    page.wait_for_selector('.home')

def run_concepts(browser, vp):
    """Teaching comes first: a fresh profile has nothing taught, so no drill is served until a concept is learned."""
    mobile = vp == 'phone'
    P = vp + ': '
    errors = []
    ctx = new_ctx(browser, vp, taught=False)
    page = new_page(ctx, errors)
    page.goto(URL); page.wait_for_selector('.home'); wait_libs(page)
    check(P + 'a fresh profile starts with nothing taught', page.evaluate("Object.keys(window.__gm.store.gameState('chess').concepts||{}).length") == 0)
    # Home points at the first lesson instead of a board
    try: page.wait_for_selector('.learnfirst', timeout=8000)
    except Exception: pass
    check(P + 'Home offers the next lesson on a fresh profile', page.locator('.learnfirst').count() == 1 and page.locator('.warmboard').count() == 0 and 'learn something new' in page.locator('.home-head h1').inner_text().lower(), page.locator('.home').inner_text()[:200])
    skip_placement(page)
    # no queue serves anything untaught
    bad = page.evaluate("""()=>{const {app,core,store}=window.__gm;const g=app.game(),gs=store.gameState('chess');
      const qs=[core.buildQueue({game:g,gameState:gs,now:Date.now(),length:50,seed:1}),core.buildQueue({game:g,gameState:gs,now:Date.now(),length:50,moduleId:'m1',seed:2}),core.rushQueue(g,gs,3)];
      return qs.map(q=>q.filter(id=>!core.drillReady(app.drill(g,id),gs)).length+':'+q.length)}""")
    check(P + 'quick, learning and rush queues are empty before anything is taught', all(b.split(':')[0] == '0' for b in bad), str(bad))
    # Start session on a fresh profile: the learn-first card, not a dead end
    page.get_by_role('button', name='Start session').first.click()
    page.wait_for_selector('.learnfirst')
    t = page.locator('.learnfirst').inner_text()
    check(P + 'Start session shows the learn-first card with the next concept', 'learn a concept first' in t and 'The fork' in t, t.replace('\n', ' | '))
    page.get_by_role('button', name='Start the lesson').click(); page.wait_for_selector('.motif h1')
    check(P + 'the learn-first button opens the teaching step', page.locator('.motif h1').inner_text() == 'The fork')
    # the module page lists concepts, the first unlearned marked Next
    page.evaluate("window.__gm.app.go('lesson',{moduleId:'m1',from:'home'})"); page.wait_for_selector('.concepts .motifrow')
    rows = page.locator('.concepts .motifrow')
    first = rows.first.inner_text()
    check(P + 'module page lists concepts with status and marks the first Next', 'Not learned yet' in first and 'Next' in first and page.locator('.concepts .nextchip').count() == 1, first.replace('\n', ' | '))
    check(P + 'module page offers no practice before anything is learned', page.get_by_role('button', name="Practice what you've learned").count() == 0 and page.get_by_role('button', name='Practice this module').count() == 0)
    # teaching step -> drills: every served drill belongs to the taught concept
    rows.first.click(); page.wait_for_selector('.motif h1')
    page.get_by_role('button', name='Practice this pattern (10 puzzles)').click()
    page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    info = page.evaluate("""()=>{const {app,store}=window.__gm;const gs=store.gameState('chess');
      return {taught:Object.keys(gs.concepts||{}),total:app.session.total,kind:app.session.kind,concept:app.params.concept}}""")
    check(P + 'teaching marks the concept learned', info['taught'] == ['fork'], str(info))
    served = []
    for i in range(12):
        d = cur(page)
        if not d: break
        served.append(d['id']); solve_puzzle(page, mobile)
        if not click_next_fast(page): break
    page.wait_for_selector('.summary', timeout=8000)
    off = page.evaluate("(ids)=>ids.filter(id=>window.__gm.app.drill(window.__gm.app.game(),id).conceptId!=='fork').length", served)
    check(P + 'the session serves only drills of the taught concept', len(served) == info['total'] and len(served) > 0 and off == 0 and info['concept'] == 'fork', f'{served} {info}')
    # quick work is gated to what was taught
    later = page.evaluate("""()=>{const {app,core,store}=window.__gm;const g=app.game(),gs=store.gameState('chess');
      const q=core.buildQueue({game:g,gameState:gs,now:Date.now(),length:50,seed:5});return {n:q.length,off:q.filter(id=>!app.drill(g,id).conceptIds.every(c=>gs.concepts[c])).length}}""")
    check(P + 'after one concept, quick sessions serve only taught material', later['off'] == 0, str(later))
    nb = page.get_by_role('button', name='Next concept:')
    check(P + 'the summary of a concept session offers the next concept', nb.count() == 1 and 'The pin' in nb.inner_text(), nb.inner_text() if nb.count() else 'none')
    nb.click(); page.wait_for_selector('.motif h1')
    check(P + 'Next concept opens its teaching step', page.locator('.motif h1').inner_text() == 'The pin')
    # a card concept: text, worked example, drills
    page.evaluate("window.__gm.app.teach('m3-lucena',{from:'home'})"); page.wait_for_selector('.concept h1')
    page.wait_for_timeout(500)
    check(P + 'a card concept shows its text, a worked example and the drill button', page.locator('.concept h1').inner_text() and page.locator('.concept .lessonboard svg').count() >= 1 and page.get_by_role('button', name='Start drills on this concept').count() == 1)
    page.get_by_role('button', name='Start drills on this concept').click(); page.wait_for_selector('.sess', timeout=8000)
    info = page.evaluate("""()=>{const {app,store}=window.__gm;const g=app.game(),gs=store.gameState('chess');const s=app.session;const d=s.current();
      return {n:s.total,cur:d&&d.conceptId,taught:!!(gs.concepts||{})['m3-lucena']}}""")
    check(P + 'a card concept serves its own drills once taught', info['taught'] and info['n'] > 0 and info['cur'] == 'm3-lucena', str(info))
    # an opening concept without a lesson screen yet still has a page
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    oid = page.evaluate("window.__gm.app.game().concepts.find(c=>c.kind==='opening').id")
    page.evaluate("(id)=>window.__gm.app.teach(id,{from:'home'})", oid); page.wait_for_selector('.opening .op-tabs')
    check(P + 'an opening concept opens the opening pages, with a Test', page.locator('.opening .op-tabs button', has_text='Test').count() == 1 and page.locator('.op-overview').count() == 1)
    ids = page.evaluate("window.__gm.app.game().drills.filter(d=>d.moduleId==='m1'&&d.conceptIds&&d.conceptIds.length).slice(0,40).map(d=>d.id)")
    check(P + 'no console errors (concepts)', not errors, '; '.join(errors[:3]))
    ctx.close()
    # an existing profile: items seen before concepts existed, nothing taught -> drills come back after the first load
    errors = []
    ctx = new_ctx(browser, vp, taught=False)
    ctx.add_init_script(("(()=>{const ids=%s;const g=Storage.prototype.getItem;Storage.prototype.getItem=function(k){const v=g.call(this,k);"
        "if(k==='gamemaster.v1'&&v===null){const it={};ids.forEach(i=>it[i]={interval:1,ease:2.5,due:1,seen:3,correct:2,updatedAt:1});"
        "return JSON.stringify({schema:1,activeProfile:'Chris',updatedAt:1,profiles:{Chris:{prefs:{},sessions:[],games:{chess:{items:it}}}}})}return v}})()") % json.dumps(ids))
    page = new_page(ctx, errors)
    page.goto(URL); page.wait_for_selector('.home'); wait_libs(page); page.wait_for_timeout(500)
    page.reload(); page.wait_for_selector('.home'); wait_libs(page)
    got = page.evaluate("""()=>{const {app,core,store}=window.__gm;const g=app.game(),gs=store.gameState('chess');
      return {taught:Object.keys(gs.concepts||{}).length,q:core.buildQueue({game:g,gameState:gs,now:Date.now(),length:10,seed:1}).length,due:core.dueCount(g,gs,Date.now()),rush:core.rushQueue(g,gs,1).length}}""")
    check(P + 'a profile with history before concepts gets its drills back after reload', got['taught'] > 0 and got['q'] > 0 and got['due'] > 0 and got['rush'] > 0, str(got))
    check(P + 'no console errors (concepts, existing profile)', not errors, '; '.join(errors[:3]))
    ctx.close()

def run_functional(browser, vp):
    mobile = vp == 'phone'
    P = vp + ': '
    errors = []
    ctx = new_ctx(browser, vp)
    page = new_page(ctx, errors)
    page.goto(URL)
    page.wait_for_selector('.home', timeout=15000)
    wait_libs(page)
    check(P + 'boots, libs load', page.evaluate("window.__gm.app.libs.status") == 'ok', page.evaluate("String(window.__gm.app.libs.error)"))
    check(P + 'home subtitle before placement says Placement, 15 puzzles', 'Placement, 15 puzzles, about 8 minutes' in page.locator('.primary-pill').first.inner_text(), page.locator('.primary-pill').first.inner_text().replace('\n', ' '))
    check(P + 'home: warm-up board, start pill and rows, no module map', page.locator('.warmboard svg.cm-chessboard').count() == 1 and page.locator('.rows .row').count() >= 4 and page.locator('.home .mod').count() == 0, str(page.locator('.rows .row').count()))
    # placement starts on first session
    page.get_by_role('button', name='Start session').first.click()
    page.wait_for_selector('text=Find your starting level')
    page.get_by_role('button', name='Start placement').click()
    page.wait_for_selector('.sess .cm-chessboard, .sess svg', timeout=8000)
    check(P + 'placement starts on first session', page.locator('.crumb').inner_text() == 'Placement' and '1 of 15' in page.locator('.count').inner_text(), page.locator('.count').inner_text())
    # solve by tapping
    try:
        solve_puzzle(page, mobile)
        check(P + 'puzzle solved by tapping, feedback is green', True)
        page.get_by_role('button', name='Next').click()
        page.wait_for_function("document.querySelector('.count').textContent.startsWith('2 of')", timeout=5000)
        check(P + 'session advances after Next', True)
    except Exception as e:
        check(P + 'puzzle solved by tapping / advances', False, repr(e)[:200]); shot(page, f'debug-{vp}-solve')
    try:
        d = cur(page)
        if d['type'] in ('tactic', 'mate'):
            wrong_move(page, mobile)
            fb = page.locator('.feedback.no').inner_text()
            check(P + 'wrong move shows red feedback and the solution', 'Not quite' in fb and "puzzle\u2019s line" in fb, fb.replace('\n', ' | ')[:120])
            r = page.evaluate("()=>{const q=s=>document.querySelector(s).getBoundingClientRect();return {gap:q('.feedback').top-q('.sess-board').bottom,actBottom:q('.sess-actions').bottom,vh:innerHeight,fbBottom:q('.feedback').bottom,actTop:q('.sess-actions').top}}")
            if mobile:
                check(P + 'feedback card sits directly under the board', 0 <= r['gap'] <= 30, str(r))
                # the action row is sticky: when feedback is taller than the screen it floats over it until scrolled; measure at the end of the page
                page.evaluate("()=>window.scrollTo(0, document.documentElement.scrollHeight)"); page.wait_for_timeout(150)
                r = page.evaluate("()=>{const q=s=>document.querySelector(s).getBoundingClientRect();return {actBottom:q('.sess-actions').bottom,vh:innerHeight,fbBottom:q('.feedback').bottom,actTop:q('.sess-actions').top}}")
                check(P + 'spacer sits between feedback card and Hint/Next row', r['actTop'] >= r['fbBottom'] - 0.5 and r['actBottom'] <= r['vh'] + 1, str(r))
                page.evaluate("()=>window.scrollTo(0,0)")
            why = page.evaluate("()=>{const w=document.querySelector('.why');const d=window.__gm.app.session.current();return {label:w.querySelector('.eyebrow')?w.querySelector('.eyebrow').textContent:null,text:w.querySelector('p')?w.querySelector('p').textContent:'',tag:d.tags[0]}}")
            first = why['tag'].lower()
            check(P + 'why box is labelled From the lesson and shows the matching paragraph', (why['label'] or '').startswith('From the lesson · ') and len(why['text']) > 40, f"{why['label']} | tag={why['tag']} | {why['text'][:60]}")
            shot(page, f'debug-{vp}-wrong')
    except Exception as e:
        check(P + 'wrong move', False, repr(e)[:200]); shot(page, f'debug-{vp}-wrong')
    # end -> summary
    page.get_by_role('button', name='Leave session').click()
    page.get_by_role('button', name='End and see summary').click()
    page.wait_for_selector('.summary', timeout=5000)
    check(P + 'summary shows after ending a partial placement (nothing changed)', 'Placement not finished' in page.locator('.summary').inner_text(), page.locator('.summary h1').inner_text())
    page.get_by_role('button', name='Continue').click()
    page.wait_for_selector('.home')
    skip_placement(page)
    # quick session + reload mid-way -> Resume
    page.get_by_role('button', name='Start session').first.click()
    page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    page.wait_for_timeout(500)
    try:
        solve_puzzle(page, mobile)
        page.get_by_role('button', name='Next').click()
        page.wait_for_function("document.querySelector('.count').textContent.startsWith('2 of')", timeout=5000)
    except Exception as e:
        check(P + 'quick session first item', False, repr(e)[:150])
    page.wait_for_timeout(300)
    page.reload()
    page.wait_for_selector('.home', timeout=15000)
    resume = page.get_by_role('button', name='Resume session')
    check(P + 'reload mid-session offers Resume', resume.count() == 1, resume.first.inner_text() if resume.count() else 'none')
    if resume.count():
        resume.click(); page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
        check(P + 'resume continues at the same item', page.locator('.count').inner_text().startswith('2 of'), page.locator('.count').inner_text())
    # settings export -> import
    page.evaluate("window.__gm.app.go('settings')")
    page.wait_for_selector('.settings')
    page.get_by_role('button', name='Copy export').click()
    page.wait_for_function("document.querySelector('textarea[aria-label=\"Exported data\"]').value.length>50")
    exp = page.locator('textarea[aria-label="Exported data"]').input_value()
    n1 = len(json.loads(exp)['profiles']['Chris']['games']['chess']['attempts'])
    page.locator('textarea[aria-label="Paste exported data"]').fill(exp)
    page.get_by_role('button', name='Import and merge').click()
    page.wait_for_selector('text=Imported and merged')
    page.get_by_role('button', name='Copy export').click()
    exp2 = json.loads(page.locator('textarea[aria-label="Exported data"]').input_value())
    n2 = len(exp2['profiles']['Chris']['games']['chess']['attempts'])
    check(P + 'settings export -> import round trip (merge keeps attempts)', n1 == n2 and n1 > 0, f'{n1} -> {n2}')
    bad = page.locator('textarea[aria-label="Paste exported data"]')
    bad.fill('not json'); page.get_by_role('button', name='Import and merge').click()
    check(P + 'bad import is rejected with a message', page.locator('.msg.err').count() == 1)
    # lesson card + worked example board
    page.evaluate("window.__gm.app.go('lesson',{moduleId:'m1',from:'home'})"); page.wait_for_selector('.lesson')
    page.wait_for_timeout(800)
    check(P + 'lesson card shows body and worked example board', page.locator('.lesson p').count() > 3 and page.locator('.lessonboard svg').count() >= 1)
    # learning session: lesson first, then drills
    page.evaluate("window.__gm.app.go('train')"); page.wait_for_selector('.settings')
    page.get_by_role('button', name='Start learning session').click()
    page.wait_for_selector('.lesson'); page.get_by_role('button', name='Start drills').click()
    page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    check(P + 'learning session shows lesson then drills', 'of' in page.locator('.count').inner_text(), page.locator('.count').inner_text())
    # test game toggle (shell hosts a second game with no shell edits)
    page.evaluate("window.__gm.app.go('settings')"); page.wait_for_selector('.settings')
    page.get_by_role('switch', name='Show test game').click()
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    page.get_by_role('button', name='Coin flip').click(); page.wait_for_selector('.home')
    # multi-game fixes (Study book, 2026-12-14): placement, the Review row and the Puzzle band come from the game
    cf = page.evaluate("""()=>({rows:[...document.querySelectorAll('.home .rows .row')].map(r=>r.textContent),
      start:(document.querySelector('.home .primary-pill')||{}).textContent||'',
      nav:[...document.querySelectorAll('.topnav button')].map(b=>b.textContent)})""")
    check(P + 'coin flip: no Review row, no placement, no Review in the top bar',
          not any('Review' in r or 'PGN' in r for r in cf['rows']) and 'Placement' not in cf['start'] and 'Review a game' not in cf['nav'], str(cf))
    page.evaluate("window.__gm.app.go('settings')"); page.wait_for_selector('.settings')
    check(P + 'coin flip: Settings has no Puzzle band or Redo placement',
          page.get_by_text('Puzzle band').count() == 0 and page.get_by_role('button', name='Redo placement').count() == 0)
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    page.get_by_role('button', name='Start session').first.click()
    page.wait_for_selector('.sess button:has-text("Heads")', timeout=5000)
    page.get_by_role('button', name='Heads').click()
    page.wait_for_selector('.feedback:not([hidden])')
    check(P + 'dummy second game registers and plays', True)
    page.evaluate("window.__gm.app.go('settings')"); page.wait_for_selector('.settings')
    page.get_by_role('switch', name='Show test game').click()
    # rush
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    page.get_by_role('button', name='Rush').first.click()
    page.wait_for_selector('.clock', timeout=8000)
    t1 = page.locator('.clock').inner_text(); page.wait_for_timeout(2200); t2 = page.locator('.clock').inner_text()
    check(P + 'rush starts and counts down', t1 != t2 and t2 < t1, f'{t1} -> {t2}')
    check(P + 'no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

def run_cdn_blocked(browser, vp):
    P = vp + ': '
    errors = []
    ctx = new_ctx(browser, vp, block=True)
    page = new_page(ctx, errors)
    page.goto(URL)
    page.wait_for_selector('.errpanel', timeout=25000)
    txt = page.locator('.errpanel').first.inner_text()
    check(P + 'CDN blocked shows library error, not a blank page', "Couldn't load the chess libraries" in txt)
    check(P + 'libs blocked: home shows the error panel and the rows, no board', page.locator('.home .rows .row').count() >= 4 and page.locator('.home .warmboard svg').count() == 0)
    page.evaluate("window.__gm.app.go('settings')"); page.wait_for_selector('.settings')
    check(P + 'shell (settings) still usable with libs blocked', page.locator('.setrow').count() > 3)
    page.evaluate("window.__gm.app.go('progress')"); page.wait_for_selector('.settings')
    check(P + 'shell (progress) still usable with libs blocked', page.locator('.card').count() > 2)
    ctx.close()

def run_shots(browser, vp, scheme):
    mobile = vp == 'phone'
    tag = f'{vp}-{scheme}'
    errors = []
    ctx = new_ctx(browser, vp, scheme)
    page = new_page(ctx, errors)
    page.goto(URL); page.wait_for_selector('.home'); wait_libs(page)
    skip_placement(page)
    page.wait_for_timeout(500)
    shot(page, f'{tag}-home')
    page.get_by_role('button', name='Start session').first.click()
    page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    try:
        solve_puzzle(page, mobile)
        page.get_by_role('button', name='Next').click(); page.wait_for_timeout(1200)
        wrong_move(page, mobile)
    except Exception as e:
        print('shots: drill interaction failed', repr(e)[:150])
    page.wait_for_timeout(700)
    shot(page, f'{tag}-drill')
    page.get_by_role('button', name='Leave session').click()
    page.get_by_role('button', name='End and see summary').click()
    page.wait_for_selector('.summary'); page.wait_for_timeout(300)
    shot(page, f'{tag}-summary')
    page.evaluate("window.__gm.app.go('settings')"); page.wait_for_selector('.settings'); page.wait_for_timeout(300)
    shot(page, f'{tag}-settings')
    page.evaluate("window.__gm.app.go('progress')"); page.wait_for_timeout(300)
    shot(page, f'{tag}-progress')
    check(f'shots {tag}: no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

FAKE = """(script)=>{const g=window.__gm.core.getGame('chess'); if(!g.__orig) g.__orig=g.render; window.__t={n:0,script};
 g.render=(drill,container,onResult,ctx)=>{const s=window.__gm.app.session; const retry=!!(s&&s.isRetry);
  const ok=retry?true:window.__t.script[window.__t.n++ % window.__t.script.length];
  ctx.onStatus&&ctx.onStatus('White to move'); const b=document.createElement('div'); b.textContent='fake board'; b.style.height='160px'; container.appendChild(b);
  const t=setTimeout(()=>onResult({correct:ok,timeMs:1500,detail:{feedback:{title:ok?'Correct':'Not quite',body:[ok?'Scripted correct.':'Scripted miss.']}}}),30);
  return {destroy(){clearTimeout(t);}};};}"""
RESTORE = "()=>{const g=window.__gm.core.getGame('chess'); if(g.__orig) g.render=g.__orig;}"
# like HOLD, with scoresheet data: a miss played Nf6+ where the book move was Ne7+
SHEET_HOLD = """()=>{const g=window.__gm.core.getGame('chess'); if(!g.__orig) g.__orig=g.render;
 g.render=(drill,container,onResult,ctx)=>{ctx.onStatus&&ctx.onStatus('White to move'); const b=document.createElement('div'); b.textContent='fake board'; b.style.height='160px'; container.appendChild(b);
  window.__answer=ok=>onResult({correct:ok,timeMs:ok?4000:21000,detail:{sheet:ok?{your:'Ne7+',book:'Ne7+'}:{your:'Nf6+',book:'Ne7+'},feedback:{title:ok?'Correct':'Not quite',body:['Scripted.']}}}); return {destroy(){}};};}"""

def fresh_home(browser, vp, scheme, clock=False):
    errors = []
    ctx = new_ctx(browser, vp, scheme)
    page = new_page(ctx, errors)
    if clock: page.clock.install()
    page.goto(URL); page.wait_for_selector('.home'); wait_libs(page)
    skip_placement(page)
    return ctx, page, errors

def run_learning(browser, vp, scheme):
    P = f'{vp}-{scheme}: '
    ctx, page, errors = fresh_home(browser, vp, scheme)
    script = [True] * 10 + [True, False, False, True, False, False, True, False, False, False]
    page.evaluate(FAKE, script)
    page.evaluate("window.__gm.app.go('train')"); page.wait_for_selector('.settings')
    page.get_by_role('button', name='Start learning session').click()
    page.wait_for_selector('.lesson'); page.get_by_role('button', name='Start drills').click()
    saw_fatigue = saw_cp = False; cp_text = ''
    for i in range(60):
        page.wait_for_selector('.feedback:not([hidden]), .summary', timeout=8000)
        if page.locator('.summary').count(): break
        if page.locator('.fatigue').count() and not saw_fatigue:
            saw_fatigue = True; shot(page, f'fatigue-{vp}-{scheme}')
        page.locator('.sess-actions .btn.primary').click()
        page.wait_for_timeout(120)
        if page.locator('.dialog h2', has_text='Checkpoint').count() and not saw_cp:
            saw_cp = True; cp_text = page.locator('.dialog').inner_text().replace('\n', ' ')
            shot(page, f'checkpoint-{vp}-{scheme}')
            page.get_by_role('button', name='Keep going').click()
    check(P + 'fatigue note appears when last-10 accuracy drops', saw_fatigue)
    check(P + 'checkpoint card at 20 items shows accuracy so far', saw_cp and '20 items' in cp_text and '%' in cp_text, cp_text[:90])
    page.wait_for_selector('.summary', timeout=8000)
    page.evaluate(RESTORE)
    txt = page.locator('.summary').inner_text()
    check(P + 'learning summary: full breakdown headings', all(k in txt for k in ['Accuracy by block of 10', 'Coming back', 'Missed items', 'Average time', 'mastered']), txt[:60].replace('\n', ' '))
    check(P + 'learning summary: accuracy blocks chart', page.locator('.blocks .col').count() >= 2, str(page.locator('.blocks .col').count()))
    check(P + 'learning summary: fatigue note beside chart', 'dropped late' in txt)
    check(P + 'learning summary: Coming back lists return days', page.locator('.sumcard .coming li .when').count() >= 1, page.locator('.sumcard').inner_text()[:200])
    check(P + 'learning summary: mastery change shown', '% to ' in page.locator('.sumcard .mastery').inner_text(), page.locator('.sumcard').inner_text().replace('\n', ' ')[-120:])
    check(P + 'learning summary: scoresheet on a clipboard', page.locator('.clipboard .scoresheet tr.sheet-row').count() >= 10)
    minis = page.locator('.missed button')
    check(P + 'learning summary: missed items on mini boards', minis.count() >= 1 and page.locator('.missed .mini svg').count() >= 1, str(minis.count()))
    page.wait_for_timeout(400)
    page.screenshot(path=os.path.join(SHOTS, f'learning-summary-{vp}-{scheme}.png'), full_page=True)
    minis.first.click(); page.wait_for_selector('.overlay .cm-chessboard', timeout=6000)
    check(P + 'missed mini board replays the drill in a dialog', True)
    page.get_by_role('button', name='Close').click()
    check(P + 'learning flow: no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

def run_rush_end(browser, vp, mode):
    P = f'{vp}: rush ({mode}): '
    ctx, page, errors = fresh_home(browser, vp, 'dark' if vp == 'phone' else 'light', clock=(mode == 'clock'))
    page.evaluate(FAKE, [True, True, False, False, False] if mode == 'misses' else [True])
    page.get_by_role('button', name='Rush').first.click()
    page.wait_for_selector('.clock')
    if mode == 'misses':
        page.wait_for_selector('.summary', timeout=20000)
    else:
        page.wait_for_function("document.querySelector('.score').textContent==='You, 3 solved'", timeout=20000)
        t0 = page.locator('.clock').inner_text()
        page.clock.fast_forward(182000)
        page.wait_for_selector('.summary', timeout=8000)
        check(P + 'clock was running before expiry', t0 != '', t0)
    h1 = page.locator('.summary h1').inner_text()
    check(P + 'ends and shows a new record', h1 == 'New rush record.', h1)
    check(P + 'trophy moment appears on new record', page.locator('.trophy').count() == 1)
    page.wait_for_timeout(300); shot(page, f'rush-end-{vp}-{mode}-trophy')
    page.get_by_role('button', name='Nice').click(); page.wait_for_timeout(200)
    score = page.locator('.rush-end').get_attribute('data-score')
    check(P + 'rush end has no stat tiles', page.locator('.summary .stat').count() == 0)
    check(P + 'score on summary', score == ('2' if mode == 'misses' else score) and int(score) >= 2, score)
    if mode == 'misses':
        rv = page.evaluate("""()=>{const s=(window.__gm.app.params||{}).session; const miss=(s&&s.results||[]).filter(r=>!r.correct&&!r.retry);
          const items=[...document.querySelectorAll('.rush-review .rr-item')];
          const d=window.__gm.app.drill(window.__gm.app.game(), miss[0].drillId); const info=window.__gm.app.game().describeMotifExample({fen:d.payload.fen,moves:d.payload.moves});
          return {n:items.length,miss:miss.length,line:(items[0]&&items[0].querySelector('.rr-line')||{}).textContent||'',want:info?info.line:'',board:items.length&&items[0].querySelectorAll('.gm-board, svg, canvas').length>0};}""")
        check(P + 'review lists every miss with the right full line', rv['n'] == rv['miss'] and rv['n'] >= 1 and rv['want'] != '' and rv['line'].startswith('The line: ') and len(rv['line'].split()) - 2 == len(rv['want'].split()) and rv['line'].split()[-1][1:] == rv['want'].split()[-1][1:], str(rv))
    shot(page, f'rush-end-{vp}-{mode}')
    check(P + 'no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

def run_open_ended(browser, vp):
    P = f'{vp}: '
    ctx, page, errors = fresh_home(browser, vp, 'light')
    page.evaluate(FAKE, [True])
    page.evaluate("window.__gm.app.go('train')"); page.wait_for_selector('.settings')
    page.get_by_role('button', name='Open', exact=True).click()
    page.get_by_role('button', name='Start learning session').click()
    page.wait_for_selector('.lesson'); page.get_by_role('button', name='Start drills').click()
    page.wait_for_selector('.feedback:not([hidden])')
    check(P + 'open-ended header counts items done', 'done' in page.locator('.count').inner_text(), page.locator('.count').inner_text())
    page.locator('.sess-actions .btn.primary').click(); page.wait_for_timeout(200)
    page.reload(); page.wait_for_selector('.home'); wait_libs(page)
    btn = page.get_by_role('button', name='Resume session')
    check(P + 'open-ended flag survives reload (Resume label)', btn.count() == 1 and 'done' in btn.inner_text(), btn.first.inner_text() if btn.count() else 'none')
    btn.click(); page.wait_for_selector('.sess')
    check(P + 'open-ended flag survives resume (header)', 'done' in page.locator('.count').inner_text(), page.locator('.count').inner_text())
    ctx.close()

def run_late_claude(browser):
    errors = []
    ctx = browser.new_context(color_scheme='light', **VIEWPORTS['desktop'])
    route_cdn(ctx)
    ctx.add_init_script("""(()=>{const store={};window.__fakeDb=store;
      setTimeout(()=>{window.claude={use:async n=>{
        if(n==='user') return {id:async()=>'u-test'};
        if(n==='db') return {doc:p=>({get:async()=>({exists:p in store,data:()=>JSON.parse(JSON.stringify(store[p]))}),set:async d=>{store[p]=JSON.parse(JSON.stringify(d));}})};
        return null;}};},1500);})();""")
    page = new_page(ctx, errors)
    page.goto(URL); page.wait_for_selector('.home', timeout=15000)
    early = page.evaluate("window.__gm.store.syncStatus")
    page.wait_for_function("window.__gm.store.syncStatus==='synced'", timeout=15000)
    check('claude defined 1.5 s after load: first paint not blocked, store reaches synced', early != 'synced', f'early={early}')
    page.evaluate("window.__gm.app.go('settings')"); page.wait_for_selector('.settings')
    check('late claude: Settings shows Account sync on', 'Account sync on' in page.locator('.note').first.inner_text())
    # a write reaches the fake db
    page.evaluate("window.__gm.app.setPref('calm', true); window.__gm.store.saveNow()")
    page.wait_for_function("Object.keys(window.__fakeDb).length>0", timeout=8000)
    check('late claude: writes reach the fake db', True, str(page.evaluate("Object.keys(window.__fakeDb).length")) + ' docs')
    check('late claude: no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

def click_next_fast(page):
    page.wait_for_selector('.feedback:not([hidden]), .summary', timeout=8000)
    if page.locator('.summary').count(): return False
    page.locator('.sess-actions .btn.primary').click(); return True

def run_lesson_caption(browser, vp):
    # The worked example's caption explains the answer: hidden until the last move, shown once.
    P = f'{vp}: lesson caption: '
    ctx, page, errors = fresh_home(browser, vp, 'light')
    page.evaluate("window.__gm.app.go('lesson', {moduleId: 'm1'})"); page.wait_for_selector('.lessonboard .gm-ctrls')
    text = page.evaluate("window.__gm.core.getGame('chess').modules.find(m=>m.id==='m1').lessonCard.example.caption")
    # number of visible elements on the lesson screen whose text is exactly the caption
    visible = lambda: page.evaluate(
        "(t)=>[...document.querySelectorAll('.lesson *')].filter(e=>e.childElementCount===0&&e.textContent===t&&e.offsetParent!==null).length", text)
    check(P + 'hidden at the start position', visible() == 0, visible())
    nxt = page.get_by_role('button', name='Next move')
    steps, early = 0, []
    while not nxt.is_disabled() and steps < 30:
        if steps and visible(): early.append(steps)
        nxt.click(); steps += 1; page.wait_for_timeout(50)
    check(P + 'hidden before the last move', not early, f'visible at steps {early}')
    check(P + 'shown exactly once at the last move', visible() == 1, f'{visible()} after {steps} steps')
    page.get_by_role('button', name='Back to the start').click(); page.wait_for_timeout(50)
    check(P + 'hidden again after going back to the start', visible() == 0, visible())
    check(P + 'no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

def run_fixes(browser, vp):
    P = f'{vp}: '
    # 6 + 8: fixed-length learning has no checkpoint after item 20; "Another round" keeps the module
    ctx, page, errors = fresh_home(browser, vp, 'light')
    page.evaluate(FAKE, [True])
    page.evaluate("window.__gm.app.go('train')"); page.wait_for_selector('.settings')
    page.get_by_role('button', name='Start learning session').click()
    page.wait_for_selector('.lesson'); page.get_by_role('button', name='Start drills').click()
    cps = 0
    for i in range(30):
        if not click_next_fast(page): break
        page.wait_for_timeout(60)
        if page.locator('.dialog h2', has_text='Checkpoint').count():
            cps += 1; page.get_by_role('button', name='Keep going').click()
    page.wait_for_selector('.summary', timeout=8000)
    check(P + 'no checkpoint dialog after the final item of a 20-item session', cps == 0, f'checkpoints={cps}')
    page.get_by_role('button', name='Another round').click(); page.wait_for_selector('.settings')
    check(P + 'Another round after a learning session keeps the module', page.evaluate("window.__gm.app.params.moduleId") == 'm1', str(page.evaluate("window.__gm.app.params.moduleId")))
    page.evaluate("window.__gm.app.go('lesson',{moduleId:'m1',from:'home'})"); page.wait_for_selector('.lesson')
    page.get_by_role('button', name="Practice what you've learned").click(); page.wait_for_selector('.sess')
    for i in range(30):
        if not click_next_fast(page): break
    page.wait_for_selector('.summary', timeout=8000)
    page.get_by_role('button', name='Another round').click(); page.wait_for_selector('.sess')
    mod = page.evaluate("window.__gm.app.session.moduleId||window.__gm.app.params.moduleId")
    check(P + "Another round after Practice what you've learned keeps the module", mod == 'm1', str(mod))
    ctx.close()

    # 9: leaving a rush through the nav ends it and logs session + high score
    ctx, page, errors = fresh_home(browser, vp, 'light')
    page.evaluate(FAKE, [True])
    page.get_by_role('button', name='Rush').first.click(); page.wait_for_selector('.clock')
    page.wait_for_function("document.querySelector('.score').textContent==='You, 2 solved'", timeout=15000)
    if vp == 'desktop': page.locator('.topnav button', has_text='Progress').click()
    else: page.get_by_role('button', name='Leave session').click(); page.get_by_role('button', name='End run').click()
    page.wait_for_timeout(600)
    st = page.evaluate("({s:window.__gm.store.profile().sessions.filter(x=>x.kind==='rush').length,h:window.__gm.store.gameState('chess').rush.high})")
    check(P + 'leaving a rush ends it: session logged and high score saved', st['s'] == 1 and st['h'] >= 2, str(st))
    ctx.close()

    # 10: storage notes (quota error)
    errors = []
    ctx = new_ctx(browser, vp)
    ctx.add_init_script("const _s=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='gamemaster.v1'&&window.__quota)throw new Error('quota');return _s.call(this,k,v)};")
    page = new_page(ctx, errors); page.goto(URL); page.wait_for_selector('.home'); wait_libs(page)
    page.evaluate("window.__quota=true; window.__gm.app.setPref('calm', true); window.__gm.store.saveNow(); window.__gm.app.go('home')")
    page.wait_for_selector('.home')
    check(P + "local save failure shows a persistent note on Home", "Couldn't save on this device" in page.locator('.home').inner_text())
    page.evaluate("window.__gm.app.go('settings')"); page.wait_for_selector('.settings')
    check(P + "local save failure shows a note on Settings", "Couldn't save on this device" in page.locator('.settings').inner_text())
    # 11: tap targets
    small = page.evaluate("[...document.querySelectorAll('.seg button,.switch,.btn')].filter(e=>e.getBoundingClientRect().height<43.5).map(e=>e.className+':'+e.textContent+':'+e.getBoundingClientRect().height)")
    check(P + 'Settings seg buttons, switches and buttons are at least 44 px tall', not small, str(small[:4]))
    ctx.close()

    # 11b: phone session page does not scroll; 7: mini boards destroyed on Home re-render
    ctx, page, errors = fresh_home(browser, vp, 'light')
    page.get_by_role('button', name='Start session').first.click(); page.wait_for_selector('.sess .cm-chessboard')
    page.wait_for_timeout(600)
    sc = page.evaluate("({sh:document.documentElement.scrollHeight,ih:innerHeight})")
    if vp == 'phone': check(P + 'session page does not scroll at rest', sc['sh'] <= sc['ih'] + 1, str(sc))
    ctx.close()

# A fake renderer that waits: window.__answer(ok) gives the result, so the screen can be read before the attempt.
HOLD = """()=>{const g=window.__gm.core.getGame('chess'); if(!g.__orig) g.__orig=g.render;
 g.render=(drill,container,onResult,ctx)=>{ctx.onStatus&&ctx.onStatus('White to move'); const b=document.createElement('div'); b.textContent='fake board'; b.style.height='160px'; container.appendChild(b);
  window.__answer=ok=>onResult({correct:ok,timeMs:1500,detail:{feedback:{title:ok?'Correct':'Not quite',body:['Scripted.']}}}); return {destroy(){}};};}"""

def run_theme_hidden(browser, vp):
    # The drill screen must not name the puzzle's theme before the attempt (a fork is half the solution);
    # it names it once the result is in. Pattern practice was started for that theme, so it keeps it.
    P = f'{vp}: theme hidden: '
    ctx, page, errors = fresh_home(browser, vp, 'light')
    page.evaluate(HOLD)
    read = r"""()=>{const a=window.__gm.app,d=a.session.current(),g=a.game(),m=g.modules.find(x=>x.id===d.moduleId);
      const ps=String(m.lessonCard.body).split(/\n\s*\n/).map(x=>x.trim()).filter(Boolean);
      const w=document.querySelector('.why p');
      const th=document.querySelector('.feedback:not([hidden]) .fb-theme');
      return {crumb:document.querySelector('.crumb').textContent,theme:th?th.textContent:'',tag:d.tags[0],why:w?w.textContent:'',p0:ps[0],status:document.querySelector('.sess-title').textContent}}"""
    for mod, word in (('m1', 'Tactics'), ('m2', 'Checkmate')):
        page.evaluate(f"window.__gm.app.go('session',{{kind:'quick',moduleId:'{mod}',length:3}})"); page.wait_for_selector('.sess .crumb')
        before = page.evaluate(read)
        check(P + f'{word} module session: crumb is the item noun, never the theme', before['crumb'] == 'Puzzle' and before['theme'] == '', str(before)[:200])
        check(P + f'{word}: why box shows the lesson opening, not the pattern paragraph, before the attempt', before['why'] == before['p0'], before['why'][:80])
        check(P + f'{word}: title line does not name the theme', 'back-rank' not in before['status'].lower() and 'smothered' not in before['status'].lower() and 'fork' not in before['status'].lower(), before['status'])
        page.evaluate("window.__answer(false)"); page.wait_for_selector('.feedback:not([hidden])')
        after = page.evaluate(read)
        check(P + f'{word}: theme named in the feedback after the attempt, crumb unchanged', after['theme'].startswith('Theme: ') and len(after['theme']) > 9 and after['crumb'] == 'Puzzle', str(after)[:200])
        page.locator('.sess-actions .btn.primary').click(); page.wait_for_timeout(150)
        nxt = page.evaluate(read)
        check(P + f'{word}: the next item hides its theme again', nxt['crumb'] == 'Puzzle' and nxt['theme'] == '', str(nxt)[:160])
        page.evaluate("window.__gm.app.session=null; window.__gm.app.go('home')"); page.wait_for_selector('.home')
    # pattern practice: the user chose the theme; the crumb is still the item noun, the feedback names it
    page.evaluate("window.__gm.app.startQuick('m1',{tag:'fork',length:3})"); page.wait_for_selector('.sess .crumb')
    c = page.locator('.crumb').inner_text()
    check(P + 'pattern practice crumb is the item noun', c == 'Puzzle', c)
    page.evaluate("window.__answer(true)"); page.wait_for_selector('.feedback:not([hidden])')
    c = page.locator('.crumb').inner_text(); th = page.locator('.feedback .fb-theme').inner_text()
    check(P + 'pattern practice: feedback names the theme, crumb unchanged', c == 'Puzzle' and th == 'Theme: Fork.', f'{c} / {th}')
    page.evaluate("window.__gm.app.session=null; window.__gm.app.go('home')"); page.wait_for_selector('.home')
    # rush: just 'Rush', before and after
    page.get_by_role('button', name='Rush').first.click(); page.wait_for_selector('.clock')
    c1 = page.locator('.crumb').inner_text()
    page.evaluate("window.__answer(true)"); page.wait_for_timeout(100)
    c2 = page.locator('.crumb').inner_text()
    check(P + 'rush crumb is just Rush', c1 == 'Rush' and c2 == 'Rush', f'{c1} / {c2}')
    page.evaluate(RESTORE)
    # the real puzzle renderer's instruction states the goal, not the pattern
    prompts = page.evaluate("""()=>{const a=window.__gm.app,g=a.game(),out={};
      for(const t of ['backRankMate','smotheredMate','fork']){const d=g.drills.find(x=>x.tags.includes(t)&&(x.type==='tactic'||x.type==='mate')&&!x.tags.some(y=>/^mateIn/.test(y)));
        if(!d) continue; const box=document.createElement('div'); document.body.appendChild(box); let got=[];
        const hd=g.render(d,box,()=>{},Object.assign(a.ctx('session'),{onStatus:(s,p)=>{got.push(p||'')}}));
        out[t]=got.join(' | '); hd&&hd.destroy&&hd.destroy(); box.remove();}
      return out}""")
    check(P + 'puzzle instructions do not name the pattern', prompts and all(v and 'back-rank' not in v.lower() and 'smothered' not in v.lower() and 'fork' not in v.lower() for v in prompts.values()), str(prompts))
    check(P + 'no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

def run_train_refresh(browser, vp):
    # The app redraws live screens on sync-status, theme and layout changes (app.refresh).
    # Choices made on the Train screen must survive that redraw.
    P = f'{vp}: train refresh: '
    ctx, page, errors = fresh_home(browser, vp, 'light')
    page.evaluate("window.__gm.app.go('train')"); page.wait_for_selector('.settings')
    pressed = lambda: page.evaluate("[...document.querySelectorAll('.seg[aria-label=Length] button')].filter(b=>b.getAttribute('aria-pressed')==='true').map(b=>b.textContent).join(',')")
    module = lambda: page.locator('select[aria-label=Module]').input_value()
    page.locator('select[aria-label=Module]').select_option('')
    page.get_by_role('button', name='Open', exact=True).click()
    page.evaluate("window.__gm.app.refresh()"); page.wait_for_selector('.settings')
    check(P + 'Open length survives a redraw', pressed() == 'Open', pressed())
    check(P + 'Mixed module survives a redraw', module() == '', repr(module()))
    page.get_by_role('button', name='40', exact=True).click()
    page.evaluate("window.__gm.app.refresh()"); page.wait_for_selector('.settings')
    check(P + '40 length survives a redraw', pressed() == '40', pressed())
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    page.evaluate("window.__gm.app.go('train')"); page.wait_for_selector('.settings')
    check(P + 'opening Train fresh starts from the defaults', pressed() == '20' and module() != '', f'{pressed()} {module()!r}')
    check(P + 'no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

def run_open_batch(browser):
    ctx, page, errors = fresh_home(browser, 'desktop', 'light')
    page.evaluate(FAKE, [True])
    page.evaluate("window.__gm.app.go('train')"); page.wait_for_selector('.settings')
    page.get_by_role('button', name='Open', exact=True).click()
    page.get_by_role('button', name='Start learning session').click()
    page.wait_for_selector('.lesson'); page.get_by_role('button', name='Start drills').click()
    for i in range(101):
        page.wait_for_selector('.feedback:not([hidden]), .summary', timeout=8000)
        if page.locator('.summary').count(): break
        page.locator('.sess-actions .btn.primary').click()
        if page.locator('.dialog h2', has_text='Checkpoint').count(): page.get_by_role('button', name='Keep going').click()
    page.wait_for_timeout(500)
    cnt = page.locator('.count').inner_text() if page.locator('.count').count() else 'none'
    check('open-ended learning builds another batch when 100 run out', page.locator('.sess').count() == 1 and not page.locator('.summary').count() and 'done' in cnt, cnt)
    check('open-ended count carries across batches', cnt.startswith('100') or int(cnt.split()[0]) >= 100, cnt)
    ctx.close()

def run_late_claude_8s(browser):
    errors = []
    ctx = browser.new_context(color_scheme='light', **VIEWPORTS['desktop']); route_cdn(ctx)
    ctx.add_init_script("""(()=>{const store={};setTimeout(()=>{window.claude={use:async n=>{
        if(n==='user') return {id:async()=>'u-test'};
        if(n==='db') return {doc:p=>({get:async()=>({exists:p in store,data:()=>JSON.parse(JSON.stringify(store[p]))}),set:async d=>{store[p]=JSON.parse(JSON.stringify(d));}})};
        return null;}};},8000);})();""")
    page = new_page(ctx, errors); page.goto(URL); page.wait_for_selector('.home', timeout=15000)
    page.wait_for_function("window.__gm.store.syncStatus==='local'||window.__gm.store.syncStatus==='offline'", timeout=9000)
    page.wait_for_function("window.__gm.store.syncStatus==='synced'", timeout=15000)
    check('window.claude arriving after 8 s: store retries and reaches synced', True)
    ctx.close()

def run_placement_resume(browser, vp):
    P = f'{vp}: '
    errors = []
    ctx = new_ctx(browser, vp); page = new_page(ctx, errors)
    page.goto(URL); page.wait_for_selector('.home'); wait_libs(page)
    page.evaluate(FAKE, [True])
    page.get_by_role('button', name='Start session').first.click(); page.wait_for_selector('text=Find your starting level')
    page.get_by_role('button', name='Start placement').click(); page.wait_for_selector('.sess')
    for i in range(3):
        if i == 2: page.evaluate(RESTORE)
        click_next_fast(page)
    page.wait_for_function("document.querySelector('.count').textContent.startsWith('4 of')")
    page.wait_for_selector('.sess .cm-chessboard'); page.wait_for_timeout(300)
    page.reload(); page.wait_for_selector('.home'); wait_libs(page)
    btn = page.get_by_role('button', name='Resume placement')
    check(P + 'reload mid-placement offers Resume placement (4 of 15)', btn.count() == 1 and '4 of 15' in btn.inner_text(), btn.first.inner_text() if btn.count() else 'none')
    btn.click(); page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    check(P + 'placement resumes at item 4', page.locator('.crumb').inner_text() == 'Placement' and page.locator('.count').inner_text().startswith('4 of 15'), page.locator('.count').inner_text())
    check(P + 'placement resume: no console errors', not errors, '; '.join(errors[:2]))
    ctx.close()

def run_fonts(browser):
    ctx = new_ctx(browser, 'phone', 'light', real_fonts=True)
    page = ctx.new_page()
    try:
        page.goto(URL); page.wait_for_selector('.home', timeout=20000); page.wait_for_timeout(4000)
        ok = page.evaluate("document.fonts.check('16px \"DM Serif Display\"') && [...document.fonts].some(f=>f.family.includes('DM Serif')&&f.status==='loaded')")
    except Exception as e:
        ok = False
    if ok:
        page.screenshot(path=os.path.join(SHOTS, 'fonts-real-phone-home.png'))
        check('real Google Fonts loaded (screenshot saved)', True)
    else:
        print('INFO real Google Fonts did not load (network blocked here); no real-font screenshot taken', flush=True)
    ctx.close()

# ---------------------------------------------------------------- builder C: tutorials, warm-up, motif lessons, practice by tag

import re
MOTIF_BLOCK = re.compile(r'<script type="application/json" id="gm-motifs">.*?</script>', re.S)
MOTIF_FIXTURE = os.path.join(ROOT, 'tests', 'fixtures', 'motif_lessons.sample.json')

def route_motifs(ctx, mode):
    """mode 'none': page without the gm-motifs block. 'fixture': page with tests/fixtures/motif_lessons.sample.json."""
    fx = json.dumps(json.load(open(MOTIF_FIXTURE))).replace('<', '\\u003c')
    def handler(route):
        r = route.fetch()
        html = MOTIF_BLOCK.sub('', r.text())
        if mode == 'fixture':
            html = html.replace('<div id="app">', '<script type="application/json" id="gm-motifs">' + fx + '</script><div id="app">', 1)
        route.fulfill(response=r, body=html)
    ctx.route(URL, handler)

def c_home(browser, vp, motifs, tutorials=False):
    ctx = new_ctx(browser, vp, tutorials=tutorials)
    route_motifs(ctx, motifs)
    errors = []
    page = new_page(ctx, errors)
    page.goto(URL); page.wait_for_selector('.home'); wait_libs(page)
    if tutorials:
        page.wait_for_selector('.dialog.tutorial')
        t = page.locator('.dialog.tutorial').inner_text()
        check(vp + ': home tour shows on first open', 'Welcome to Gamemaster' in t and 'warm-up' in t.lower() and 'Progress' in t, t.replace('\n', ' | ')[:160])
        page.get_by_role('button', name='Got it').click()
        page.evaluate("window.__gm.app.go('home')"); page.wait_for_timeout(300)
        check(vp + ': home tour does not show twice', page.locator('.dialog.tutorial').count() == 0)
    skip_placement(page)
    return ctx, page, errors

def ctap(page, mobile, sq):
    page.evaluate("document.querySelector('.motifboard').scrollIntoView({block:'center'})")
    page.wait_for_timeout(80)
    tap(page, mobile, sq)

def legal_wrong(page, ex):
    return page.evaluate("""async (a)=>{const m=await import('https://cdn.jsdelivr.net/npm/chess.js@1.4.0/dist/esm/chess.js');
      const g=new m.Chess(a.fen); const f=a.moves[0]; g.move({from:f.slice(0,2),to:f.slice(2,4),promotion:f[4]});
      return g.moves({verbose:true}).filter(x=>x.lan!==a.moves[1]&&!x.promotion&&!x.san.includes('#')).map(x=>[x.from,x.to]);}""", ex)

def run_c_features(browser, vp):
    mobile = vp == 'phone'
    P = vp + ': '
    # ---- tutorials (first-time sheets, Don't show again, Settings switch, ? buttons)
    ctx, page, errors = c_home(browser, vp, 'none', tutorials=True)
    page.get_by_role('button', name='Rush').first.click()
    page.wait_for_selector('.dialog.tutorial')
    t = page.locator('.dialog.tutorial').inner_text()
    check(P + 'Rush tutorial shows first, with numbers from constants', 'How Rush works' in t and '3 minutes' in t and 'Three misses' in t and 'easiest first' in t, t.replace('\n', ' | ')[:160])
    check(P + 'Rush has not started while the sheet is open', page.locator('.clock').count() == 0)
    small = page.evaluate("[...document.querySelectorAll('.dialog .btn')].filter(e=>e.getBoundingClientRect().height<43.5).length")
    check(P + 'tutorial buttons are at least 44 px tall', small == 0)
    page.get_by_role('button', name='Got it').click()
    page.wait_for_selector('.clock', timeout=8000)
    seen = page.evaluate("window.__gm.app.prefs().tutorialsSeen")
    check(P + 'Got it starts the run and remembers the tutorial in profile prefs', seen and seen.get('rush') is True, str(seen))
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    page.get_by_role('button', name='Rush').first.click(); page.wait_for_selector('.clock', timeout=8000)
    check(P + 'Rush tutorial does not show twice', page.locator('.dialog.tutorial').count() == 0)
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    page.get_by_role('button', name='Start session').first.click()
    page.wait_for_selector('.dialog.tutorial')
    t = page.locator('.dialog.tutorial').inner_text()
    check(P + 'quick-session tutorial explains the mix and misses', 'How a quick session works' in t and 'due' in t and 'tomorrow' in t, t.replace('\n', ' | ')[:200])
    page.get_by_role('button', name="Don't show again").click()
    page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    off = page.evaluate("window.__gm.app.prefs().tutorialsOff")
    check(P + "Don't show again starts the session and turns auto tutorials off", off is True)
    page.evaluate("window.__gm.app.go('review')"); page.wait_for_selector('.screen')
    page.wait_for_timeout(300)
    check(P + 'no first-time sheet once tutorials are off', page.locator('.dialog.tutorial').count() == 0)
    check(P + 'Review screen has a ? button', page.locator('[data-tutorial="review"]').count() == 1)
    page.locator('[data-tutorial="review"]').click(); page.wait_for_selector('.dialog.tutorial')
    check(P + '? on Review opens the review tutorial', 'How Review a game works' in page.locator('.dialog.tutorial').inner_text() and 'PGN' in page.locator('.dialog.tutorial').inner_text())
    page.get_by_role('button', name='Got it').click()
    page.evaluate("window.__gm.app.go('settings')"); page.wait_for_selector('.settings')
    sw = page.get_by_role('button', name='Show the tour again')
    check(P + 'Settings has a Show the tour again button', sw.count() == 1)
    sw.click(); page.wait_for_timeout(200)
    st = page.evaluate("({off:window.__gm.app.prefs().tutorialsOff,seen:window.__gm.app.prefs().tutorialsSeen})")
    check(P + 'Show the tour again clears what was seen and turns sheets back on', st['off'] is False and not st['seen'], str(st))
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home'); page.wait_for_selector('.dialog.tutorial')
    check(P + 'home tour appears again after the switch', 'Welcome to Gamemaster' in page.locator('.dialog.tutorial').inner_text())
    page.get_by_role('button', name='Got it').click()
    page.get_by_role('button', name='Rush').first.click(); page.wait_for_selector('.dialog.tutorial')
    check(P + 'tutorials appear again after the switch', 'How Rush works' in page.locator('.dialog.tutorial').inner_text())
    page.get_by_role('button', name='Got it').click(); page.wait_for_selector('.clock')
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    check(P + 'home has no ? buttons (help is the first-run tour)', page.locator('.home [data-tutorial]').count() == 0 and page.locator('.home .helpbtn').count() == 0)
    # placement tutorial
    page.evaluate("window.__gm.app.go('placement')"); page.wait_for_selector('.settings')
    page.evaluate("window.__gm.app.setPref('tutorialsSeen',{})")
    page.get_by_role('button', name='Start placement').click(); page.wait_for_selector('.dialog.tutorial')
    t = page.locator('.dialog.tutorial').inner_text()
    check(P + 'placement tutorial: 15 puzzles easy to hard, sets the band', '15 puzzles' in t and 'puzzle band' in t and 'redo' in t, t.replace('\n', ' | ')[:160])
    page.get_by_role('button', name='Got it').click(); page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    check(P + 'no console errors (tutorials)', not errors, '; '.join(errors[:3]))
    ctx.close()

    # ---- home: the warm-up board plays in place and counts (option A)
    ctx, page, errors = c_home(browser, vp, 'none')
    hd = page.locator('.home-head h1').inner_text()
    check(P + 'mate-in-1 warm-up heading names the side to move', re.fullmatch(r'(White|Black) mates in one\.', hd) is not None, hd)
    check(P + 'warm-up board is a real, playable board on Home', page.locator('.warmboard svg.cm-chessboard').count() == 1)
    page.evaluate(HOLD); page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.warmboard')
    prev = page.locator('.warmboard').get_attribute('data-drill')
    n0 = page.evaluate("window.__gm.store.gameState('chess').attempts.length")
    page.evaluate("window.__answer(true)"); page.wait_for_selector('.warm-result')
    info = page.evaluate("""()=>{const g=window.__gm.app.game(),gs=window.__gm.store.gameState('chess'),a=gs.activeSession,band=gs.settings.puzzleBand;
      return {n:gs.attempts.length,q:a?a.queue:[],pos:a?a.pos:-1,all:(a?a.queue:[]).map(id=>{const d=g.getDrill(id);return {t:d.tags.includes('mateIn1'),inb:d.difficulty>=band.min&&d.difficulty<=band.max}})}}""")
    check(P + 'warm-up plays in place and records one attempt', info['n'] == n0 + 1 and len(info['q']) == 5 and info['q'][0] == prev and info['pos'] == 1, str({k: info[k] for k in ('n', 'pos')}) + f' n0={n0} q0={info["q"][:1]} prev={prev}')
    check(P + 'warm-up queue is all mate-in-1 inside the puzzle band', all(x['t'] and x['inb'] for x in info['all']), str(info['all'])[:120])
    page.evaluate("window.__gm.app.refresh()"); page.wait_for_timeout(200)
    check(P + 'a background refresh keeps the warm-up result on Home', page.locator('.warm-result').count() == 1)
    keep = page.locator('.warm-result [data-keep]')
    check(P + 'result line offers Keep warming up (4 more)', 'Keep warming up (4 more)' in keep.inner_text(), keep.inner_text())
    keep.click(); page.wait_for_selector('.sess')
    check(P + 'Keep warming up resumes at 2 of 5', page.locator('.count').inner_text().startswith('2 of 5'), page.locator('.count').inner_text())
    page.evaluate(RESTORE)
    ctx.close()

    # ---- due reviews: the warm-up is a review
    ctx, page, errors = c_home(browser, vp, 'none')
    page.evaluate(HOLD)
    ids = page.evaluate("""()=>{const a=window.__gm.app,g=a.game(),st=window.__gm.store,gs=st.gameState('chess');
      const ds=g.drills.filter(d=>d.moduleId==='m1'&&g.eligible(d,gs.settings)).slice(0,7);
      st.update(()=>{ds.forEach((d,i)=>{gs.items[d.id]={interval:1,ease:2.5,due:Date.now()-60000*(i+1),seen:1}})});
      a.go('home');return ds.map(d=>d.id)}""")
    page.wait_for_selector('.warmboard')
    hd = page.locator('.home-head').inner_text()
    check(P + 'with due reviews the heading says A review is due and counts them', 'A review is due.' in hd and '7 due reviews' in hd, hd.replace('\n', ' | '))
    sub = page.locator('.primary-pill').inner_text()
    check(P + 'Start session subtitle counts the reviews in it', re.search(r'\d+ puzzles, \d+ of them reviews', sub) is not None, sub.replace('\n', ' | '))
    prev = page.locator('.warmboard').get_attribute('data-drill')
    page.evaluate("window.__answer(false)"); page.wait_for_selector('.warm-result')
    info = page.evaluate("""()=>{const gs=window.__gm.store.gameState('chess'),a=gs.activeSession;
      return {q:a?a.queue:[],items:Object.fromEntries(Object.entries(gs.items).map(([k,v])=>[k,v.due<=Date.now()]))}}""")
    check(P + 'due-review warm-up: a 5-item session of due reviews, starting with the shown one', len(info['q']) >= 5 and info['q'][0] == prev and all(i in ids for i in info['q']), str(info['q'])[:160])
    check(P + 'a missed warm-up says so and shows the line', 'Not this time' in page.locator('.warm-result').inner_text(), page.locator('.warm-result').inner_text())
    page.evaluate(RESTORE)
    ctx.close()

    # ---- a paused session: the home board is its next puzzle, and answering records into it (never a new session)
    ctx, page, errors = c_home(browser, vp, 'none')
    page.evaluate(HOLD)
    page.evaluate("window.__gm.app.go('session',{kind:'quick',moduleId:'m1',length:10})"); page.wait_for_selector('.sess')
    page.evaluate("window.__answer(true)"); page.wait_for_selector('.feedback:not([hidden])')
    page.locator('.sess-actions .btn.primary').click(); page.wait_for_timeout(200)
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.warmboard')
    st = page.evaluate("()=>{const a=window.__gm.store.gameState('chess').activeSession;return {id:a.id,next:a.queue[a.pos],n:a.results.length,len:a.queue.length}}")
    check(P + 'paused session: home board is its next puzzle', page.locator('.warmboard').get_attribute('data-drill') == st['next'], str(st))
    hd = page.locator('.home-head h1').inner_text()
    check(P + 'paused session: heading says which puzzle is waiting', hd == 'Puzzle 2 of 10 is waiting.', hd)
    check(P + 'paused session: primary pill resumes, Start session moves to the rows', 'Resume session (2 of 10)' in page.locator('.primary-pill').inner_text() and page.locator('.rows .row', has_text='Start session').count() == 1)
    page.evaluate("window.__answer(false)"); page.wait_for_selector('.warm-result')
    st2 = page.evaluate("()=>{const a=window.__gm.store.gameState('chess').activeSession;return {id:a.id,n:a.results.length,len:a.queue.length}}")
    check(P + 'paused session: answering on home records into it, no new session', st2['id'] == st['id'] and st2['n'] == st['n'] + 1 and st2['len'] == st['len'] + 1, f'{st} -> {st2}')
    check(P + 'paused session: continue button names the next item', 'Continue the session (3 of' in page.locator('.warm-result [data-keep]').inner_text(), page.locator('.warm-result').inner_text())
    page.evaluate(RESTORE)
    check(P + 'no console errors (home warm-up)', not errors, '; '.join(errors[:3]))
    ctx.close()

    # ---- the app works with no motif block at all
    ctx, page, errors = c_home(browser, vp, 'none')
    page.evaluate("window.__gm.app.go('lesson',{moduleId:'m1',from:'home'})"); page.wait_for_selector('.lesson')
    page.wait_for_timeout(500)
    check(P + 'without gm-motifs the lesson card still works and there is no search routine', page.locator('.lesson p').count() > 3 and page.locator('.card.routine').count() == 0)
    check(P + 'no console errors (no motif block)', not errors, '; '.join(errors[:3]))
    ctx.close()

    # ---- motif lessons (fixture), practice by tag, teaching after a miss
    ctx, page, errors = c_home(browser, vp, 'fixture')
    # Train lists the pattern lessons, so a single pattern is one tap away (not only after a session)
    page.evaluate("window.__gm.app.go('train')"); page.wait_for_selector('.train-patterns')
    names = page.evaluate("[...document.querySelectorAll('.train-patterns .motifrow .mt')].map(e=>e.textContent)")
    check(P + 'Train lists the pattern lessons by module', names == ['The fork', 'The pin'] and 'Tactics' in page.locator('.train-patterns').inner_text(), str(names))
    page.locator('.train-patterns .motifrow', has_text='The pin').click(); page.wait_for_selector('.motif')
    check(P + 'a pattern on Train opens its lesson', page.locator('.motif h1').inner_text() == 'The pin')
    # phones have the Back button; desktop hides it and uses the top nav (Train is marked current there)
    if mobile: page.get_by_role('button', name='Back').first.click()
    else: page.locator('.topnav button', has_text='Train').click()
    page.wait_for_selector('.train-patterns')
    check(P + 'back from a pattern lesson returns to Train', page.locator('.train-patterns').count() == 1)
    page.evaluate("window.__gm.app.go('lesson',{moduleId:'m1',from:'home'})"); page.wait_for_selector('.lesson')
    page.wait_for_timeout(600)
    check(P + 'lesson index keeps the lesson card at the top', page.locator('.lesson .card').first.inner_text().startswith('Lesson card') and page.locator('.lessonboard svg').count() >= 1)
    check(P + 'lesson index shows the search routine', page.locator('.card.routine').count() == 1 and page.locator('.routine-steps li').count() == 3)
    rows = page.locator('.motifrow')
    n_concepts = page.evaluate("window.__gm.app.game().conceptsFor('m1').length")
    check(P + 'lesson index lists the module\'s concepts with their status', rows.count() == n_concepts and 'Learned' in rows.first.inner_text() and 'The fork' in rows.first.inner_text(), rows.first.inner_text().replace('\n', ' | '))
    rb = rows.first.bounding_box()
    check(P + 'pattern rows are at least 44 px tall', rb['height'] >= 43.5)
    shot(page, f'c-{vp}-lesson-index')
    rows.first.click(); page.wait_for_selector('.motif h1')
    page.wait_for_selector('.motifboard .cm-chessboard', timeout=8000)
    page.wait_for_timeout(500)
    check(P + 'motif lesson shows title, body, How to spot it list', page.locator('.motif h1').inner_text() == 'The fork' and page.locator('.spotlist li').count() == 3 and 'How to spot it' in page.locator('.motif').inner_text())
    check(P + 'the routine is collapsed', page.locator('details.routine').count() == 1 and page.locator('details.routine').get_attribute('open') is None)
    st = page.locator('.motifboard .gm-statusline').inner_text()
    check(P + 'example board starts after the opponent\'s setup move, solver to move, lookFirst visible', 'to move' in st and 'look first' in page.locator('.gm-look').inner_text().lower(), st)
    fen_ok = page.evaluate("""()=>{const a=window.__gm.app,g=a.game(),mo=a.motifById(g,'fork');const d=g.describeMotifExample(mo.examples[0]);return {fen:d.startFen,solver:d.solver,sol:d.solution}}""")
    ex = page.evaluate("()=>{const mo=window.__gm.app.motifById(window.__gm.app.game(),'fork');return {fen:mo.examples[0].fen,moves:mo.examples[0].moves}}")
    shot(page, f'c-{vp}-motif')
    page.get_by_role('button', name='Try it').click(); page.wait_for_timeout(400)
    f, t2 = legal_wrong(page, ex)[0]
    ctap(page, mobile, f); page.wait_for_timeout(150); ctap(page, mobile, t2)
    page.wait_for_function("document.querySelector('.motifboard .gm-statusline').textContent.includes('not the move')", timeout=4000)
    check(P + 'Try it: a wrong move is rejected with a message and a retry', True)
    page.wait_for_function("document.querySelector('.motifboard .gm-statusline').textContent.includes('Make your move')", timeout=4000)
    mv = ex['moves']
    for i in range(1, len(mv), 2):
        u = mv[i]
        page.wait_for_timeout(700)
        ctap(page, mobile, u[:2]); page.wait_for_timeout(150); ctap(page, mobile, u[2:4])
        page.wait_for_timeout(900)
    page.wait_for_function("document.querySelector('.motifboard .gm-statusline').textContent.startsWith('Correct')", timeout=5000)
    check(P + 'Try it: the right move(s) on the board are accepted', True, page.locator('.motifboard .gm-statusline').inner_text())
    page.get_by_role('button', name='Show me').click(); page.wait_for_timeout(300)
    sb1 = page.locator('.gm-stepbox').inner_text()
    check(P + 'Show me steps through the solution with each step\'s text', 'Sample text' in sb1, sb1.replace('\n', ' | '))
    nxt = page.get_by_role('button', name='Next step')
    n_steps = len(ex['moves']) - 1
    guard = 0
    while nxt.is_enabled() and guard < 10:
        nxt.click(); page.wait_for_timeout(250); guard += 1
    check(P + 'Show me reaches the end of the line', guard >= 1 or n_steps == 1, f'clicks={guard}')
    page.locator('#motif-examples').get_by_role('button', name='Next example').click(); page.wait_for_timeout(500)
    check(P + 'second example loads', 'Example 2 of 2' in page.locator('#motif-examples h3').inner_text())
    cc = page.locator('.coachwrap').inner_text()
    check(P + 'coach panel is on the lesson screen (or says it is unavailable)', page.locator('.coachwrap .gm-coach').count() == 1, cc.replace('\n', ' | ')[:120])
    shot(page, f'c-{vp}-motif-coach')
    # practice by tag
    page.get_by_role('button', name='Practice this pattern (10 puzzles)').click()
    page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    page.wait_for_timeout(400)
    info = page.evaluate("""()=>{const a=window.__gm.app,s=a.session,g=a.game(),gs=window.__gm.store.gameState('chess');const b=gs.settings.puzzleBand;
      const avail=g.drills.filter(d=>d.moduleId==='m1'&&d.tags.includes('fork')&&g.eligible(d,gs.settings)).length;
      return {total:s.total,avail,tags:s.current().tags,crumb:document.querySelector('.crumb').textContent}}""")
    check(P + 'Practice this pattern starts a tag session of 10 (or what exists)', info['total'] == min(10, info['avail']) and 'fork' in info['tags'] and info['crumb'] == 'Puzzle', str(info))
    # miss -> tip + link
    wrong_move(page, mobile)
    fb = page.locator('.feedback.no').inner_text()
    check(P + 'a missed fork puzzle shows the lesson tip and a lesson link', 'Sample tip' in fb and 'Review the fork lesson' in fb, fb.replace('\n', ' | ')[:200])
    lb = page.locator('.feedback .linkbtn').bounding_box()
    check(P + 'lesson link is at least 44 px tall', lb['height'] >= 43.5, str(lb))
    shot(page, f'c-{vp}-miss')
    page.locator('.feedback .linkbtn').click(); page.wait_for_selector('.motif h1')
    check(P + 'the link opens the lesson, with a way back to the session', page.locator('.motif h1').inner_text() == 'The fork' and page.get_by_role('button', name='Back to your session').count() == 1)
    page.get_by_role('button', name='Back to your session').click(); page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    page.wait_for_timeout(400)
    check(P + 'back to session continues after the missed item', page.locator('.count').inner_text().startswith('2 of') or page.locator('.count').inner_text().startswith('1 of'), page.locator('.count').inner_text())
    # summary lists missed lessons
    page.get_by_role('button', name='Leave session').click(); page.get_by_role('button', name='End and see summary').click()
    page.wait_for_selector('.summary', timeout=5000)
    sm = page.locator('.summary').inner_text()
    check(P + 'summary lists the missed pattern with a lesson link', 'Lessons for what you missed' in sm and 'Review the fork lesson' in sm, sm.replace('\n', ' | ')[:240])
    page.get_by_role('button', name='Review the fork lesson').click(); page.wait_for_selector('.motif h1')
    check(P + 'summary link opens the lesson', page.locator('.motif h1').inner_text() == 'The fork')
    # fast mode: link only; rush: nothing extra
    page.evaluate("window.__gm.app.setPref('fastMode', true)")
    page.get_by_role('button', name='Practice this pattern (10 puzzles)').click(); page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    wrong_move(page, mobile)
    fb = page.locator('.feedback.no').inner_text()
    check(P + 'fast mode: link only, no tip text', 'Review the fork lesson' in fb and 'Sample tip' not in fb, fb.replace('\n', ' | ')[:160])
    page.evaluate("window.__gm.app.setPref('fastMode', false)")
    page.get_by_role('button', name='Leave session').click(); page.get_by_role('button', name='End and see summary').click(); page.wait_for_selector('.summary', timeout=5000)
    page.evaluate("window.__gm.app.startRush()"); page.wait_for_selector('.clock', timeout=8000)
    d = cur(page)
    if d and d['type'] in ('tactic', 'mate'):
        wrong_move(page, mobile, two_tries=False)
        check(P + 'rush: nothing extra after a miss', page.locator('.feedback .linkbtn').count() == 0 and page.locator('.feedback .misstip').count() == 0)
    check(P + 'no console errors (motif lessons)', not errors, '; '.join(errors[:3]))
    ctx.close()

# ===== builder B: in-app game review (engine analysis + coach panel) =====
REVIEW_BLUNDER_PGN = '[Event "t"]\n[White "Chris"]\n[Black "Opp"]\n\n1. e4 e5 2. Qh5 Nc6 3. Bc4 Nf6 4. Qxf7# 1-0'   # 3...Nf6?? allows mate in 1 (checked with the real engine)
REVIEW_GAME40 = '[White "Chris"]\n[Black "Opponent"]\n\n1. b4 h6 2. e4 d5 3. Qe2 e6 4. f4 Nc6 5. c3 dxe4 6. Qxe4 Nf6 7. Qe2 Bd6 8. d4 O-O 9. Qe4 Nxe4 10. Bc4 f5 11. Nd2 Be7 12. Nxe4 fxe4 13. Nh3 Kh7 14. O-O a5 15. b5 Na7 16. Nf2 a4 17. g3 e3 18. Bxe3 Bd6 19. d5 b6 20. Nd3 Nxb5 21. Ne5 Na3 22. Bd3+ Kg8 23. Be4 Bxe5 24. fxe5 Nc4 25. Bd4 Rxf1+ 26. Rxf1 exd5 27. Bd3 Be6 28. Rf2 c5 29. Bxc4 dxc4 30. Be3 a3 31. h3 Qd7 32. Rf1 Bxh3 33. Rf2 Kh7 34. Kh2 Bf5 35. e6 Qxe6 36. g4 Bxg4 37. Bf4 b5 38. Bxh6 Qxh6+ 39. Kg1 Qc1+ 40. Kh2 Qxc3 *'
COACH_STUB = """(()=>{window.__tool=null;window.__calls=[];
window.claude={use:async n=>{
  if(n==='sample') return async (input,opts)=>{
    window.__calls.push({input,model:opts.model,tier:opts.modelTier,tools:(opts.tools||[]).map(t=>t.name),cache:opts.cache});
    const t=opts.tools.find(x=>x.name==='legal_moves');
    const r=await t.execute({fen:'rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1'});
    window.__tool=r;
    opts.onText&&opts.onText({text:'Thinking',delta:'Thinking'});
    return {text:'Stub coach: '+r.count+' legal moves. After 3...Nf6 White mates with 4. Qxf7# (or 9. Qh8 in a side line).',truncated:false,modelApplied:'stub-model'};
  };
  return null;}};})();"""

def open_review(page, pgn):
    page.goto(URL)
    page.wait_for_selector('.home', timeout=15000)
    wait_libs(page)
    page.evaluate("window.__gm.app.go('review')")
    page.wait_for_selector('#gm-pgn-input', timeout=10000)
    page.fill('#gm-pgn-input', pgn)
    page.get_by_role('button', name='Load game').click()
    page.wait_for_selector('.gm-movelist .gm-mv', timeout=5000)

def run_review_engine(browser, vp):
    P = vp + ': review: '
    errors = []
    # --- 1. no window.claude: analysis works, coach says unavailable ---
    ctx = new_ctx(browser, vp, claude_stub=False)
    page = new_page(ctx, errors)
    open_review(page, REVIEW_BLUNDER_PGN)
    check(P + 'Analyse game button shown after loading', page.locator('#gm-ana-start').count() == 1)
    check(P + 'Stockfish GPL credit line present', 'Stockfish 19 (GPLv3), stockfishchess.org' in page.locator('.toolwrap').inner_text())
    page.click('#gm-ana-start')
    page.wait_for_selector('.gm-ana h4:has-text("Engine review")', timeout=60000)
    mv = page.locator('.gm-mv.f-blunder')
    check(P + 'blunder shows a ?? marker in the move list', mv.count() >= 1 and '??' in mv.first.inner_text(), mv.first.inner_text() if mv.count() else 'none')
    summary = page.locator('.gm-ana').inner_text()
    check(P + 'summary lists counts per side', '1 blunder' in summary and 'inaccuracy' in summary, summary.replace('\n', ' | ')[:200])
    page.click('#gm-next-b')
    page.wait_for_selector('.gm-verdict .gm-better', timeout=5000)
    vt = page.locator('.gm-verdict').inner_text()
    check(P + '"Jump to next mistake" lands on the blunder and shows "Better was"', 'Better was Qe7' in vt or 'Better was' in vt, vt.replace('\n', ' | ')[:240])
    lay = page.evaluate("""()=>{const b=document.querySelector('.gm-review .gm-board').getBoundingClientRect(), v=document.querySelector('.gm-verdict').getBoundingClientRect(), t=document.querySelector('.gm-rv-tabs').getBoundingClientRect();
      return {side: v.left >= b.right - 1 && v.top < b.bottom, below: v.top >= b.bottom - 1, tabsTop: Math.round(t.top), vh: innerHeight}}""")
    if vp == 'desktop': check(P + 'desktop: the verdict sits beside the board, the tabs start within the first screen', lay['side'] and lay['tabsTop'] < lay['vh'] + 400, str(lay))
    else: check(P + 'phone: the verdict comes right under the board', lay['below'], str(lay))
    check(P + 'engine line shown in SAN', 'Engine line:' in vt and '3... Qe7' in vt or 'Engine line: 3...' in vt, vt.replace('\n', ' | ')[:240])
    fen_before = page.evaluate("document.querySelector('.gm-board svg') ? 1 : 0")
    page.click('#gm-line-next')
    page.wait_for_selector('#gm-line-step', timeout=3000)
    st0 = page.locator('#gm-line-step').inner_text()
    try:
        page.wait_for_function("(document.querySelector('#gm-line-step')||{}).textContent.startsWith('6 of')", timeout=12000)
        auto = page.locator('#gm-line-step').inner_text()
    except Exception: auto = page.locator('#gm-line-step').inner_text() if page.locator('#gm-line-step').count() else 'gone'
    check(P + 'Show the better line plays its first six half-moves by itself', st0.startswith('Position before') and auto.startswith('6 of') and ': 3... ' in auto, st0 + ' / ' + auto)  # the engine's choice of move varies between runs
    page.wait_for_timeout(1300)
    check(P + 'autoplay stops after six', page.locator('#gm-line-step').inner_text().startswith('6 of'))
    page.keyboard.press('ArrowLeft')
    st1 = page.locator('#gm-line-step').inner_text()
    page.locator('.gm-ctrls[aria-label="Step through the game"] .gm-btn.primary').click()
    st2 = page.locator('#gm-line-step').inner_text()
    check(P + 'arrow keys and the game ◀ ▶ step the line while it is shown', st1.startswith('5 of') and st2.startswith('6 of'), st1 + ' / ' + st2)
    page.click('#gm-line-next')
    st3 = page.locator('#gm-line-step').inner_text()
    check(P + 'step past the autoplay', st3.startswith('7 of'), st3)
    page.click('#gm-line-back')
    check(P + 'Back to the game restores the verdict', page.locator('#gm-line-next').inner_text() == 'Show the better line')
    # marks still work
    page.fill('input[aria-label="Note for this move"]', 'walked into mate')
    page.get_by_role('button', name='Save note').or_(page.get_by_role('button', name='Mark this move')).first.click()
    page.click('#gm-tab-marks')
    check(P + 'mark-a-move still works, Marks tab counts it', 'walked into mate' in page.locator('.gm-marks').inner_text() and page.locator('#gm-tab-marks').inner_text() == 'Marks (1)')
    # coach panel without window.claude
    page.click('#gm-tab-coach')
    page.wait_for_selector('.gm-coach .gm-coach-note:has-text("unavailable")', timeout=15000)
    check(P + 'coach panel says unavailable when window.claude is absent', True)
    check(P + 'no Send box when the coach is unavailable', page.locator('.gm-coach textarea').count() == 0)
    shot(page, f'review-engine-{vp}')
    check(P + 'no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

    # --- 2. stubbed sample capability: the coach replies and its tool runs ---
    errors = []
    ctx = new_ctx(browser, vp, claude_stub=False)
    ctx.add_init_script(COACH_STUB)
    page = new_page(ctx, errors)
    open_review(page, REVIEW_BLUNDER_PGN)
    page.click('#gm-ana-start')
    page.wait_for_selector('.gm-ana h4:has-text("Engine review")', timeout=60000)
    page.click('#gm-next-any')
    page.click('#gm-tab-coach')
    page.wait_for_selector('.gm-coach .gm-coach-chip', timeout=8000)
    page.locator('.gm-coach-chip', has_text='Why was this move bad?').click()
    page.wait_for_selector('.gm-coach-msg.coach:has-text("Stub coach: 20 legal moves.")', timeout=8000)
    check(P + 'coach shows the sampled reply', True)
    refs = page.locator('.gm-coach-msg.coach .gm-mvref')
    rt = [refs.nth(i).inner_text() for i in range(refs.count())]
    check(P + 'coach move references spelled out ("Black’s move 3, ♘f6")', len(rt) == 3 and 'move 3, ♘f6' in rt[0] and 'move 4, ♕xf7#' in rt[1] and 'move 9' in rt[2] and '...' not in ''.join(rt), str(rt))
    check(P + 'game moves are buttons, a side-line move is not', page.locator('.gm-coach-msg.coach button.gm-mvref').count() == 2, str(page.locator('.gm-coach-msg.coach button.gm-mvref').count()))
    refs.first.click()
    check(P + 'clicking a move reference jumps the board to it', page.locator('.gm-mv.cur').get_attribute('data-ply') == '6', str(page.locator('.gm-mv.cur').get_attribute('data-ply')))
    check(P + 'coach tool ran (legal_moves returned 20 moves)', page.evaluate("window.__tool && window.__tool.count") == 20)
    check(P + 'coach shows which model answered', 'stub-model' in page.locator('.gm-coach-meta').first.inner_text())
    call = page.evaluate("window.__calls[0]")
    last = call['input'][-1]
    check(P + 'sample called with the 3 tools, Sonnet 5.5 + default tier fallback, cache off', call['tools'] == ['engine_analyse', 'play_line', 'legal_moves'] and call['model'] == 'claude-sonnet-5-5' and call['tier'] == 'default' and call['cache'] is False, str(call)[:200])
    check(P + 'prompt carries the instructions, current FEN and the engine verdict', last['role'] == 'user' and 'patient chess teacher' in last['content'] and 'Engine verdict on' in last['content'] and 'Flagged moves' in last['content'] and 'Why was this move bad?' in last['content'], last['content'][-300:])
    page.fill('.gm-coach textarea', 'And what about Qh5?')
    page.get_by_role('button', name='Send').click()
    page.wait_for_function("document.querySelectorAll('.gm-coach-msg.coach').length===2 && !document.querySelector('.gm-coach-msg.coach:last-child').innerText.includes('…')", timeout=8000)
    call2 = page.evaluate("window.__calls[1]")
    roles = [m['role'] for m in call2['input']]
    check(P + 'second call sends the whole conversation, alternating roles, ending on user', roles == ['user', 'assistant', 'user'], str(roles))
    shot(page, f'review-coach-{vp}')
    check(P + 'coach: no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

    # --- 3. a 40-move game: timing ---
    errors = []
    ctx = new_ctx(browser, vp, claude_stub=False)
    page = new_page(ctx, errors)
    open_review(page, REVIEW_GAME40)
    t0 = time.time()
    page.click('#gm-ana-start')
    page.wait_for_selector('.gm-ana h4:has-text("Engine review")', timeout=120000)
    dt = time.time() - t0
    n = page.locator('.gm-mv').count()
    flagged = page.locator('.gm-mv.f-inaccuracy, .gm-mv.f-mistake, .gm-mv.f-blunder').count()
    print(f'INFO {vp}: engine analysis of {n}-ply game took {dt:.1f} s in headless Chromium; {flagged} flagged moves', flush=True)
    check(P + f'40-move game analysed ({n} plies in {dt:.1f} s)', n == 80 and dt < 90 and flagged >= 1)
    # cached: reload the same PGN in-session -> instant result without the button
    check(P + 'the PGN box is tucked away while a game is loaded', page.locator('#gm-pgn-input').is_hidden())
    page.click('#gm-load-other')
    page.fill('#gm-pgn-input', REVIEW_GAME40)
    page.get_by_role('button', name='Load game').click()
    page.wait_for_selector('.gm-ana h4:has-text("Engine review")', state='attached', timeout=3000)
    check(P + 'analysis cached for the session (same PGN reloads with results)', True)
    check(P + 'an analysed game opens on the Coach tab', page.locator('#gm-tab-coach').get_attribute('aria-selected') == 'true')
    check(P + 'long game: no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

    # --- 4. cancel, and engine that cannot start ---
    errors = []
    ctx = new_ctx(browser, vp, claude_stub=False)
    page = new_page(ctx, errors)
    open_review(page, REVIEW_GAME40.replace('Chris', 'Cancel'))
    page.click('#gm-ana-start')
    page.wait_for_selector('#gm-ana-cancel', timeout=5000)
    page.wait_for_timeout(600)
    page.click('#gm-ana-cancel')
    page.wait_for_selector('#gm-ana-start', timeout=8000)
    check(P + 'cancel stops the analysis and offers Analyse again', 'cancelled' in page.locator('.gm-ana').inner_text().lower() and page.locator('.gm-mv.f-blunder, .gm-mv.f-mistake').count() == 0)
    ctx.close()
    ctx = new_ctx(browser, vp, claude_stub=False)
    ctx.route('**/engine/stockfish.js', lambda r: r.fulfill(status=404, body='nope'))
    page = new_page(ctx, errors)
    open_review(page, REVIEW_BLUNDER_PGN)
    page.click('#gm-ana-start')
    page.wait_for_selector('.gm-ana:has-text("couldn’t start")', timeout=20000)
    check(P + 'engine unavailable: message shown, step-through still works', True)
    page.get_by_role('button', name='Next move').click()
    check(P + 'step-through still works without the engine', 'e4' in page.locator('.gm-step').first.inner_text())
    real_errors = [e for e in errors if '404' not in e and 'stockfish' not in e.lower() and 'Failed to load resource' not in e]
    check(P + 'engine-unavailable: no unexpected console errors', not real_errors, '; '.join(real_errors[:3]))
    ctx.close()

def own_record(page):
    return page.evaluate("""()=>{const gs=window.__gm.store.gameState('chess');const ud=gs.userDrills||{};
      return Object.values(ud).map(d=>d.deleted?{deleted:true}:{id:d.id,accepted:d.payload.accepted,played:d.payload.played,fen:d.payload.fen,theme:d.payload.theme,note:d.payload.note,tags:d.tags,seen:(gs.items[d.id]||{}).seen});}""")

def play_own(page, mobile, uci):
    page.wait_for_selector('.sess .cm-chessboard, .sess svg', timeout=8000)
    page.wait_for_timeout(500)
    tap(page, mobile, uci[:2]); page.wait_for_timeout(150); tap(page, mobile, uci[2:4])

def run_own_drills(browser, vp):
    # Review a game > Make this a drill > "From your games": create, refuse a useless one, list, play right and wrong, delete.
    mobile = vp == 'phone'
    P = f'{vp}: own drills: '
    errors = []
    ctx = new_ctx(browser, vp)
    page = new_page(ctx, errors)
    open_review(page, REVIEW_BLUNDER_PGN)
    check(P + 'Make this a drill button shown, disabled at the start position', page.locator('#gm-drill-make').count() == 1 and page.locator('#gm-drill-make').is_disabled())
    # mark 3...Nf6?? with a note, then make a drill from the mark
    page.locator('.gm-mv[data-ply="6"]').click()
    page.fill('input[aria-label="Note for this move"]', 'missed the threat on f7')
    page.get_by_role('button', name='Mark this move').click()
    page.click('#gm-tab-marks')
    page.get_by_role('button', name='Make a drill from Nf6').click()
    page.wait_for_selector('#gm-drill-save', timeout=40000)
    box = page.locator('.gm-drillbox').inner_text()
    check(P + 'engine finds the best moves for the position before the move', 'Engine’s best:' in box and 'Black to move' in box and 'Engine line:' in box, box.replace('\n', ' | ')[:300])
    check(P + 'the mark\'s note is carried over', page.input_value('#gm-drill-note') == 'missed the threat on f7')
    page.select_option('#gm-drill-theme', 'backRankMate')
    page.click('#gm-drill-save')
    page.wait_for_selector('.gm-drillbox:has-text("Drill saved")', timeout=5000)
    recs = own_record(page)
    r = recs[0] if recs else {}
    check(P + 'drill stored with accepted moves, the game move, theme, note and a schedule',
          len(recs) == 1 and r.get('played') == 'g8f6' and ' b ' in r.get('fen', '') and len(r.get('accepted') or []) >= 1 and 'g8f6' not in r['accepted']
          and r.get('theme') == 'backRankMate' and r.get('tags') == ['backRankMate', 'ownGame'] and r.get('note') == 'missed the threat on f7' and r.get('seen') == 1, str(r)[:300])
    page.click('#gm-drill-make')
    page.wait_for_selector('.gm-drillbox:has-text("Already a drill")', timeout=5000)
    check(P + 'the same move cannot be saved twice', True)
    # 4.Qxf7# was the engine's top choice: no useless drill
    page.locator('.gm-mv[data-ply="7"]').click()
    check(P + 'moving to another move closes the drill panel', page.locator('.gm-drillbox').is_hidden())
    page.click('#gm-drill-make')
    page.wait_for_selector('.gm-drillbox:has-text("No drill made")', timeout=40000)
    t = page.locator('.gm-drillbox').inner_text()
    check(P + 'a move that was already best is refused with an explanation', 'nothing to drill' in t and len(own_record(page)) == 1, t.replace('\n', ' | ')[:200])

    # the list
    page.locator('.gm-mv[data-ply="6"]').click()
    page.click('#gm-drill-make')
    page.click('#gm-drill-open')
    page.wait_for_selector('.owndrills li[data-drill]', timeout=5000)
    lt = page.locator('.owndrills').inner_text()
    check(P + 'list shows the drill with game, move and note', page.locator('.owndrills li[data-drill]').count() == 1 and 'Chris vs Opp' in lt and 'Instead of 3... Nf6' in lt and 'missed the threat on f7' in lt and '1 drill' in lt, lt.replace('\n', ' | ')[:300])
    page.evaluate("window.__gm.app.go('home')")
    yr = page.locator('.rows .row', has_text='Your games')
    yr.wait_for()
    check(P + 'Home has a Your games row with its count', '1 drill' in yr.inner_text(), yr.inner_text())
    page.evaluate("window.__gm.app.go('progress')"); page.wait_for_selector('.mod.own')
    check(P + 'Progress module map shows "From your games" with its count', 'From your games' in page.locator('.mod.own').inner_text() and '1 drill' in page.locator('.mod.own').inner_text(), page.locator('.mod.own').inner_text())
    page.evaluate("window.__gm.app.go('home')"); yr.wait_for()
    yr.click()
    page.wait_for_selector('.owndrills li[data-drill]')

    # play it correctly (no placement gate: these are the user's own positions)
    page.get_by_role('button', name='Play this drill').click()
    page.wait_for_selector('.sess', timeout=8000)
    d = cur(page)
    check(P + 'Play starts a one-item session with the drill', d and d['type'] == 'ownGame' and d['total'] == 1, str(d)[:200])
    page.wait_for_timeout(400)
    before = (page.locator('.sess-title').inner_text() + ' ' + page.locator('.boardwrap').inner_text()).lower()
    check(P + 'the drill\'s own text does not name the theme before the attempt', 'back' not in before and 'mate' not in before and 'Find the best move' in page.locator('.sess-title').inner_text(), before.replace('\n', ' | ')[:200])
    check(P + 'header names the module, not the theme, before the attempt', page.locator('.crumb').inner_text() == 'Your games', page.locator('.crumb').inner_text())
    acc = r['accepted'][0]
    play_own(page, mobile, acc)
    page.wait_for_selector('.feedback.ok:not([hidden])', timeout=6000)
    check(P + 'feedback names the theme after the attempt, header unchanged', page.locator('.crumb').inner_text() == 'Your games' and page.locator('.feedback .fb-theme').inner_text() == 'Theme: Back rank mate.', page.locator('.crumb').inner_text() + ' / ' + page.locator('.feedback .fb-theme').inner_text())
    ft = page.locator('.feedback').inner_text()
    check(P + 'correct answer: engine line, game move, note, game info and theme after the attempt',
          'Engine line:' in ft and 'In the game, Black played 3... Nf6' in ft and 'Your note: missed the threat on f7' in ft and 'Chris vs Opp' in ft and 'Theme: Back-rank mate' in ft, ft.replace('\n', ' | ')[:400])
    page.locator('.sess-actions .btn.primary').click()
    page.wait_for_selector('.summary', timeout=8000)
    gs_item = page.evaluate("(id)=>window.__gm.store.gameState('chess').items[id]", r['id'])
    check(P + 'scheduled like other items (seen, interval after a correct answer)', gs_item['seen'] == 2 and gs_item['interval'] == 1, str(gs_item))

    # play it again with the game move: wrong, says what was better
    page.evaluate("window.__gm.app.go('own')")
    page.wait_for_selector('.owndrills li[data-drill]')
    page.get_by_role('button', name='Play this drill').click()
    play_own(page, mobile, 'g8f6')
    page.wait_for_selector('.gm-explain.hint', timeout=6000)   # first wrong move: hint, try again
    page.wait_for_timeout(300)
    play_own(page, mobile, 'g8f6')
    page.wait_for_selector('.feedback.no:not([hidden])', timeout=6000)
    ft = page.locator('.feedback').inner_text()
    check(P + 'wrong answer (the game move again) says what was better', 'You played Nf6 in the game too' in ft and 'Better was' in ft, ft.replace('\n', ' | ')[:300])
    page.locator('.sess-actions .btn.primary').click()   # a miss comes back in the same session, like any item
    page.wait_for_function("(id)=>{const s=window.__gm.app.session;return !!(s&&s.isRetry&&s.current()&&s.current().id===id)}", arg=r['id'], timeout=8000)
    check(P + 'the missed drill comes back in the same session', True)

    # delete
    page.evaluate("window.__gm.app.go('own')")
    page.wait_for_selector('.owndrills li[data-drill]')
    page.get_by_role('button', name='Delete this drill').click()
    page.click('#own-delete-confirm')
    page.wait_for_selector('.owndrills:has-text("No drills yet")', timeout=5000)
    recs = own_record(page)
    check(P + 'delete leaves a tombstone and empties the list', recs == [{'deleted': True}], str(recs))
    check(P + 'the deleted drill is gone from the game', page.evaluate("(id)=>!window.__gm.app.game().getDrill(id)", r['id']))
    shot(page, f'own-drills-{vp}')
    check(P + 'no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

# ---------------------------------------------------------------- park table look (redesign of 2026-11-18)

def css(page, sel, prop):
    return page.evaluate("([s,p])=>{const e=document.querySelector(s);return e?getComputedStyle(e)[p]:null}", [sel, prop])

def no_sideways(page):
    return page.evaluate("document.documentElement.scrollWidth <= window.innerWidth + 1")

def run_park(browser, vp, scheme):
    P = f'park {vp}-{scheme}: '
    dark = scheme == 'dark'
    errors = []
    ctx = new_ctx(browser, vp, scheme)
    page = new_page(ctx, errors)
    page.goto(URL); page.wait_for_selector('.home'); wait_libs(page)
    ff = css(page, 'body', 'fontFamily') or ''
    check(P + 'body font is PT Serif', ff.replace('"', '').startswith('PT Serif'), ff)
    check(P + 'park background layer hidden', page.locator('.bokeh-layer').count() <= 1 and css(page, '.bokeh-layer', 'display') in (None, 'none'))
    pb = css(page, '.btn.primary', 'backgroundColor')
    check(P + 'primary button is the answer red', pb == ('rgb(240, 100, 106)' if dark else 'rgb(200, 16, 46)'), pb)
    if dark:
        ink = css(page, '.btn.primary', 'color')
        check(P + 'dark primary ink is the page colour #1B1F24', ink == 'rgb(27, 31, 36)', ink)
    page.evaluate("window.__gm.app.go('settings')"); page.wait_for_selector('.settings .card')
    cbg, cfg = css(page, '.settings .card', 'backgroundColor'), css(page, '.settings .card', 'color')
    want = ('rgb(34, 39, 45)', 'rgb(228, 230, 227)') if dark else ('rgb(255, 255, 255)', 'rgb(26, 26, 26)')
    check(P + 'card surface and text colours', (cbg, cfg) == want, f'{cbg} / {cfg}')
    check(P + 'settings: no sideways scroll', no_sideways(page))
    check(P + 'Settings has no Subtle texture row', page.locator('.setrow', has_text='Subtle texture').count() == 0)
    page.evaluate("window.__gm.app.go('progress')"); page.wait_for_selector('.progress .card')
    first = page.evaluate("document.querySelector('.progress .card').className")
    check(P + 'Progress opens with the module map', 'modmap' in first and page.locator('.progress .mod').count() >= 4 and page.locator('.progress .stat').count() == 0, first)
    facts = page.locator('.progress .facts').inner_text()
    check(P + 'Progress facts line: streak, rush record, attempts', 'day streak' in facts and 'rush record' in facts and 'attempts logged' in facts, facts)
    check(P + 'Progress: no sideways scroll', no_sideways(page))
    page.locator('.progress .mod').first.click(); page.wait_for_selector('.lesson')
    check(P + 'tapping a module on Progress opens its lesson card', page.locator('.lesson .card').count() >= 1)
    # session screen: segments, feedback card, Replay (scripted answers)
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    page.evaluate("window.__gm.app.go('session',{kind:'quick',moduleId:'m1',length:10})"); page.wait_for_selector('.sess .cm-chessboard', timeout=8000)
    check(P + 'session: no sideways scroll', no_sideways(page))
    check(P + 'progress segments: one per item before any answer', page.locator('.sess-bar .segs i').count() == 10, str(page.locator('.sess-bar .segs i').count()))
    wrong_move(page, vp == 'phone')
    ic = page.locator('.feedback.no .ic').inner_text()
    check(P + 'a miss shows the big red ?', ic.strip() == '?', ic)
    rp = page.locator('.sess-actions .btn', has_text='Replay')
    check(P + 'Replay button appears after a miss', rp.count() == 1 and rp.is_visible())
    sqs = "[...document.querySelectorAll('.sess .gm-board g.pieces g[data-piece]')].map(g=>g.getAttribute('data-square')).sort().join()"
    page.wait_for_timeout(4500); f_end = page.evaluate(sqs)
    rp.click(); seen = set()
    for _ in range(12): page.wait_for_timeout(150); seen.add(page.evaluate(sqs))
    page.wait_for_function('([s,e])=>eval(s)===e', arg=[sqs, f_end], timeout=10000)
    check(P + 'Replay plays the solution again', len(seen - {f_end}) >= 1 and page.evaluate(sqs) == f_end, f'{len(seen)} positions seen')
    page.locator('.sess-actions .btn.primary').click(); page.wait_for_timeout(600)
    segs = page.evaluate("[...document.querySelectorAll('.sess-bar .segs i')].map(i=>i.className)")
    check(P + 'progress segments: first is red after the miss', len(segs) == 10 and segs[0] == 'no' and segs[1] == '', str(segs))
    check(P + 'header reads Puzzle with the count', page.locator('.crumb').inner_text() == 'Puzzle' and page.locator('.count').inner_text().startswith('2 of'), page.locator('.sess-head').inner_text())
    page.evaluate("window.__gm.app.go('home')")
    page.wait_for_selector('.home')
    # summary: the clipboard scoresheet and the summary card (scripted answers, with and without scoresheet data)
    page.evaluate("window.__gm.store.update(()=>{window.__gm.store.profile().sessions.push({id:'legacy',at:Date.now()-86400000,game:'chess',kind:'quick',served:3,correct:2,accuracy:66.67,bestStreak:2,durationMs:9000,missedTags:{}})})")
    page.evaluate(SHEET_HOLD)
    page.evaluate("window.__gm.app.go('session',{kind:'quick',moduleId:'m1',length:3})"); page.wait_for_selector('.sess')
    for ok in (False, True, True, True):
        if page.locator('.summary').count(): break
        page.evaluate(f"window.__answer({'true' if ok else 'false'})"); page.wait_for_selector('.feedback:not([hidden])')
        page.locator('.sess-actions .btn.primary').click(); page.wait_for_timeout(250)
    page.wait_for_selector('.summary .scoresheet')
    sh = page.evaluate("""()=>[...document.querySelectorAll('.scoresheet tr.sheet-row')].map(r=>({cells:[...r.cells].map(c=>c.textContent.trim()),struck:!!r.querySelector('.struck')}))""")
    misses = [r for r in sh if r['cells'][-1] == '?']
    check(P + 'quick summary: scoresheet rows match answers', len(sh) == 4 and len(misses) == 1 and misses[0]['struck'] and misses[0]['cells'][2] == '♘f6+' and misses[0]['cells'][3] == '♘e7+' and 'again' in sh[-1]['cells'][1], str(sh)[:300])
    h1 = page.locator('.sumcard h1').inner_text()
    check(P + 'summary headline in words', h1 == 'Two of three.', h1)
    ft = page.locator('.sumcard .firsts').inner_text() if page.locator('.sumcard .firsts').count() else ''
    check(P + 'summary says it counts first tries and names the retry solves', ft == 'Counted on first tries. You solved one more when it came back.', ft)
    check(P + 'the scoresheet lists every attempt, retries included', len(sh) == 4 and page.locator('.scoresheet .linkbtn').count() == 0, str(len(sh)))
    vs = page.locator('.sumcard .vs').inner_text()
    check(P + 'comparison with a legacy percent-accuracy session reads sensibly', vs.startswith('The same as last time.'), vs)
    check(P + 'no new-best claim for a streak under the threshold', 'new best' not in vs.lower(), vs)
    fields = page.locator('.scoresheet .fields').inner_text()
    check(P + 'scoresheet fields: event, date, round, result 2–1', 'Quick session' in fields and 'Round' in fields and '2–1' in fields, fields.replace('\n', ' | '))
    check(P + 'Coming back lists the missed theme', page.locator('.sumcard .coming li').count() >= 1, page.locator('.sumcard').inner_text()[:160])
    check(P + 'summary: no sideways scroll', no_sideways(page))
    # an older session, saved before moves were kept: dashes, no errors
    page.evaluate(HOLD)
    page.evaluate("window.__gm.app.go('session',{kind:'quick',moduleId:'m1',length:2})"); page.wait_for_selector('.sess')
    for _ in range(2):
        page.evaluate("window.__answer(true)"); page.wait_for_selector('.feedback:not([hidden])')
        page.locator('.sess-actions .btn.primary').click(); page.wait_for_timeout(250)
    page.wait_for_selector('.summary .scoresheet')
    cells = page.evaluate("[...document.querySelectorAll('.scoresheet tr.sheet-row')].map(r=>r.cells[2].textContent.trim())")
    check(P + 'older session without sheet shows dashes', cells == ['–', '–'], str(cells))
    # twenty rows on a 390px phone: nothing scrolls sideways
    page.set_viewport_size({'width': 390, 'height': 844})
    page.evaluate(SHEET_HOLD)
    page.evaluate("window.__gm.app.go('session',{kind:'quick',moduleId:'m1',length:20})"); page.wait_for_selector('.sess')
    for i in range(30):
        if page.locator('.summary').count(): break
        page.evaluate(f"window.__answer({'false' if i < 3 else 'true'})"); page.wait_for_selector('.feedback:not([hidden])')
        page.locator('.sess-actions .btn.primary').click(); page.wait_for_timeout(120)
    page.wait_for_selector('.summary .scoresheet')
    check(P + 'all 23 attempts listed, no sideways scroll at 390px', no_sideways(page) and page.locator('.scoresheet tr.sheet-row').count() == 23, str(page.locator('.scoresheet tr.sheet-row').count()))
    page.set_viewport_size(VIEWPORTS[vp]['viewport'])
    page.evaluate(RESTORE)
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    # warm-up answered on Home: the pill switches to Resume; the last item leads to the summary
    page.evaluate(HOLD)
    due = """(n)=>{const a=window.__gm.app,g=a.game(),st=window.__gm.store,gs=st.gameState('chess');
      st.update(()=>{gs.activeSession=null;gs.items={};g.drills.filter(d=>d.moduleId==='m1'&&g.eligible(d,gs.settings)&&(d.type==='tactic'||d.type==='mate')).slice(0,n)
        .forEach((d,i)=>{gs.items[d.id]={interval:1,ease:2.5,due:Date.now()-60000*(i+1),seen:1}})}); a.go('home')}"""
    page.evaluate(due, 2); page.wait_for_selector('.warmboard')
    page.evaluate("window.__answer(true)"); page.wait_for_selector('.warm-result')
    pill = page.locator('.primary-pill').inner_text()
    check(P + 'after a warm-up answer the pill resumes that session', pill.startswith('Resume session (2 of 2)'), pill)
    page.evaluate(due, 1); page.wait_for_selector('.warmboard')
    n0 = page.evaluate("window.__gm.store.profile().sessions.length")
    page.evaluate("window.__answer(true)"); page.wait_for_selector('.warm-result')
    page.locator('.warm-result [data-keep]').click(); page.wait_for_selector('.summary', timeout=8000)
    check(P + 'answering the last warm-up item on Home leads to the summary', page.locator('.summary .sumcard').count() == 1)
    check(P + 'that session is logged once', page.evaluate("window.__gm.store.profile().sessions.length") == n0 + 1)
    page.evaluate(RESTORE)
    page.evaluate("window.__gm.app.go('home')"); page.wait_for_selector('.home')
    # rush: the digital chess clock
    page.evaluate("window.__gm.app.go('session',{kind:'rush'})"); page.wait_for_selector('.rushclock .clock', timeout=8000)
    ck = page.evaluate("""()=>({faces:document.querySelectorAll('.rushclock .lcd').length,lights:document.querySelectorAll('.rushclock .pips i').length,
      you:document.querySelector('.rushclock .lcd.you .score').textContent,rec:document.querySelector('.rushclock .lcd.rec').textContent,
      lift:document.querySelector('.rushclock').classList.contains('lift'),rules:(document.querySelector('.rush-rules')||{}).textContent||''})""")
    check(P + 'rush clock: two faces, record shown, three lights', ck['faces'] == 2 and ck['lights'] == 3 and ck['you'] == 'You, 0 solved' and 'Record to beat' in ck['rec'] and ck['lift'], str(ck))
    check(P + 'rush rules line from constants', 'Three mistakes or a flag at 0:00 ends the run.' in ck['rules'], ck['rules'])
    check(P + 'rush: no sideways scroll', no_sideways(page))
    page.evaluate("window.__gm.app.go('home')")
    check(P + 'no console errors', not errors, '; '.join(errors[:3]))
    ctx.close()

def play_moves(page):
    return page.evaluate("(document.querySelector('.gm-play-moves')||{}).textContent||''")

def run_play(browser, vp):
    """Board help and Play the computer."""
    mobile = vp == 'phone'
    P = vp + ': play: '
    ctx, page, errors = fresh_home(browser, vp, 'light')
    # ---- Settings switch
    page.evaluate("window.__gm.app.go('settings')")
    page.wait_for_selector('.settings')
    sw = page.get_by_role('switch', name='Board help')
    check(P + 'Settings has a Board help switch, off by default', sw.count() == 1 and sw.get_attribute('aria-checked') == 'false')
    # ---- board help on a crafted position: 1.e4 d5, White to move: e4 hangs, exd5 is a safe capture
    page.evaluate("window.__gm.app.setPref('boardHelp', true)")
    page.evaluate("""()=>{const a=window.__gm.app; a.go('home'); a.holdRefresh=true; const g=a.game(); const host=document.createElement('div'); host.id='pgtest'; host.style.maxWidth='420px';
      document.querySelector('main').prepend(host);
      window.__pg=g.renderPlay(host,{...a.ctx('play'),state:{userColor:'w',rating:800,clock:'none',sans:['e4','d5'],clocks:{w:null,b:null},helpUsed:false,startedAt:Date.now()},helpOn:()=>true,onEnd:()=>{}});}""")
    page.wait_for_selector('#pgtest .gm-board svg')
    page.wait_for_timeout(300)
    check(P + 'help on: the attacked, undefended e4 pawn is ringed', page.locator('#pgtest .marker.gm-m-threat').count() == 1)
    page.evaluate("document.getElementById('pgtest').scrollIntoView({block:'center'})")
    tap(page, mobile, 'e4'); page.wait_for_timeout(250)
    check(P + 'picking up e4 rings exd5 as a safe capture', page.locator('#pgtest .marker.gm-m-cap-safe').count() == 1 and page.locator('#pgtest .marker.gm-m-cap-risky').count() == 0)
    page.evaluate("window.__gm.app.setPref('boardHelp', false)")
    page.wait_for_timeout(100)
    check(P + 'help off: the rings go at once', page.locator('#pgtest .marker.gm-m-threat').count() == 0 and page.locator('#pgtest .marker.gm-m-cap-safe').count() == 0)
    page.evaluate("window.__gm.app.setPref('boardHelp', true)")
    check(P + 'help back on: threat ring returns', page.locator('#pgtest .marker.gm-m-threat').count() == 1)
    page.evaluate("window.__pg.destroy(); document.getElementById('pgtest').remove()")
    page.evaluate("window.__gm.app.setPref('boardHelp', false)")
    # ---- no clock: no clocks shown, and moving never loses on time
    page.evaluate("""()=>{const a=window.__gm.app; const g=a.game(); const host=document.createElement('div'); host.id='pgtest'; host.style.maxWidth='420px';
      document.querySelector('main').prepend(host); window.__pgEnd=null;
      window.__pg=g.renderPlay(host,{...a.ctx('play'),state:{userColor:'w',rating:800,clock:'none'},helpOn:()=>false,onEnd:r=>{window.__pgEnd=r.reason;}});}""")
    page.wait_for_selector('#pgtest .gm-board svg')
    check(P + 'no clock: no clocks on the board', page.locator('#pgtest .gm-clock').count() == 0)
    page.evaluate("document.getElementById('pgtest').scrollIntoView({block:'center'})")
    tap(page, mobile, 'e2'); page.wait_for_timeout(150); tap(page, mobile, 'e4')
    try:
        page.wait_for_function("(document.querySelector('#pgtest .gm-play-moves')||{}).textContent.trim().split(/\\s+/).length>=3", timeout=30000)
    except Exception: pass
    page.wait_for_timeout(300)
    nc = page.evaluate("({over:!!window.__pg.over,end:window.__pgEnd,status:document.querySelector('#pgtest .gm-statusline').textContent})")
    check(P + 'no clock: the game goes on after both sides move', not nc['over'] and 'Your move' in nc['status'], str(nc))
    # ---- undo: takes back the computer's reply and my move, then the game carries on
    undo = page.locator('#pgtest .gm-ctrls button', has_text='Undo')
    check(P + 'undo: no button unless allowed (ctx.allowUndo off)', undo.count() == 0)
    page.evaluate("window.__pg.destroy(); document.getElementById('pgtest').remove()")
    page.evaluate("""()=>{const a=window.__gm.app; const g=a.game(); const host=document.createElement('div'); host.id='pgtest'; host.style.maxWidth='420px';
      document.querySelector('main').prepend(host);
      window.__pg=g.renderPlay(host,{...a.ctx('play'),allowUndo:true,state:{userColor:'w',rating:800,clock:'none',sans:['e4','e5'],clocks:{w:null,b:null},helpUsed:false,takebacks:0,startedAt:Date.now()},helpOn:()=>false,onEnd:()=>{}});}""")
    page.wait_for_selector('#pgtest .gm-board svg')
    undo = page.locator('#pgtest .gm-ctrls button', has_text='Undo')
    check(P + 'undo: button is enabled with a move to take back', undo.count() == 1 and undo.is_enabled())
    undo.click(); page.wait_for_timeout(200)
    um = page.evaluate("({moves:document.querySelector('#pgtest .gm-play-moves').textContent.trim(),status:document.querySelector('#pgtest .gm-statusline').textContent,tb:window.__pg.state().takebacks})")
    check(P + 'undo: both plies are gone and it is my move', um['moves'] == '' and 'Your move' in um['status'] and um['tb'] == 1, str(um))
    check(P + 'undo: nothing left to take back, button disabled', undo.is_disabled())
    page.evaluate("window.__pg.destroy(); document.getElementById('pgtest').remove(); window.__gm.app.setPref('boardHelp', true)")
    # ---- eye button in a quick session, none in Rush, and no rings in Rush
    page.evaluate("window.__gm.app.startQuick()")
    page.wait_for_selector('.sess .gm-board svg', timeout=10000)
    eye = page.locator('.sess-head .helptoggle')
    check(P + 'quick session has the board help eye, pressed', eye.count() == 1 and eye.get_attribute('aria-pressed') == 'true')
    page.evaluate("window.__gm.app.go('session',{kind:'rush'})"); page.wait_for_selector('.rushclock .clock', timeout=8000)
    page.wait_for_timeout(1500)
    check(P + 'Rush: no eye button and no help rings', page.locator('.sess-head .helptoggle').count() == 0 and page.locator('.marker.gm-m-threat').count() == 0)
    # ---- a real game from Train
    page.evaluate("window.__gm.app.go('train')")
    page.wait_for_selector('.playcta')
    check(P + 'Train has a Play the computer card at 800', '800' in page.locator('.playcta', has_text='Play the computer').inner_text())
    page.locator('.playcta', has_text='Play the computer').locator('.btn.primary').click()
    page.wait_for_selector('.playsetup')
    check(P + 'set-up shows the rating 800', page.locator('.playrating').inner_text().strip() == '800')
    page.locator('.playsetup .seg[aria-label="Your colour"] button', has_text='White').click()
    page.locator('.playsetup .seg[aria-label="Clock"] button', has_text='5+3').click()
    page.locator('.playsetup .btn.primary').click()
    page.wait_for_selector('.gm-play .gm-board svg', timeout=10000)
    clocks = page.locator('.gm-play .gm-clock')
    check(P + 'two clocks at 5:00', clocks.count() == 2 and clocks.nth(1).inner_text() in ('5:00', '4:59'), clocks.nth(1).inner_text() if clocks.count() > 1 else '')
    check(P + 'eye button on the game screen', page.locator('.playbar .helptoggle').count() == 1)
    page.evaluate("document.querySelector('.gm-play .gm-board').scrollIntoView({block:'center'})")
    tap(page, mobile, 'e2'); page.wait_for_timeout(150); tap(page, mobile, 'e4')
    try:
        page.wait_for_function("(document.querySelector('.gm-play-moves')||{}).textContent.trim().split(/\\s+/).length>=3", timeout=30000)
        ok = True
    except Exception: ok = False
    check(P + 'the computer answers 1.e4', ok, play_moves(page))
    page.wait_for_timeout(300)
    check(P + 'status says it is your move', 'Your move' in page.locator('.gm-play .gm-statusline').inner_text())
    # leave and come back: the game is kept
    page.evaluate("window.__gm.app.go('train')")
    page.wait_for_selector('.playcta')
    check(P + 'Train offers to carry on the game', 'Carry on your game' in page.locator('.playcta', has_text='Play the computer').inner_text())
    page.locator('.playcta', has_text='Play the computer').locator('.btn.primary').click()
    page.wait_for_selector('.gm-play .gm-board svg', timeout=10000)
    check(P + 'the game comes back with its moves', play_moves(page).strip().startswith('1.'), play_moves(page))
    # resign: two taps
    page.get_by_role('button', name='Resign').click()
    check(P + 'first tap asks to confirm', page.get_by_role('button', name='Tap again to resign').count() == 1)
    page.get_by_role('button', name='Tap again to resign').click()
    page.wait_for_selector('.playend', timeout=5000)
    end = page.locator('.playend').inner_text()
    check(P + 'end panel: lost by resignation, rating 800 -> 776', 'You lost by resignation' in end and '800 → 776' in end, end.replace('\n', ' | ')[:200])
    pgn = page.locator('.pgnbox').input_value()
    check(P + 'PGN has the result, players and moves', '[Result "0-1"]' in pgn and '[Black "Computer (800)"]' in pgn and '1. e4' in pgn, pgn[:300])
    saved = page.evaluate("(()=>{const c=window.__gm.store.gameState('chess').settings.cpu;return {r:c.rating,n:c.played,g:c.games.length,h:c.games[0].help}})()")
    check(P + 'rating and game saved in settings', saved == {'r': 776, 'n': 1, 'g': 1, 'h': True}, str(saved))
    check(P + 'Save PGN offered (downloads)', page.get_by_role('button', name='Save PGN').count() == 1)
    page.get_by_role('button', name='Review this game').click()
    page.wait_for_selector('.gm-movelist .gm-mv', timeout=8000)
    check(P + 'Review this game opens it in Review a game', page.locator('.gm-movelist .gm-mv').count() >= 2)
    a1_low = "(()=>{const r=s=>document.querySelector(`.gm-review rect[data-square='${s}']`).getBoundingClientRect().top;return r('a1')>r('a8')})()"
    check(P + 'review of a game played as White shows White at the bottom', page.evaluate(a1_low) is True)
    # a game played as Black is reviewed from Black's side
    page.evaluate("window.__gm.app.go('review',{pgn:'[White \"Computer (800)\"]\\n[Black \"You\"]\\n[Result \"0-1\"]\\n\\n1. f3 e5 2. g4 Qh4# 0-1'})")
    page.wait_for_function("document.querySelectorAll('.gm-movelist .gm-mv').length===4", timeout=8000)
    page.wait_for_timeout(300)
    check(P + 'review of a game played as Black shows Black at the bottom', page.evaluate(a1_low) is False)
    page.evaluate("window.__gm.app.go('play')")
    page.wait_for_selector('.playsetup')
    check(P + 'set-up now shows 776 and the recent game', page.locator('.playrating').inner_text().strip() == '776' and 'You lost by resignation' in page.locator('.playrecent').inner_text())
    check(P + 'no horizontal scroll on the set-up', page.evaluate("document.documentElement.scrollWidth<=window.innerWidth+1"))
    shot(page, f'play-setup-{vp}')
    check(P + 'no console errors', not errors, '; '.join(errors)[:300])
    ctx.close()

def run_practice(browser, vp):
    """Practice an opening: the book in renderPlay (flag, take back, one event), and the practice screen."""
    mobile = vp == 'phone'
    P = vp + ': practice: '
    ctx, page, errors = fresh_home(browser, vp, 'light')
    # ---- book in renderPlay: user is White, the line is 1.e4 e5 2.Nf3 Nc6 3.Bb5
    page.evaluate("""()=>{const a=window.__gm.app; const g=a.game(); const host=document.createElement('div'); host.id='pgtest'; host.style.maxWidth='420px';
      document.querySelector('main').prepend(host); window.__ev=[];
      window.__pg=g.renderPlay(host,{...a.ctx('play'),allowUndo:true,state:{userColor:'w',rating:800,clock:'none'},helpOn:()=>false,onEnd:()=>{},
        book:{lines:[{id:'t1',moves:['e4','e5','Nf3','Nc6','Bb5']}],current:'t1',side:'white'},onBookEvent:e=>window.__ev.push(e)});}""")
    page.wait_for_selector('#pgtest .gm-board svg')
    page.evaluate("document.getElementById('pgtest').scrollIntoView({block:'center'})")
    tap(page, mobile, 'e2'); page.wait_for_timeout(150); tap(page, mobile, 'e4')
    page.wait_for_function("document.querySelector('#pgtest .gm-play-moves').textContent.trim().split(/\\s+/).length>=3", timeout=8000)
    check(P + 'the computer plays the book reply 1...e5', 'e5' in page.locator('#pgtest .gm-play-moves').inner_text())
    page.wait_for_timeout(300)
    tap(page, mobile, 'd2'); page.wait_for_timeout(150); tap(page, mobile, 'd4')
    page.wait_for_selector('#pgtest .gm-bookflag:not([hidden])', timeout=3000)
    ft = page.locator('#pgtest .gm-bookflag').inner_text().replace('\n', ' ')
    check(P + 'off-book flag names the line move in figurines', 'Off the book. The line plays \u2658f3 here.' in ft, ft)
    check(P + 'the book move is marked on the board', page.locator('#pgtest .marker.gm-m-book').count() == 1 and page.locator('#pgtest .marker.gm-m-miss').count() == 2)
    check(P + 'flag has Take back and Play on', page.locator('#pgtest .gm-bookflag button', has_text='Take back').count() == 1 and page.locator('#pgtest .gm-bookflag button', has_text='Play on').count() == 1)
    ev = page.evaluate('window.__ev')
    check(P + 'one deviate event at once', len(ev) == 1 and ev[0]['type'] == 'deviate' and ev[0]['bookSan'] == 'Nf3' and ev[0]['depth'] == 2, str(ev))
    page.locator('#pgtest .gm-bookflag button', has_text='Take back').click(); page.wait_for_timeout(300)
    check(P + 'take back: flag and marks gone, back to 1.e4 e5', page.locator('#pgtest .gm-bookflag:not([hidden])').count() == 0 and page.locator('#pgtest .marker.gm-m-book').count() == 0 and page.locator('#pgtest .gm-play-moves').inner_text().strip().endswith('e5'))
    tap(page, mobile, 'g1'); page.wait_for_timeout(150); tap(page, mobile, 'f3')
    page.wait_for_function("document.querySelector('#pgtest .gm-play-moves').textContent.indexOf('c6')>=0", timeout=8000)
    page.wait_for_timeout(300)
    tap(page, mobile, 'f1'); page.wait_for_timeout(150); tap(page, mobile, 'b5')
    page.wait_for_timeout(500)
    ev = page.evaluate('window.__ev')
    check(P + 'finishing the line after a take-back adds no second event', len(ev) == 1, str(ev))
    page.evaluate("window.__pg.destroy(); document.getElementById('pgtest').remove()")
    # ---- user is Black, line completes; and Play on
    page.evaluate("""()=>{const a=window.__gm.app; const g=a.game(); const host=document.createElement('div'); host.id='pgtest'; host.style.maxWidth='420px';
      document.querySelector('main').prepend(host); window.__ev=[];
      window.__pg=g.renderPlay(host,{...a.ctx('play'),allowUndo:true,state:{userColor:'b',rating:800,clock:'none'},helpOn:()=>false,onEnd:()=>{},
        book:{lines:[{id:'t2',moves:['d4','d5','c4']}],current:'t2',side:'black'},onBookEvent:e=>window.__ev.push(e)});}""")
    page.wait_for_selector('#pgtest .gm-board svg')
    page.wait_for_function("document.querySelector('#pgtest .gm-play-moves').textContent.indexOf('d4')>=0", timeout=8000)
    page.evaluate("document.getElementById('pgtest').scrollIntoView({block:'center'})")
    page.wait_for_timeout(300)
    tap(page, mobile, 'g8'); page.wait_for_timeout(150); tap(page, mobile, 'f6')
    page.wait_for_selector('#pgtest .gm-bookflag:not([hidden])', timeout=3000)
    page.locator('#pgtest .gm-bookflag button', has_text='Play on').click()
    page.wait_for_function("document.querySelector('#pgtest .gm-play-moves').textContent.trim().split(/\\s+/).length>=4", timeout=30000)
    ev = page.evaluate('window.__ev')
    check(P + 'Play on: the engine takes over, flag gone, one event', len(ev) == 1 and ev[0]['type'] == 'deviate' and ev[0]['bookSan'] == 'd5' and page.locator('#pgtest .gm-bookflag:not([hidden])').count() == 0, str(ev))
    page.evaluate("window.__pg.destroy(); document.getElementById('pgtest').remove()")
    # ---- the screen
    page.evaluate("window.__gm.app.go('train')")
    page.wait_for_selector('.playcta')
    check(P + 'Train has a Practice an opening card', page.get_by_role('button', name='Practice an opening').count() == 1)
    page.get_by_role('button', name='Practice an opening').click()
    page.wait_for_selector('.motifrow')
    check(P + 'White lists Black defenses with line counts', page.locator('.motifrow', has_text='lines').count() >= 1)
    page.locator('.seg[aria-label="You play"] button', has_text='Black').click()
    page.wait_for_selector('.patgroup')
    heads = page.locator('.patgroup').all_inner_texts()
    check(P + 'Black lists by White first move, 1.e4 first', len(heads) >= 2 and heads[0].strip().startswith('1.e4'), str(heads))
    nolines = page.locator('.motifrow:disabled')
    check(P + 'no-line entries are disabled with No lines yet', nolines.count() >= 1 and 'No lines yet' in nolines.first.inner_text())
    page.locator('.motifrow:not(:disabled)').first.click()
    page.wait_for_selector('.gm-play .gm-board svg', timeout=10000)
    page.wait_for_function("document.querySelector('.gm-play-moves').textContent.trim().length>0", timeout=8000)
    check(P + 'as Black the computer plays the first book move', play_moves(page).strip().startswith('1.'), play_moves(page))
    page.wait_for_timeout(400)
    page.evaluate("document.querySelector('.gm-play .gm-board').scrollIntoView({block:'center'})")
    tap(page, mobile, 'a7'); page.wait_for_timeout(150); tap(page, mobile, 'a6')   # not a book move in any line
    page.wait_for_selector('.gm-bookflag:not([hidden])', timeout=3000)
    st = page.evaluate("(()=>{const g=window.__gm.store.gameState('chess');const c=(g.settings||{}).cpu;return {att:g.attempts.filter(a=>a.mode==='practice'),cpu:c?c.played||0:0}})()")
    one = st['att']
    check(P + 'one practice attempt logged, wrong, unrated', len(one) == 1 and one[0]['moduleId'] == 'practice' and one[0]['correct'] is False and one[0]['stat']['side'] == 'black' and st['cpu'] == 0, str(st))
    page.locator('.gm-bookflag button', has_text='Take back').click(); page.wait_for_timeout(300)
    tap(page, mobile, 'a7'); page.wait_for_timeout(150); tap(page, mobile, 'a6'); page.wait_for_timeout(300)
    n = page.evaluate("window.__gm.store.gameState('chess').attempts.filter(a=>a.mode==='practice').length")
    check(P + 'deviating again after a take-back logs nothing more', n == 1, str(n))
    page.get_by_role('button', name='Play on').click()
    page.get_by_role('button', name='Resign').click(); page.get_by_role('button', name='Tap again to resign').click()
    page.wait_for_selector('.playend', timeout=5000)
    check(P + 'end panel offers Review this game and Copy PGN, no rating line', page.get_by_role('button', name='Review this game').count() == 1 and page.get_by_role('button', name='Copy PGN').count() == 1 and 'Rating' not in page.locator('.playend').inner_text())
    check(P + 'no console errors', not errors, '; '.join(errors)[:300])
    ctx.close()

def run_openings(browser, vp):
    """Openings index (what you meet / what you could play) and the opening pages (2026-12-11): tabs, the Overview with
    its Wikibooks block and the Claude footer, the line page (stepping, keys, chapters, a deviation and back), an unwritten
    line, a group with no lines, a stale page key, the Test (two tries with the chapter hint; it marks the opening taught),
    and the Progress Openings card."""
    mobile = vp == 'phone'
    P = vp + ': openings: '
    errors = []
    ctx = new_ctx(browser, vp, taught=False)
    page = new_page(ctx, errors)
    page.goto(URL); page.wait_for_selector('.home'); wait_libs(page)
    skip_placement(page)
    page.evaluate("window.__gm.app.go('train')"); page.wait_for_selector('.playcta')
    page.get_by_role('button', name='Browse the openings').click()
    page.wait_for_selector('.openings .motifrow')
    sec = lambda t: page.locator('.openings .oplist', has=page.locator('.oplist-title', has_text=t))
    titles = page.locator('.openings .oplist-title').all_inner_texts()
    check(P + 'White tab lists Defenses you meet and Other first moves', titles == ['Defenses you meet', 'Other first moves'], str(titles))
    check(P + 'index opens on White with grouped rows', page.locator('.openings .patgroup').count() >= 1 and page.locator('.openings .seg button[aria-pressed=true]').inner_text() == 'White')
    nrows = page.locator('.openings .motifrow').count()
    all_open = page.evaluate("[...document.querySelectorAll('.openings .motifrow')].every(b=>!b.disabled)")
    check(P + 'every opening is open (no locks, none disabled)', nrows >= 8 and all_open, f'{nrows} {all_open}')
    check(P + 'the French is not among White\'s other first moves', 'French' not in sec('Other first moves').inner_text())
    page.locator('.openings .seg button', has_text='Black').click()
    page.wait_for_selector('.openings .oplist-title')
    titles = page.locator('.openings .oplist-title').all_inner_texts()
    check(P + 'Black tab lists Openings you meet and Defenses you could play', titles == ['Openings you meet', 'Defenses you could play'], str(titles))
    check(P + 'the French is a defense you could play, not an opening you meet', 'French Defense' in sec('Defenses you could play').inner_text() and 'French' not in sec('Openings you meet').inner_text())
    heads = sec('Openings you meet').locator('.patgroup').all_inner_texts()
    check(P + 'Black lists group by first move, 1.e4 first', len(heads) >= 2 and heads[0].strip().startswith('1.e4'), str(heads))
    check(P + 'Black tab lists openings without lines too', page.locator('.openings .motifrow', has_text='No lines yet').count() >= 1)
    # the Alapin: Overview
    page.evaluate("window.__gm.app.go('opening',{groupId:'w-e4-c5',from:'openings'})"); page.wait_for_selector('.opening .op-tabs')
    page.wait_for_timeout(500)
    tabs = page.locator('.opening .op-tabs button').all_inner_texts()
    check(P + 'the Alapin has Overview, three lines and a Test', tabs == ['Overview', 'Line 1', 'Line 2', 'Line 3', 'Test'], str(tabs))
    check(P + 'the Overview is the current page', page.locator('.op-tabs [aria-current=page]').inner_text() == 'Overview' and page.locator('.op-overview').count() == 1)
    ov = page.locator('.op-overview').inner_text()
    check(P + 'the Overview has its title, what it is and your plan', 'Sicilian: the Alapin' in page.locator('.opening h2').inner_text() and 'What it is and how to spot it' in ov and 'Your plan' in ov)
    check(P + 'Claude-written text carries an asterisk', page.evaluate("[...document.querySelectorAll('.op-overview .slot p:last-child')].slice(0,2).every(p=>p.textContent.endsWith(' *'))"))
    foot = page.locator('.opening .op-foot')
    check(P + 'the footer explains the asterisk', foot.is_visible() and foot.inner_text().strip() == '* Written by Claude.')
    wl = page.locator('.op-wiki .fromwiki a')
    check(P + 'Wikibooks text is collapsed, with its CC BY-SA attribution', page.locator('.op-wiki').count() == 1 and not page.evaluate("document.querySelector('.op-wiki').open")
          and wl.count() == 1 and 'CC BY-SA' in page.locator('.op-wiki .fromwiki').text_content() and wl.get_attribute('href').startswith('https://en.wikibooks.org/')
          and wl.get_attribute('target') == '_blank' and 'noopener' in wl.get_attribute('rel'))
    check(P + 'Overview offers Start with line 1 and Practice against the computer', page.get_by_role('button', name='Start with line 1').count() == 1 and page.get_by_role('button', name='Practice against the computer').count() == 1)
    page.get_by_role('button', name='Practice against the computer').click()
    page.wait_for_selector('.gm-play .gm-board svg', timeout=10000)
    check(P + 'Practice against the computer opens that opening game', page.evaluate("window.__gm.app.screen+':'+window.__gm.app.params.groupId") == 'practice:w-e4-c5')
    page.evaluate("window.__gm.app.go('opening',{groupId:'w-e4-c5',from:'openings'})"); page.wait_for_selector('.opening .op-tabs')
    check(P + 'not taught before the Test', page.evaluate("!(window.__gm.store.gameState('chess').concepts||{})['op:w-e4-c5']"))
    # line 2 (w07): stepping, chapters, keys, a deviation
    page.locator('.op-tabs button', has_text='Line 2').click(); page.wait_for_selector('.op-line .op-chips')
    page.wait_for_timeout(400)
    check(P + 'the page is kept in the params', page.evaluate("window.__gm.app.params.page") == 'w07')
    for _ in range(5):
        page.get_by_role('button', name='Next move').click(); page.wait_for_timeout(120)
    curchip = page.locator('.op-chips [aria-current=true]')
    check(P + 'five steps reach 3.e5', curchip.count() == 1 and 'e5' in curchip.inner_text() and page.locator('.op-where').inner_text() == 'Move 5 of 9', page.locator('.op-where').inner_text())
    check(P + 'every move has a note', 'Not written yet' not in page.locator('.op-note').inner_text())
    page.keyboard.press('ArrowLeft'); page.keyboard.press('ArrowLeft'); page.wait_for_timeout(150)
    ch3 = page.locator('.op-chapter').inner_text()
    page.keyboard.press('ArrowRight'); page.wait_for_timeout(150)
    ch4 = page.locator('.op-chapter').inner_text()
    check(P + 'the chapter changes between ply 3 and ply 4', 'Part 1 of 3' in ch3 and 'Part 2 of 3' in ch4 and 'Remember' in ch4, f'{ch3!r} / {ch4!r}')
    page.keyboard.press('ArrowLeft'); page.wait_for_timeout(150)
    check(P + 'ArrowLeft goes back one move', page.locator('.op-where').inner_text() == 'Move 3 of 9')
    page.locator('.op-chips button[aria-label="3...Nd5"]').click(); page.wait_for_timeout(200)
    dev = page.locator('.op-dev').first
    check(P + 'the note at 3...Nd5 offers If 3...Ne4 instead', dev.count() == 1 and dev.inner_text().startswith('If 3...') and dev.inner_text().endswith('e4 instead'), dev.inner_text() if dev.count() else 'none')
    dev.click(); page.wait_for_timeout(300)
    check(P + 'the deviation replaces the chips and offers Back to the line', page.locator('.op-backline').count() == 1 and page.locator('.op-chips [aria-current=true]').get_attribute('aria-label') == '3...Ne4' and 'mistake' in page.locator('.op-note').inner_text())
    page.get_by_role('button', name='Next move').click(); page.wait_for_timeout(150)
    check(P + 'the arrows step inside the deviation', page.locator('.op-chips [aria-current=true]').get_attribute('aria-label') == '4.d3')
    page.locator('.op-backline').click(); page.wait_for_timeout(200)
    check(P + 'Back to the line returns to the deviation\'s move', page.locator('.op-backline').count() == 0 and page.locator('.op-chips [aria-current=true]').get_attribute('aria-label') == '3...Nd5')
    check(P + 'the line page ends with Next: Line 3', page.get_by_role('button', name='Next: Line 3').count() == 1)
    shot(page, f'openings-line-{vp}')
    # a stale page key falls back to the Overview
    page.evaluate("window.__gm.app.go('opening',{groupId:'w-e4-c5',page:'w99'})"); page.wait_for_selector('.opening .op-tabs')
    check(P + 'a stale page key opens the Overview', page.locator('.op-tabs [aria-current=page]').inner_text() == 'Overview')
    # an unwritten opening (the French, as White)
    page.evaluate("window.__gm.app.go('opening',{groupId:'w-e4-e6',from:'openings'})"); page.wait_for_selector('.opening .op-tabs')
    check(P + 'an unwritten overview reads Not written yet, with no footer', page.locator('.op-overview .notwritten').count() == 2 and not page.locator('.opening .op-foot').is_visible())
    page.locator('.op-tabs button', has_text='Line 1').click(); page.wait_for_selector('.op-line .op-chips')
    page.get_by_role('button', name='Next move').click(); page.wait_for_timeout(200)
    check(P + 'an unwritten line still steps, says Not written yet and has no chapter bar', 'Not written yet' in page.locator('.op-note').inner_text() and page.locator('.op-chapter').count() == 0 and page.locator('.op-where').inner_text().startswith('Move 1 of'))
    # a group with no lines
    page.evaluate("window.__gm.app.go('opening',{groupId:'n-dutch-defense',from:'openings'})"); page.wait_for_selector('.opening .op-tabs')
    check(P + 'a group with no lines has only the Overview, says No lines yet and offers no line', page.locator('.op-tabs button').all_inner_texts() == ['Overview'] and 'No lines yet' in page.locator('.opening').inner_text() and page.get_by_role('button', name='Start with line 1').count() == 0)
    # the Test: wrong move, hint, right move; starting it marks the opening taught
    page.evaluate("window.__gm.app.go('opening',{groupId:'w-e4-c5',page:'test'})"); page.wait_for_selector('.gm-optest svg.cm-chessboard')
    check(P + 'starting the Test marks the opening taught', page.evaluate("!!(window.__gm.store.gameState('chess').concepts||{})['op:w-e4-c5']"))
    page.evaluate("document.querySelector('.gm-optest').scrollIntoView({block:'center'})")
    page.wait_for_function("document.querySelector('.gm-optest-say').textContent.includes('first move')", timeout=5000)
    page.wait_for_timeout(700)
    tap(page, mobile, 'd2'); page.wait_for_timeout(150); tap(page, mobile, 'd4')
    page.wait_for_function("document.querySelector('.gm-optest-say').textContent.includes('Hint')", timeout=5000)
    say = page.locator('.gm-optest-say').inner_text()
    check(P + 'a wrong move gets the chapter hint', '2.c3 prepares d4' in say and page.locator('.gm-optest .marker.gm-m-hint').count() == 1, say)
    page.wait_for_timeout(500)
    tap(page, mobile, 'e2'); page.wait_for_timeout(150); tap(page, mobile, 'e4')
    page.wait_for_function("document.querySelector('.gm-optest-say').textContent.startsWith('Right')", timeout=5000)
    check(P + 'the right move is confirmed with its note, marked as Claude\'s', 'center' in page.locator('.gm-optest-say').inner_text() and page.locator('.gm-optest-say').inner_text().endswith(' *'))
    page.wait_for_function("[...document.querySelectorAll('.gm-optest g.pieces g[data-piece]')].some(g=>g.getAttribute('data-square')==='c5')", timeout=5000)
    check(P + 'the opponent\'s reply plays itself', True)
    shot(page, f'openings-test-{vp}')
    # the last move's note stays readable when a line ends (one-move line, rendered directly)
    page.evaluate("""()=>{const a=window.__gm.app,g=a.game();document.querySelector('.op-test').innerHTML='';
      window.__ot=g.renderOpeningTest(document.querySelector('.op-test'),{...a.ctx('lesson'),side:'white',lines:[{id:'t',heading:'T',moves:['e4']}],
        hintAt:()=>null,noteAt:()=>'LASTNOTE',onDone:()=>{}});}""")
    page.wait_for_function("document.querySelector('.gm-optest-say').textContent.includes('first move')", timeout=5000)
    page.wait_for_timeout(600)
    tap(page, mobile, 'e2'); page.wait_for_timeout(150); tap(page, mobile, 'e4')
    page.wait_for_selector('.gm-optest-end:not([hidden])', timeout=5000); page.wait_for_timeout(300)
    check(P + 'the last move\'s note is still shown when the test ends', 'LASTNOTE' in page.locator('.gm-optest-say').inner_text(), page.locator('.gm-optest-say').inner_text())
    check(P + 'the Test page offers the opening\'s drills', page.get_by_role('button', name='Start drills on this opening').count() == 1)
    # from the curriculum (teach with then): the Overview offers the drills, which start a session
    page.evaluate("window.__gm.app.teach('op:w-e4-e5',{from:'train',then:{kind:'learning',moduleId:'m4'}})"); page.wait_for_selector('.opening .op-overview')
    db = page.get_by_role('button', name='Start drills on this opening')
    check(P + 'opened from the curriculum, the Overview offers Start drills on this opening', db.count() == 1)
    if db.count():
        db.click(); page.wait_for_selector('.sess', timeout=8000)
        check(P + 'Start drills marks the opening taught and starts a session', page.evaluate("!!(window.__gm.store.gameState('chess').concepts||{})['op:w-e4-e5'] && window.__gm.app.screen==='session'"))
    # Progress card
    page.evaluate("window.__gm.app.go('progress')"); page.wait_for_selector('.openstats')
    check(P + 'Progress has an Openings card with three meters per opening', page.locator('.openstats .openrow').count() >= 8 and page.locator('.openstats .openrow > .meters .meter').count() == 3 * page.locator('.openstats .openrow').count())
    names = page.locator('.openstats .openrow').first.locator('> .meters .meter .ml').all_text_contents()
    check(P + 'the meters are Stays on book, Depth vs length, Drill accuracy', names == ['Stays on book', 'Depth vs length', 'Drill accuracy'], str(names))
    check(P + 'both colours are listed', page.locator('.openstats .patgroup', has_text='As White').count() == 1 and page.locator('.openstats .patgroup', has_text='As Black').count() == 1)
    page.locator('.openstats .openrow summary').first.click()
    check(P + 'opening expands to its lines', page.locator('.openstats .openrow[open] .linestat').count() >= 1)
    check(P + 'no console errors', not errors, '; '.join(errors)[:300])
    ctx.close()

def main():
    srv = serve()
    only = sys.argv[1] if len(sys.argv) > 1 else 'all'
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('GM_CHROME') or None, args=['--no-sandbox'])
        TAUGHT[:] = discover_concepts(browser)
        for vp in ('phone', 'desktop'):
            for fn, args in ((run_functional, ()), (run_cdn_blocked, ())):
                if only not in ('all', fn.__name__): continue
                try: fn(browser, vp, *args)
                except Exception as e:
                    check(f'{vp}: {fn.__name__} crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'extra'):
            jobs = [(run_learning, ('phone', 'dark')), (run_learning, ('desktop', 'light')), (run_rush_end, ('phone', 'misses')), (run_rush_end, ('desktop', 'misses')),
                    (run_rush_end, ('phone', 'clock')), (run_rush_end, ('desktop', 'clock')), (run_open_ended, ('phone',)), (run_open_ended, ('desktop',)), (run_train_refresh, ('phone',)), (run_train_refresh, ('desktop',)), (run_theme_hidden, ('phone',)), (run_theme_hidden, ('desktop',)), (run_lesson_caption, ('phone',)), (run_lesson_caption, ('desktop',)), (run_late_claude, ()), (run_late_claude_8s, ()), (run_fixes, ('phone',)), (run_fixes, ('desktop',)), (run_open_batch, ()), (run_placement_resume, ('phone',)), (run_placement_resume, ('desktop',)), (run_fonts, ())]
            for fn, args in jobs:
                try: fn(browser, *args)
                except Exception as e:
                    check(f'{fn.__name__}{args} crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'review_engine'):
            for vp in ('phone', 'desktop'):
                try: run_review_engine(browser, vp)
                except Exception as e:
                    check(f'{vp}: run_review_engine crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'own_drills'):
            for vp in ('phone', 'desktop'):
                try: run_own_drills(browser, vp)
                except Exception as e:
                    check(f'{vp}: run_own_drills crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'run_c_features'):
            for vp in ('phone', 'desktop'):
                try: run_c_features(browser, vp)
                except Exception as e:
                    check(f'{vp}: run_c_features crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'run_concepts'):
            for vp in ('phone', 'desktop'):
                try: run_concepts(browser, vp)
                except Exception as e:
                    check(f'{vp}: run_concepts crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'run_play'):
            for vp in ('phone', 'desktop'):
                try: run_play(browser, vp)
                except Exception as e:
                    check(f'{vp}: run_play crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'run_practice'):
            for vp in ('phone', 'desktop'):
                try: run_practice(browser, vp)
                except Exception as e:
                    check(f'{vp}: run_practice crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'run_openings'):
            for vp in ('phone', 'desktop'):
                try: run_openings(browser, vp)
                except Exception as e:
                    check(f'{vp}: run_openings crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'run_park'):
            for vp, scheme in (('phone', 'light'), ('phone', 'dark'), ('desktop', 'light'), ('desktop', 'dark')):
                try: run_park(browser, vp, scheme)
                except Exception as e:
                    check(f'park {vp}-{scheme} crashed', False, repr(e)[:300]); traceback.print_exc()
        if only in ('all', 'run_shots'):
            for vp in ('phone', 'desktop'):
                for scheme in ('light', 'dark'):
                    try: run_shots(browser, vp, scheme)
                    except Exception as e:
                        check(f'shots {vp}-{scheme} crashed', False, repr(e)[:300]); traceback.print_exc()
        browser.close()
    srv.shutdown()
    failed = [r for r in results if not r[1]]
    print(f'\n{len(results) - len(failed)} passed, {len(failed)} failed')
    sys.exit(1 if failed else 0)

if __name__ == '__main__':
    main()
