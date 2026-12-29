"""
Export the trained multi-head DistilBERT to ONNX (same weights, float32).

Run again whenever the model in my_finetuned_distilbert_v3/ is retrained,
from the repo root:

    src\\venv\\Scripts\\python.exe src\\nlp\\export_onnx.py

Needs torch, transformers, onnx and onnxruntime. None of torch, transformers
or onnx is needed at runtime: nlp/inference.py only loads the .onnx file.

Reads  config.json, model.safetensors, heads.pt, tokenizer.json
Writes model.onnx (self-contained, stored with Git LFS)
"""

import os

import numpy as np
import onnxruntime as ort
import torch
import torch.nn as nn
from tokenizers import Tokenizer
from transformers import AutoModel

MODEL_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "my_finetuned_distilbert_v3")
ONNX_PATH = os.path.join(MODEL_DIR, "model.onnx")
HEADS = ("cat", "method", "bank")
OUTPUTS = [f"logits_{h}" for h in HEADS]


class _MultiHeadDistilBERT(nn.Module):
    """DistilBERT encoder; three linear heads read the [CLS] token."""

    def __init__(self):
        super().__init__()
        # Eager attention applies the padding mask as plain graph ops.
        self.encoder = AutoModel.from_pretrained(MODEL_DIR, attn_implementation="eager")
        state = torch.load(os.path.join(MODEL_DIR, "heads.pt"), map_location="cpu", weights_only=True)
        for h in HEADS:
            head = nn.Linear(self.encoder.config.hidden_size, state[f"num_{h}"])
            head.load_state_dict(state[f"head_{h}"])
            setattr(self, f"head_{h}", head)

    def forward(self, input_ids, attention_mask):
        # A ready-made 4D additive mask is passed straight through. The mask
        # builder inside transformers 5 fails under the TorchScript tracer.
        mask = (1.0 - attention_mask[:, None, None, :].float()) * torch.finfo(torch.float32).min
        cls = self.encoder(input_ids=input_ids, attention_mask=mask).last_hidden_state[:, 0]
        return self.head_cat(cls), self.head_method(cls), self.head_bank(cls)


def _batch(texts: list[str]) -> dict[str, np.ndarray]:
    tokenizer = Tokenizer.from_file(os.path.join(MODEL_DIR, "tokenizer.json"))
    tokenizer.enable_truncation(max_length=128)
    tokenizer.enable_padding(pad_id=0, pad_token="[PAD]")
    encoded = tokenizer.encode_batch(texts)
    return {
        "input_ids": np.array([e.ids for e in encoded], dtype=np.int64),
        "attention_mask": np.array([e.attention_mask for e in encoded], dtype=np.int64),
    }


def main() -> None:
    model = _MultiHeadDistilBERT().eval()
    # Two rows of different length, so the padding mask is part of the trace.
    example = _batch(["paid 450 for pizza by upi", "cab 300 cash"])

    torch.onnx.export(
        model,
        (torch.from_numpy(example["input_ids"]), torch.from_numpy(example["attention_mask"])),
        ONNX_PATH,
        input_names=["input_ids", "attention_mask"],
        output_names=OUTPUTS,
        dynamic_axes={
            "input_ids": {0: "batch", 1: "sequence"},
            "attention_mask": {0: "batch", 1: "sequence"},
            **{name: {0: "batch"} for name in OUTPUTS},
        },
        opset_version=17,
        dynamo=False,  # the TorchScript exporter needs no onnxscript
    )

    # Self-check on shapes other than the traced one (batch 3, truncated row).
    check = _batch(["netflix 199", "uber 250 rupaye hdfc card se diya bhai", "rent " * 300])
    with torch.no_grad():
        expected = model(torch.from_numpy(check["input_ids"]), torch.from_numpy(check["attention_mask"]))
    got = ort.InferenceSession(ONNX_PATH, providers=["CPUExecutionProvider"]).run(OUTPUTS, check)
    worst = max(float(np.abs(e.numpy() - g).max()) for e, g in zip(expected, got))
    assert worst < 1e-3, f"ONNX differs from PyTorch: max logit difference {worst}"

    print(f"Wrote {ONNX_PATH} ({os.path.getsize(ONNX_PATH) / 1e6:.1f} MB), max logit difference {worst:.2e}")


if __name__ == "__main__":
    main()
