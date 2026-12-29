import logging
from functools import lru_cache
from typing import Optional
from api.db.connection import get_db_connection

_logger = logging.getLogger(__name__)

def get_or_create_user_from_clerk(
    clerk_user_id: str,
    email: Optional[str] = None,
    full_name: Optional[str] = None,
    avatar_url: Optional[str] = None,
) -> dict:
    """
    Get existing user by Clerk ID or create a new one.
    Returns user dict with id and clerk_user_id.
    """
    # One statement, so two first requests arriving together cannot both insert.
    with get_db_connection() as conn:
        row = conn.execute(
            """
            INSERT INTO users (clerk_user_id, email, full_name, avatar_url)
            VALUES (%s, %s, %s, %s)
            ON CONFLICT (clerk_user_id) DO UPDATE
            SET email = COALESCE(EXCLUDED.email, users.email),
                full_name = COALESCE(EXCLUDED.full_name, users.full_name),
                avatar_url = COALESCE(EXCLUDED.avatar_url, users.avatar_url),
                updated_at = NOW()
            RETURNING id, clerk_user_id, email, full_name, avatar_url, default_account_id
            """,
            (clerk_user_id, email, full_name, avatar_url),
        ).fetchone()
    keys = ("id", "clerk_user_id", "email", "full_name", "avatar_url", "default_account_id")
    return dict(zip(keys, row))

@lru_cache(maxsize=1024)
def ensure_user(
    clerk_user_id: str,
    email: Optional[str] = None,
    full_name: Optional[str] = None,
    avatar_url: Optional[str] = None,
) -> dict:
    """
    get_or_create_user_from_clerk, once per process for each set of token fields.
    For the auth dependencies only: default_account_id here can be stale.
    """
    return get_or_create_user_from_clerk(clerk_user_id, email, full_name, avatar_url)

def get_user_by_clerk_id(clerk_user_id: str) -> Optional[dict]:
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                SELECT id, clerk_user_id, email, full_name, avatar_url, default_account_id
                FROM users
                WHERE clerk_user_id = %s
                """,
                (clerk_user_id,)
            )
            row = cur.fetchone()
            if not row:
                return None
            return {
                "id": row[0],
                "clerk_user_id": row[1],
                "email": row[2],
                "full_name": row[3],
                "avatar_url": row[4],
                "default_account_id": row[5],
            }

def set_default_account(clerk_user_id: str, account_id: int):
    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE users SET default_account_id = %s WHERE clerk_user_id = %s
                """,
                (account_id, clerk_user_id)
            )
            conn.commit()
