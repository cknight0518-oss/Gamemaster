"""Exact solver for king and pawn versus king (white has the pawn).

Values: for every legal position, whether White wins (promotes safely or mates) with best play,
plus distance (plies) for wins. Win condition on promotion: the new queen (or rook) is not
immediately capturable and Black is not stalemated; KQK and KRK are always wins otherwise.
"""
import itertools, pickle, os

K_OFF = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
KMOVES = []
for s in range(64):
    r, f = divmod(s, 8)
    KMOVES.append([(r + dr) * 8 + f + df for dr, df in K_OFF if 0 <= r + dr < 8 and 0 <= f + df < 8])


def adj(a, b):
    return max(abs(a // 8 - b // 8), abs(a % 8 - b % 8)) <= 1


def pawn_att(p):
    r, f = divmod(p, 8)
    return [(r + 1) * 8 + f + d for d in (-1, 1) if 0 <= f + d < 8 and r + 1 < 8]


def black_moves(wk, bk, wp):
    """Black king moves; capturing the pawn ends as a draw (returns 'cap')."""
    out = []
    att = set(pawn_att(wp))
    for t in KMOVES[bk]:
        if adj(t, wk) or t in att:
            continue
        if t == wp:
            out.append("cap")
            continue
        out.append((wk, t, wp))
    return out


def in_check_black(wk, bk, wp):
    return bk in pawn_att(wp)


def promo_result(wk, bk, q):
    """After promotion to a piece on square q, Black to move. True = White wins."""
    r, f = divmod(q, 8)
    # queen attack squares from q (blocked only by white king)
    def qattacks(sqr, rook_only=False):
        dirs = [(1, 0), (-1, 0), (0, 1), (0, -1)] + ([] if rook_only else [(1, 1), (1, -1), (-1, 1), (-1, -1)])
        res = set()
        for dr, df in dirs:
            rr, ff = r + dr, f + df
            while 0 <= rr < 8 and 0 <= ff < 8:
                x = rr * 8 + ff
                res.add(x)
                if x == wk or x == bk:
                    break
                rr += dr
                ff += df
        return res
    return qattacks  # factory used below


def promotion_wins(wk, bk, q, rook_only):
    r, f = divmod(q, 8)
    dirs = [(1, 0), (-1, 0), (0, 1), (0, -1)] + ([] if rook_only else [(1, 1), (1, -1), (-1, 1), (-1, -1)])
    att = set()
    for dr, df in dirs:
        rr, ff = r + dr, f + df
        while 0 <= rr < 8 and 0 <= ff < 8:
            x = rr * 8 + ff
            att.add(x)
            if x == wk:
                break
            if x == bk:
                att.add(x)  # x-ray not needed; king is attacked
                # squares behind the king along the line are also attacked for escape purposes
                rr2, ff2 = rr + dr, ff + df
                if 0 <= rr2 < 8 and 0 <= ff2 < 8:
                    att.add(rr2 * 8 + ff2)
                break
            rr += dr
            ff += df
    escapes = []
    for t in KMOVES[bk]:
        if adj(t, wk):
            continue
        if t == q:
            # capture the new piece if it is not defended by the white king
            if not adj(q, wk):
                return False  # piece lost -> draw
            continue
        if t in att:
            continue
        escapes.append(t)
    in_check = bk in att
    if not escapes and not in_check:
        return False  # stalemate
    return True  # KQK/KRK with piece safe: win (mate if no escapes and in check)


def solve(cache="/home/claude/checker/kpk.pkl"):
    if os.path.exists(cache):
        return pickle.load(open(cache, "rb"))
    states = []
    for wk in range(64):
        for bk in range(64):
            if adj(wk, bk):
                continue
            for wp in range(8, 56):
                if wp in (wk, bk):
                    continue
                states.append((wk, bk, wp))
    W = {}  # white to move: plies to win or None
    B = {}  # black to move
    legalB = [s for s in states if not (s[0] in pawn_att(s[2]) and False)]
    # black-to-move positions where white king is in check are impossible (pawn can't check own king)
    # white-to-move positions where black king is attacked by pawn are illegal
    wstates = [s for s in states if not in_check_black(*s)]
    bstates = states
    # successor lists
    wsucc = {}
    for wk, bk, wp in wstates:
        moves = []  # list of ('win') or ('B', state)
        for t in KMOVES[wk]:
            if adj(t, bk) or t == wp:
                continue
            moves.append(("B", (t, bk, wp)))
        # pawn moves
        f = wp % 8
        one = wp + 8
        if one != bk and one != wk:
            if one >= 56:
                moves.append(("P", promotion_wins(wk, bk, one, False) or promotion_wins(wk, bk, one, True)))
            else:
                moves.append(("B", (wk, bk, one)))
                if wp // 8 == 1:
                    two = wp + 16
                    if two != bk and two != wk:
                        moves.append(("B", (wk, bk, two)))
        wsucc[(wk, bk, wp)] = moves
    bsucc = {s: black_moves(*s) for s in bstates}
    # retrograde-style iteration
    for s in wstates:
        W[s] = None
    for s in bstates:
        B[s] = None
    # wins by immediate promotion
    for s, mv in wsucc.items():
        if any(k == "P" and v for k, v in mv):
            W[s] = 1
    # checkmate by king+pawn: black to move, in check, no moves
    for s, mv in bsucc.items():
        if not mv and in_check_black(*s):
            B[s] = 0
    changed = True
    ply = 1
    while changed:
        changed = False
        ply += 1
        # black to move: win if every move leads to white-win, and black has moves (else stalemate=draw)
        for s, mv in bsucc.items():
            if B[s] is not None:
                continue
            if not mv:
                continue  # stalemate (checkmate impossible with lone pawn giving check? handled below)
            if all(m != "cap" and W.get(m) is not None for m in mv):
                B[s] = 1 + max(W[m] for m in mv)
                changed = True
        for s, mv in wsucc.items():
            if W[s] is not None:
                continue
            best = None
            for k, v in mv:
                if k == "B" and B.get(v) is not None:
                    d = 1 + B[v]
                    best = d if best is None else min(best, d)
            if best is not None:
                W[s] = best
                changed = True
    res = (W, B, wsucc, bsucc)
    pickle.dump(res, open(cache, "wb"))
    return res
