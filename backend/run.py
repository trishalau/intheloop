#!/usr/bin/env python3
"""Development entry point for the InTheLoop backend."""

from app import create_app

app = create_app()

if __name__ == "__main__":
    import os

    port = int(os.environ.get("PORT", app.config["PORT"]))
    app.run(host="127.0.0.1", port=port)
