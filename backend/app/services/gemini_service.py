"""Reusable Gemini integration service.

Keys load from the environment and never leave the backend. When no key is
configured the service reports itself as unavailable — callers must surface
that honestly instead of fabricating AI output.
"""

import logging
import threading

import requests

logger = logging.getLogger(__name__)

# Lightweight REST call instead of a heavy SDK: Phase 1 only needs
# connectivity checks and a minimal, dependency-free request path.
_TIMEOUT_BUFFER_SECONDS = 5

# Flash-Lite models return quickly for chat, summaries, translation and
# rewriting. A configured model remains available as the final fallback.
FAST_TEXT_MODEL_CHAIN = [
    "gemini-3.1-flash-lite",
    "gemini-3.5-flash-lite",
    "gemini-3.8-flash",
]
FAST_TEXT_REQUEST_TIMEOUT_SECONDS = 10
MODEL_FALLBACK_CHAIN = [
    "gemini-3.8-flash",
]
ASL_LIVE_MODEL = "gemini-3.5-flash-lite"
ASL_LIVE_FALLBACK_MODELS = ["gemini-3.8-flash"]


class GeminiService:
    def __init__(self, api_key: str, model: str, timeout_seconds: float = 20.0):
        self.api_key = api_key
        self.model = model
        self.timeout_seconds = timeout_seconds
        self._configured = bool(api_key)
        self._models_cache: list[str] | None = None
        self._models_cache_lock = threading.Lock()

    @property
    def configured(self) -> bool:
        return self._configured

    def _endpoint(self, path: str) -> str:
        return f"https://generativelanguage.googleapis.com/v1beta/{path}"

    def is_available(self) -> bool:
        """True only when a key is present and the API answers for at least
        one model in the fallback chain (the configured model included)."""
        if not self._configured:
            return False
        try:
            models = self.list_models()
            names = {m.get("name") for m in models}
            return any(f"models/{m}" in names for m in self._model_chain())
        except Exception as exc:  # noqa: BLE001 — availability probe must never raise
            # Request exceptions can include the full URL, including the API key.
            logger.warning("Gemini availability probe failed (%s)", type(exc).__name__)
            return False

    def list_models(self) -> list[dict]:
        """List models visible to the configured key (cached in-process)."""
        if not self._configured:
            return []
        with self._models_cache_lock:
            if self._models_cache is not None:
                return self._models_cache
        response = requests.get(
            self._endpoint("models"),
            params={"key": self.api_key},
            timeout=self.timeout_seconds + _TIMEOUT_BUFFER_SECONDS,
        )
        response.raise_for_status()
        models = response.json().get("models", [])
        with self._models_cache_lock:
            self._models_cache = models
        return models

    def generate(
        self,
        prompt: str,
        system_prompt: str | None = None,
        *,
        models: list[str] | None = None,
        timeout_seconds: float | None = None,
    ) -> str:
        """
        Send a text prompt to Gemini. Raises RuntimeError on any failure —
        callers convert this into a clear error response.

        Retries across the model fallback chain on 404 (model unavailable to
        this key), 429 (quota) and 503 (high demand) so a single model's
        blip doesn't fail the request.
        """
        if not self._configured:
            raise RuntimeError("Gemini is not configured")
        contents = [{"role": "user", "parts": [{"text": prompt}]}]
        body: dict = {"contents": contents}
        if system_prompt:
            body["system_instruction"] = {"parts": [{"text": system_prompt}]}

        model_chain = models or self._model_chain()
        request_timeout = timeout_seconds if timeout_seconds is not None else FAST_TEXT_REQUEST_TIMEOUT_SECONDS
        last_error: Exception | None = None
        for model in model_chain:
            try:
                response = requests.post(
                    self._endpoint(f"models/{model}:generateContent"),
                    params={"key": self.api_key},
                    json=body,
                    timeout=request_timeout,
                )
                # Retryable conditions: model not available to this key
                # (404), quota (429), high demand (503).
                if response.status_code in (404, 429, 503):
                    logger.warning(
                        "gemini model %s returned %s — trying next model",
                        model,
                        response.status_code,
                    )
                    last_error = RuntimeError(
                        f"Gemini model {model} unavailable (HTTP {response.status_code})"
                    )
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
                    raise RuntimeError("Unexpected Gemini response shape") from exc
            except requests.HTTPError as exc:
                status = getattr(getattr(exc, "response", None), "status_code", None)
                # Invalid credentials or malformed requests will not be fixed
                # by trying another model. Fail quickly and keep the status
                # available to the route for a useful user-facing message.
                raise RuntimeError(f"Gemini request rejected (HTTP {status or 'unknown'})") from exc
            except requests.Timeout as exc:
                logger.warning("gemini request to %s timed out", model)
                last_error = RuntimeError("Gemini request timed out")
            except requests.RequestException as exc:
                # Network/timeout — also fall through to the next model.
                # Do not log exception text: requests may include credential URLs.
                logger.warning("gemini request to %s failed (%s)", model, type(exc).__name__)
                last_error = RuntimeError("Gemini service could not be reached")
        raise last_error or RuntimeError("Gemini request failed")

    def recognize_asl_frames(self, frames: list[str], previous_label: str | None = None) -> str:
        """Classify a short ordered sequence of base64 JPEG frames for the demo."""
        if not self._configured:
            raise RuntimeError("Gemini is not configured")

        prompt = (
            "You are an experimental ASL demo, not a certified interpreter. "
            "The following JPEG images are ordered webcam frames from one short signing movement. "
            "Recognize one clearly visible ASL sign as a short English gloss such as HELLO or "
            "THANK YOU. Do not identify fingerspelled letters. "
            "The previous emitted token was "
            f"{previous_label or 'NONE'}. If the same handshape is merely being held, set newSign "
            "to false and label UNCERTAIN. If the signer clearly forms a new sign, set newSign "
            "to true. If unclear, set label "
            "to UNCERTAIN and newSign to false. Do not infer from context. Reply with JSON only, "
            "exactly {\"label\":\"HELLO\",\"newSign\":true}; label must be a short "
            "uppercase English gloss of up to five words, or UNCERTAIN."
        )
        parts = [{"text": prompt}]
        parts.extend(
            {"inline_data": {"mime_type": "image/jpeg", "data": frame}}
            for frame in frames
        )
        body = {"contents": [{"role": "user", "parts": parts}]}

        # Live requests use a fast model. Try one different vision model if
        # this one is temporarily unavailable or has its own rate limit.
        model_chain = [ASL_LIVE_MODEL, *ASL_LIVE_FALLBACK_MODELS]
        last_status: int | None = None
        for model in model_chain:
            try:
                response = requests.post(
                    self._endpoint(f"models/{model}:generateContent"),
                    params={"key": self.api_key},
                    json=body,
                    timeout=18,
                )
                if response.status_code in (404, 429, 503):
                    logger.warning("Gemini ASL live model %s returned HTTP %s", model, response.status_code)
                    last_status = response.status_code
                    continue
                if response.status_code >= 400:
                    logger.warning("Gemini ASL live model %s returned HTTP %s", model, response.status_code)
                    raise RuntimeError(f"Gemini live request failed (HTTP {response.status_code})")
                payload = response.json()
                candidates = payload.get("candidates", [])
                text = "".join(
                    part.get("text", "")
                    for candidate in candidates
                    for part in candidate.get("content", {}).get("parts", [])
                ).strip()
                if not text:
                    finish_reason = candidates[0].get("finishReason", "unknown") if candidates else "no-candidate"
                    logger.warning("Gemini ASL live model returned no text (finish reason: %s)", finish_reason)
                    raise RuntimeError(f"Gemini returned no recognition (finish reason: {finish_reason})")
                return text
            except requests.Timeout as exc:
                logger.warning("Gemini ASL live model %s timed out", model)
                raise RuntimeError("Gemini live request timed out") from exc
            except requests.RequestException as exc:
                status = getattr(getattr(exc, "response", None), "status_code", None)
                logger.warning("Gemini ASL live request failed (%s, HTTP %s)", type(exc).__name__, status)
                raise RuntimeError(f"Gemini live request failed (HTTP {status or 'network'})") from exc
        raise RuntimeError(f"Gemini live request failed (HTTP {last_status or 'unknown'})")

    def recognize_asl_sequence(self, frames: list[str]) -> str:
        """Classify ordered JPEG samples from a recorded ASL clip in one request."""
        if not self._configured:
            raise RuntimeError("Gemini is not configured")
        if not frames:
            raise ValueError("No image frames provided")

        prompt = (
            "You are an experimental ASL demo recognizer, not a certified interpreter. "
            "These are ordered still frames sampled from one short signing clip. Recognize clear "
            "ASL signs as short English glosses (for example HELLO, THANK YOU, PLEASE, YES, NO, "
            "HELP). Do not identify fingerspelled letters or describe individual handshapes as "
            "signs. Consecutive frames may show one held sign: output it once, not once per frame. "
            "Do not guess from context or invent words; skip anything unclear. Return JSON only, "
            "for example {\"labels\":[\"HELLO\",\"THANK YOU\"]}. Use short uppercase English "
            "words for signs. "
            "Return {\"labels\":[]} if nothing is clear."
        )
        parts = [{"text": prompt}]
        parts.extend(
            {"inline_data": {"mime_type": "image/jpeg", "data": frame}}
            for frame in frames
        )
        body = {"contents": [{"role": "user", "parts": parts}]}
        last_error: Exception | None = None
        for model in FAST_TEXT_MODEL_CHAIN:
            try:
                response = requests.post(
                    self._endpoint(f"models/{model}:generateContent"),
                    params={"key": self.api_key},
                    json=body,
                    timeout=16,
                )
                if response.status_code in (404, 429, 503):
                    last_error = RuntimeError(f"Gemini model {model} unavailable (HTTP {response.status_code})")
                    continue
                response.raise_for_status()
                payload = response.json()
                return "".join(
                    part.get("text", "")
                    for candidate in payload["candidates"]
                    for part in candidate["content"]["parts"]
                ).strip()
            except requests.RequestException as exc:
                logger.warning("Gemini ASL sequence request to %s failed (%s)", model, type(exc).__name__)
                last_error = RuntimeError(f"Gemini ASL request to {model} failed ({type(exc).__name__})")
        raise last_error or RuntimeError("Gemini ASL request failed")

    def _model_chain(self) -> list[str]:
        """The configured model first, then known fallbacks."""
        chain = list(FAST_TEXT_MODEL_CHAIN)
        if self.model not in chain:
            chain.append(self.model)
        for fallback in MODEL_FALLBACK_CHAIN:
            if fallback not in chain:
                chain.append(fallback)
        return chain

    def ping(self) -> bool:
        """Minimal connectivity test (one tiny generation)."""
        if not self._configured:
            return False
        try:
            return bool(self.generate("Reply with the single word: ready"))
        except Exception:  # noqa: BLE001
            return False


_default_instance: GeminiService | None = None


def get_gemini_service(app=None) -> GeminiService:
    """Singleton accessor bound to app config when available."""
    global _default_instance
    if app is not None:
        return GeminiService(
            api_key=app.config["GEMINI_API_KEY"],
            model=app.config["GEMINI_MODEL"],
            timeout_seconds=app.config["GEMINI_TIMEOUT_SECONDS"],
        )
    if _default_instance is None:
        from flask import current_app

        _default_instance = GeminiService(
            api_key=current_app.config["GEMINI_API_KEY"],
            model=current_app.config["GEMINI_MODEL"],
            timeout_seconds=current_app.config["GEMINI_TIMEOUT_SECONDS"],
        )
    return _default_instance
