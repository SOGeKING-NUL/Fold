"""Database side of the bank statement import."""

from collections import Counter
from datetime import date, datetime, time, timedelta, timezone

from api.db.connection import get_db_connection

IST = timezone(timedelta(hours=5, minutes=30))


def count_existing(user_id: int, first: date, last: date) -> Counter:
    """How many transactions the user already has per (IST day, paise, type)."""
    with get_db_connection() as conn:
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
    All rows or none. Balances are left alone: the account's current balance
    already includes this history. False if the account is not the user's.
    """
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                "SELECT 1 FROM accounts WHERE id = %s AND user_id = %s FOR SHARE",
                (account_id, user_id),
            )
            if not cur.fetchone():
                return False
            cur.executemany(
                """
                INSERT INTO transactions
                    (user_id, amount, type, category, description, account_id,
                     source, occurred_at, affects_balance)
                VALUES (%s, %s, %s, %s, %s, %s, 'statement', %s, FALSE)
                """,
                [
                    (
                        user_id, row.amount_minor, row.type, row.category, row.description,
                        account_id, datetime.combine(row.date, time(12), IST),
                    )
                    for row in rows
                ],
            )
        conn.commit()
    return True
