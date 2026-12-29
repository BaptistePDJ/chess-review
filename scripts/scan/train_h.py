# Lecteur de vrais échiquiers à 64 px par case : python train_h.py ÉTAPES CŒURS SORTIE [DÉPART]
import torch
import numpy as np
import time
import sys
import pickle
import glob
import copy
import torch.nn.functional as F
from net import *
from data import *

cv2.setNumThreads(1)
torch.set_num_threads(int(sys.argv[2]))
torch.set_flush_denormal(True)
np.random.seed(4)
STEPS = int(sys.argv[1])
OUT = sys.argv[3]
BS = 16
L = lambda n: pickle.load(open("hd/" + n + ".pkl", "rb"))
RE = [x for f in sorted(glob.glob("hd/r_*.pkl")) for x in pickle.load(open(f, "rb"))]
PT, PV = L("perso")
ST, SV = L("sura")
DT, DV = L("dop")
print(len(RE), len(PT), len(ST), len(DT), flush=True)
K = {}
[K.setdefault(x[2], []).append(i) for i, x in enumerate(ST)]
Kn = sorted(K)
Kp = np.array([len(K[k]) ** 0.5 for k in Kn])
Kp /= Kp.sum()


def dec(x):
    return cv2.imdecode(np.frombuffer(x[0], np.uint8), 1)[..., ::-1], x[1]


def melange(a, g, b, h, rng):
    a = a.copy()
    g = g.copy()
    c = np.sort(rng.choice(np.arange(1, 8), int(rng.integers(1, 3)), replace=False))
    e = [0, *c, 8]
    for k in range(int(rng.integers(2)), len(e) - 1, 2):
        x0 = 0 if e[k] == 0 else 64 + 64 * e[k]
        x1 = 640 if e[k + 1] == 8 else 64 + 64 * e[k + 1]
        a[:, x0:x1] = b[:, x0:x1]
        g[:, e[k] : e[k + 1]] = h[:, e[k] : e[k + 1]]
    return a, g


def mk(rng):
    u = rng.random()
    if u < 0.2:
        S = PT
    elif u < 0.48:
        S = [ST[i] for i in K[Kn[rng.choice(len(Kn), p=Kp)]]]
    elif u < 0.56:
        S = DT
    else:
        S = RE
    im, g = dec(S[rng.integers(len(S))])
    if u < 0.56 and rng.random() < 0.5:
        im, g = melange(im, g, *dec(S[rng.integers(len(S))]), rng)
    if rng.random() < 0.5:
        im, g = im[:, ::-1], g[:, ::-1]
    r, c = rng.integers(0, 3, 2)
    im = np.ascontiguousarray(im[64 * r : 64 * (r + 9), 64 * c : 64 * (c + 8)])
    g = g[r : r + 6, c : c + 6]  # fenêtre de 6×6 cases : la pièce compte, pas sa place dans la partie
    s = rng.uniform(0.96, 1.04)
    M = np.array([[s, rng.normal(0, 0.015), 0], [rng.normal(0, 0.015), s, 0]])
    M[:, 2] = [256 * (1 - s) + rng.normal(0, 3.5), 320 * (1 - s) + rng.normal(0, 3.5)]
    im = cv2.warpAffine(im, M, (512, 576), flags=cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
    if rng.random() < 0.3:
        f = rng.uniform(0.4, 0.9)
        im = cv2.resize(
            cv2.resize(im, None, fx=f, fy=f, interpolation=cv2.INTER_AREA),
            (512, 576),
            interpolation=cv2.INTER_LINEAR,
        )
    return photo(im, rng), g.astype(np.int64)


m = HdNet(False)
if len(sys.argv) > 4:
    m.load_state_dict(torch.load(sys.argv[4]))
else:
    d = torch.load("board2.pt")
    print(m.load_state_dict({k: v for k, v in d.items() if k[:2] == "b."}, strict=False).unexpected_keys)
m = m.to(memory_format=torch.channels_last)
ema = copy.deepcopy(m).eval()
o = torch.optim.AdamW(
    [
        {"params": m.b.parameters(), "lr": 1},
        {"params": [p for n, p in m.named_parameters() if n[:2] != "b."], "lr": 1},
    ],
    1e-3,
    weight_decay=0.03,
    fused=True,
)
sc = torch.optim.lr_scheduler.OneCycleLR(
    o, [7e-4, 1.6e-3] if len(sys.argv) < 5 else [6e-4, 1.2e-3], STEPS, pct_start=0.12
)
w = torch.ones(13)
w[0] = 0.35


def ev(m):
    o = []
    with torch.no_grad():
        for n, S in (
            ("perso", PV),
            ("sura", SV[:64]),
            ("dop", DV),
            ("iid", L("t_test_iid")[:64]),
            ("inconnues", L("t_test_unseen_pieces")[:64]),
        ):
            e = []
            for i in range(0, len(S), 8):
                X = [dec(x) for x in S[i : i + 8]]
                p = (
                    m(torch.from_numpy(np.stack([x[0] for x in X])).permute(0, 3, 1, 2).float())
                    .argmax(-1)
                    .numpy()
                )
                g = np.stack([x[1] for x in X])
                e += list(((p != g) & (g < 13)).sum((1, 2)))
            e = np.array(e)
            o.append(
                f"{n} fautes/photo {e.mean():.2f} parfaits {(e==0).mean()*100:.0f}%"
                + (f" {e.tolist()}" if n == "perso" else "")
            )
    return " | ".join(o)


t = time.time()
l_ = 0
for k, (x, g) in enumerate(loader(mk, STEPS, BS, 2)):
    y = m(x.permute(0, 3, 1, 2).float().contiguous(memory_format=torch.channels_last))
    l = F.cross_entropy(
        y.reshape(-1, 13), torch.where(g > 12, -100, g).reshape(-1), weight=w, label_smoothing=0.03
    )
    o.zero_grad()
    l.backward()
    torch.nn.utils.clip_grad_norm_(m.parameters(), 5)
    o.step()
    sc.step()
    l_ = 0.97 * l_ + 0.03 * l.item() if k else l.item()
    d = min(0.995, (k + 1) / (k + 20))
    with torch.no_grad():
        for a, b in zip(ema.state_dict().values(), m.state_dict().values()):
            a.lerp_(b, 1 - d) if a.dtype.is_floating_point else a.copy_(b)
    if k % 50 == 0:
        print(k, round(l_, 3), round((k + 1) * BS / (time.time() - t), 1), "img/s", flush=True)
    if k % 300 == 299 or k == STEPS - 1:
        torch.save(ema.state_dict(), OUT)
        print(k, ev(ema), flush=True)
print("fin", flush=True)
