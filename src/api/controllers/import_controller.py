"""
Bank statement PDF import, under /api/v1/web/import/.

The PDF is read in memory and never written to disk, logged or sent anywhere.
Narrations, amounts and the password must stay out of the logs.
"""

import datetime as dt
import logging
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, Field
from starlette.concurrency import run_in_threadpool
from starlette.datastructures import UploadFile
from starlette.formparsers import MultiPartException, MultiPartParser

from api.config import get_settings
from api.controllers.web_controller import get_current_user
from api.repositories.import_repository import IST, count_existing, insert_statement_rows
from api.schemas import CATEGORIES
from statements.parser import UNREADABLE, StatementError, parse_statement

_logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/web/import", tags=["web-import"])

MAX_BYTES = 10 * 1024 * 1024
_BODY_LIMIT = MAX_BYTES + 64 * 1024  # the file plus the multipart wrapping
_TOO_BIG = "This PDF is larger than 10 MB."
_NOT_PDF = "Upload a PDF file."
_NO_ROWS = "No transactions found in this PDF."
_INCOME_CATEGORY = "income"  # what ledger_service.post_income stores
_FALLBACK_CATEGORY = "shopping"  # nlp.inference.FALLBACK_CATEGORY, which needs torch to import


def _categorize(descriptions: list[str]) -> list[str]:
    """Category head of the local classifier, in batches."""
    if not descriptions:
        return []
    try:
        from api.controllers.extraction_controller import get_nlp
        import torch

        nlp = get_nlp()
        labels = nlp.v3_label_maps.get("category", {})
        found = []
        for i in range(0, len(descriptions), 32):
            inputs = nlp.tokenizer(
                descriptions[i:i + 32],
                return_tensors="pt", truncation=True, max_length=128, padding=True,
            )
            with torch.no_grad():
                best = nlp.model(**inputs)["logits_cat"].argmax(dim=1).tolist()
            found += [labels.get(str(label), _FALLBACK_CATEGORY) for label in best]
        return [c if c in CATEGORIES else _FALLBACK_CATEGORY for c in found]
    except Exception as exc:
        _logger.warning("Category model unavailable (%s)", type(exc).__name__)
        return [_FALLBACK_CATEGORY] * len(descriptions)


def _problem(day: dt.date, amount_minor: int) -> str | None:
    """Why a row cannot be saved, if it cannot."""
    today = dt.datetime.now(IST).date()
    if day > today:
        return "the date is in the future"
    if day < today - dt.timedelta(days=3653):
        return "the date is more than 10 years old"
    cap = get_settings().max_transaction_inr
    if amount_minor > cap * 100:
        return f"the amount is above the ₹{cap:,.0f} limit"
    return None


# ── Preview ────────────────────────────────────────────────────────────

async def _read_form(request: Request):
    """Parse the upload in memory, giving up as soon as it is too large."""
    if not request.headers.get("content-type", "").startswith("multipart/form-data"):
        raise HTTPException(400, _NOT_PDF)
    body = bytearray()
    async for chunk in request.stream():
        body += chunk
        if len(body) > _BODY_LIMIT:
            raise HTTPException(413, _TOO_BIG)

    async def replay():
        yield bytes(body)

    parser = MultiPartParser(request.headers, replay(), max_files=1, max_fields=1, max_part_size=4096)
    parser.spool_max_size = _BODY_LIMIT  # otherwise Starlette spills files over 1 MB to disk
    try:
        return await parser.parse()
    except MultiPartException:
        raise HTTPException(400, _NOT_PDF) from None


def _preview(data: bytes, password: str | None, user_id: int) -> dict:
    try:
        parsed, skipped = parse_statement(data, password)
    except StatementError as exc:
        raise HTTPException(400, str(exc)) from None
    except Exception as exc:  # the message or traceback could quote the statement
        _logger.warning("Statement parsing failed (%s)", type(exc).__name__)
        raise HTTPException(400, UNREADABLE) from None

    rows = []
    for row in parsed:
        if _problem(row["date"], row["amount_minor"]):
            skipped.append(
                f"{row['date']} {row['description']} {row['amount_minor'] / 100:,.2f}"
            )
        else:
            rows.append(row)
    if not rows:
        raise HTTPException(400, _NO_ROWS)

    existing = count_existing(user_id, min(r["date"] for r in rows), max(r["date"] for r in rows))
    guesses = iter(_categorize([r["description"] for r in rows if r["type"] == "expense"]))
    for row in rows:
        row["category"] = next(guesses) if row["type"] == "expense" else _INCOME_CATEGORY
        key = (row["date"], row["amount_minor"], row["type"])
        row["duplicate"] = existing[key] > 0
        existing[key] -= 1  # one stored transaction only explains one row
        row["date"] = row["date"].isoformat()
    return {"rows": rows, "skipped_lines": skipped}


@router.post("/statement")
async def preview_statement(request: Request, user: dict = Depends(get_current_user)):
    """Read a statement and return its rows for review. Saves nothing."""
    form = await _read_form(request)
    upload, password = form.get("file"), form.get("password")
    if not isinstance(upload, UploadFile):
        raise HTTPException(400, _NOT_PDF)
    data = await upload.read()
    if len(data) > MAX_BYTES:
        raise HTTPException(413, _TOO_BIG)
    if not data.startswith(b"%PDF-"):
        raise HTTPException(400, _NOT_PDF)
    password = password if isinstance(password, str) else None
    return await run_in_threadpool(_preview, data, password, user["user_id"])


# ── Commit ─────────────────────────────────────────────────────────────

class ImportRow(BaseModel):
    date: dt.date
    description: str = Field(max_length=500)
    amount_minor: int = Field(gt=0)
    type: Literal["income", "expense"]
    category: str


class ImportRequest(BaseModel):
    account_id: int = Field(gt=0, lt=2**63)
    rows: list[ImportRow] = Field(min_length=1, max_length=5000)


@router.post("/commit")
def commit_statement(body: ImportRequest, user: dict = Depends(get_current_user)):
    """Save reviewed rows, all or none. Account balances are not changed."""
    for number, row in enumerate(body.rows, 1):
        problem = _problem(row.date, row.amount_minor)
        if not problem and row.category not in (*CATEGORIES, _INCOME_CATEGORY):
            problem = "the category is not one Fold knows"
        if problem:
            raise HTTPException(400, f"Row {number} ({row.date}): {problem}.")
        row.description = row.description.replace("\x00", "")  # Postgres refuses NUL

    if not insert_statement_rows(user["user_id"], body.account_id, body.rows):
        raise HTTPException(404, "Account not found.")
    return {"imported": len(body.rows)}
