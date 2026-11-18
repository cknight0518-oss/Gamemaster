#!/usr/bin/env python3
"""Screenshots for the by-eye check that white pieces read on light squares (Staunty and Classic, light and dark),
at phone width. Run after `npm run build`: .venv/Scripts/python.exe tests/ui/park_pieces.py  -> shots/park-pieces-*.png"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.sync_api import sync_playwright

START = 'rnbqkbnr/pppppppp/8/8/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 2'

def main():
    srv = smoke.serve()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('GM_CHROME') or None, args=['--no-sandbox'])
        for scheme in ('light', 'dark'):
            for pieces in ('staunty', 'classic'):
                ctx = smoke.new_ctx(browser, 'phone', scheme)
                page = ctx.new_page()
                page.set_viewport_size({'width': 390, 'height': 844})
                page.goto(smoke.URL); page.wait_for_selector('.home'); smoke.wait_libs(page)
                page.evaluate(f"""()=>{{const a=window.__gm.app;a.setPref('pieceSet','{pieces}');a.hooks.setPieceSet&&a.hooks.setPieceSet('{pieces}');}}""")
                page.wait_for_timeout(800)
                page.evaluate("""()=>{{const a=window.__gm.app;const g=a.game();const host=document.createElement('div');host.id='pp';host.style.cssText='max-width:358px;margin:16px';
                  document.querySelector('#screen').prepend(host);
                  const d=g.drills.find(x=>x.type==='endgame'&&/[KQRBNP].*[KQRBNP]/.test(x.payload.fen.split(' ')[0]))||g.drills[0];g.render(d,host,()=>{{}},a.ctx('lesson'));}}""")
                page.wait_for_timeout(800)
                el = page.locator('#pp .gm-board-wrap').first
                el.screenshot(path=os.path.join(smoke.SHOTS, f'park-pieces-{pieces}-{scheme}.png'))
                print('shot', pieces, scheme)
                ctx.close()
        browser.close()
    srv.shutdown()

if __name__ == '__main__':
    main()
