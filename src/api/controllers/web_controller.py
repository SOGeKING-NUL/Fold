"""
Web Dashboard API Controller
==============================
Clerk-authenticated endpoints that the Next.js frontend calls.
All routes live under /api/v1/web/.

Auth flow (simple):
  1. Frontend signs in via Clerk (handled entirely by @clerk/nextjs).
  2. Frontend calls our API with: Authorization: Bearer <clerk-jwt>
  3. We verify the JWT, find-or-create the user in our DB, and proceed.

That's it — one auth system, no cookies, no magic links.
"""

import logging
from datetime import date
from typing import Literal
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from starlette.concurrency import run_in_threadpool

from api.middleware.clerk_auth import clerk_auth
from api.repositories.user_repository import ensure_user
from api.schemas import BudgetRequest, TransactionPatch
from api.services import ledger_service

_logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/web", tags=["web-dashboard"])

# ── Shared auth dependency ─────────────────────────────────────────────
# Every endpoint below uses this. It:
#   1. Reads the Authorization header
#   2. Verifies the Clerk JWT
#   3. Creates the user in our DB if they don't exist yet
#   4. Returns a dict with user_ref and clerk_user_id

async def get_current_user(request: Request) -> dict:
    """
    Dependency: verify the Clerk JWT and return user info.

    Returns:
        {
            "user_ref": "user_2abc...",    # our DB identifier
            "clerk_user_id": "user_2abc...",
            "email": "...",
            "full_name": "...",
        }
    """
    # Step 1: Verify the Clerk JWT from the Authorization header
    user_info = await clerk_auth.get_current_user(request)
    if not user_info:
        raise HTTPException(status_code=401, detail="Not authenticated")

    # Step 2: Find or create the user in our database
    user = await run_in_threadpool(
        ensure_user,
        clerk_user_id=user_info["clerk_user_id"],
        email=user_info.get("email"),
        full_name=user_info.get("full_name"),
        avatar_url=user_info.get("avatar_url"),
    )

    return {
        "user_ref": user_info["clerk_user_id"],
        "clerk_user_id": user_info["clerk_user_id"],
        "user_id": user["id"],
        "email": user.get("email"),
        "full_name": user.get("full_name"),
    }


# ═══════════════════════════════════════════════════════════════════════
# Auth Endpoints
# ═══════════════════════════════════════════════════════════════════════

@router.get("/auth/me")
async def auth_me(user: dict = Depends(get_current_user)):
    """
    Return the current user's info.

    The frontend calls this on page load to get the user_ref
    needed for other API calls (accounts, transactions, etc.).
    """
    return {
        "user_ref": user["user_ref"],
        "email": user.get("email"),
        "full_name": user.get("full_name"),
    }


# ═══════════════════════════════════════════════════════════════════════
# Dashboard
# ═══════════════════════════════════════════════════════════════════════

@router.get("/dashboard")
def get_dashboard(
    user: dict = Depends(get_current_user),
    period: str = Query(default="monthly", pattern="^(weekly|monthly|quarterly)$"),
):
    """
    Single composite endpoint for the reports dashboard.
    Returns summary totals, breakdowns, trends, budgets, balances, and recent transactions.
    """
    return ledger_service.get_dashboard(user["user_ref"], period)


# ═══════════════════════════════════════════════════════════════════════
# Transactions
# ═══════════════════════════════════════════════════════════════════════

def transaction_filters(
    q: str | None = None,
    category: str | None = None,
    type: Literal["income", "expense", "transfer", "opening_balance"] | None = None,
    from_day: date | None = Query(default=None, alias="from"),
    to_day: date | None = Query(default=None, alias="to"),
) -> dict:
    """Query filters shared by the list and the CSV export. Days are IST."""
    return {"q": q, "category": category, "type": type, "from": from_day, "to": to_day}


@router.get("/transactions")
def get_transactions(
    user: dict = Depends(get_current_user),
    filters: dict = Depends(transaction_filters),
    limit: int = Query(default=50, ge=1, le=200),
    offset: int = Query(default=0, ge=0),
):
    return ledger_service.search_transactions(user["user_ref"], limit, offset, filters)


@router.get("/transactions/export.csv")
def export_transactions(
    user: dict = Depends(get_current_user),
    filters: dict = Depends(transaction_filters),
):
    return Response(
        ledger_service.export_transactions_csv(user["user_ref"], filters),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": 'attachment; filename="fold-transactions.csv"'},
    )


@router.patch("/transactions/{transaction_id}")
def update_transaction(
    transaction_id: int,
    patch: TransactionPatch,
    user: dict = Depends(get_current_user),
):
    try:
        transaction = ledger_service.update_transaction(user["user_ref"], transaction_id, patch)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not transaction:
        raise HTTPException(status_code=404, detail="Transaction not found")
    return {"transaction": transaction}


@router.delete("/transactions/{transaction_id}")
def delete_transaction(transaction_id: int, user: dict = Depends(get_current_user)):
    try:
        deleted = ledger_service.delete_transaction(user["user_ref"], transaction_id)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    if not deleted:
        raise HTTPException(status_code=404, detail="Transaction not found")
    return {"status": "deleted", "id": transaction_id}


# ═══════════════════════════════════════════════════════════════════════
# Budgets
# ═══════════════════════════════════════════════════════════════════════

@router.get("/budgets")
def list_budgets(user: dict = Depends(get_current_user)):
    return {"budgets": ledger_service.get_budgets(user["user_ref"])}


@router.put("/budgets/{category}")
def set_budget(category: str, body: BudgetRequest, user: dict = Depends(get_current_user)):
    try:
        budget = ledger_service.set_budget(user["user_ref"], category, body.limit_minor)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return {"budget": budget}


@router.delete("/budgets/{category}")
def delete_budget(category: str, user: dict = Depends(get_current_user)):
    if not ledger_service.delete_budget(user["user_ref"], category):
        raise HTTPException(status_code=404, detail="No budget is set for that category")
    return {"status": "deleted"}
