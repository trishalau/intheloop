"""VoiceBridge + speech transcription routes (Phase 5).

- POST /api/speech/transcribe — audio file → transcript (Gemini audio input)
- POST /api/voice-messages/process — audio file → transcript + optional
  structured analysis (transcription survives analysis failure)
"""

import logging

from flask import Blueprint, request

from app.services import voice_service
from app.services.gemini_service import get_gemini_service
from app.utils.responses import error, ok
from app.utils.validators import ALLOWED_AUDIO_EXTENSIONS, MAX_AUDIO_BYTES, validate_audio_file

voice_bp = Blueprint("voice", __name__, url_prefix="/api")
logger = logging.getLogger(__name__)


def _read_valid_audio():
    """Shared audio upload validation.

    Returns (blob, mime, None) on success or (None, None, error_response).
    """
    if "file" not in request.files:
        return None, None, error("No audio file provided", 400)
    file = request.files["file"]
    try:
        validate_audio_file(file)
    except ValueError as exc:
        return None, None, error(str(exc), 400)
    blob = file.read()
    if not blob:
        return None, None, error("Empty audio file", 400)
    if len(blob) > MAX_AUDIO_BYTES:
        return None, None, error("Audio file exceeds 4 MB. Choose a shorter or smaller recording.", 413)
    # Browsers sometimes label M4A as audio/x-m4a or audio/quicktime;
    # Gemini expects the standardized MIME type for its audio container.
    extension = (file.filename or "").rsplit(".", 1)[-1].lower()
    mime_by_extension = {
        "m4a": "audio/mp4", "mp4": "audio/mp4", "mp3": "audio/mpeg",
        "wav": "audio/wav", "ogg": "audio/ogg", "opus": "audio/ogg",
        "webm": "audio/webm", "aac": "audio/aac",
    }
    mime = mime_by_extension.get(extension) or (file.mimetype if file.mimetype and "/" in file.mimetype else "audio/webm")
    return blob, mime, None


@voice_bp.post("/speech/transcribe")
def transcribe():
    """Audio file → { transcript, language }. Never fabricates content."""
    audio, mime, err = _read_valid_audio()
    if err:
        return err

    gemini = get_gemini_service()
    if not gemini.configured:
        return error(
            "Audio transcription is not configured. Add GEMINI_API_KEY to backend/.env.",
            503,
            code="AI_UNAVAILABLE",
        )

    try:
        result = voice_service.transcribe_audio(audio, mime)
    except RuntimeError as exc:
        message = str(exc)
        if message == "not-configured":
            return error("Audio transcription is not configured.", 503, code="AI_UNAVAILABLE")
        if message == "invalid-response":
            return error("The transcription could not be parsed.", 502, code="AI_INVALID_RESPONSE")
        logger.warning("transcription failed: %s", message)
        return error("The transcription service is unreachable.", 502, code="AI_REQUEST_FAILED")

    if not result["transcript"]:
        return ok({"transcript": "", "language": result["language"], "noSpeech": True})
    return ok(result)


@voice_bp.post("/voice-messages/analyse")
def analyse():
    """Generate optional voice-message notes separately from transcription."""
    data = request.get_json(silent=True)
    if not isinstance(data, dict):
        return error("A transcript is required.", 400)
    transcript = data.get("transcript")
    if not isinstance(transcript, str) or not transcript.strip():
        return error("A transcript is required.", 400)
    if len(transcript) > 8000:
        return error("Transcript is too long to analyse.", 400)
    output_language = data.get("outputLanguage", "en")
    if output_language not in ("en", "ms", "zh"):
        output_language = "en"
    if not get_gemini_service().configured:
        return error("AI analysis is not configured.", 503, code="AI_UNAVAILABLE")
    try:
        result = voice_service.analyse_voice_message(transcript, output_language)
    except RuntimeError as exc:
        logger.warning("voice analysis failed: %s", exc)
        return error("Could not generate notes for this transcript.", 502, code="AI_REQUEST_FAILED")
    return ok({"analysis": result})


@voice_bp.post("/voice-messages/process")
def process():
    """
    Full VoiceBridge pipeline: audio → transcript (+ analysis when the
    client asks). Analysis failure never discards the transcription.
    """
    audio, mime, err = _read_valid_audio()
    if err:
        return err

    gemini = get_gemini_service()
    if not gemini.configured:
        return error(
            "Voice message processing is not configured. Add GEMINI_API_KEY to backend/.env.",
            503,
            code="AI_UNAVAILABLE",
        )

    want_analysis = request.form.get("analyse", "true").lower() != "false"
    output_language = request.form.get("outputLanguage", "en")
    if output_language not in ("en", "ms", "zh"):
        output_language = "en"

    # 1) Transcription (the primary result).
    try:
        transcript_result = voice_service.transcribe_audio(audio, mime)
    except RuntimeError as exc:
        message = str(exc)
        if message == "not-configured":
            return error("Voice message processing is not configured.", 503, code="AI_UNAVAILABLE")
        if message == "invalid-response":
            return error("The transcription could not be parsed.", 502, code="AI_INVALID_RESPONSE")
        return error("The transcription service is unreachable.", 502, code="AI_REQUEST_FAILED")

    result = {
        "transcript": transcript_result["transcript"],
        "language": transcript_result["language"],
        "analysis": None,
        "analysisError": None,
    }

    # 2) Analysis (optional; failure preserved alongside the transcript).
    if want_analysis and result["transcript"]:
        try:
            result["analysis"] = voice_service.analyse_voice_message(result["transcript"], output_language)
        except RuntimeError as exc:
            logger.warning("voice analysis failed: %s", exc)
            result["analysisError"] = "analysis-failed"

    return ok(result)
