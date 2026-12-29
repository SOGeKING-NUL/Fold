import csv
import io
from calendar import monthrange
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, time, timedelta, timezone
from types import SimpleNamespace

import jwt
import psycopg
import pytest
import requests
from cryptography.hazmat.primitives.asymmetric import rsa
from fastapi import FastAPI
from fastapi.testclient import TestClient
from psycopg.pq import TransactionStatus
from psycopg_pool import ConnectionPool

from api.controllers import (
    extraction_controller,
    import_controller,
    ledger_controller,
    web_controller,
)
from api.db import connection
from api.db.connection import ensure_schema, get_db_connection, get_read_connection
from api.middleware.clerk_auth import clerk_auth
from api.repositories import ledger_repository as repo
from api.repositories import user_repository
from api.repositories.user_repository import get_or_create_user_from_clerk
from api.services import ledger_service

IST = repo.IST
ME, OTHER = "user_me", "user_other"
WEB = "/api/v1/web"
LEDGER = "/api/v1/ledger"
PNG = b"\x89PNG\r\n\x1a\n" + bytes(16)  # enough to pass for a picture

app = FastAPI()
for module in (ledger_controller, web_controller, extraction_controller):
    app.include_router(module.router)


@pytest.fixture(scope="session", autouse=True)
def schema():
    ensure_schema()


@pytest.fixture(autouse=True)
def clean(schema):
    with get_db_connection() as conn:
        conn.execute("DELETE FROM users")  # cascades; far quicker than TRUNCATE
    user_repository.ensure_user.cache_clear()
    yield
    app.dependency_overrides.clear()


def sign_in(ref):
    user = get_or_create_user_from_clerk(ref)
    info = {"user_ref": ref, "clerk_user_id": ref, "user_id": user["id"]}
    app.dependency_overrides[web_controller.get_current_user] = lambda: info
    app.dependency_overrides[extraction_controller.get_current_user_info] = lambda: info


@pytest.fixture
def client():
    sign_in(ME)
    return TestClient(app)


def account(name="HDFC", account_type="bank", rupees=1000.0, ref=ME):
    acc = ledger_service.create_account(ref, name, account_type)
    if rupees:
        ledger_service.post_opening_balance(ref, "manual", name, rupees)
    return acc["id"]


def spend(rupees, name="HDFC", category="food", description="lunch", ref=ME):
    return ledger_service.post_expense(
        ref, "manual", description, rupees, funding_account_name=name, category=category
    )["id"]


def earn(rupees, name="HDFC"):
    return ledger_service.post_income(ME, "manual", "salary", rupees, destination_account_name=name)["id"]


def balance(account_id):
    with get_db_connection() as conn:
        return conn.execute("SELECT balance FROM accounts WHERE id = %s", (account_id,)).fetchone()[0]


def row(txn_id):
    with get_db_connection() as conn:
        return conn.execute(
            "SELECT amount, description FROM transactions WHERE id = %s", (txn_id,)
        ).fetchone()


def insert(account_id, rupees, when=None, category="food", kind="expense",
           affects=False, description="imported"):
    """A row written straight to the table, as statement import does."""
    with get_db_connection() as conn:
        return conn.execute(
            """
            INSERT INTO transactions (user_id, amount, type, category, description, account_id,
                                      source, occurred_at, affects_balance)
            SELECT user_id, %s, %s, %s, %s, id, 'statement', COALESCE(%s, NOW()), %s
            FROM accounts WHERE id = %s RETURNING id
            """,
            (rupees * 100, kind, category, description, when, affects, account_id),
        ).fetchone()[0]


def midnight(day):
    return datetime.combine(day, time(), IST)


def test_the_real_app_mounts_every_router():
    from api.main import app as real_app

    mounted = set(real_app.openapi()["paths"])
    for module in (ledger_controller, web_controller, extraction_controller, import_controller):
        paths = {route.path for route in module.router.routes}
        assert paths and paths <= mounted, module.__name__


# ── Lock ───────────────────────────────────────────────────────────────

ROUTES = [
    (method, route.path.replace("{user_ref}", OTHER))
    for route in ledger_controller.router.routes
    for method in route.methods
]


@pytest.mark.parametrize("method,path", ROUTES)
def test_every_ledger_route_needs_a_token(method, path):
    assert TestClient(app).request(method, path).status_code == 401
    assert TestClient(app).request(method, path, json={"user_ref": OTHER}).status_code == 401


def test_ledger_refuses_someone_elses_user_ref(monkeypatch):
    monkeypatch.setattr(clerk_auth, "verify_token", lambda token: {"sub": token})
    mine = TestClient(app, headers={"Authorization": f"Bearer {ME}"})
    account(ref=OTHER)

    for method, path in ROUTES:
        if OTHER in path:
            assert mine.request(method, path).status_code == 403, path
    body = {"user_ref": OTHER, "name": "x", "account_type": "bank"}
    assert mine.post(f"{LEDGER}/accounts", json=body).status_code == 403
    expense = {"user_ref": OTHER, "amount": 5, "description": "x"}
    assert mine.post(f"{LEDGER}/expense", json=expense).status_code == 403
    assert mine.get(f"{LEDGER}/accounts/{ME}?user_ref={OTHER}").status_code == 403
    # path says me, body says someone else
    set_default = f"{LEDGER}/accounts/{ME}/set-default"
    assert mine.post(set_default, json={"user_ref": OTHER, "account_name": "HDFC"}).status_code == 403

    assert mine.post(f"{LEDGER}/accounts", json={**body, "user_ref": ME}).status_code == 200
    assert mine.get(f"{LEDGER}/accounts/{ME}").status_code == 200


@pytest.mark.parametrize("path", [route.path for route in extraction_controller.router.routes])
def test_every_extract_route_needs_a_token(path, network):
    anonymous = TestClient(app)
    assert anonymous.post(path, json={"text": "x"}).status_code == 401
    assert anonymous.post(path, files={"file": ("a.png", PNG)}).status_code == 401
    assert not network.calls


# ── Tokens ─────────────────────────────────────────────────────────────

SIGNING_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
WRONG_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)


class FakeJWKS:
    def get_signing_key_from_jwt(self, token):
        return SimpleNamespace(key=SIGNING_KEY.public_key())


@pytest.mark.parametrize("expires_in,key,status", [
    (600, SIGNING_KEY, 200),
    (-30, SIGNING_KEY, 200),  # inside the 60s leeway
    (-300, SIGNING_KEY, 401),
    (None, SIGNING_KEY, 401),
    (600, WRONG_KEY, 401),
])
def test_token_expiry_and_signature(monkeypatch, expires_in, key, status):
    monkeypatch.setattr(clerk_auth, "jwks_client", FakeJWKS())
    claims = {"sub": ME}
    if expires_in is not None:
        claims["exp"] = datetime.now(timezone.utc) + timedelta(seconds=expires_in)
    token = jwt.encode(claims, key, algorithm="RS256")
    res = TestClient(app).get(f"{WEB}/auth/me", headers={"Authorization": f"Bearer {token}"})
    assert res.status_code == status


def test_first_requests_arriving_together_make_one_user():
    with ThreadPoolExecutor(8) as pool:
        users = list(pool.map(lambda _: get_or_create_user_from_clerk("new", email="a@b.c"), range(16)))
    assert len({u["id"] for u in users}) == 1
    assert get_or_create_user_from_clerk("new")["email"] == "a@b.c"


def test_user_is_upserted_once_for_repeated_requests(monkeypatch):
    monkeypatch.setattr(clerk_auth, "verify_token", lambda token: {"sub": token})
    upserted = []

    def upsert(clerk_user_id, *fields):
        upserted.append(clerk_user_id)
        return get_or_create_user_from_clerk(clerk_user_id, *fields)

    monkeypatch.setattr(user_repository, "get_or_create_user_from_clerk", upsert)
    mine = TestClient(app, headers={"Authorization": f"Bearer {ME}"})
    for path in (f"{LEDGER}/accounts/{ME}", f"{LEDGER}/payment-profiles/{ME}", f"{WEB}/auth/me"):
        assert mine.get(path).status_code == 200
    assert upserted == [ME]


# ── Connection pool ────────────────────────────────────────────────────

def test_dead_pooled_connections_are_replaced(monkeypatch):
    monkeypatch.setattr(connection, "_IDLE_CHECK_SECONDS", -1)
    with get_db_connection() as conn:
        dead = conn.info.backend_pid
    with psycopg.connect(connection._get_cached_settings().database_url, autocommit=True) as admin:
        admin.execute(
            "SELECT pg_terminate_backend(pid, 5000) FROM pg_stat_activity "
            "WHERE datname = current_database() AND pid <> pg_backend_pid()"
        )
    with get_read_connection() as conn:
        assert conn.execute("SELECT pg_backend_pid()").fetchone()[0] != dead


def test_write_after_read_on_the_same_connection_still_rolls_back(monkeypatch):
    url = connection._get_cached_settings().database_url
    with ConnectionPool(url, min_size=1, max_size=1, configure=connection._mark_used, open=True) as one:
        monkeypatch.setattr(connection, "_pool", one)
        with get_read_connection() as first:
            first.execute("SELECT 1")
            assert first.info.transaction_status == TransactionStatus.IDLE  # no BEGIN
        with pytest.raises(psycopg.errors.DivisionByZero):
            with get_read_connection() as conn:
                conn.execute("SELECT 1/0")
        with pytest.raises(RuntimeError):
            with get_db_connection() as conn:
                assert conn is first and not conn.autocommit
                conn.execute("INSERT INTO users (clerk_user_id) VALUES ('ghost')")
                raise RuntimeError
        with get_db_connection() as conn:
            assert conn.execute("SELECT COUNT(*) FROM users").fetchone()[0] == 0


def test_a_failed_batch_of_reads_leaves_the_connection_usable(monkeypatch):
    url = connection._get_cached_settings().database_url
    with ConnectionPool(url, min_size=1, max_size=1, configure=connection._mark_used, open=True) as one:
        monkeypatch.setattr(connection, "_pool", one)
        with pytest.raises(psycopg.errors.DivisionByZero):
            repo.fetch_together(("SELECT 1/0", ()), ("SELECT 2", ()))
        assert repo.fetch_together(("SELECT 1 AS a", ()), ("SELECT 2 AS b", ())) == [[{"a": 1}], [{"b": 2}]]


# ── Accounts ───────────────────────────────────────────────────────────

ACCOUNTS = f"{LEDGER}/accounts"
MINE = f"{ACCOUNTS}/{ME}"


def new_account(client, name="HDFC", account_type="bank", **extra):
    body = {"user_ref": ME, "name": name, "account_type": account_type, **extra}
    return client.post(ACCOUNTS, json=body)


def edit(client, account_name, **new_data):
    current = fetch_account(client, account_name)
    data = {key: current[key] for key in (
        "name", "account_type", "institution_name", "account_number_last4", "balance")}
    return client.put(MINE, json={"account_name": account_name, "new_data": {**data, **new_data}})


def fetch_account(client, name):
    return next((a for a in client.get(MINE).json()["accounts"] if a["name"] == name), None)


def history(client, query=""):
    return client.get(f"{WEB}/transactions?{query}").json()["transactions"]


def test_create_account_with_opening_balance(client):
    res = new_account(client, opening_balance=1500.5, account_number_last4="1234")
    assert res.status_code == 200 and res.json()["result"]["balance"] == 150050
    assert fetch_account(client, "HDFC")["balance"] == 150050
    assert [(t["type"], t["amount"]) for t in history(client)] == [("opening_balance", 150050)]

    # the same name again changes nothing
    res = new_account(client, account_type="credit", opening_balance=99)
    assert (res.status_code, res.json()["detail"]) == (400, "You already have an account called HDFC.")
    assert fetch_account(client, "HDFC")["account_type"] == "bank"
    assert fetch_account(client, "HDFC")["balance"] == 150050 and len(history(client)) == 1

    assert new_account(client, "Card", "credit", opening_balance=-200).status_code == 200
    assert fetch_account(client, "Card")["balance"] == -20000
    res = new_account(client, "Wallet", "cash", opening_balance=-1)
    assert res.status_code == 400 and "credit" in res.json()["detail"]
    # over the limit: neither the account nor the row is saved
    assert new_account(client, "Big", opening_balance=1e12).status_code == 400
    assert new_account(client, "Big", opening_balance="nan").status_code == 400
    assert fetch_account(client, "Wallet") is None and fetch_account(client, "Big") is None
    assert len(history(client)) == 2


@pytest.mark.parametrize("extra", [
    {"name": " "}, {"name": "x" * 61}, {"institution_name": "x" * 61},
    {"account_number_last4": "12"}, {"account_number_last4": "12a4"},
])
def test_account_fields_are_validated(client, extra):
    body = {"user_ref": ME, "name": "HDFC", "account_type": "bank", **extra}
    assert client.post(ACCOUNTS, json=body).status_code == 422


def test_edit_records_the_balance_difference(client):
    new_account(client, opening_balance=100)
    new_account(client, "SBI")
    client.post(f"{MINE}/set-default", json={"account_name": "HDFC"})

    res = edit(client, "HDFC", name="HDFC Salary", balance=2500, account_number_last4="")
    assert res.status_code == 200
    account_row = res.json()["result"]
    assert (account_row["name"], account_row["balance"], account_row["is_default"]) == ("HDFC Salary", 2500, True)
    fix = history(client, "q=correction")[0]
    assert (fix["type"], fix["category"], fix["description"], fix["amount"], fix["account_name"]) == (
        "opening_balance", "opening_balance", "Balance correction", -7500, "HDFC Salary")

    before = len(history(client))
    assert edit(client, "HDFC Salary", institution_name="HDFC").status_code == 200
    assert len(history(client)) == before  # same balance, no row

    for change in ({"name": "SBI", "balance": 9}, {"balance": -1}):
        res = edit(client, "HDFC Salary", **change)
        assert res.status_code == 400, change
    assert res.json()["detail"] == "A bank account can't have a balance below zero."
    assert fetch_account(client, "HDFC Salary")["balance"] == 2500 and len(history(client)) == before

    missing = {"account_name": "Nope", "new_data": {"name": "Nope", "account_type": "bank", "balance": 0}}
    assert client.put(MINE, json=missing).status_code == 404


def test_edit_can_change_type_across_zero(client):
    new_account(client, "Card", "credit", opening_balance=-50)
    client.post(f"{MINE}/set-default", json={"account_name": "Card"})
    res = edit(client, "Card", account_type="bank", balance=1000)
    assert res.status_code == 200
    assert (res.json()["result"]["balance"], res.json()["result"]["is_default"]) == (1000, False)
    res = edit(client, "Card", account_type="credit", balance=-700)
    assert res.status_code == 200 and res.json()["result"]["balance"] == -700
    res = edit(client, "Card", account_type="cash", balance=-700)
    assert res.status_code == 400
    assert fetch_account(client, "Card")["account_type"] == "credit"


def test_delete_account_keeps_its_history_usable(client):
    bank = account()
    wallet = account("Wallet", "cash", rupees=0)
    ledger_service.upsert_payment_profile(ME, "gpay", "main", "HDFC")
    expense = spend(100)
    transfer = ledger_service.post_transfer(ME, "manual", "atm", 200, "HDFC", "Wallet")["id"]

    assert client.delete(f"{MINE}?account_name=Nope").status_code == 404
    assert client.delete(f"{MINE}?account_name=HDFC").status_code == 200
    assert fetch_account(client, "HDFC") is None
    assert client.get(f"{LEDGER}/payment-profiles/{ME}").json()["profiles"] == []
    assert len(history(client)) == 3  # opening balance, expense, transfer
    assert all(t["account_name"] is None for t in history(client))
    assert client.get(f"{WEB}/transactions/export.csv").status_code == 200

    assert client.patch(f"{WEB}/transactions/{expense}", json={"amount_minor": 5}).status_code == 200
    assert client.delete(f"{WEB}/transactions/{expense}").status_code == 200
    # the side of a transfer that still exists is reversed
    assert client.delete(f"{WEB}/transactions/{transfer}").status_code == 200
    assert balance(wallet) == 0


def test_add_funds_is_history_but_not_income(client):
    bank = account(rupees=0)
    res = client.post(f"{MINE}/add-funds", json={"account_name": "HDFC", "amount_cents": 12345})
    assert res.status_code == 200
    assert (res.json()["result"]["type"], res.json()["result"]["description"]) == (
        "opening_balance", "Added funds")
    assert balance(bank) == 12345
    data = client.get(f"{WEB}/dashboard").json()
    assert data["summary"]["income_minor"] == 0 and data["daily_trend"][-1]["income_minor"] == 0

    for amount, status in ((0, 422), (-5, 422), (100_000_001 * 100, 400)):
        body = {"account_name": "HDFC", "amount_cents": amount}
        assert client.post(f"{MINE}/add-funds", json=body).status_code == status, amount
    body = {"account_name": "Nope", "amount_cents": 1}
    assert client.post(f"{MINE}/add-funds", json=body).status_code == 404
    assert balance(bank) == 12345


def test_signed_opening_rows_delete_export_and_report(client):
    new_account(client, opening_balance=100)
    edit(client, "HDFC", balance=2000)  # a row of -8000
    fix = history(client, "q=correction")[0]

    export = client.get(f"{WEB}/transactions/export.csv?q=correction").content.decode("utf-8-sig")
    assert list(csv.reader(io.StringIO(export)))[1][-1] == "-80.00"
    data = client.get(f"{WEB}/dashboard").json()
    assert data["summary"] == {
        "income_minor": 0, "expense_minor": 0, "investment_minor": 0, "net_cashflow_minor": 0}
    assert data["top_expenses"] == []

    assert client.delete(f"{WEB}/transactions/{fix['id']}").status_code == 200
    assert fetch_account(client, "HDFC")["balance"] == 10000


def test_set_default_takes_a_json_body(client):
    account()
    url = f"{MINE}/set-default"
    assert client.post(url, json={"account_name": "HDFC"}).status_code == 200
    assert client.post(url, json={}).status_code == 422
    assert client.post(f"{url}?account_name=HDFC").status_code == 422


@pytest.mark.parametrize("saved,detected", [("amazon_pay", "amazonpay"), ("amazonpay", "Amazon_Pay")])
def test_upi_link_matches_whatever_the_underscores(client, saved, detected):
    account()
    wallet = account("Wallet", "cash")
    ledger_service.upsert_payment_profile(ME, saved, "main", "Wallet")
    ledger_service.post_expense(ME, "manual", "x", 10, payment_provider=detected)
    assert balance(wallet) == 99000


@pytest.mark.parametrize("hint,accounts,expected", [
    ("HDFC Bank", ["HDFC"], "HDFC"),
    ("HDFC Bank", ["HDFC Savings"], "HDFC Savings"),
    ("hdfc", [("Salary", "HDFC Bank Ltd")], "Salary"),
    ("SBI", ["State Bank of India"], "State Bank of India"),
    ("State Bank of India", [("Main", "SBI")], "Main"),
    ("Bank of India", ["State Bank of India"], None),
    ("Union Bank of India", ["Bank of India", "Union Bank"], "Union Bank"),
    ("Axis Bank", ["Yes Bank"], None),
    ("fi", ["Office", "Profit"], None),
    ("SBI", ["SBIN wallet"], None),
    ("Bank account", ["HDFC Bank"], None),
    ("HDFC", ["HDFC Millennia", "HDFC"], "HDFC"),
    # the first account made is the user's default
    ("HDFC Bank", ["HDFC Savings", "HDFC"], "HDFC Savings"),
    ("HDFC Bank", ["Axis", "HDFC Savings", "HDFC"], None),
])
def test_bank_hint_matches_whole_words_and_does_not_guess(hint, accounts, expected):
    for entry in accounts:
        name, institution = entry if isinstance(entry, tuple) else (entry, None)
        ledger_service.create_account(ME, name, "bank", institution)
    context = repo.get_funding_context(ME)
    found = ledger_service._find_account_by_hint(context["accounts"], hint, context["default_account_id"])
    assert (found and found["name"]) == expected


def test_bank_hint_books_the_expense_or_falls_through():
    axis, savings = account("Axis"), account("HDFC Savings")
    ledger_service.post_expense(ME, "manual", "x", 10, bank_hint="HDFC Bank")
    assert (balance(axis), balance(savings)) == (100000, 99000)
    ledger_service.post_expense(ME, "manual", "x", 10, bank_hint="Yes Bank")  # to the default
    assert (balance(axis), balance(savings)) == (99000, 99000)


def test_posting_honours_occurred_at(client):
    account()
    account("Wallet", "cash", rupees=0)
    base = {"user_ref": ME, "amount": 5, "description": "x"}
    posts = {
        "expense": base,
        "income": base,
        "transfer": {**base, "from_account_name": "HDFC", "to_account_name": "Wallet"},
        "opening-balance": {"user_ref": ME, "amount": 5, "account_name": "HDFC"},
    }
    for path, body in posts.items():
        res = client.post(f"{LEDGER}/{path}", json={**body, "occurred_at": "2026-03-04T05:06:00"})
        assert res.status_code == 200, path
        saved = datetime.fromisoformat(res.json()["result"]["occurred_at"])
        assert saved == datetime(2026, 3, 4, 5, 6, tzinfo=IST), path
        for bad in ("yesterday", "0001-01-01"):
            res = client.post(f"{LEDGER}/{path}", json={**body, "occurred_at": bad})
            assert res.status_code == 400, (path, bad)
    assert len(history(client, "from=2026-03-04&to=2026-03-04")) == 4
    txn = history(client)[0]["id"]
    patch = client.patch(f"{WEB}/transactions/{txn}", json={"occurred_at": "0001-01-01T00:00:00"})
    assert patch.status_code == 400


@pytest.mark.parametrize("kind", ["text", "audio", "image"])
def test_extraction_reports_low_balance_as_400(client, kind):
    account(rupees=1)
    url = f"{WEB}/extract/{kind}"
    if kind == "text":
        res = client.post(url, json={"text": "lunch 100"})
    else:
        res = client.post(url, files={"file": ("a.png", PNG)})
    assert res.status_code == 400
    assert res.json()["detail"].startswith("Insufficient balance in HDFC")


def test_ledger_reports_take_the_clerk_id(client):
    account()
    spend(100)
    for path in ("reports/weekly", "reports/monthly"):
        report = client.get(f"{LEDGER}/{path}/{ME}").json()["report"]
        assert report["expense_minor"] == 10000, path
    report = client.get(f"{LEDGER}/reports/breakdown/{ME}?group_by=category").json()["report"]
    assert report["rows"] == [{"key": "food", "amount_minor": 10000}]


# ── Edit and delete ────────────────────────────────────────────────────

def test_delete_reverses_each_type(client):
    bank = account()
    cash = account("Wallet", "cash", rupees=50)
    expense, income = spend(100), earn(300)
    transfer = ledger_service.post_transfer(ME, "manual", "atm", 200, "HDFC", "Wallet")["id"]
    assert (balance(bank), balance(cash)) == (100000, 25000)

    for txn, expected in ((transfer, (120000, 5000)), (income, (90000, 5000)), (expense, (100000, 5000))):
        assert client.delete(f"{WEB}/transactions/{txn}").json() == {"status": "deleted", "id": txn}
        assert (balance(bank), balance(cash)) == expected
        assert row(txn) is None

    opening = client.get(f"{WEB}/transactions?type=opening_balance&q=Wallet").json()["transactions"]
    assert client.delete(f"{WEB}/transactions/{opening[0]['id']}").status_code == 200
    assert balance(cash) == 0
    assert client.delete(f"{WEB}/transactions/{opening[0]['id']}").status_code == 404


def test_patch_applies_only_the_difference(client):
    bank = account()
    expense, income = spend(100), earn(100)

    res = client.patch(f"{WEB}/transactions/{expense}", json={
        "amount_minor": 25000, "category": "travel", "description": "cab",
        "occurred_at": "2026-01-02T03:04:00+05:30",
    })
    assert res.status_code == 200
    txn = res.json()["transaction"]
    assert (txn["amount"], txn["category"], txn["description"]) == (25000, "travel", "cab")
    assert datetime.fromisoformat(txn["occurred_at"]) == datetime(2026, 1, 2, 3, 4, tzinfo=IST)
    assert (txn["account_name"], txn["affects_balance"]) == ("HDFC", True)
    assert balance(bank) == 85000

    assert client.patch(f"{WEB}/transactions/{income}", json={"amount_minor": 4000}).status_code == 200
    assert balance(bank) == 79000


def test_insufficient_balance_changes_nothing(client):
    bank = account(rupees=0)
    income = earn(500)
    expense = spend(400)

    for res in (
        client.patch(f"{WEB}/transactions/{expense}", json={"amount_minor": 50100, "description": "new"}),
        client.patch(f"{WEB}/transactions/{income}", json={"amount_minor": 30000}),
        client.delete(f"{WEB}/transactions/{income}"),
    ):
        assert res.status_code == 400
        assert "Insufficient balance in HDFC" in res.json()["detail"]
    assert balance(bank) == 10000
    assert row(expense) == (40000, "lunch")
    assert row(income) == (50000, "salary")


def test_transfer_reversal_is_all_or_nothing(client):
    bank = account()
    wallet = account("Wallet", "cash", rupees=0)
    transfer = ledger_service.post_transfer(ME, "manual", "atm", 200, "HDFC", "Wallet")["id"]
    spend(150, name="Wallet")
    assert client.delete(f"{WEB}/transactions/{transfer}").status_code == 400
    assert (balance(bank), balance(wallet)) == (80000, 5000)


def test_credit_account_may_go_negative(client):
    card = account("Card", "credit", rupees=0)
    expense = spend(100, name="Card")
    assert client.patch(f"{WEB}/transactions/{expense}", json={"amount_minor": 90000}).status_code == 200
    assert balance(card) == -90000


def test_imported_rows_never_move_a_balance(client):
    bank = account()
    txn = insert(bank, 5000)
    res = client.patch(f"{WEB}/transactions/{txn}", json={"amount_minor": 900000})
    assert res.status_code == 200 and res.json()["transaction"]["affects_balance"] is False
    assert balance(bank) == 100000
    assert client.delete(f"{WEB}/transactions/{txn}").status_code == 200
    assert balance(bank) == 100000


def test_patch_rules(client):
    account()
    account("Wallet", "cash", rupees=0)
    expense = spend(100)
    transfer = ledger_service.post_transfer(ME, "manual", "atm", 10, "HDFC", "Wallet")["id"]

    for body in ({"category": "misc"}, {"amount_minor": 0}, {"amount_minor": -5},
                 {"amount_minor": 100_000_001 * 100}):
        assert client.patch(f"{WEB}/transactions/{expense}", json=body).status_code == 400, body
    for body in ({"amount_minor": 500}, {"category": "food"}):
        assert client.patch(f"{WEB}/transactions/{transfer}", json=body).status_code == 400, body
    ok = {"description": "cash out", "occurred_at": "2026-02-01T10:00:00"}
    res = client.patch(f"{WEB}/transactions/{transfer}", json=ok)
    assert res.status_code == 200
    # a time without an offset is read as IST
    moment = datetime.fromisoformat(res.json()["transaction"]["occurred_at"])
    assert moment == datetime(2026, 2, 1, 10, tzinfo=IST)


def test_another_users_transaction_is_404(client):
    bank = account()
    expense = spend(100)
    sign_in(OTHER)
    assert client.patch(f"{WEB}/transactions/{expense}", json={"amount_minor": 1}).status_code == 404
    assert client.delete(f"{WEB}/transactions/{expense}").status_code == 404
    assert client.get(f"{WEB}/transactions").json()["total"] == 0
    assert balance(bank) == 90000


def test_concurrent_writes_cannot_double_refund_or_overdraw():
    bank = account()
    expense = spend(100)
    with ThreadPoolExecutor(8) as pool:
        deleted = list(pool.map(lambda _: repo.delete_transaction(ME, expense), range(8)))
    assert deleted.count(True) == 1 and balance(bank) == 100000

    def try_spend(_):
        try:
            spend(300)
            return True
        except ValueError:
            return False

    with ThreadPoolExecutor(8) as pool:
        saved = list(pool.map(try_spend, range(8)))
    assert saved.count(True) == 3 and balance(bank) == 10000


# ── List and export ────────────────────────────────────────────────────

def test_filters_total_and_export_agree(client):
    bank = account()
    today = repo.today_ist()
    insert(bank, 1, description="100% juice", category="food")
    insert(bank, 2, description="100 rupee juice", category="food")
    insert(bank, 3, description="Metro_card", category="travel")
    insert(bank, 4, description="old Juice", when=midnight(today) - timedelta(days=40))
    insert(bank, 5, description="refund juice", kind="income")

    cases = {
        "": 6,  # includes the opening balance
        "q=JUICE": 4,
        "q=100%25": 1,
        "q=o_c": 1,
        "category=food": 4,
        "type=expense": 4,
        f"q=juice&type=expense&from={today}": 2,
        f"to={today - timedelta(days=1)}": 1,
        f"from={today}&to={today}": 5,
    }
    for query, expected in cases.items():
        page = client.get(f"{WEB}/transactions?{query}&limit=1").json()
        assert (page["total"], len(page["transactions"])) == (expected, 1), query
        assert (page["limit"], page["offset"]) == (1, 0)
        export = client.get(f"{WEB}/transactions/export.csv?{query}").content.decode("utf-8-sig")
        assert len(list(csv.reader(io.StringIO(export)))) == expected + 1, query
    assert client.get(f"{WEB}/transactions?offset=6").json()["transactions"] == []
    assert client.get(f"{WEB}/transactions?from=yesterday").status_code == 422


def test_csv_escaping_and_format(client):
    bank = account(rupees=0)
    nasty = ["=1+1", "+91", "-2", "@cmd", "\tx", "\rx"]
    for i, text in enumerate(nasty):
        insert(bank, 1, description=text, when=datetime(2026, 1, 1, 10, i, tzinfo=IST))
    # 00:05 IST is still the previous day in UTC
    insert(bank, 1234, description='चाय, "गरम" ₹', when=datetime(2026, 1, 1, 0, 5, tzinfo=IST))

    res = client.get(f"{WEB}/transactions/export.csv")
    assert res.headers["content-type"].startswith("text/csv")
    assert "attachment" in res.headers["content-disposition"]
    assert res.content.startswith(b"\xef\xbb\xbf")
    rows = list(csv.reader(io.StringIO(res.content.decode("utf-8-sig"), newline="")))
    assert rows[0] == ["Date", "Time", "Type", "Category", "Description", "Account", "Paid with", "Amount"]
    assert [r[4] for r in rows[1:7]] == [f"'{t}" for t in reversed(nasty)]
    assert rows[7] == ["2026-01-01", "00:05", "expense", "food", 'चाय, "गरम" ₹', "HDFC", "", "1234.00"]


# ── Budgets and dashboard ──────────────────────────────────────────────

def test_budget_status_edges(client):
    bank = account()
    assert client.put(f"{WEB}/budgets/food", json={"limit_minor": 10000}).json()["budget"] == {
        "category": "food", "limit_minor": 10000, "spent_minor": 0, "status": "ok"}

    def status_at(paise):
        with get_db_connection() as conn:
            conn.execute("UPDATE transactions SET amount = %s WHERE id = %s", (paise, txn))
        return client.get(f"{WEB}/budgets").json()["budgets"][0]["status"]

    txn = insert(bank, 1)  # imported rows count as spending
    assert [status_at(p) for p in (7999, 8000, 10000, 10001)] == ["ok", "near", "near", "over"]

    assert client.put(f"{WEB}/budgets/food", json={"limit_minor": 50000}).json()["budget"]["status"] == "ok"
    assert client.put(f"{WEB}/budgets/misc", json={"limit_minor": 1}).status_code == 400
    assert client.put(f"{WEB}/budgets/food", json={"limit_minor": 0}).status_code == 422
    sign_in(OTHER)
    assert client.get(f"{WEB}/budgets").json() == {"budgets": []}
    assert client.delete(f"{WEB}/budgets/food").status_code == 404
    sign_in(ME)
    assert client.delete(f"{WEB}/budgets/food").json() == {"status": "deleted"}
    assert client.get(f"{WEB}/budgets").json() == {"budgets": []}


def test_month_starts_at_midnight_ist(client):
    bank = account(rupees=0)
    first = repo.today_ist().replace(day=1)
    insert(bank, 70, when=midnight(first))  # still last month in UTC
    insert(bank, 30, when=midnight(first) - timedelta(seconds=1))
    client.put(f"{WEB}/budgets/food", json={"limit_minor": 100000})

    assert client.get(f"{WEB}/budgets").json()["budgets"][0]["spent_minor"] == 7000
    data = client.get(f"{WEB}/dashboard?period=monthly").json()
    assert data["summary"]["expense_minor"] == 7000
    assert data["daily_trend"][0] == {"day": str(first), "expense_minor": 7000, "income_minor": 0}
    last_month = data["previous_daily_trend"]
    assert len(last_month) == monthrange(*(first - timedelta(days=1)).timetuple()[:2])[1]
    assert last_month[-1] == {"day": str(first - timedelta(days=1)), "expense_minor": 3000, "income_minor": 0}


def test_dashboard_shape_and_windows(client):
    bank = account(rupees=10000)
    today = repo.today_ist()
    for rupees in (10, 20, 30, 40, 50, 60):
        spend(rupees)
    spend(500, category="investment")
    earn(1000)
    insert(bank, 80, when=midnight(today - timedelta(days=7)))  # previous week
    insert(bank, 5, when=midnight(today - timedelta(days=6)))  # first day of this week
    insert(bank, 9999, when=midnight(today + timedelta(days=1)))  # future: in no window

    data = client.get(f"{WEB}/dashboard?period=weekly").json()
    assert set(data) == {
        "period", "period_label", "window_days", "summary", "previous_summary", "by_category",
        "by_payment_method", "by_account", "accounts", "daily_trend", "previous_daily_trend",
        "top_expenses", "budgets", "recent_transactions"}
    assert data["window_days"] == len(data["daily_trend"]) == len(data["previous_daily_trend"]) == 7
    assert data["daily_trend"][-1]["day"] == str(today)
    assert data["summary"] == {"income_minor": 100000, "expense_minor": 71500,
                               "investment_minor": 50000, "net_cashflow_minor": 28500}
    assert data["previous_summary"]["expense_minor"] == 8000
    assert data["by_category"] == [
        {"key": "investment", "amount_minor": 50000, "previous_minor": 0},
        {"key": "food", "amount_minor": 21500, "previous_minor": 8000}]
    assert data["by_account"] == [{"key": "HDFC", "amount_minor": 71500}]
    assert data["by_payment_method"] == [{"key": "bank", "amount_minor": 71500}]
    assert [t["amount"] for t in data["top_expenses"]] == [50000, 6000, 5000, 4000, 3000]

    quarter = client.get(f"{WEB}/dashboard?period=quarterly").json()
    assert quarter["window_days"] == len(quarter["daily_trend"]) == 90
    assert len(quarter["previous_daily_trend"]) == 90
    month = client.get(f"{WEB}/dashboard").json()
    assert month["window_days"] == len(month["daily_trend"]) == today.day


@pytest.mark.parametrize("missing", [
    ["ALTER TABLE transactions DROP COLUMN affects_balance"],
    ["DROP TABLE budgets"],
    ["ALTER TABLE transactions DROP COLUMN affects_balance", "DROP TABLE budgets"],
])
def test_schema_upgrade_is_additive_and_repeatable(client, missing):
    bank = account()
    txn = spend(100)
    with get_db_connection() as conn:
        for statement in missing:
            conn.execute(statement)
    ensure_schema()
    ensure_schema()
    assert client.get(f"{WEB}/transactions?type=expense").json()["transactions"][0]["affects_balance"] is True
    assert client.delete(f"{WEB}/transactions/{txn}").status_code == 200
    assert balance(bank) == 100000


def test_schema_is_built_on_an_empty_database_and_then_left_alone(monkeypatch):
    url = connection._get_cached_settings().database_url
    empty = psycopg.conninfo.make_conninfo(url, dbname="fold_empty_schema")
    drop = "DROP DATABASE IF EXISTS fold_empty_schema WITH (FORCE)"
    with psycopg.connect(url, autocommit=True) as admin:
        admin.execute(drop)
        admin.execute("CREATE DATABASE fold_empty_schema")
        try:
            with ConnectionPool(empty, min_size=1, max_size=1, configure=connection._mark_used, open=True) as one:
                monkeypatch.setattr(connection, "_pool", one)
                ensure_schema()
                with get_db_connection() as conn:
                    assert conn.execute("SELECT COUNT(*) FROM budgets").fetchone()[0] == 0
                    conn.execute("DROP INDEX idx_users_email")
                ensure_schema()  # up to date, so no DDL runs and the index stays gone
                with get_read_connection() as conn:
                    assert conn.execute("SELECT to_regclass('idx_users_email')").fetchone()[0] is None
        finally:
            admin.execute(drop)


@pytest.mark.parametrize("kind", ["text", "audio", "image"])
def test_extraction_returns_id_and_budget_alert(client, kind):
    account()

    def extract():
        url = f"{WEB}/extract/{kind}"
        if kind == "text":
            return client.post(url, json={"text": "lunch 100"}).json()
        return client.post(url, files={"file": ("a.png", PNG)}).json()

    first = extract()
    assert first["ledger_result"]["id"] and first["budget_alert"] is None
    client.put(f"{WEB}/budgets/food", json={"limit_minor": 20000})
    assert extract()["budget_alert"] == {
        "category": "food", "limit_minor": 20000, "spent_minor": 20000, "status": "near"}


# ── Photos and voice ───────────────────────────────────────────────────

IMAGE = f"{WEB}/extract/image"
AUDIO = f"{WEB}/extract/audio"


def upload(client, url, data=PNG, name="a.png"):
    return client.post(url, files={"file": (name, data)})


def test_photo_is_read_saved_and_categorised(client, network, extractor, monkeypatch):
    wallet = account()
    network.seen = {"amount": 450, "payment_method": None, "payment_provider": "Google Pay",
                    "description": "Paid to Sharma Cafe", "lines": ["Paid to Sharma Cafe", "450"]}
    res = upload(client, IMAGE)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["ledger_result"]["id"] and body["source"] == "image"
    assert body["extracted_data"] == {
        "amount": 450.0, "category": "food", "payment_method": "upi", "payment_provider": "gpay",
        "bank_account": None, "ocr_text": "Paid to Sharma Cafe 450",
        "raw_text": "Paid to Sharma Cafe 450"}
    assert balance(wallet) == 55000
    assert extractor.seen == [
        "Paid to Sharma Cafe ; amount rs 450.0 ; provider gpay\nPaid to Sharma Cafe 450"]

    (url, sent), = network.calls
    assert url.startswith("https://api.groq.com/")
    assert sent["json"]["model"] == "qwen/qwen3.8-27b"
    assert sent["json"]["response_format"] == {"type": "json_object"}
    image_url = sent["json"]["messages"][1]["content"][1]["image_url"]["url"]
    assert image_url.startswith("data:image/png;base64,")

    monkeypatch.setenv("GROQ_VISION_MODEL", "other/model")
    upload(client, IMAGE)
    assert network.calls[-1][1]["json"]["model"] == "other/model"
    assert "reasoning_effort" not in network.calls[-1][1]["json"]


@pytest.mark.parametrize("amount", [None, 0, -5, 9876543210, 412345678901, "lots"])
def test_photo_without_a_usable_amount_saves_nothing(client, network, amount):
    wallet = account()
    network.seen = {"amount": amount, "lines": ["call 9876543210"]}
    body = upload(client, IMAGE).json()
    assert body["ledger_result"] == {"status": "skipped", "reason": "no_amount"}
    assert balance(wallet) == 100000


@pytest.mark.parametrize("data", [b"%PDF-1.7 not a photo", b"GIF89a....", b"RIFF0000WAVE"])
def test_only_pictures_are_sent_for_reading(client, network, data):
    res = upload(client, IMAGE, data, "receipt.jpg")
    assert res.status_code == 415 and "JPG, PNG or WEBP" in res.json()["detail"]
    assert not network.calls


@pytest.mark.parametrize("url", [IMAGE, AUDIO])
def test_upload_size_limit(client, network, url):
    account()
    cap = extraction_controller.MAX_UPLOAD_BYTES
    res = upload(client, url, PNG + bytes(cap - len(PNG) + 1))
    assert res.status_code == 413 and "4 MB" in res.json()["detail"]
    assert not network.calls
    assert upload(client, url, PNG + bytes(cap - len(PNG))).status_code == 200
    assert upload(client, url, b"").status_code == 400


@pytest.mark.parametrize("url", [IMAGE, AUDIO])
@pytest.mark.parametrize("fail,status", [
    ((429, {"error": {"message": "secret-detail"}}), 429),
    ((401, {"error": {"message": "secret-detail"}}), 502),
    ((500, b"secret-detail"), 502),
    ((200, b"secret-detail"), 502),
    ((200, {"unexpected": "secret-detail"}), 502),
    (requests.Timeout("secret-detail"), 504),
    (requests.ConnectionError("secret-detail"), 502),
])
def test_provider_failure_saves_nothing_and_leaks_nothing(client, network, url, fail, status):
    wallet = account()
    network.fail = fail
    res = upload(client, url)
    assert res.status_code == status, res.text
    assert "Nothing was saved" in res.json()["detail"] and "secret" not in res.text
    assert balance(wallet) == 100000
    assert client.get(f"{WEB}/transactions?type=expense").json()["total"] == 0


@pytest.mark.parametrize("url", [IMAGE, AUDIO])
def test_without_a_key_the_upload_is_refused(client, network, monkeypatch, url):
    monkeypatch.delenv("GROQ_API_KEY")
    assert upload(client, url).status_code == 503
    assert not network.calls


@pytest.mark.parametrize("name,kind", [("my name.webm", "audio/webm"), ("note.mp4", "audio/mp4")])
def test_voice_goes_to_groq_without_a_sarvam_key(client, network, name, kind):
    account()
    res = client.post(AUDIO, files={"file": (name, b"sound", f"{kind};codecs=x")})
    assert res.status_code == 200, res.text
    assert res.json()["extracted_data"]["transcript"] == "lunch 100"
    (url, sent), = network.calls
    assert url == "https://api.groq.com/openai/v1/audio/transcriptions"
    assert sent["files"]["file"] == ("audio." + kind.split("/")[1], b"sound", kind)
    assert sent["data"] == {"model": "whisper-large-v3-turbo", "language": "en", "temperature": "0"}


def test_voice_goes_to_sarvam_when_its_key_is_set(client, network, monkeypatch):
    monkeypatch.setenv("SARVAM_API_KEY", "sarvam-test")
    monkeypatch.delenv("GROQ_API_KEY")
    account()
    res = client.post(AUDIO, files={"file": ("a.mp4", b"sound", "audio/mp4")})
    assert res.status_code == 200, res.text
    (url, sent), = network.calls
    assert url == "https://api.sarvam.ai/speech-to-text"
    assert sent["headers"] == {"api-subscription-key": "sarvam-test"}
    assert sent["files"]["file"] == ("audio.mp4", b"sound", "audio/mp4")
    assert sent["data"]["mode"] == "translit"


@pytest.mark.parametrize("heard", ["", "  ", " ."])
def test_silence_is_not_an_expense(client, network, heard):
    wallet = account()
    network.heard = heard
    assert upload(client, AUDIO).status_code == 422
    assert balance(wallet) == 100000


def test_unexpected_errors_are_generic(client, extractor, monkeypatch, caplog):
    def broken(text):
        raise RuntimeError(text)  # as an error quoting its input would

    monkeypatch.setattr(extractor, "extract", broken)
    res = client.post(f"{WEB}/extract/text", json={"text": "chai 20"})
    assert res.status_code == 500
    assert res.json()["detail"] == "Something went wrong. Please try again."
    assert "chai" not in caplog.text


def test_saving_an_expense_logs_nothing_about_it(client, caplog):
    account("Secret Bank")
    caplog.set_level("DEBUG")
    res = client.post(f"{WEB}/extract/text", json={"text": "private lunch 100"})
    assert res.json()["ledger_result"]["id"]
    for private in ("private lunch", "Secret Bank", ME):
        assert all(private not in r.getMessage() for r in caplog.records
                   if r.name.startswith(("api.", "stt.", "nlp."))), private


def test_concurrent_expense_requests_cannot_overdraw(client):
    wallet = account(rupees=300)
    with TestClient(app) as shared, ThreadPoolExecutor(8) as pool:
        codes = list(pool.map(
            lambda _: shared.post(f"{WEB}/extract/text", json={"text": "lunch 100"}).status_code,
            range(8)))
    assert sorted(codes) == [200] * 3 + [400] * 5
    assert balance(wallet) == 0
