import csv
import io
import math
import re
from calendar import monthrange
from datetime import datetime, timedelta
from typing import Literal
import logging

from api.config import get_settings
from api.schemas import CATEGORIES, TransactionPatch
from api.repositories.ledger_repository import (
    accounts_query,
    breakdown_query,
    budget_spend_query,
    count_query,
    daily_trend_query,
    fetch_together,
    summary_query,
    transactions_query,
    get_funding_context,
    get_or_create_account,
    set_account_as_default,
    list_accounts as repo_list_accounts,
    create_transaction,
    create_account as repo_create_account,
    update_account as repo_update_account,
    add_funds as repo_add_funds,
    delete_account,
    create_payment_profile,
    list_payment_profiles as repo_list_payment_profiles,
    get_report_window_summary,
    get_budget_spend,
    upsert_budget,
    delete_budget as repo_delete_budget,
    get_transactions as repo_get_transactions,
    update_transaction as repo_update_transaction,
    delete_transaction,
    last_days,
    today_ist,
    IST,
    reassign_expense_category as repo_reassign_expense_category,
)
from api.repositories.user_repository import (
    get_or_create_user_from_clerk,
    set_default_account as set_user_default_account,
)

_logger = logging.getLogger(__name__)


def _to_minor(amount: float) -> int:
    if not math.isfinite(amount):
        raise ValueError("Amount must be a number")
    amount_minor = int(round(amount * 100))
    if amount_minor <= 0:
        raise ValueError("Amount must be positive")
    cap = get_settings().max_transaction_inr
    if amount > cap:
        raise ValueError(
            f"Amount ₹{amount:,.2f} exceeds the single-transaction limit of ₹{cap:,.2f}. "
            "If this is real, adjust MAX_TRANSACTION_INR."
        )
    return amount_minor


def _aware(when: datetime) -> datetime:
    """A time without an offset is IST. Far-off years are refused: they break reading rows back."""
    if not 1900 <= when.year <= 2200:
        raise ValueError("The date must be between 1900 and 2200.")
    return when if when.tzinfo else when.replace(tzinfo=IST)


def _parse_when(occurred_at: str | None) -> datetime | None:
    if not occurred_at:
        return None
    try:
        when = datetime.fromisoformat(occurred_at)
    except ValueError:
        raise ValueError("occurred_at must be an ISO date or time.") from None
    return _aware(when)


def _account_details(account_type: str, institution_name: str | None, account_number_last4: str | None) -> tuple:
    """(institution, last4) as stored: cash has no last four digits."""
    if account_type == "cash":
        return institution_name or "Cash", None
    return institution_name, account_number_last4


def create_account(
    user_ref: str,
    name: str,
    account_type: Literal["cash", "bank", "credit"],
    institution_name: str | None = None,
    account_number_last4: str | None = None,
    opening_balance: float | None = None,
) -> dict:
    get_or_create_user_from_clerk(user_ref)
    opening = 0
    if opening_balance:
        opening = _to_minor(abs(opening_balance))
        if opening_balance < 0:
            if account_type != "credit":
                raise ValueError("Only a credit account can start below zero.")
            opening = -opening
    return repo_create_account(
        user_ref, name, account_type,
        *_account_details(account_type, institution_name, account_number_last4),
        opening_minor=opening,
    )


def update_account(
    user_ref: str,
    account_name: str,
    name: str,
    account_type: Literal["cash", "bank", "credit"],
    institution_name: str | None,
    account_number_last4: str | None,
    balance: int,
) -> dict | None:
    """balance is in paise."""
    if balance < 0 and account_type != "credit":
        raise ValueError(f"A {account_type} account can't have a balance below zero.")
    return repo_update_account(
        user_ref, account_name, name, account_type,
        *_account_details(account_type, institution_name, account_number_last4),
        balance_minor=balance,
    )


def add_funds(user_ref: str, account_name: str, amount_minor: int) -> dict | None:
    row = repo_add_funds(user_ref, account_name, _to_minor(amount_minor / 100))
    return serialize_transaction(row) if row else None


def ensure_cash_wallet_account(user_ref: str) -> dict:
    user = get_or_create_user_from_clerk(user_ref)
    account = get_or_create_account(int(user["id"]), "Physical Cash", "cash", "Cash")
    if not user.get("default_account_id"):
        set_user_default_account(user_ref, account["id"])
    return account


def _named(accounts: list[dict], name: str) -> dict | None:
    return next((a for a in accounts if a["name"] == name), None)


def set_primary_funding_account(user_ref: str, account_name: str) -> dict:
    user = get_funding_context(user_ref)
    account = _named(user["accounts"], account_name) if user else None
    if not account:
        raise ValueError(f"Account {account_name} not found.")
    set_user_default_account(user_ref, account["id"])
    return {"primary_funding_name": account_name}


def set_default_account(user_ref: str, account_name: str) -> dict:
    """Set an account as the default for its type (cash/bank/credit)."""
    user = get_funding_context(user_ref)
    if not user:
        raise ValueError("User not found")

    account = _named(user["accounts"], account_name)
    if not account:
        raise ValueError(f"Account {account_name} not found")

    return set_account_as_default(user["id"], account["id"])


def list_accounts(user_ref: str) -> list[dict]:
    return repo_list_accounts(user_ref)


# Words that do not say which bank it is.
_GENERIC_WORDS = frozenset(
    "a ac account acc bank c card credit current debit india limited ltd my of "
    "salary saving savings the".split()
)
# Full names to the short ones. Order matters: "bank of india" is inside other names.
_BANK_ALIASES = (
    ("state bank of india", "sbi"), ("union bank of india", "union"),
    ("central bank of india", "cbi"), ("bank of india", "boi"), ("bank of baroda", "bob"),
    ("punjab national bank", "pnb"), ("indian overseas bank", "iob"),
    ("kotak mahindra", "kotak"), ("idfc first", "idfc"),
)


def _bank_words(text: str | None) -> set[str]:
    words = " " + " ".join(re.findall(r"\w+", (text or "").lower())) + " "
    for full, short in _BANK_ALIASES:
        words = words.replace(f" {full} ", f" {short} ")
    return set(words.split()) - _GENERIC_WORDS


def _find_account_by_hint(accounts: list[dict], hint: str, default_account_id: int | None = None) -> dict | None:
    """
    The account a bank hint points to, by whole words of its name and institution.
    The closest match wins and a tie goes to the default account; otherwise None,
    rather than a guess.
    """
    wanted = _bank_words(hint)
    best, matches = 0, []
    for acc in accounts:
        name, institution = _bank_words(acc["name"]), _bank_words(acc.get("institution_name"))
        if acc["name"].lower() == hint.lower().strip():
            score = 3
        elif wanted and wanted in (name, institution):
            score = 2
        elif wanted and wanted <= name | institution:
            score = 1
        else:
            continue
        if score > best:
            best, matches = score, [acc]
        elif score == best:
            matches.append(acc)

    if len(matches) > 1:
        matches = ([a for a in matches if a["id"] == default_account_id]
                   or [a for a in matches if a["is_default"]])
    return matches[0] if len(matches) == 1 else None


def post_expense(
    user_ref: str,
    source: str,
    description: str,
    amount: float,
    funding_account_name: str | None = None,
    external_ref: str | None = None,
    occurred_at: str | None = None,
    category: str | None = None,
    payment_method: str | None = None,
    payment_provider: str | None = None,
    receipt_account_last4: str | None = None,
    receipt_institution_hint: str | None = None,
    bank_hint: str | None = None,
    context: dict | None = None,
) -> dict:
    """context is get_funding_context(user_ref), for a caller that already has it."""
    amount_minor = _to_minor(amount)
    when = _parse_when(occurred_at)
    user = context or get_funding_context(user_ref)
    if not user:
        raise ValueError("User not found")

    accounts = user["accounts"]
    account_id = None
    payment_profile_id = None
    resolved_method = "unknown"
    resolved_account_name = "unknown"

    # Priority 1: Explicit funding account name
    if funding_account_name:
        acc = _named(accounts, funding_account_name)
        if acc:
            account_id = acc["id"]
            resolved_method = "explicit_funding_account"
            resolved_account_name = acc["name"]
    
    # Priority 2: Bank hint (from NLP or OCR)
    if not account_id and bank_hint:
        hint_lower = bank_hint.lower().strip()
        if hint_lower == "cash":
            acc = _find_account_by_hint(accounts, "cash", user.get("default_account_id"))
            if not acc:
                acc = ensure_cash_wallet_account(user_ref)
            account_id = acc["id"]
            resolved_method = "bank_hint_cash"
            resolved_account_name = acc["name"]
        else:
            acc = _find_account_by_hint(accounts, bank_hint, user.get("default_account_id"))
            if acc:
                account_id = acc["id"]
                resolved_method = "bank_hint_fuzzy"
                resolved_account_name = acc["name"]
    
    # Priority 3: Payment provider (UPI app)
    if not account_id and payment_provider:
        # The accounts page saves "amazon_pay"; the models produce "amazonpay".
        wanted = payment_provider.lower().replace("_", "")
        pp = next((p for p in user["payment_profiles"] if p["provider"].replace("_", "") == wanted), None)
        if pp:
            payment_profile_id = pp["id"]
            account_id = pp["linked_account_id"]
            resolved_method = "payment_provider"
            resolved_account_name = f"profile:{pp.get('profile_name', 'unknown')}"
    
    # Priority 4: Payment method type
    if not account_id and payment_method:
        method_to_type = {"cash": "cash", "upi": "bank", "card": "credit"}
        account_type = method_to_type.get(payment_method)
        if account_type:
            default_acc = next(
                (a for a in accounts if a["account_type"] == account_type and a["is_default"]), None
            )
            if default_acc:
                account_id = default_acc["id"]
                resolved_method = f"default_{account_type}_account"
                resolved_account_name = default_acc["name"]
    
    # Priority 5: User's global default account
    if not account_id and user.get("default_account_id"):
        account_id = user["default_account_id"]
        resolved_method = "global_default"
        acc = next((a for a in accounts if a["id"] == account_id), None)
        if acc:
            resolved_account_name = acc["name"]
        
    if not account_id:
        raise ValueError("Could not determine funding source. Please set a default account or link a payment profile.")
    
    txn = create_transaction(
        clerk_user_id=user_ref,
        amount=amount_minor,
        type="expense",
        category=category or "expense",
        description=description,
        account_id=account_id,
        to_account_id=None,
        payment_profile_id=payment_profile_id,
        source=source,
        occurred_at=when,
    )
    
    txn["_resolution_method"] = resolved_method
    txn["_resolved_account_name"] = resolved_account_name
    txn["_resolved_account_id"] = account_id
    
    return txn


def post_income(
    user_ref: str,
    source: str,
    description: str,
    amount: float,
    destination_account_name: str | None = None,
    external_ref: str | None = None,
    occurred_at: str | None = None,
    category: str | None = None,
    payment_method: str | None = None,
) -> dict:
    amount_minor = _to_minor(amount)
    when = _parse_when(occurred_at)
    user = get_funding_context(user_ref)
    if not user:
        raise ValueError("User not found")

    account_id = None
    if destination_account_name:
        acc = _named(user["accounts"], destination_account_name)
        if acc:
            account_id = acc["id"]
    
    if not account_id and user.get("default_account_id"):
        account_id = user["default_account_id"]

    if not account_id:
        raise ValueError("Could not determine destination account.")

    txn = create_transaction(
        clerk_user_id=user_ref,
        amount=amount_minor,
        type="income",
        category=category or "income",
        description=description,
        account_id=account_id,
        to_account_id=None,
        payment_profile_id=None,
        source=source,
        occurred_at=when,
    )
    return txn


def post_transfer(
    user_ref: str,
    source: str,
    description: str,
    amount: float,
    from_account_name: str,
    to_account_name: str,
    external_ref: str | None = None,
    occurred_at: str | None = None,
) -> dict:
    amount_minor = _to_minor(amount)
    when = _parse_when(occurred_at)
    user = get_funding_context(user_ref)
    if not user:
        raise ValueError("User not found")

    from_acc = _named(user["accounts"], from_account_name)
    to_acc = _named(user["accounts"], to_account_name)
    
    if not from_acc or not to_acc:
        raise ValueError("Transfer accounts not found")

    txn = create_transaction(
        clerk_user_id=user_ref,
        amount=amount_minor,
        type="transfer",
        category="transfer",
        description=description,
        account_id=from_acc["id"],
        to_account_id=to_acc["id"],
        payment_profile_id=None,
        source=source,
        occurred_at=when,
    )
    return txn


def post_opening_balance(
    user_ref: str,
    source: str,
    account_name: str,
    amount: float,
    external_ref: str | None = None,
    occurred_at: str | None = None,
) -> dict:
    amount_minor = _to_minor(amount)
    when = _parse_when(occurred_at)
    user = get_funding_context(user_ref)
    if not user:
        raise ValueError("User not found")

    acc = _named(user["accounts"], account_name)
    if not acc:
        raise ValueError("Account not found")

    txn = create_transaction(
        clerk_user_id=user_ref,
        amount=amount_minor,
        type="opening_balance",
        category="opening_balance",
        description=f"Opening balance for {account_name}",
        account_id=acc["id"],
        to_account_id=None,
        payment_profile_id=None,
        source=source,
        occurred_at=when,
    )
    return txn


def upsert_payment_profile(
    user_ref: str,
    provider: str,
    profile_name: str,
    linked_account_name: str,
) -> dict:
    user = get_funding_context(user_ref)
    if not user:
        raise ValueError("User not found")

    acc = _named(user["accounts"], linked_account_name)
    if not acc:
        raise ValueError("Linked account not found")
        
    return create_payment_profile(
        user_id=user["id"],
        provider=provider,
        profile_name=profile_name,
        linked_account_id=acc["id"]
    )


def list_payment_profiles(user_ref: str) -> list[dict]:
    return repo_list_payment_profiles(user_ref)


def get_weekly_report(user_ref: str) -> dict:
    summary = get_report_window_summary(user_ref, *last_days(7))
    return {
        "period": "weekly",
        "window_days": 7,
        "income_minor": summary["income_minor"],
        "expense_minor": summary["expense_minor"],
        "net_cashflow_minor": summary["income_minor"] - summary["expense_minor"],
    }


def get_monthly_report(user_ref: str) -> dict:
    today = today_ist()
    summary = get_report_window_summary(user_ref, today.replace(day=1), today)
    return {
        "period": "monthly",
        "month": today.strftime("%Y-%m"),
        "income_minor": summary["income_minor"],
        "expense_minor": summary["expense_minor"],
        "net_cashflow_minor": summary["income_minor"] - summary["expense_minor"],
    }


def _with_status(row: dict) -> dict:
    spent, limit = row["spent_minor"], row["limit_minor"]
    status = "over" if spent > limit else "near" if spent * 100 >= limit * 80 else "ok"
    return {**row, "status": status}


def _this_month() -> tuple:
    first = today_ist().replace(day=1)
    return first, first.replace(day=monthrange(first.year, first.month)[1])


def get_budgets(user_ref: str, category: str | None = None) -> list[dict]:
    """Budgets with this IST calendar month's spending."""
    return [_with_status(r) for r in get_budget_spend(user_ref, *_this_month(), category)]


def set_budget(user_ref: str, category: str, limit_minor: int) -> dict:
    _check_category(category)
    upsert_budget(user_ref, category, limit_minor)
    return get_budgets(user_ref, category)[0]


def delete_budget(user_ref: str, category: str) -> bool:
    return repo_delete_budget(user_ref, category)


def budget_alert(user_ref: str, category: str | None) -> dict | None:
    """The category's budget if it is near or over. Never raises: the expense is already saved."""
    if not category:
        return None
    try:
        budgets = get_budgets(user_ref, category)
    except Exception:
        _logger.exception("Budget check failed")
        return None
    return next((b for b in budgets if b["status"] != "ok"), None)


def _check_category(category: str) -> None:
    if category not in CATEGORIES:
        raise ValueError(f"Category must be one of: {', '.join(CATEGORIES)}.")


def serialize_transaction(row: dict) -> dict:
    """JSON-safe copy of a transaction row."""
    out = {k: v.isoformat() if hasattr(v, "isoformat") else v for k, v in row.items()}
    out["description"] = out.get("description") or ""
    return out


def get_dashboard(user_ref: str, period: Literal["weekly", "monthly", "quarterly"]) -> dict:
    today = today_ist()
    if period == "monthly":
        first = today.replace(day=1)
        prev_month_end = first - timedelta(days=1)
        prev_first = prev_month_end.replace(day=1)
        prev_last = prev_first.replace(day=min(today.day, prev_month_end.day))
        # The trend line shows all of last month.
        prev_trend_last = prev_month_end
        label = f"{today.strftime('%B %Y')} (month to date)"
    else:
        days = 7 if period == "weekly" else 90
        first, _ = last_days(days)
        prev_last = first - timedelta(days=1)
        prev_first = prev_last - timedelta(days=days - 1)
        prev_trend_last = prev_last
        label = f"Last {days} days"

    def breakdown(group_by, a=first, b=today):
        return breakdown_query(user_ref, a, b, group_by)

    (previous_categories, top, summary, previous_summary, by_category, by_payment_method, by_account,
     accounts, trend, previous_trend, budgets, recent) = fetch_together(
        breakdown("category", prev_first, prev_last),
        transactions_query(
            user_ref, limit=5, filters={"type": "expense", "from": first, "to": today}, largest_first=True,
        ),
        summary_query(user_ref, first, today),
        summary_query(user_ref, prev_first, prev_last),
        breakdown("category"),
        breakdown("payment_method"),
        breakdown("account"),
        accounts_query(user_ref),
        daily_trend_query(user_ref, first, today),
        daily_trend_query(user_ref, prev_first, prev_trend_last),
        budget_spend_query(user_ref, *_this_month()),
        transactions_query(user_ref, limit=20),
    )

    def with_net(rows):
        return {**rows[0], "net_cashflow_minor": rows[0]["income_minor"] - rows[0]["expense_minor"]}

    previous_by_category = {r["key"]: r["amount_minor"] for r in previous_categories}
    return {
        "period": period,
        "period_label": label,
        "window_days": (today - first).days + 1,
        "summary": with_net(summary),
        "previous_summary": with_net(previous_summary),
        "by_category": [
            {**r, "previous_minor": previous_by_category.get(r["key"], 0)} for r in by_category
        ],
        "by_payment_method": by_payment_method,
        "by_account": by_account,
        "accounts": accounts,
        "daily_trend": trend,
        "previous_daily_trend": previous_trend,
        "top_expenses": [serialize_transaction(t) for t in top],
        "budgets": [_with_status(r) for r in budgets],
        "recent_transactions": [serialize_transaction(t) for t in recent],
    }


def get_transactions(user_ref: str, limit: int = 50, offset: int = 0) -> dict:
    rows = repo_get_transactions(user_ref, limit=limit, offset=offset)
    return {"limit": limit, "offset": offset, "rows": rows}


def search_transactions(user_ref: str, limit: int, offset: int, filters: dict) -> dict:
    rows, count = fetch_together(
        transactions_query(user_ref, limit=limit, offset=offset, filters=filters),
        count_query(user_ref, filters),
    )
    return {
        "transactions": [serialize_transaction(t) for t in rows],
        "total": count[0]["total"],
        "limit": limit,
        "offset": offset,
    }


def _csv_text(value: str | None) -> str:
    """Stop spreadsheets from running a cell as a formula."""
    value = value or ""
    return f"'{value}" if value.startswith(("=", "+", "-", "@", "\t", "\r")) else value


def export_transactions_csv(user_ref: str, filters: dict) -> str:
    out = io.StringIO()
    out.write("\ufeff")  # BOM, so Excel reads the file as UTF-8
    writer = csv.writer(out)
    writer.writerow(["Date", "Time", "Type", "Category", "Description", "Account", "Paid with", "Amount"])
    for t in repo_get_transactions(user_ref, limit=None, filters=filters):
        when = t["occurred_at"].astimezone(IST)
        account = t["account_name"]
        if t["to_account_name"]:
            account = f"{account or ''} → {t['to_account_name']}"
        writer.writerow([
            when.strftime("%Y-%m-%d"),
            when.strftime("%H:%M"),
            t["type"],
            _csv_text(t["category"]),
            _csv_text(t["description"]),
            _csv_text(account),
            _csv_text(t["payment_provider"]),
            f"{t['amount'] / 100:.2f}",
        ])
    return out.getvalue()


def update_transaction(user_ref: str, transaction_id: int, patch: TransactionPatch) -> dict | None:
    changes = patch.model_dump(exclude_none=True)
    if "category" in changes:
        _check_category(changes["category"])
    if "amount_minor" in changes:
        changes["amount"] = _to_minor(changes.pop("amount_minor") / 100)
    if "occurred_at" in changes:
        changes["occurred_at"] = _aware(changes["occurred_at"])
    row = repo_update_transaction(user_ref, transaction_id, changes)
    return serialize_transaction(row) if row else None


def reassign_expense_category(user_ref: str, journal_id: int, new_category: str) -> dict:
    return repo_reassign_expense_category(
        user_ref=user_ref, transaction_id=journal_id, new_category=new_category
    )
