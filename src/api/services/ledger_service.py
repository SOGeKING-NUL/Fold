import csv
import io
import math
from calendar import monthrange
from datetime import datetime, timedelta
from typing import Literal
import logging

from api.config import get_settings
from api.db.connection import get_db_connection
from api.schemas import CATEGORIES, TransactionPatch
from api.repositories.ledger_repository import (
    get_or_create_account,
    get_account_by_name,
    set_account_as_default,
    list_accounts as repo_list_accounts,
    list_accounts_by_user_id,
    get_payment_profile_by_provider,
    get_default_account_for_type,
    get_account_by_id,
    create_transaction,
    create_account as repo_create_account,
    update_account as repo_update_account,
    add_funds as repo_add_funds,
    delete_account,
    create_payment_profile,
    list_payment_profiles as repo_list_payment_profiles,
    get_report_window_summary,
    get_breakdown,
    get_daily_trend,
    get_budget_spend,
    upsert_budget,
    delete_budget as repo_delete_budget,
    get_transactions as repo_get_transactions,
    count_transactions,
    update_transaction as repo_update_transaction,
    delete_transaction,
    last_days,
    today_ist,
    IST,
    reassign_expense_category as repo_reassign_expense_category,
)
from api.repositories.user_repository import (
    get_or_create_user_from_clerk,
    get_user_by_clerk_id,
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


def set_primary_funding_account(user_ref: str, account_name: str) -> dict:
    user = get_or_create_user_from_clerk(user_ref)
    account = get_account_by_name(user["id"], account_name)
    if not account:
        raise ValueError(f"Account {account_name} not found.")
    set_user_default_account(user_ref, account["id"])
    return {"primary_funding_name": account_name}


def set_default_account(user_ref: str, account_name: str) -> dict:
    """Set an account as the default for its type (cash/bank/credit)."""
    user = get_user_by_clerk_id(user_ref)
    if not user:
        raise ValueError("User not found")
    
    account = get_account_by_name(user["id"], account_name)
    if not account:
        raise ValueError(f"Account {account_name} not found")
    
    return set_account_as_default(user["id"], account["id"])


def list_accounts(user_ref: str) -> list[dict]:
    return repo_list_accounts(user_ref)


def _find_account_by_hint(user_id: int, hint: str) -> dict | None:
    """
    Find account by fuzzy matching on bank hint.
    Matches against account name and institution name (case-insensitive, partial match).
    """
    all_accounts = list_accounts_by_user_id(user_id)
    hint_lower = hint.lower().strip()
    
    # First try exact match on name
    for acc in all_accounts:
        if acc["name"].lower() == hint_lower:
            return acc
    
    # Then try partial match on name or institution
    for acc in all_accounts:
        name_lower = acc["name"].lower()
        inst_lower = (acc.get("institution_name") or "").lower()
        
        # Check if hint is contained in name or institution
        if hint_lower in name_lower or hint_lower in inst_lower:
            _logger.info(f"Fuzzy matched bank hint '{hint}' to account '{acc['name']}'")
            return acc
    
    return None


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
) -> dict:
    amount_minor = _to_minor(amount)
    when = _parse_when(occurred_at)
    user = get_user_by_clerk_id(user_ref)
    if not user:
        raise ValueError("User not found")

    account_id = None
    payment_profile_id = None
    resolved_method = "unknown"
    resolved_account_name = "unknown"

    _logger.info("="*80)
    _logger.info(f"[ExpenseResolution] Starting account resolution for user {user_ref}")
    _logger.info(f"  INPUT DATA:")
    _logger.info(f"    - description: {description}")
    _logger.info(f"    - amount: {amount}")
    _logger.info(f"    - payment_method: {payment_method}")
    _logger.info(f"    - payment_provider: {payment_provider}")
    _logger.info(f"    - bank_hint: {bank_hint}")
    _logger.info(f"    - funding_account_name: {funding_account_name}")
    _logger.info(f"    - category: {category}")

    all_accounts = list_accounts_by_user_id(user["id"])
    _logger.info(f"  AVAILABLE ACCOUNTS:")
    for acc in all_accounts:
        _logger.info(f"    - {acc['name']} (type={acc['account_type']}, institution={acc.get('institution_name')}, is_default={acc.get('is_default')})")

    # Priority 1: Explicit funding account name
    if funding_account_name:
        _logger.info(f"  [Priority 1] Checking explicit funding_account_name: {funding_account_name}")
        acc = get_account_by_name(user["id"], funding_account_name)
        if acc:
            account_id = acc["id"]
            resolved_method = "explicit_funding_account"
            resolved_account_name = acc["name"]
            _logger.info(f"    ✓ MATCHED: {acc['name']} (id={acc['id']})")
        else:
            _logger.info(f"    ✗ NO MATCH")
    
    # Priority 2: Bank hint (from NLP or OCR)
    if not account_id and bank_hint:
        hint_lower = bank_hint.lower().strip()
        _logger.info(f"  [Priority 2] Checking bank_hint: '{bank_hint}'")
        if hint_lower == "cash":
            acc = _find_account_by_hint(user["id"], "cash")
            if not acc:
                acc = ensure_cash_wallet_account(user_ref)
            account_id = acc["id"]
            resolved_method = "bank_hint_cash"
            resolved_account_name = acc["name"]
        else:
            acc = _find_account_by_hint(user["id"], bank_hint)
            if acc:
                account_id = acc["id"]
                resolved_method = "bank_hint_fuzzy"
                resolved_account_name = acc["name"]
    
    # Priority 3: Payment provider (UPI app)
    if not account_id and payment_provider:
        pp = get_payment_profile_by_provider(user_ref, payment_provider)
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
            default_acc = get_default_account_for_type(user["id"], account_type)
            if default_acc:
                account_id = default_acc["id"]
                resolved_method = f"default_{account_type}_account"
                resolved_account_name = default_acc["name"]
    
    # Priority 5: User's global default account
    if not account_id and user.get("default_account_id"):
        account_id = user["default_account_id"]
        resolved_method = "global_default"
        acc = get_account_by_id(user["id"], account_id)
        if acc:
            resolved_account_name = acc["name"]
        
    if not account_id:
        raise ValueError("Could not determine funding source. Please set a default account or link a payment profile.")
    
    _logger.info(f"  ✅ FINAL RESOLUTION: {resolved_account_name} ({resolved_method})")
    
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
    user = get_user_by_clerk_id(user_ref)
    if not user:
        raise ValueError("User not found")

    account_id = None
    if destination_account_name:
        acc = get_account_by_name(user["id"], destination_account_name)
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
    user = get_user_by_clerk_id(user_ref)
    if not user:
        raise ValueError("User not found")

    from_acc = get_account_by_name(user["id"], from_account_name)
    to_acc = get_account_by_name(user["id"], to_account_name)
    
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
    user = get_user_by_clerk_id(user_ref)
    if not user:
        raise ValueError("User not found")

    acc = get_account_by_name(user["id"], account_name)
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
    user = get_user_by_clerk_id(user_ref)
    if not user:
        raise ValueError("User not found")
        
    acc = get_account_by_name(user["id"], linked_account_name)
    if not acc:
        raise ValueError("Linked account not found")
        
    return create_payment_profile(
        clerk_user_id=user_ref,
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


def get_budgets(user_ref: str, category: str | None = None, conn=None) -> list[dict]:
    """Budgets with this IST calendar month's spending."""
    first = today_ist().replace(day=1)
    last = first.replace(day=monthrange(first.year, first.month)[1])
    return [_with_status(r) for r in get_budget_spend(user_ref, first, last, category, conn=conn)]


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

    with get_db_connection() as conn:
        def summary(a, b):
            row = get_report_window_summary(user_ref, a, b, conn=conn)
            return {**row, "net_cashflow_minor": row["income_minor"] - row["expense_minor"]}

        def breakdown(group_by, a=first, b=today):
            return get_breakdown(user_ref, a, b, group_by, conn=conn)

        previous_by_category = {
            r["key"]: r["amount_minor"] for r in breakdown("category", prev_first, prev_last)
        }
        top = repo_get_transactions(
            user_ref, limit=5, filters={"type": "expense", "from": first, "to": today},
            largest_first=True, conn=conn,
        )
        return {
            "period": period,
            "period_label": label,
            "window_days": (today - first).days + 1,
            "summary": summary(first, today),
            "previous_summary": summary(prev_first, prev_last),
            "by_category": [
                {**r, "previous_minor": previous_by_category.get(r["key"], 0)}
                for r in breakdown("category")
            ],
            "by_payment_method": breakdown("payment_method"),
            "by_account": breakdown("account"),
            "accounts": repo_list_accounts(user_ref, conn=conn),
            "daily_trend": get_daily_trend(user_ref, first, today, conn=conn),
            "previous_daily_trend": get_daily_trend(user_ref, prev_first, prev_trend_last, conn=conn),
            "top_expenses": [serialize_transaction(t) for t in top],
            "budgets": get_budgets(user_ref, conn=conn),
            "recent_transactions": [
                serialize_transaction(t) for t in repo_get_transactions(user_ref, limit=20, conn=conn)
            ],
        }


def get_transactions(user_ref: str, limit: int = 50, offset: int = 0) -> dict:
    rows = repo_get_transactions(user_ref, limit=limit, offset=offset)
    return {"limit": limit, "offset": offset, "rows": rows}


def search_transactions(user_ref: str, limit: int, offset: int, filters: dict) -> dict:
    with get_db_connection() as conn:
        rows = repo_get_transactions(user_ref, limit=limit, offset=offset, filters=filters, conn=conn)
        total = count_transactions(user_ref, filters, conn=conn)
    return {
        "transactions": [serialize_transaction(t) for t in rows],
        "total": total,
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
