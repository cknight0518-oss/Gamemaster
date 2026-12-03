"""Replays every puzzle in content/gamemaster_puzzles.json with checker/mini_chess.py.
Fails on an illegal move, and on a mate-theme puzzle that does not end in mate.
    python tools/check_puzzles.py
"""
import json, os, sys
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.join(ROOT, "checker"))
from mini_chess import Position

data = json.load(open(os.path.join(ROOT, "content", "gamemaster_puzzles.json"), encoding="utf-8"))
MATE = {"mateIn1", "mateIn2", "mateIn3", "backRankMate", "smotheredMate"}
problems = []
ids = set()
for p in data["puzzles"]:
    if p["id"] in ids:
        problems.append(f"{p['id']}: duplicate id")
    ids.add(p["id"])
    pos = Position(p["fen"])
    ok = True
    for i, u in enumerate(p["moves"]):
        m = pos.from_uci(u)
        if m is None:
            problems.append(f"{p['id']}: illegal move {u} at ply {i}")
            ok = False
            break
        pos = pos.push(m)
    if ok and MATE & set(p["sel"]) and not pos.is_checkmate():
        problems.append(f"{p['id']}: mate puzzle does not end in mate")
print(f"{len(data['puzzles'])} puzzles checked, {len(problems)} problems")
for x in problems[:50]:
    print(x)
sys.exit(1 if problems else 0)
