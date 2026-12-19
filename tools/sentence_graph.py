"""Rebuild sentence/*.onnx and sentence/weights.json. Developers only.

The graphs hold no weights. setup reads those from the published checkpoints
(see tools/sentence-weights.js), so neither belongs in Git.

    python tools/sentence_graph.py vsr.pth lm.pth

Needs torch and onnx. Network layout follows ESPnet's Transformer decoder and
language model (Apache 2.0).
"""
import json
import struct
import sys
import zipfile
from pathlib import Path

import numpy as np
import torch
from onnx import TensorProto as T, helper as h, numpy_helper

OUT = Path(__file__).resolve().parent.parent / "sentence"
F, I8, I64 = T.FLOAT, T.INT8, T.INT64


def offsets(path):
    """Byte offset of every stored tensor. The checkpoint is an uncompressed zip."""
    keys = {}
    reader = zipfile.ZipFile(path)
    state = torch.load(path, map_location="cpu", weights_only=True, mmap=True)
    with open(path, "rb") as f:
        starts = []
        for info in reader.infolist():
            if "/data/" not in info.filename:
                continue
            assert info.compress_type == zipfile.ZIP_STORED
            f.seek(info.header_offset + 26)
            name, extra = struct.unpack("<HH", f.read(4))
            starts.append((info.header_offset + 30 + name + extra, info.file_size))
        sizes = {}
        for start, size in starts:
            sizes.setdefault(size, []).append(start)
        for name, value in state.items():
            if not value.is_floating_point():
                continue  # Training counters
            data = value.contiguous().numpy().tobytes()
            for start in sizes[len(data)]:
                f.seek(start)
                if f.read(64) == data[:64]:
                    f.seek(start)
                    if f.read(len(data)) == data:
                        keys[name] = start
                        break
            else:
                raise KeyError(name)
    return state, keys


class Graph:
    def __init__(self, name, source, state, keys):
        self.name, self.source, self.state, self.keys = name, source, state, keys
        self.nodes, self.inits, self.weights, self.size, self.n = [], [], [], 0, 0

    def op(self, kind, *inputs, outputs=1, to=None, **attrs):
        self.n += 1
        names = [to] if to else [f"t{self.n}_{i}" for i in range(outputs)]
        self.nodes.append(h.make_node(kind, list(inputs), names, **attrs))
        return names[0] if outputs == 1 else names

    def floats(self, x):
        self.n += 1
        self.nodes.append(h.make_node("Cast", [x], [f"t{self.n}_0"], to=F))
        return f"t{self.n}_0"

    def const(self, value, dtype=np.int64):
        self.n += 1
        name = f"c{self.n}"
        self.inits.append(numpy_helper.from_array(np.array(value, dtype), name))
        return name

    def external(self, name, dtype, dims, kind, source):
        """Reserve space in the weight file and record how setup fills it."""
        size = int(np.prod(dims)) * (1 if dtype == I8 else 4)
        self.size = -(-self.size // 64) * 64
        tensor = T(name=name, data_type=dtype, dims=dims, data_location=T.EXTERNAL)
        for key, value in (("location", self.name + ".bin"), ("offset", self.size), ("length", size)):
            tensor.external_data.add(key=key, value=str(value))
        self.inits.append(tensor)
        self.weights.append([kind, self.keys[source], list(self.state[source].shape), self.size])
        self.size += size
        return name

    def raw(self, source):
        return self.external(source, F, self.state[source].shape, "float", source)

    def linear(self, x, name):
        rows, cols = self.state[name + ".weight"].shape
        weight = self.external(name + ".q", I8, [cols, rows], "matrix", name + ".weight")
        scale = self.external(name + ".s", F, [rows], "scale", name + ".weight")
        q, step, zero = self.op("DynamicQuantizeLinear", x, outputs=3)
        y = self.floats(self.op("MatMulInteger", q, weight, zero))
        y = self.op("Mul", y, self.op("Mul", step, scale))
        return self.op("Add", y, self.raw(name + ".bias"))

    def embed(self, ids, name):
        rows, cols = self.state[name].shape
        table = self.external(name + ".q", I8, [rows, cols], "rows", name)
        scale = self.external(name + ".s", F, [rows], "scale", name)
        y = self.floats(self.op("Gather", table, ids))
        return self.op("Mul", y, self.op("Unsqueeze", self.op("Gather", scale, ids), self.const([1])))

    def norm(self, x, name):
        return self.op("LayerNormalization", x, self.raw(name + ".weight"), self.raw(name + ".bias"), epsilon=1e-12)

    def feed(self, x, name):
        return self.linear(self.op("Relu", self.linear(x, name + ".w_1")), name + ".w_2")

    def heads(self, x, count, size):
        # [batch, time, features] -> [batch, heads, time, size]
        return self.op("Transpose", self.op("Reshape", x, self.const([0, -1, count, size])), perm=[0, 2, 1, 3])

    def attend(self, q, k, v, size, width):
        scores = self.op("MatMul", q, self.op("Transpose", k, perm=[0, 1, 3, 2]))
        weights = self.op("Softmax", self.op("Mul", scores, self.const(size**-0.5, np.float32)), axis=-1)
        x = self.op("Transpose", self.op("MatMul", weights, v), perm=[0, 2, 1, 3])
        return self.op("Reshape", x, self.const([0, -1, width]))

    def save(self, inputs, outputs):
        graph = h.make_graph(
            self.nodes, self.name,
            [h.make_tensor_value_info(*i) for i in inputs],
            [h.make_tensor_value_info(*o) for o in outputs],
            self.inits,
        )
        model = h.make_model(graph, opset_imports=[h.make_opsetid("", 17)], ir_version=8)
        (OUT / (self.name + ".onnx")).write_bytes(model.SerializeToString())
        return {"source": self.source, "size": self.size, "weights": self.weights}


def steps(g, layers, heads, size, prefix, names, x, cross=False):
    """One new word for every beam, reusing the keys and values of earlier words."""
    width = heads * size
    self_norm, feed_norm = names
    past = {k: g.op("Split", g.op("Gather", "past_" + k, "parents", axis=1), axis=0, outputs=layers) for k in "kv"}
    memory = {k: g.op("Split", "memory_" + k, axis=0, outputs=layers) for k in "kv"} if cross else None
    new = {"k": [], "v": []}
    drop = g.const([0])
    for i in range(layers):
        p = f"{prefix}.{i}."
        n = g.norm(x, p + self_norm)
        q = g.heads(g.linear(n, p + "self_attn.linear_q"), heads, size)
        pair = {}
        for k in "kv":
            fresh = g.heads(g.linear(n, p + "self_attn.linear_" + k), heads, size)
            pair[k] = g.op("Concat", g.op("Squeeze", past[k][i], drop), fresh, axis=2)
            new[k].append(g.op("Unsqueeze", pair[k], drop))
        x = g.op("Add", x, g.linear(g.attend(q, pair["k"], pair["v"], size, width), p + "self_attn.linear_out"))
        if cross:
            q = g.heads(g.linear(g.norm(x, p + "norm2"), p + "src_attn.linear_q"), heads, size)
            k, v = (g.op("Squeeze", memory[k][i], drop) for k in "kv")
            x = g.op("Add", x, g.linear(g.attend(q, k, v, size, width), p + "src_attn.linear_out"))
        x = g.op("Add", x, g.feed(g.norm(x, p + feed_norm), p + "feed_forward"))
    for k in "kv":
        g.op("Concat", *new[k], axis=0, to="next_" + k)
    return x


def finish(g, x, norm, output):
    x = g.linear(g.norm(x, norm), output)
    g.op("Squeeze", g.op("LogSoftmax", x, axis=-1), g.const([1]), to="scores")


def cache(layers, heads, size, batch):
    return [(f"{batch[0]}_{k}", F, [layers, batch[1], heads, batch[2], size]) for k in "kv"]


def build(vsr, lm):
    OUT.mkdir(exist_ok=True)
    manifest = {}

    # Keys and values of the lip features. Computed once per phrase.
    g = Graph("memory", "reader", *vsr)
    for k in "kv":
        parts = [
            g.op("Unsqueeze", g.heads(g.linear("features", f"decoder.decoders.{i}.src_attn.linear_{k}"), 12, 64), g.const([0]))
            for i in range(6)
        ]
        g.op("Concat", *parts, axis=0, to="memory_" + k)
    manifest[g.name] = g.save([("features", F, [1, "frames", 768])], [(f"memory_{k}", F, [6, 1, 12, "frames", 64]) for k in "kv"])

    g = Graph("decoder", "reader", *vsr)
    x = g.op("Mul", g.embed("tokens", "decoder.embed.0.weight"), g.const(768**0.5, np.float32))
    # Sinusoidal position of the new word.
    place = g.op("Gather", g.op("Shape", "past_k"), g.const(3))
    rates = np.exp(np.arange(0, 768, 2, dtype=np.float32) * -(np.log(10000.0) / 768))
    angle = g.op("Mul", g.floats(place), g.const(rates, np.float32))
    pair = [g.op("Unsqueeze", g.op(f, angle), g.const([1])) for f in ("Sin", "Cos")]
    x = g.op("Add", x, g.op("Reshape", g.op("Concat", *pair, axis=1), g.const([1, 768])))
    x = steps(g, 6, 12, 64, "decoder.decoders", ("norm1", "norm3"), g.op("Unsqueeze", x, g.const([1])), cross=True)
    finish(g, x, "decoder.after_norm", "decoder.output_layer")
    ids = [("tokens", I64, ["beams"]), ("parents", I64, ["beams"])]
    manifest[g.name] = g.save(
        ids + cache(6, 12, 64, ("past", "previous", "words")) + [(f"memory_{k}", F, [6, 1, 12, "frames", 64]) for k in "kv"],
        [("scores", F, ["beams", 5049])] + cache(6, 12, 64, ("next", "beams", "total")),
    )

    g = Graph("language", "language", *lm)
    x = g.linear(g.embed("tokens", "embed.weight"), "encoder.embed.0")
    x = g.op("Relu", g.norm(x, "encoder.embed.1"))
    x = steps(g, 16, 8, 64, "encoder.encoders", ("norm_mha", "norm_ff"), g.op("Unsqueeze", x, g.const([1])))
    finish(g, x, "encoder.after_norm", "decoder")
    manifest[g.name] = g.save(
        ids + cache(16, 8, 64, ("past", "previous", "words")),
        [("scores", F, ["beams", 5049])] + cache(16, 8, 64, ("next", "beams", "total")),
    )
    (OUT / "weights.json").write_text(json.dumps(manifest, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    build(offsets(sys.argv[1]), offsets(sys.argv[2]))
