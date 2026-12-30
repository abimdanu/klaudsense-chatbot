import asyncio
import logging
import re
import time
from typing import Any

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from google import genai
from google.genai import types
from openai import AsyncOpenAI
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import is_configured_secret, settings
from app.database import AsyncSessionLocal
from app.models import AgentORM, ModelConfigORM

logger = logging.getLogger(__name__)

_TEMPERATURE_MAP: dict[str, float] = {
    "precise": 0.1,
    "balance": 0.5,
    "balanced": 0.5,
    "creative": 0.8,
}


class LLMProviderError(RuntimeError):
    """Raised when a configured live LLM provider fails and no fallback succeeds."""


def resolve_temperature(agent: AgentORM) -> float | None:
    preset = (agent.temperature_preset or "default").lower()
    if preset == "default":
        return None
    if preset == "custom":
        if agent.temperature_value is None:
            return None
        return max(0.0, min(1.0, float(agent.temperature_value)))
    return _TEMPERATURE_MAP.get(preset)


_BEDROCK_MODEL_PREFIXES = (
    "anthropic.",
    "amazon.",
    "meta.",
    "global.",
    "us.",
    "eu.",
    "apac.",
    "jp.",
    "au.",
    "qwen.",
    "deepseek.",
    "mistral.",
    "cohere.",
    "arn:aws:bedrock:",
)


def _detect_provider(model_id: str) -> tuple[str, str]:
    if model_id.startswith("bedrock/"):
        return "bedrock", model_id.removeprefix("bedrock/")
    if model_id.startswith(_BEDROCK_MODEL_PREFIXES):
        return "bedrock", model_id

    if model_id.startswith("gemini/"):
        return "gemini", model_id.removeprefix("gemini/")
    if model_id.startswith("google/"):
        return "gemini", model_id.removeprefix("google/")
    if model_id.startswith("gemini-"):
        return "gemini", model_id

    if model_id.startswith("openai/"):
        return "openai", model_id.removeprefix("openai/")
    if model_id.startswith(("gpt-", "o1-", "o3-", "o4-")):
        return "openai", model_id

    raise ValueError(f"Unsupported model identifier: {model_id}")


def _provider_has_credentials(provider: str) -> bool:
    if provider == "bedrock":
        return settings.has_bedrock_credentials
    if provider == "gemini":
        return is_configured_secret(settings.gemini_api_key)
    if provider == "openai":
        return is_configured_secret(settings.openai_api_key)
    return False


_BEDROCK_EMPTY_RETRY_DELAY_SECONDS = 0.5
_BEDROCK_TRANSIENT_ERROR_CODES = frozenset(
    {
        "ThrottlingException",
        "TooManyRequestsException",
        "ServiceUnavailableException",
        "InternalServerException",
        "ModelNotReadyException",
    }
)
_BEDROCK_TRANSIENT_RETRY_DELAYS = (1.2, 2.5)
# total_max_attempts=1 disables botocore retries (max_attempts=1 allows 1 retry).
_BEDROCK_BOTO_CONFIG = Config(
    connect_timeout=5,
    read_timeout=18,
    retries={"total_max_attempts": 1, "mode": "standard"},
)


def _call_bedrock_converse_once(
    client: Any,
    request_kwargs: dict[str, Any],
    clean_model_id: str,
) -> tuple[dict[str, Any], dict[str, Any]]:
    active_kwargs = request_kwargs
    transient_attempt = 0
    temp_retried = False

    while True:
        inference_config = active_kwargs.get("inferenceConfig", {})
        try:
            return client.converse(**active_kwargs), active_kwargs
        except ClientError as exc:
            err = exc.response.get("Error", {})
            code = err.get("Code", "ClientError")
            msg = err.get("Message", str(exc))
            if (
                not temp_retried
                and code == "ValidationException"
                and "temperature" in msg.lower()
                and "temperature" in inference_config
            ):
                logger.warning(
                    "Bedrock model '%s' rejected 'temperature'; retrying without temperature.",
                    clean_model_id,
                )
                active_kwargs = {
                    **active_kwargs,
                    "inferenceConfig": {
                        k: v for k, v in inference_config.items() if k != "temperature"
                    },
                }
                temp_retried = True
                continue
            if (
                code in _BEDROCK_TRANSIENT_ERROR_CODES
                and transient_attempt < len(_BEDROCK_TRANSIENT_RETRY_DELAYS)
            ):
                delay = _BEDROCK_TRANSIENT_RETRY_DELAYS[transient_attempt]
                transient_attempt += 1
                logger.warning(
                    "Bedrock transient error (%s) for '%s'; retry %d/%d in %.1fs.",
                    code,
                    clean_model_id,
                    transient_attempt,
                    len(_BEDROCK_TRANSIENT_RETRY_DELAYS),
                    delay,
                )
                time.sleep(delay)
                continue
            raise LLMProviderError(
                f"Bedrock error ({code}) for '{clean_model_id}' in {settings.aws_region}: {msg}"
            ) from exc
        except BotoCoreError as exc:
            raise LLMProviderError(
                f"Bedrock SDK error for '{clean_model_id}' in {settings.aws_region}: {exc}"
            ) from exc


def _invoke_bedrock_converse(
    clean_model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float | None,
    max_tokens: int,
) -> str:
    client = boto3.client(
        "bedrock-runtime",
        **settings.bedrock_client_kwargs(),
        config=_BEDROCK_BOTO_CONFIG,
    )
    converse_messages = [
        {
            "role": "assistant" if m.get("role") == "assistant" else "user",
            "content": [{"text": m["content"]}],
        }
        for m in messages
        if m.get("content")
    ]
    inference_config: dict[str, Any] = {"maxTokens": max_tokens}
    if temperature is not None:
        inference_config["temperature"] = float(temperature)

    request_kwargs: dict[str, Any] = {
        "modelId": clean_model_id,
        "messages": converse_messages,
        "inferenceConfig": inference_config,
    }
    if system_prompt.strip():
        request_kwargs["system"] = [{"text": system_prompt.strip()}]

    active_kwargs = request_kwargs
    last_stop_reason: Any = None
    for attempt in (1, 2):
        response, active_kwargs = _call_bedrock_converse_once(
            client, active_kwargs, clean_model_id
        )
        parts = response.get("output", {}).get("message", {}).get("content", [])
        text_blocks = [
            part["text"]
            for part in parts
            if isinstance(part, dict) and isinstance(part.get("text"), str)
        ]
        reply = "\n".join(text_blocks).strip()
        if reply:
            return reply

        last_stop_reason = response.get("stopReason")
        usage = response.get("usage")
        block_keys = [
            sorted(part.keys()) for part in parts if isinstance(part, dict)
        ]
        logger.warning(
            "Bedrock returned an empty completion for '%s' (attempt %d/2): "
            "stopReason=%s usage=%s content_block_keys=%s",
            clean_model_id,
            attempt,
            last_stop_reason,
            usage,
            block_keys,
        )
        if attempt == 1:
            if last_stop_reason == "max_tokens":
                current_inf_cfg = active_kwargs.get("inferenceConfig", {})
                current_max = int(current_inf_cfg.get("maxTokens", max_tokens))
                bumped_max = min(current_max * 2, 8192)
                if bumped_max > current_max:
                    active_kwargs = {
                        **active_kwargs,
                        "inferenceConfig": {
                            **current_inf_cfg,
                            "maxTokens": bumped_max,
                        },
                    }
            time.sleep(_BEDROCK_EMPTY_RETRY_DELAY_SECONDS)

    raise LLMProviderError(
        f"Bedrock returned an empty completion for '{clean_model_id}' "
        f"(stopReason={last_stop_reason})"
    )


async def _call_bedrock(
    model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float | None,
    max_tokens: int = 4096,
) -> str:
    clean_model_id = model_id.removeprefix("bedrock/")
    return await asyncio.to_thread(
        _invoke_bedrock_converse,
        clean_model_id,
        system_prompt,
        messages,
        temperature,
        max_tokens,
    )


async def _call_gemini(
    clean_model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float | None,
    max_tokens: int,
) -> str:
    if not is_configured_secret(settings.gemini_api_key):
        raise RuntimeError("GEMINI_API_KEY is not configured")

    client = genai.Client(api_key=settings.gemini_api_key)
    contents = [
        types.Content(
            role="model" if m["role"] == "assistant" else "user",
            parts=[types.Part.from_text(text=m["content"])],
        )
        for m in messages
    ]
    config_kwargs: dict[str, Any] = {
        "system_instruction": system_prompt,
        "max_output_tokens": max_tokens,
    }
    if temperature is not None:
        config_kwargs["temperature"] = temperature
    response = await client.aio.models.generate_content(
        model=clean_model_id,
        contents=contents,
        config=types.GenerateContentConfig(**config_kwargs),
    )
    reply = (response.text or "").strip()
    if not reply:
        raise LLMProviderError("Gemini returned an empty completion")
    return reply


async def _call_openai(
    clean_model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float | None,
    max_tokens: int,
) -> str:
    if not is_configured_secret(settings.openai_api_key):
        raise RuntimeError("OPENAI_API_KEY is not configured")

    client = AsyncOpenAI(api_key=settings.openai_api_key)
    chat_messages = [{"role": "system", "content": system_prompt}, *messages]
    create_kwargs: dict[str, Any] = {
        "model": clean_model_id,
        "messages": chat_messages,
        "max_tokens": max_tokens,
    }
    if temperature is not None:
        create_kwargs["temperature"] = temperature
    response = await client.chat.completions.create(
        **create_kwargs,  # type: ignore[arg-type]
    )
    reply = (response.choices[0].message.content or "").strip()
    if not reply:
        raise LLMProviderError("OpenAI returned an empty completion")
    return reply


async def _invoke_provider(
    model_id: str,
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float | None,
    max_tokens: int,
    provider_override: str | None = None,
) -> str:
    if provider_override == "bedrock":
        provider, clean_id = "bedrock", model_id.removeprefix("bedrock/")
    elif provider_override == "gemini":
        provider, clean_id = "gemini", model_id.removeprefix("google/").removeprefix("gemini/")
    elif provider_override == "openai":
        provider, clean_id = "openai", model_id.removeprefix("openai/")
    else:
        provider, clean_id = _detect_provider(model_id)
    if provider == "bedrock":
        return await _call_bedrock(
            model_id=model_id,
            system_prompt=system_prompt,
            messages=messages,
            temperature=temperature,
            max_tokens=max_tokens,
        )
    if provider == "gemini":
        return await _call_gemini(
            clean_id,
            system_prompt,
            messages,
            temperature,
            max_tokens,
        )
    return await _call_openai(
        clean_id,
        system_prompt,
        messages,
        temperature,
        max_tokens,
    )


async def _get_model_status_map(
    candidates: list[str],
    db: AsyncSession | None,
) -> dict[str, bool]:
    stmt = select(ModelConfigORM.id, ModelConfigORM.is_active).where(
        ModelConfigORM.id.in_(candidates)
    )
    if db is not None:
        rows = (await db.execute(stmt)).all()
        return {row[0]: bool(row[1]) for row in rows}

    async with AsyncSessionLocal() as session:
        rows = (await session.execute(stmt)).all()
        return {row[0]: bool(row[1]) for row in rows}


async def _get_model_provider_map(
    candidates: list[str],
    db: AsyncSession | None,
) -> dict[str, str]:
    stmt = select(ModelConfigORM.id, ModelConfigORM.provider).where(
        ModelConfigORM.id.in_(candidates)
    )
    if db is not None:
        rows = (await db.execute(stmt)).all()
        return {row[0]: str(row[1]) for row in rows}

    async with AsyncSessionLocal() as session:
        rows = (await session.execute(stmt)).all()
        return {row[0]: str(row[1]) for row in rows}


async def _get_model_temperature_support_map(
    candidates: list[str],
    db: AsyncSession | None,
) -> dict[str, bool]:
    stmt = select(ModelConfigORM.id, ModelConfigORM.supports_temperature).where(
        ModelConfigORM.id.in_(candidates)
    )
    if db is not None:
        rows = (await db.execute(stmt)).all()
        return {row[0]: bool(row[1]) for row in rows}

    async with AsyncSessionLocal() as session:
        rows = (await session.execute(stmt)).all()
        return {row[0]: bool(row[1]) for row in rows}


def _grounded_local_fallback(
    system_prompt: str, messages: list[dict[str, str]]
) -> str:
    user_query = next(
        (m["content"] for m in reversed(messages) if m.get("role") == "user"),
        "",
    )
    marker = "## Retrieved Knowledge Context"
    if marker in system_prompt:
        context_block = system_prompt.split(marker, 1)[1].strip()
        if "No matching workspace knowledge chunks were retrieved." in context_block:
            return (
                "[Local Grounded Fallback] No matching workspace knowledge chunks were found "
                "for this query, and no live LLM provider credentials are configured."
            )
        lines = [line.strip() for line in context_block.splitlines() if line.strip()]
        cited_source: str | None = None
        candidates: list[tuple[int, str, str | None]] = []
        query_terms = set(re.findall(r"[a-z0-9]+", user_query.lower()))

        for line in lines:
            if line.startswith("Use the following"):
                continue
            if line.startswith("[") and line.endswith("]"):
                cited_source = line[1:-1].rsplit(" #", 1)[0]
                continue
            for sentence in re.split(r"(?<=[.!?])\s+", line):
                cleaned = sentence.strip()
                if not cleaned:
                    continue
                sentence_terms = set(re.findall(r"[a-z0-9]+", cleaned.lower()))
                candidates.append(
                    (len(query_terms & sentence_terms), cleaned, cited_source)
                )

        candidates.sort(key=lambda item: item[0], reverse=True)
        if candidates:
            top_score, best_sentence, source_name = candidates[0]
            if top_score > 0:
                prefix = f"According to {source_name}, " if source_name else ""
                return f"[Local Grounded Fallback] {prefix}{best_sentence}"
            return f"[Local Grounded Fallback] {best_sentence}"

    return (
        "[Local Grounded Fallback] No live LLM provider credentials are configured and no "
        "matching knowledge context was retrieved for this request."
    )


async def generate_chat_completion(
    model_id: str,
    fallback_model_id: str | None,
    system_prompt: str,
    messages: list[dict[str, str]],
    temperature: float | None,
    max_tokens: int = 4096,
    db: AsyncSession | None = None,
) -> tuple[str, str]:
    candidates: list[str] = [model_id]
    if fallback_model_id and fallback_model_id != model_id:
        candidates.append(fallback_model_id)
    active_map = await _get_model_status_map(candidates, db)
    provider_map = await _get_model_provider_map(candidates, db)
    temp_support_map = await _get_model_temperature_support_map(candidates, db)

    configured_errors: list[str] = []
    for candidate in candidates:
        if active_map.get(candidate) is False:
            logger.warning("Skipping inactive model '%s' during routing.", candidate)
            continue
        provider_override = provider_map.get(candidate)
        provider = provider_override or _detect_provider(candidate)[0]
        effective_temperature = (
            temperature if temp_support_map.get(candidate, True) else None
        )
        try:
            reply = await _invoke_provider(
                model_id=candidate,
                system_prompt=system_prompt,
                messages=messages,
                temperature=effective_temperature,
                max_tokens=max_tokens,
                provider_override=provider_override,
            )
            return reply, candidate
        except Exception as exc:
            logger.warning(
                "Model '%s' failed (%s); trying fallback if available.", candidate, exc
            )
            if _provider_has_credentials(provider):
                configured_errors.append(str(exc))

    if configured_errors:
        raise LLMProviderError("; ".join(configured_errors))

    return _grounded_local_fallback(system_prompt, messages), f"{model_id} (local-fallback)"
