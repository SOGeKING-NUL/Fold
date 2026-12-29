import logging
from contextlib import contextmanager
from datetime import date, datetime, timedelta, timezone
from psycopg.errors import UniqueViolation
from psycopg.rows import dict_row
from api.db.connection import get_db_connection, get_read_connection

_logger = logging.getLogger(__name__)

# India has no DST, and a fixed offset needs no tzdata package on Windows.
IST = timezone(timedelta(hours=5, minutes=30))

# Rows whose IST calendar day is between two dates, both inclusive.
_FROM_IST_DAY = "t.occurred_at >= (%s::date::timestamp AT TIME ZONE 'Asia/Kolkata')"
_TO_IST_DAY = "t.occurred_at < ((%s::date + 1)::timestamp AT TIME ZONE 'Asia/Kolkata')"
_IST_DAYS = f"{_FROM_IST_DAY} AND {_TO_IST_DAY}"

_USER_ID = "(SELECT id FROM users WHERE clerk_user_id = %s)"


def today_ist() -> date:
    return datetime.now(IST).date()


def last_days(days: int) -> tuple[date, date]:
    """The `days` IST calendar days ending today."""
    today = today_ist()
    return today - timedelta(days=days - 1), today


@contextmanager
def _use(conn):
    """The caller's connection, or a new one that commits on success."""
    if conn is not None:
        yield conn
        return
    with get_db_connection() as own_conn:
        yield own_conn

def get_or_create_account(
    user_id: int,
    name: str,
    account_type: str,
    institution_name: str | None = None,
    account_number_last4: str | None = None,
    conn=None,
) -> dict:
    owns_conn = conn is None
    if owns_conn:
        with get_db_connection() as own_conn:
            result = get_or_create_account(
                user_id, name, account_type, institution_name, account_number_last4, conn=own_conn
            )
            own_conn.commit()
            return result

    with conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            INSERT INTO accounts (user_id, name, account_type, institution_name, account_number_last4)
            VALUES (%s, %s, %s, %s, %s)
            ON CONFLICT (user_id, name) DO UPDATE
            SET account_type = EXCLUDED.account_type,
                institution_name = COALESCE(EXCLUDED.institution_name, accounts.institution_name),
                account_number_last4 = COALESCE(EXCLUDED.account_number_last4, accounts.account_number_last4)
            RETURNING *
            """,
            (user_id, name, account_type, institution_name, account_number_last4),
        )
        return cur.fetchone()

def get_account_by_id(user_id: int, account_id: int) -> dict | None:
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                "SELECT * FROM accounts WHERE user_id = %s AND id = %s",
                (user_id, account_id)
            )
            return cur.fetchone()

def set_account_as_default(user_id: int, account_id: int, conn=None) -> dict:
    """Set an account as the default for its type."""
    owns_conn = conn is None
    if owns_conn:
        with get_db_connection() as own_conn:
            result = set_account_as_default(user_id, account_id, conn=own_conn)
            own_conn.commit()
            return result

    with conn.cursor(row_factory=dict_row) as cur:
        # Get the account type
        cur.execute(
            "SELECT account_type FROM accounts WHERE id = %s AND user_id = %s",
            (account_id, user_id)
        )
        account = cur.fetchone()
        if not account:
            raise ValueError("Account not found")
        
        # Unset all defaults for this account type
        cur.execute(
            "UPDATE accounts SET is_default = FALSE WHERE user_id = %s AND account_type = %s",
            (user_id, account["account_type"])
        )
        
        # Set this account as default
        cur.execute(
            "UPDATE accounts SET is_default = TRUE WHERE id = %s RETURNING *",
            (account_id,)
        )
        return cur.fetchone()

def get_default_account_for_type(user_id: int, account_type: str) -> dict | None:
    """Get the default account for a specific type."""
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                "SELECT * FROM accounts WHERE user_id = %s AND account_type = %s AND is_default = TRUE LIMIT 1",
                (user_id, account_type)
            )
            return cur.fetchone()
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                "SELECT * FROM accounts WHERE user_id = %s AND name = %s",
                (user_id, name)
            )
            return cur.fetchone()

def get_account_by_name(user_id: int, name: str) -> dict | None:
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                "SELECT * FROM accounts WHERE user_id = %s AND name = %s",
                (user_id, name)
            )
            return cur.fetchone()

def list_accounts(clerk_user_id: str, conn=None) -> list[dict]:
    with get_read_connection() if conn is None else _use(conn) as c, c.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            SELECT a.*
            FROM users u
            JOIN accounts a ON a.user_id = u.id
            WHERE u.clerk_user_id = %s
            ORDER BY a.name
            """,
            (clerk_user_id,),
        )
        return cur.fetchall()

def list_accounts_by_user_id(user_id: int) -> list[dict]:
    """List all accounts for a user by user_id (not clerk_user_id)."""
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                "SELECT * FROM accounts WHERE user_id = %s ORDER BY name",
                (user_id,)
            )
            return cur.fetchall()

def update_account_balance(account_id: int, amount_delta: int, conn=None):
    """
    Update account balance with negative balance protection.
    Raises ValueError if the update would result in a negative balance.
    """
    owns_conn = conn is None
    if owns_conn:
        with get_db_connection() as own_conn:
            update_account_balance(account_id, amount_delta, conn=own_conn)
            own_conn.commit()
            return

    with conn.cursor(row_factory=dict_row) as cur:
        # Check current balance first
        # NO KEY UPDATE is the lock the UPDATE below takes; it does not block inserts that
        # only reference this account.
        cur.execute(
            "SELECT balance, name, account_type FROM accounts WHERE id = %s FOR NO KEY UPDATE",
            (account_id,),
        )
        account = cur.fetchone()
        if not account:
            raise ValueError(f"Account {account_id} not found")
        
        new_balance = account["balance"] + amount_delta
        
        # Prevent negative balance (except for credit cards which can go negative)
        if new_balance < 0 and account["account_type"] != "credit":
            current_inr = account["balance"] / 100
            required_inr = abs(amount_delta) / 100
            raise ValueError(
                f"Insufficient balance in {account['name']}. "
                f"Current: ₹{current_inr:,.2f}, Required: ₹{required_inr:,.2f}"
            )
        
        cur.execute(
            "UPDATE accounts SET balance = balance + %s WHERE id = %s",
            (amount_delta, account_id)
        )

def _balance_effects(type: str, amount: int, account_id: int | None, to_account_id: int | None) -> dict[int, int]:
    """What a transaction does to balances, as {account_id: delta}."""
    if type == "expense":
        moves = [(account_id, -amount)]
    elif type in ("income", "opening_balance"):
        moves = [(account_id, amount)]
    else:  # transfer
        moves = [(account_id, -amount), (to_account_id, amount)]
    effects: dict[int, int] = {}
    for account, delta in moves:
        if account:
            effects[account] = effects.get(account, 0) + delta
    return effects


def _apply_effects(effects: dict[int, int], conn) -> None:
    # Always lock in id order so two transfers in opposite directions cannot deadlock.
    for account_id, delta in sorted(effects.items()):
        if delta:
            update_account_balance(account_id, delta, conn=conn)


def create_transaction(
    clerk_user_id: str,
    amount: int,
    type: str,
    category: str,
    description: str,
    account_id: int | None,
    to_account_id: int | None,
    payment_profile_id: int | None,
    source: str,
    occurred_at: datetime | None = None,
    conn=None,
) -> dict:
    with _use(conn) as c, c.cursor(row_factory=dict_row) as cur:
        cur.execute("SELECT id FROM users WHERE clerk_user_id = %s", (clerk_user_id,))
        user = cur.fetchone()
        if not user:
            raise ValueError(f"User not found: {clerk_user_id}")

        # Balances first: inserting first would share-lock the account and invite deadlocks.
        _apply_effects(_balance_effects(type, amount, account_id, to_account_id), c)

        cur.execute(
            """
            INSERT INTO transactions (
                user_id, amount, type, category, description,
                account_id, to_account_id, payment_profile_id, source, occurred_at
            )
            VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, COALESCE(%s, NOW()))
            RETURNING *
            """,
            (user["id"], amount, type, category, description, account_id, to_account_id,
             payment_profile_id, source, occurred_at),
        )
        return cur.fetchone()


def _adjust_balance(conn, clerk_user_id: str, account_id: int, delta: int, description: str, source: str) -> dict | None:
    """
    Moves a balance by a signed amount and records it as an opening_balance row, so it
    shows in the history without counting as income or spending.
    """
    if not delta:
        return None
    return create_transaction(
        clerk_user_id, delta, "opening_balance", "opening_balance", description,
        account_id, None, None, source, conn=conn,
    )


def _name_taken(name: str) -> ValueError:
    return ValueError(f"You already have an account called {name}.")


def create_account(
    clerk_user_id: str,
    name: str,
    account_type: str,
    institution_name: str | None,
    account_number_last4: str | None,
    opening_minor: int = 0,
) -> dict:
    with get_db_connection() as conn, conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            INSERT INTO accounts (user_id, name, account_type, institution_name, account_number_last4)
            SELECT id, %s, %s, %s, %s FROM users WHERE clerk_user_id = %s
            ON CONFLICT (user_id, name) DO NOTHING
            RETURNING *
            """,
            (name, account_type, institution_name, account_number_last4, clerk_user_id),
        )
        account = cur.fetchone()
        if not account:
            raise _name_taken(name)
        cur.execute(
            "UPDATE users SET default_account_id = %s WHERE clerk_user_id = %s AND default_account_id IS NULL",
            (account["id"], clerk_user_id),
        )
        _adjust_balance(
            conn, clerk_user_id, account["id"], opening_minor,
            f"Opening balance for {name}", "account_creation",
        )
        account["balance"] = opening_minor
        return account


def update_account(
    clerk_user_id: str,
    account_name: str,
    name: str,
    account_type: str,
    institution_name: str | None,
    account_number_last4: str | None,
    balance_minor: int,
) -> dict | None:
    """None if the user has no account called account_name."""
    try:
        with get_db_connection() as conn, conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                f"SELECT id, balance, account_type FROM accounts WHERE user_id = {_USER_ID} AND name = %s FOR UPDATE",
                (clerk_user_id, account_name),
            )
            old = cur.fetchone()
            if not old:
                return None
            # A credit account may hold any balance, so the non-negative CHECK cannot trip
            # halfway through a type change. The final type is set below.
            cur.execute("UPDATE accounts SET account_type = 'credit' WHERE id = %s", (old["id"],))
            _adjust_balance(
                conn, clerk_user_id, old["id"], balance_minor - old["balance"],
                "Balance correction", "account_edit",
            )
            cur.execute(
                """
                UPDATE accounts
                SET name = %s, account_type = %s, institution_name = %s, account_number_last4 = %s,
                    is_default = is_default AND %s
                WHERE id = %s
                RETURNING *
                """,
                (name, account_type, institution_name, account_number_last4,
                 account_type == old["account_type"], old["id"]),
            )
            return cur.fetchone()
    except UniqueViolation:
        raise _name_taken(name) from None


def add_funds(clerk_user_id: str, account_name: str, amount_minor: int) -> dict | None:
    with get_db_connection() as conn, conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"SELECT id FROM accounts WHERE user_id = {_USER_ID} AND name = %s FOR NO KEY UPDATE",
            (clerk_user_id, account_name),
        )
        account = cur.fetchone()
        if not account:
            return None
        return _adjust_balance(conn, clerk_user_id, account["id"], amount_minor, "Added funds", "add_funds")


def delete_account(clerk_user_id: str, account_name: str) -> bool:
    """Its transactions stay, with no account; its UPI links are deleted (foreign keys)."""
    with get_db_connection() as conn:
        cur = conn.execute(
            f"DELETE FROM accounts WHERE user_id = {_USER_ID} AND name = %s",
            (clerk_user_id, account_name),
        )
        return cur.rowcount > 0

def create_payment_profile(clerk_user_id: str, provider: str, profile_name: str, linked_account_id: int) -> dict:
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute("SELECT id FROM users WHERE clerk_user_id = %s", (clerk_user_id,))
            user = cur.fetchone()
            if not user:
                raise ValueError("User not found")

            cur.execute(
                """
                INSERT INTO payment_profiles (user_id, provider, profile_name, linked_account_id)
                VALUES (%s, %s, %s, %s)
                ON CONFLICT (user_id, provider, profile_name) DO UPDATE
                SET linked_account_id = EXCLUDED.linked_account_id
                RETURNING *
                """,
                (user["id"], provider.lower(), profile_name, linked_account_id)
            )
            row = cur.fetchone()
        conn.commit()
        return row

def list_payment_profiles(clerk_user_id: str) -> list[dict]:
    with get_read_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                SELECT pp.*, a.name as linked_account_name
                FROM users u
                JOIN payment_profiles pp ON pp.user_id = u.id
                JOIN accounts a ON a.id = pp.linked_account_id
                WHERE u.clerk_user_id = %s
                ORDER BY pp.provider, pp.profile_name
                """,
                (clerk_user_id,)
            )
            return cur.fetchall()

def get_payment_profile_by_provider(clerk_user_id: str, provider: str) -> dict | None:
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                SELECT pp.*, a.name as linked_account_name, a.id as linked_account_id
                FROM users u
                JOIN payment_profiles pp ON pp.user_id = u.id
                JOIN accounts a ON a.id = pp.linked_account_id
                WHERE u.clerk_user_id = %s AND replace(pp.provider, '_', '') = %s
                LIMIT 1
                """,
                # The accounts page saves "amazon_pay"; the models produce "amazonpay".
                (clerk_user_id, provider.lower().replace("_", ""))
            )
            return cur.fetchone()

def _filter_sql(clerk_user_id: str, filters: dict) -> tuple[str, list]:
    """WHERE clause shared by the list, its total, the CSV export and top expenses."""
    where, params = [f"t.user_id = {_USER_ID}"], [clerk_user_id]
    if q := filters.get("q"):
        escaped = q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
        where.append("t.description ILIKE %s")
        params.append(f"%{escaped}%")
    for column in ("category", "type"):
        if value := filters.get(column):
            where.append(f"t.{column} = %s")
            params.append(value)
    if value := filters.get("from"):
        where.append(_FROM_IST_DAY)
        params.append(value)
    if value := filters.get("to"):
        where.append(_TO_IST_DAY)
        params.append(value)
    return " AND ".join(where), params


_TXN_SELECT = """
    SELECT t.*, a.name as account_name, a.account_type, a2.name as to_account_name, pp.provider as payment_provider
    FROM transactions t
    LEFT JOIN accounts a ON a.id = t.account_id
    LEFT JOIN accounts a2 ON a2.id = t.to_account_id
    LEFT JOIN payment_profiles pp ON pp.id = t.payment_profile_id
"""


def get_transactions(
    clerk_user_id: str,
    limit: int | None = 50,
    offset: int = 0,
    filters: dict | None = None,
    largest_first: bool = False,
    conn=None,
) -> list[dict]:
    """limit=None returns every matching row."""
    where, params = _filter_sql(clerk_user_id, filters or {})
    order = "t.amount DESC, t.occurred_at DESC" if largest_first else "t.occurred_at DESC"
    with _use(conn) as c, c.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"{_TXN_SELECT} WHERE {where} ORDER BY {order}, t.id DESC LIMIT %s OFFSET %s",
            (*params, limit, offset),
        )
        return cur.fetchall()


def count_transactions(clerk_user_id: str, filters: dict | None = None, conn=None) -> int:
    where, params = _filter_sql(clerk_user_id, filters or {})
    with _use(conn) as c, c.cursor(row_factory=dict_row) as cur:
        cur.execute(f"SELECT COUNT(*) AS total FROM transactions t WHERE {where}", params)
        return cur.fetchone()["total"]


def _lock_transaction(cur, clerk_user_id: str, transaction_id: int) -> dict | None:
    cur.execute(
        f"SELECT * FROM transactions WHERE id = %s AND user_id = {_USER_ID} FOR UPDATE",
        (transaction_id, clerk_user_id),
    )
    return cur.fetchone()


def update_transaction(clerk_user_id: str, transaction_id: int, changes: dict) -> dict | None:
    """
    `changes` maps column names (description, category, amount, occurred_at) to new values.
    Returns None if the user has no such transaction.
    """
    columns = [c for c in ("description", "category", "amount", "occurred_at") if c in changes]
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            old = _lock_transaction(cur, clerk_user_id, transaction_id)
            if not old:
                return None
            if old["type"] in ("transfer", "opening_balance") and {"category", "amount"} & set(columns):
                raise ValueError(
                    "Only the description and date of a transfer or opening balance can be changed."
                )
            if "amount" in columns and old["affects_balance"]:
                ids = (old["account_id"], old["to_account_id"])
                before = _balance_effects(old["type"], old["amount"], *ids)
                after = _balance_effects(old["type"], changes["amount"], *ids)
                _apply_effects({k: after[k] - before[k] for k in after}, conn)
            if columns:
                assignments = ", ".join(f"{c} = %s" for c in columns)
                cur.execute(
                    f"UPDATE transactions SET {assignments} WHERE id = %s",
                    (*(changes[c] for c in columns), transaction_id),
                )
            cur.execute(f"{_TXN_SELECT} WHERE t.id = %s", (transaction_id,))
            return cur.fetchone()


def delete_transaction(clerk_user_id: str, transaction_id: int) -> bool:
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            old = _lock_transaction(cur, clerk_user_id, transaction_id)
            if not old:
                return False
            if old["affects_balance"]:
                effects = _balance_effects(
                    old["type"], old["amount"], old["account_id"], old["to_account_id"]
                )
                _apply_effects({k: -v for k, v in effects.items()}, conn)
            cur.execute("DELETE FROM transactions WHERE id = %s", (transaction_id,))
        return True


def get_report_window_summary(clerk_user_id: str, first: date, last: date, conn=None) -> dict:
    with _use(conn) as c, c.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"""
            SELECT
                COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)::bigint AS income_minor,
                COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0)::bigint AS expense_minor,
                COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense' AND t.category = 'investment'), 0)::bigint
                    AS investment_minor
            FROM transactions t
            WHERE t.user_id = {_USER_ID} AND {_IST_DAYS}
            """,
            (clerk_user_id, first, last),
        )
        return cur.fetchone()


def get_breakdown(clerk_user_id: str, first: date, last: date, group_by: str, conn=None) -> list[dict]:
    valid_group = {
        "account": "COALESCE(a.name, 'unknown')",
        "payment_method": "COALESCE(pp.provider, a.account_type, 'other')",
        "category": "COALESCE(t.category, 'uncategorized')",
    }
    if group_by not in valid_group:
        raise ValueError("Invalid group_by")

    query = f"""
        SELECT
            {valid_group[group_by]} AS key,
            COALESCE(SUM(t.amount), 0)::bigint AS amount_minor
        FROM transactions t
        LEFT JOIN accounts a ON a.id = t.account_id AND a.user_id = t.user_id
        LEFT JOIN payment_profiles pp ON pp.id = t.payment_profile_id AND pp.user_id = t.user_id
        WHERE t.user_id = {_USER_ID}
          AND {_IST_DAYS}
          AND t.type = 'expense'
        GROUP BY key
        ORDER BY amount_minor DESC, key
    """
    with _use(conn) as c, c.cursor(row_factory=dict_row) as cur:
        cur.execute(query, (clerk_user_id, first, last))
        return cur.fetchall()


def get_daily_trend(clerk_user_id: str, first: date, last: date, conn=None) -> list[dict]:
    """One row per IST day from first to last, zero-filled."""
    with _use(conn) as c, c.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"""
            SELECT
                to_char(d, 'YYYY-MM-DD') AS day,
                COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'expense'), 0)::bigint AS expense_minor,
                COALESCE(SUM(t.amount) FILTER (WHERE t.type = 'income'), 0)::bigint AS income_minor
            FROM generate_series(%s::date::timestamp, %s::date::timestamp, interval '1 day') AS d
            LEFT JOIN transactions t
              ON t.user_id = {_USER_ID}
             AND t.occurred_at >= (d AT TIME ZONE 'Asia/Kolkata')
             AND t.occurred_at < ((d + interval '1 day') AT TIME ZONE 'Asia/Kolkata')
            GROUP BY d
            ORDER BY d
            """,
            (first, last, clerk_user_id),
        )
        return cur.fetchall()


def get_budget_spend(clerk_user_id: str, first: date, last: date, category: str | None = None, conn=None) -> list[dict]:
    """Each budget with what was spent on its category between first and last."""
    params = [first, last, clerk_user_id]
    only = ""
    if category is not None:
        only = "AND b.category = %s"
        params.append(category)
    with _use(conn) as c, c.cursor(row_factory=dict_row) as cur:
        cur.execute(
            f"""
            SELECT b.category, b.limit_minor, COALESCE(SUM(t.amount), 0)::bigint AS spent_minor
            FROM budgets b
            LEFT JOIN transactions t
              ON t.user_id = b.user_id AND t.category = b.category AND t.type = 'expense' AND {_IST_DAYS}
            WHERE b.user_id = {_USER_ID} {only}
            GROUP BY b.id
            ORDER BY b.category
            """,
            params,
        )
        return cur.fetchall()


def upsert_budget(clerk_user_id: str, category: str, limit_minor: int) -> None:
    with get_db_connection() as conn:
        conn.execute(
            """
            INSERT INTO budgets (user_id, category, limit_minor)
            SELECT id, %s, %s FROM users WHERE clerk_user_id = %s
            ON CONFLICT (user_id, category) DO UPDATE SET limit_minor = EXCLUDED.limit_minor
            """,
            (category, limit_minor, clerk_user_id),
        )


def delete_budget(clerk_user_id: str, category: str) -> bool:
    with get_db_connection() as conn:
        cur = conn.execute(
            f"DELETE FROM budgets WHERE user_id = {_USER_ID} AND category = %s",
            (clerk_user_id, category),
        )
        return cur.rowcount > 0

def insert_journal_media(transaction_id: int, media_kind: str, mime_type: str | None, file_bytes: bytes) -> dict:
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                INSERT INTO journal_media (transaction_id, media_kind, mime_type, file_bytes)
                VALUES (%s, %s, %s, %s)
                RETURNING *
                """,
                (transaction_id, media_kind, mime_type, file_bytes)
            )
            row = cur.fetchone()
        conn.commit()
        return dict(row)

def reassign_expense_category(user_ref: str, transaction_id: int, new_category: str) -> dict:
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                UPDATE transactions t
                SET category = %s
                FROM users u
                WHERE u.id = t.user_id AND u.clerk_user_id = %s AND t.id = %s
                RETURNING t.id, t.category
                """,
                (new_category, user_ref, transaction_id)
            )
            row = cur.fetchone()
        conn.commit()
        if not row:
            raise ValueError("Transaction not found")
        return dict(row)
