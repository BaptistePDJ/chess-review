import torch
import numpy as np
import time
import sys
import torch.nn.functional as F
from net import *
from data import *

cv2.setNumThreads(1)
torch.set_num_threads(int(sys.argv[2]))
torch.set_flush_denormal(True)
np.random.seed(2)
STEPS = int(sys.argv[1])
BS = 32
X, Y, K = load("B")
fl = [(i, j) for i, x in enumerate(X) for j in range(len(x))]
kind = np.concatenate(K)
r3 = np.where(kind == 0)[0]
r2 = np.where(kind == 1)[0]
FT = len(sys.argv) > 3
PE = FT and sys.argv[3] == "perso"
PZ = np.load("perso.npz") if PE else None
PB, PG, PDB, PDG = (PZ["B"], PZ["G"], PZ["DB"], PZ["DG"]) if PE else (None,) * 4
from real_c import garde

R = np.load("real_b.npz")
RB, RG = R["B"], R["G"]
tr = np.array([i for i, n in enumerate(R["N"]) if not garde(n)])
te = np.array([i for i, n in enumerate(R["N"]) if garde(n)])
cc = [(i, j) for i, x in enumerate(X) if "s2d_c" in str(x.filename) for j in range(len(x))]
print("chess.com", len(cc))
print(len(r3), len(r2), len(tr), flush=True)


def motif(im, g, rng):  # logo ou inscription imprimés sur une case vide : ce n'est pas une pièce
    e = np.argwhere(g == 0)
    im = im.copy()
    col = tuple(
        int(v)
        for v in ([20, 80, 60], [30, 30, 30], [240, 240, 230], [150, 30, 30], [40, 60, 140])[rng.integers(5)]
    )
    for r, c in e[rng.permutation(len(e))[: int(rng.integers(1, 3))]]:
        o = np.full((96, 96, 3), 255, np.uint8)
        a = np.zeros((96, 96), np.uint8)
        k = rng.random()
        if k < 0.4:
            for i in range(4):
                for j in range(4):
                    if (i + j) % 2:
                        a[12 + 18 * i : 30 + 18 * i, 12 + 18 * j : 30 + 18 * j] = 255
        elif k < 0.7:
            cv2.circle(
                a,
                (48, 48),
                int(rng.integers(18, 38)),
                255,
                int(rng.integers(3, 9)) if rng.random() < 0.6 else -1,
            )
            cv2.putText(
                a, "CHESS"[int(rng.integers(5))], (34, 62), 0, 1.4, int(255 * (rng.random() < 0.5)), 4
            )
        else:
            cv2.putText(a, "US CHESS FIDE CLUB".split()[int(rng.integers(4))], (4, 58), 0, 0.9, 255, 3)
        a = cv2.warpAffine(
            a,
            cv2.getRotationMatrix2D(
                (48, 48), rng.uniform(0, 360) if rng.random() < 0.6 else 0, rng.uniform(0.6, 1)
            ),
            (96, 96),
        )
        a = cv2.resize(a, (32, 32), interpolation=cv2.INTER_AREA)[..., None] / 255 * rng.uniform(0.6, 1)
        s = np.s_[32 * r + 64 : 32 * r + 96, 32 * c + 32 : 32 * c + 64]
        im[s] = (im[s] * (1 - a) + np.array(col) * a).astype(np.uint8)
    return im


def melange(
    im, g, im2, g2, rng
):  # colonnes prises dans deux photos du même tapis : de nouvelles positions, pour ne pas apprendre les parties par cœur
    im = im.copy()
    g = g.copy()
    c = np.sort(rng.choice(np.arange(1, 8), int(rng.integers(1, 4)), replace=False))
    b = [0, *c, 8]
    for k in range(int(rng.integers(2)), len(b) - 1, 2):
        x0 = 0 if b[k] == 0 else 32 + 32 * b[k]
        x1 = 320 if b[k + 1] == 8 else 32 + 32 * b[k + 1]
        im[:, x0:x1] = im2[:, x0:x1]
        g[:, b[k] : b[k + 1]] = g2[:, b[k] : b[k + 1]]
    return im, g


def mk(rng):
    u = rng.random()
    f = u >= 0.62
    if PE and u < 0.36:
        f = u < 0.04
        X_, Y_ = (PDB, PDG) if f else (PB, PG)
    if PE and u < 0.27:
        i = rng.integers(len(X_))
        im, g = X_[i], Y_[i]
        if rng.random() < 0.75:
            i = rng.integers(len(X_))
            im, g = melange(im, g, X_[i], Y_[i], rng)
    elif u < 0.36 if PE else u < 0.14:
        i = tr[rng.integers(len(tr))]
        im, g = RB[i][rng.integers(4)], RG[i]
        j = tr[rng.integers(len(tr))]
        im, g = melange(im, g, RB[j][rng.integers(4)], RG[j], rng) if PE and rng.random() < 0.6 else (im, g)
    elif u > 0.89:
        a, b = cc[rng.integers(len(cc))]
        im, g = X[a][b], Y[a][b]
    else:
        a, b = fl[(r2 if f else r3)[rng.integers(len(r2) if f else len(r3))]]
        im, g = X[a][b], Y[a][b]
    if not f and rng.random() < 0.35:
        im = motif(im, g, rng)
    if not f and rng.random() < 0.5:
        im, g = im[:, ::-1], g[:, ::-1]
    s = rng.uniform(0.97, 1.03)
    M = np.array([[s, rng.normal(0, 0.01), 0], [rng.normal(0, 0.01), s, 0]])
    M[:, 2] = [160 * (1 - s) + rng.normal(0, 1.8), 192 * (1 - s) + rng.normal(0, 1.8)]
    im = photo(
        cv2.warpAffine(
            np.ascontiguousarray(im), M, (320, 352), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE
        ),
        rng,
    )
    return im, g.astype(np.int64), np.float32(f)


m = BoardNet(not FT)
if FT:
    m.load_state_dict(torch.load("board2.pt" if PE else "board.pt"))
m = m.to(memory_format=torch.channels_last)
import copy

ema = copy.deepcopy(m).eval()
o = torch.optim.AdamW(m.parameters(), 1e-3, weight_decay=0.03, fused=True)
sc = torch.optim.lr_scheduler.OneCycleLR(o, (6e-4 if PE else 8e-4) if FT else 2e-3, STEPS, pct_start=0.1)
w = torch.ones(13)
w[0] = 0.4


def ev(m):
    m.eval()
    out = []
    with torch.no_grad():
        for n in ("t_test_iid", "t_test_unseen_pieces", "h2d_900", "h_cc", "real"):
            if n == "real":
                x, g = RB[te][:, 0], RG[te]
            else:
                z = np.load(f"c/{n}.npz")
                x, g = z["B"][:128], z["G"][:128]
            p = (
                torch.cat(
                    [
                        m(torch.from_numpy(x[i : i + 32]).permute(0, 3, 1, 2).float())[0]
                        for i in range(0, len(x), 32)
                    ]
                )
                .argmax(-1)
                .numpy()
            )
            e = p != g
            out.append(f"{n} cases {100-100*e.mean():.2f}% parfaits {100*(e.sum((1,2))==0).mean():.0f}%")
    return " | ".join(out)


t = time.time()
L = 0
for k, (x, g, f) in enumerate(loader(mk, STEPS, BS)):
    y, z = m(x.permute(0, 3, 1, 2).float().contiguous(memory_format=torch.channels_last))
    l = F.cross_entropy(
        y.reshape(-1, 13), g.reshape(-1), weight=w, label_smoothing=0.03
    ) + 0.1 * F.binary_cross_entropy_with_logits(z, f)
    o.zero_grad()
    l.backward()
    torch.nn.utils.clip_grad_norm_(m.parameters(), 5)
    o.step()
    sc.step()
    L = 0.98 * L + 0.02 * l.item() if k else l.item()
    d = min(0.995, (k + 1) / (k + 20))
    with torch.no_grad():
        for a, b in zip(ema.state_dict().values(), m.state_dict().values()):
            if a.dtype.is_floating_point:
                a.lerp_(b, 1 - d)
            else:
                a.copy_(b)
    if k % 50 == 0:
        print(k, round(L, 3), round((k + 1) * BS / (time.time() - t), 1), "img/s", flush=True)
    if k % 300 == 299 or k == STEPS - 1:
        print(k, ev(ema), flush=True)
        torch.save(ema.state_dict(), "board3.pt" if PE else "board2.pt" if FT else "board.pt")
print("fin", flush=True)
