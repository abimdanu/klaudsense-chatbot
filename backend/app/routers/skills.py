from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import SkillORM
from app.schemas import SkillCreate, SkillOut, SkillUpdate

router = APIRouter(prefix="/skills", tags=["skills"])


@router.get("", response_model=list[SkillOut])
async def list_skills(db: AsyncSession = Depends(get_db)) -> list[SkillORM]:
    result = await db.execute(select(SkillORM).order_by(SkillORM.updated_at.desc()))
    return list(result.scalars().all())


@router.post("", response_model=SkillOut, status_code=status.HTTP_201_CREATED)
async def create_skill(
    payload: SkillCreate,
    db: AsyncSession = Depends(get_db),
) -> SkillORM:
    now = datetime.now(timezone.utc)
    skill = SkillORM(
        id=f"sk_{uuid4().hex[:10]}",
        name=payload.name.strip(),
        description=payload.description.strip(),
        instructions=payload.instructions.strip(),
        created_at=now,
        updated_at=now,
    )
    db.add(skill)
    await db.commit()
    await db.refresh(skill)
    return skill


@router.put("/{skill_id}", response_model=SkillOut)
async def update_skill(
    skill_id: str,
    payload: SkillUpdate,
    db: AsyncSession = Depends(get_db),
) -> SkillORM:
    skill = await db.get(SkillORM, skill_id)
    if skill is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Skill '{skill_id}' not found",
        )

    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if isinstance(value, str):
            setattr(skill, field, value.strip())
    skill.updated_at = datetime.now(timezone.utc)

    await db.commit()
    await db.refresh(skill)
    return skill


@router.delete("/{skill_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_skill(
    skill_id: str,
    db: AsyncSession = Depends(get_db),
) -> Response:
    skill = await db.get(SkillORM, skill_id)
    if skill is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Skill '{skill_id}' not found",
        )
    await db.delete(skill)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
