# Écrans aux dessins de chess.com : images CC0 de honi05/chess-positions-cv, replacées dans des écrans fabriqués
import glob
import sys
import os
import numpy as np
import cv2
import gen2d
from common import *
from build import save, jit

F = sorted(glob.glob("raw/ext/honi05/images/*"))
TE = F[::4]
TR = [f for f in F if f not in TE]


def lire(f):
    return cv2.imread(f)[..., ::-1].copy(), fen2grid(os.path.basename(f).split(".")[0].replace("-", "/"))


def melange(im, g, rng):  # échange de cases de même couleur : positions plus variées
    o = im.copy()
    h = g.copy()
    for c in (0, 1):
        s = [(r, k) for r in range(8) for k in range(8) if (r + k) % 2 == c]
        d = [s[i] for i in rng.permutation(32)]
        for (a, b), (x, y) in zip(s, d):
            o[a * 50 : a * 50 + 50, b * 50 : b * 50 + 50] = im[x * 50 : x * 50 + 50, y * 50 : y * 50 + 50]
            h[a, b] = g[x, y]
    return o, h


def go(i, N, files, name, mix):
    gen2d.R = rng = np.random.default_rng(7000 + i)
    L = []
    Q = []
    B = []
    G = []
    for j in range(N):
        im, g = lire(files[(i * N + j) % len(files)])
        if mix and rng.random() < 0.75:
            im, g = melange(im, g, rng)
        t = int(rng.integers(44, 100))
        im = cv2.resize(im, (8 * t, 8 * t), interpolation=cv2.INTER_AREA if t < 50 else cv2.INTER_CUBIC)
        if mix and rng.random() < 0.55:
            col = np.array(
                [[246, 246, 105], [155, 199, 0], [255, 170, 0], [80, 160, 220], [230, 90, 80]][
                    rng.integers(5)
                ]
            )
            a = rng.uniform(0.3, 0.55)
            for _ in range(2):
                r, c = rng.integers(0, 8, 2)
                s = np.s_[r * t : r * t + t, c * t : c * t + t]
                im[s] = (im[s] * (1 - a) + col * a).astype(np.uint8)
        x, q, _ = gen2d.scene(g, False, pre=(im, 0, t))
        p, k = order(q.astype(np.float64))
        g = np.rot90(g, k)
        a, b = letterbox(x, p)
        L.append(a)
        Q.append(b)
        B.append(warp(x, jit(p, rng, 0.05) if mix else p))
        G.append(g)
    save(name, L, Q, B, G)
    print(name, flush=True)


if __name__ == "__main__":
    from multiprocessing import Process

    P = [
        Process(target=go, args=a)
        for a in (
            (0, 1000, TR, "s2d_c0", True),
            (1, 1000, TR, "s2d_c1", True),
            (2, len(TE), TE, "h_cc", False),
        )
    ]
    [p.start() for p in P]
    [p.join() for p in P]
