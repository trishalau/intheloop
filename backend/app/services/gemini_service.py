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
        """True only when a key is present and the API answers for this model."""
        if not self._configured:
            return False
        try:
            models = self.list_models()
            return any(m.get("name") == f"models/{self.model}" for m in models)
        except Exception as exc:  # noqa: BLE001 — availability probe must never raise
            logger.warning("Gemini availability probe failed: %s", exc)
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

    def generate(self, prompt: str, system_prompt: str | None = None) -> str:
        """
        Send a text prompt to Gemini. Raises RuntimeError on any failure —
        callers convert this into a clear error response.
        """
        if not self._configured:
            raise RuntimeError("Gemini is not configured")
        contents = [{"role": "user", "parts": [{"text": prompt}]}]
        body: dict = {"contents": contents}
        if system_prompt:
            body["system_instruction"] = {"parts": [{"text": system_prompt}]}
        response = requests.post(
            self._endpoint(f"models/{self.model}:generateContent"),
            params={"key": self.api_key},
            json=body,
            timeout=self.timeout_seconds + _TIMEOUT_BUFFER_SECONDS,
        )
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
