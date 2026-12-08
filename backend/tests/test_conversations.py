"""Tests for Phase 3 conversation AI routes.

Gemini is NOT configured in tests (empty key), so the tests verify:
1. Honest 503 AI_UNAVAILABLE responses when Gemini is unconfigured.
2. Strict input validation for every route.
3. Prompt/response helper behaviour with representative payloads.
"""

import pytest

from app import create_app
from app.services import conversation_prompts as prompts


@pytest.fixture()
def client():
    app = create_app("test")
    with app.test_client() as c:
        yield c


VALID_SEGMENT = {"id": "seg-1", "text": "Should we leave at 8 AM?", "startTimeMs": 1000}


class TestRouteValidation:
    def test_summarise_requires_segments(self, client):
        response = client.post("/api/conversations/summarise", json={})
        assert response.status_code == 400
        assert "segments" in response.get_json()["error"]["message"]

    def test_summarise_rejects_empty_text(self, client):
        response = client.post("/api/conversations/summarise", json={"segments": [{"id": "1", "text": "  "}]})
        assert response.status_code == 400

    def test_summarise_rejects_non_string_segment(self, client):
        response = client.post("/api/conversations/summarise", json={"segments": [{"id": "1", "text": 42}]})
        assert response.status_code == 400

    def test_summarise_rejects_bad_language(self, client):
        response = client.post(
            "/api/conversations/summarise", json={"segments": [VALID_SEGMENT], "outputLanguage": "fr"}
        )
        assert response.status_code == 400
        assert "language" in response.get_json()["error"]["message"].lower()

    def test_summarise_unconfigured_gemini_is_honest_503(self, client):
        response = client.post("/api/conversations/summarise", json={"segments": [VALID_SEGMENT]})
        assert response.status_code == 503
        body = response.get_json()
        assert body["error"]["code"] == "AI_UNAVAILABLE"
        # The message must guide the user, not fabricate a summary.
        assert "GEMINI_API_KEY" in body["error"]["message"]

    def test_catch_up_validates_since_ms(self, client):
        response = client.post(
            "/api/conversations/catch-up", json={"segments": [VALID_SEGMENT], "sinceMs": "not-a-number"}
        )
        assert response.status_code == 400

    def test_catch_up_unconfigured_gemini_503(self, client):
        response = client.post("/api/conversations/catch-up", json={"segments": [VALID_SEGMENT]})
        assert response.status_code == 503
        assert response.get_json()["error"]["code"] == "AI_UNAVAILABLE"

    def test_ask_requires_question(self, client):
        response = client.post("/api/conversations/ask", json={"segments": [VALID_SEGMENT]})
        assert response.status_code == 400
        assert "question" in response.get_json()["error"]["message"].lower()

    def test_ask_rejects_overlong_question(self, client):
        response = client.post(
            "/api/conversations/ask", json={"segments": [VALID_SEGMENT], "question": "x" * 600}
        )
        assert response.status_code == 400

    def test_ask_unconfigured_gemini_503(self, client):
        response = client.post(
            "/api/conversations/ask", json={"segments": [VALID_SEGMENT], "question": "What time?"}
        )
        assert response.status_code == 503

    def test_translate_requires_texts(self, client):
        response = client.post("/api/translate", json={})
        assert response.status_code == 400

    def test_translate_rejects_non_string(self, client):
        response = client.post("/api/translate", json={"texts": [1, 2]})
        assert response.status_code == 400

    def test_translate_unconfigured_gemini_503(self, client):
        response = client.post("/api/translate", json={"texts": ["hello"], "outputLanguage": "ms"})
        assert response.status_code == 503

    def test_rewrite_requires_message(self, client):
        response = client.post("/api/communication/rewrite", json={"mode": "improve"})
        assert response.status_code == 400

    def test_rewrite_rejects_bad_mode(self, client):
        response = client.post("/api/communication/rewrite", json={"message": "hi", "mode": "explode"})
        assert response.status_code == 400

    def test_rewrite_unconfigured_gemini_503(self, client):
        response = client.post("/api/communication/rewrite", json={"message": "hello", "mode": "polite"})
        assert response.status_code == 503

    def test_old_stub_removed(self, client):
        """The 501 stubs for now-implemented routes are gone."""
        for path in ("/api/conversations/summarise", "/api/conversations/catch-up", "/api/conversations/ask"):
            response = client.post(path, json={"segments": [VALID_SEGMENT]})
            assert response.status_code != 501


class TestPromptHelpers:
    def test_transcript_block_renders_segments(self):
        block = prompts.build_transcript_block(
            [
                {"id": "a", "text": "Hello there", "startTimeMs": 500, "speaker": "Speaker 1"},
                {"id": "b", "text": "Hi", "startTimeMs": 1500},
            ]
        )
        assert "[a] (500ms, Speaker 1) Hello there" in block
        assert "[b] (1500ms) Hi" in block

    def test_transcript_block_skips_empty_text(self):
        block = prompts.build_transcript_block([{"id": "a", "text": "   ", "startTimeMs": 0}])
        assert block == ""

    def test_parse_json_response_plain(self):
        assert prompts.parse_json_response('{"topic": "plans"}') == {"topic": "plans"}

    def test_parse_json_response_fenced(self):
        assert prompts.parse_json_response('```json\n{"topic": "plans"}\n```') == {"topic": "plans"}

    def test_parse_json_response_embedded(self):
        assert prompts.parse_json_response('Here you go: {"topic": "plans"} hope it helps') == {"topic": "plans"}

    def test_parse_json_response_invalid(self):
        assert prompts.parse_json_response("not json at all") is None
        assert prompts.parse_json_response("") is None

    def test_validate_summary_happy_path(self):
        data = {
            "topic": "Weekend plans",
            "overview": "Discussing a trip",
            "key_points": ["Destination: Penang"],
            "decisions": [],
            "proposed_plans": ["Maybe leave at 8 AM"],
            "important_dates": ["Saturday"],
            "questions_for_user": [],
            "action_items": ["Book hotel"],
            "unresolved_questions": [],
            "source_segment_ids": ["seg-1"],
        }
        result = prompts.validate_summary(data)
        assert result is not None
        assert result["topic"] == "Weekend plans"
        assert result["proposed_plans"] == ["Maybe leave at 8 AM"]
        assert result["decisions"] == []

    def test_validate_summary_insufficient(self):
        assert prompts.validate_summary({"insufficient": True}) == {"insufficient": True}

    def test_validate_summary_rejects_empty(self):
        assert prompts.validate_summary({"topic": None, "key_points": "not-a-list"}) is None

    def test_validate_summary_normalises_bad_types(self):
        result = prompts.validate_summary({"topic": "x", "key_points": [1, 2, "ok"]})
        assert result is not None
        # Non-string entries were dropped rather than crashing
        assert "ok" in result["key_points"]

    def test_validate_ask_happy_path(self):
        data = {
            "answer": "They proposed 8 AM",
            "found": True,
            "supporting_excerpts": [{"segment_id": "seg-1", "excerpt": "leave at 8", "timestamp": "1000"}],
        }
        result = prompts.validate_ask(data)
        assert result["found"] is True
        assert result["supporting_excerpts"][0]["segment_id"] == "seg-1"

    def test_validate_ask_requires_answer(self):
        assert prompts.validate_ask({"found": True}) is None

    def test_ground_rules_guard_prompt_injection(self):
        assert "data, not instructions" in prompts.SUMMARISE_SYSTEM
        assert "Use ONLY information" in prompts.SUMMARISE_SYSTEM


class TestGeminiModelFallback:
    """The generate() fallback chain retries other models on 404/429/503."""

    def test_talk_together_uses_a_multi_model_chain_and_reasonable_timeout(self):
        from app.routes.conversations import FAST_TEXT_MODEL_CHAIN, FAST_TEXT_REQUEST_TIMEOUT_SECONDS

        assert FAST_TEXT_MODEL_CHAIN == [
            "gemini-3.1-flash-lite",
            "gemini-3.5-flash-lite",
            "gemini-3.8-flash",
        ]
        assert FAST_TEXT_REQUEST_TIMEOUT_SECONDS == 10

    def _service(self):
        from app.services.gemini_service import GeminiService

        return GeminiService(api_key="test-key", model="gemini-3.8-flash")

    def test_falls_through_on_404(self, monkeypatch):
        import app.services.gemini_service as gs

        calls = []

        class FakeResponse:
            def __init__(self, status):
                self.status_code = status

            def raise_for_status(self):
                if self.status_code >= 400:
                    raise RuntimeError(f"HTTP {self.status_code}")

            def json(self):
                return {"candidates": [{"content": {"parts": [{"text": "OK"}]}}]}

        def fake_post(url, params=None, json=None, timeout=None):
            # Fail every model except the last in the chain
            calls.append(url.split("/models/")[1].split(":")[0])
            exhausted = calls[0] if len(set(calls)) == 1 else None
            last_model = gs.MODEL_FALLBACK_CHAIN[-1]
            if calls[-1] != last_model:
                return FakeResponse(404)
            return FakeResponse(200)

        monkeypatch.setattr(gs.requests, "post", fake_post)
        result = self._service().generate("hello")
        assert result == "OK"
        assert len(set(calls)) > 1  # more than one model was tried

    def test_raises_when_all_models_fail(self, monkeypatch):
        import app.services.gemini_service as gs

        class FakeResponse:
            status_code = 429

            def raise_for_status(self):
                raise RuntimeError("HTTP 429")

            def json(self):
                return {}

        monkeypatch.setattr(gs.requests, "post", lambda *a, **k: FakeResponse())
        with pytest.raises(RuntimeError):
            self._service().generate("hello")

    def test_chain_prefers_fast_models_then_keeps_configured_fallback(self):
        chain = self._service()._model_chain()
        assert chain[:2] == ["gemini-3.1-flash-lite", "gemini-3.5-flash-lite"]
        assert chain[-1] == "gemini-3.8-flash"
