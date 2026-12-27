# Photos réelles et leurs pièces : boîtes de dopaul, coins trouvés par le réseau des coins déjà entraîné.
# On ne garde que les photos où la lecture des boîtes et celle du réseau des pièces se confirment (≥ 90 % des cases).
import pyarrow.parquet as pq
import cv2
import numpy as np
import torch
from common import *
from net import *
from real_c import A, garde

MAP = [PC.index(c) + 1 for c in "bknpqrBKNPQR"]  # bB bK bN bP bQ bR wB wK wN wP wQ wR
torch.set_num_threads(2)
C = CornerNet(False)
C.load_state_dict(torch.load("corner.pt"))
C.eval()
P = BoardNet(False)
P.load_state_dict(torch.load("board.pt"))
P.eval()
T = lambda x: torch.from_numpy(np.ascontiguousarray(x))[None].permute(0, 3, 1, 2).float()


def coins(im):
    h, w = im.shape[:2]
    l, _ = letterbox(im)
    s = 320 / max(h, w)
    m = C(T(l))[0, 0].sigmoid().numpy().copy()
    p = []
    v = 1
    for _ in range(4):
        y, x = np.unravel_index(m.argmax(), m.shape)
        v = min(v, m[y, x])
        Y, X = np.mgrid[max(0, y - 2) : min(80, y + 3), max(0, x - 2) : min(80, x + 3)]
        g = m[Y, X] + 1e-6
        p.append([(g * X).sum() / g.sum(), (g * Y).sum() / g.sum()])
        m[max(0, y - 6) : y + 7, max(0, x - 6) : x + 7] = 0
    p = (np.array(p) + 0.5) * 4 - [(320 - round(w * s)) // 2, (320 - round(h * s)) // 2]
    p /= s
    c = p.mean(0)
    p = p[np.argsort(np.arctan2(p[:, 1] - c[1], p[:, 0] - c[0]))]
    return order(p)[0], v


def main():
    B = []
    G = []
    N = []
    ko = [0, 0, 0]
    prev = []
    with torch.no_grad():
        for s in ("train", "valid", "test"):
            for r in pq.read_table(f"raw/dopaul/chess-pieces-merged/{s}.parquet").to_pylist():
                if "dominique" not in r["source_dataset"]:
                    continue
                im = cv2.imdecode(np.frombuffer(r["image"]["bytes"], np.uint8), 1)[..., ::-1].copy()
                h, w = im.shape[:2]
                a = A(r)
                q, v = coins(im)
                M = cv2.getPerspectiveTransform(np.float32(q), np.float32([[0, 0], [8, 0], [8, 8], [0, 8]]))
                g = np.zeros((8, 8), np.uint8)
                col = 0
                for c, x, y, bw, bh in zip(
                    a["class_id"], a["x_center"], a["y_center"], a["width"], a["height"]
                ):
                    z, t = cv2.perspectiveTransform(
                        np.float32([[[x * w, (y + bh / 2) * h - 0.35 * min(bw * w, bh * h)]]]), M
                    )[0, 0]
                    if -0.05 < z < 8.05 and -0.05 < t < 8.05:
                        z, t = min(int(max(z, 0)), 7), min(int(max(t, 0)), 7)
                        col += g[t, z] > 0
                        g[t, z] = MAP[c]
                b = warp(im, q)
                y = P(T(b))[0][0].argmax(-1).numpy()
                occ = ((y > 0) == (g > 0)).mean()
                acc = (y == g).mean()
                if v < 0.08:
                    ko[0] += 1
                    continue
                if col or (g == 6).sum() > 1 or (g == 12).sum() > 1:
                    ko[1] += 1
                    continue
                if occ < 0.95 or acc < 0.85:
                    ko[2] += 1
                    prev.append((b, g, acc))
                    continue
                rg = np.random.default_rng(len(N))
                B.append(
                    np.stack(
                        [b] + [warp(im, q + rg.normal(0, 0.07 * np.ptp(q) / 16, q.shape)) for _ in range(3)]
                    )
                )
                G.append(g)
                N.append(r["image_id"].split(".rf")[0])
    print(len(N), "gardées, test", sum(map(garde, N)), "rejets", ko)
    np.savez("real_b.npz", B=np.array(B), G=np.array(G), N=N)
    o = []
    for b, g, ac in [(B[i][0], G[i], 1) for i in range(0, len(B), max(1, len(B) // 6))][:6] + prev[:6]:
        b = b.copy()
        cv2.putText(b, f"{ac:.2f}", (4, 12), 0, 0.45, (255, 0, 0), 1)
        for r in range(8):
            for c in range(8):
                if g[r, c]:
                    cv2.putText(b, PC[g[r, c] - 1], (32 * c + 34, 32 * r + 94), 0, 0.45, (255, 0, 0), 1)
        o.append(b)
    if len(o) == 12:
        cv2.imwrite("/tmp/v.jpg", np.vstack([np.hstack(o[:6]), np.hstack(o[6:])])[..., ::-1])


if __name__ == "__main__":
    main()
