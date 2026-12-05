"""Application factory for the InTheLoop Flask backend."""

import logging

from flask import Flask
from flask_cors import CORS

from app.config import get_config
from app.utils.responses import register_error_handlers


def create_app(app_env: str | None = None) -> Flask:
    """Create and configure the Flask application."""
    config_class = get_config(app_env)
    app = Flask(__name__)
    app.config.from_object(config_class)
    app.config.from_object(config_class.build())

    _configure_logging(app)
    _configure_cors(app)

    from app.routes.health import health_bp
    from app.routes.future import future_bp
    from app.routes.sound import sound_bp
    from app.routes.conversations import conversations_bp
    from app.routes.signs import signs_bp
    from app.routes.voice import voice_bp
    from app.routes.appointments import appointments_bp
    from app.routes.assistant import assistant_bp

    app.register_blueprint(health_bp)
    app.register_blueprint(future_bp)
    app.register_blueprint(sound_bp)
    app.register_blueprint(conversations_bp)
    app.register_blueprint(signs_bp)
    app.register_blueprint(voice_bp)
    app.register_blueprint(appointments_bp)
    app.register_blueprint(assistant_bp)

    register_error_handlers(app)

    # Load the YAMNet sound model in the background so the first
    # classification request finds it ready (skipped in tests, which
    # trigger loading explicitly).
    if not app.config["TESTING"]:
        from app.services.sound_service import get_sound_service

        get_sound_service().start_background_load()

    return app


def _configure_logging(app: Flask) -> None:
    level = logging.DEBUG if app.config["DEBUG"] else logging.INFO
    logging.basicConfig(
        level=level,
        format="%(asctime)s %(levelname)s %(name)s: %(message)s",
    )
    # requests/urllib3 include full URLs in DEBUG logs. Gemini API keys are
    # query parameters on some requests, so never allow those URLs into logs.
    logging.getLogger("urllib3").setLevel(logging.WARNING)
    if app.config["APP_ENV"] == "production":
        # Production: keep request logs lean (WARN for werkzeug) so private
        # request bodies never appear in logs at info level.
        logging.getLogger("werkzeug").setLevel(logging.WARNING)


def _configure_cors(app: Flask) -> None:
    origins = app.config["CORS_ORIGINS"]
    CORS(
        app,
        origins=origins,
        methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
        allow_headers=["Content-Type"],
        max_age=86400,
    )
