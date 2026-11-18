import kpk
from mini_chess import Position, sq, name
W,B,WS,BS = kpk.solve()
def state(fen):
    p=Position(fen); b=p.b
    return (b.index('K'), b.index('k'), b.index('P')), p.wtm
def val(fen):
    s,w=state(fen)
    v=(W if w else B).get(s,'illegal')
    return 'illegal' if v=='illegal' else ('WIN' if v is not None else 'DRAW')
def winning_moves(fen):
    """For white to move: list of (uci, outcome). For black to move: moves and whether white still wins."""
    p=Position(fen); out=[]
    for m in p.legal():
        n=p.push(m)
        u=p.uci(m)
        if 'p' not in ''.join(n.b).lower().replace('k','') or 'P' not in n.b:
            res='DRAW'  # pawn captured
        elif any(c in n.b for c in 'QR'):
            res='PROMO'
        else:
            res=val(n.fen())
        out.append((u, p.san(m), res))
    return out
