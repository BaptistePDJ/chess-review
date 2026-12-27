import pyarrow.parquet as pq
import ast
import cv2
import numpy as np
from common import *

# classes : bB bK bN bP bQ bR wB wK wN wP wQ wR
MAP = [PC.index(c) + 1 for c in "bknpqrBKNPQR"]


def quad(p):
    p = np.array(p, float).reshape(-1, 2)
    h = cv2.convexHull(np.float32(p))
    for e in np.linspace(0.005, 0.1, 40):
        a = cv2.approxPolyDP(h, e * cv2.arcLength(h, True), True)
        if len(a) == 4:
            break
    a = a.reshape(-1, 2)
    if cv2.contourArea(a, True) < 0:
        a = a[::-1]
    return a.astype(float) if len(a) == 4 else None


seg = {}
L = []
Q = []
B = []
G = []
N = []
bad = 0
A = lambda r: ast.literal_eval(r["annotations"]) if isinstance(r["annotations"], str) else r["annotations"]
for s in ("train", "valid", "test"):
    for r in pq.read_table(f"raw/dopaul/chess-board-segmentation/{s}.parquet").to_pylist():
        seg[r["image_id"].split(".rf")[0]] = quad(A(r)["polygon"][0])
seen = set()
for s in ("train", "valid", "test"):
    for r in pq.read_table(f"raw/dopaul/chess-pieces-merged/{s}.parquet").to_pylist():
        k = r["image_id"].split(".rf")[0]
        if "dominique" not in r["source_dataset"] or seg.get(k) is None or k in seen:
            continue
        im = cv2.imdecode(np.frombuffer(r["image"]["bytes"], np.uint8), 1)[..., ::-1].copy()
        h, w = im.shape[:2]
        a = A(r)
        q = seg[k] * [w, h]
        p, _ = order(q)
        M = cv2.getPerspectiveTransform(np.float32(p), np.float32([[0, 0], [8, 0], [8, 8], [0, 8]]))
        g = np.zeros((8, 8), np.uint8)
        col = 0
        for c, x, y, bw, bh in zip(a["class_id"], a["x_center"], a["y_center"], a["width"], a["height"]):
            pt = np.float32([[[x * w, (y + bh / 2) * h - 0.35 * min(bw * w, bh * h)]]])
            u, v = cv2.perspectiveTransform(pt, M)[0, 0]
            if -0.05 < u < 8.05 and -0.05 < v < 8.05:
                u, v = min(int(max(u, 0)), 7), min(int(max(v, 0)), 7)
                col += g[v, u] > 0
                g[v, u] = MAP[c]
        bad += col > 0
        if col:
            continue
        if (g == 6).sum() > 1 or (g == 12).sum() > 1:
            continue
        seen.add(k)
        l, ql = letterbox(im, p)
        L.append(l)
        Q.append(ql)
        G.append(g)
        N.append(k)
        B.append(
            np.stack(
                [warp(im, p)]
                + [
                    warp(im, p + np.random.default_rng(i).normal(0, 0.07 * np.ptp(p) / 16, p.shape))
                    for i in range(3)
                ]
            )
        )
print(len(N), "collisions", bad)
np.savez("real.npz", L=L, Q=np.array(Q, np.float32), B=np.array(B), G=G, N=N)
