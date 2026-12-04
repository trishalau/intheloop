"""Conversation AI routes (Phase 3): summarise, catch-up, ask, translate,
plus SpeakForMe message rewriting. All routes validate input strictly,
cap sizes, and never fabricate results — Gemini unavailability returns
an honest 503.
"""

import logging
import time

from flask import Blueprint, current_app, request

from app.services.conversation_prompts import (
    ASK_SYSTEM,
    REWRITE_SYSTEM,
    SUMMARISE_SYSTEM,
    TRANSLATE_SYSTEM,
    build_transcript_block,
    parse_json_response,
    validate_ask,
    validate_summary,
)
from app.services.gemini_service import get_gemini_service
from app.utils.responses import error, ok
from app.utils.validators import get_json_body, require_str

conversations_bp = Blueprint("conversations", __name__, url_prefix="/api")
logger = logging.getLogger(__name__)

# Limits to protect the AI endpoints from abuse and bound cost.
MAX_SEGMENTS = 500
MAX_SEGMENT_TEXT = 2_000
MAX_QUESTION_CHARS = 500
MAX_TRANSLATE_SEGMENTS = 50
MAX_REWRITE_CHARS = 1_000
OUTPUT_LANGUAGES = {"en", "ms", "zh"}


def _gemini():
    service = get_gemini_service()
    if not service.configured:
        return None, error(
            "AI features are not configured on this server. Add GEMINI_API_KEY to the backend .env file.",
            503,
            code="AI_UNAVAILABLE",
        )
    return service, None


def _validate_segments(data: dict):
    """Validate and normalise the transcript segment list. Returns
    (segments, error_response)."""
    raw = data.get("segments")
    if not isinstance(raw, list) or not raw:
        return None, error("Field 'segments' must be a non-empty array", 400)
    if len(raw) > MAX_SEGMENTS:
        return None, error(f"Too many segments (max {MAX_SEGMENTS})", 400)
    segments = []
    for i, seg in enumerate(raw):
        if not isinstance(seg, dict):
            return None, error(f"Segment {i} must be an object", 400)
        text = seg.get("text")
        if not isinstance(text, str) or not text.strip():
            return None, error(f"Segment {i} is missing text", 400)
        if len(text) > MAX_SEGMENT_TEXT:
            return None, error(f"Segment {i} exceeds {MAX_SEGMENT_TEXT} characters", 400)
        normalised = {
            "id": str(seg.get("id", i)),
            "text": text.strip(),
            "startTimeMs": int(seg.get("startTimeMs", 0) or 0),
            "speaker": str(seg.get("speaker")) if seg.get("speaker") else None,
        }
        segments.append(normalised)
    return segments, None


def _validate_output_language(data: dict):
    lang = data.get("outputLanguage", "en")
    if lang not in OUTPUT_LANGUAGES:
        return None, error(f"Unsupported output language '{lang}' (en, ms, zh)", 400)
    return lang, None


@conversations_bp.post("/conversations/summarise")
def summarise():
    """Full-conversation structured summary."""
    try:
        data = get_json_body()
    except ValueError as exc:
        return error(str(exc), 400)

    segments, err = _validate_segments(data)
    if err:
        return err
    lang, err = _validate_output_language(data)
    if err:
        return err

    service, err = _gemini()
    if err:
        return err

    prompt = (
        f"Summarise this conversation transcript for the user. "
        f"Respond in language code '{lang}'.\n\nTRANSCRIPT:\n{build_transcript_block(segments)}"
    )
    try:
        raw = service.generate(prompt, system_prompt=SUMMARISE_SYSTEM)
    except RuntimeError as exc:
        logger.warning("summarise failed: %s", exc)
        return error("The AI service could not process this request.", 502, code="AI_REQUEST_FAILED")
    except Exception:  # noqa: BLE001 — network/timeout
        return error("The AI service is unreachable.", 502, code="AI_UNAVAILABLE")

    parsed = parse_json_response(raw)
    if parsed is None:
        return error("The AI returned an unparseable response.", 502, code="AI_INVALID_RESPONSE")
    summary = validate_summary(parsed)
    if summary is None:
        return error("The AI returned an invalid summary structure.", 502, code="AI_INVALID_RESPONSE")
    return ok({"summary": summary})


@conversations_bp.post("/conversations/catch-up")
def catch_up():
    """Catch Me Up: summarise a recent time range of the conversation.

    Body: { segments, sinceMs? (monotonic ms cutoff), outputLanguage? }
    The client selects the range using transcript timestamps — only the
    selected segments are sent.
    """
    try:
        data = get_json_body()
    except ValueError as exc:
        return error(str(exc), 400)

    segments, err = _validate_segments(data)
    if err:
        return err
    lang, err = _validate_output_language(data)
    if err:
        return err

    since_ms = data.get("sinceMs")
    if since_ms is not None:
        if not isinstance(since_ms, (int, float)) or since_ms < 0:
            return error("'sinceMs' must be a non-negative number", 400)
        segments = [s for s in segments if s["startTimeMs"] >= since_ms]

    if not segments:
        return ok({"summary": {"insufficient": True}})

    service, err = _gemini()
    if err:
        return err

    prompt = (
        "The user stepped away and wants to catch up on the most recent part "
        "of this conversation. Emphasise questions addressed to the user and "
        f"anything they may need to respond to. Respond in language '{lang}'.\n\n"
        f"TRANSCRIPT:\n{build_transcript_block(segments)}"
    )
    try:
        raw = service.generate(prompt, system_prompt=SUMMARISE_SYSTEM)
    except Exception:  # noqa: BLE001
        return error("The AI service is unreachable.", 502, code="AI_UNAVAILABLE")

    parsed = parse_json_response(raw)
    if parsed is None:
        return error("The AI returned an unparseable response.", 502, code="AI_INVALID_RESPONSE")
    summary = validate_summary(parsed)
    if summary is None:
        return error("The AI returned an invalid summary structure.", 502, code="AI_INVALID_RESPONSE")
    return ok({"summary": summary})


@conversations_bp.post("/conversations/ask")
def ask():
    """Contextual Q&A over the conversation transcript."""
    try:
        data = get_json_body()
    except ValueError as exc:
        return error(str(exc), 400)

    segments, err = _validate_segments(data)
    if err:
        return err
    lang, err = _validate_output_language(data)
    if err:
        return err

    try:
        question = require_str(data, "question", max_length=MAX_QUESTION_CHARS)
    except ValueError as exc:
        return error(str(exc), 400)

    service, err = _gemini()
    if err:
        return err

    prompt = (
        f"Answer the user's question using ONLY this transcript.\n"
        f"QUESTION: {question}\nRespond in language '{lang}'.\n\n"
        f"TRANSCRIPT:\n{build_transcript_block(segments)}"
    )
    try:
        raw = service.generate(prompt, system_prompt=ASK_SYSTEM)
    except Exception:  # noqa: BLE001
        return error("The AI service is unreachable.", 502, code="AI_UNAVAILABLE")

    parsed = parse_json_response(raw)
    if parsed is None:
        return error("The AI returned an unparseable response.", 502, code="AI_INVALID_RESPONSE")
    answer = validate_ask(parsed)
    if answer is None:
        return error("The AI returned an invalid answer structure.", 502, code="AI_INVALID_RESPONSE")
    return ok({"answer": answer})


@conversations_bp.post("/translate")
def translate():
    """Batch-translate transcript segments (originals are never modified)."""
    try:
        data = get_json_body()
    except ValueError as exc:
        return error(str(exc), 400)

    lang, err = _validate_output_language(data)
    if err:
        return err
    texts = data.get("texts")
    if not isinstance(texts, list) or not texts:
        return error("Field 'texts' must be a non-empty array", 400)
    if len(texts) > MAX_TRANSLATE_SEGMENTS:
        return error(f"Too many segments to translate (max {MAX_TRANSLATE_SEGMENTS})", 400)
    for i, t in enumerate(texts):
        if not isinstance(t, str) or not t.strip():
            return error(f"Text {i} must be a non-empty string", 400)
        if len(t) > MAX_SEGMENT_TEXT:
            return error(f"Text {i} exceeds {MAX_SEGMENT_TEXT} characters", 400)

    service, err = _gemini()
    if err:
        return err

    numbered = "\n".join(f"{i+1}. {t}" for i, t in enumerate(texts))
    prompt = f"Translate these segments into language '{lang}'.\n\n{numbered}"
    try:
        raw = service.generate(prompt, system_prompt=TRANSLATE_SYSTEM)
    except Exception:  # noqa: BLE001
        return error("The AI service is unreachable.", 502, code="AI_UNAVAILABLE")

    parsed = parse_json_response(raw)
    translations = parsed.get("translations") if parsed else None
    if not isinstance(translations, list) or len(translations) != len(texts) or not all(
        isinstance(t, str) for t in translations
    ):
        return error("The AI returned an invalid translation structure.", 502, code="AI_INVALID_RESPONSE")
    return ok({"translations": translations})


@conversations_bp.post("/communication/rewrite")
def rewrite():
    """SpeakForMe message rewriting (improve/clearer/polite/shorten)."""
    try:
        data = get_json_body()
    except ValueError as exc:
        return error(str(exc), 400)

    try:
        message = require_str(data, "message", max_length=MAX_REWRITE_CHARS)
    except ValueError as exc:
        return error(str(exc), 400)
    mode = data.get("mode", "improve")
    if mode not in ("improve", "clearer", "polite", "shorten"):
        return error("mode must be one of improve, clearer, polite, shorten", 400)

    service, err = _gemini()
    if err:
        return err

    mode_instructions = {
        "improve": "Fix grammar and improve readability.",
        "clearer": "Make the message clearer and easier to understand.",
        "polite": "Make the message more polite, keeping the same request.",
        "shorten": "Make the message shorter while keeping the full meaning.",
    }
    prompt = f"{mode_instructions[mode]}\n\nMESSAGE: {message}"
    try:
        raw = service.generate(prompt, system_prompt=REWRITE_SYSTEM)
    except Exception:  # noqa: BLE001
        return error("The AI service is unreachable.", 502, code="AI_UNAVAILABLE")

    parsed = parse_json_response(raw)
    rewritten = parsed.get("message") if parsed else None
    if not isinstance(rewritten, str) or not rewritten.strip():
        return error("The AI returned an invalid rewrite.", 502, code="AI_INVALID_RESPONSE")
    return ok({"message": rewritten.strip()})
