"""SignBridge ASL recognition routes (Phase 4).

Endpoints (internal InTheLoop API — the provider is proxied server-side
so the API key never reaches the browser):

- GET  /api/signs/capabilities — honest provider availability
- POST /api/signs/recognise    — recorded video → ASL text
"""

import logging
import os
import tempfile

from flask import Blueprint, request

from app.services.asl_service import MAX_VIDEO_BYTES, SignSpeakError, get_asl_service
from app.utils.responses import error, ok
from app.utils.validators import validate_audio_file

signs_bp = Blueprint("signs", __name__, url_prefix="/api/signs")
logger = logging.getLogger(__name__)

ALLOWED_VIDEO_EXTENSIONS = {".webm", ".mp4", ".mov", ".m4v"}
ALLOWED_VIDEO_MIMES = {
    "video/webm",
    "video/mp4",
    "video/quicktime",
    "video/x-matroska",
}
MAX_VIDEO_SECONDS = 60


@signs_bp.get("/capabilities")
def capabilities():
    """Report actual ASL provider availability (never fabricated)."""
    service = get_asl_service()
    return ok(service.status())


@signs_bp.post("/recognise")
def recognise():
    """
    Accept a recorded signing video (multipart/form-data, `file` field),
    proxy it to the ASL provider, and return recognised text segments.

    The video is processed in memory and written only to a temporary file
    when the provider requires a path; it is always deleted immediately.
    """
    service = get_asl_service()

    if "file" not in request.files:
        return error("No video file provided", 400)

    file = request.files["file"]
    filename = file.filename or ""
    extension = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    mime = (file.mimetype or "").lower()
    if extension not in ALLOWED_VIDEO_EXTENSIONS and mime not in ALLOWED_VIDEO_MIMES:
        return error("Unsupported video format. Please use WebM or MP4.", 400)

    blob = file.read()
    if not blob:
        return error("Empty video file", 400)
    if len(blob) > MAX_VIDEO_BYTES:
        return error("Video exceeds the 60 MB limit", 413)

    if not service.configured:
        return error(
            "ASL recognition is not configured on this server. Add SIGN_SPEAK_API_KEY to the backend .env file.",
            503,
            code="ASL_UNAVAILABLE",
        )

    try:
        result = service.recognize_video(blob)
    except SignSpeakError as exc:
        status = exc.status_code if exc.status_code else 502
        return error(str(exc), status, code="ASL_PROVIDER_ERROR")
    except Exception:  # noqa: BLE001 — network etc.
        logger.exception("unexpected ASL recognition failure")
        return error("ASL recognition failed unexpectedly.", 502, code="ASL_PROVIDER_ERROR")

    return ok(result)
