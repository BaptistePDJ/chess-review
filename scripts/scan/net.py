import torch
import timm
import torch.nn as nn
import torch.nn.functional as F

MEAN = torch.tensor([0.485, 0.456, 0.406]).view(1, 3, 1, 1) * 255
STD = torch.tensor([0.229, 0.224, 0.225]).view(1, 3, 1, 1) * 255


def cb(i, o, k, g=1, s=1, p=None):
    return nn.Sequential(
        nn.Conv2d(i, o, k, s, k // 2 if p is None else p, groups=g, bias=False),
        nn.BatchNorm2d(o),
        nn.ReLU(inplace=True),
    )


class Base(nn.Module):
    def __init__(s, idx, pre=True, name="regnetx_004.pycls_in1k"):
        super().__init__()
        s.b = timm.create_model(name, pretrained=pre, features_only=True, out_indices=idx)
        s.ch = s.b.feature_info.channels()
        s.register_buffer("m", MEAN)
        s.register_buffer("s", STD)

    def feats(s, x):
        return s.b((x - s.m) / s.s)


class BoardNet(Base):
    """x : [n,3,352,320] RVB 0..255, plateau redressé (cases de 32 px, marge 1 case, 2 en haut) -> [n,8,8,13], [n] (à plat > 0)"""

    def __init__(s, pre=True):
        super().__init__((2, 3, 4), pre)
        a, b, c = s.ch
        s.p8 = cb(a, 64, 1)
        s.q8 = cb(64, 96, 4, s=4, p=0)
        s.q16 = cb(b, 192, 2, s=2, p=0)
        s.q32 = cb(c, 192, 1)
        s.mix = nn.Sequential(cb(480, 320, 1), cb(320, 320, 3, g=20), cb(320, 256, 1))
        s.drop = nn.Dropout(0.15)
        s.out = nn.Conv2d(256 + 288, 13, 1)
        s.flat = nn.Linear(256, 1)

    def forward(s, x):
        a, b, c = s.feats(x)
        a = s.q8(s.p8(a))
        b = s.q16(b)
        m = s.mix(torch.cat([a, b, s.q32(c)], 1))
        return (
            s.out(s.drop(torch.cat([m, a, b], 1)))[:, :, 2:10, 1:9].permute(0, 2, 3, 1),
            s.flat(m.mean((2, 3)))[:, 0],
        )


class CornerNet(Base):
    """x : [n,3,320,320] -> [n,2,80,80] : carte des 4 coins, masque du plateau"""

    def __init__(s, pre=True):
        super().__init__((1, 2, 3, 4), pre)
        c = s.ch
        s.t = cb(c[3], 128, 1)
        s.l = nn.ModuleList([cb(c[2], 96, 1), cb(c[1], 64, 1), cb(c[0], 32, 1)])
        s.u = nn.ModuleList(
            [
                nn.Sequential(cb(224, 128, 3, g=8), cb(128, 96, 1)),
                nn.Sequential(cb(160, 96, 3, g=8), cb(96, 64, 1)),
                nn.Sequential(cb(96, 64, 3, g=8), cb(64, 48, 1), cb(48, 48, 3, g=4)),
            ]
        )
        s.out = nn.Conv2d(48, 2, 1)
        s.g = nn.Sequential(nn.AdaptiveAvgPool2d(1), nn.Conv2d(128, 128, 1), nn.ReLU())

    def forward(s, x):
        f = s.feats(x)
        y = s.t(f[3])
        y = y + s.g(y)
        for l, u, g in zip(s.l, s.u, (f[2], f[1], f[0])):
            y = u(torch.cat([F.interpolate(y, scale_factor=2.0, mode="nearest"), l(g)], 1))
        return s.out(y)


class HdNet(Base):
    """x : [n,3,64*(h+3),64*(l+2)] RVB 0..255, vrai échiquier redressé (cases de 64 px, marge 1 case, 2 en haut) -> [n,h,l,13]"""

    def __init__(s, pre=True):
        super().__init__((2, 3, 4), pre)
        a, b, c = s.ch
        s.p8 = cb(a, 48, 1)
        s.q8 = cb(48, 128, 8, s=8, p=0)
        s.p16 = cb(b, 96, 1)
        s.q16 = cb(96, 224, 4, s=4, p=0)
        s.q32 = cb(c, 224, 2, s=2, p=0)
        s.mix = nn.Sequential(cb(576, 320, 1), cb(320, 320, 3, g=20), cb(320, 256, 1))
        s.drop = nn.Dropout(0.2)
        s.out = nn.Conv2d(256 + 576, 13, 1)

    def forward(s, x):
        a, b, c = s.feats(x)
        y = torch.cat([s.q8(s.p8(a)), s.q16(s.p16(b)), s.q32(c)], 1)
        return s.out(s.drop(torch.cat([s.mix(y), y], 1)))[:, :, 2:-1, 1:-1].permute(0, 2, 3, 1)
