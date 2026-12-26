"""The lip model in PyTorch, for tuning only. The app runs the ONNX version.

Layout follows ESPnet's Conformer and Auto-AVSR (Apache 2.0). Everything is
frozen except small additions to the visual attention layers (LoRA,
arXiv:2106.09685).
"""
import math

import torch
import torch.nn.functional as F

LAYERS, WIDTH, HEADS, END = 12, 768, 12, 5048
TUNED = ("linear_q", "linear_k", "linear_v", "linear_out")


class LipModel(torch.nn.Module):
    def __init__(self, state, rank=8, strength=2.0, dropout=0.1):
        super().__init__()
        self.w = {k: v for k, v in state.items() if v.is_floating_point()}
        self.strength, self.dropout = strength, dropout
        self.down, self.up = torch.nn.ParameterDict(), torch.nn.ParameterDict()
        for layer in range(LAYERS):
            for name in TUNED:
                down = torch.empty(rank, WIDTH)
                torch.nn.init.kaiming_uniform_(down, a=math.sqrt(5))
                key = f"{layer}_{name}"
                self.down[key] = torch.nn.Parameter(down)
                self.up[key] = torch.nn.Parameter(torch.zeros(WIDTH, rank))

    def _apply(self, move, *args, **kwargs):
        self.w = {k: move(v) for k, v in self.w.items()}
        return super()._apply(move, *args, **kwargs)

    def tuned(self):
        """The changed weights, ready to replace the originals."""
        out = {}
        for key in self.down:
            layer, name = key.split("_", 1)
            full = f"encoder.encoders.{layer}.self_attn.{name}.weight"
            out[full] = (self.w[full] + self.strength * self.up[key] @ self.down[key]).detach().cpu()
        return out

    def linear(self, name, x, key=None):
        y = F.linear(x, self.w[name + ".weight"], self.w.get(name + ".bias"))
        if key:
            small = F.linear(F.dropout(x, self.dropout, self.training), self.down[key])
            y = y + self.strength * F.linear(small, self.up[key])
        return y

    def norm(self, name, x):
        return F.layer_norm(x, (WIDTH,), self.w[name + ".weight"], self.w[name + ".bias"], 1e-12)

    def batch(self, name, x):
        # Always the stored averages. One clip at a time would corrupt them.
        w = self.w
        return F.batch_norm(x, w[name + ".running_mean"], w[name + ".running_var"], w[name + ".weight"], w[name + ".bias"])

    def feed(self, name, x, act):
        return self.linear(name + ".w_2", act(self.linear(name + ".w_1", x)))

    @torch.no_grad()
    def see(self, video):
        """Pictures (frames, 88, 88) to one feature per frame. Not tuned."""
        p = "encoder.frontend."
        x = F.conv3d(video[None, None], self.w[p + "frontend3D.0.weight"], stride=(1, 2, 2), padding=(2, 3, 3))
        x = F.silu(self.batch(p + "frontend3D.1", x))[0].transpose(0, 1)
        x = F.max_pool2d(x, 3, 2, 1)
        for layer in range(1, 5):
            for block in range(2):
                b = f"{p}trunk.layer{layer}.{block}."
                step = 2 if layer > 1 and block == 0 else 1
                y = F.silu(self.batch(b + "bn1", F.conv2d(x, self.w[b + "conv1.weight"], stride=step, padding=1)))
                y = self.batch(b + "bn2", F.conv2d(y, self.w[b + "conv2.weight"], padding=1))
                if step == 2:
                    x = self.batch(b + "downsample.1", F.conv2d(x, self.w[b + "downsample.0.weight"], stride=2))
                x = F.silu(x + y)
        return x.mean((2, 3))[None]

    def encode(self, seen):
        x = self.linear("encoder.embed.0", seen) * math.sqrt(WIDTH)
        frames = x.shape[1]
        place = torch.arange(frames - 1, -frames, -1, device=x.device).float()[:, None]
        rate = torch.exp(torch.arange(0, WIDTH, 2, device=x.device).float() * -(math.log(10000.0) / WIDTH))
        pos = torch.stack([torch.sin(place * rate), torch.cos(place * rate)], 2).flatten(1)[None]
        for i in range(LAYERS):
            p = f"encoder.encoders.{i}."
            x = x + 0.5 * self.feed(p + "feed_forward_macaron", self.norm(p + "norm_ff_macaron", x), F.relu)
            x = x + self.attend_near(p + "self_attn.", i, self.norm(p + "norm_mha", x), pos)
            x = x + self.convolve(p + "conv_module.", self.norm(p + "norm_conv", x))
            x = x + 0.5 * self.feed(p + "feed_forward", self.norm(p + "norm_ff", x), F.relu)
            x = self.norm(p + "norm_final", x)
        return self.norm("encoder.after_norm", x)

    def attend_near(self, p, i, x, pos):
        split = lambda y: y.view(1, -1, HEADS, WIDTH // HEADS).transpose(1, 2)
        q, k, v = (split(self.linear(p + n, x, f"{i}_{n}")) for n in TUNED[:3])
        far = split(self.linear(p + "linear_pos", pos))
        content = (q + self.w[p + "pos_bias_u"][:, None]) @ k.transpose(2, 3)
        shift = (q + self.w[p + "pos_bias_v"][:, None]) @ far.transpose(2, 3)
        t = x.shape[1]
        # Row a, column b needs the entry for a distance of a - b frames.
        at = torch.arange(t, device=x.device)
        at = (t - 1 - at[:, None] + at[None]).expand(1, HEADS, t, t)
        weights = ((content + shift.gather(3, at)) / math.sqrt(WIDTH // HEADS)).softmax(-1)
        return self.linear(p + "linear_out", (weights @ v).transpose(1, 2).reshape(1, t, WIDTH), f"{i}_linear_out")

    def convolve(self, p, x):
        w = self.w
        y = F.glu(F.conv1d(x.transpose(1, 2), w[p + "pointwise_cov1.weight"], w[p + "pointwise_cov1.bias"]), 1)
        y = F.conv1d(y, w[p + "depthwise_conv.weight"], w[p + "depthwise_conv.bias"], padding=15, groups=WIDTH)
        y = F.silu(self.batch(p + "norm", y))
        return F.conv1d(y, w[p + "pointwise_cov2.weight"], w[p + "pointwise_cov2.bias"]).transpose(1, 2)

    def spell(self, features):
        return self.linear("ctc.ctc_lo", features).log_softmax(-1)

    def predict(self, features, ids):
        """Score each next word piece given the ones before it."""
        y = torch.tensor([[END, *ids]], device=features.device)
        t = y.shape[1]
        place = torch.arange(t, device=y.device).float()[:, None]
        rate = torch.exp(torch.arange(0, WIDTH, 2, device=y.device).float() * -(math.log(10000.0) / WIDTH))
        pos = torch.stack([torch.sin(place * rate), torch.cos(place * rate)], 2).flatten(1)
        x = self.w["decoder.embed.0.weight"][y] * math.sqrt(WIDTH) + pos
        hide = torch.ones(t, t, device=y.device, dtype=torch.bool).tril()
        split = lambda z: z.view(1, -1, HEADS, WIDTH // HEADS).transpose(1, 2)

        def attend(p, query, memory, mask=None):
            q = split(self.linear(p + "linear_q", query))
            k, v = (split(self.linear(p + n, memory)) for n in ("linear_k", "linear_v"))
            z = F.scaled_dot_product_attention(q, k, v, attn_mask=mask)
            return self.linear(p + "linear_out", z.transpose(1, 2).reshape(1, t, WIDTH))

        for i in range(6):
            p = f"decoder.decoders.{i}."
            n = self.norm(p + "norm1", x)
            x = x + attend(p + "self_attn.", n, n, hide)
            x = x + attend(p + "src_attn.", self.norm(p + "norm2", x), features)
            x = x + self.feed(p + "feed_forward", self.norm(p + "norm3", x), F.relu)
        return self.linear("decoder.output_layer", self.norm("decoder.after_norm", x))[0]

    def loss(self, seen, ids, letters=0.3):
        """How badly the model reads a known sentence. Lower is better."""
        features = self.encode(seen)
        # The GPU has no CTC loss, so that part runs on the processor.
        spelled = self.spell(features)[0][:, None].cpu()
        ctc = F.ctc_loss(spelled, torch.tensor([ids]), [spelled.shape[0]], [len(ids)], zero_infinity=True)
        target = torch.tensor([*ids, END], device=seen.device)
        sentence = F.cross_entropy(self.predict(features, ids), target, label_smoothing=0.1)
        # ctc_loss with mean reduction is already per word piece.
        return letters * ctc.to(sentence.device) + (1 - letters) * sentence
