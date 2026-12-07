"""Infrastructure routes: health, config, capabilities."""

import datetime
import logging

from flask import Blueprint, current_app

from app.utils.responses import ok

health_bp = Blueprint("health", __name__, url_prefix="/api")
logger = logging.getLogger(__name__)

API_VERSION = "0.1.0"


@health_bp.get("/health")
def health():
    return ok(
        {
            "status": "ok",
            "environment": current_app.config["APP_ENV"],
            "version": API_VERSION,
            "time": datetime.datetime.now(datetime.UTC).isoformat(),
        }
    )


@health_bp.get("/config")
def config():
    """Non-secret runtime configuration (never exposes keys)."""
    return ok(
        {
            "appName": "intheloop.",
            "apiVersion": API_VERSION,
            "environment": current_app.config["APP_ENV"],
            "geminiModel": current_app.config["GEMINI_MODEL"],
            "corsOrigins": current_app.config["CORS_ORIGINS"],
        }
    )


@health_bp.get("/capabilities")
def capabilities():
    """
    Report ACTUAL availability of backend services: Gemini key presence,
    database connectivity, and which module features are implemented.
    Unimplemented features are reported false — clients must never be
    told something works when it does not.
    """
    from app.services.gemini_service import get_gemini_service

    gemini = get_gemini_service()
    from app.services.sound_service import get_sound_service

    sound_service = get_sound_service()
    sound_status = sound_service.status()
    # HearHome now runs YAMNet in the browser. Keep the legacy API classifier
    # available for diagnostics, but never start its TensorFlow runtime merely
    # because a page asks for capabilities.
    features = {
        # Legacy backend diagnostic route only. HearHome's main UI runs its
        # model locally and does not depend on this backend capability.
        "audio_classify": sound_status["available"],
        # Everything below is honestly false until its phase lands.
        "speech_transcribe": False,  # Phase 3 (Whisper)
        "conversation_summarise": False,  # Phase 3
        "conversation_catch_up": False,  # Phase 3
        "conversation_ask": False,  # Phase 3
        "voice_message_process": False,  # Phase 5
        "appointment_summarise": False,  # Phase 5
        "queue_match": False,  # Phase 5
        "sign_recognise": False,  # Phase 4 (Gemini ASL)
        "video_token": False,  # Phase 4
        "activity_store": False,  # requires accounts/DB (later phase)
        "settings_store": False,  # local storage in Phase 1
    }
    features["sign_recognise"] = gemini.configured

    return ok(
        {
            "gemini": gemini.configured,
            "database": False,  # no remote DB wired yet
            "sound_model": sound_status,
            "asl_provider": {
                "available": gemini.configured,
                "provider": "gemini",
                "model": gemini.model,
            },
            "features": features,
        }
    )
