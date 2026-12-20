import os
from pathlib import Path
from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings
from typing import Optional


_WEAK_SECRET_PREFIXES = (
    "your-super-secret",
    "change-me",
    "secret",
    "dev-secret",
    "replace_with_",
)


class Settings(BaseSettings):
    # Application
    APP_NAME: str = "Spark Innovation Center API"
    APP_VERSION: str = "1.0.0"
    DEBUG: bool = False

    # Supabase
    SUPABASE_URL: str = ""
    SUPABASE_SERVICE_KEY: str = ""

    # JWT
    SECRET_KEY: str = ""
    ALGORITHM: str = "HS256"
    ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    REFRESH_TOKEN_EXPIRE_DAYS: int = 7

    # CORS & Host Security
    CORS_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000,https://sparkinnovation.vercel.app,https://icms-topaz.vercel.app"
    TRUSTED_HOSTS: str = "localhost,127.0.0.1,spark-innovation.onrender.com"

    # File Upload
    UPLOAD_DIR: str = "uploads"
    MAX_FILE_SIZE: int = 10 * 1024 * 1024  # 10MB

    # Email Configuration (Brevo HTTP API)
    BREVO_API_KEY: str = ""
    FROM_EMAIL: str = ""

    # Google Drive Storage
    GOOGLE_CREDENTIALS_JSON: Optional[str] = None
    GOOGLE_DRIVE_FOLDER_ID: str = ""

    # Runtime / Environment
    PYTHONUNBUFFERED: Optional[str] = None

    # SMS settings (disabled, mock, twilio, msg91, fast2sms, aws_sns)
    SMS_PROVIDER: str = "disabled"
    ENABLE_DEMO_OTP: bool = False
    TWILIO_ACCOUNT_SID: str = ""
    TWILIO_AUTH_TOKEN: str = ""
    TWILIO_FROM_NUMBER: str = ""
    MSG91_AUTH_KEY: str = ""
    MSG91_TEMPLATE_ID: str = ""
    FAST2SMS_API_KEY: str = ""
    AWS_ACCESS_KEY_ID: str = ""
    AWS_SECRET_ACCESS_KEY: str = ""
    AWS_REGION: str = "us-east-1"

    # Rate Limiting
    RATE_LIMIT_ENABLED: bool = True

    @field_validator("DEBUG", mode="before")
    @classmethod
    def coerce_debug_flag(cls, v):
        if isinstance(v, bool):
            return v
        if isinstance(v, str):
            norm = v.strip().lower()
            if norm in {"true", "1", "yes", "on", "debug"}:
                return True
            if norm in {"false", "0", "no", "off", "release", "prod", "production", ""}:
                return False
        return False

    @field_validator("ALGORITHM")
    @classmethod
    def validate_algorithm(cls, v: str) -> str:
        allowed = {"HS256", "HS384", "HS512"}
        if v not in allowed:
            raise ValueError(f"Unsupported JWT algorithm: {v}")
        return v

    @model_validator(mode="after")
    def validate_security_settings(self) -> "Settings":
        secret = (self.SECRET_KEY or "").strip()
        lower = secret.lower()
        if len(secret) < 32 or any(lower.startswith(p) for p in _WEAK_SECRET_PREFIXES):
            raise ValueError(
                "SECRET_KEY must be set in environment/.env to a strong random string of at least 32 characters."
            )
        if not self.DEBUG and self.ENABLE_DEMO_OTP:
            raise ValueError("ENABLE_DEMO_OTP cannot be enabled when DEBUG=False.")
        return self

    @property
    def cors_origins_list(self) -> list[str]:
        origins = [origin.strip().rstrip("/") for origin in self.CORS_ORIGINS.split(",") if origin.strip()]
        # Keep the deployed SPARK portal allowed even when Render overrides CORS_ORIGINS.
        required_origins = (
            "https://sparkinnovation.vercel.app",
            "https://icms-topaz.vercel.app",
        )
        origins.extend(origin for origin in required_origins if origin not in origins)
        # Never permit wildcard CORS when credentials or auth headers are used
        return [o for o in origins if o != "*"]

    @property
    def trusted_hosts_list(self) -> list[str]:
        hosts: list[str] = []
        for raw in self.TRUSTED_HOSTS.split(","):
            h = raw.strip().strip('"').strip("'").lower()
            h = h.removeprefix("https://").removeprefix("http://").split("/")[0].split(":")[0]
            if h and h not in hosts:
                hosts.append(h)
        render_host = os.environ.get("RENDER_EXTERNAL_HOSTNAME", "").strip().lower()
        if render_host and render_host not in hosts:
            hosts.append(render_host)
        return hosts or ["localhost", "127.0.0.1"]

    class Config:
        env_file = str(Path(__file__).resolve().parent.parent.parent / ".env")
        case_sensitive = True
        extra = "ignore"


settings = Settings()
