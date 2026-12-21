"""Local inference for the FLARE Large Transformer checkpoint, lip stream only.

See https://github.com/jxzhanggg/FLARE (flare/convnext.py, qwen_conformer.py,
hubert_distill_frm_whisper_offline_bestrq.py and decoder.py). This inference
implementation uses PyTorch primitives without the Fairseq training environment.
"""

import math
import torch
from torch.nn import functional as F


class Metadata:
    """Inert stand-in for the training tokenizer and dictionary."""

    def __setstate__(self, state):
        self.state = state


def read_weights(path):
    names = [
        "fairseq.data.dictionary.Dictionary",
        "fairseq.data.encoders.sentencepiece_bpe.SentencepieceBPE",
        "sentencepiece.SentencePieceProcessor",
    ]
    with torch.serialization.safe_globals([(Metadata, name) for name in names]):
        ckpt = torch.load(path, weights_only=True, map_location="cpu", mmap=True)
    tokens = ckpt["task_state"]["target_dictionary"].state["symbols"]
    weights = {
        k.removeprefix("encoder.w2v_model."): v
        for k, v in ckpt["model"].items()
        if k.startswith("decoder.") or k.startswith("encoder.w2v_model.")
    }
    if len(tokens) != 1000 or tokens[:4] != ["<s>", "<pad>", "</s>", "<unk>"]:
        raise ValueError("Unexpected FLARE vocabulary")
    return weights, tokens


def heads(x, count):
    return x.unflatten(-1, (count, -1)).transpose(1, 2)


def attend(q, k, v):
    return F.scaled_dot_product_attention(q, k, v).transpose(1, 2).flatten(2)


class Flare:
    def __init__(self, path):
        self.w, self.tokens = read_weights(path)

    def linear(self, x, key):
        return F.linear(x, self.w[key + ".weight"], self.w.get(key + ".bias"))

    def norm(self, x, key, eps=1e-5):
        return F.layer_norm(
            x, (x.size(-1),), self.w[key + ".weight"], self.w[key + ".bias"], eps
        )

    def rms(self, x, key):
        return F.rms_norm(x, (x.size(-1),), self.w[key + ".weight"], 1e-6)

    def conv(self, x, key, **kw):
        return F.conv2d(
            x.movedim(-1, 1), self.w[key + ".weight"], self.w[key + ".bias"], **kw
        ).movedim(1, -1)

    def frontend(self, video):
        lip = "feature_extractor_video_lip."
        stem = lip + "resnet.frontend3D."
        x = F.conv3d(
            video[None, None],
            self.w[stem + "0.weight"],
            stride=(1, 4, 4),
            padding=(2, 0, 0),
        )
        x = self.norm(x[0].movedim(0, -1), stem + "1", 1e-6)
        trunk = lip + "resnet.trunk."
        for stage in range(4):
            if stage:
                down = trunk + f"downsample_layers.{stage}."
                x = self.conv(
                    self.norm(x, down + "0", 1e-6),
                    down + "1",
                    stride=2,
                    padding=int(stage == 2),
                )
            for block in range(2):
                p = trunk + f"stages.{stage}.{block}."
                y = self.conv(x, p + "dwconv", groups=x.size(-1), padding="same")
                y = self.linear(self.norm(y, p + "norm", 1e-6), p + "pwconv1")
                x = x + self.w[p + "gamma"] * self.linear(F.gelu(y), p + "pwconv2")
        x = self.linear(self.norm(x.mean((1, 2)), trunk + "norm", 1e-6), lip + "proj")
        # The audio and face streams are absent. Mask them after projection.
        return self.linear(
            self.norm(F.pad(x, (1536, 0)), "layer_norm"), "post_extract_proj"
        )[None]

    def encode(self, video):
        x = self.frontend(video)
        angles = torch.outer(torch.arange(len(video)), 1e6 ** (-torch.arange(32) / 32))
        angles = angles.repeat(1, 2)
        cos, sin = angles.cos(), angles.sin()

        def rotary(t):
            a, b = t.chunk(2, -1)
            return t * cos + torch.cat((-b, a), -1) * sin

        def mlp(t, p):
            hidden = F.silu(self.linear(t, p + "gate_proj")) * self.linear(
                t, p + "up_proj"
            )
            return self.linear(hidden, p + "down_proj")

        for i in range(18):
            p = f"encoder.layers.{i}."
            x = x + 0.5 * mlp(self.rms(x, p + "input_layernorm1"), p + "mlp1.")
            y = self.rms(x, p + "input_layernorm2")
            a = p + "self_attn."
            q = rotary(heads(self.linear(y, a + "q_proj"), 12))
            k = rotary(heads(self.linear(y, a + "k_proj"), 2))
            v = heads(self.linear(y, a + "v_proj"), 2)
            y = attend(q, k.repeat_interleave(6, 1), v.repeat_interleave(6, 1))
            x = x + self.linear(y, a + "o_proj")
            c = p + "conv.net."
            y = F.glu(self.linear(self.rms(x, c + "0"), c + "1"))
            y = F.conv1d(
                y.transpose(1, 2),
                self.w[c + "4.conv.weight"],
                self.w[c + "4.conv.bias"],
                groups=768,
                padding=7,
            ).transpose(1, 2)
            x = x + self.linear(F.silu(self.rms(y, c + "6")), c + "8")
            x = x + 0.5 * mlp(self.rms(x, p + "input_layernorm3"), p + "mlp2.")
            x = self.rms(x, p + "post_layernorm")
        return x

    def kv(self, x, p):
        return tuple(
            heads(self.linear(x, p + name + "_proj"), 4) for name in ("k", "v")
        )

    def step(self, token, pos, memory, past):
        x = self.w["decoder.embed_tokens.weight"][token, None] + pos
        cache = []
        for i in range(6):
            p = f"decoder.layers.{i}."
            for kind in ("self_attn", "encoder_attn"):
                y = self.norm(x, p + kind + "_layer_norm")
                a = p + kind + "."
                q = heads(self.linear(y, a + "q_proj"), 4)
                if kind == "self_attn":
                    kv = self.kv(y, a)
                    if past:
                        kv = tuple(
                            torch.cat((old, new), 2) for old, new in zip(past[i], kv)
                        )
                    cache.append(kv)
                else:
                    kv = memory[i]
                x = x + self.linear(attend(q, *kv), a + "out_proj")
            y = self.linear(self.norm(x, p + "final_layer_norm"), p + "fc1")
            x = x + self.linear(F.relu(y), p + "fc2")
        logits = F.linear(
            self.norm(x[:, 0], "decoder.layer_norm"),
            self.w["decoder.embed_tokens.weight"],
        )
        return logits.log_softmax(-1), cache

    @torch.inference_mode()
    def read(self, pixels, beam=8):
        video = torch.frombuffer(bytearray(pixels), dtype=torch.uint8).reshape(
            -1, 88, 88
        )
        encoded = self.encode((video.float() / 255 - 0.421) / 0.165)
        memory = [
            self.kv(encoded, f"decoder.layers.{i}.encoder_attn.") for i in range(6)
        ]
        limit = min(128, len(video))
        angles = torch.outer(
            torch.arange(2, limit + 2), 10000.0 ** (-torch.arange(384) / 383)
        )
        positions = torch.cat((angles.sin(), angles.cos()), -1)
        paths = torch.tensor([[2]])
        scores = torch.zeros(1)
        past, done = [], []
        for t in range(limit):
            lp, cache = self.step(paths[:, -1], positions[t], memory, past)
            lp[:, [0, 1, 3]] = -math.inf
            lp += scores[:, None]
            best, ix = lp.flatten().topk(2 * beam)
            for score, index in zip(best[:beam].tolist(), ix[:beam].tolist()):
                if index % 1000 == 2:
                    done.append((score / (t + 1), paths[index // 1000, 1:].tolist()))
            if len(done) >= beam or t == limit - 1:
                break
            keep = (ix % 1000 != 2).nonzero().flatten()[:beam]
            scores, ix = best[keep], ix[keep]
            parent = ix // 1000
            paths = torch.cat((paths[parent], (ix % 1000)[:, None]), 1)
            past = [tuple(k.index_select(0, parent) for k in pair) for pair in cache]

        def text(ids):
            return "".join(self.tokens[i] for i in ids).replace("▁", " ").strip()

        return [(score, text(ids)) for score, ids in sorted(done, reverse=True)[:beam]]


def serve(path):
    """One local client. Input and output each have one line per utterance."""
    import base64
    import json
    import sys

    torch.set_num_threads(min(4, torch.get_num_threads()))
    model = Flare(path)
    for line in sys.stdin.buffer:
        if line == b"ready\n":
            # Load the mapped visual weights before the first real utterance.
            model.read(bytes(88 * 88 * 12), beam=1)
            print("[]", flush=True)
            continue
        pixels = base64.b64decode(line.rstrip(), validate=True)
        if not 1 <= len(pixels) // 7744 <= 500 or len(pixels) % 7744:
            raise ValueError("Invalid mouth crop sequence")
        print(json.dumps(model.read(pixels), allow_nan=False), flush=True)


if __name__ == "__main__":
    import sys

    serve(sys.argv[1])
