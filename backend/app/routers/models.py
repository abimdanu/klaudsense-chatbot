from fastapi import APIRouter, Body, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import ModelConfigORM
from app.schemas import ModelConfigOut, ModelToggleIn

router = APIRouter(prefix="/models", tags=["models"])


def _serialize_model(model: ModelConfigORM) -> ModelConfigOut:
    computed_status = model.status
    if model.provider == "bedrock":
        computed_status = (
            "connected" if settings.has_bedrock_credentials else "unconfigured"
        )
    return ModelConfigOut(
        id=model.id,
        provider=model.provider,  # type: ignore[arg-type]
        display_name=model.display_name,
        is_active=model.is_active,
        status=computed_status,  # type: ignore[arg-type]
    )


@router.get("", response_model=list[ModelConfigOut])
async def list_models(db: AsyncSession = Depends(get_db)) -> list[ModelConfigOut]:
    result = await db.execute(
        select(ModelConfigORM).order_by(
            ModelConfigORM.provider, ModelConfigORM.display_name
        )
    )
    return [_serialize_model(model) for model in result.scalars().all()]


@router.patch("/{model_id:path}/toggle", response_model=ModelConfigOut)
async def toggle_model(
    model_id: str,
    payload: ModelToggleIn | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
) -> ModelConfigOut:
    model = await db.get(ModelConfigORM, model_id)
    if model is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Model '{model_id}' not found",
        )

    if payload is not None and payload.is_active is not None:
        model.is_active = payload.is_active
    else:
        model.is_active = not model.is_active

    await db.commit()
    await db.refresh(model)
    return _serialize_model(model)
