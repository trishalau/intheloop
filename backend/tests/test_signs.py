"""Tests for Phase 4 ASL recognition routes.

Gemini/Sign-Speak credentials are absent in tests, so these verify the
honest-unavailable path, validation, and the provider-service request
shaping against a mocked HTTP layer.
"""

import base64
import io

import pytest

from app import create_app


@pytest.fixture()
def client():
    app = create_app("test")
    with app.test_client() as c:
        yield c


class TestSignsRoutes:
    def test_capabilities_reports_unconfigured_honestly(self, client):
        response = client.get("/api/signs/capabilities")
        assert response.status_code == 200
        data = response.get_json()["data"]
        assert data["available"] is False
        assert data["provider"] == "sign-speak"
        assert data["modes"]["recorded_video"] is False
        assert data["modes"]["live_streaming"] is False
        assert "SIGN_SPEAK_API_KEY" in data["error"]

    def test_recognise_returns_honest_503_without_key(self, client):
        data = {"file": (io.BytesIO(b"fake-video-bytes"), "signing.webm", "video/webm")}
        response = client.post("/api/signs/recognise", data=data, content_type="multipart/form-data")
        assert response.status_code == 503
        assert response.get_json()["error"]["code"] == "ASL_UNAVAILABLE"
        # Never a fabricated recognition.
        assert "prediction" not in response.get_data(as_text=True)

    def test_recognise_requires_file(self, client):
        response = client.post("/api/signs/recognise", data={}, content_type="multipart/form-data")
        assert response.status_code == 400

    def test_recognise_rejects_non_video(self, client):
        data = {"file": (io.BytesIO(b"not a video"), "notes.txt", "text/plain")}
        response = client.post("/api/signs/recognise", data=data, content_type="multipart/form-data")
        assert response.status_code == 400

    def test_recognise_rejects_empty(self, client):
        data = {"file": (io.BytesIO(b""), "signing.webm", "video/webm")}
        response = client.post("/api/signs/recognise", data=data, content_type="multipart/form-data")
        assert response.status_code == 400

    def test_capabilities_in_global_capabilities(self, client):
        response = client.get("/api/capabilities")
        data = response.get_json()["data"]
        assert "asl_provider" in data
        assert data["features"]["sign_recognise"] is False

    def test_old_501_stub_removed(self, client):
        response = client.post("/api/signs/recognise", json={})
        assert response.status_code != 501


class TestAslServiceShape:
    """Provider request/response shaping against mocked requests."""

    def _service(self, monkeypatch):
        from app.services.asl_service import AslProviderService

        return AslProviderService(api_key="test-key", model="SLR.2.sm")

    def test_recognize_sends_verified_schema(self, monkeypatch):
        import app.services.asl_service as asl

        captured = {}

        class FakeResponse:
            status_code = 200

            def json(self):
                return {
                    "feedback_id": "fb-1",
                    "prediction": [
                        {
                            "feedback_id": "fb-1",
                            "timestamp_start_sec": 0.5,
                            "timestamp_end_sec": 2.1,
                            "finished": True,
                            "prediction": "HELLO HOW ARE YOU",
                            "confidence": -0.31,
                        }
                    ],
                }

        def fake_post(url, headers=None, json=None, timeout=None):
            captured["url"] = url
            captured["headers"] = headers
            captured["body"] = json
            return FakeResponse()

        monkeypatch.setattr(asl.requests, "post", fake_post)
        result = self._service(monkeypatch).recognize_video(b"video-bytes")

        # Request shape matches the verified SDK schema.
        assert captured["url"] == "https://api.sign-speak.com/recognize-sign"
        assert captured["headers"]["X-api-key"] == "test-key"
        assert captured["body"]["single_recognition_mode"] is True
        assert captured["body"]["request_class"] == "BLOCKING"
        assert captured["body"]["model"] == "SLR.2.sm"
        assert captured["body"]["payload"] == base64.b64encode(b"video-bytes").decode("ascii")

        # Response normalised to our internal structure.
        assert result["provider"] == "sign-speak"
        assert result["segments"][0]["text"] == "HELLO HOW ARE YOU"
        assert result["segments"][0]["confidence"] == -0.31
        assert result["segments"][0]["startTimeSec"] == 0.5

    def test_recognize_polls_batch_on_202(self, monkeypatch):
        import app.services.asl_service as asl

        polls = []

        class Fake202:
            status_code = 202

            def json(self):
                return {"batch_id": "batch-123"}

        class FakeDone:
            status_code = 200

            def json(self):
                return {"feedback_id": "fb", "prediction": [{"prediction": "THANK YOU", "finished": True}]}

        def fake_post(url, **kwargs):
            return Fake202()

        def fake_get(url, **kwargs):
            polls.append(url)
            return FakeDone()

        monkeypatch.setattr(asl.requests, "post", fake_post)
        monkeypatch.setattr(asl.requests, "get", fake_get)
        monkeypatch.setattr(asl.time, "sleep", lambda s: None)

        result = self._service(monkeypatch).recognize_video(b"video-bytes")
        assert polls == ["https://api.sign-speak.com/recognize-sign/batch-123"]
        assert result["segments"][0]["text"] == "THANK YOU"

    def test_unconfigured_refuses_honestly(self):
        from app.services.asl_service import AslProviderService, SignSpeakError

        service = AslProviderService(api_key="")
        with pytest.raises(SignSpeakError) as exc_info:
            service.recognize_video(b"video-bytes")
        assert exc_info.value.status_code == 503

    def test_empty_predictions_rejected(self, monkeypatch):
        import app.services.asl_service as asl

        class FakeResponse:
            status_code = 200

            def json(self):
                return {"feedback_id": "fb", "prediction": []}

        monkeypatch.setattr(asl.requests, "post", lambda *a, **k: FakeResponse())
        from app.services.asl_service import SignSpeakError

        with pytest.raises(SignSpeakError) as exc_info:
            self._service(monkeypatch).recognize_video(b"video-bytes")
        # 422: honest "nothing recognised", never a fabricated result.
        assert exc_info.value.status_code == 422
