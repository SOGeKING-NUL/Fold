"""
Keyword scans for payment apps and banks. No database and no models.

conftest.py stubs `nlp.inference`, so the real module is loaded from its file.
"""

import importlib.util
from pathlib import Path

import pytest

_spec = importlib.util.spec_from_file_location(
    "real_inference", Path(__file__).resolve().parents[1] / "nlp" / "inference.py"
)
inference = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(inference)


def scan(text: str) -> tuple:
    """(payment_provider, bank_account) when the model names no bank."""
    extractor = inference.TransactionExtractor.__new__(inference.TransactionExtractor)
    extractor._predict_all = lambda _: {"category": "food", "payment_method": None, "bank_account": None}
    extractor._extract_amount = lambda _: None
    found = extractor.extract(text)
    return found["payment_provider"], found["bank_account"]


@pytest.mark.parametrize("text", [
    "office lunch 200",
    "final payment 500",
    "credit card bill 900",
    "sci-fi movie 250",
    "wi-fi bill 700",
    "wi fi bill 700",
    "a slice of pizza 80",
    "pizza ka ek slice 80 rupaye",
    "cake ka slice 120",
    "bought street cred sneakers 3000",
    "taxis 300",
])
def test_words_that_only_contain_or_resemble_a_name(text):
    assert scan(text) == (None, None)


@pytest.mark.parametrize("text, expected", [
    ("paid 200 via fi", ("fi", "fi")),
    ("Fi se 200 diye", ("fi", "fi")),
    ("slice card se 450", ("slice", "slice")),
    ("Slice to dentist for 5720", ("slice", "slice")),
    ("2696 pay kiya Fi ke through", ("fi", "fi")),
    ("4906 sent using PayTM", ("paytm", None)),
    ("bill bhara CRED pe 900", ("cred", None)),
    ("paid 40 using Google  Pay", ("gpay", None)),
    ("chai 20 phone pe se", ("phonepe", None)),
    ("1200 from Yes Bank", (None, "yes bank")),
    ("HDFC, 500.", (None, "hdfc")),
])
def test_names_still_match(text, expected):
    assert scan(text) == expected
