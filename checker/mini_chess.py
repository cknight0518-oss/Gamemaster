"""Minimal legal-move chess library for validating positions and move lines.

Board: list of 64, index = rank*8 + file (a1 = 0, h8 = 63). Pieces 'PNBRQK' white, lowercase black, '.' empty.
Supports castling, en passant, promotion, check, checkmate, stalemate, SAN and UCI.
"""

FILES = "abcdefgh"
N_OFF = [(1, 2), (2, 1), (2, -1), (1, -2), (-1, -2), (-2, -1), (-2, 1), (-1, 2)]
K_OFF = [(1, 0), (1, 1), (0, 1), (-1, 1), (-1, 0), (-1, -1), (0, -1), (1, -1)]
B_DIR = [(1, 1), (1, -1), (-1, 1), (-1, -1)]
R_DIR = [(1, 0), (-1, 0), (0, 1), (0, -1)]


def sq(name):
    return (int(name[1]) - 1) * 8 + FILES.index(name[0])


def name(s):
    return FILES[s % 8] + str(s // 8 + 1)


def white(p):
    return p.isupper()


class Position:
    def __init__(self, fen="rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1"):
        parts = fen.split()
        if len(parts) < 4:
            raise ValueError("FEN needs at least 4 fields")
        rows = parts[0].split("/")
        if len(rows) != 8:
            raise ValueError("FEN board needs 8 ranks")
        self.b = ["."] * 64
        for ri, row in enumerate(rows):
            r = 7 - ri
            f = 0
            for c in row:
                if c.isdigit():
                    f += int(c)
                else:
                    if c not in "PNBRQKpnbrqk":
                        raise ValueError("bad piece " + c)
                    if f > 7:
                        raise ValueError("rank too long")
                    self.b[r * 8 + f] = c
                    f += 1
            if f != 8:
                raise ValueError("rank length != 8")
        if parts[1] not in ("w", "b"):
            raise ValueError("side to move")
        self.wtm = parts[1] == "w"
        self.castle = "" if parts[2] == "-" else parts[2]
        self.ep = None if parts[3] == "-" else sq(parts[3])
        self.half = int(parts[4]) if len(parts) > 4 else 0
        self.full = int(parts[5]) if len(parts) > 5 else 1

    def copy(self):
        p = Position.__new__(Position)
        p.b = self.b[:]
        p.wtm, p.castle, p.ep, p.half, p.full = self.wtm, self.castle, self.ep, self.half, self.full
        return p

    def fen(self):
        rows = []
        for r in range(7, -1, -1):
            s, e = "", 0
            for f in range(8):
                c = self.b[r * 8 + f]
                if c == ".":
                    e += 1
                else:
                    if e:
                        s += str(e)
                        e = 0
                    s += c
            if e:
                s += str(e)
            rows.append(s)
        return "%s %s %s %s %d %d" % ("/".join(rows), "w" if self.wtm else "b", self.castle or "-",
                                      name(self.ep) if self.ep is not None else "-", self.half, self.full)

    # ---------- attacks ----------
    def attacked(self, s, by_white):
        r, f = divmod(s, 8)
        b = self.b
        # pawns
        pr = r - 1 if by_white else r + 1
        pawn = "P" if by_white else "p"
        if 0 <= pr < 8:
            for df in (-1, 1):
                ff = f + df
                if 0 <= ff < 8 and b[pr * 8 + ff] == pawn:
                    return True
        kn = "N" if by_white else "n"
        for dr, df in N_OFF:
            rr, ff = r + dr, f + df
            if 0 <= rr < 8 and 0 <= ff < 8 and b[rr * 8 + ff] == kn:
                return True
        kg = "K" if by_white else "k"
        for dr, df in K_OFF:
            rr, ff = r + dr, f + df
            if 0 <= rr < 8 and 0 <= ff < 8 and b[rr * 8 + ff] == kg:
                return True
        bq = ("B", "Q") if by_white else ("b", "q")
        rq = ("R", "Q") if by_white else ("r", "q")
        for dirs, set_ in ((B_DIR, bq), (R_DIR, rq)):
            for dr, df in dirs:
                rr, ff = r + dr, f + df
                while 0 <= rr < 8 and 0 <= ff < 8:
                    c = b[rr * 8 + ff]
                    if c != ".":
                        if c in set_:
                            return True
                        break
                    rr += dr
                    ff += df
        return False

    def king(self, w):
        return self.b.index("K" if w else "k")

    def in_check(self, w=None):
        if w is None:
            w = self.wtm
        return self.attacked(self.king(w), not w)

    # ---------- moves: (from, to, promo) ----------
    def pseudo(self):
        b, w = self.b, self.wtm
        out = []
        for s in range(64):
            p = b[s]
            if p == "." or white(p) != w:
                continue
            r, f = divmod(s, 8)
            u = p.upper()
            if u == "P":
                d = 1 if w else -1
                start = 1 if w else 6
                last = 7 if w else 0
                t = s + 8 * d
                if 0 <= t < 64 and b[t] == ".":
                    if t // 8 == last:
                        out += [(s, t, q) for q in "qrbn"]
                    else:
                        out.append((s, t, None))
                        t2 = s + 16 * d
                        if r == start and b[t2] == ".":
                            out.append((s, t2, None))
                for df in (-1, 1):
                    ff = f + df
                    rr = r + d
                    if 0 <= ff < 8 and 0 <= rr < 8:
                        t = rr * 8 + ff
                        c = b[t]
                        if (c != "." and white(c) != w) or t == self.ep:
                            if rr == last:
                                out += [(s, t, q) for q in "qrbn"]
                            else:
                                out.append((s, t, None))
            elif u in "NK":
                for dr, df in (N_OFF if u == "N" else K_OFF):
                    rr, ff = r + dr, f + df
                    if 0 <= rr < 8 and 0 <= ff < 8:
                        t = rr * 8 + ff
                        c = b[t]
                        if c == "." or white(c) != w:
                            out.append((s, t, None))
                if u == "K":
                    out += self._castles()
            else:
                dirs = B_DIR if u == "B" else R_DIR if u == "R" else B_DIR + R_DIR
                for dr, df in dirs:
                    rr, ff = r + dr, f + df
                    while 0 <= rr < 8 and 0 <= ff < 8:
                        t = rr * 8 + ff
                        c = b[t]
                        if c == ".":
                            out.append((s, t, None))
                        else:
                            if white(c) != w:
                                out.append((s, t, None))
                            break
                        rr += dr
                        ff += df
        return out

    def _castles(self):
        b, w, out = self.b, self.wtm, []
        if w:
            if "K" in self.castle and b[4] == "K" and b[7] == "R" and b[5] == b[6] == "." and \
                    not any(self.attacked(x, False) for x in (4, 5, 6)):
                out.append((4, 6, None))
            if "Q" in self.castle and b[4] == "K" and b[0] == "R" and b[1] == b[2] == b[3] == "." and \
                    not any(self.attacked(x, False) for x in (4, 3, 2)):
                out.append((4, 2, None))
        else:
            if "k" in self.castle and b[60] == "k" and b[63] == "r" and b[61] == b[62] == "." and \
                    not any(self.attacked(x, True) for x in (60, 61, 62)):
                out.append((60, 62, None))
            if "q" in self.castle and b[60] == "k" and b[56] == "r" and b[57] == b[58] == b[59] == "." and \
                    not any(self.attacked(x, True) for x in (60, 59, 58)):
                out.append((60, 58, None))
        return out

    def push(self, m):
        s, t, promo = m
        p = self.copy()
        b = p.b
        pc = b[s]
        cap = b[t]
        u = pc.upper()
        if u == "P" and t == self.ep and cap == ".":
            b[t - 8 if self.wtm else t + 8] = "."
            cap = "p"
        b[t] = pc
        b[s] = "."
        if promo:
            b[t] = promo.upper() if self.wtm else promo
        if u == "K" and abs(t - s) == 2:
            if t == 6:
                b[5], b[7] = "R", "."
            elif t == 2:
                b[3], b[0] = "R", "."
            elif t == 62:
                b[61], b[63] = "r", "."
            elif t == 58:
                b[59], b[56] = "r", "."
        cr = p.castle
        for x, rights in ((4, "KQ"), (60, "kq"), (0, "Q"), (7, "K"), (56, "q"), (63, "k")):
            if s == x or t == x:
                for ch in rights:
                    cr = cr.replace(ch, "")
        p.castle = cr
        p.ep = (s + t) // 2 if u == "P" and abs(t - s) == 16 else None
        p.half = 0 if (u == "P" or cap != ".") else self.half + 1
        if not self.wtm:
            p.full += 1
        p.wtm = not self.wtm
        return p

    def legal(self):
        out = []
        for m in self.pseudo():
            n = self.push(m)
            if not n.attacked(n.king(self.wtm), n.wtm):
                out.append(m)
        return out

    def is_checkmate(self):
        return self.in_check() and not self.legal()

    def is_stalemate(self):
        return not self.in_check() and not self.legal()

    # ---------- notation ----------
    def uci(self, m):
        return name(m[0]) + name(m[1]) + (m[2] or "")

    def from_uci(self, u):
        for m in self.legal():
            if self.uci(m) == u:
                return m
        return None

    def san(self, m):
        s, t, promo = m
        pc = self.b[s]
        u = pc.upper()
        if u == "K" and abs(t - s) == 2:
            base = "O-O" if t % 8 == 6 else "O-O-O"
        else:
            cap = self.b[t] != "." or (u == "P" and t == self.ep)
            if u == "P":
                base = (FILES[s % 8] + "x" if cap else "") + name(t)
                if promo:
                    base += "=" + promo.upper()
            else:
                others = [x for x in self.legal() if x[1] == t and x[0] != s and self.b[x[0]] == pc]
                dis = ""
                if others:
                    if all(o[0] % 8 != s % 8 for o in others):
                        dis = FILES[s % 8]
                    elif all(o[0] // 8 != s // 8 for o in others):
                        dis = str(s // 8 + 1)
                    else:
                        dis = name(s)
                base = u + dis + ("x" if cap else "") + name(t)
        n = self.push(m)
        if n.in_check():
            base += "#" if not n.legal() else "+"
        return base

    def from_san(self, san):
        clean = san.rstrip("+#!?")
        for m in self.legal():
            if self.san(m).rstrip("+#") == clean:
                return m
        return None


def perft(p, d):
    if d == 0:
        return 1
    return sum(perft(p.push(m), d - 1) for m in p.legal())
