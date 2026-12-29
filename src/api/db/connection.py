import os
import time
import logging
import threading
from contextlib import contextmanager
import psycopg
from psycopg_pool import ConnectionPool
from api.config import get_settings

_logger = logging.getLogger(__name__)

# Cache the settings object so we don't re-parse .env on every connection
_cached_settings = None

def _get_cached_settings():
    global _cached_settings
    if _cached_settings is None:
        _cached_settings = get_settings()
    return _cached_settings

# The database suspends when idle and drops its connections, so one that has sat
# longer than this is tested before use. Testing every time costs a round trip.
# Wall clock on purpose: a monotonic one can stop while the host is paused.
_IDLE_CHECK_SECONDS = 60

_pool: ConnectionPool | None = None
_pool_lock = threading.Lock()


def _mark_used(conn) -> None:
    conn._idle_since = time.time()


def _check_if_idle(conn) -> None:
    if time.time() - conn._idle_since <= _IDLE_CHECK_SECONDS:
        return
    try:
        ConnectionPool.check_connection(conn)
    except psycopg.Error:
        # The others sat idle as long: replace them all now, or each one fails
        # in turn with a growing pause between them until the timeout.
        _pool.drain()
        raise


def _get_pool() -> ConnectionPool:
    global _pool
    with _pool_lock:
        if _pool is None:
            _pool = ConnectionPool(
                _get_cached_settings().database_url,
                min_size=2,
                max_size=10,
                timeout=15,
                # Bounds the retry backoff (default 300s), so the pool recovers
                # soon after the network or database comes back.
                reconnect_timeout=30,
                # No prepared statements: the host may be a transaction pooler.
                # Keepalives let the OS spot a socket that died while the machine slept.
                kwargs={
                    "connect_timeout": 10,
                    "prepare_threshold": None,
                    "keepalives_idle": 30,
                    "keepalives_interval": 5,
                },
                configure=_mark_used,
                check=_check_if_idle,
                open=True,
            )
        return _pool


def close_pool() -> None:
    global _pool
    with _pool_lock:
        if _pool is not None:
            _pool.close()
            _pool = None


@contextmanager
def get_db_connection():
    """A pooled connection that commits on success and rolls back on error."""
    with _get_pool().connection() as conn:
        try:
            yield conn
        finally:
            _mark_used(conn)


@contextmanager
def get_read_connection():
    """
    For a single statement, or independent reads: autocommit skips the BEGIN and COMMIT
    round trips. One statement is its own transaction. Not for writes of several statements.
    """
    with get_db_connection() as conn:
        conn.autocommit = True
        try:
            yield conn
        finally:
            if not conn.closed:
                conn.autocommit = False


# True once the script below has run. It runs as one transaction, so its later
# additions stand for all of it. Anything new added to the script must be added here.
_SCHEMA_IS_CURRENT = """
    SELECT to_regclass('budgets') IS NOT NULL AND EXISTS (
        SELECT 1 FROM pg_attribute
        WHERE attrelid = to_regclass('transactions') AND attname = 'affects_balance'
          AND NOT attisdropped
    )
"""


def ensure_schema() -> None:
    """Create all tables and indexes if they don't exist."""
    # One cheap read on most starts, instead of DDL whose ALTER locks the table.
    with get_read_connection() as conn:
        if conn.execute(_SCHEMA_IS_CURRENT).fetchone()[0]:
            return

    _logger.info("Initializing database schema...")
    start = time.time()

    with get_db_connection() as conn:
        with conn.cursor() as cur:
            cur.execute("""
                CREATE TABLE IF NOT EXISTS users (
                    id BIGSERIAL PRIMARY KEY,
                    clerk_user_id TEXT UNIQUE NOT NULL,
                    email TEXT,
                    full_name TEXT,
                    avatar_url TEXT,
                    default_account_id BIGINT,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                CREATE INDEX IF NOT EXISTS idx_users_clerk_id ON users(clerk_user_id);
                CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

                CREATE TABLE IF NOT EXISTS accounts (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    name TEXT NOT NULL,
                    account_type TEXT NOT NULL CHECK (account_type IN ('cash', 'bank', 'credit')),
                    balance BIGINT NOT NULL DEFAULT 0,
                    institution_name TEXT,
                    account_number_last4 TEXT,
                    is_default BOOLEAN NOT NULL DEFAULT FALSE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE(user_id, name),
                    CONSTRAINT positive_balance_non_credit CHECK (
                        account_type = 'credit' OR balance >= 0
                    )
                );

                CREATE INDEX IF NOT EXISTS idx_accounts_user_id ON accounts(user_id);
                CREATE INDEX IF NOT EXISTS idx_accounts_user_name ON accounts(user_id, name);
                CREATE INDEX IF NOT EXISTS idx_accounts_is_default ON accounts(is_default);

                -- Foreign key for default_account_id on users
                DO $$
                BEGIN
                    IF NOT EXISTS (
                        SELECT 1 FROM pg_constraint WHERE conname = 'fk_default_account'
                    ) THEN
                        ALTER TABLE users ADD CONSTRAINT fk_default_account
                        FOREIGN KEY (default_account_id) REFERENCES accounts(id) ON DELETE SET NULL;
                    END IF;
                END $$;

                CREATE TABLE IF NOT EXISTS payment_profiles (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    profile_name TEXT NOT NULL,
                    provider TEXT NOT NULL,
                    linked_account_id BIGINT NOT NULL REFERENCES accounts(id) ON DELETE CASCADE,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    UNIQUE(user_id, provider, profile_name)
                );

                CREATE INDEX IF NOT EXISTS idx_payment_profiles_user_id ON payment_profiles(user_id);
                CREATE INDEX IF NOT EXISTS idx_payment_profiles_provider ON payment_profiles(user_id, provider);

                CREATE TABLE IF NOT EXISTS transactions (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    amount BIGINT NOT NULL,
                    type TEXT NOT NULL CHECK (type IN ('income', 'expense', 'transfer', 'opening_balance')),
                    category TEXT NOT NULL,
                    description TEXT,
                    account_id BIGINT REFERENCES accounts(id) ON DELETE SET NULL,
                    to_account_id BIGINT REFERENCES accounts(id) ON DELETE SET NULL,
                    payment_profile_id BIGINT REFERENCES payment_profiles(id) ON DELETE SET NULL,
                    source TEXT NOT NULL,
                    occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                CREATE INDEX IF NOT EXISTS idx_transactions_user_id ON transactions(user_id);
                CREATE INDEX IF NOT EXISTS idx_transactions_occurred_at ON transactions(occurred_at DESC);
                CREATE INDEX IF NOT EXISTS idx_transactions_type ON transactions(type);
                CREATE INDEX IF NOT EXISTS idx_transactions_user_occurred ON transactions(user_id, occurred_at DESC);
                CREATE INDEX IF NOT EXISTS idx_transactions_account_id ON transactions(account_id);
                CREATE INDEX IF NOT EXISTS idx_transactions_category ON transactions(category);

                CREATE TABLE IF NOT EXISTS journal_media (
                    id BIGSERIAL PRIMARY KEY,
                    transaction_id BIGINT NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
                    media_kind TEXT NOT NULL CHECK (media_kind IN ('image', 'audio')),
                    mime_type TEXT,
                    file_bytes BYTEA NOT NULL,
                    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
                );

                -- FALSE for imported statement rows: they never moved a balance.
                ALTER TABLE transactions
                    ADD COLUMN IF NOT EXISTS affects_balance BOOLEAN NOT NULL DEFAULT TRUE;

                CREATE TABLE IF NOT EXISTS budgets (
                    id BIGSERIAL PRIMARY KEY,
                    user_id BIGINT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
                    category TEXT NOT NULL,
                    limit_minor BIGINT NOT NULL CHECK (limit_minor > 0),
                    UNIQUE(user_id, category)
                );
            """)
        conn.commit()

    elapsed = time.time() - start
    _logger.info(f"Schema initialized in {elapsed:.2f}s")

def run_migrations() -> None:
    ensure_schema()
