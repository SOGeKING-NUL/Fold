"""
Keyword scans, amounts and the tokenizer. No database, and the model is not run.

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

from nlp.amount import find_amount  # noqa: E402
from nlp.wordpiece import WordPiece  # noqa: E402


def scan(text: str) -> tuple:
    """(payment_provider, bank_account) when the model names no bank."""
    extractor = inference.TransactionExtractor.__new__(inference.TransactionExtractor)
    extractor._predict_all = lambda _: {"category": "food", "payment_method": None, "bank_account": None}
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


@pytest.mark.parametrize("text, expected", [
    ("chai 20 rupay cash", 20),
    ("2 coffees 340 gpay", 340),
    ("paid ₹1,250.50 to Swiggy", 1250.5),
    ("Rs.500 petrol hdfc card ending 4521", 500),
    ("card xx4521 used for 899 at Myntra", 899),
    ("lunch with 3 friends 1200", 1200),
    ("sent 5000 to 9876543210 on phonepe", 5000),
    ("1,20,000 rent paid sbi", 120000),
    ("on 12/05/2026 paid 450 for uber", 450),
    ("25-May-2026 uber 450", 450),
    ("uber 450 on 25 May", 450),
    ("May 25 uber 450", 450),
    ("movie at 9:30 pm 600 rupees", 600),
    ("450rs pizza", 450),
    ("rs450 pizza", 450),
    ("Rs. 450 pizza", 450),
    ("INR 450.00 debited", 450),
    ("₹99 recharge 28 days", 99),
    ("bought 2 kg aam 300", 300),
    ("order 88213 zomato 412", 412),
    ("auto 80", 80),
    ("no amount here", None),
    ("call me at 9876543210", None),
    ("chai pe 20/- diye", 20),
    ("EMI 15000 for 12 months", 15000),
    ("5 log ke liye biryani 1500 upi", 1500),
    ("2k rent", 2000),
    ("rent 1.5k cash", 1500),
    ("2 lakh car", 200000),
    ("5 hazaar diye", 5000),
    ("swiggy-450", 450),
    ("total:450", 450),
    ("chai,20", 20),
    ("(450) snacks", 450),
    ("paid 450.", 450),
    ("paid 450, cash", 450),
    ("+91 98765 43210 ko 300 bheje", 300),
    ("ref 412345678901 amount 750", 750),
    ("coffee 5", 5),
    ("10 rs ka samosa", 10),
    ("", None),
    ("20% off shoes 1999", 1999),
    ("shoes 2000", 2000),
    ("spent 4000 on cred", 4000),
    ("0 rupees", None),
    ("markers 300", 300),
    ("march 300", 300),
    ("decathlon 1200", 1200),
    ("sunday 25 lunch", 25),
    ("saman 450", 450),
    ("card 900 petrol", 900),
    ("chai २० रुपये", 20),
    ("50 ka chai aur 30 ka samosa", 50),
    ("ek pizza 250/-", 250),
    ("4 marbles 300", 300),
    ("7 octopus 90", 90),
])
def test_amount(text, expected):
    assert find_amount(text) == expected


_TOKENIZER = WordPiece(str(Path(inference.MODEL_V3_DIR) / "tokenizer.json"))


# Expected ids come from the `tokenizers` package reading the same file.
@pytest.mark.parametrize("text, expected", [
    ("Bhai Swiggy se pizza mangwaya ₹450.50, UPI se", [101, 1038, 10932, 25430, 8004, 6292, 7367, 10733, 2158, 2290, 4576, 2050, 1576, 19961, 2692, 1012, 2753, 1010, 2039, 2072, 7367, 102]),
    ("Café İSTANBUL ΑΣ", [101, 7668, 9960, 1155, 29733, 102]),
    ("चाय 20 रुपये 👍", [101, 1318, 29876, 29868, 2322, 1333, 29864, 29868, 100, 102]),
    ('\u5fae\u4fe1 a\tb\u200bc', [101, 100, 1767, 1037, 4647, 102]),
    ("a" * 101, [101, 100, 102]),
    ("rent " * 300, [101] + [9278] * 126 + [102]),
])
def test_token_ids(text, expected):
    assert _TOKENIZER.encode(text) == expected
