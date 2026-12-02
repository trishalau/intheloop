"""API-level tests for POST /api/audio/classify (real model, real uploads)."""

import io
import os
import struct
import wave

os.environ.setdefault("TFHUB_CACHE_DIR", os.path.abspath("ml_models/sound/tfhub_cache"))

import pytest

from app import create_app


@pytest.fixture(scope="module")
def client():
    app = create_app("test")
    with app.test_client() as c:
        yield c


def make_wav_bytes(seconds=1.0, freq=440, sr=16000, amplitude=0.5):
    """Build an in-memory WAV file with a real sine signal."""
    import math

    n = int(sr * seconds)
    samples = [amplitude * math.sin(2 * math.pi * freq * i / sr) for i in range(n)]
    buf = io.BytesIO()
    with wave.open(buf, "w") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(sr)
        w.writeframes(b"".join(struct.pack("<h", int(max(-1, min(1, s)) * 32767)) for s in samples))
    return buf.getvalue()


class TestClassifyEndpoint:
    def test_classify_tone_returns_real_results(self, client):
        data = {"file": (io.BytesIO(make_wav_bytes(freq=440)), "tone.wav", "audio/wav")}
        response = client.post("/api/audio/classify", data=data, content_type="multipart/form-data")
        assert response.status_code == 200
        body = response.get_json()
        assert body["status"] == "ok"
        payload = body["data"]
        assert payload["model"] == "yamnet"
        assert payload["available"] is True
        assert payload["inference_ms"] > 0
        assert len(payload["top_labels"]) == 5
        # The tone should genuinely score telephone-family classes.
        labels = [t["label"] for t in payload["top_labels"]]
        assert any(l in ("Telephone", "Dial tone", "Busy signal", "Alarm") for l in labels)

    def test_classify_respects_min_score_form_field(self, client):
        wav = make_wav_bytes(freq=440)
        response = client.post(
            "/api/audio/classify",
            data={"file": (io.BytesIO(wav), "tone.wav", "audio/wav"), "min_score": "0.999"},
            content_type="multipart/form-data",
        )
        assert response.status_code == 200
        assert response.get_json()["data"]["detected"] == []

    def test_missing_file_returns_400(self, client):
        response = client.post("/api/audio/classify", data={}, content_type="multipart/form-data")
        assert response.status_code == 400
        assert "No audio file" in response.get_json()["error"]["message"]

    def test_invalid_type_returns_400(self, client):
        data = {"file": (io.BytesIO(b"not audio at all"), "notes.txt", "text/plain")}
        response = client.post("/api/audio/classify", data=data, content_type="multipart/form-data")
        assert response.status_code == 400

    def test_empty_file_returns_400(self, client):
        data = {"file": (io.BytesIO(b""), "empty.wav", "audio/wav")}
        response = client.post("/api/audio/classify", data=data, content_type="multipart/form-data")
        assert response.status_code == 400

    def test_garbage_audio_returns_decode_error(self, client):
        # A text file with .wav extension passes extension check but must
        # fail decoding — honest 400, never fake results.
        data = {"file": (io.BytesIO(b"garbagegarbagegarbage"), "fake.wav", "audio/wav")}
        response = client.post("/api/audio/classify", data=data, content_type="multipart/form-data")
        assert response.status_code == 400
        assert response.get_json()["error"]["code"] in ("AUDIO_DECODE_FAILED", None) or response.get_json()["error"]["message"]

    def test_capabilities_reports_sound_model(self, client):
        response = client.get("/api/capabilities")
        body = response.get_json()["data"]
        assert "sound_model" in body
        # Model is lazily loaded — after classify tests it must be available.
        assert body["sound_model"]["available"] is True
        assert body["features"]["audio_classify"] is True


class TestBackgroundLoad:
    def test_status_reports_loading_flag(self, client):
        from app.services.sound_service import get_sound_service

        service = get_sound_service()
        status = service.status()
        assert isinstance(status["loading"], bool)
        # After the classify tests above, the model must be loaded.
        assert status["available"] is True
        assert status["loading"] is False

    def test_start_background_load_is_idempotent(self, client):
        from app.services.sound_service import get_sound_service

        service = get_sound_service()
        # Already loaded → no-op, must not spawn or error.
        service.start_background_load()
        assert service.available is True
