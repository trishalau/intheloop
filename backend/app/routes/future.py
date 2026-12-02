"""Future module endpoints (Phases 2–5).

Every route here is a stub that returns an explicit 501 NOT_IMPLEMENTED
response with the phase in which it will land. None of them fabricate
transcripts, summaries, detections or connection statuses.
"""

from flask import Blueprint

from app.utils.responses import unavailable

future_bp = Blueprint("future", __name__, url_prefix="/api")


def _stub(feature: str, phase: str):
    def handler():
        return unavailable(feature, phase)

    handler.__name__ = f"stub_{feature.replace('/', '_').replace('-', '_')}"
    return handler


ROUTE_PLAN = {
    "/audio/classify": ("environmental sound classification", "Phase 2"),
    "/speech/transcribe": ("speech transcription", "Phase 3"),
    "/conversations/summarise": ("conversation summarisation", "Phase 3"),
    "/conversations/catch-up": ("catch-me-up summaries", "Phase 3"),
    "/conversations/ask": ("conversational Q&A", "Phase 3"),
    "/voice-messages/process": ("voice message processing", "Phase 5"),
    "/appointments/summarise": ("appointment summarisation", "Phase 5"),
    "/queue/match": ("queue number matching", "Phase 5"),
    "/signs/recognise": ("sign recognition", "Phase 4"),
    "/video/token": ("video call tokens", "Phase 4"),
}

for route, (feature, phase) in ROUTE_PLAN.items():
    future_bp.add_url_rule(route, view_func=_stub(feature, phase), methods=["POST"])


@future_bp.get("/activity")
def list_activity():
    return unavailable("activity history", "a later phase (local-only in Phase 1)")


@future_bp.post("/activity")
def create_activity():
    return unavailable("activity recording", "a later phase (local-only in Phase 1)")


@future_bp.delete("/activity/<int:activity_id>")
def delete_activity(activity_id):
    return unavailable("activity deletion", "a later phase (local-only in Phase 1)")


@future_bp.get("/settings")
def get_settings():
    return unavailable("server-side settings", "a later phase (local-only in Phase 1)")


@future_bp.put("/settings")
def update_settings():
    return unavailable("server-side settings", "a later phase (local-only in Phase 1)")
