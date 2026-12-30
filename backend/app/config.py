import os
from typing import Any
from urllib.parse import urlparse

from pydantic_settings import BaseSettings, SettingsConfigDict


def is_configured_secret(value: str | None) -> bool:
    """Return True when a credential value is present and not a placeholder."""
    if not value:
        return False
    cleaned = value.strip()
    if not cleaned:
        return False
    lowered = cleaned.lower()
    return not any(
        token in lowered for token in ("placeholder", "changeme", "your-", "xxx")
    )


def normalize_origin(raw: str) -> str | None:
    cleaned = raw.strip()
    if not cleaned or cleaned.lower() == "null":
        return None
    parsed = urlparse(cleaned)
    if parsed.scheme not in {"http", "https"} or not parsed.netloc:
        return None
    return f"{parsed.scheme.lower()}://{parsed.netloc.lower()}"


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    environment: str = "development"
    enable_api_docs: bool | None = None

    database_url: str = "postgresql+asyncpg://kaio:kaio@localhost:5432/kaio"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    studio_allowed_origins: str = ""
    embedding_dim: int = 1536
    embedding_dimension: int = 1536
    default_workspace_id: str = "ws_default"

    auth_cookie_secure: bool = False
    auth_session_idle_hours: int = 24
    auth_session_absolute_days: int = 7

    aws_region: str = "ap-southeast-3"
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    aws_bearer_token_bedrock: str | None = None
    bedrock_embedding_model_id: str = "global.cohere.embed-v4:0"
    gemini_api_key: str = ""
    openai_api_key: str = ""

    waha_base_url: str = "http://127.0.0.1:3000"
    waha_api_key: str = "kaio-dev-waha-key"
    waha_webhook_secret: str = "kaio-dev-waha-webhook-secret"
    waha_webhook_url: str = "http://host.docker.internal:8000/api/webhooks/waha"
    waha_default_session: str = "default"
    whatsapp_typing_delay_seconds: float = 1.5
    whatsapp_seen_to_typing_delay_seconds: float = 2.0
    whatsapp_min_typing_duration_seconds: float = 2.5
    whatsapp_unsupported_media_reply: str = (
        "Maaf, saat ini aku baru bisa membaca pesan teks ya. Boleh ketik pertanyaannya?"
    )
    whatsapp_error_fallback_reply: str = (
        "Maaf, sistem sedang sibuk sebentar. Boleh kirim ulang pesannya?"
    )

    @property
    def cors_origin_list(self) -> list[str]:
        return [
            origin.strip() for origin in self.cors_origins.split(",") if origin.strip()
        ]

    @property
    def studio_origin_set(self) -> set[str]:
        source = self.studio_allowed_origins.strip() or self.cors_origins
        origins: set[str] = set()
        for raw in source.split(","):
            normalized = normalize_origin(raw)
            if normalized:
                origins.add(normalized)
        return origins

    @property
    def auth_cookie_name(self) -> str:
        return "__Host-kaio_session" if self.auth_cookie_secure else "kaio_session"

    @property
    def docs_enabled(self) -> bool:
        if self.enable_api_docs is not None:
            return self.enable_api_docs
        return self.environment.strip().lower() != "production"

    @property
    def has_bedrock_credentials(self) -> bool:
        has_iam_pair = is_configured_secret(
            self.aws_access_key_id
        ) and is_configured_secret(self.aws_secret_access_key)
        has_bearer = is_configured_secret(self.aws_bearer_token_bedrock)
        return has_iam_pair or has_bearer

    def bedrock_client_kwargs(self) -> dict[str, Any]:
        client_kwargs: dict[str, Any] = {"region_name": self.aws_region}
        if is_configured_secret(self.aws_access_key_id) and is_configured_secret(
            self.aws_secret_access_key
        ):
            client_kwargs["aws_access_key_id"] = (self.aws_access_key_id or "").strip()
            client_kwargs["aws_secret_access_key"] = (
                self.aws_secret_access_key or ""
            ).strip()
        elif is_configured_secret(self.aws_bearer_token_bedrock):
            # botocore's ScopedEnvTokenProvider reads AWS_BEARER_TOKEN_BEDROCK from os.environ.
            os.environ.setdefault(
                "AWS_BEARER_TOKEN_BEDROCK",
                (self.aws_bearer_token_bedrock or "").strip(),
            )
        return client_kwargs


settings = Settings()
