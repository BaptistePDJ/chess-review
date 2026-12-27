import cairosvg
import glob
import os
import io
import numpy as np
import cv2
from PIL import Image

S = 128
P = "raw/deb/x/"
bad = {
    "shapes",
    "letter",
    "sittuyin",
    "makruk",
    "pixel",
    "xiangqi",
    "shogi",
    "disguised",
    "mono",
    "cardinal_",
    "spatial",
    "skulls",
    "prmi",
    "freak",
    "eyes",
    "celtic",
    "fantasy",
    "fantasy_alt",
    "icpieces_",
}
out = {}


def fit(im):
    im = im.convert("RGBA")
    return np.array(im.resize((S, S), Image.LANCZOS))


for d in sorted(glob.glob(P + "pychess/usr/share/pychess/pieces/*")):
    n = os.path.basename(d)
    if n in bad:
        continue
    try:
        a = [
            fit(
                Image.open(
                    io.BytesIO(
                        cairosvg.svg2png(url=f"{d}/{c}{p}.svg", output_width=S * 2, output_height=S * 2)
                    )
                )
            )
            for c in "wb"
            for p in "pnbrqk"
        ]
    except Exception as e:
        print("skip", n, e)
        continue
    out["py_" + n] = np.stack(a)
# scid : planche wp wn wb wr wq wk bp ... (ordre vérifié à l'œil)
for d in sorted(glob.glob(P + "scid-data/usr/share/scid/img/pieces/*")):
    n = os.path.basename(d)
    if n in ("Blindfold",):
        continue
    f = sorted(
        glob.glob(d + "/*.png") + glob.glob(d + "/*.gif"),
        key=lambda p: (
            int(p.rsplit("_", 1)[-1].split(".")[0]) if p.rsplit("_", 1)[-1].split(".")[0].isdigit() else 0
        ),
    )
    if not f:
        continue
    im = Image.open(f[-1]).convert("RGBA")
    k = im.height
    print(n, im.size)
    if im.width < 12 * k:
        continue
    out["sc_" + n] = np.stack([fit(im.crop((i * k, 0, i * k + k, k))) for i in range(12)])
np.savez("sets.npz", **out)
print(len(out), list(out))
