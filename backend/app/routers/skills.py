from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import SkillORM
from app.schemas import SkillCreateIn, SkillOut, SkillUpdateIn, normalize_slug

router = APIRouter(prefix="/skills", tags=["skills"])


@router.get("", response_model=list[SkillOut])
async def list_skills(
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[SkillORM]:
    stmt = select(SkillORM).where(SkillORM.workspace_id == settings.default_workspace_id)
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                SkillORM.name.ilike(pattern),
                SkillORM.slug.ilike(pattern),
            )
        )
    result = await db.execute(stmt.order_by(SkillORM.updated_at.desc()))
    return list(result.scalars().all())


@router.post("", response_model=SkillOut, status_code=status.HTTP_201_CREATED)
async def create_skill(
    payload: SkillCreateIn,
    db: AsyncSession = Depends(get_db),
) -> SkillORM:
    clean_name = payload.name.strip()
    if not clean_name:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Skill name cannot be empty",
        )

    skill_id = f"sk_{uuid4().hex[:10]}"
    resolved_slug = payload.slug or normalize_slug(clean_name) or skill_id
    now = datetime.now(timezone.utc)
    skill = SkillORM(
        id=skill_id,
        workspace_id=settings.default_workspace_id,
        slug=resolved_slug,
        name=clean_name,
        description=payload.description.strip(),
        instructions=payload.instructions.strip(),
        created_at=now,
        updated_at=now,
    )
    db.add(skill)
    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        err_text = str(exc.orig or exc)
        if "skills_ws_lower_slug_uq" in err_text:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Skill slug '{resolved_slug}' already exists in workspace",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Skill name already exists in workspace",
        ) from exc
    await db.refresh(skill)
    return skill


@router.put("/{skill_id}", response_model=SkillOut)
async def update_skill(
    skill_id: str,
    payload: SkillUpdateIn,
    db: AsyncSession = Depends(get_db),
) -> SkillORM:
    skill = await db.get(SkillORM, skill_id)
    if skill is None or skill.workspace_id != settings.default_workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Skill '{skill_id}' not found",
        )

    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if isinstance(value, str):
            setattr(skill, field, value.strip())
    skill.updated_at = datetime.now(timezone.utc)

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Skill name already exists in workspace",
        ) from exc
    await db.refresh(skill)
    return skill


@router.delete("/{skill_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_skill(
    skill_id: str,
    db: AsyncSession = Depends(get_db),
) -> Response:
    skill = await db.get(SkillORM, skill_id)
    if skill is None or skill.workspace_id != settings.default_workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Skill '{skill_id}' not found",
        )
    await db.delete(skill)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
