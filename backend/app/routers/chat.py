from datetime import datetime, timedelta, timezone
import time
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import (
    AgentORM,
    AgentSkillORM,
    ConversationORM,
    MessageORM,
    SkillORM,
)
from app.schemas import ChatRequest, ChatResponse, SourceCitation
from app.services.llm_router import (
    LLMProviderError,
    generate_chat_completion,
    resolve_temperature,
)
from app.services.retriever import retrieve_chunks

router = APIRouter(prefix="/chat", tags=["chat"])


def _build_system_prompt(
    agent: AgentORM,
    enabled_skills: list[SkillORM],
    sources_used: list[SourceCitation],
) -> str:
    sections: list[str] = []
    if agent.system_prompt.strip():
        sections.append(agent.system_prompt.strip())

    for skill in enabled_skills:
        sections.append(f"## Active Skill: {skill.name}\n{skill.instructions.strip()}")

    if sources_used:
        excerpts = "\n\n".join(
            f"[{item.source_title} #{item.chunk_index}]\n{item.snippet}"
            for item in sources_used
        )
        sections.append(
            "## Retrieved Knowledge Context\n"
            "Use the following verified workspace excerpts when relevant and ground your answer in them.\n\n"
            f"{excerpts}"
        )
    elif agent.behaviors.get("strict_rag_grounding", True):
        sections.append(
            "## Retrieved Knowledge Context\n"
            "No matching workspace knowledge chunks were retrieved. Do not fabricate unverified facts."
        )

    return "\n\n".join(sections)


@router.post("", response_model=ChatResponse)
async def send_chat(
    payload: ChatRequest,
    db: AsyncSession = Depends(get_db),
) -> ChatResponse:
    started = time.perf_counter()
    user_created_at = datetime.now(timezone.utc)
    agent_result = await db.execute(
        select(AgentORM).where(
            AgentORM.id == payload.agent_id,
            AgentORM.workspace_id == settings.default_workspace_id,
            AgentORM.archived_at.is_(None),
        )
    )
    agent = agent_result.scalar_one_or_none()
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{payload.agent_id}' not found",
        )

    user_text = payload.message.strip()

    skills_result = await db.execute(
        select(SkillORM)
        .join(AgentSkillORM, AgentSkillORM.skill_id == SkillORM.id)
        .where(
            AgentSkillORM.agent_id == agent.id,
            SkillORM.workspace_id == settings.default_workspace_id,
        )
        .order_by(AgentSkillORM.position.asc(), SkillORM.name.asc())
    )
    enabled_skills = list(skills_result.scalars().all())

    conversation: ConversationORM | None = None
    prior_messages: list[dict[str, str]] = []
    if not payload.is_sandbox:
        conv_result = await db.execute(
            select(ConversationORM).where(
                ConversationORM.workspace_id == settings.default_workspace_id,
                ConversationORM.agent_id == agent.id,
                ConversationORM.session_id == payload.session_id,
            )
        )
        conversation = conv_result.scalar_one_or_none()
        if conversation is not None:
            prior_result = await db.execute(
                select(MessageORM)
                .where(MessageORM.conversation_id == conversation.id)
                .order_by(MessageORM.created_at.desc(), MessageORM.id.desc())
                .limit(20)
            )
            for msg in reversed(list(prior_result.scalars().all())):
                if msg.role in {"user", "assistant"}:
                    prior_messages.append({"role": msg.role, "content": msg.content})

    if not prior_messages and payload.history:
        for item in payload.history[-20:]:
            cleaned = item.content.strip()
            if cleaned:
                prior_messages.append({"role": item.role, "content": cleaned})

    sources_used = await retrieve_chunks(
        db=db,
        agent_id=agent.id,
        query=user_text,
        workspace_id=settings.default_workspace_id,
        recent_messages=prior_messages[-8:],
    )

    effective_system_prompt = _build_system_prompt(
        agent=agent,
        enabled_skills=enabled_skills,
        sources_used=sources_used,
    )

    history_messages = [*prior_messages, {"role": "user", "content": user_text}]

    temperature = resolve_temperature(agent)
    try:
        reply, model_used = await generate_chat_completion(
            model_id=agent.default_model_id,
            fallback_model_id=agent.fallback_model_id,
            system_prompt=effective_system_prompt,
            messages=history_messages,
            temperature=temperature,
            db=db,
        )
    except LLMProviderError as exc:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=str(exc),
        ) from exc

    latency_ms = max(1, int((time.perf_counter() - started) * 1000))
    assistant_created_at = max(
        datetime.now(timezone.utc),
        user_created_at + timedelta(microseconds=1),
    )

    if not payload.is_sandbox:
        if conversation is None:
            conversation = ConversationORM(
                id=f"conv_{uuid4().hex[:10]}",
                workspace_id=settings.default_workspace_id,
                session_id=payload.session_id,
                agent_id=agent.id,
                agent_name=agent.name,
                channel="web_widget",
                status="open",
                last_message_preview=reply[:240],
                last_message_at=assistant_created_at,
                created_at=user_created_at,
                updated_at=assistant_created_at,
            )
            db.add(conversation)
            await db.flush()
        else:
            conversation.last_message_preview = reply[:240]
            conversation.last_message_at = assistant_created_at
            conversation.updated_at = assistant_created_at

        db.add(
            MessageORM(
                id=f"msg_{uuid4().hex[:10]}",
                conversation_id=conversation.id,
                role="user",
                content=user_text,
                sources_used=[],
                created_at=user_created_at,
            )
        )
        db.add(
            MessageORM(
                id=f"msg_{uuid4().hex[:10]}",
                conversation_id=conversation.id,
                role="assistant",
                content=reply,
                sources_used=[item.model_dump() for item in sources_used],
                model_used=model_used,
                latency_ms=latency_ms,
                created_at=assistant_created_at,
            )
        )
        await db.commit()

    return ChatResponse(
        session_id=payload.session_id,
        reply=reply,
        sources_used=sources_used,
        model_used=model_used,
        latency_ms=latency_ms,
        created_at=assistant_created_at,
    )
