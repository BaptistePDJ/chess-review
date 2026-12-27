import numpy as np
import cv2
import glob
from PIL import Image, ImageDraw, ImageFont
from common import *

Z = np.load("sets.npz")
HOLD = ["py_gioco", "py_chess7", "py_kilfiger"]
DROP = ["py_metaltops", "py_atopdown", "py_horsey", "sc_Bauhaus"]
SETS = {k: Z[k] for k in Z.files if k not in DROP}
TRAIN = [k for k in SETS if k not in HOLD]
BW = [
    k
    for k in TRAIN
    if k.split("_")[1].lower()
    in (
        "alpha",
        "cburnett",
        "chess7",
        "companion",
        "good companion",
        "leipzig",
        "merida",
        "merida1",
        "magnetic",
        "maya",
        "pirat",
        "reillycraig",
        "regular",
        "alfonso",
        "chessnut",
        "kosal",
        "icpieces",
    )
]
TEX = [
    (cv2.imread(f), cv2.imread(f.replace("_l.png", "_d.png")))
    for f in glob.glob("raw/deb/x/pychess/usr/share/pychess/boards/*_l.png")
]
TEX = [t for t in TEX if t[0] is not None and t[1] is not None]
FONTS = [
    f
    for f in glob.glob("/usr/share/fonts/truetype/**/*.ttf", recursive=True)
    if any(k in f for k in ("Liberation", "DejaVuS", "Carlito", "Caladea", "FreeSe", "FreeSa"))
    and "Math" not in f
]
PAIRS = [
    ((240, 217, 181), (181, 136, 99)),
    ((235, 236, 208), (115, 149, 82)),
    ((238, 238, 210), (118, 150, 86)),
    ((222, 227, 230), (140, 162, 173)),
    ((232, 235, 239), (125, 135, 150)),
    ((255, 255, 255), (140, 140, 140)),
    ((236, 217, 185), (174, 137, 104)),
    ((220, 220, 220), (80, 80, 90)),
    ((245, 235, 250), (130, 110, 170)),
    ((255, 238, 215), (200, 110, 70)),
    ((230, 240, 250), (75, 115, 153)),
    ((200, 190, 170), (110, 90, 70)),
    ((180, 180, 180), (90, 90, 90)),
]
R = np.random.default_rng(0)
_f = {}


def font(sz):
    k = (FONTS[R.integers(len(FONTS))], sz)
    if k not in _f:
        if len(_f) > 400:
            _f.clear()
        _f[k] = ImageFont.truetype(*k)
    return _f[k]


def u(a, b):
    return float(R.uniform(a, b))


def board(grid, setn, style, flip):
    """Rend un plateau n×n (cases de t px) en RGB. grid : déjà dans l'ordre d'affichage."""
    t = int(R.integers(44, 90))
    n = 8 * t
    im = np.empty((n, n, 3), np.uint8)
    yy, xx = np.mgrid[0:n, 0:n]
    dark = ((yy // t + xx // t) & 1).astype(bool)
    if style == "book":
        im[:] = 255
        k = R.random()
        if k < 0.45:  # hachures
            p = u(3, max(4, t / 7))
            a = np.pi / 4 * (1 if R.random() < 0.85 else -1) + u(-0.05, 0.05)
            w = u(0.25, 0.55)
            h = ((xx * np.sin(a) + yy * np.cos(a)) % p) < p * w
            im[dark & h] = int(R.integers(0, 60))
        elif k < 0.55:
            p = max(3, t // int(R.integers(9, 16)))
            h = (xx % p < p / 2) & (yy % p < p / 2)
            im[dark & h] = 30
        else:
            im[dark] = int(R.integers(110, 215))
        if R.random() < 0.15:
            im[~dark] = int(R.integers(225, 250))
    else:
        if R.random() < 0.2 and TEX:
            l, d = TEX[R.integers(len(TEX))]
            l = cv2.resize(l, (n, n))[:, :, ::-1]
            d = cv2.resize(d, (n, n))[:, :, ::-1]
            im = np.where(dark[..., None], d, l).astype(np.uint8)
        else:
            if R.random() < 0.6:
                l, d = PAIRS[R.integers(len(PAIRS))]
            else:
                b = R.uniform(30, 190, 3)
                l = np.clip(b * 0.35 + R.uniform(140, 170) + R.uniform(-10, 10, 3), 0, 255)
                d = b
                if l.mean() - d.mean() < 45:
                    l = np.clip(d + 60, 0, 255)
            im[:] = np.uint8(l)
            im[dark] = np.uint8(d)
        if R.random() < 0.55:  # dernier coup / sélection
            col = np.array(
                [
                    [246, 246, 105],
                    [155, 199, 0],
                    [255, 170, 0],
                    [80, 160, 220],
                    [230, 90, 80],
                    [170, 162, 58],
                ][R.integers(6)]
            )
            a = u(0.35, 0.75)
            for _ in range(int(R.integers(1, 4))):
                r, c = R.integers(0, 8, 2)
                s = np.s_[r * t : r * t + t, c * t : c * t + t]
                im[s] = (im[s] * (1 - a) + col * a).astype(np.uint8)
    P = SETS[setn]
    k = u(0.78, 1.0)
    s = int(t * k)
    o = (t - s) // 2
    dy = int(u(-0.03, 0.03) * t)
    use = {g: cv2.resize(P[g - 1], (s, s), interpolation=cv2.INTER_AREA) for g in np.unique(grid) if g}
    for r in range(8):
        for c in range(8):
            g = grid[r, c]
            if g:
                y = min(max(r * t + o + dy, 0), n - s)
                x = c * t + o
                p = use[g].astype(np.float32)
                a = p[..., 3:] / 255
                rg = im[y : y + s, x : x + s]
                im[y : y + s, x : x + s] = (rg * (1 - a) + p[..., :3] * a).astype(np.uint8)
    pil = Image.fromarray(im)
    dr = ImageDraw.Draw(pil)
    if style != "book" and R.random() < 0.55 or R.random() < 0.05:
        f = font(max(8, int(t * u(0.17, 0.27))))
        fl = "hgfedcba" if flip else "abcdefgh"
        rk = "12345678" if flip else "87654321"
        side = R.random() < 0.7
        for i in range(8):
            col = lambda r, c: tuple(
                int(v) for v in np.array(pil.getpixel((min(n - 1, c * t + 2), min(n - 1, r * t + 2))))
            )
            dr.text((i * t + t * 0.8, 7 * t + t * 0.72), fl[i], font=f, fill=col(7, (i + 1) % 8))
            dr.text(
                ((0 if side else 7 * t + t * 0.8) + t * 0.05, i * t + t * 0.03),
                rk[i],
                font=f,
                fill=col((i + 1) % 8, 0 if side else 7),
            )
    if style != "book" and R.random() < 0.18:
        for _ in range(int(R.integers(1, 3))):
            a, b = R.integers(0, 8, 2), R.integers(0, 8, 2)
            if (a != b).any():
                A, B = (a + 0.5) * t, (b + 0.5) * t
                ov = im * 0
                m = np.array(pil).copy()
                cv2.arrowedLine(
                    m,
                    tuple(int(v) for v in A),
                    tuple(int(v) for v in B),
                    [(60, 150, 60), (255, 170, 0), (200, 40, 40)][R.integers(3)],
                    max(3, int(t * 0.16)),
                    tipLength=0.25,
                    line_type=cv2.LINE_AA,
                )
                pil = Image.blend(pil, Image.fromarray(m), u(0.5, 0.85))
    im = np.array(pil)
    if style == "book" and R.random() < 0.5:
        im = cv2.GaussianBlur(im, (0, 0), u(0.4, 1.1))
    # cadre
    b = 0
    if style == "book" or R.random() < 0.25:
        b = int(R.integers(1, max(3, t // 7))) if R.random() < 0.8 else int(t * u(0.2, 0.5))
        c = (0,) * 3 if style == "book" or R.random() < 0.3 else tuple(int(v) for v in R.integers(20, 230, 3))
        im = cv2.copyMakeBorder(im, b, b, b, b, cv2.BORDER_CONSTANT, value=c)
        if style == "book" and R.random() < 0.3:
            im = cv2.copyMakeBorder(im, 3, 3, 3, 3, cv2.BORDER_CONSTANT, value=(255,) * 3)
            im = cv2.copyMakeBorder(im, 2, 2, 2, 2, cv2.BORDER_CONSTANT, value=c)
            b += 5
    return im, b, t


WORDS = "le la les blancs noirs jouent et gagnent mat en coups position après avec une attaque sur le roi 12.Cf3 Fg4 13.h3 0-0 Te1 défense la dame prend diagram white to move black Nf6 Bb5 exd5 Qh5 variation the king side attack Rook pawn structure".split()


def text(dr, x, y, w, h, col, sz):
    f = font(sz)
    yy = y
    while yy + sz < y + h:
        s = ""
        lim = w if R.random() > 0.15 else w * u(0.3, 0.9)
        while f.getlength(s) < lim - 5 * sz:
            s += WORDS[R.integers(len(WORDS))] + " "
        dr.text((x, yy), s, font=f, fill=col)
        yy += int(sz * 1.35)


def scene(grid, flip, hold=False, pre=None):
    """Rend (image RGB, coins TL TR BR BL en px, type)."""
    book = pre is None and R.random() < 0.45
    names = HOLD if hold else (BW if book and R.random() < 0.8 else TRAIN)
    im, b, t = pre or board(grid, names[R.integers(len(names))], "book" if book else "ui", flip)
    n = im.shape[0]
    if book:
        Wd = int(n * (u(1.05, 1.5) if R.random() < 0.5 else u(1.6, 3)))
        Hd = int(n * u(1.15, 3.2))
        bg = (255,) * 3
        pg = Image.new("RGB", (Wd, Hd), bg)
        dr = ImageDraw.Draw(pg)
        x = int(u(0, Wd - n))
        y = int(u(0, Hd - n))
        sz = max(10, int(t * u(0.25, 0.5)))
        text(dr, int(0.02 * Wd), 5, Wd * 0.95, max(0, y - 10 - sz), (20,) * 3, sz)
        text(dr, int(0.02 * Wd), y + n + sz, Wd * 0.95, Hd - y - n - sz, (20,) * 3, sz)
        if x > n * 0.4:
            text(dr, 5, y, x - 15 - sz, n, (20,) * 3, sz)
        if Wd - x - n > n * 0.4:
            text(dr, x + n + 10 + sz, y, Wd - x - n - 15, n, (20,) * 3, sz)
        if R.random() < 0.35:  # coordonnées dehors
            f = font(max(9, int(t * 0.35)))
            dr.rectangle((x - t * 0.5, y - 2, x + n, y + n + t * 0.5), fill=bg)
            for i in range(8):
                dr.text(
                    (x + b + i * t + t * 0.35, y + n + 1),
                    ("hgfedcba" if flip else "abcdefgh")[i],
                    font=f,
                    fill=(0,) * 3,
                )
                dr.text(
                    (x - t * 0.35, y + b + i * t + t * 0.3),
                    ("12345678" if flip else "87654321")[i],
                    font=f,
                    fill=(0,) * 3,
                )
        if R.random() < 0.35 and Wd - x - n > n * 0.3:  # autre diagramme coupé
            pg.paste(Image.fromarray(im[:, ::-1]).rotate(180), (x + n + int(t * 0.7), y + int(u(-1, 1) * t)))
        pg.paste(Image.fromarray(im), (x, y))
    else:
        if R.random() < 0.55:
            Wd = int(n * u(1.0, 1.12))
            Hd = int(Wd * u(1.5, 2.2))
        else:
            Wd = int(n * u(1.02, 2.3))
            Hd = int(n * u(1.02, 1.6))
        dk = R.random() < 0.6
        bg = tuple(int(v) for v in (R.integers(10, 60, 3) if dk else R.integers(215, 256, 3)))
        pg = Image.new("RGB", (Wd, Hd), bg)
        dr = ImageDraw.Draw(pg)
        fg = (230,) * 3 if dk else (30,) * 3
        x = int(u(0, Wd - n))
        y = int(u(0, Hd - n))
        for _ in range(int(R.integers(3, 14))):
            a, c = u(0, Wd), u(0, Hd)
            w, h = u(0.05, 0.5) * Wd, u(0.02, 0.09) * Hd
            dr.rounded_rectangle(
                (a, c, a + w, c + h),
                radius=int(h / 4),
                fill=tuple(int(v) for v in np.clip(np.array(bg) + R.integers(-60, 90, 3), 0, 255)),
            )
        for _ in range(int(R.integers(2, 8))):
            text(
                dr,
                int(u(0, Wd * 0.7)),
                int(u(0, Hd * 0.95)),
                Wd * 0.4,
                Hd * 0.08,
                fg,
                max(9, int(t * u(0.25, 0.45))),
            )
        pg.paste(Image.fromarray(im), (x, y))
    q = np.float32([[x + b, y + b], [x + n - b, y + b], [x + n - b, y + n - b], [x + b, y + n - b]])
    im = np.array(pg)
    photo = R.random() < (0.8 if book else 0.45)
    if book:
        ink = u(0, 60)
        pap = np.array([255, u(238, 255), u(205, 255)]) if R.random() < 0.6 else np.array([255.0] * 3)
        im = (ink + (im / 255.0) * (pap - ink)).astype(np.uint8)
    if photo:
        im, q = perspective(im, q, book)
        if not book and R.random() < 0.7:
            im = moire(im)
        im = light(im)
    im = degrade(im)
    return im, q, "book" if book else "ui"


def perspective(im, q, book):
    h, w = im.shape[:2]
    amp = u(0.02, 0.22) if R.random() < 0.7 else 0.02
    S = int(R.integers(640, 1100))
    a = np.deg2rad(R.normal(0, 7))
    src = np.float32([[0, 0], [w, 0], [w, h], [0, h]])
    if book and R.random() < 0.5:  # courbure de page
        yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
        A = u(-0.02, 0.02) * h
        ph = u(0, 1)
        f = lambda x: A * np.sin(np.pi * (x / w * u0 + ph))
        u0 = u(0.5, 1.2)
        im = cv2.remap(im, xx, yy + f(xx), cv2.INTER_LINEAR, borderMode=cv2.BORDER_REPLICATE)
        q = q.copy()
        q[:, 1] -= f(q[:, 0])
    # cadrage : le plateau occupe 45 à 95 % de l'image
    c = q.mean(0)
    bs = np.ptp(q[:, 0])
    z = u(0.45, 0.95) * S / bs
    ow, oh = (S, int(S * u(1, 1.4))) if R.random() < 0.7 else (int(S * u(1, 1.4)), S)
    M0 = np.array([[np.cos(a), -np.sin(a)], [np.sin(a), np.cos(a)]]) * z
    bq = (q - c) @ M0.T
    tq = bq * (1 + R.uniform(-amp, amp, (4, 1))) + R.uniform(-amp, amp, (4, 2)) * bs * z * 0.25
    tq = tq + [ow / 2 + R.normal(0, 0.04) * ow, oh / 2 + R.normal(0, 0.05) * oh]
    M = cv2.getPerspectiveTransform(q.astype(np.float32), tq.astype(np.float32))
    if z < 0.8:
        im = cv2.GaussianBlur(im, (0, 0), max(0.01, 0.35 / z - 0.2))
    tb = R.integers(20, 200, 3)
    out = cv2.warpPerspective(
        im,
        M,
        (ow, oh),
        flags=cv2.INTER_LINEAR,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=tuple(int(v) for v in tb),
    )
    return out, cv2.perspectiveTransform(q[None].astype(np.float32), M)[0]


def moire(im):
    h, w = im.shape[:2]
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    a = u(0, 3.14)
    p = u(3, 60)
    g = np.sin((xx * np.cos(a) + yy * np.sin(a)) * 6.283 / p + np.sin(yy / u(80, 300)) * 3)
    return np.clip(im * (1 + u(0.02, 0.09) * g[..., None] * R.uniform(0.6, 1.4, 3)), 0, 255).astype(np.uint8)


def light(im):
    h, w = im.shape[:2]
    g = cv2.resize(
        R.uniform(u(0.45, 0.9), 1.05, (int(R.integers(2, 4)),) * 2).astype(np.float32),
        (w, h),
        interpolation=cv2.INTER_CUBIC,
    )
    if R.random() < 0.25:  # ombre nette
        m = np.ones((h, w), np.float32)
        p = np.int32(R.uniform(-0.3, 1.3, (4, 2)) * [w, h])
        cv2.fillPoly(m, [p], u(0.5, 0.85))
        g = g * cv2.GaussianBlur(m, (0, 0), u(2, 30))
    return np.clip(im * g[..., None] * R.uniform(0.88, 1.08, 3) * u(0.8, 1.1), 0, 255).astype(np.uint8)


def degrade(im):
    if R.random() < 0.35:
        s = u(0.35, 0.8)
        h, w = im.shape[:2]
        im = cv2.resize(cv2.resize(im, None, fx=s, fy=s, interpolation=cv2.INTER_AREA), (w, h))
    if R.random() < 0.3:
        im = cv2.GaussianBlur(im, (0, 0), u(0.4, 1.6))
    if R.random() < 0.3:
        im = np.clip(im + R.normal(0, u(2, 10), im.shape), 0, 255).astype(np.uint8)
    if R.random() < 0.12:
        im = np.repeat(cv2.cvtColor(im, cv2.COLOR_RGB2GRAY)[..., None], 3, 2)
    if R.random() < 0.6:
        im = cv2.imdecode(cv2.imencode(".jpg", im, [1, int(R.integers(35, 92))])[1], 1)
    return im
