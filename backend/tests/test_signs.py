"""Tests for SignBridge Gemini frame routes.

The architecture changed between sessions: Sign-Speak was replaced by
These tests target the current Gemini sampled-frame endpoint.
"""

import base64

import pytest

from app import create_app


@pytest.fixture()
def client():
    app = create_app("test")
    with app.test_client() as c:
        yield c


def tiny_jpeg_b64() -> str:
    # Structurally-valid JPEG magic prefix; only base64 decode + the
    # b"\xff\xd8\xff" magic are validated before the Gemini gate.
    return base64.b64encode(b"\xff\xd8\xffrest-of-frame").decode("ascii")


class TestSignsCapabilities:
    def test_capabilities_responds(self, client):
        response = client.get("/api/signs/capabilities")
        assert response.status_code == 200
        data = response.get_json()["data"]
        assert data["provider"] in ("local", "gemini", "sign-speak")

    def test_capabilities_in_global_capabilities(self, client):
        response = client.get("/api/capabilities")
        data = response.get_json()["data"]
        assert "asl_provider" in data


class TestRecogniseFrames:
    def test_requires_frame_array(self, client):
        response = client.post("/api/signs/recognise-frames", json={})
        assert response.status_code == 400

    def test_rejects_non_list(self, client):
        response = client.post("/api/signs/recognise-frames", json={"frames": "not-a-list"})
        assert response.status_code == 400

    def test_rejects_too_many_frames(self, client):
        response = client.post("/api/signs/recognise-frames", json={"frames": [tiny_jpeg_b64()] * 17})
        assert response.status_code == 400

    def test_rejects_non_base64(self, client):
        response = client.post("/api/signs/recognise-frames", json={"frames": ["!!!not-base64!!!"]})
        assert response.status_code == 400

    def test_unconfigured_gemini_is_honest_503(self, client):
        # Tests run without a Gemini key: valid frames pass validation
        # and then hit the honest ASL_UNAVAILABLE gate — never a
        # fabricated recognition.
        response = client.post("/api/signs/recognise-frames", json={"frames": [tiny_jpeg_b64()]})
        assert response.status_code == 503
        body = response.get_json()
        assert body["error"]["code"] == "ASL_UNAVAILABLE"
