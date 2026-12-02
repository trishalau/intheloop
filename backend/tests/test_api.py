"""Backend unit tests for the InTheLoop Flask API."""

import json

import pytest

from app import create_app


@pytest.fixture()
def client():
    app = create_app("test")
    app.config["TESTING"] = True
    with app.test_client() as test_client:
        yield test_client


class TestHealthEndpoints:
    def test_health_returns_ok(self, client):
        response = client.get("/api/health")
        assert response.status_code == 200
        body = response.get_json()
        assert body["status"] == "ok"
        data = body["data"]
        assert data["environment"] == "test"
        assert "version" in data
        assert "time" in data

    def test_config_reports_non_secret_settings(self, client):
        response = client.get("/api/config")
        assert response.status_code == 200
        data = response.get_json()["data"]
        assert data["appName"] == "intheloop."
        assert data["environment"] == "test"
        # No secret material may ever appear in the config endpoint.
        raw = response.get_data(as_text=True)
        for secret in ("SECRET_KEY", "SERVICE_ROLE", "GEMINI_API_KEY", "AIza"):
            assert secret not in raw

    def test_capabilities_honest_about_unimplemented(self, client):
        response = client.get("/api/capabilities")
        assert response.status_code == 200
        data = response.get_json()["data"]
        # No key configured in tests → Gemini must report false.
        assert data["gemini"] is False
        assert data["database"] is False
        for feature, implemented in data["features"].items():
            assert implemented is False, f"{feature} must not claim to work"

    def test_cors_headers_present(self, client):
        response = client.get(
            "/api/health", headers={"Origin": "http://localhost:5173"}
        )
        assert response.headers.get("Access-Control-Allow-Origin") == "http://localhost:5173"

    def test_cors_rejects_unknown_origin(self, client):
        response = client.get("/api/health", headers={"Origin": "https://evil.example"})
        assert response.headers.get("Access-Control-Allow-Origin") != "https://evil.example"


class TestFutureRoutes:
    """Every future endpoint must return an honest 501 — never fake data."""

    POST_ROUTES = [
        "/api/audio/classify",
        "/api/speech/transcribe",
        "/api/conversations/summarise",
        "/api/conversations/catch-up",
        "/api/conversations/ask",
        "/api/voice-messages/process",
        "/api/appointments/summarise",
        "/api/queue/match",
        "/api/signs/recognise",
        "/api/video/token",
    ]

    @pytest.mark.parametrize("route", POST_ROUTES)
    def test_post_stubs_return_501(self, client, route):
        response = client.post(route, json={"input": "test"})
        assert response.status_code == 501
        body = response.get_json()
        assert body["status"] == "unavailable"
        assert body["error"]["code"] == "NOT_IMPLEMENTED"
        # No fabricated content of any kind.
        assert "transcript" not in json.dumps(body).lower() or "not implemented" in body["error"]["message"].lower()

    def test_activity_get_returns_501(self, client):
        assert client.get("/api/activity").status_code == 501

    def test_activity_post_returns_501(self, client):
        assert client.post("/api/activity", json={"x": 1}).status_code == 501

    def test_activity_delete_returns_501(self, client):
        assert client.delete("/api/activity/123").status_code == 501

    def test_settings_get_returns_501(self, client):
        assert client.get("/api/settings").status_code == 501

    def test_settings_put_returns_501(self, client):
        assert client.put("/api/settings", json={"x": 1}).status_code == 501


class TestErrorHandling:
    def test_unknown_endpoint_returns_json_404(self, client):
        response = client.get("/api/does-not-exist")
        assert response.status_code == 404
        assert response.get_json()["error"]["message"] == "Endpoint not found"

    def test_method_not_allowed_returns_json_405(self, client):
        response = client.delete("/api/health")
        assert response.status_code == 405
        assert response.get_json()["error"]["message"] == "Method not allowed"


class TestGeminiService:
    def test_unconfigured_service_is_honestly_unavailable(self):
        from app.services.gemini_service import GeminiService

        service = GeminiService(api_key="", model="gemini-2.0-flash")
        assert service.configured is False
        assert service.is_available() is False
        with pytest.raises(RuntimeError):
            service.generate("hello")
