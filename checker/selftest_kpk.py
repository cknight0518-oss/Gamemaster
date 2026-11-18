import random
from kpk_util import *
from mini_chess import Position, name
def fen_of(wk,bk,wp,stm):
    b=['.']*64; b[wk]='K'; b[bk]='k'; b[wp]='P'
    rows=[]
    for r in range(7,-1,-1):
        row='';e=0
        for f in range(8):
            c=b[r*8+f]
            if c=='.': e+=1
            else:
                if e: row+=str(e); e=0
                row+=c
        if e: row+=str(e)
        rows.append(row)
    return '/'.join(rows)+' %s - - 0 1'%stm
random.seed(1); mism=0; n=0
for s in random.sample(list(WS.keys()),3000):
    wk,bk,wp=s
    if wp//8==6: continue
    p=Position(fen_of(wk,bk,wp,'w'))
    mine=sorted(p.uci(m) for m in p.legal())
    sol=[]
    for k,v in WS[s]:
        if k=='B':
            sol.append(name(wk)+name(v[0]) if v[0]!=wk else name(wp)+name(v[2]))
    if sorted(sol)!=mine: mism+=1
    n+=1
# black side
bm=0; bn=0
for s in random.sample(list(BS.keys()),3000):
    wk,bk,wp=s
    p=Position(fen_of(wk,bk,wp,'b'))
    if p.in_check(True): continue
    mine=sorted(p.uci(m) for m in p.legal())
    sol=sorted(name(bk)+(name(wp) if v=='cap' else name(v[1])) for v in BS[s])
    if sol!=mine: bm+=1
    bn+=1
print("white-to-move checked",n,"mismatches",mism,"| black-to-move checked",bn,"mismatches",bm)
tests=[
 ("Ke6 Pe5 vs Ke8, White to move","4k3/8/4K3/4P3/8/8/8/8 w - - 0 1","WIN"),
 ("Ke6 Pe5 vs Ke8, Black to move","4k3/8/4K3/4P3/8/8/8/8 b - - 0 1","WIN"),
 ("Ke5 Pe4 vs Ke7, White to move","8/4k3/8/4K3/4P3/8/8/8 w - - 0 1","DRAW"),
 ("Ke5 Pe4 vs Ke7, Black to move","8/4k3/8/4K3/4P3/8/8/8 b - - 0 1","WIN"),
 ("Kb6 Pa5 vs Ka8, White to move","k7/8/1K6/P7/8/8/8/8 w - - 0 1","DRAW"),
 ("Kb6 Pa5 vs Ka8, Black to move","k7/8/1K6/P7/8/8/8/8 b - - 0 1","DRAW"),
 ("Square: Kh1 Pa4 vs Kg4, Black to move","8/8/8/8/P5k1/8/8/7K b - - 0 1","WIN"),
 ("Square: Kh1 Pa4 vs Kf4, Black to move","8/8/8/8/P4k2/8/8/7K b - - 0 1","DRAW"),
 ("Ke6 Pe5 vs Ke8 but pawn on e7? stalemate trap: Ke6 Pe7 vs Ke8, White to move","4k3/4P3/4K3/8/8/8/8/8 w - - 0 1","DRAW"),
]
for t,fen,exp in tests:
    got=val(fen); print(("OK  " if got==exp else "FAIL"),t,got)
