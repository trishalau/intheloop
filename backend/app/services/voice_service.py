"""Voice message processing service (Phase 5 — VoiceBridge).

Pipeline: uploaded audio → Gemini transcription (audio input, verified
working with the configured key) → optional structured analysis via the
conversation prompts. Original transcripts are never modified; analysis
is separate and optional.
"""

import logging

import requests

from app.services.conversation_prompts import GROUND_RULES, parse_json_response
from app.services.gemini_service import (
    FAST_TEXT_MODEL_CHAIN,
    FAST_TEXT_REQUEST_TIMEOUT_SECONDS,
    get_gemini_service,
)

logger = logging.getLogger(__name__)

# Whisper-style language names for the transcription prompt.
LANGUAGE_NAMES = {"en": "English", "ms": "Bahasa Melayu", "zh": "Mandarin Chinese"}

# Caps mirroring the route validation.
MAX_AUDIO_BYTES = 4 * 1024 * 1024
TRANSCRIBE_TIMEOUT_SECONDS = 18

TRANSCRIBE_PROMPT = """Transcribe the attached audio recording.
- Transcribe EXACTLY what is spoken; do not add, summarise or translate.
- Detect the spoken language automatically.
- Respond ONLY with JSON: {"transcript": string, "language": string}
  where language is an ISO 639-1 code (en, ms, zh, ...) or "unknown".
- CRITICAL: If the audio is silent, very quiet, or contains no clear
  human speech, you MUST return {"transcript": "", "language": "unknown"}.
  Never guess or invent words for unclear audio."""

ANALYSIS_PROMPT = GROUND_RULES + """
Analyse the transcribed voice message for a deaf user.
Schema:
{
  "summary": string | null,
  "purpose": string | null,
  "key_points": string[],
  "dates_and_times": string[],
  "locations": string[],
  "requests": string[],
  "action_items": string[],
  "questions": string[],
  "suggested_replies": {"short": string | null, "friendly": string | null, "formal": string | null}
}
- suggested_replies are DRAFTS the user will review; never include
  commitments or personal information the user did not supply.
- If the message is too short to analyse, return {"insufficient": true}.
"""

ANALYSIS_KEYS = (
    "summary",
    "purpose",
    "key_points",
    "dates_and_times",
    "locations",
    "requests",
    "action_items",
    "questions",
)


def transcribe_audio(audio_bytes: bytes, mime_type: str) -> dict:
    """
    Transcribe an uploaded audio file via Gemini audio input.
    Returns { transcript, language }. Raises RuntimeError on failure.
    """
    gemini = get_gemini_service()
    if not gemini.configured:
        raise RuntimeError("not-configured")

    body = {
        "contents": [
            {
                "role": "user",
                "parts": [
                    {"text": TRANSCRIBE_PROMPT},
                    {"inline_data": {"mime_type": mime_type, "data": _b64(audio_bytes)}},
                ],
            }
        ]
    }
    raw = _generate(gemini, body)
    parsed = parse_json_response(raw)
    if parsed is None or not isinstance(parsed.get("transcript"), str):
        raise RuntimeError("invalid-response")
    language = parsed.get("language")
    return {
        "transcript": parsed["transcript"],
        "language": language if isinstance(language, str) and language else "unknown",
    }


def analyse_voice_message(transcript: str, output_language: str = "en") -> dict:
    """
    Structured analysis of a voice message transcript (separate from
    transcription so an AI failure never discards the transcript).
    """
    gemini = get_gemini_service()
    if not gemini.configured:
        raise RuntimeError("not-configured")

    prompt = (
        f"Analyse this transcribed voice message for the user. "
        f"Respond in language '{output_language}'.\n\n"
        f"TRANSCRIPT:\n{transcript[:8000]}"
    )
    raw = gemini.generate(
        prompt,
        system_prompt=ANALYSIS_PROMPT,
        models=FAST_TEXT_MODEL_CHAIN,
        timeout_seconds=FAST_TEXT_REQUEST_TIMEOUT_SECONDS,
    )
    parsed = parse_json_response(raw)
    if parsed is None:
        raise RuntimeError("invalid-response")
    if parsed.get("insufficient") is True:
        return {"insufficient": True}

    result: dict = {}
    ok = False
    for key in ANALYSIS_KEYS:
        value = parsed.get(key)
        if isinstance(value, list):
            cleaned = [v.strip() for v in value if isinstance(v, str) and v.strip()]
            result[key] = cleaned
            if cleaned:
                ok = True
        else:
            result[key] = value if isinstance(value, str) and value.strip() else None
            if result[key]:
                ok = True
    replies_raw = parsed.get("suggested_replies")
    replies = {}
    if isinstance(replies_raw, dict):
        for kind in ("short", "friendly", "formal"):
            val = replies_raw.get(kind)
            replies[kind] = val if isinstance(val, str) and val.strip() else None
    result["suggested_replies"] = replies
    if replies.get("short") or replies.get("friendly") or replies.get("formal"):
        ok = True
    if not ok:
        return {"insufficient": True}
    return result


# -- helpers ---------------------------------------------------------------

def _b64(data: bytes) -> str:
    import base64

    return base64.b64encode(data).decode("ascii")


def _generate(gemini, body: dict) -> str:
    """Direct generateContent call (audio parts need inline_data, which the
    text-only generate() helper does not carry). Uses the same model
    fallback chain for resilience."""
    import requests

    last_error = None
    for model in FAST_TEXT_MODEL_CHAIN:
        try:
            response = requests.post(
                f"https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent",
                params={"key": gemini.api_key},
                json=body,
                # Bound each model attempt so fallback can finish within
                # Vercel's 45-second API function ceiling.
                timeout=TRANSCRIBE_TIMEOUT_SECONDS,
            )
            if response.status_code in (404, 429, 503):
                logger.warning("gemini model %s returned %s for audio", model, response.status_code)
                last_error = RuntimeError(f"model {model} HTTP {response.status_code}")
                continue
            response.raise_for_status()
            payload = response.json()
            try:
                return "".join(
                    part.get("text", "")
                    for candidate in payload["candidates"]
                    for part in candidate["content"]["parts"]
                )
            except (KeyError, TypeError) as exc:
                raise RuntimeError("invalid-response") from exc
        except requests.RequestException as exc:
            logger.warning("gemini audio request to %s failed: %s", model, type(exc).__name__)
            last_error = RuntimeError(f"request-failed: {type(exc).__name__}")
    raise last_error or RuntimeError("request-failed")
