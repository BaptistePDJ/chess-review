import sys
import glob
import numpy as np
import cv2
import pyarrow.parquet as pq
import os
import ast
from common import *

cv2.setNumThreads(1)


def jit(q, rng, s=0.08):
    side = np.sqrt(abs(cv2.contourArea(q.astype(np.float32))))
    return q + rng.normal(0, s * side / 8, q.shape)


def save(n, L, Q, B, G):
    np.savez(
        f"c/{n}.tmp.npz",
        L=np.array(L, np.uint8),
        Q=np.array(Q, np.float32),
        B=np.array(B, np.uint8),
        G=np.array(G, np.uint8),
    )
    os.replace(f"c/{n}.tmp.npz", f"c/{n}.npz")


def render(f, n, test=False, lim=None):
    if os.path.exists(f"c/{n}.npz"):
        return
    rng = np.random.default_rng(sum(map(ord, n)))
    L = []
    Q = []
    B = []
    G = []
    E = []
    for b in pq.ParquetFile(f).iter_batches(50, columns=["image", "fen", "corners", "elevation"]):
        for r in b.to_pylist():
            im = cv2.imdecode(np.frombuffer(r["image"]["bytes"], np.uint8), 1)[..., ::-1].copy()
            c = np.array(r["corners"], np.float64)
            q = c[[3, 2, 1, 0]]
            g = fen2grid(r["fen"])
            p, k = order(q)
            g = np.rot90(g, k)
            if test:
                if r["elevation"] < 20:
                    continue
                B.append(warp(im, p))
                G.append(g)
                a, b2 = letterbox(im, p)
                L.append(a)
                Q.append(b2)
                if len(B) >= lim:
                    return save(n, L, Q, B, G)
                continue
            # recadrage aléatoire (l'utilisateur cadre l'échiquier) pour le détecteur de coins
            x0, y0 = p.min(0)
            x1, y1 = p.max(0)
            s = max(x1 - x0, y1 - y0)
            m = rng.uniform(0.03, 0.6, 4) * s
            X0, Y0 = int(max(0, x0 - m[0])), int(max(0, y0 - m[1]))
            X1, Y1 = int(min(im.shape[1], x1 + m[2])), int(min(im.shape[0], y1 + m[3]))
            a, b2 = letterbox(im[Y0:Y1, X0:X1], p - [X0, Y0])
            L.append(a)
            Q.append(b2)
            if r["elevation"] >= 15:
                for j in range(2):
                    B.append(warp(im, jit(p, rng)))
                    G.append(g)
    save(n, L, Q, B, G)


def synth(i, N, hold=False):
    import gen2d

    n = ("h2d" if hold else "s2d") + f"_{i}"
    if os.path.exists(f"c/{n}.npz"):
        return
    gen2d.R = np.random.default_rng(1000 + i)
    rng = gen2d.R
    F = [
        f
        for k in glob.glob("raw/hf/train/*.parquet")[:6]
        for f in pq.read_table(k, columns=["fen"])["fen"].to_pylist()
    ]
    L = []
    Q = []
    B = []
    G = []
    for _ in range(N):
        g = fen2grid(F[rng.integers(len(F))])
        fl = rng.random() < 0.35
        if fl:
            g = g[::-1, ::-1]
        elif rng.random() < 0.12:
            g = rng.permutation(g.reshape(-1)).reshape(8, 8)
        im, q, _ = gen2d.scene(g, fl, hold)
        p, k = order(q.astype(np.float64))
        g = np.rot90(g, k)
        a, b = letterbox(im, p)
        L.append(a)
        Q.append(b)
        B.append(warp(im, p if hold else jit(p, rng, 0.05)))
        G.append(g)
    save(n, L, Q, B, G)


def job(a):
    try:
        k = a[0]
        {"r": render, "s": synth}[k](*a[1:])
        print(a, "ok", flush=True)
    except Exception as e:
        print(a, repr(e), flush=True)


if __name__ == "__main__":
    from multiprocessing import Pool

    tr = sorted(glob.glob("raw/hf/train/*.parquet"))
    J = [
        ("r", f"raw/hf/{s}/00000.parquet", "t_" + s, True, 300)
        for s in ("test_iid", "test_unseen_pieces", "test_all_hard", "test_unseen_lighting")
    ] + [("s", 900, 400, True)]
    a = [("r", f, "r_" + f[-13:-8]) for f in tr]
    b = [("s", i, 1000) for i in range(18)]
    while a or b:
        if a:
            J.append(a.pop(0))
        if b:
            J.append(b.pop(0))
        if b:
            J.append(b.pop(0))
    with Pool(4, maxtasksperchild=1) as p:
        list(p.imap_unordered(job, J))
