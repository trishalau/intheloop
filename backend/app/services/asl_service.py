"""ASL recognition provider service (Phase 4 — SignBridge).

Wraps Sign-Speak's REST recognition API. All endpoint details below come
from the verified SDK source (sign-speak-react-sdk v0.7.3,
src/network/rest.ts):

- POST https://api.sign-speak.com/recognize-sign
  Headers: X-api-key: <key>, Content-Type: application/json
  Body: { payload: <base64 video>, single_recognition_mode: true,
          request_class: "BLOCKING", model: "SLR.2.sm" }
- 202 responses return { batch_id } → poll GET /recognize-sign/{batch_id}
  (same headers) until a final result.
- Response: RecognitionResult { feedback_id, prediction: [
    { feedback_id, timestamp_start_sec, timestamp_end_sec, finished,
      prediction: str, confidence: float (log-prob) } ] }

Credentials stay server-side; recognition is honestly unavailable when
no key is configured. No results are ever fabricated.
"""

import base64
import json
import logging
import threading
import time

import requests

logger = logging.getLogger(__name__)

API_BASE = "https://api.sign-speak.com"
DEFAULT_MODEL = "SLR.2.sm"
DEFAULT_TIMEOUT_SECONDS = 30.0
MAX_VIDEO_BYTES = 60 * 1024 * 1024  # 60 MB upload cap (protects our endpoint)
MAX_VIDEO_SECONDS = 60.0

# SDK polls batch results every 1s for up to 30 attempts.
BATCH_POLL_INTERVAL_SECONDS = 1.0
BATCH_POLL_MAX_ATTEMPTS = 30


class SignSpeakError(RuntimeError):
    """Provider failure with a user-facing message."""

    def __init__(self, message: str, status_code: int | None = None):
        super().__init__(message)
        self.status_code = status_code


class AslProviderService:
    """Server-side Sign-Speak ASL recognition proxy."""

    def __init__(self, api_key: str, model: str = DEFAULT_MODEL, timeout_seconds: float = DEFAULT_TIMEOUT_SECONDS):
        self.api_key = api_key
        self.model = model
        self.timeout_seconds = timeout_seconds
        self._configured = bool(api_key)

    @property
    def configured(self) -> bool:
        return self._configured

    def _headers(self) -> dict[str, str]:
        return {
            "Content-Type": "application/json",
            # Verified from SDK src/network/rest.ts — NOT Bearer.
            "X-api-key": self.api_key,
        }

    def _recognize_blocking(self, video_b64: str) -> dict:
        """POST /recognize-sign in BLOCKING mode; poll batch when 202."""
        response = requests.post(
            f"{API_BASE}/recognize-sign",
            headers=self._headers(),
            json={
                "payload": video_b64,
                "single_recognition_mode": True,
                "request_class": "BLOCKING",
                "model": self.model,
            },
            timeout=self.timeout_seconds,
        )
        if response.status_code == 202:
            body = response.json()
            batch_id = body.get("batch_id")
            if not batch_id:
                raise SignSpeakError("Provider returned an invalid batch reference", 502)
            return self._poll_batch(batch_id)
        if response.status_code in (401, 403):
            raise SignSpeakError("The ASL provider rejected the API key", 502)
        if response.status_code == 429:
            raise SignSpeakError("The ASL provider quota is exhausted", 502)
        if response.status_code >= 400:
            # Never leak provider internals; log server-side only.
            logger.warning(
                "sign-speak recognize failed (%s): %s",
                response.status_code,
                response.text[:200],
            )
            raise SignSpeakError("The ASL provider rejected the video", 502)
        return self._parse_recognition(response.json())

    def _poll_batch(self, batch_id: str) -> dict:
        """GET /recognize-sign/{batch_id} until done (SDK parity)."""
        for _ in range(BATCH_POLL_MAX_ATTEMPTS):
            response = requests.get(
                f"{API_BASE}/recognize-sign/{batch_id}",
                headers=self._headers(),
                timeout=self.timeout_seconds,
            )
            if response.status_code == 202:
                time.sleep(BATCH_POLL_INTERVAL_SECONDS)
                continue
            if response.status_code >= 400:
                raise SignSpeakError("The ASL recognition job failed", 502)
            return self._parse_recognition(response.json())
        raise SignSpeakError("ASL recognition timed out", 504)

    def _parse_recognition(self, payload: dict) -> dict:
        """Normalise the provider response into our internal structure."""
        predictions = payload.get("prediction")
        if not isinstance(predictions, list):
            # Some responses may nest under a wrapper; accept both shapes
            # but never invent content.
            if isinstance(payload.get("data"), dict) and isinstance(payload["data"].get("prediction"), list):
                predictions = payload["data"]["prediction"]
            else:
                raise SignSpeakError("The ASL provider returned an unexpected response", 502)

        segments = []
        for pred in predictions:
            if not isinstance(pred, dict):
                continue
            text = pred.get("prediction")
            if not isinstance(text, str) or not text.strip():
                continue
            confidence = pred.get("confidence")
            segments.append(
                {
                    "text": text.strip(),
                    "startTimeSec": pred.get("timestamp_start_sec"),
                    "endTimeSec": pred.get("timestamp_end_sec"),
                    # Confidence is a log-probability from the provider;
                    # only pass it through when genuinely present.
                    "confidence": confidence if isinstance(confidence, (int, float)) else None,
                    "finished": bool(pred.get("finished", True)),
                }
            )
        if not segments:
            raise SignSpeakError("No signs were recognised in this video", 422)
        return {
            "provider": "sign-speak",
            "model": self.model,
            "segments": segments,
            "feedbackId": payload.get("feedback_id"),
        }

    def recognize_video(self, video_bytes: bytes) -> dict:
        """Recognise ASL in a recorded video (webm/mp4 bytes)."""
        if not self._configured:
            raise SignSpeakError("ASL recognition is not configured on this server", 503)
        if not video_bytes:
            raise SignSpeakError("Empty video", 400)
        if len(video_bytes) > MAX_VIDEO_BYTES:
            raise SignSpeakError("Video exceeds the 60 MB limit", 413)
        video_b64 = base64.b64encode(video_bytes).decode("ascii")
        return self._recognize_blocking(video_b64)

    def status(self) -> dict:
        """Honest readiness report (no network probe — key presence only)."""
        return {
            "available": self._configured,
            "provider": "sign-speak",
            "model": self.model,
            "modes": {
                "recorded_video": self._configured,
                "live_streaming": False,  # WebSocket streaming needs a client key path — not implemented
            },
            "error": None if self._configured else "SIGN_SPEAK_API_KEY is not configured",
        }


_default: AslProviderService | None = None
_default_lock = threading.Lock()


def get_asl_service(app=None) -> AslProviderService:
    """Process-wide singleton bound to app config."""
    global _default
    if app is not None:
        return AslProviderService(
            api_key=app.config["SIGN_SPEAK_API_KEY"],
            model=app.config.get("SIGN_SPEAK_MODEL", DEFAULT_MODEL),
        )
    with _default_lock:
        if _default is None:
            from flask import current_app

            _default = AslProviderService(
                api_key=current_app.config["SIGN_SPEAK_API_KEY"],
                model=current_app.config.get("SIGN_SPEAK_MODEL", DEFAULT_MODEL),
            )
        return _default
