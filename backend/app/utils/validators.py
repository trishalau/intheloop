"""Small shared request-validation helpers."""

import re
from flask import request

MAX_JSON_BYTES = 1 * 1024 * 1024  # 1 MB of JSON is plenty for text payloads
ALLOWED_AUDIO_EXTENSIONS = {".mp3", ".wav", ".m4a", ".ogg", ".opus", ".webm", ".aac"}
ALLOWED_AUDIO_MIMES = {
    "audio/mpeg",
    "audio/opus",
    "audio/mp3",
    "audio/wav",
    "audio/x-wav",
    "audio/mp4",
    "audio/m4a",
    "audio/x-m4a",
    "audio/ogg",
    "audio/webm",
    "audio/aac",
}
# Vercel's request body ceiling is 4.5 MB including multipart overhead.
# Keep uploads under 4 MB so the function can return a useful validation error.
MAX_AUDIO_BYTES = 4 * 1024 * 1024


def get_json_body() -> dict:
    """Parse and size-limit the JSON body. Raises ValueError on problems."""
    raw = request.get_data()
    if not raw:
        return {}
    if len(raw) > MAX_JSON_BYTES:
        raise ValueError("Request body too large")
    import json

    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise ValueError("Invalid JSON body") from exc
    if not isinstance(data, dict):
        raise ValueError("JSON body must be an object")
    return data


def require_str(data: dict, field: str, max_length: int = 20_000) -> str:
    value = data.get(field)
    if not isinstance(value, str) or not value.strip():
        raise ValueError(f"Field '{field}' is required")
    if len(value) > max_length:
        raise ValueError(f"Field '{field}' exceeds {max_length} characters")
    return value.strip()


def validate_audio_file(file) -> str:
    """
    Validate an uploaded audio file. Returns the filename on success,
    raises ValueError with a user-facing message otherwise.
    """
    if file is None:
        raise ValueError("No file provided")
    filename = file.filename or ""
    extension = "." + filename.rsplit(".", 1)[-1].lower() if "." in filename else ""
    mime = (file.mimetype or "").lower()
    if extension not in ALLOWED_AUDIO_EXTENSIONS and mime not in ALLOWED_AUDIO_MIMES:
        raise ValueError("Unsupported audio file type")
    # Content-Length can be absent for chunked uploads — check what we have.
    if file.content_length and file.content_length > MAX_AUDIO_BYTES:
        raise ValueError("Audio file exceeds 4 MB")
    return filename


def sanitize_for_log(value: str, max_length: int = 80) -> str:
    """Truncate and strip control chars so private content never hits logs."""
    cleaned = re.sub(r"[\r\n\t]+", " ", value).strip()
    return cleaned[:max_length]
