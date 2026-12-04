from fastapi import APIRouter, Body, Depends, HTTPException, status
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import ModelConfigORM
from app.schemas import ModelConfigOut

router = APIRouter(prefix="/models", tags=["models"])


class ModelToggleIn(BaseModel):
    is_active: bool | None = None


@router.get("", response_model=list[ModelConfigOut])
async def list_models(db: AsyncSession = Depends(get_db)) -> list[ModelConfigORM]:
    result = await db.execute(
        select(ModelConfigORM).order_by(ModelConfigORM.provider, ModelConfigORM.display_name)
    )
    return list(result.scalars().all())


@router.patch("/{model_id:path}/toggle", response_model=ModelConfigOut)
async def toggle_model(
    model_id: str,
    payload: ModelToggleIn | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
) -> ModelConfigORM:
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
    return model
