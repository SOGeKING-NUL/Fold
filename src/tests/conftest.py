"""
Runs against a throwaway Postgres only. .env is never read, so the real database
and API keys never reach this process.

    FOLD_TEST_DATABASE_URL=postgresql://... pytest src/tests
"""

import json
import os
import sys
import types
from pathlib import Path
from urllib.parse import urlsplit

import pytest
import requests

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
for _key in ("PGHOSTADDR", "MAX_TRANSACTION_INR", "GROQ_API_KEY", "GROQ_VISION_MODEL",
             "SARVAM_API_KEY", "CLERK_SECRET_KEY", "NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY"):
    os.environ.pop(_key, None)
os.environ["DATABASE_URL"] = DATABASE_URL

import api.db.connection  # noqa: E402

api.db.connection._cached_settings = types.SimpleNamespace(database_url=DATABASE_URL)

def _stub(name: str, **attrs) -> None:
    """Stand in for the module that loads the trained models."""
    module = types.ModuleType(name)
    module.__dict__.update(attrs)
    sys.modules[name] = module


class _Extractor:
    def __init__(self):
        self.seen = []

    def extract(self, text):
        self.seen.append(text)
        return {"amount": 100.0, "category": "food", "payment_method": None,
                "payment_provider": None, "bank_account": None}

    def categorize(self, texts):
        return ["food"] * len(texts)


_extractor = _Extractor()
_stub("nlp.inference", get_extractor=lambda: _extractor)


def _response(status, body):
    res = requests.Response()
    res.status_code = status
    res._content = body if isinstance(body, bytes) else json.dumps(body).encode()
    return res


class _Network:
    """Groq and Sarvam. Set what they see and hear, or `fail` to break them."""

    def __init__(self):
        self.calls = []
        self.fail = None  # an exception to raise, or (status, body)
        self.seen = {"amount": 100, "description": "lunch", "lines": ["total 100"]}
        self.heard = "lunch 100"

    def post(self, url, **kwargs):
        self.calls.append((url, kwargs))
        if isinstance(self.fail, Exception):
            raise self.fail
        if self.fail:
            return _response(*self.fail)
        if "chat/completions" in url:
            return _response(200, {"choices": [{"message": {"content": json.dumps(self.seen)}}]})
        return _response(200, {"text": self.heard, "transcript": self.heard})


@pytest.fixture(autouse=True)
def network(monkeypatch):
    """No test reaches a provider."""
    fake = _Network()
    monkeypatch.setattr(requests, "post", fake.post)
    monkeypatch.setenv("GROQ_API_KEY", "test-key")
    _extractor.seen.clear()
    return fake


@pytest.fixture
def extractor():
    return _extractor
