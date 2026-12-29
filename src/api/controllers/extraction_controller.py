"""
Web Extraction Controller
==========================
Clerk-authenticated endpoints for the web prompt box.

- TEXT:  trained models -> ledger
- AUDIO: Sarvam or Groq Whisper -> trained models -> ledger
- IMAGE: Groq vision -> trained category model -> ledger

All three answer synchronously. The handlers are plain functions, so FastAPI runs
them in its thread pool and a slow provider does not stall other requests.
Receipt text, transcripts, amounts and user ids stay out of the logs.
"""

import logging
import os
import traceback
from contextlib import contextmanager

from fastapi import APIRouter, UploadFile, File, HTTPException, Request, Depends
from pydantic import BaseModel
from starlette.concurrency import run_in_threadpool
from starlette.formparsers import MultiPartParser

from api.config import get_settings
from api.middleware.clerk_auth import clerk_auth
from api.repositories.ledger_repository import get_funding_context
from api.repositories.user_repository import ensure_user
from api.services import ledger_service
from nlp.inference import get_extractor

# requests, nlp.llm_structurer and stt.transcriber are imported where they are used:
# only photos and voice notes need them, and every cold start would pay for them.
_logger = logging.getLogger(__name__)

router = APIRouter(prefix="/api/v1/web/extract", tags=["web-extraction"])

MAX_UPLOAD_BYTES = 4 * 1024 * 1024
# Keeps uploads within the cap in memory; Starlette otherwise spills to disk at 1 MB.
MultiPartParser.spool_max_size = MAX_UPLOAD_BYTES + 64 * 1024


# ─── Request / Response Models ─────────────────────────────────────────

class TextExtractionRequest(BaseModel):
    text: str


class ExtractionResponse(BaseModel):
    """Returned for synchronous extraction (text, audio, image)."""
    status: str = "success"
    source: str
    extracted_data: dict
    ledger_result: dict
    message: str
    budget_alert: dict | None = None  # set when the saved expense's budget is near or over


# ─── Auth Dependency ───────────────────────────────────────────────────

async def get_current_user_info(request: Request) -> dict:
    """
    Dependency that returns both the user_ref and clerk_user_id.
    """
    user_info = await clerk_auth.require_auth(request)

    await run_in_threadpool(
        ensure_user,
        clerk_user_id=user_info["clerk_user_id"],
        email=user_info.get("email"),
        full_name=user_info.get("full_name"),
        avatar_url=user_info.get("avatar_url"),
    )

    return {
        "user_ref": user_info["clerk_user_id"],
        "clerk_user_id": user_info["clerk_user_id"],
    }


# ─── Helpers ───────────────────────────────────────────────────────────

@contextmanager
def _generic_500():
    """Anything unexpected becomes a plain 500. The exception text may quote user data."""
    try:
        yield
    except HTTPException:
        raise
    except Exception as exc:
        _logger.error("Extraction failed: %s\n%s", type(exc).__name__,
                      "".join(traceback.format_tb(exc.__traceback__)))
        raise HTTPException(500, "Something went wrong. Please try again.") from None


def _provider_error(exc: Exception) -> HTTPException:
    """A friendly error for a failed Groq or Sarvam call, with nothing of their reply."""
    import requests

    status = getattr(getattr(exc, "response", None), "status_code", None)
    _logger.warning("Provider call failed: %s status=%s", type(exc).__name__, status)
    if status == 429:
        return HTTPException(429, "Fold is busy right now. Nothing was saved. Try again in a minute.")
    if isinstance(exc, requests.Timeout):
        return HTTPException(504, "That took too long. Nothing was saved. Please try again.")
    return HTTPException(502, "Could not read that right now. Nothing was saved. Please try again.")


def _read_upload(file: UploadFile, what: str) -> bytes:
    data = file.file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(413, f"This {what} is larger than 4 MB. Please send a smaller one.")
    if not data:
        raise HTTPException(400, f"This {what} is empty.")
    return data


def _image_type(data: bytes) -> str | None:
    """By content: the name and the declared type are whatever the sender says."""
    if data.startswith(b"\xff\xd8\xff"):
        return "image/jpeg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "image/png"
    if data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "image/webp"
    return None


def _save_expense(**expense) -> dict:
    """What the ledger rejects, such as too little balance, is the caller's to fix: 400."""
    try:
        return ledger_service.serialize_transaction(ledger_service.post_expense(**expense))
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc


def _record(user_ref: str, source: str, extracted: dict, description: str,
            no_amount_message: str = "Extracted data but no amount found") -> ExtractionResponse:
    """Save what was extracted as an expense, if it has an amount and there is an account."""
    if not extracted.get("amount"):
        ledger_result = {"status": "skipped", "reason": "no_amount"}
        message = no_amount_message
    else:
        context = get_funding_context(user_ref)  # read once, for this check and the posting
        if not context or not context["accounts"]:
            return ExtractionResponse(
                source=source,
                extracted_data=extracted,
                ledger_result={"status": "pending", "reason": "no_payment_method"},
                message=f"Found {extracted['category']} expense of ₹{extracted['amount']}. Please add a payment method first to save this transaction."
            )

        ledger_result = _save_expense(
            user_ref=user_ref,
            source=f"web_{source}",
            description=description[:200],
            amount=extracted["amount"],
            category=extracted.get("category"),
            payment_method=extracted.get("payment_method"),
            payment_provider=extracted.get("payment_provider"),
            bank_hint=extracted.get("bank_account"),
            context=context,
        )
        message = f"Saved {extracted['category']} expense of ₹{extracted['amount']}"

    return ExtractionResponse(
        source=source,
        extracted_data=extracted,
        ledger_result=ledger_result,
        message=message,
        budget_alert=ledger_service.budget_alert(user_ref, ledger_result.get("category")),
    )


# ═══════════════════════════════════════════════════════════════════════
# 1. TEXT
# ═══════════════════════════════════════════════════════════════════════

@router.post("/text", response_model=ExtractionResponse)
def extract_and_save_text(
    payload: TextExtractionRequest,
    user_info: dict = Depends(get_current_user_info)
):
    """Extract a transaction from text and save it to the ledger."""
    with _generic_500():
        extracted = get_extractor().extract(payload.text)
        return _record(user_info["user_ref"], "text", extracted, payload.text)


# ═══════════════════════════════════════════════════════════════════════
# 2. AUDIO
# ═══════════════════════════════════════════════════════════════════════

@router.post("/audio", response_model=ExtractionResponse)
def extract_and_save_audio(
    file: UploadFile = File(...),
    user_info: dict = Depends(get_current_user_info)
):
    """Transcribe a voice note, extract the transaction and save it to the ledger."""
    with _generic_500():
        import requests
        from stt.transcriber import transcribe_audio

        audio = _read_upload(file, "recording")
        settings = get_settings()
        if not (settings.sarvam_api_key or settings.groq_api_key):
            raise HTTPException(503, "Voice notes are not set up yet. Type the expense instead.")
        # Only the extension of the sender's file name is passed on. Browsers send
        # audio/webm, Safari audio/mp4; a ";codecs=" suffix is dropped.
        extension = os.path.splitext(file.filename or "")[1].lower() or ".webm"
        content_type = (file.content_type or "audio/webm").split(";")[0]
        try:
            transcript = transcribe_audio(
                audio, f"audio{extension}", content_type,
                sarvam_api_key=settings.sarvam_api_key,
                groq_api_key=settings.groq_api_key,
            )
        except (requests.RequestException, ValueError) as exc:
            raise _provider_error(exc) from None
        if not transcript:
            raise HTTPException(422, "No speech was heard in that recording. Nothing was saved.")

        extracted = get_extractor().extract(transcript)
        extracted["transcript"] = transcript
        extracted["raw_text"] = transcript
        return _record(user_info["user_ref"], "audio", extracted, transcript,
                       no_amount_message=f"Transcribed: {transcript}")


# ═══════════════════════════════════════════════════════════════════════
# 3. IMAGE
# ═══════════════════════════════════════════════════════════════════════

@router.post("/image", response_model=ExtractionResponse)
def extract_and_save_image(
    file: UploadFile = File(...),
    user_info: dict = Depends(get_current_user_info)
):
    """Read a receipt or payment screenshot and save it to the ledger."""
    with _generic_500():
        import requests
        from nlp.llm_structurer import structure_from_image

        image = _read_upload(file, "photo")
        mime_type = _image_type(image)
        if not mime_type:
            raise HTTPException(415, "That file is not a photo Fold can read. Upload a JPG, PNG or WEBP image.")
        settings = get_settings()
        if not settings.groq_api_key:
            raise HTTPException(503, "Photo reading is not set up yet. Type the expense instead.")
        try:
            seen = structure_from_image(
                image, mime_type,
                api_key=settings.groq_api_key,
                model=settings.groq_vision_model,
                max_amount=settings.max_transaction_inr,
            )
        except (requests.RequestException, ValueError) as exc:
            raise _provider_error(exc) from None

        # The trained model decides the category, from the description and the visible text.
        hints = [seen["description"]]
        if seen["amount"] is not None:
            hints.append(f"amount rs {seen['amount']}")
        for label, key in (("payment method", "payment_method"), ("provider", "payment_provider"),
                           ("bank", "bank_account")):
            if seen[key]:
                hints.append(f"{label} {seen[key]}")
        all_text = " ".join(seen["lines"])
        text = f"{' ; '.join(h for h in hints if h)}\n{all_text}".strip()
        nlp_result = get_extractor().extract(text or "expense")

        # Amount, app and bank come from the picture alone: the text extractor would
        # take any number for an amount and finds "fi" inside "final".
        provider = seen["payment_provider"]
        payment = seen["payment_method"] or nlp_result.get("payment_method")
        if provider and (not payment or payment == "unknown"):
            payment = "upi"

        extracted = {
            "amount": seen["amount"],
            "category": nlp_result["category"],
            "payment_method": payment,
            "payment_provider": provider,
            "bank_account": seen["bank_account"],
            "ocr_text": all_text[:500],
            "raw_text": all_text[:500],
        }
        return _record(user_info["user_ref"], "image", extracted,
                       f"{extracted['category']} from receipt")
