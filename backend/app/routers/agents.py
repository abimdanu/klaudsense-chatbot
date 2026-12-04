from datetime import datetime, timezone
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException, Query, status
from sqlalchemy import or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import (
    AgentKnowledgeORM,
    AgentORM,
    AgentSkillORM,
    KnowledgeSourceORM,
    ModelConfigORM,
    SkillORM,
)
from app.schemas import (
    AgentBehaviorFlags,
    AgentCreate,
    AgentKnowledgeToggleOut,
    AgentLinkToggleIn,
    AgentOut,
    AgentSkillToggleOut,
    AgentUpdate,
)

router = APIRouter(prefix="/agents", tags=["agents"])


def serialize_agent(agent: AgentORM) -> AgentOut:
    return AgentOut(
        id=agent.id,
        name=agent.name,
        description=agent.description,
        default_model_id=agent.default_model_id,
        fallback_model_id=agent.fallback_model_id,
        temperature_preset=agent.temperature_preset,  # type: ignore[arg-type]
        temperature_value=agent.temperature_value,
        personality_preset=agent.personality_preset,  # type: ignore[arg-type]
        system_prompt=agent.system_prompt,
        behaviors=AgentBehaviorFlags.model_validate(agent.behaviors),
        enabled_knowledge_ids=[link.source_id for link in agent.knowledge_links],
        enabled_skill_ids=[link.skill_id for link in agent.skill_links],
        created_at=agent.created_at,
        updated_at=agent.updated_at,
    )


@router.get("", response_model=list[AgentOut])
async def list_agents(
    q: str | None = Query(default=None),
    db: AsyncSession = Depends(get_db),
) -> list[AgentOut]:
    stmt = select(AgentORM).order_by(AgentORM.updated_at.desc())
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                AgentORM.name.ilike(pattern),
                AgentORM.default_model_id.ilike(pattern),
            )
        )
    result = await db.execute(stmt)
    return [serialize_agent(agent) for agent in result.scalars().all()]


@router.post("", response_model=AgentOut, status_code=status.HTTP_201_CREATED)
async def create_agent(
    payload: AgentCreate = Body(default_factory=AgentCreate),
    db: AsyncSession = Depends(get_db),
) -> AgentOut:
    default_model_id = payload.default_model_id
    if not default_model_id:
        model_result = await db.execute(
            select(ModelConfigORM.id).where(ModelConfigORM.is_active.is_(True)).limit(1)
        )
        default_model_id = (
            model_result.scalar() or "bedrock/anthropic.claude-haiku-4-5"
        )

    now = datetime.now(timezone.utc)
    agent = AgentORM(
        id=f"ag_{uuid4().hex[:10]}",
        name=(payload.name or "").strip() or "Untitled Agent",
        description=(payload.description or "").strip()
        or "Draft agent configuration. Set purpose, model routing, and knowledge grounding.",
        default_model_id=default_model_id,
        fallback_model_id=payload.fallback_model_id,
        temperature_preset=payload.temperature_preset,
        temperature_value=payload.temperature_value,
        personality_preset=payload.personality_preset,
        system_prompt=payload.system_prompt
        or "You are a helpful technical assistant configured in Kaio. Answer clearly using verified workspace knowledge.",
        behaviors=payload.behaviors.model_dump(),
        created_at=now,
        updated_at=now,
    )
    db.add(agent)
    await db.flush()

    for source_id in payload.enabled_knowledge_ids:
        db.add(AgentKnowledgeORM(agent_id=agent.id, source_id=source_id))
    for skill_id in payload.enabled_skill_ids:
        db.add(AgentSkillORM(agent_id=agent.id, skill_id=skill_id))

    await db.commit()
    await db.refresh(agent)
    return serialize_agent(agent)


@router.get("/{agent_id}", response_model=AgentOut)
async def get_agent(
    agent_id: str,
    db: AsyncSession = Depends(get_db),
) -> AgentOut:
    agent = await db.get(AgentORM, agent_id)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )
    return serialize_agent(agent)


@router.put("/{agent_id}", response_model=AgentOut)
async def update_agent(
    agent_id: str,
    payload: AgentUpdate,
    db: AsyncSession = Depends(get_db),
) -> AgentOut:
    agent = await db.get(AgentORM, agent_id)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )

    updates = payload.model_dump(exclude_unset=True)
    for field, value in updates.items():
        if field == "behaviors" and value is not None:
            setattr(agent, field, value)
        elif field in {"name", "description"} and isinstance(value, str):
            setattr(agent, field, value.strip())
        else:
            setattr(agent, field, value)

    agent.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(agent)
    return serialize_agent(agent)


@router.patch("/{agent_id}/knowledge/{source_id}", response_model=AgentKnowledgeToggleOut)
async def toggle_agent_knowledge(
    agent_id: str,
    source_id: str,
    payload: AgentLinkToggleIn | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
) -> AgentKnowledgeToggleOut:
    agent = await db.get(AgentORM, agent_id)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )
    source = await db.get(KnowledgeSourceORM, source_id)
    if source is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Knowledge source '{source_id}' not found",
        )

    existing = await db.get(AgentKnowledgeORM, (agent_id, source_id))
    requested = None
    if payload is not None:
        requested = payload.is_enabled if payload.is_enabled is not None else payload.enabled
    target_enabled = requested if requested is not None else (existing is None)

    if target_enabled and existing is None:
        db.add(AgentKnowledgeORM(agent_id=agent_id, source_id=source_id))
    elif not target_enabled and existing is not None:
        await db.delete(existing)

    agent.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return AgentKnowledgeToggleOut(
        agent_id=agent_id,
        source_id=source_id,
        is_enabled=target_enabled,
    )


@router.patch("/{agent_id}/skills/{skill_id}", response_model=AgentSkillToggleOut)
async def toggle_agent_skill(
    agent_id: str,
    skill_id: str,
    payload: AgentLinkToggleIn | None = Body(default=None),
    db: AsyncSession = Depends(get_db),
) -> AgentSkillToggleOut:
    agent = await db.get(AgentORM, agent_id)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )
    skill = await db.get(SkillORM, skill_id)
    if skill is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Skill '{skill_id}' not found",
        )

    existing = await db.get(AgentSkillORM, (agent_id, skill_id))
    requested = None
    if payload is not None:
        requested = payload.is_enabled if payload.is_enabled is not None else payload.enabled
    target_enabled = requested if requested is not None else (existing is None)

    if target_enabled and existing is None:
        db.add(AgentSkillORM(agent_id=agent_id, skill_id=skill_id))
    elif not target_enabled and existing is not None:
        await db.delete(existing)

    agent.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return AgentSkillToggleOut(
        agent_id=agent_id,
        skill_id=skill_id,
        is_enabled=target_enabled,
    )
