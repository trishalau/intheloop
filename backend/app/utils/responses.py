"""Centralised JSON responses and error handling."""

import logging
from flask import jsonify

logger = logging.getLogger(__name__)


def ok(data=None, status=200):
    """Standard success envelope."""
    body = {"status": "ok"}
    if data is not None:
        body["data"] = data
    return jsonify(body), status


def error(message: str, status=400, code=None):
    """Standard error envelope."""
    body = {"status": "error", "error": {"message": message}}
    if code:
        body["error"]["code"] = code
    return jsonify(body), status


def unavailable(feature: str, phase=None):
    """Explicit not-implemented response — never fabricate results."""
    message = f"'{feature}' is not implemented yet."
    if phase:
        message += f" Planned for {phase}."
    logger.info("unavailable endpoint requested: %s", feature)
    return jsonify(
        {
            "status": "unavailable",
            "error": {
                "code": "NOT_IMPLEMENTED",
                "message": message,
            },
        }
    ), 501


def register_error_handlers(app):
    """Attach consistent JSON error handling to the app."""

    @app.errorhandler(400)
    def bad_request(_e):
        return error("Bad request", 400)

    @app.errorhandler(404)
    def not_found(_e):
        return error("Endpoint not found", 404)

    @app.errorhandler(405)
    def method_not_allowed(_e):
        return error("Method not allowed", 405)

    @app.errorhandler(413)
    def too_large(_e):
        return error("Uploaded file is too large", 413)

    @app.errorhandler(500)
    def internal_error(e):
        logger.exception("internal error: %s", e)
        # Never leak internals in production.
        return error("Internal server error", 500)
