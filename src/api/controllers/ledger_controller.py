from fastapi import APIRouter, Depends, HTTPException, Query, Request

from api.schemas import (
    AccountEditRequest,
    AccountListResponse,
    AddFundsRequest,
    SetDefaultRequest,
    AccountUpsertRequest,
    LedgerBalanceResponse,
    PrimaryFundingRequest,
    LedgerIncomeRequest,
    LedgerOpeningBalanceRequest,
    LedgerPostRequest,
    LedgerPostResponse,
    PaymentProfileListResponse,
    PaymentProfileUpsertRequest,
    LedgerReportResponse,
    LedgerTransactionsResponse,
    LedgerTransferRequest,
)
from api.services import ledger_service
from api.repositories.ledger_repository import get_breakdown, last_days
from api.controllers.web_controller import get_current_user


async def require_owner(request: Request, user: dict = Depends(get_current_user)) -> None:
    """401 without a valid token; 403 if the request names anyone else's user_ref."""
    claimed = [request.path_params.get("user_ref"), *request.query_params.getlist("user_ref")]
    try:
        body = await request.json()
    except ValueError:  # no body, or not JSON: FastAPI's own validation rejects those
        body = None
    if isinstance(body, dict):
        claimed.append(body.get("user_ref"))
    if any(ref is not None and ref != user["user_ref"] for ref in claimed):
        raise HTTPException(status_code=403, detail="You can only access your own data")


# The lock is on the router, so a newly added endpoint is locked by default.
router = APIRouter(prefix="/api/v1/ledger", tags=["ledger"], dependencies=[Depends(require_owner)])


@router.post("/expense", response_model=LedgerPostResponse)
async def post_expense(request: LedgerPostRequest):
    try:
        result = ledger_service.post_expense(
            user_ref=request.user_ref,
            source=request.source,
            description=request.description,
            funding_account_name=request.funding_account_name,
            amount=request.amount,
            external_ref=request.external_ref,
            occurred_at=request.occurred_at,
            category=request.category,
            payment_method=request.payment_method,
            payment_provider=request.payment_provider,
            receipt_account_last4=request.receipt_account_last4,
            receipt_institution_hint=request.receipt_institution_hint,
            bank_hint=request.bank_hint,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return LedgerPostResponse(result=result)


@router.post("/income", response_model=LedgerPostResponse)
async def post_income(request: LedgerIncomeRequest):
    try:
        result = ledger_service.post_income(
            user_ref=request.user_ref,
            source=request.source,
            description=request.description,
            amount=request.amount,
            destination_account_name=request.destination_account_name,
            external_ref=request.external_ref,
            occurred_at=request.occurred_at,
            category=request.category,
            payment_method=request.payment_method,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return LedgerPostResponse(result=result)


@router.post("/transfer", response_model=LedgerPostResponse)
async def post_transfer(request: LedgerTransferRequest):
    try:
        result = ledger_service.post_transfer(
            user_ref=request.user_ref,
            source=request.source,
            description=request.description,
            amount=request.amount,
            from_account_name=request.from_account_name,
            to_account_name=request.to_account_name,
            external_ref=request.external_ref,
            occurred_at=request.occurred_at,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return LedgerPostResponse(result=result)


@router.post("/opening-balance", response_model=LedgerPostResponse)
async def post_opening_balance(request: LedgerOpeningBalanceRequest):
    try:
        result = ledger_service.post_opening_balance(
            user_ref=request.user_ref,
            source=request.source,
            account_name=request.account_name,
            amount=request.amount,
            external_ref=request.external_ref,
            occurred_at=request.occurred_at,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return LedgerPostResponse(result=result)


@router.post("/accounts", response_model=LedgerPostResponse)
async def create_account(request: AccountUpsertRequest):
    try:
        result = ledger_service.create_account(
            user_ref=request.user_ref,
            name=request.name,
            account_type=request.account_type,
            institution_name=request.institution_name,
            account_number_last4=request.account_number_last4,
            opening_balance=request.opening_balance,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return LedgerPostResponse(result=result)


def _found(result):
    if not result:
        raise HTTPException(status_code=404, detail="Account not found")
    return LedgerPostResponse(result=result)


@router.put("/accounts/{user_ref}", response_model=LedgerPostResponse)
async def update_account(user_ref: str, request: AccountEditRequest):
    try:
        result = ledger_service.update_account(
            user_ref, request.account_name, **request.new_data.model_dump()
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _found(result)


@router.delete("/accounts/{user_ref}", response_model=LedgerPostResponse)
async def delete_account(user_ref: str, account_name: str = Query(min_length=1, max_length=200)):
    deleted = ledger_service.delete_account(user_ref, account_name)
    return _found({"name": account_name} if deleted else None)


@router.post("/accounts/{user_ref}/add-funds", response_model=LedgerPostResponse)
async def add_funds(user_ref: str, request: AddFundsRequest):
    try:
        result = ledger_service.add_funds(user_ref, request.account_name, request.amount_cents)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return _found(result)


@router.get("/accounts/{user_ref}", response_model=AccountListResponse)
def list_accounts(user_ref: str):
    accounts = ledger_service.list_accounts(user_ref)
    return AccountListResponse(user_ref=user_ref, accounts=accounts)


@router.post("/primary-funding", response_model=LedgerPostResponse)
async def set_primary_funding(request: PrimaryFundingRequest):
    try:
        result = ledger_service.set_primary_funding_account(
            request.user_ref, request.account_name
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return LedgerPostResponse(result=result)


@router.post("/accounts/{user_ref}/set-default", response_model=LedgerPostResponse)
async def set_default_account_endpoint(user_ref: str, request: SetDefaultRequest):
    """Set an account as the default for its type (cash/bank/credit)."""
    try:
        result = ledger_service.set_default_account(user_ref, request.account_name)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return LedgerPostResponse(result=result)


@router.post("/payment-profiles", response_model=LedgerPostResponse)
async def upsert_payment_profile(request: PaymentProfileUpsertRequest):
    try:
        result = ledger_service.upsert_payment_profile(
            user_ref=request.user_ref,
            provider=request.provider,
            profile_name=request.profile_name,
            linked_account_name=request.linked_account_name,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc
    return LedgerPostResponse(result=result)


@router.get("/payment-profiles/{user_ref}", response_model=PaymentProfileListResponse)
def list_payment_profiles(user_ref: str):
    profiles = ledger_service.list_payment_profiles(user_ref)
    return PaymentProfileListResponse(user_ref=user_ref, profiles=profiles)


@router.get("/reports/weekly/{user_ref}", response_model=LedgerReportResponse)
def get_weekly_report(user_ref: str):
    report = ledger_service.get_weekly_report(user_ref)
    return LedgerReportResponse(user_ref=user_ref, report=report)


@router.get("/reports/monthly/{user_ref}", response_model=LedgerReportResponse)
def get_monthly_report(user_ref: str):
    report = ledger_service.get_monthly_report(user_ref)
    return LedgerReportResponse(user_ref=user_ref, report=report)


@router.get("/reports/breakdown/{user_ref}", response_model=LedgerReportResponse)
def get_breakdown_report(
    user_ref: str,
    period: str = Query(default="month", pattern="^(week|month)$"),
    group_by: str = Query(default="account", pattern="^(account|payment_method|category)$"),
):
    days = 7 if period == "week" else 30
    rows = get_breakdown(user_ref, *last_days(days), group_by=group_by)
    report = {"period": period, "group_by": group_by, "rows": rows}
    return LedgerReportResponse(user_ref=user_ref, report=report)


@router.get("/transactions/{user_ref}", response_model=LedgerTransactionsResponse)
def get_transactions(user_ref: str, limit: int = 50, offset: int = 0):
    result = ledger_service.get_transactions(user_ref=user_ref, limit=limit, offset=offset)
    return LedgerTransactionsResponse(user_ref=user_ref, result=result)
