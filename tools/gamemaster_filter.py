import sys, csv, json, random
random.seed(17)
MODULES = {
 1: ["fork","pin","skewer","discoveredAttack","doubleCheck","hangingPiece","deflection","attraction"],
 2: ["mateIn1","mateIn2","mateIn3","backRankMate","smotheredMate"],
 3: ["pawnEndgame","rookEndgame"],
}
THEME_MOD = {t:m for m,ts in MODULES.items() for t in ts}
BANDS = list(range(800, 2200, 200))          # 7 bands of 200 points
PER_BAND = 29                                 # about 200 per theme
res = {(t,b):[] for t in THEME_MOD for b in BANDS}
seen = {k:0 for k in res}
r = csv.reader(sys.stdin); next(r)
n = 0
for row in r:
    n += 1
    pid, fen, moves, rating, rd, pop, plays, themes = row[:8]
    rating=int(rating)
    if not (800 <= rating < 2200) or int(rd) > 90 or int(pop) < 85 or int(plays) < 500: continue
    ts = themes.split()
    b = 800 + (rating-800)//200*200
    for t in ts:
        if t in THEME_MOD:
            k=(t,b); seen[k]+=1
            L=res[k]
            if len(L) < PER_BAND: L.append(row)
            else:
                j=random.randrange(seen[k])
                if j < PER_BAND: L[j]=row
out = {}
for (t,b),L in res.items():
    for row in L:
        pid=row[0]
        if pid in out: out[pid]["sel"].append(t); continue
        out[pid]={"id":pid,"fen":row[1],"moves":row[2].split(),"rating":int(row[3]),"themes":row[7].split(),"sel":[t]}
items=list(out.values())
for it in items:
    it["module"]=min(THEME_MOD[t] for t in it["sel"])
json.dump({"source":"Lichess puzzle database (CC0), database.lichess.org","rowsScanned":n,"puzzles":items},
          open(sys.argv[1],"w"), separators=(",",":"))
print("rows",n,"kept",len(items))
