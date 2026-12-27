import numpy as np
import cv2

PC = "PNBRQKpnbrqk"
SQ = 32
W, H = 10 * SQ, 11 * SQ  # marge 1 case, 2 en haut


def fen2grid(f):  # rangée 0 = 8e rangée
    g = np.zeros((8, 8), np.uint8)
    for r, row in enumerate(f.split(" ")[0].split("/")):
        c = 0
        for ch in row:
            if ch.isdigit():
                c += int(ch)
            else:
                g[r, c] = PC.index(ch) + 1
                c += 1
    return g


def order(q):
    """q : a8,h8,h1,a1 (sens horaire à l'écran). Rend les coins dans l'ordre haut-gauche, haut-droit, bas-droit, bas-gauche et le décalage."""
    c = q.mean(0)
    best = None
    for k in range(4):
        p = np.roll(q, -k, 0)
        s = (p[0] + p[1]) / 2 - c
        t = (p[1] + p[2]) / 2 - c
        v = -s[1] / np.linalg.norm(s) + t[0] / np.linalg.norm(t)
        if best is None or v > best[0]:
            best = (v, k)
    return np.roll(q, -best[1], 0), best[1]


def warpM(q, sq=SQ):
    d = np.float32([[1, 2], [9, 2], [9, 10], [1, 10]]) * sq
    return cv2.getPerspectiveTransform(np.float32(q), d - 0.0)


def warp(im, q, sq=SQ):
    # suréchantillonnage x2 puis réduction : évite le crénelage
    M = warpM(q, sq * 2)
    return cv2.resize(
        cv2.warpPerspective(
            im, M, (20 * sq, 22 * sq), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
        ),
        (10 * sq, 11 * sq),
        interpolation=cv2.INTER_AREA,
    )


def letterbox(im, q=None, S=320):
    h, w = im.shape[:2]
    s = S / max(h, w)
    nw, nh = round(w * s), round(h * s)
    o = np.full((S, S, 3), 114, np.uint8)
    x, y = (S - nw) // 2, (S - nh) // 2
    o[y : y + nh, x : x + nw] = cv2.resize(im, (nw, nh), interpolation=cv2.INTER_AREA)
    return o, (None if q is None else q * s + [x, y])
