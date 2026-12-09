import asyncio
from dataclasses import dataclass
import time
from typing import Any, Literal

import boto3
from botocore.exceptions import BotoCoreError, ClientError, NoCredentialsError

from app.config import settings

_CACHE_TTL_SECONDS = 300.0
_GEO_PREFIXES = ("global.", "apac.", "us.", "eu.", "jp.", "au.")


class BedrockDiscoveryError(RuntimeError):
    def __init__(self, message: str, status_code: int = 502) -> None:
        super().__init__(message)
        self.status_code = status_code


@dataclass(frozen=True, slots=True)
class DiscoveredBedrockEntry:
    display_name: str
    model_id: str
    provider: str
    supports_vision: bool
    supports_temperature: bool
    routing_type: Literal["inference_profile", "on_demand"]


def _supports_temperature_for_id(model_id: str) -> bool:
    return "ergo" not in model_id.lower()


_CATALOG_CACHE: dict[str, tuple[float, list[DiscoveredBedrockEntry]]] = {}


def clear_discovery_cache() -> None:
    _CATALOG_CACHE.clear()


def _infer_provider_from_id(model_id: str) -> str:
    lower = model_id.lower()
    if "anthropic" in lower or "claude" in lower:
        return "Anthropic"
    if "openai" in lower or lower.startswith(("gpt-", "o1-", "o3-", "o4-")):
        return "OpenAI"
    if "qwen" in lower:
        return "Qwen"
    if "deepseek" in lower:
        return "DeepSeek"
    if "meta" in lower or "llama" in lower:
        return "Meta"
    if "mistral" in lower:
        return "Mistral"
    if "cohere" in lower:
        return "Cohere"
    if "google" in lower or "gemini" in lower:
        return "Google"
    return "Amazon"


def _strip_geo_prefix(profile_id: str) -> str:
    lower = profile_id.lower()
    for prefix in _GEO_PREFIXES:
        if lower.startswith(prefix):
            return profile_id[len(prefix) :]
    return profile_id


def _clean_profile_display_name(raw_name: str, provider: str) -> str:
    cleaned = " ".join(raw_name.split()).strip()
    if not cleaned:
        return provider
    return cleaned


def _format_fm_display_name(model_name: str, provider: str) -> str:
    clean_name = " ".join(model_name.split()).strip()
    if not clean_name:
        return provider
    if clean_name.lower().startswith(provider.lower()):
        return clean_name
    return f"{provider} {clean_name}"


def _profile_sort_rank(model_id: str) -> tuple[int, str]:
    lower = model_id.lower()
    if lower.startswith("global."):
        return (0, lower)
    if lower.startswith("apac."):
        return (1, lower)
    if lower.startswith(("us.", "eu.", "jp.", "au.")):
        return (2, lower)
    return (3, lower)


def _fetch_bedrock_catalog_sync() -> list[DiscoveredBedrockEntry]:
    if not settings.has_bedrock_credentials:
        raise BedrockDiscoveryError(
            "AWS Bedrock credentials are not configured in backend/.env",
            status_code=400,
        )

    client = boto3.client("bedrock", **settings.bedrock_client_kwargs())

    try:
        profiles: list[dict[str, Any]] = []
        next_token: str | None = None
        while True:
            req: dict[str, Any] = {"typeEquals": "SYSTEM_DEFINED"}
            if next_token:
                req["nextToken"] = next_token
            resp = client.list_inference_profiles(**req)
            profiles.extend(resp.get("inferenceProfileSummaries", []))
            next_token = resp.get("nextToken")
            if not next_token:
                break

        fm_resp = client.list_foundation_models()
        foundation_models: list[dict[str, Any]] = fm_resp.get("modelSummaries", [])
    except ClientError as exc:
        err = exc.response.get("Error", {})
        code = err.get("Code", "ClientError")
        msg = err.get("Message", str(exc))
        if code in {"AccessDeniedException", "UnauthorizedOperation", "UnrecognizedClientException"}:
            raise BedrockDiscoveryError(
                "AWS Bedrock access denied while discovering models. Ensure IAM permissions include "
                f"'bedrock:ListInferenceProfiles' and 'bedrock:ListFoundationModels' in {settings.aws_region}: {msg}",
                status_code=403,
            ) from exc
        raise BedrockDiscoveryError(
            f"AWS Bedrock discovery error ({code}) in {settings.aws_region}: {msg}",
            status_code=502,
        ) from exc
    except (BotoCoreError, NoCredentialsError) as exc:
        raise BedrockDiscoveryError(
            f"AWS Bedrock connection failed in {settings.aws_region}: {exc}",
            status_code=502,
        ) from exc

    fm_by_id: dict[str, dict[str, Any]] = {}
    fm_by_arn: dict[str, dict[str, Any]] = {}
    for fm in foundation_models:
        mid = fm.get("modelId")
        marn = fm.get("modelArn")
        if isinstance(mid, str) and mid:
            fm_by_id[mid] = fm
        if isinstance(marn, str) and marn:
            fm_by_arn[marn] = fm

    def _is_text_chat_fm(fm: dict[str, Any]) -> bool:
        output_mods = [str(m).upper() for m in fm.get("outputModalities", [])]
        if output_mods and "TEXT" not in output_mods:
            return False
        lifecycle = fm.get("modelLifecycle") or {}
        if str(lifecycle.get("status", "")).upper() == "LEGACY":
            return False
        return True

    def _resolve_fm_for_profile(profile: dict[str, Any], profile_id: str) -> dict[str, Any] | None:
        for ref in profile.get("models") or []:
            arn = ref.get("modelArn") if isinstance(ref, dict) else None
            if not isinstance(arn, str) or not arn:
                continue
            if arn in fm_by_arn:
                return fm_by_arn[arn]
            tail_id = arn.rsplit("/", 1)[-1]
            if tail_id in fm_by_id:
                return fm_by_id[tail_id]
        stripped = _strip_geo_prefix(profile_id)
        return fm_by_id.get(stripped)

    discovered_profiles: list[DiscoveredBedrockEntry] = []
    profile_covered_base_ids: set[str] = set()
    seen_ids: set[str] = set()

    sorted_profiles = sorted(
        (p for p in profiles if str(p.get("status", "")).upper() == "ACTIVE"),
        key=lambda p: _profile_sort_rank(str(p.get("inferenceProfileId", ""))),
    )

    for profile in sorted_profiles:
        profile_id = str(profile.get("inferenceProfileId", "")).strip()
        if not profile_id or profile_id.lower() in seen_ids:
            continue

        matched_fm = _resolve_fm_for_profile(profile, profile_id)
        if matched_fm is not None and not _is_text_chat_fm(matched_fm):
            continue

        if matched_fm is not None and isinstance(matched_fm.get("modelId"), str):
            profile_covered_base_ids.add(matched_fm["modelId"])
        profile_covered_base_ids.add(_strip_geo_prefix(profile_id))

        provider = (
            str(matched_fm.get("providerName", "")).strip()
            if matched_fm
            else ""
        ) or _infer_provider_from_id(profile_id)
        input_mods = (
            [str(m).upper() for m in matched_fm.get("inputModalities", [])]
            if matched_fm
            else []
        )
        raw_name = str(profile.get("inferenceProfileName", "")).strip() or profile_id
        seen_ids.add(profile_id.lower())
        discovered_profiles.append(
            DiscoveredBedrockEntry(
                display_name=_clean_profile_display_name(raw_name, provider),
                model_id=profile_id,
                provider=provider,
                supports_vision="IMAGE" in input_mods,
                supports_temperature=_supports_temperature_for_id(profile_id),
                routing_type="inference_profile",
            )
        )

    discovered_on_demand: list[DiscoveredBedrockEntry] = []
    for fm in foundation_models:
        if not _is_text_chat_fm(fm):
            continue
        inf_types = [str(t).upper() for t in fm.get("inferenceTypesSupported", [])]
        if "ON_DEMAND" not in inf_types:
            continue
        base_id = str(fm.get("modelId", "")).strip()
        if not base_id or base_id.lower() in seen_ids or base_id in profile_covered_base_ids:
            continue

        provider = str(fm.get("providerName", "")).strip() or _infer_provider_from_id(base_id)
        input_mods = [str(m).upper() for m in fm.get("inputModalities", [])]
        model_name = str(fm.get("modelName", "")).strip() or base_id
        seen_ids.add(base_id.lower())
        discovered_on_demand.append(
            DiscoveredBedrockEntry(
                display_name=_format_fm_display_name(model_name, provider),
                model_id=base_id,
                provider=provider,
                supports_vision="IMAGE" in input_mods,
                supports_temperature=_supports_temperature_for_id(base_id),
                routing_type="on_demand",
            )
        )

    discovered_on_demand.sort(key=lambda item: (item.provider.lower(), item.display_name.lower()))
    return [*discovered_profiles, *discovered_on_demand]


async def discover_bedrock_models(refresh: bool = False) -> list[DiscoveredBedrockEntry]:
    cache_key = settings.aws_region
    now = time.monotonic()
    cached = _CATALOG_CACHE.get(cache_key)
    if not refresh and cached is not None:
        expires_at, entries = cached
        if now < expires_at:
            return entries

    entries = await asyncio.to_thread(_fetch_bedrock_catalog_sync)
    _CATALOG_CACHE[cache_key] = (now + _CACHE_TTL_SECONDS, entries)
    return entries
