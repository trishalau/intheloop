"""ClearVisit appointment routes (Phase 5).

POST /api/appointments/summarise — structured appointment summary from
the live-session transcript + user notes/questions. Reuses the shared
grounding rules; medical-safety constraints are baked into the prompt.
"""

import logging

from flask import Blueprint, request

from app.services.conversation_prompts import GROUND_RULES, parse_json_response
from app.services.gemini_service import (
    FAST_TEXT_MODEL_CHAIN,
    FAST_TEXT_REQUEST_TIMEOUT_SECONDS,
    get_gemini_service,
)
from app.utils.responses import error, ok
from app.utils.validators import get_json_body

appointments_bp = Blueprint("appointments", __name__, url_prefix="/api/appointments")
logger = logging.getLogger(__name__)

APPOINTMENT_TYPES = {"clinic", "banking", "government", "customer-service", "education", "workplace"}
MAX_SEGMENTS = 500
MAX_NOTES_CHARS = 4_000

SUMMARY_PROMPT = GROUND_RULES + """
Summarise an appointment conversation for a deaf user.
Schema:
{
  "overview": string | null,
  "key_information": string[],
  "agreed_actions": string[],
  "documents_required": string[],
  "follow_up_dates": string[],
  "unresolved_questions": string[],
  "source_segment_ids": string[]
}
MEDICAL SAFETY (when this is a clinic appointment):
- Faithfully represent the original conversation; preserve hedges and
  uncertainties ("may", "possibly", "if symptoms continue").
- NEVER infer a diagnosis, generate medical instructions, or alter
  medication names, dosages or schedules.
- If a follow-up date is ambiguous, include it in follow_up_dates with
  the suffix "(please confirm)".
- If the transcript is too short, return {"insufficient": true}.
"""

SUMMARY_KEYS = ("overview", "key_information", "agreed_actions", "documents_required", "follow_up_dates", "unresolved_questions")


@appointments_bp.post("/summarise")
def summarise():
    try:
        data = get_json_body()
    except ValueError as exc:
        return error(str(exc), 400)

    appointment_type = data.get("appointment_type", "other")
    if appointment_type not in APPOINTMENT_TYPES:
        return error(f"Unsupported appointment type '{appointment_type}'", 400)

    segments = data.get("segments")
    if not isinstance(segments, list) or not segments:
        return error("Field 'segments' must be a non-empty array", 400)
    if len(segments) > MAX_SEGMENTS:
        return error(f"Too many segments (max {MAX_SEGMENTS})", 400)

    notes = data.get("important_notes")
    if notes is not None and (not isinstance(notes, str) or len(notes) > MAX_NOTES_CHARS):
        return error("'important_notes' must be a string under 4000 characters", 400)

    questions = data.get("questions")
    if questions is not None and (not isinstance(questions, list) or not all(isinstance(q, str) for q in questions)):
        return error("'questions' must be an array of strings", 400)

    output_language = data.get("outputLanguage", "en")
    if output_language not in ("en", "ms", "zh"):
        output_language = "en"

    # Render the transcript (shared shape with conversation prompts).
    from app.services.conversation_prompts import build_transcript_block

    transcript_lines = []
    for i, seg in enumerate(segments):
        if not isinstance(seg, dict):
            return error(f"Segment {i} must be an object", 400)
        text = seg.get("text")
        if not isinstance(text, str) or not text.strip():
            return error(f"Segment {i} is missing text", 400)
        transcript_lines.append(
            {
                "id": str(seg.get("id", i)),
                "text": text.strip()[:2000],
                "startTimeMs": int(seg.get("startTimeMs", 0) or 0),
                "speaker": str(seg.get("speaker")) if seg.get("speaker") else None,
            }
        )

    prompt_parts = [
        f"This was a {appointment_type} appointment. Respond in language '{output_language}'.",
        "",
        "TRANSCRIPT:",
        build_transcript_block(transcript_lines),
    ]
    if notes:
        prompt_parts += ["", "USER'S OWN IMPORTANT NOTES:", notes]
    if questions:
        prompt_parts += ["", "QUESTIONS THE USER PREPARED:", *[f"- {q}" for q in questions]]

    gemini = get_gemini_service()
    if not gemini.configured:
        return error(
            "Appointment summaries are not configured. Add GEMINI_API_KEY to backend/.env.",
            503,
            code="AI_UNAVAILABLE",
        )

    try:
        raw = gemini.generate(
            "\n".join(prompt_parts),
            system_prompt=SUMMARY_PROMPT,
            models=FAST_TEXT_MODEL_CHAIN,
            timeout_seconds=FAST_TEXT_REQUEST_TIMEOUT_SECONDS,
        )
    except Exception:  # noqa: BLE001
        return error("The AI service is unreachable.", 502, code="AI_UNAVAILABLE")

    parsed = parse_json_response(raw)
    if parsed is None:
        return error("The AI returned an unparseable response.", 502, code="AI_INVALID_RESPONSE")
    if parsed.get("insufficient") is True:
        return ok({"summary": {"insufficient": True}})

    result: dict = {}
    ok_any = False
    for key in SUMMARY_KEYS:
        value = parsed.get(key)
        if key == "overview":
            result[key] = value if isinstance(value, str) and value.strip() else None
            if result[key]:
                ok_any = True
        elif isinstance(value, list):
            cleaned = [v.strip() for v in value if isinstance(v, str) and v.strip()]
            result[key] = cleaned
            if cleaned:
                ok_any = True
        else:
            result[key] = []
    if not ok_any:
        return ok({"summary": {"insufficient": True}})
    return ok({"summary": result})
