"""Environment-based configuration for the InTheLoop backend."""

import os

from dotenv import load_dotenv

# Load backend/.env when present (never committed; see .env.example).
load_dotenv(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"))

BASE_DIR = os.path.abspath(os.path.dirname(os.path.dirname(__file__)))


class BaseConfig:
    APP_ENV = os.environ.get("APP_ENV", "development")
    PORT = int(os.environ.get("PORT", "8000"))
    SECRET_KEY = os.environ.get("SECRET_KEY", "dev-only-secret")

    # CORS
    FRONTEND_URL = os.environ.get("FRONTEND_URL", "http://localhost:5173")
    EXTRA_ORIGINS = [
        origin.strip()
        for origin in os.environ.get("CORS_EXTRA_ORIGINS", "").split(",")
        if origin.strip()
    ]

    # Gemini
    GEMINI_API_KEY = os.environ.get("GEMINI_API_KEY", "")
    GEMINI_MODEL = os.environ.get("GEMINI_MODEL", "gemini-4-hydrogen")
    GEMINI_TIMEOUT_SECONDS = float(os.environ.get("GEMINI_TIMEOUT_SECONDS", "15"))

    # Supabase / database
    SUPABASE_URL = os.environ.get("SUPABASE_URL", "")
    SUPABASE_SERVICE_ROLE_KEY = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "")

    # ASL recognition providers (Phase 4)
    ASL_PROVIDER = os.environ.get("ASL_PROVIDER", "")
    SIGN_SPEAK_API_KEY = os.environ.get("SIGN_SPEAK_API_KEY", "")
    SIGN_SPEAK_MODEL = os.environ.get("SIGN_SPEAK_MODEL", "SLR.2.sm")
    SENSIFAI_API_KEY = os.environ.get("SENSIFAI_API_KEY", "")

    # Uploads
    MAX_CONTENT_LENGTH = 25 * 1024 * 1024  # 25 MB request cap

    # Materialised CORS origin list (flask's from_object skips properties).
    CORS_ORIGINS: list[str] = []

    @classmethod
    def build(cls) -> "BaseConfig":
        """Create an instance with environment-derived fields resolved."""
        instance = cls()
        instance.FRONTEND_URL = os.environ.get("FRONTEND_URL", cls.FRONTEND_URL)
        instance.CORS_ORIGINS = instance.cors_origins
        return instance

    @property
    def cors_origins(self) -> list[str]:
        return [self.FRONTEND_URL, *self.EXTRA_ORIGINS]

    @property
    def is_production(self) -> bool:
        return self.APP_ENV == "production"


class DevelopmentConfig(BaseConfig):
    DEBUG = True


class TestingConfig(BaseConfig):
    TESTING = True
    APP_ENV = "test"
    GEMINI_API_KEY = ""  # tests must never hit a real API


class ProductionConfig(BaseConfig):
    DEBUG = False


CONFIG_MAP = {
    "development": DevelopmentConfig,
    "test": TestingConfig,
    "production": ProductionConfig,
}


def get_config(app_env: str | None = None) -> type[BaseConfig]:
    env = (app_env or os.environ.get("APP_ENV", "development")).lower()
    return CONFIG_MAP.get(env, DevelopmentConfig)
