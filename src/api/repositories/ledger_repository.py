import logging
from contextlib import contextmanager, nullcontext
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


def _reader(conn):
    """The caller's connection, or an autocommit one: for a single statement."""
    return get_read_connection() if conn is None else nullcontext(conn)


def _fetch(query: tuple) -> list[dict]:
    with get_read_connection() as conn, conn.cursor(row_factory=dict_row) as cur:
        cur.execute(*query)
        return cur.fetchall()


def fetch_together(*queries: tuple) -> list[list[dict]]:
    """
    Several (sql, params) SELECTs in one round trip. Pipeline mode works through
    PgBouncer's transaction mode, and executemany already relies on it.
    """
    with get_read_connection() as conn:
        with conn.pipeline():
            cursors = [conn.cursor(row_factory=dict_row).execute(*query) for query in queries]
        # Read after the pipeline closes: fetching inside it costs a second round trip.
        return [cur.fetchall() for cur in cursors]


def get_funding_context(clerk_user_id: str) -> dict | None:
    """The user with their accounts and UPI links, in one round trip. None if there is no such user."""
    query = """
        SELECT u.id, u.default_account_id,
            (SELECT COALESCE(json_agg(a ORDER BY a.name), '[]')
             FROM accounts a WHERE a.user_id = u.id) AS accounts,
            (SELECT COALESCE(json_agg(pp ORDER BY pp.id), '[]')
             FROM payment_profiles pp WHERE pp.user_id = u.id) AS payment_profiles
        FROM users u
        WHERE u.clerk_user_id = %s
    """
    rows = _fetch((query, (clerk_user_id,)))
    return rows[0] if rows else None


def get_or_create_account(
    user_id: int,
    name: str,
    account_type: str,
    institution_name: str | None = None,
    account_number_last4: str | None = None,
) -> dict:
    with get_read_connection() as conn, conn.cursor(row_factory=dict_row) as cur:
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

def set_account_as_default(user_id: int, account_id: int) -> dict:
    """Set an account as the default for its type."""
    query = """
        UPDATE accounts SET is_default = (id = %s)
        WHERE user_id = %s
          AND account_type = (SELECT account_type FROM accounts WHERE id = %s AND user_id = %s)
        RETURNING *
    """
    rows = _fetch((query, (account_id, user_id, account_id, user_id)))
    account = next((row for row in rows if row["id"] == account_id), None)
    if not account:
        raise ValueError("Account not found")
    return account

def accounts_query(clerk_user_id: str) -> tuple:
    return (
        """
        SELECT a.*
        FROM users u
        JOIN accounts a ON a.user_id = u.id
        WHERE u.clerk_user_id = %s
        ORDER BY a.name
        """,
        (clerk_user_id,),
    )


def list_accounts(clerk_user_id: str) -> list[dict]:
    return _fetch(accounts_query(clerk_user_id))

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
        # The usual case in one statement: the UPDATE locks the row and re-checks the
        # balance after any concurrent writer.
        cur.execute(
            "UPDATE accounts SET balance = balance + %s "
            "WHERE id = %s AND (account_type = 'credit' OR balance + %s >= 0) RETURNING id",
            (amount_delta, account_id, amount_delta),
        )
        if cur.fetchone():
            return
        # Refused: lock the row to say why.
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
    if type != "transfer":
        # One statement, so it needs no BEGIN or COMMIT. The guarded UPDATE locks the
        # account and re-checks the balance after any concurrent writer.
        with _reader(conn) as c, c.cursor(row_factory=dict_row) as cur:
            cur.execute(
                """
                WITH moved AS (
                    UPDATE accounts SET balance = balance + %(delta)s
                    WHERE id = %(account_id)s
                      AND user_id = (SELECT id FROM users WHERE clerk_user_id = %(ref)s)
                      AND (account_type = 'credit' OR balance + %(delta)s >= 0)
                    RETURNING user_id
                )
                INSERT INTO transactions (
                    user_id, amount, type, category, description,
                    account_id, to_account_id, payment_profile_id, source, occurred_at
                )
                SELECT user_id, %(amount)s, %(type)s, %(category)s, %(description)s,
                    %(account_id)s, %(to_account_id)s, %(payment_profile_id)s, %(source)s,
                    COALESCE(%(occurred_at)s, NOW())
                FROM moved
                RETURNING *
                """,
                {
                    "ref": clerk_user_id, "amount": amount, "type": type, "category": category,
                    "description": description, "account_id": account_id,
                    "to_account_id": to_account_id, "payment_profile_id": payment_profile_id,
                    "source": source, "occurred_at": occurred_at,
                    "delta": _balance_effects(type, amount, account_id, None).get(account_id, 0),
                },
            )
            if row := cur.fetchone():
                return row

    # A transfer, or nothing was written: step by step, which also says why not.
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
    """The account, its opening balance row and the first default, in one statement."""
    with get_read_connection() as conn, conn.cursor(row_factory=dict_row) as cur:
        cur.execute(
            """
            WITH account AS (
                INSERT INTO accounts
                    (user_id, name, account_type, institution_name, account_number_last4, balance)
                SELECT id, %(name)s, %(type)s, %(institution)s, %(last4)s, %(opening)s
                FROM users WHERE clerk_user_id = %(ref)s
                ON CONFLICT (user_id, name) DO NOTHING
                RETURNING *
            ), first_default AS (
                UPDATE users SET default_account_id = account.id FROM account
                WHERE users.id = account.user_id AND users.default_account_id IS NULL
            ), opening_row AS (
                INSERT INTO transactions
                    (user_id, amount, type, category, description, account_id, source)
                SELECT user_id, balance, 'opening_balance', 'opening_balance',
                    %(description)s, id, 'account_creation'
                FROM account WHERE balance <> 0
            )
            SELECT * FROM account
            """,
            {
                "ref": clerk_user_id, "name": name, "type": account_type,
                "institution": institution_name, "last4": account_number_last4,
                "opening": opening_minor, "description": f"Opening balance for {name}",
            },
        )
        account = cur.fetchone()
    if not account:
        raise _name_taken(name)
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
    with get_read_connection() as conn:
        cur = conn.execute(
            f"DELETE FROM accounts WHERE user_id = {_USER_ID} AND name = %s",
            (clerk_user_id, account_name),
        )
        return cur.rowcount > 0

def create_payment_profile(user_id: int, provider: str, profile_name: str, linked_account_id: int) -> dict:
    query = """
        INSERT INTO payment_profiles (user_id, provider, profile_name, linked_account_id)
        VALUES (%s, %s, %s, %s)
        ON CONFLICT (user_id, provider, profile_name) DO UPDATE
        SET linked_account_id = EXCLUDED.linked_account_id
        RETURNING *
    """
    return _fetch((query, (user_id, provider.lower(), profile_name, linked_account_id)))[0]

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


def transactions_query(
    clerk_user_id: str,
    limit: int | None = 50,
    offset: int = 0,
    filters: dict | None = None,
    largest_first: bool = False,
) -> tuple:
    """limit=None returns every matching row."""
    where, params = _filter_sql(clerk_user_id, filters or {})
    order = "t.amount DESC, t.occurred_at DESC" if largest_first else "t.occurred_at DESC"
    return (
        f"{_TXN_SELECT} WHERE {where} ORDER BY {order}, t.id DESC LIMIT %s OFFSET %s",
        (*params, limit, offset),
    )


def get_transactions(clerk_user_id: str, **options) -> list[dict]:
    """See transactions_query for the options."""
    return _fetch(transactions_query(clerk_user_id, **options))


def count_query(clerk_user_id: str, filters: dict | None = None) -> tuple:
    where, params = _filter_sql(clerk_user_id, filters or {})
    return f"SELECT COUNT(*) AS total FROM transactions t WHERE {where}", params


def _lock_transaction(cur, clerk_user_id: str, transaction_id: int) -> dict | None:
    cur.execute(
        f"SELECT * FROM transactions WHERE id = %s AND user_id = {_USER_ID} FOR UPDATE",
        (transaction_id, clerk_user_id),
    )
    return cur.fetchone()


def _update_returning(cur, columns: list, changes: dict, where: str, params: tuple) -> dict | None:
    """Update one transaction and read it back with its names, in one statement."""
    assignments = ", ".join(f"{c} = %s" for c in columns)
    cur.execute(
        f"WITH changed AS (UPDATE transactions SET {assignments} WHERE {where} RETURNING *) "
        + _TXN_SELECT.replace("FROM transactions t", "FROM changed t"),
        (*(changes[c] for c in columns), *params),
    )
    return cur.fetchone()


def update_transaction(clerk_user_id: str, transaction_id: int, changes: dict) -> dict | None:
    """
    `changes` maps column names (description, category, amount, occurred_at) to new values.
    Returns None if the user has no such transaction.
    """
    columns = [c for c in ("description", "category", "amount", "occurred_at") if c in changes]
    if columns and "amount" not in columns:
        # No balance moves, so one statement does it. A miss or a refusal writes
        # nothing and falls through to find out which.
        where = f"id = %s AND user_id = {_USER_ID}"
        if "category" in columns:
            where += " AND type NOT IN ('transfer', 'opening_balance')"
        with get_read_connection() as conn, conn.cursor(row_factory=dict_row) as cur:
            if row := _update_returning(cur, columns, changes, where, (transaction_id, clerk_user_id)):
                return row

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
                return _update_returning(cur, columns, changes, "id = %s", (transaction_id,))
            cur.execute(f"{_TXN_SELECT} WHERE t.id = %s", (transaction_id,))
            return cur.fetchone()


def delete_transaction(clerk_user_id: str, transaction_id: int) -> bool:
    with get_db_connection() as conn:
        with conn.cursor(row_factory=dict_row) as cur:
            # The DELETE locks the row; a refused balance change below rolls it back.
            cur.execute(
                f"DELETE FROM transactions WHERE id = %s AND user_id = {_USER_ID} RETURNING *",
                (transaction_id, clerk_user_id),
            )
            old = cur.fetchone()
            if not old:
                return False
            if old["affects_balance"]:
                effects = _balance_effects(
                    old["type"], old["amount"], old["account_id"], old["to_account_id"]
                )
                _apply_effects({k: -v for k, v in effects.items()}, conn)
        return True


def summary_query(clerk_user_id: str, first: date, last: date) -> tuple:
    return (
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


def get_report_window_summary(clerk_user_id: str, first: date, last: date) -> dict:
    return _fetch(summary_query(clerk_user_id, first, last))[0]


def breakdown_query(clerk_user_id: str, first: date, last: date, group_by: str) -> tuple:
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
    return query, (clerk_user_id, first, last)


def get_breakdown(clerk_user_id: str, first: date, last: date, group_by: str) -> list[dict]:
    return _fetch(breakdown_query(clerk_user_id, first, last, group_by))


def daily_trend_query(clerk_user_id: str, first: date, last: date) -> tuple:
    """One row per IST day from first to last, zero-filled."""
    return (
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


def budget_spend_query(clerk_user_id: str, first: date, last: date, category: str | None = None) -> tuple:
    """Each budget with what was spent on its category between first and last."""
    params = [first, last, clerk_user_id]
    only = ""
    if category is not None:
        only = "AND b.category = %s"
        params.append(category)
    return (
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


def get_budget_spend(clerk_user_id: str, first: date, last: date, category: str | None = None) -> list[dict]:
    return _fetch(budget_spend_query(clerk_user_id, first, last, category))


def upsert_budget(clerk_user_id: str, category: str, limit_minor: int) -> None:
    with get_read_connection() as conn:
        conn.execute(
            """
            INSERT INTO budgets (user_id, category, limit_minor)
            SELECT id, %s, %s FROM users WHERE clerk_user_id = %s
            ON CONFLICT (user_id, category) DO UPDATE SET limit_minor = EXCLUDED.limit_minor
            """,
            (category, limit_minor, clerk_user_id),
        )


def delete_budget(clerk_user_id: str, category: str) -> bool:
    with get_read_connection() as conn:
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
