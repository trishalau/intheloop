"""Tests for Phase 5 routes: voice messages, appointments, assistant.

All Gemini-dependent paths are tested without a key (honest 503s) plus
validation coverage.
"""

import io
import wave
import math
import struct

import pytest

from app import create_app


@pytest.fixture()
def client():
    app = create_app("test")
    with app.test_client() as c:
        yield c


def make_wav_bytes(seconds=1.0) -> bytes:
    sr = 16000
    buf = io.BytesIO()
    with wave.open(buf, "w") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        n = int(sr * seconds)
        w.writeframes(b"".join(struct.pack("<h", int(0.3 * math.sin(2 * math.pi * 440 * i / sr) * 32767)) for i in range(n)))
    return buf.getvalue()


class TestVoiceRoutes:
    def test_transcribe_unconfigured_honest_503(self, client):
        data = {"file": (io.BytesIO(make_wav_bytes()), "message.wav", "audio/wav")}
        response = client.post("/api/speech/transcribe", data=data, content_type="multipart/form-data")
        assert response.status_code == 503
        assert response.get_json()["error"]["code"] == "AI_UNAVAILABLE"

    def test_transcribe_requires_file(self, client):
        response = client.post("/api/speech/transcribe", data={}, content_type="multipart/form-data")
        assert response.status_code == 400

    def test_transcribe_rejects_bad_type(self, client):
        data = {"file": (io.BytesIO(b"junk"), "notes.txt", "text/plain")}
        response = client.post("/api/speech/transcribe", data=data, content_type="multipart/form-data")
        assert response.status_code == 400

    def test_transcribe_rejects_empty(self, client):
        data = {"file": (io.BytesIO(b""), "empty.wav", "audio/wav")}
        response = client.post("/api/speech/transcribe", data=data, content_type="multipart/form-data")
        assert response.status_code == 400

    def test_process_unconfigured_honest_503(self, client):
        data = {"file": (io.BytesIO(make_wav_bytes()), "message.ogg", "audio/ogg")}
        response = client.post("/api/voice-messages/process", data=data, content_type="multipart/form-data")
        assert response.status_code == 503
        assert response.get_json()["error"]["code"] == "AI_UNAVAILABLE"

    def test_process_rejects_audio_over_vercel_request_limit(self, client):
        data = {"file": (io.BytesIO(b"x" * (4 * 1024 * 1024 + 1)), "message.wav", "audio/wav")}
        response = client.post("/api/voice-messages/process", data=data, content_type="multipart/form-data")
        assert response.status_code == 413
        assert "4 MB" in response.get_json()["error"]["message"]

    def test_analyse_requires_transcript(self, client):
        response = client.post("/api/voice-messages/analyse", json={})
        assert response.status_code == 400

    def test_analyse_unconfigured_honest_503(self, client):
        response = client.post("/api/voice-messages/analyse", json={"transcript": "Hello"})
        assert response.status_code == 503
        assert response.get_json()["error"]["code"] == "AI_UNAVAILABLE"

    def test_process_transcribes_without_waiting_for_analysis_and_normalizes_m4a(self, client, monkeypatch):
        from types import SimpleNamespace

        received = {}
        monkeypatch.setattr("app.routes.voice.get_gemini_service", lambda: SimpleNamespace(configured=True))
        monkeypatch.setattr(
            "app.routes.voice.voice_service.transcribe_audio",
            lambda audio, mime: received.update(mime=mime) or {"transcript": "Hello", "language": "en"},
        )

        def unexpected_analysis(*_args, **_kwargs):
            raise AssertionError("analysis should be a separate request")

        monkeypatch.setattr("app.routes.voice.voice_service.analyse_voice_message", unexpected_analysis)
        data = {
            "file": (io.BytesIO(b"m4a-audio"), "message.m4a", "audio/x-m4a"),
            "analyse": "false",
        }
        response = client.post("/api/voice-messages/process", data=data, content_type="multipart/form-data")
        assert response.status_code == 200
        assert response.get_json()["data"]["transcript"] == "Hello"
        assert response.get_json()["data"]["analysis"] is None
        assert received["mime"] == "audio/mp4"

    def test_whatsapp_ogg_extension_accepted(self, client):
        """WhatsApp voice exports are OGG/Opus — validation must accept them."""
        data = {"file": (io.BytesIO(b"OggS-fake-opus-data"), "msg.opus", "audio/opus")}
        response = client.post("/api/speech/transcribe", data=data, content_type="multipart/form-data")
        # Validation passes (503 = unconfigured AI, not a 400 format rejection).
        assert response.status_code == 503


class TestAppointmentRoutes:
    def test_summarise_requires_segments(self, client):
        response = client.post("/api/appointments/summarise", json={"appointment_type": "clinic"})
        assert response.status_code == 400

    def test_summarise_rejects_bad_type(self, client):
        response = client.post(
            "/api/appointments/summarise",
            json={"appointment_type": "spaceport", "segments": [{"text": "hello"}]},
        )
        assert response.status_code == 400

    def test_summarise_rejects_overlong_notes(self, client):
        response = client.post(
            "/api/appointments/summarise",
            json={"appointment_type": "clinic", "segments": [{"text": "hi"}], "important_notes": "x" * 5000},
        )
        assert response.status_code == 400

    def test_summarise_unconfigured_honest_503(self, client):
        response = client.post(
            "/api/appointments/summarise",
            json={"appointment_type": "clinic", "segments": [{"id": "1", "text": "hello"}]},
        )
        assert response.status_code == 503
        assert response.get_json()["error"]["code"] == "AI_UNAVAILABLE"


class TestAssistantRoutes:
    def test_chat_requires_message(self, client):
        response = client.post("/api/assistant/chat", json={})
        assert response.status_code == 400

    def test_chat_rejects_overlong_message(self, client):
        response = client.post("/api/assistant/chat", json={"message": "x" * 1500})
        assert response.status_code == 400

    def test_chat_rejects_bad_history(self, client):
        response = client.post("/api/assistant/chat", json={"message": "hi", "conversation_history": "not-a-list"})
        assert response.status_code == 400

    def test_chat_rejects_bad_context(self, client):
        response = client.post("/api/assistant/chat", json={"message": "hi", "context": "nope"})
        assert response.status_code == 400

    def test_chat_unconfigured_honest_503(self, client):
        response = client.post("/api/assistant/chat", json={"message": "What sounds did I hear today?"})
        assert response.status_code == 503
        assert response.get_json()["error"]["code"] == "AI_UNAVAILABLE"

    def test_chat_uses_fast_flash_lite_models(self, client, monkeypatch):
        from app.services.gemini_service import FAST_TEXT_MODEL_CHAIN, FAST_TEXT_REQUEST_TIMEOUT_SECONDS

        captured = {}

        class FakeGemini:
            configured = True

            def generate(self, prompt, system_prompt=None, *, models=None, timeout_seconds=None):
                captured.update(models=models, timeout=timeout_seconds)
                return "Hello!"

        monkeypatch.setattr("app.routes.assistant.get_gemini_service", lambda: FakeGemini())
        response = client.post("/api/assistant/chat", json={"message": "Hello"})
        assert response.status_code == 200
        assert response.get_json()["data"]["answer"] == "Hello!"
        assert captured == {"models": FAST_TEXT_MODEL_CHAIN, "timeout": FAST_TEXT_REQUEST_TIMEOUT_SECONDS}

    def test_chat_explains_rejected_gemini_key(self, client, monkeypatch):
        class FakeGemini:
            configured = True

            def generate(self, *_args, **_kwargs):
                raise RuntimeError("Gemini request rejected (HTTP 403)")

        monkeypatch.setattr("app.routes.assistant.get_gemini_service", lambda: FakeGemini())
        response = client.post("/api/assistant/chat", json={"message": "Hello"})
        assert response.status_code == 503
        assert "API key" in response.get_json()["error"]["message"]

    def test_chat_accepts_context_and_history_shapes(self, client):
        """Valid shapes pass validation and reach the AI-unavailable gate."""
        response = client.post(
            "/api/assistant/chat",
            json={
                "message": "hello",
                "language": "ms",
                "context": [{"module": "hear-home", "title": "Doorbell", "description": "detected", "timestamp": "2026-12-06T00:00:00Z"}],
                "conversation_history": [{"role": "user", "content": "earlier question"}],
            },
        )
        assert response.status_code == 503  # reached the AI gate, not validation
