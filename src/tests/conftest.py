"""
Runs against a throwaway Postgres only. .env is never read, so the real database
and API keys never reach this process.

    FOLD_TEST_DATABASE_URL=postgresql://... pytest src/tests
"""

import os
import sys
import types
from pathlib import Path
from urllib.parse import urlsplit

import pytest

DATABASE_URL = os.environ.get(
    "FOLD_TEST_DATABASE_URL", "postgresql://postgres:test@127.0.0.1:55433/fold_api"
)
_url = urlsplit(DATABASE_URL)
# A query string could override the host, so none is allowed.
if _url.hostname not in ("127.0.0.1", "localhost") or _url.query:
    pytest.exit("Tests only run against a local database.", returncode=2)

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

import api.config  # noqa: E402

api.config._load_env_file = lambda: None  # must happen before anything imports it by name
for _key in ("PGHOSTADDR", "MAX_TRANSACTION_INR", "GROQ_API_KEY", "SARVAM_API_KEY",
             "ROBOFLOW_API_KEY", "CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"):
    os.environ.pop(_key, None)
os.environ["DATABASE_URL"] = DATABASE_URL

import api.db.connection  # noqa: E402

api.db.connection._cached_settings = types.SimpleNamespace(database_url=DATABASE_URL)

def _stub(name: str, **attrs) -> None:
    """Stand in for the model-loading modules (torch, paddle, whisper)."""
    module = types.ModuleType(name)
    module.__dict__.update(attrs)
    sys.modules[name] = module


class _Extractor:
    def extract(self, text):
        return {"amount": 100.0, "category": "food", "payment_method": None,
                "payment_provider": None, "bank_account": None}


class _OCR:
    def process_receipt(self, path, use_preprocessing=False):
        return {"all_lines": ["total 100"]}


_stub("nlp.inference", TransactionExtractor=_Extractor)
_stub("stt.transcriber", transcribe_audio=lambda path, api_key=None: "lunch 100")
_stub("ocr.extractor", ReceiptOCR=_OCR)
_stub("ocr.upi_detector", UPIAppDetector=object)  # routes.py writes `UPIAppDetector | None`
