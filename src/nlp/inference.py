"""
NLP Inference Module
====================
Unified extraction engine that takes any raw text (from STT transcription,
OCR text wall, or direct WhatsApp message) and returns structured financial
data: amount, category, payment_method, bank_account.

Architecture:
    1. Run DistilBERT sequence classification for category, payment method,
       and bank account.
    2. Extract the amount with the rules in amount.py.

Models Used:
    - DistilBERT (Sequence Classification): Predicts category, payment
      method, and bank account from the full sentence. Runs on ONNX Runtime
      from model.int8.onnx, the trained weights stored as 8-bit numbers
      (written by export_onnx.py).

Dependencies:
    - onnxruntime  (imported when the extractor is built)
    - numpy
"""

import json
import os
import re
import threading

from nlp.amount import find_amount
from nlp.wordpiece import WordPiece


# ─── Constants ───────────────────────────────────────────────────────────

# Path to the multi-head DistilBERT model (trained in model_v3.ipynb)
MODEL_V3_DIR = os.path.join(os.path.dirname(__file__), "my_finetuned_distilbert_v3")

# The exact 32-bit weights are in model.onnx: same labels, 4x the size, slower.
ONNX_FILE = "model.int8.onnx"

# Valid production categories
VALID_CATEGORIES = {
    "education", "emi", "entertainment", "food", "friends",
    "healthcare", "investment", "shopping", "travel", "utilities",
}

# Default category if the model predicts something unexpected
FALLBACK_CATEGORY = "shopping"

# ─── Indian Banks (must match bank classes from model_v3.ipynb) ──────────
INDIAN_BANKS = [
    "hdfc", "sbi", "icici", "axis", "kotak", "pnb",
    "bob", "yes bank", "idfc", "indusind", "canara",
    "union bank", "federal bank", "rbl", "bandhan",
    "slice", "jupiter", "fi", "niyo",
]

# ─── UPI Provider Mapping (keyword → canonical provider name) ───────────
UPI_PROVIDER_MAP: dict[str, str] = {
    "gpay": "gpay",
    "google pay": "gpay",
    "g pay": "gpay",
    "phonepe": "phonepe",
    "phone pe": "phonepe",
    "paytm": "paytm",
    "bhim": "bhim",
    "cred": "cred",
    "bharatpe": "bharatpe",
    "amazon pay": "amazonpay",
    "amazonpay": "amazonpay",
    "freecharge": "freecharge",
    "mobikwik": "mobikwik",
    "slice": "slice",
    "jupiter": "jupiter",
    "fi": "fi",
    "niyo": "niyo",
}

# Provider and bank names that are also ordinary words. These patterns skip the
# ordinary uses ("wi fi", "street cred", "a slice of pizza"); they never match
# next to a hyphen either ("wi-fi", "sci-fi").
_ORDINARY_WORDS = {
    "fi": r"(?<!\bwi )(?<!\bsci )fi",
    "cred": r"(?<!\bstreet )cred",
    "slice": (
        r"(?<!\ba )(?<!\bone )(?<!\bek )(?<!\bdo )(?<!\bper )(?<!\bpizza )(?<!\bcake )"
        r"(?<!\bpizza ka )(?<!\bcake ka )slice(?!\s+(?:of|pizza|cake)\b)"
    ),
}


def _mentions(keyword: str, text: str) -> bool:
    """Whole-word, case-insensitive search: "fi" is not in "office"."""
    if keyword in _ORDINARY_WORDS:
        pattern = rf"(?<![\w-]){_ORDINARY_WORDS[keyword]}(?![\w-])"
    else:
        words = r"\s+".join(map(re.escape, keyword.split()))
        pattern = rf"\b{words}\b"
    return re.search(pattern, text, re.IGNORECASE) is not None


# ═══════════════════════════════════════════════════════════════════════
# Transaction Extractor — The Main Class
# ═══════════════════════════════════════════════════════════════════════

class TransactionExtractor:
    """
    Loads the model once and provides a single `extract()` method:

    1. DistilBERT (Sequence Classification) → category, payment_method, bank
    2. Rules (amount.py) → amount
    """

    def __init__(self):
        """Load the model and data into memory."""
        import onnxruntime as ort  # slow to import, so not at module level

        # ── Load DistilBERT multi-head model ──
        onnx_path = os.path.join(MODEL_V3_DIR, ONNX_FILE)
        maps_path = os.path.join(MODEL_V3_DIR, "label_maps_v3.json")

        if not (os.path.isfile(onnx_path) and os.path.isfile(maps_path)):
            raise FileNotFoundError(
                f"DistilBERT model not found at {MODEL_V3_DIR}. "
                "Train it with model_v3.ipynb, then run export_onnx.py."
            )

        print("[NLP] Loading multi-head DistilBERT model...")
        self.tokenizer = WordPiece(os.path.join(MODEL_V3_DIR, "tokenizer.json"))

        with open(maps_path, "r", encoding="utf-8") as f:
            self.v3_label_maps: dict = json.load(f)

        options = ort.SessionOptions()
        # Sized for a 1-2 CPU host. Idle threads must not spin on a shared CPU.
        options.intra_op_num_threads = min(2, os.cpu_count() or 1)
        options.inter_op_num_threads = 1
        options.add_session_config_entry("session.intra_op.allow_spinning", "0")
        self.session = ort.InferenceSession(
            onnx_path, sess_options=options, providers=["CPUExecutionProvider"]
        )
        print("[NLP] DistilBERT model loaded successfully.")

    # ─── DistilBERT Prediction (Category + Payment + Bank) ───────────

    def _run(self, texts: list[str], outputs: list[str]) -> list:
        """Tokenize the texts as one padded batch and return the asked-for logits."""
        import numpy as np

        rows = [self.tokenizer.encode(text) for text in texts]
        ids = np.zeros((len(rows), max(map(len, rows))), dtype=np.int64)  # 0 is [PAD]
        mask = np.zeros_like(ids)
        for i, row in enumerate(rows):
            ids[i, :len(row)] = row
            mask[i, :len(row)] = 1
        return self.session.run(outputs, {"input_ids": ids, "attention_mask": mask})

    def _label(self, head: str, class_id: int, default: str) -> str:
        return self.v3_label_maps.get(head, {}).get(str(class_id), default)

    def _category(self, class_id: int) -> str:
        category = self._label("category", class_id, FALLBACK_CATEGORY)
        return category if category in VALID_CATEGORIES else FALLBACK_CATEGORY

    def categorize(self, texts: list[str]) -> list[str]:
        """Category head only, in batches of 32 (statement import)."""
        found = []
        for i in range(0, len(texts), 32):
            logits = self._run(texts[i:i + 32], ["logits_cat"])[0]
            found += [self._category(c) for c in logits.argmax(axis=1).tolist()]
        return found

    def _predict_all(self, text: str) -> dict:
        """
        Run the multi-head DistilBERT model to get:
        - category (e.g., "food", "travel")
        - payment_method (e.g., "upi", "card", "cash")
        - bank_account (e.g., "hdfc", "sbi")
        """
        logits = self._run([text], ["logits_cat", "logits_method", "logits_bank"])

        # Pick the class with the highest score (argmax)
        cat_id, method_id, bank_id = (int(x[0].argmax()) for x in logits)

        # Convert numeric IDs back to human-readable labels
        category = self._category(cat_id)
        method = self._label("payment_method", method_id, "unknown")
        bank = self._label("bank_account", bank_id, "unknown")

        # Treat "unknown" as None (meaning the model couldn't determine it)
        if method == "unknown":
            method = None
        if bank == "unknown":
            bank = None

        return {"category": category, "payment_method": method, "bank_account": bank}

    # ─── UPI Provider Extraction ────────────────────────────────────

    @staticmethod
    def _extract_payment_provider(text: str) -> str | None:
        """
        If a UPI app name is found in text, return the canonical provider
        slug (gpay, phonepe, paytm, …). Returns None when no app is mentioned.
        """
        for keyword, provider in UPI_PROVIDER_MAP.items():
            if _mentions(keyword, text):
                return provider
        return None

    # ─── Unified Extraction Pipeline ────────────────────────────────

    def extract(self, text: str) -> dict:
        """
        Master extraction method. Takes any raw text and returns
        a fully structured transaction dict.

        Pipeline:
            1. DistilBERT → category, payment_method, bank_account
            2. Rules → amount
            3. Keyword scan → payment_provider
        """
        # Step 1: Run DistilBERT for classification
        predictions = self._predict_all(text)

        # Step 2: Find the amount
        amount = find_amount(text)

        # Step 3: Extract UPI provider name
        payment_provider = self._extract_payment_provider(text)

        # Step 4: Fallback — scan text for bank names the model might have missed
        bank_account = predictions["bank_account"]
        if not bank_account:
            for bank in INDIAN_BANKS:
                if _mentions(bank, text):
                    bank_account = bank
                    break

        # If payment method is cash but no bank detected, set bank to "cash"
        # so the backend can match it to the Cash Wallet account
        payment_method = predictions["payment_method"]
        if payment_method == "cash" and not bank_account:
            bank_account = "cash"

        return {
            "amount": amount,
            "category": predictions["category"],
            "payment_method": payment_method,
            "payment_provider": payment_provider,
            "bank_account": bank_account,
        }


# ═══════════════════════════════════════════════════════════════════════
# Shared instance
# ═══════════════════════════════════════════════════════════════════════

_extractor: TransactionExtractor | None = None
_extractor_lock = threading.Lock()


def get_extractor() -> TransactionExtractor:
    """The one extractor of this process, built on first use."""
    global _extractor
    with _extractor_lock:
        if _extractor is None:
            _extractor = TransactionExtractor()
        return _extractor


# ═══════════════════════════════════════════════════════════════════════
# Test Runner
# ═══════════════════════════════════════════════════════════════════════
if __name__ == "__main__":
    import sys

    extractor = TransactionExtractor()

    test_sentences = [
        "Bhai Swiggy se pizza mangwaya 450 rupaye ka, UPI se pay kiya",
        "Amazon pe 2000 ka shopping kiya hdfc card se",
        "Ola cab liya 350 rupaye cash diye",
        "Netflix subscription 199 rupaye renew kiya",
        "Electricity bill 1200 rupaye card se pay kiya",
    ]

    # Allow custom input from CLI
    if len(sys.argv) > 1:
        test_sentences = [" ".join(sys.argv[1:])]

    for sentence in test_sentences:
        print(f"\n{'='*60}")
        print(f"INPUT: {sentence}")
        result = extractor.extract(sentence)
        print(f"OUTPUT: {json.dumps(result, indent=2)}")
