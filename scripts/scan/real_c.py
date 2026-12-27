# Photos réelles et leurs coins (contours de dopaul). La photo et le contour doivent venir de la même ligne :
# d'un jeu de données à l'autre, un même nom peut désigner une photo retournée ou recadrée.
import pyarrow.parquet as pq
import ast
import cv2
import numpy as np
from common import *

A = lambda r: ast.literal_eval(r["annotations"]) if isinstance(r["annotations"], str) else r["annotations"]


def quad(p):
    h = cv2.convexHull(np.float32(np.array(p, float).reshape(-1, 2)))
    for e in np.linspace(0.005, 0.1, 40):
        a = cv2.approxPolyDP(h, e * cv2.arcLength(h, True), True)
        if len(a) == 4:
            break
    a = a.reshape(-1, 2)
    if cv2.contourArea(a, True) < 0:
        a = a[::-1]
    return a.astype(float) if len(a) == 4 else None


def garde(nom):
    return sum(map(ord, nom)) % 5 == 0  # noms réservés au test


if __name__ == "__main__":
    L = []
    Q = []
    N = []
    for s in ("train", "valid", "test"):
        for r in pq.read_table(f"raw/dopaul/chess-board-segmentation/{s}.parquet").to_pylist():
            q = quad(A(r)["polygon"][0])
            if q is None or q.min() < 0.008 or q.max() > 0.992:
                continue
            im = cv2.imdecode(np.frombuffer(r["image"]["bytes"], np.uint8), 1)[..., ::-1].copy()
            h, w = im.shape[:2]
            l, ql = letterbox(im, order(q * [w, h])[0])
            L.append(l)
            Q.append(ql)
            N.append(r["image_id"].split(".rf")[0])
    np.savez("real_c.npz", L=L, Q=np.array(Q, np.float32), N=N)
    print(len(N), sum(map(garde, N)))
