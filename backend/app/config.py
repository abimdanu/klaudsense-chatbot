import os
from typing import Any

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


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    database_url: str = "postgresql+asyncpg://kaio:kaio@localhost:5432/kaio"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"
    embedding_dim: int = 1536
    embedding_dimension: int = 1536
    default_workspace_id: str = "ws_default"

    aws_region: str = "ap-southeast-3"
    aws_access_key_id: str | None = None
    aws_secret_access_key: str | None = None
    aws_bearer_token_bedrock: str | None = None
    bedrock_embedding_model_id: str = "global.cohere.embed-v4:0"
    gemini_api_key: str = ""
    openai_api_key: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [
            origin.strip() for origin in self.cors_origins.split(",") if origin.strip()
        ]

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
