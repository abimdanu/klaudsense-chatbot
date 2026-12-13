from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, Query, Response, status
from sqlalchemy import func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import AgentORM, AgentSkillORM, SkillORM
from app.schemas import SkillCreateIn, SkillOut, SkillUpdateIn, normalize_slug
from app.services.auth_service import WorkspaceContext, get_workspace_context

router = APIRouter(prefix="/skills", tags=["skills"])


def _serialize_skill(skill: SkillORM, agent_count: int) -> SkillOut:
    return SkillOut(
        id=skill.id,
        slug=skill.slug,
        name=skill.name,
        description=skill.description,
        instructions=skill.instructions,
        agent_count=agent_count,
        created_at=skill.created_at,
        updated_at=skill.updated_at,
    )


async def _get_skill_agent_count(
    db: AsyncSession,
    workspace_id: str,
    skill_id: str,
) -> int:
    result = await db.execute(
        select(func.count(AgentORM.id))
        .join(AgentSkillORM, AgentSkillORM.agent_id == AgentORM.id)
        .where(
            AgentSkillORM.skill_id == skill_id,
            AgentORM.workspace_id == workspace_id,
            AgentORM.archived_at.is_(None),
        )
    )
    return int(result.scalar_one() or 0)


@router.get("", response_model=list[SkillOut])
async def list_skills(
    q: str | None = Query(default=None),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> list[SkillOut]:
    counts_subq = (
        select(
            AgentSkillORM.skill_id,
            func.count(AgentORM.id).label("agent_count"),
        )
        .join(AgentORM, AgentORM.id == AgentSkillORM.agent_id)
        .where(
            AgentORM.workspace_id == ctx.workspace_id,
            AgentORM.archived_at.is_(None),
        )
        .group_by(AgentSkillORM.skill_id)
        .subquery()
    )

    stmt = (
        select(
            SkillORM,
            func.coalesce(counts_subq.c.agent_count, 0).label("agent_count"),
        )
        .outerjoin(counts_subq, counts_subq.c.skill_id == SkillORM.id)
        .where(SkillORM.workspace_id == ctx.workspace_id)
    )
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                SkillORM.name.ilike(pattern),
                SkillORM.slug.ilike(pattern),
            )
        )

    rows = (await db.execute(stmt.order_by(SkillORM.updated_at.desc()))).all()
    return [_serialize_skill(skill, int(agent_count)) for skill, agent_count in rows]


@router.post("", response_model=SkillOut, status_code=status.HTTP_201_CREATED)
async def create_skill(
    payload: SkillCreateIn,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> SkillOut:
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
        workspace_id=ctx.workspace_id,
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
    return _serialize_skill(skill, 0)


@router.put("/{skill_id}", response_model=SkillOut)
async def update_skill(
    skill_id: str,
    payload: SkillUpdateIn,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> SkillOut:
    skill = await db.get(SkillORM, skill_id)
    if skill is None or skill.workspace_id != ctx.workspace_id:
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
    agent_count = await _get_skill_agent_count(db, ctx.workspace_id, skill_id)
    return _serialize_skill(skill, agent_count)


@router.delete("/{skill_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_skill(
    skill_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> Response:
    skill = await db.get(SkillORM, skill_id)
    if skill is None or skill.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Skill '{skill_id}' not found",
        )
    await db.delete(skill)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
