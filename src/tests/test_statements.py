"""
Bank statement import. PDFs are drawn here with reportlab (test-only dependency).

conftest.py points the app at the throwaway Postgres (FOLD_TEST_DATABASE_URL).
"""

import io
import uuid
from datetime import date, datetime, timedelta
from tempfile import SpooledTemporaryFile
from types import SimpleNamespace

import pytest
from PIL import Image
from fastapi import FastAPI
from fastapi.testclient import TestClient
from reportlab.lib.pdfencrypt import StandardEncryption
from reportlab.lib.utils import ImageReader
from reportlab.pdfgen import canvas

import api.db.connection as connection
from api.controllers import import_controller
from api.controllers.web_controller import get_current_user
from api.repositories.import_repository import IST
from statements.parser import (
    LOCKED, SCANNED, UNREADABLE, WRONG_PASSWORD, StatementError, parse_statement,
)


# ── Drawing statements ─────────────────────────────────────────────────

def make_pdf(*pages, password=None, grid=None) -> bytes:
    """Each page is a list of lines; a line is [(x, text), ...]. Negative x right-aligns."""
    out = io.BytesIO()
    encrypt = StandardEncryption(password, canPrint=1) if password else None
    pdf = canvas.Canvas(out, pagesize=(600, 800), encrypt=encrypt)
    for lines in pages:
        pdf.setFont("Helvetica", 8)
        for number, line in enumerate(lines):
            y = 760 - number * 14
            for x, text in line:
                (pdf.drawRightString if x < 0 else pdf.drawString)(abs(x), y, text)
        if grid:
            pdf.grid(grid, [760 - i * 14 - 4 for i in range(len(lines), -1, -1)])
        pdf.showPage()
    pdf.save()
    return out.getvalue()


HDFC_HEADER = [
    (30, "Date"), (130, "Narration"), (250, "Chq./Ref.No."), (320, "Value Dt"),
    (-430, "Withdrawal Amt."), (-495, "Deposit Amt."), (-570, "Closing Balance"),
]


def hdfc(day, narration, out="", into="", balance=""):
    return [
        (30, day), (80, narration), (250, "0000612345678"), (320, day),
        (-430, out), (-495, into), (-570, balance),
    ]


def summary(rows):
    return [(r["date"].isoformat(), r["description"], r["amount_minor"], r["type"]) for r in rows]


def amounts(rows):
    return [(r["amount_minor"], r["type"]) for r in rows]


# ── Parser ─────────────────────────────────────────────────────────────

def test_ruled_table_with_wrapped_upi_narration():
    data = make_pdf(
        [
            [(30, "Opening Balance"), (-570, "1,30,000.00")],
            HDFC_HEADER,
            hdfc("01/12/26", "UPI-SWIGGY-SWIGGY@YBL-", out="450.00", balance="1,29,550.00"),
            [(80, "YESB0000001-612345678901-PAY")],
            hdfc("02/12/26", "NEFT CR ACME SALARY", into="1,23,456.78", balance="2,53,006.78"),
            [(30, "Closing Balance"), (-570, "2,53,006.78")],
            [(30, "This is a computer generated statement.")],
        ],
        grid=[25, 75, 245, 315, 365, 435, 500, 575],
    )
    rows, skipped = parse_statement(data, None)
    assert summary(rows) == [
        ("2026-12-01", "SWIGGY", 45000, "expense"),
        ("2026-12-02", "NEFT CR ACME SALARY", 12345678, "income"),
    ]
    assert skipped == []


def test_unruled_columns_with_date_split_over_two_lines():
    header = [
        (30, "Txn Date"), (80, "Value Date"), (140, "Description"), (270, "Ref No./Cheque No."),
        (-400, "Debit"), (-470, "Credit"), (-560, "Balance"),
    ]
    data = make_pdf([
        [(30, "Account Statement from 1 Dec 2026 to 31 Dec 2026")],
        header,
        [(30, "1 Dec"), (80, "1 Dec"), (140, "TO TRANSFER-UPI/DR/612345678901/RAMESH/SBIN/r@ybl"),
         (-400, "20.00"), (-560, "980.00")],
        [(30, "2026"), (80, "2026")],
        [(30, "3 Dec"), (80, "3 Dec"), (140, "BY CASH DEPOSIT"), (-470, "500.00"), (-560, "1,480.00")],
        [(30, "2026"), (80, "2026")],
    ])
    rows, skipped = parse_statement(data, None)
    # No opening balance, so the first direction comes from the column it is printed in.
    assert summary(rows) == [
        ("2026-12-01", "RAMESH", 2000, "expense"),
        ("2026-12-03", "BY CASH DEPOSIT", 50000, "income"),
    ]
    assert skipped == []


def test_single_amount_column_with_dr_cr():
    data = make_pdf([
        [(30, "Txn Date"), (100, "Particulars"), (-380, "Amount (Rs.)"), (400, "Dr/Cr"), (-560, "Balance")],
        [(30, "1-Dec-26"), (100, "ATM WDL MG ROAD"), (-380, "2,000.00"), (400, "Dr"), (-560, "8,000.00")],
        [(30, "02 Dec 2026"), (100, "INTEREST"), (-380, "45.50"), (400, "Cr"), (-560, "8,045.50")],
        [(30, "03-12-2026"), (100, "SAYS DEBIT BUT BALANCE ROSE"), (-380, "10.00"), (400, "Dr"),
         (-560, "8,055.50")],
    ])
    rows, skipped = parse_statement(data, None)
    assert amounts(rows) == [(200000, "expense"), (4550, "income")]
    assert len(skipped) == 1 and "BALANCE ROSE" in skipped[0]


def test_narration_wrapping_across_a_page_break():
    header = [(30, "Date"), (100, "Description"), (-380, "Debit"), (-470, "Credit"), (-560, "Balance")]
    data = make_pdf(
        [
            header,
            [(30, "01/12/2026"), (100, "IMPS TO LANDLORD"), (-380, "15,000.00"), (-560, "5,000.00")],
            [(30, "Page 1 of 2")],
        ],
        [
            [(30, "XYZ Bank")],
            header,
            [(100, "RENT FOR DECEMBER")],
            [(30, "02/12/2026"), (100, "REFUND"), (-470, "100.00"), (-560, "5,100.00")],
            [(100, "Total"), (-380, "15,000.00"), (-470, "100.00")],
            [(30, "Page 2 of 2")],
        ],
    )
    rows, skipped = parse_statement(data, None)
    assert [r["description"] for r in rows] == ["IMPS TO LANDLORD RENT FOR DECEMBER", "REFUND"]
    assert amounts(rows) == [(1500000, "expense"), (10000, "income")]
    assert skipped == []


def test_lines_of_text_newest_first():
    data = make_pdf([
        [(30, "03/12/2026 GROCERY STORE 300.00 9,200.00")],
        [(30, "02/12/2026 REFUND 500.00 9,500.00")],
        [(30, "01/12/2026 ELECTRICITY 1,000.00 9,000.00")],
        [(30, "Opening Balance: 10,000.00")],
    ])
    rows, skipped = parse_statement(data, None)
    assert summary(rows) == [
        ("2026-12-01", "ELECTRICITY", 100000, "expense"),
        ("2026-12-02", "REFUND", 50000, "income"),
        ("2026-12-03", "GROCERY STORE", 30000, "expense"),
    ]
    assert skipped == []


def test_rows_that_do_not_add_up_or_cannot_be_read_are_skipped():
    data = make_pdf([
        [(30, "Opening Balance"), (-570, "1,000.00")],
        HDFC_HEADER,
        hdfc("01/12/26", "GOOD", out="100.00", balance="900.00"),
        hdfc("02/12/26", "WRONG", out="100.00", balance="750.00"),
        hdfc("03/12/26", "STILL CHECKED", out="50.00", balance="700.00"),
        hdfc("31/02/26", "NO SUCH DAY", out="10.00", balance="690.00"),
        hdfc("04/12/26", "NO AMOUNT"),
        hdfc("05/12/26", "ZERO COLUMN", out="0.00", into="10.00", balance="700.00"),
    ])
    rows, skipped = parse_statement(data, None)
    assert [r["description"] for r in rows] == ["GOOD", "STILL CHECKED", "ZERO COLUMN"]
    assert [word for word in ("WRONG", "NO SUCH DAY", "NO AMOUNT") if any(word in s for s in skipped)] == [
        "WRONG", "NO SUCH DAY", "NO AMOUNT",
    ]
    assert len(skipped) == 3


SIMPLE = [
    [(30, "Date"), (100, "Narration"), (-380, "Debit"), (-470, "Credit"), (-560, "Balance")],
    [(30, "01/12/2026"), (100, "CHAI"), (-380, "20.00"), (-560, "980.00")],
    [(30, "01/12/2026"), (100, "CHAI AGAIN"), (-380, "20.00"), (-560, "960.00")],
    [(30, "02/12/2026"), (100, "SALARY"), (-470, "5,000.00"), (-560, "5,960.00")],
]


def test_locked_pdf():
    data = make_pdf(SIMPLE, password="secret")
    for password, message in ((None, LOCKED), ("nope", WRONG_PASSWORD)):
        with pytest.raises(StatementError, match=message):
            parse_statement(data, password)
    assert len(parse_statement(data, "secret")[0]) == 3


def test_scanned_pdf_and_page_limit():
    out = io.BytesIO()
    pdf = canvas.Canvas(out)
    pdf.drawImage(ImageReader(Image.new("RGB", (60, 60), "gray")), 50, 500)
    pdf.save()
    with pytest.raises(StatementError, match=SCANNED):
        parse_statement(out.getvalue(), None)
    with pytest.raises(StatementError, match="more than 60 pages"):
        parse_statement(make_pdf(*[SIMPLE] * 61), None)


def test_text_in_a_form_on_a_rotated_page():
    out = io.BytesIO()
    pdf = canvas.Canvas(out, pagesize=(600, 800))
    pdf.setPageRotation(90)
    pdf.beginForm("statement")
    pdf.setFont("Helvetica", 8)
    for number, line in enumerate(SIMPLE):
        for x, text in line:
            (pdf.drawRightString if x < 0 else pdf.drawString)(abs(x), 500 - number * 14, text)
    pdf.endForm()
    # Turned against the page's rotation, so the statement reads upright.
    pdf.translate(600, 0)
    pdf.rotate(90)
    pdf.doForm("statement")
    pdf.rotate(-90)  # and a watermark that reads sideways
    pdf.drawString(-400, 100, "COPY 01/12/2026 1.00")
    pdf.save()
    rows, skipped = parse_statement(out.getvalue(), None)
    assert amounts(rows) == [(2000, "expense"), (2000, "expense"), (500000, "income")]
    assert skipped == []


@pytest.mark.parametrize("data", [b"%PDF-1.4 nothing else", make_pdf(SIMPLE)[:200]])
def test_damaged_pdf(data):
    with pytest.raises(StatementError, match=UNREADABLE):
        parse_statement(data, None)


# ── Endpoints ──────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def database():
    connection.ensure_schema()


def query(sql, *args):
    with connection.get_db_connection() as conn:
        cur = conn.execute(sql, args)
        return cur.fetchall() if cur.description else []


@pytest.fixture
def users(database):
    """Two users with one bank account each."""
    made = []
    for _ in range(2):
        [(user_id,)] = query(
            "INSERT INTO users (clerk_user_id) VALUES (%s) RETURNING id", f"test_{uuid.uuid4().hex}"
        )
        [(account_id,)] = query(
            "INSERT INTO accounts (user_id, name, account_type, balance) "
            "VALUES (%s, 'Bank', 'bank', 700) RETURNING id",
            user_id,
        )
        made.append(SimpleNamespace(id=user_id, account=account_id))
    yield made
    for user in made:
        query("DELETE FROM users WHERE id = %s", user.id)


@pytest.fixture
def client(users, monkeypatch):
    monkeypatch.setattr(import_controller, "_categorize", lambda texts: ["food"] * len(texts))
    app = FastAPI()
    app.include_router(import_controller.router)
    app.dependency_overrides[get_current_user] = lambda: {"user_id": users[0].id}
    return TestClient(app, raise_server_exceptions=False)


def upload(client, data, **form):
    files = {"file": ("statement.pdf", data, "application/pdf")}
    return client.post("/api/v1/web/import/statement", files=files, data=form)


def saved(user):
    return query(
        "SELECT amount, type, source, affects_balance, occurred_at, description "
        "FROM transactions WHERE user_id = %s ORDER BY id",
        user.id,
    )


def row(**changes):
    return {
        "date": "2026-12-01", "description": "CHAI", "amount_minor": 2000,
        "type": "expense", "category": "food", "duplicate": False,
    } | changes


def commit(client, account, rows):
    return client.post("/api/v1/web/import/commit", json={"account_id": account, "rows": rows})


def test_preview_counts_duplicates_one_for_one(client, users, caplog):
    query(
        "INSERT INTO transactions (user_id, amount, type, category, source, occurred_at) "
        "VALUES (%s, 2000, 'expense', 'food', 'manual', %s)",
        users[0].id, datetime(2026, 12, 1, 0, 30, tzinfo=IST),  # 30 November in UTC
    )
    response = upload(client, make_pdf(SIMPLE, password="hunter2"), password="hunter2")
    assert response.status_code == 200, response.text
    body = response.json()
    assert [(r["description"], r["category"], r["duplicate"]) for r in body["rows"]] == [
        ("CHAI", "food", True), ("CHAI AGAIN", "food", False), ("SALARY", "income", False),
    ]
    assert body["rows"][0]["date"] == "2026-12-01"
    assert body["skipped_lines"] == []
    assert len(saved(users[0])) == 1, "preview must not save"
    assert "CHAI" not in caplog.text and "hunter2" not in caplog.text


def test_preview_leaves_out_rows_that_could_not_be_saved(client):
    future = (date.today() + timedelta(days=30)).strftime("%d/%m/%Y")
    data = make_pdf(SIMPLE + [[(30, future), (100, "LATER"), (-380, "1.00"), (-560, "5,959.00")]])
    body = upload(client, data).json()
    assert len(body["rows"]) == 3
    assert len(body["skipped_lines"]) == 1 and "LATER" in body["skipped_lines"][0]


def test_upload_is_checked_and_stays_in_memory(client, monkeypatch):
    def no_disk(self):
        raise AssertionError("upload written to disk")

    monkeypatch.setattr(SpooledTemporaryFile, "rollover", no_disk)
    cases = [
        (b"not a pdf", 400, "Upload a PDF file."),
        (b"%PDF-" + bytes(3 * 1024 * 1024), 400, "Couldn't read this PDF."),
        (b"%PDF-" + bytes(4 * 1024 * 1024), 413, "This PDF is larger than 4 MB."),
        (make_pdf(SIMPLE, password="x"), 400, LOCKED),
        (make_pdf([[(30, "Nothing to see here")]]), 400, "No transactions found in this PDF."),
    ]
    for data, status, detail in cases:
        response = upload(client, data)
        assert (response.status_code, response.json()["detail"]) == (status, detail)


def test_commit_saves_without_moving_the_balance(client, users):
    response = commit(client, users[0].account, [row(), row(type="income", category="income")])
    assert response.json() == {"imported": 2}
    first, second = saved(users[0])
    assert first[:4] == (2000, "expense", "statement", False)
    assert first[4] == datetime(2026, 12, 1, 12, tzinfo=IST)
    assert second[1] == "income"
    assert query("SELECT balance FROM accounts WHERE id = %s", users[0].account) == [(700,)]


def test_commit_refuses_another_users_account(client, users):
    response = commit(client, users[1].account, [row()])
    assert response.status_code == 404
    assert saved(users[0]) == saved(users[1]) == []


@pytest.mark.parametrize("bad", [
    {"date": (date.today() + timedelta(days=2)).isoformat()},
    {"date": "2001-01-01"},
    {"amount_minor": 0},
    {"amount_minor": 100_000_001},
    {"category": "crypto"},
    {"type": "transfer"},
])
def test_one_bad_row_saves_nothing(client, users, bad):
    response = commit(client, users[0].account, [row(), row(**bad)])
    assert response.status_code in (400, 422), response.text
    assert saved(users[0]) == []


def test_database_error_rolls_the_whole_batch_back(client, users, monkeypatch):
    # Let an overflow get past validation so that Postgres rejects the second row.
    monkeypatch.setattr(import_controller, "_problem", lambda day, amount: None)
    response = commit(client, users[0].account, [row(), row(amount_minor=2**63)])
    assert response.status_code == 500
    assert saved(users[0]) == []


def test_row_count_limits(client, users):
    for rows in ([], [row()] * 5001):
        assert commit(client, users[0].account, rows).status_code == 422
