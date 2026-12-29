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
np.random.seed(1)
OUT = ("corner3.pt" if sys.argv[3] == "perso" else "corner2.pt") if len(sys.argv) > 3 else "corner.pt"
STEPS = int(sys.argv[1])
BS = 24
X, Y, K = load("Q")
fl = [(i, j) for i, x in enumerate(X) for j in range(len(x))]
kind = np.concatenate(K)
r3 = np.where(kind == 0)[0]
r2 = np.where(kind == 1)[0]
tr, te = real_split()
print(len(r3), len(r2), len(tr), flush=True)
gy, gx = np.mgrid[0:80, 0:80].astype(np.float32)


def target(q):
    h = np.zeros((80, 80), np.float32)
    p = q / 4 - 0.5
    for x, y in p:
        h = np.maximum(h, np.exp(-((gx - x) ** 2 + (gy - y) ** 2) / (2 * 1.2**2)))
    m = np.zeros((80, 80), np.uint8)
    cv2.fillPoly(m, [np.round(p).astype(np.int32)], 1)
    return h, m.astype(np.float32)


def mk(rng):
    u = rng.random()
    if PE and u > 0.7:
        i = rng.integers(len(PL))
        im, q = PL[i], PQ[i]
    elif u < 0.2:
        i = tr[rng.integers(len(tr))]
        im, q = RL[i], RQ[i]
    else:
        a, b = fl[(r3 if u < 0.55 else r2)[rng.integers(len(r3) if u < 0.55 else len(r2))]]
        im, q = X[a][b], Y[a][b]
    s = rng.uniform(0.75, 1.2)
    a = np.deg2rad(rng.normal(0, 8))
    c, d = np.cos(a) * s, np.sin(a) * s
    M = np.array([[c, -d, 0], [d, c, 0]])
    t = q.mean(0)
    M[:, 2] = 160 + rng.uniform(-25, 25, 2) - M[:, :2] @ (t * 0.6 + 160 * 0.4)
    if rng.random() < 0.5:
        M = M @ np.array([[-1, 0, 319], [0, 1, 0], [0, 0, 1.0]])
    im = cv2.warpAffine(im, M, (320, 320), flags=cv2.INTER_LINEAR, borderValue=(114,) * 3)
    q = q @ M[:, :2].T + M[:, 2]
    h, m = target(q)
    return photo(im, rng), h, m


from real_c import garde

RC = np.load("real_c.npz")
RL, RQ = RC["L"], RC["Q"]
tr = np.array([i for i, n in enumerate(RC["N"]) if not garde(n)])
FT = len(sys.argv) > 3
PE = FT and sys.argv[3] == "perso"
PZ = np.load("perso.npz") if PE else None
PL, PQ = (PZ["L"], PZ["Q"]) if PE else (None, None)
m = CornerNet()
torch.nn.init.constant_(m.out.bias, -3.0)
if FT:
    m.load_state_dict(torch.load("corner2.pt" if PE else "corner.pt"))
m = m.to(memory_format=torch.channels_last)
o = torch.optim.AdamW(m.parameters(), 1e-3, weight_decay=0.02, fused=True)
sc = torch.optim.lr_scheduler.OneCycleLR(o, 5e-4 if FT else 1.5e-3, STEPS, pct_start=0.1)
t = time.time()
L = 0
for k, (x, h, mk_) in enumerate(loader(mk, STEPS, BS)):
    y = m(x.permute(0, 3, 1, 2).float().contiguous(memory_format=torch.channels_last))
    p = y[:, 0]
    pr = p.sigmoid().clamp(1e-4, 1 - 1e-4)
    pos = h > 0.98
    fl_ = -(torch.where(pos, (1 - pr) ** 2 * pr.log(), (1 - h) ** 4 * pr**2 * (1 - pr).log())).sum() / (
        4 * BS
    )
    l = fl_ + F.binary_cross_entropy_with_logits(y[:, 1], mk_)
    o.zero_grad()
    l.backward()
    torch.nn.utils.clip_grad_norm_(m.parameters(), 5)
    o.step()
    sc.step()
    L = 0.98 * L + 0.02 * l.item() if k else l.item()
    if k % 50 == 0:
        print(k, round(L, 3), round((k + 1) * BS / (time.time() - t), 1), "img/s", flush=True)
    if k % 500 == 499:
        torch.save(m.state_dict(), OUT)
torch.save(m.state_dict(), OUT)
print("fin", flush=True)
