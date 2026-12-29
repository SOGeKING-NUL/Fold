"""Database side of the bank statement import."""

from collections import Counter
from datetime import date, datetime, time, timedelta, timezone

from api.db.connection import get_read_connection

IST = timezone(timedelta(hours=5, minutes=30))


def count_existing(user_id: int, first: date, last: date) -> Counter:
    """How many transactions the user already has per (IST day, paise, type)."""
    with get_read_connection() as conn:
        rows = conn.execute(
            """
            SELECT (occurred_at AT TIME ZONE 'Asia/Kolkata')::date, amount, type, COUNT(*)
            FROM transactions
            WHERE user_id = %s AND occurred_at >= %s AND occurred_at < %s
            GROUP BY 1, 2, 3
            """,
            (
                user_id,
                datetime.combine(first, time(), IST),
                datetime.combine(last + timedelta(days=1), time(), IST),
            ),
        ).fetchall()
    return Counter({(day, amount, kind): count for day, amount, kind, count in rows})


def insert_statement_rows(user_id: int, account_id: int, rows: list) -> bool:
    """
    All rows or none, in one statement. Balances are left alone: the account's current
    balance already includes this history. False if the account is not the user's.
    """
    with get_read_connection() as conn:
        found = conn.execute(
            """
            WITH mine AS (
                SELECT id FROM accounts WHERE id = %s AND user_id = %s FOR SHARE
            ), imported AS (
                INSERT INTO transactions
                    (user_id, amount, type, category, description, account_id,
                     source, occurred_at, affects_balance)
                SELECT %s, r.amount, r.type, r.category, r.description, mine.id,
                    'statement', r.occurred_at, FALSE
                FROM mine, unnest(%s::bigint[], %s::text[], %s::text[], %s::text[], %s::timestamptz[])
                    WITH ORDINALITY AS r(amount, type, category, description, occurred_at, n)
                ORDER BY r.n
            )
            SELECT 1 FROM mine
            """,
            (
                account_id, user_id, user_id,
                [row.amount_minor for row in rows],
                [row.type for row in rows],
                [row.category for row in rows],
                [row.description for row in rows],
                [datetime.combine(row.date, time(12), IST) for row in rows],
            ),
        ).fetchone()
    return found is not None
