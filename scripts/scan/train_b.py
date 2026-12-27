import copy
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
tr, te = real_split()
RB, RG = R["B"], R["G"]
cc = [(i, j) for i, x in enumerate(X) if "s2d_c" in str(x.filename) for j in range(len(x))]
print("chess.com", len(cc))
print(len(r3), len(r2), len(tr), flush=True)


def mk(rng):
    u = rng.random()
    f = u >= 0.62
    if u < 0.08:
        i = tr[rng.integers(len(tr))]
        im, g = RB[i][rng.integers(4)], RG[i]
    elif u > 0.89:
        a, b = cc[rng.integers(len(cc))]
        im, g = X[a][b], Y[a][b]
    else:
        a, b = fl[(r2 if f else r3)[rng.integers(len(r2) if f else len(r3))]]
        im, g = X[a][b], Y[a][b]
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


m = BoardNet().to(memory_format=torch.channels_last)

ema = copy.deepcopy(m).eval()
o = torch.optim.AdamW(m.parameters(), 1e-3, weight_decay=0.03, fused=True)
sc = torch.optim.lr_scheduler.OneCycleLR(o, 2e-3, STEPS, pct_start=0.1)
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
    if k % 1000 == 999 or k == STEPS - 1:
        print(k, ev(ema), flush=True)
        torch.save(ema.state_dict(), "board.pt")
print("fin", flush=True)
