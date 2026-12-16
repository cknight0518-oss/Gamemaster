#!/usr/bin/env python3
"""Screenshots for the by-eye check of the Study book board: hatched dark squares, pieces cut out of the hatching,
black pieces outlined on the dark board. A busy puzzle position, both piece sets, light and dark, at phone and desktop
width. Run after `npm run build`: .venv/Scripts/python.exe tests/ui/study_board.py  -> shots/study-board-*.png"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import smoke
from playwright.sync_api import sync_playwright

SIZES = {'phone': (390, 844, 358), 'desktop': (1280, 900, 560)}

def main():
    srv = smoke.serve()
    with sync_playwright() as p:
        browser = p.chromium.launch(executable_path=os.environ.get('GM_CHROME') or None, args=['--no-sandbox'])
        for scheme in ('light', 'dark'):
            for pieces in ('staunty', 'classic'):
                for size, (w, hgt, boardw) in SIZES.items():
                    ctx = smoke.new_ctx(browser, 'phone' if size == 'phone' else 'desktop', scheme)
                    page = ctx.new_page()
                    page.set_viewport_size({'width': w, 'height': hgt})
                    page.goto(smoke.URL); page.wait_for_selector('.home'); smoke.wait_libs(page)
                    page.evaluate(f"""()=>{{const a=window.__gm.app;a.setPref('pieceSet','{pieces}');a.hooks.setPieceSet&&a.hooks.setPieceSet('{pieces}');}}""")
                    page.wait_for_timeout(600)
                    # the busiest puzzle position: most pieces on the board
                    page.evaluate(f"""()=>{{const a=window.__gm.app;const g=a.game();const host=document.createElement('div');host.id='pp';host.style.cssText='max-width:{boardw}px;margin:16px';
                      document.querySelector('#screen').prepend(host);
                      const n=d=>(d.payload&&d.payload.fen?d.payload.fen.split(' ')[0].replace(/[^A-Za-z]/g,'').length:0);
                      const d=g.drills.filter(x=>x.payload&&x.payload.fen).sort((x,y)=>n(y)-n(x))[0];g.render(d,host,()=>{{}},a.ctx('lesson'));}}""")
                    page.wait_for_timeout(900)
                    el = page.locator('#pp .gm-board-wrap').first
                    out = os.path.join(smoke.SHOTS, f'study-board-{pieces}-{size}-{scheme}.png')
                    el.screenshot(path=out)
                    print('shot', out)
                    ctx.close()
        browser.close()
    srv.shutdown()

if __name__ == '__main__':
    main()
