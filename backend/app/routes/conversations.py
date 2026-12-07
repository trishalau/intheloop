"""Conversation AI routes (Phase 3): summarise, catch-up, ask, translate,
plus SpeakForMe message rewriting. All routes validate input strictly,
cap sizes, and never fabricate results — Gemini unavailability returns
an honest 503.
"""

import logging
import time
from datetime import UTC, datetime, timedelta

from flask import Blueprint, current_app, request
import requests

from app.services.conversation_prompts import (
    ASK_SYSTEM,
    ASK_QUESTIONS_FOR_USER_SYSTEM,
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
FAST_TEXT_MODEL_CHAIN = [
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
    "gemini-3.8-flash",
]
FAST_TEXT_REQUEST_TIMEOUT_SECONDS = 10
MAX_REWRITE_CHARS = 1_000
OUTPUT_LANGUAGES = {"en", "ms", "zh"}
LIVE_TRANSCRIPTION_MODEL = "models/gemini-3.5-transcribe-live"
# Explicit BCP-47 hints prevent Mix from freely selecting unrelated scripts.
# Gemini treats these as recognition hints, so this improves accuracy without
# preventing people from switching languages during a conversation.
LIVE_TRANSCRIPTION_LANGUAGE_HINTS = [
    "en-US",
    "ms-MY",
    "yue-Hant-HK",
    "cmn-Hans-CN",
]
ASK_INTENT_INSTRUCTIONS = {
    "missed": (
        "The user wants to catch up on what they missed. Give a concise, useful recap of the important context, "
        "key points, decisions, and anything that needs their response. Do not claim something was decided if it was only proposed."
    ),
    "decided": (
        "Find only decisions that the speakers clearly agreed on or confirmed. List each decision briefly. "
        "Keep suggestions, possibilities, and unresolved proposals separate; do not call them decisions."
    ),
    "dates": (
        "Find every date, time, deadline, or relative date explicitly mentioned and say what each one is for. "
        "Preserve relative wording such as 'tomorrow' when the transcript gives no reliable calendar date. Do not infer dates."
    ),
    "everything": (
        "Give a concise but complete recap of the conversation: topic, key points, confirmed decisions, proposed plans, "
        "important dates, questions directed to the user, and action items. Clearly label proposals as unconfirmed."
    ),
}


def _gemini():
    service = get_gemini_service()
    if not service.configured:
        return None, error(
            "AI features are not configured on this server. Add GEMINI_API_KEY to the backend .env file.",
            503,
            code="AI_UNAVAILABLE",
        )
    return service, None


@conversations_bp.post("/conversations/live-transcription-token")
def live_transcription_token():
    """Create a short-lived, single-use token for browser Live API audio."""
    service, err = _gemini()
    if err:
        return err

    now = datetime.now(UTC)
    payload = {
        "uses": 1,
        "expireTime": (now + timedelta(minutes=30)).isoformat().replace("+00:00", "Z"),
        "newSessionExpireTime": (now + timedelta(minutes=1)).isoformat().replace("+00:00", "Z"),
        # The REST API field is bidiGenerateContentSetup. The SDK's
        # liveConnectConstraints name is not accepted by auth_tokens REST.
        "bidiGenerateContentSetup": {
            "model": LIVE_TRANSCRIPTION_MODEL,
            "generationConfig": {"responseModalities": ["TEXT"]},
            "inputAudioTranscription": {
                "languageCodes": LIVE_TRANSCRIPTION_LANGUAGE_HINTS,
                "mode": "VERBATIM",
            },
        },
    }
    try:
        response = requests.post(
            "https://generativelanguage.googleapis.com/v1beta/auth_tokens",
            headers={"x-goog-api-key": service.api_key},
            json=payload,
            timeout=10,
        )
        response.raise_for_status()
        token = response.json().get("name")
        if not isinstance(token, str) or not token:
            raise ValueError("Gemini returned no Live API token")
    except (requests.RequestException, ValueError) as exc:
        logger.warning("Gemini Live token creation failed (%s)", type(exc).__name__)
        return error("Live transcription could not be started.", 502, code="LIVE_TRANSCRIPTION_UNAVAILABLE")

    return ok({"token": token, "model": LIVE_TRANSCRIPTION_MODEL})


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
        raw = service.generate(
            prompt,
            system_prompt=SUMMARISE_SYSTEM,
            models=FAST_TEXT_MODEL_CHAIN,
            timeout_seconds=FAST_TEXT_REQUEST_TIMEOUT_SECONDS,
        )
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
        raw = service.generate(
            prompt,
            system_prompt=SUMMARISE_SYSTEM,
            models=FAST_TEXT_MODEL_CHAIN,
            timeout_seconds=FAST_TEXT_REQUEST_TIMEOUT_SECONDS,
        )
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

    intent = data.get("intent")
    if intent not in (None, "questions_for_user", *ASK_INTENT_INSTRUCTIONS):
        return error("Unsupported ask intent", 400)

    service, err = _gemini()
    if err:
        return err

    if intent == "questions_for_user":
        prompt = (
            "Find questions in the transcript that were directed to the user or clearly invite their response. "
            "List each actual question in its original wording. Keep the answer concise and readable; "
            "do not include segment IDs, UUIDs, timestamps, or citation labels in the answer text. Put "
            "source references only in supporting_excerpts. Identify who asked a question only when "
            "the transcript clearly names or labels that speaker. "
            f"The button label was: {question}\nRespond in language '{lang}'. Preserve each question's original language in excerpts.\n\n"
            f"TRANSCRIPT:\n{build_transcript_block(segments)}"
        )
        system_prompt = ASK_QUESTIONS_FOR_USER_SYSTEM
    elif intent in ASK_INTENT_INSTRUCTIONS:
        prompt = (
            f"{ASK_INTENT_INSTRUCTIONS[intent]}\n"
            f"QUESTION: {question}\nRespond in language '{lang}'. Use only the transcript.\n\n"
            f"TRANSCRIPT:\n{build_transcript_block(segments)}"
        )
        system_prompt = ASK_SYSTEM
    else:
        prompt = (
            f"Answer the user's question using ONLY this transcript.\n"
            f"QUESTION: {question}\nRespond in language '{lang}'.\n\n"
            f"TRANSCRIPT:\n{build_transcript_block(segments)}"
        )
        system_prompt = ASK_SYSTEM
    try:
        raw = service.generate(
            prompt,
            system_prompt=system_prompt,
            models=FAST_TEXT_MODEL_CHAIN,
            timeout_seconds=FAST_TEXT_REQUEST_TIMEOUT_SECONDS,
        )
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
        # Translation is a short task: use fast, available Flash-Lite models
        # and short per-model timeouts instead of waiting through the full
        # general-purpose fallback chain.
        raw = service.generate(
            prompt,
            system_prompt=TRANSLATE_SYSTEM,
            models=FAST_TEXT_MODEL_CHAIN,
            timeout_seconds=FAST_TEXT_REQUEST_TIMEOUT_SECONDS,
        )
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
        raw = service.generate(
            prompt,
            system_prompt=REWRITE_SYSTEM,
            models=FAST_TEXT_MODEL_CHAIN,
            timeout_seconds=FAST_TEXT_REQUEST_TIMEOUT_SECONDS,
        )
    except Exception:  # noqa: BLE001
        return error("The AI service is unreachable.", 502, code="AI_UNAVAILABLE")

    parsed = parse_json_response(raw)
    rewritten = parsed.get("message") if parsed else None
    if not isinstance(rewritten, str) or not rewritten.strip():
        return error("The AI returned an invalid rewrite.", 502, code="AI_INVALID_RESPONSE")
    return ok({"message": rewritten.strip()})
