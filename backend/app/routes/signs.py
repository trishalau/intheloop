"""SignBridge ASL recognition routes (Phase 4).

Endpoints (internal InTheLoop API — the provider is proxied server-side
so the API key never reaches the browser):

- GET  /api/signs/capabilities — honest provider availability
- POST /api/signs/recognise-frames — sampled video frames → ASL text
- POST /api/signs/gemini-live  — ordered JPEG frames → demo label
"""

import base64
import binascii
import json
import logging
import re

from flask import Blueprint, request

from app.services.gemini_service import get_gemini_service
from app.services.asl_letter_service import ASLLetterService, ASLLetterInputError
from app.utils.responses import error, ok

signs_bp = Blueprint("signs", __name__, url_prefix="/api/signs")
logger = logging.getLogger(__name__)

letter_service = ASLLetterService()

MAX_GEMINI_FRAME_BYTES = 700 * 1024


def is_short_gloss(label: str) -> bool:
    return len(label) <= 32 and re.fullmatch(r"[A-Z]+(?: [A-Z]+){0,4}", label) is not None


@signs_bp.get("/capabilities")
def capabilities():
    """Report readiness of Gemini ASL recognition modes."""
    gemini = get_gemini_service()
    return ok({
        "available": gemini.configured,
        "provider": "gemini",
        "model": gemini.model,
        "modes": {"recorded_video": gemini.configured, "live_streaming": False},
        "gemini_live": gemini.configured,
        "error": None if gemini.configured else "GEMINI_API_KEY is not configured",
    })


@signs_bp.post("/recognise-letter")
def recognise_letter():
    """Classify one MediaPipe hand as an ASL fingerspelling letter (A–Z)."""
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict):
        return error("A JSON object is required", 400)
    try:
        prediction = letter_service.predict(
            payload.get("landmarks"),
            payload.get("imageWidth"),
            payload.get("imageHeight"),
        )
    except ASLLetterInputError as exc:
        return error(str(exc), 400)
    except Exception as exc:  # noqa: BLE001 — fail without taking down other sign modes
        logger.exception("Local ASL letter model failed")
        return error("The local fingerspelling model is unavailable", 503, code="ASL_LETTER_UNAVAILABLE")
    return ok(prediction)


@signs_bp.post("/gemini-live")
def gemini_live():
    """Classify 1–4 ordered webcam JPEG frames using the configured Gemini key."""
    gemini = get_gemini_service()
    if not gemini.configured:
        return error("Gemini is not configured on this server. Add GEMINI_API_KEY to backend/.env.", 503, code="ASL_UNAVAILABLE")

    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not isinstance(payload.get("frames"), list):
        return error("Field 'frames' must be an array of JPEG images", 400)
    frames = payload["frames"]
    if not 1 <= len(frames) <= 4:
        return error("Send between 1 and 4 frames per recognition request", 400)

    decoded_frames = []
    for frame in frames:
        if not isinstance(frame, str) or len(frame) > MAX_GEMINI_FRAME_BYTES * 2:
            return error("Each image must be a small base64 JPEG", 400)
        try:
            decoded = base64.b64decode(frame, validate=True)
        except (binascii.Error, ValueError):
            return error("Invalid base64 image data", 400)
        if len(decoded) > MAX_GEMINI_FRAME_BYTES or not decoded.startswith(b"\xff\xd8\xff"):
            return error("Each frame must be a JPEG under 700 KB", 400)
        decoded_frames.append(frame)

    previous_label = payload.get("previousLabel")
    if not isinstance(previous_label, str):
        previous_label = None
    else:
        previous_label = re.sub(r"\s+", " ", re.sub(r"[^A-Z ]", "", previous_label.upper())).strip()
        if not is_short_gloss(previous_label):
            previous_label = None

    try:
        raw_result = gemini.recognize_asl_frames(decoded_frames, previous_label)
        match = re.search(r"\{[\s\S]*\}", raw_result)
        parsed = json.loads(match.group(0)) if match else {}
        label = re.sub(r"[^A-Z ]", "", str(parsed.get("label", "")).upper())
        label = re.sub(r"\s+", " ", label).strip()
        if label != "UNCERTAIN" and not is_short_gloss(label):
            label = "UNCERTAIN"
        new_sign = parsed.get("newSign") is True and label != "UNCERTAIN"
    except Exception as exc:  # noqa: BLE001 — provider errors become stable API errors
        logger.warning("Gemini ASL recognition failed (%s)", type(exc).__name__)
        detail = str(exc)
        if "HTTP 429" in detail:
            message = "Gemini's usage quota for this model is currently exhausted. Stop Live Sign Demo and try again after the quota resets; repeated retries will not restore it."
        elif "HTTP 503" in detail:
            message = "Gemini is temporarily busy. Please try again in a moment."
        elif "HTTP 401" in detail or "HTTP 403" in detail:
            message = "Gemini rejected this request. Check that the API key is valid and has access to the live model."
        elif "HTTP 404" in detail:
            message = "The Gemini live model is unavailable for this API key. Check the model access in Google AI Studio."
        elif "HTTP 400" in detail:
            message = "Gemini rejected the image request. Try again with your hand fully visible in the camera."
        elif "timed out" in detail:
            message = "Gemini took too long to analyze these frames. Try again or use Record & Translate."
        elif "network" in detail:
            message = "Could not reach Gemini. Check your internet connection and try again."
        else:
            message = "Gemini could not analyze these frames. Keep your hand clearly visible and try again."
        return error(message, 502, code="ASL_PROVIDER_ERROR")

    return ok({"provider": "gemini", "label": label, "newSign": new_sign})


@signs_bp.post("/recognise-frames")
def recognise_frames():
    """Recognize a small ordered set of locally sampled frames in one Gemini call."""
    gemini = get_gemini_service()
    payload = request.get_json(silent=True)
    if not isinstance(payload, dict) or not isinstance(payload.get("frames"), list):
        return error("Field 'frames' must be an array of JPEG images", 400)
    frames = payload["frames"]
    if not 1 <= len(frames) <= 16:
        return error("Send between 1 and 16 sampled frames", 400)

    decoded_frames = []
    for frame in frames:
        if not isinstance(frame, str) or len(frame) > MAX_GEMINI_FRAME_BYTES * 2:
            return error("Each image must be a small base64 JPEG", 400)
        try:
            decoded = base64.b64decode(frame, validate=True)
        except (binascii.Error, ValueError):
            return error("Invalid base64 image data", 400)
        if len(decoded) > MAX_GEMINI_FRAME_BYTES or not decoded.startswith(b"\xff\xd8\xff"):
            return error("Each frame must be a JPEG under 700 KB", 400)
        decoded_frames.append(frame)

    if not gemini.configured:
        return error(
            "Gemini ASL recognition is not configured. Add GEMINI_API_KEY to backend/.env.",
            503,
            code="ASL_UNAVAILABLE",
        )

    try:
        raw_result = gemini.recognize_asl_sequence(decoded_frames)
        match = re.search(r"\{[\s\S]*\}", raw_result)
        if not match:
            raise ValueError("Gemini returned no JSON label list")
        parsed = json.loads(match.group(0))
        raw_labels = parsed.get("labels") if isinstance(parsed, dict) else None
        if not isinstance(raw_labels, list):
            raise ValueError("Gemini returned an invalid label list")
        segments = []
        for raw_label in raw_labels[:100]:
            if not isinstance(raw_label, str):
                continue
            label = re.sub(r"[^A-Z ]", "", raw_label.upper())
            label = re.sub(r"\s+", " ", label).strip()
            # Keep output as a short English gloss or a fingerspelled letter;
            # do not let unrestricted model text flow into the UI.
            if is_short_gloss(label):
                segments.append({
                    "text": label,
                    "startTimeSec": None,
                    "endTimeSec": None,
                    "confidence": None,
                    "finished": True,
                })
        result = {"provider": "gemini", "model": gemini.model, "segments": segments}
    except Exception as exc:  # noqa: BLE001 — network etc.
        logger.warning("Gemini ASL sequence recognition failed (%s)", type(exc).__name__)
        return error("Gemini could not analyze these frames. Try a brighter, closer view of your hands.", 502, code="ASL_PROVIDER_ERROR")

    return ok(result)
