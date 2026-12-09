from datetime import datetime, timezone

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import is_configured_secret, settings
from app.database import get_db
from app.models import AgentORM, ModelConfigORM
from app.schemas import (
    BedrockDiscoveredModelOut,
    ModelConfigOut,
    ModelCreateIn,
    ModelToggleIn,
    ModelUpdateIn,
)
from app.services.bedrock_discovery import (
    BedrockDiscoveryError,
    discover_bedrock_models,
)

router = APIRouter(prefix="/models", tags=["models"])

_VENDOR_CANONICAL: dict[str, str] = {
    "amazon": "Amazon",
    "anthropic": "Anthropic",
    "google": "Google",
    "gemini": "Google",
    "openai": "OpenAI",
    "qwen": "Qwen",
    "deepseek": "DeepSeek",
    "meta": "Meta",
    "mistral": "Mistral",
    "cohere": "Cohere",
    "bedrock": "Amazon",
    "aws bedrock": "Amazon",
    "custom": "Custom",
}


def _infer_vendor(clean_model_id: str, routing_provider: str, raw_provider: str | None) -> str:
    if raw_provider:
        lower_raw = raw_provider.strip().lower()
        if lower_raw in _VENDOR_CANONICAL:
            return _VENDOR_CANONICAL[lower_raw]
        if raw_provider.strip():
            return raw_provider.strip()[:64]

    lower = clean_model_id.lower()
    if routing_provider == "google" or "gemini" in lower:
        return "Google"
    if routing_provider == "openai" or lower.startswith(("gpt-", "o1-", "o3-", "o4-")):
        return "OpenAI"
    if "anthropic" in lower or "claude" in lower:
        return "Anthropic"
    if "qwen" in lower:
        return "Qwen"
    if "deepseek" in lower:
        return "DeepSeek"
    if "meta" in lower or "llama" in lower:
        return "Meta"
    return "Amazon"


def _resolve_model_identity(
    raw_model_id: str,
    raw_provider: str,
    raw_vendor: str | None = None,
) -> tuple[str, str, str, str]:
    cleaned_input = raw_model_id.strip()
    if not cleaned_input:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Model ID cannot be empty",
        )

    lower_provider = raw_provider.strip().lower()
    clean_model_id = cleaned_input
    if cleaned_input.startswith("bedrock/"):
        routing_provider = "bedrock"
        clean_model_id = cleaned_input.removeprefix("bedrock/").strip()
    elif cleaned_input.startswith("google/"):
        routing_provider = "google"
        clean_model_id = cleaned_input.removeprefix("google/").strip()
    elif cleaned_input.startswith("gemini/"):
        routing_provider = "google"
        clean_model_id = cleaned_input.removeprefix("gemini/").strip()
    elif cleaned_input.startswith("openai/"):
        routing_provider = "openai"
        clean_model_id = cleaned_input.removeprefix("openai/").strip()
    elif lower_provider in {"google", "gemini"}:
        routing_provider = "google"
    elif lower_provider == "openai":
        routing_provider = "openai"
    else:
        routing_provider = "bedrock"

    if not clean_model_id:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Model ID cannot be empty",
        )

    vendor = _infer_vendor(
        clean_model_id,
        routing_provider,
        raw_vendor or (None if lower_provider == "bedrock" else raw_provider),
    )
    canonical_id = f"{routing_provider}/{clean_model_id}"
    return canonical_id, clean_model_id, routing_provider, vendor


def _compute_provider_status(routing_provider: str, stored_status: str) -> str:
    if routing_provider == "bedrock":
        return "connected" if settings.has_bedrock_credentials else "unconfigured"
    if routing_provider == "google":
        return "connected" if is_configured_secret(settings.gemini_api_key) else "unconfigured"
    if routing_provider == "openai":
        return "connected" if is_configured_secret(settings.openai_api_key) else "unconfigured"
    return stored_status


def _default_supports_temperature(clean_model_id: str) -> bool:
    return "ergo" not in clean_model_id.lower()


def _serialize_model(model: ModelConfigORM) -> ModelConfigOut:
    computed_status = _compute_provider_status(model.provider, model.status)
    return ModelConfigOut(
        id=model.id,
        model_id=model.model_id,
        provider=model.provider,  # type: ignore[arg-type]
        vendor=model.vendor,
        display_name=model.display_name,
        supports_vision=model.supports_vision,
        supports_temperature=model.supports_temperature,
        is_active=model.is_active,
        status=computed_status,  # type: ignore[arg-type]
        created_at=model.created_at,
        updated_at=model.updated_at,
    )


async def _find_model(model_ref: str, db: AsyncSession) -> ModelConfigORM | None:
    model = await db.get(ModelConfigORM, model_ref)
    if model is not None:
        return model
    result = await db.execute(
        select(ModelConfigORM).where(
            func.lower(ModelConfigORM.model_id) == model_ref.strip().lower()
        )
    )
    return result.scalar_one_or_none()


@router.get("", response_model=list[ModelConfigOut])
async def list_models(
    active_only: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
) -> list[ModelConfigOut]:
    stmt = select(ModelConfigORM)
    if active_only:
        stmt = stmt.where(ModelConfigORM.is_active.is_(True))
    stmt = stmt.order_by(ModelConfigORM.provider, ModelConfigORM.display_name)
    result = await db.execute(stmt)
    return [_serialize_model(model) for model in result.scalars().all()]


@router.get("/discover", response_model=list[BedrockDiscoveredModelOut])
async def discover_models(
    refresh: bool = Query(default=False),
    db: AsyncSession = Depends(get_db),
) -> list[BedrockDiscoveredModelOut]:
    try:
        entries = await discover_bedrock_models(refresh=refresh)
    except BedrockDiscoveryError as exc:
        raise HTTPException(status_code=exc.status_code, detail=str(exc)) from exc

    registered_rows = (
        await db.execute(select(ModelConfigORM.id, ModelConfigORM.model_id))
    ).all()
    registered_keys: set[str] = set()
    for row_id, row_model_id in registered_rows:
        if row_id:
            registered_keys.add(row_id.lower())
        if row_model_id:
            registered_keys.add(row_model_id.lower())

    return [
        BedrockDiscoveredModelOut(
            display_name=entry.display_name,
            model_id=entry.model_id,
            provider=entry.provider,
            supports_vision=entry.supports_vision,
            supports_temperature=entry.supports_temperature,
            routing_type=entry.routing_type,
            already_registered=(
                entry.model_id.lower() in registered_keys
                or f"bedrock/{entry.model_id}".lower() in registered_keys
            ),
        )
        for entry in entries
    ]


@router.post("", response_model=ModelConfigOut, status_code=status.HTTP_201_CREATED)
async def create_model(
    payload: ModelCreateIn,
    db: AsyncSession = Depends(get_db),
) -> ModelConfigOut:
    display_name = (payload.display_name or payload.name or "").strip()
    if not display_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Model display name is required",
        )

    canonical_id, clean_model_id, routing_provider, vendor = _resolve_model_identity(
        raw_model_id=payload.model_id,
        raw_provider=payload.provider,
        raw_vendor=payload.vendor,
    )

    duplicate = (
        await db.execute(
            select(ModelConfigORM.id).where(
                or_(
                    ModelConfigORM.id == canonical_id,
                    func.lower(ModelConfigORM.model_id) == clean_model_id.lower(),
                )
            )
        )
    ).scalar_one_or_none()
    if duplicate is not None:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"A model with ID '{clean_model_id}' already exists",
        )

    supports_temperature = (
        bool(payload.supports_temperature)
        if payload.supports_temperature is not None
        else _default_supports_temperature(clean_model_id)
    )
    now = datetime.now(timezone.utc)
    record = ModelConfigORM(
        id=canonical_id,
        model_id=clean_model_id,
        provider=routing_provider,
        vendor=vendor,
        display_name=display_name,
        supports_vision=payload.supports_vision,
        supports_temperature=supports_temperature,
        is_active=payload.is_active,
        status=_compute_provider_status(routing_provider, "unconfigured"),
        created_at=now,
        updated_at=now,
    )
    db.add(record)
    await db.commit()
    await db.refresh(record)
    return _serialize_model(record)


@router.patch("/{model_id:path}/toggle", response_model=ModelConfigOut)
async def toggle_model(
    model_id: str,
    payload: ModelToggleIn | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
) -> ModelConfigOut:
    model = await _find_model(model_id, db)
    if model is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Model '{model_id}' not found",
        )

    if payload is not None and payload.is_active is not None:
        model.is_active = payload.is_active
    else:
        model.is_active = not model.is_active
    model.updated_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(model)
    return _serialize_model(model)


@router.patch("/{model_id:path}", response_model=ModelConfigOut)
async def update_model(
    model_id: str,
    payload: ModelUpdateIn,
    db: AsyncSession = Depends(get_db),
) -> ModelConfigOut:
    model = await _find_model(model_id, db)
    if model is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Model '{model_id}' not found",
        )

    updates = payload.model_dump(exclude_unset=True)
    if "display_name" in updates or "name" in updates:
        next_name = (updates.get("display_name") or updates.get("name") or "").strip()
        if not next_name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Model display name cannot be empty",
            )
        model.display_name = next_name

    if "supports_vision" in updates and updates["supports_vision"] is not None:
        model.supports_vision = bool(updates["supports_vision"])

    if "supports_temperature" in updates and updates["supports_temperature"] is not None:
        model.supports_temperature = bool(updates["supports_temperature"])

    if "is_active" in updates and updates["is_active"] is not None:
        model.is_active = bool(updates["is_active"])

    if any(k in updates for k in ("model_id", "provider", "vendor")):
        next_raw_id = updates.get("model_id") or model.model_id
        next_raw_provider = updates.get("provider") or model.vendor or model.provider
        next_raw_vendor = updates.get("vendor")
        canonical_id, clean_model_id, routing_provider, vendor = _resolve_model_identity(
            raw_model_id=next_raw_id,
            raw_provider=next_raw_provider,
            raw_vendor=next_raw_vendor,
        )
        if canonical_id != model.id or clean_model_id.lower() != model.model_id.lower():
            conflict = (
                await db.execute(
                    select(ModelConfigORM.id).where(
                        ModelConfigORM.id != model.id,
                        or_(
                            ModelConfigORM.id == canonical_id,
                            func.lower(ModelConfigORM.model_id) == clean_model_id.lower(),
                        ),
                    )
                )
            ).scalar_one_or_none()
            if conflict is not None:
                raise HTTPException(
                    status_code=status.HTTP_409_CONFLICT,
                    detail=f"A model with ID '{clean_model_id}' already exists",
                )
        model.id = canonical_id
        model.model_id = clean_model_id
        model.provider = routing_provider
        model.vendor = vendor
        model.status = _compute_provider_status(routing_provider, model.status)

    model.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(model)
    return _serialize_model(model)


@router.delete("/{model_id:path}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_model(
    model_id: str,
    db: AsyncSession = Depends(get_db),
) -> Response:
    model = await _find_model(model_id, db)
    if model is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Model '{model_id}' not found",
        )

    assigned_agent = (
        await db.execute(
            select(AgentORM.id)
            .where(
                AgentORM.archived_at.is_(None),
                or_(
                    AgentORM.default_model_id == model.id,
                    AgentORM.fallback_model_id == model.id,
                ),
            )
            .limit(1)
        )
    ).scalar_one_or_none()
    if assigned_agent is not None:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Cannot delete a model assigned to an active agent. Disable its Active toggle instead.",
        )

    await db.delete(model)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
