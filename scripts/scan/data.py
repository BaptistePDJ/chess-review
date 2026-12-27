import numpy as np
import glob
import cv2
import threading
import queue
import torch

R = np.load("real.npz")


def real_split():
    n = len(R["N"])
    te = np.array([i % 5 == 0 for i in range(n)])
    return np.where(~te)[0], np.where(te)[0]


def photo(x, rng, strong=True):  # x uint8 HWC
    x = x.astype(np.float32)
    if rng.random() < 0.8:
        x *= rng.uniform(0.8, 1.2, 3)
    if rng.random() < 0.8:
        m = x.mean()
        x = (x - m) * rng.uniform(0.65, 1.35) + m * rng.uniform(0.65, 1.3)
    if rng.random() < 0.5:
        g = x.mean(2, keepdims=True)
        x = g + (x - g) * rng.uniform(0.2, 1.5)
    x = np.clip(x, 0, 255)
    if rng.random() < 0.4:
        x = 255 * (x / 255) ** rng.uniform(0.65, 1.5)
    if rng.random() < 0.25:
        x = cv2.GaussianBlur(x, (0, 0), rng.uniform(0.3, 1.2))
    if rng.random() < 0.3:
        x = x + rng.normal(0, rng.uniform(1, 9), x.shape)
    return np.clip(x, 0, 255).astype(np.uint8)


def loader(mk, n, bs, th=1):
    q = queue.Queue(6)

    def w(seed):
        rng = np.random.default_rng(seed)
        for _ in range(n // th):
            q.put(
                tuple(
                    torch.from_numpy(np.ascontiguousarray(np.stack(v)))
                    for v in zip(*[mk(rng) for _ in range(bs)])
                )
            )

    for i in range(th):
        threading.Thread(target=w, args=(np.random.randint(1 << 30),), daemon=True).start()
    for _ in range(n // th * th):
        yield q.get()


import zipfile
import struct


def zmap(f, k):  # tableau d'un .npz non compressé, lu directement sur le disque
    z = zipfile.ZipFile(f)
    i = z.getinfo(k + ".npy")
    with open(f, "rb") as h:
        h.seek(i.header_offset)
        d = h.read(30)
        n, m = struct.unpack("<HH", d[26:30])
        h.seek(i.header_offset + 30 + n + m)
        v = np.lib.format.read_magic(h)
        s, fo, dt = (
            np.lib.format.read_array_header_1_0(h) if v[0] == 1 else np.lib.format.read_array_header_2_0(h)
        )
        return np.memmap(f, dt, "r", h.tell(), s)


def load(key):
    fs = sorted(glob.glob("c/r_0*.npz")) + sorted(glob.glob("c/s2d_*.npz"))
    fs = [f for f in fs if "tmp" not in f]
    X = []
    Y = []
    K = []
    for f in fs:
        z = np.load(f)
        a, b = ("B", "G") if key == "B" else ("L", "Q")
        X.append(zmap(f, a))
        Y.append(z[b])
        K.append(np.full(len(X[-1]), 0 if "/r_" in f else 1))
    return X, Y, K
