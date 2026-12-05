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

# Model fallback chain (tried in order on 404/429/503). Model availability
# varies by account tier and deprecation over time — the configured model is
# always tried first, then these known-good text models.
MODEL_FALLBACK_CHAIN = [
    "gemini-4-hydrogen",
    "gemini-4-neon",
    "gemini-2.5-flash",
    "gemini-2.5-flash-lite",
]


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
        request_timeout = timeout_seconds if timeout_seconds is not None else self.timeout_seconds + _TIMEOUT_BUFFER_SECONDS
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
            except requests.RequestException as exc:
                # Network/timeout — also fall through to the next model.
                # Do not log exception text: requests may include credential URLs.
                logger.warning("gemini request to %s failed (%s)", model, type(exc).__name__)
                last_error = RuntimeError(f"Gemini request to {model} failed ({type(exc).__name__})")
        raise last_error or RuntimeError("Gemini request failed")

    def _model_chain(self) -> list[str]:
        """The configured model first, then known fallbacks."""
        chain = [self.model]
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
