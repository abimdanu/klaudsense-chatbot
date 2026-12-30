from datetime import datetime, timezone
import re
import secrets
from uuid import uuid4

from fastapi import APIRouter, Body, Depends, HTTPException, Query, Response, status
from sqlalchemy import delete, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import (
    AgentKnowledgeFolderORM,
    AgentKnowledgeORM,
    AgentORM,
    AgentSkillORM,
    KnowledgeFolderORM,
    KnowledgeSourceORM,
    ModelConfigORM,
    SkillORM,
    WidgetLeadORM,
)
from app.services.auth_service import WorkspaceContext, get_workspace_context
from app.services.folder_service import (
    get_agents_effective_source_ids,
    get_subtree_folder_ids,
)
from app.schemas import (
    AgentBehaviorFlags,
    AgentCreate,
    AgentKnowledgeFolderToggleOut,
    AgentKnowledgeToggleOut,
    AgentLinkToggleIn,
    AgentOut,
    AgentSkillToggleOut,
    AgentUpdate,
    AgentWidgetUpdateIn,
    WidgetLeadOut,
)

router = APIRouter(prefix="/agents", tags=["agents"])

_HEX_COLOR_RE = re.compile(r"^#[0-9a-fA-F]{6}$")


def _generate_widget_key() -> str:
    return f"pk_live_{secrets.token_hex(12)}"


def _normalize_accent_color(value: str | None) -> str:
    cleaned = (value or "").strip()
    if _HEX_COLOR_RE.match(cleaned):
        return cleaned.upper()
    return "#216CFD"


def _normalize_temperature(preset: str, value: float | None) -> float | None:
    if preset == "custom":
        raw = 0.5 if value is None else float(value)
        return max(0.0, min(2.0, raw))
    return None


async def _enforce_model_temperature_capability(agent: AgentORM, db: AsyncSession) -> None:
    model_row = await db.get(ModelConfigORM, agent.default_model_id)
    if model_row is not None and not model_row.supports_temperature:
        agent.temperature_preset = "default"
        agent.temperature_value = None
    else:
        agent.temperature_value = _normalize_temperature(
            agent.temperature_preset, agent.temperature_value
        )


async def _get_active_agent(
    agent_id: str,
    workspace_id: str,
    db: AsyncSession,
) -> AgentORM | None:
    result = await db.execute(
        select(AgentORM).where(
            AgentORM.id == agent_id,
            AgentORM.workspace_id == workspace_id,
            AgentORM.archived_at.is_(None),
        )
    )
    return result.scalar_one_or_none()


def _build_agent_out(
    agent: AgentORM,
    effective_knowledge_ids: list[str],
    lead_count: int = 0,
) -> AgentOut:
    ordered_skills = sorted(agent.skill_links, key=lambda link: link.position)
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
        enabled_knowledge_ids=effective_knowledge_ids,
        knowledge_count=len(effective_knowledge_ids),
        enabled_skill_ids=[link.skill_id for link in ordered_skills],
        knowledge_folder_rules={link.folder_id: link.is_enabled for link in agent.folder_links},
        knowledge_overrides={link.source_id: link.is_enabled for link in agent.knowledge_links},
        widget_enabled=bool(agent.widget_enabled),
        widget_key=agent.widget_key,
        widget_title=agent.widget_title,
        widget_subtitle=agent.widget_subtitle,
        widget_accent_color=agent.widget_accent_color or "#216CFD",
        widget_welcome_message=agent.widget_welcome_message,
        widget_allowed_domains=agent.widget_allowed_domains,
        lead_count=lead_count,
        created_at=agent.created_at,
        updated_at=agent.updated_at,
    )


async def serialize_agents(
    agents: list[AgentORM],
    workspace_id: str,
    db: AsyncSession,
) -> list[AgentOut]:
    if not agents:
        return []
    agent_ids = [agent.id for agent in agents]
    effective_map = await get_agents_effective_source_ids(
        db=db,
        workspace_id=workspace_id,
        agent_ids=agent_ids,
    )
    lead_rows = (
        await db.execute(
            select(WidgetLeadORM.agent_id, func.count(WidgetLeadORM.id))
            .where(WidgetLeadORM.agent_id.in_(agent_ids))
            .group_by(WidgetLeadORM.agent_id)
        )
    ).all()
    lead_counts = {str(row[0]): int(row[1]) for row in lead_rows}
    return [
        _build_agent_out(
            agent,
            effective_map.get(agent.id, []),
            lead_count=lead_counts.get(agent.id, 0),
        )
        for agent in agents
    ]


async def serialize_agent(
    agent: AgentORM,
    workspace_id: str,
    db: AsyncSession,
) -> AgentOut:
    serialized = await serialize_agents([agent], workspace_id, db)
    return serialized[0]


@router.get("", response_model=list[AgentOut])
async def list_agents(
    q: str | None = Query(default=None),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> list[AgentOut]:
    stmt = (
        select(AgentORM)
        .where(
            AgentORM.workspace_id == ctx.workspace_id,
            AgentORM.archived_at.is_(None),
        )
        .order_by(AgentORM.updated_at.desc())
    )
    if q and q.strip():
        pattern = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                AgentORM.name.ilike(pattern),
                AgentORM.default_model_id.ilike(pattern),
            )
        )
    result = await db.execute(stmt)
    return await serialize_agents(list(result.scalars().all()), ctx.workspace_id, db)


async def _canonicalize_model_ref(raw_ref: str, db: AsyncSession) -> str:
    row_id = (
        await db.execute(
            select(ModelConfigORM.id).where(
                or_(
                    ModelConfigORM.id == raw_ref,
                    func.lower(ModelConfigORM.model_id) == raw_ref.strip().lower(),
                )
            )
        )
    ).scalar_one_or_none()
    return row_id or raw_ref


async def _resolve_default_model_id(
    payload: AgentCreate,
    db: AsyncSession,
) -> str:
    if "default_model_id" in payload.model_fields_set and payload.default_model_id:
        return await _canonicalize_model_ref(payload.default_model_id, db)

    preferred_id = "bedrock/global.amazon.nova-2-lite-v1:0"
    preferred_active = (
        await db.execute(
            select(ModelConfigORM.id).where(
                ModelConfigORM.id == preferred_id,
                ModelConfigORM.is_active.is_(True),
            )
        )
    ).scalar_one_or_none()
    if preferred_active:
        return preferred_active

    first_active = (
        await db.execute(
            select(ModelConfigORM.id)
            .where(ModelConfigORM.is_active.is_(True))
            .order_by(ModelConfigORM.provider.asc(), ModelConfigORM.id.asc())
            .limit(1)
        )
    ).scalar_one_or_none()
    return first_active or preferred_id


async def _next_untitled_agent_name(workspace_id: str, db: AsyncSession) -> str:
    existing_names = {
        row.lower()
        for row in (
            await db.execute(
                select(AgentORM.name).where(
                    AgentORM.workspace_id == workspace_id,
                    AgentORM.archived_at.is_(None),
                )
            )
        )
        .scalars()
        .all()
    }
    if "untitled agent" not in existing_names:
        return "Untitled Agent"
    suffix = 2
    while f"untitled agent {suffix}" in existing_names:
        suffix += 1
    return f"Untitled Agent {suffix}"


@router.post("", response_model=AgentOut, status_code=status.HTTP_201_CREATED)
async def create_agent(
    payload: AgentCreate = Body(default_factory=AgentCreate),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> AgentOut:
    default_model_id = await _resolve_default_model_id(payload, db)
    fallback_model_id = (
        await _canonicalize_model_ref(payload.fallback_model_id, db)
        if payload.fallback_model_id
        else None
    )

    if fallback_model_id and fallback_model_id == default_model_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Fallback model must differ from default model",
        )

    if payload.enabled_knowledge_ids:
        owned_sources = set(
            (
                await db.execute(
                    select(KnowledgeSourceORM.id).where(
                        KnowledgeSourceORM.workspace_id == ctx.workspace_id,
                        KnowledgeSourceORM.id.in_(payload.enabled_knowledge_ids),
                    )
                )
            )
            .scalars()
            .all()
        )
        if len(owned_sources) != len(set(payload.enabled_knowledge_ids)):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more knowledge sources were not found in this workspace",
            )

    if payload.enabled_skill_ids:
        owned_skills = set(
            (
                await db.execute(
                    select(SkillORM.id).where(
                        SkillORM.workspace_id == ctx.workspace_id,
                        SkillORM.id.in_(payload.enabled_skill_ids),
                    )
                )
            )
            .scalars()
            .all()
        )
        if len(owned_skills) != len(set(payload.enabled_skill_ids)):
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="One or more skills were not found in this workspace",
            )

    requested_name = (payload.name or "").strip()
    resolved_name = requested_name or await _next_untitled_agent_name(ctx.workspace_id, db)

    now = datetime.now(timezone.utc)
    normalized_temp = _normalize_temperature(
        payload.temperature_preset, payload.temperature_value
    )
    agent = AgentORM(
        id=f"ag_{uuid4().hex[:10]}",
        workspace_id=ctx.workspace_id,
        name=resolved_name,
        description=(payload.description or "").strip()
        or "Draft agent configuration. Set purpose, model routing, and knowledge grounding.",
        default_model_id=default_model_id,
        fallback_model_id=fallback_model_id,
        temperature_preset=payload.temperature_preset,
        temperature_value=normalized_temp,
        personality_preset=payload.personality_preset,
        system_prompt=payload.system_prompt
        or "You are a helpful technical assistant configured in Kaio. Answer clearly using verified workspace knowledge.",
        behaviors=payload.behaviors.model_dump(),
        widget_enabled=False,
        widget_key=_generate_widget_key(),
        widget_accent_color="#216CFD",
        created_at=now,
        updated_at=now,
    )
    db.add(agent)
    await _enforce_model_temperature_capability(agent, db)
    try:
        await db.flush()
        for source_id in payload.enabled_knowledge_ids:
            db.add(AgentKnowledgeORM(agent_id=agent.id, source_id=source_id, is_enabled=True))
        for idx, skill_id in enumerate(payload.enabled_skill_ids):
            db.add(AgentSkillORM(agent_id=agent.id, skill_id=skill_id, position=idx))
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Agent name already exists or referenced model/link is invalid",
        ) from exc

    await db.refresh(agent)
    return await serialize_agent(agent, ctx.workspace_id, db)


@router.get("/{agent_id}", response_model=AgentOut)
async def get_agent(
    agent_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> AgentOut:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )
    return await serialize_agent(agent, ctx.workspace_id, db)


@router.patch("/{agent_id}", response_model=AgentOut)
@router.put("/{agent_id}", response_model=AgentOut)
async def update_agent(
    agent_id: str,
    payload: AgentUpdate,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> AgentOut:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )

    updates = payload.model_dump(exclude_unset=True)
    if "default_model_id" in updates and updates["default_model_id"]:
        updates["default_model_id"] = await _canonicalize_model_ref(
            updates["default_model_id"], db
        )
    if "fallback_model_id" in updates and updates["fallback_model_id"]:
        updates["fallback_model_id"] = await _canonicalize_model_ref(
            updates["fallback_model_id"], db
        )
    if "name" in updates and updates["name"] is not None:
        candidate_name = updates["name"].strip()
        if not candidate_name:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="Agent name cannot be empty",
            )
        existing_id = (
            await db.execute(
                select(AgentORM.id).where(
                    AgentORM.workspace_id == ctx.workspace_id,
                    AgentORM.archived_at.is_(None),
                    AgentORM.id != agent_id,
                    func.lower(AgentORM.name) == candidate_name.lower(),
                )
            )
        ).scalar_one_or_none()
        if existing_id is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An agent with this name already exists",
            )
        updates["name"] = candidate_name

    for field, value in updates.items():
        if field == "behaviors" and value is not None:
            setattr(agent, field, value)
        elif field in {"name", "description"} and isinstance(value, str):
            setattr(agent, field, value.strip())
        else:
            setattr(agent, field, value)

    if agent.fallback_model_id and agent.fallback_model_id == agent.default_model_id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Fallback model must differ from default model",
        )

    await _enforce_model_temperature_capability(agent, db)
    agent.updated_at = datetime.now(timezone.utc)

    try:
        await db.commit()
    except IntegrityError as exc:
        await db.rollback()
        if "agents_ws_lower_name_uq" in str(exc.orig):
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An agent with this name already exists",
            ) from exc
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail="Agent name already exists or referenced model is invalid",
        ) from exc

    await db.refresh(agent)
    return await serialize_agent(agent, ctx.workspace_id, db)


@router.delete("/{agent_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_agent(
    agent_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> Response:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )
    try:
        await db.delete(agent)
        await db.commit()
    except IntegrityError:
        await db.rollback()
        archived = await _get_active_agent(agent_id, ctx.workspace_id, db)
        if archived is not None:
            archived.archived_at = datetime.now(timezone.utc)
            await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/{agent_id}/knowledge/{source_id}", response_model=AgentKnowledgeToggleOut)
async def toggle_agent_knowledge(
    agent_id: str,
    source_id: str,
    payload: AgentLinkToggleIn | None = Body(default=None),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> AgentKnowledgeToggleOut:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )
    source = await db.get(KnowledgeSourceORM, source_id)
    if source is None or source.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Knowledge source '{source_id}' not found",
        )

    existing = await db.get(AgentKnowledgeORM, (agent_id, source_id))
    requested = payload.is_enabled if payload is not None else None
    target_enabled = (
        requested
        if requested is not None
        else not (existing.is_enabled if existing is not None else False)
    )

    if existing is None:
        db.add(AgentKnowledgeORM(agent_id=agent_id, source_id=source_id, is_enabled=target_enabled))
    else:
        existing.is_enabled = target_enabled

    agent.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return AgentKnowledgeToggleOut(
        agent_id=agent_id,
        source_id=source_id,
        is_enabled=target_enabled,
    )


@router.delete("/{agent_id}/knowledge/{source_id}", status_code=status.HTTP_204_NO_CONTENT)
async def clear_agent_knowledge_override(
    agent_id: str,
    source_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> Response:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )
    source = await db.get(KnowledgeSourceORM, source_id)
    if source is None or source.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Knowledge source '{source_id}' not found",
        )

    existing = await db.get(AgentKnowledgeORM, (agent_id, source_id))
    if existing is not None:
        await db.delete(existing)
        agent.updated_at = datetime.now(timezone.utc)
        await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@router.patch("/{agent_id}/folders/{folder_id}", response_model=AgentKnowledgeFolderToggleOut)
async def toggle_agent_folder(
    agent_id: str,
    folder_id: str,
    payload: AgentLinkToggleIn | None = Body(default=None),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> AgentKnowledgeFolderToggleOut:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )
    folder = await db.get(KnowledgeFolderORM, folder_id)
    if folder is None or folder.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Folder '{folder_id}' not found",
        )

    existing = await db.get(AgentKnowledgeFolderORM, (agent_id, folder_id))
    requested = payload.is_enabled if payload is not None else None

    if requested is None:
        if existing is not None:
            await db.delete(existing)
            agent.updated_at = datetime.now(timezone.utc)
            await db.commit()
        return AgentKnowledgeFolderToggleOut(
            agent_id=agent_id,
            folder_id=folder_id,
            is_enabled=None,
        )

    subtree_ids = await get_subtree_folder_ids(
        db=db,
        workspace_id=ctx.workspace_id,
        root_folder_id=folder_id,
    )
    descendant_folder_ids = [fid for fid in subtree_ids if fid != folder_id]
    if descendant_folder_ids:
        await db.execute(
            delete(AgentKnowledgeFolderORM).where(
                AgentKnowledgeFolderORM.agent_id == agent_id,
                AgentKnowledgeFolderORM.folder_id.in_(descendant_folder_ids),
            )
        )

    subtree_source_ids = select(KnowledgeSourceORM.id).where(
        KnowledgeSourceORM.workspace_id == ctx.workspace_id,
        KnowledgeSourceORM.folder_id.in_(subtree_ids),
    )
    await db.execute(
        delete(AgentKnowledgeORM).where(
            AgentKnowledgeORM.agent_id == agent_id,
            AgentKnowledgeORM.source_id.in_(subtree_source_ids),
        )
    )

    if existing is None:
        db.add(AgentKnowledgeFolderORM(agent_id=agent_id, folder_id=folder_id, is_enabled=requested))
    else:
        existing.is_enabled = requested

    agent.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return AgentKnowledgeFolderToggleOut(
        agent_id=agent_id,
        folder_id=folder_id,
        is_enabled=requested,
    )


@router.patch("/{agent_id}/skills/{skill_id}", response_model=AgentSkillToggleOut)
async def toggle_agent_skill(
    agent_id: str,
    skill_id: str,
    payload: AgentLinkToggleIn | None = Body(default=None),
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> AgentSkillToggleOut:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )
    skill = await db.get(SkillORM, skill_id)
    if skill is None or skill.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Skill '{skill_id}' not found",
        )

    existing = await db.get(AgentSkillORM, (agent_id, skill_id))
    requested = payload.is_enabled if payload is not None else None
    target_enabled = requested if requested is not None else (existing is None)

    if target_enabled and existing is None:
        db.add(AgentSkillORM(agent_id=agent_id, skill_id=skill_id, position=len(agent.skill_links)))
    elif not target_enabled and existing is not None:
        await db.delete(existing)

    agent.updated_at = datetime.now(timezone.utc)
    await db.commit()
    return AgentSkillToggleOut(
        agent_id=agent_id,
        skill_id=skill_id,
        is_enabled=target_enabled,
    )


@router.patch("/{agent_id}/widget", response_model=AgentOut)
async def update_agent_widget(
    agent_id: str,
    payload: AgentWidgetUpdateIn,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> AgentOut:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )

    updates = payload.model_dump(exclude_unset=True)
    if "widget_enabled" in updates and updates["widget_enabled"] is not None:
        agent.widget_enabled = bool(updates["widget_enabled"])
    if "widget_title" in updates:
        raw_title = (updates["widget_title"] or "").strip()
        agent.widget_title = raw_title or None
    if "widget_subtitle" in updates:
        raw_sub = (updates["widget_subtitle"] or "").strip()
        agent.widget_subtitle = raw_sub or None
    if "widget_accent_color" in updates:
        agent.widget_accent_color = _normalize_accent_color(updates["widget_accent_color"])
    if "widget_welcome_message" in updates:
        raw_welcome = (updates["widget_welcome_message"] or "").strip()
        agent.widget_welcome_message = raw_welcome or None
    if "widget_allowed_domains" in updates:
        raw_domains = (updates["widget_allowed_domains"] or "").strip()
        agent.widget_allowed_domains = raw_domains or None

    if payload.regenerate_key or not agent.widget_key:
        agent.widget_key = _generate_widget_key()

    agent.updated_at = datetime.now(timezone.utc)
    await db.commit()
    await db.refresh(agent)
    return await serialize_agent(agent, ctx.workspace_id, db)


@router.get("/{agent_id}/leads", response_model=list[WidgetLeadOut])
async def list_agent_leads(
    agent_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> list[WidgetLeadORM]:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )

    result = await db.execute(
        select(WidgetLeadORM)
        .where(WidgetLeadORM.agent_id == agent_id)
        .order_by(WidgetLeadORM.created_at.desc())
    )
    return list(result.scalars().all())


@router.delete("/{agent_id}/leads/{lead_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_agent_lead(
    agent_id: str,
    lead_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> Response:
    agent = await _get_active_agent(agent_id, ctx.workspace_id, db)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{agent_id}' not found",
        )

    lead = (
        await db.execute(
            select(WidgetLeadORM).where(
                WidgetLeadORM.id == lead_id,
                WidgetLeadORM.agent_id == agent_id,
            )
        )
    ).scalar_one_or_none()
    if lead is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Lead '{lead_id}' not found",
        )

    await db.delete(lead)
    await db.commit()
    return Response(status_code=status.HTTP_204_NO_CONTENT)
