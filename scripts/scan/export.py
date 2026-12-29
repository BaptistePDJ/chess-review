import torch
import onnx
import numpy as np
import sys
from onnx import numpy_helper as nh, helper, TensorProto
from net import *


def go(m, x, i, o, f, ck):
    m.load_state_dict(torch.load(ck))
    m.eval()
    torch.onnx.export(
        m,
        x,
        "/tmp/m.onnx",
        input_names=[i],
        output_names=o,
        opset_version=17,
        dynamo=False,
        do_constant_folding=True,
    )
    p = onnx.load("/tmp/m.onnx")
    g = p.graph
    new = []
    pre = []
    for (
        t
    ) in (
        g.initializer
    ):  # poids gardés en demi-précision, reconvertis au chargement : fichier deux fois plus petit
        a = nh.to_array(t)
        if a.dtype == np.float32 and a.size > 256:
            new.append(nh.from_array(a.astype(np.float16), t.name + "_h"))
            pre.append(helper.make_node("Cast", [t.name + "_h"], [t.name], to=TensorProto.FLOAT))
        else:
            new.append(t)
    n = list(g.node)
    del g.initializer[:]
    del g.node[:]
    g.initializer.extend(new)
    g.node.extend(pre + n)
    onnx.checker.check_model(p)
    onnx.save(p, f)
    import onnxruntime as rt
    import os

    r = rt.InferenceSession(f).run(None, {i: x.numpy()})
    y = m(x)
    y = y if isinstance(y, tuple) else (y,)
    print(f, os.path.getsize(f) / 1e6, [float(np.abs(a - b.detach().numpy()).max()) for a, b in zip(r, y)])


D = sys.argv[1]
CK = sys.argv[3] if len(sys.argv) > 3 else ""
if "c" in sys.argv[2]:
    go(
        CornerNet(False),
        torch.rand(1, 3, 320, 320) * 255,
        "image",
        ["maps"],
        D + "/corners.onnx",
        CK + "corner.pt",
    )
if "b" in sys.argv[2]:
    go(
        BoardNet(False),
        torch.rand(1, 3, 352, 320) * 255,
        "board",
        ["pieces", "flat"],
        D + "/pieces.onnx",
        CK + "board.pt",
    )
if "h" in sys.argv[2]:
    go(HdNet(False), torch.rand(1, 3, 704, 640) * 255, "board", ["pieces"], D + "/real.onnx", CK + "real.pt")
