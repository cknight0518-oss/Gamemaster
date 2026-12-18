#!/usr/bin/env python3
"""Study book screenshots for review (not a test): every main screen at 390 x 844 and 1280 x 860, light and dark.
Run after `npm run build`: .venv/Scripts/python.exe tests/ui/study_shots.py  -> shots/study-<screen>-<phone|desktop>-<light|dark>.png"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.sync_api import sync_playwright

SIZES = {'phone': {'width': 390, 'height': 844}, 'desktop': {'width': 1280, 'height': 860}}
SEQ = [True, True, False, True, True, True, True, False, True, False, True, True, True]
PGN = '[White "Chris"]\n[Black "Opp"]\n\n1. e4 e5 2. Bc4 Nc6 3. Qh5 Nf6 4. Qxf7# 1-0'
only = sys.argv[1:] or None

def shot(page, name):
    page.wait_for_timeout(500)
    page.screenshot(path=os.path.join(smoke.SHOTS, f'study-{name}.png'), full_page=True)

def main():
    srv = smoke.serve()
    with sync_playwright() as p:
        b = p.chromium.launch(executable_path=os.environ.get('GM_CHROME') or None, args=['--no-sandbox'])
        for vp, size in SIZES.items():
            for scheme in ('light', 'dark'):
                tag = f'{vp}-{scheme}'
                ctx = b.new_context(color_scheme=scheme, viewport=size, device_scale_factor=1, has_touch=vp == 'phone', is_mobile=vp == 'phone')
                smoke.route_cdn(ctx); ctx.add_init_script("try{localStorage.setItem('gamemaster.ui.noTutorials','1')}catch(e){}")
                page = ctx.new_page(); page.goto(smoke.URL); page.wait_for_selector('.home'); smoke.wait_libs(page)
                page.evaluate("window.__gm.store.update(()=>{const gs=window.__gm.store.gameState('chess');gs.placement={done:true,band:{min:1000,max:1600}};gs.settings.puzzleBand={min:1000,max:1600}})")
                # every concept taught (as smoke.new_ctx does), so sessions go straight to drills instead of a teaching step
                page.evaluate("window.__gm.store.update(()=>{const gs=window.__gm.store.gameState('chess');const now=Date.now();gs.concepts=gs.concepts||{};window.__gm.app.game().concepts.forEach(c=>{gs.concepts[c.id]=gs.concepts[c.id]||{taughtAt:now,updatedAt:now}})})")
                def go(screen, params='{}'):
                    page.evaluate(f"window.__gm.app.go('{screen}',{params})"); page.wait_for_timeout(400)
                go('home'); shot(page, f'home-{tag}')
                page.evaluate("()=>{window.__gm.app.tutorial.show('home'); return true}"); page.wait_for_selector('.dialog'); shot(page, f'tour-{tag}')
                page.keyboard.press('Escape'); page.wait_for_timeout(200)
                go('session', "{kind:'quick',moduleId:'m1',length:10}"); page.wait_for_selector('.sess .cm-chessboard'); page.wait_for_timeout(800)
                smoke.wrong_move(page, False if vp == 'desktop' else True); shot(page, f'miss-{tag}')
                go('session', "{kind:'rush'}"); page.wait_for_selector('.rushclock'); page.wait_for_timeout(1200); shot(page, f'rush-{tag}')
                go('home')
                page.evaluate(smoke.SHEET_HOLD)
                go('session', "{kind:'quick',moduleId:'m1',length:10}"); page.wait_for_selector('.sess')
                for ok in SEQ:
                    if page.locator('.summary').count(): break
                    page.evaluate(f"window.__answer({'true' if ok else 'false'})"); page.wait_for_selector('.feedback:not([hidden])')
                    page.locator('.sess-actions .btn.primary').click(); page.wait_for_timeout(120)
                page.wait_for_selector('.summary'); shot(page, f'summary-{tag}')
                page.evaluate(smoke.RESTORE)
                # the opening pages (2026-12-11): the Alapin's Overview, Line 2 at 3.e5 and the Test
                go('openings', "{side:'white'}"); shot(page, f'openings-{tag}')
                go('opening', "{groupId:'w-e4-c5',page:'overview'}"); page.wait_for_selector('.op-overview'); page.wait_for_timeout(400); shot(page, f'opening-overview-{tag}')
                go('opening', "{groupId:'w-e4-c5',page:'w07'}"); page.wait_for_selector('.op-line')
                for _ in range(5):
                    page.get_by_role('button', name='Next move').click(); page.wait_for_timeout(150)
                page.wait_for_timeout(500); shot(page, f'opening-line-{tag}')
                page.locator('.op-chips button[aria-label="4...cxd4"]').click(); page.wait_for_timeout(200)
                page.locator('.op-dev').first.click(); page.wait_for_timeout(500); shot(page, f'opening-deviation-{tag}')
                go('opening', "{groupId:'w-e4-c5',page:'test'}"); page.wait_for_selector('.gm-optest svg.cm-chessboard'); page.wait_for_timeout(1200); shot(page, f'opening-test-{tag}')
                for name, scr, params in (('train', 'train', '{}'), ('lesson', 'lesson', "{moduleId:'m1',from:'home'}"), ('progress', 'progress', '{}'),
                                          ('settings', 'settings', '{}'), ('placement', 'placement', '{}'), ('own', 'own', '{}'), ('review', 'review', '{}')):
                    go(scr, params); shot(page, f'{name}-{tag}')
                ta = page.locator('.gm-review textarea')
                if ta.count():
                    ta.fill(PGN); page.get_by_role('button', name='Load game').click(); page.wait_for_timeout(1200); shot(page, f'review-game-{tag}')
                ctx.close()
                print('done', tag, flush=True)
        b.close()
    srv.shutdown()

if __name__ == '__main__':
    main()
