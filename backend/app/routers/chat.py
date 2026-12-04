from datetime import datetime, timedelta, timezone
import time
from uuid import uuid4

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import AgentORM, ConversationORM, MessageORM
from app.schemas import ChatRequest, ChatResponse
from app.services.retriever import retrieve_agent_context

router = APIRouter(prefix="/chat", tags=["chat"])


@router.post("", response_model=ChatResponse)
async def send_chat(
    payload: ChatRequest,
    db: AsyncSession = Depends(get_db),
) -> ChatResponse:
    started = time.perf_counter()
    agent = await db.get(AgentORM, payload.agent_id)
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{payload.agent_id}' not found",
        )

    user_text = payload.message.strip()
    sources_used = await retrieve_agent_context(
        db=db,
        agent_id=agent.id,
        query=user_text,
    )

    if sources_used:
        context_lines = [
            f"- [{item.source_title} #{item.chunk_index} | score={item.score}] {item.snippet}"
            for item in sources_used
        ]
        reply = (
            f"[{agent.name}] Retrieved {len(sources_used)} grounded context chunk(s) for "
            f'"{user_text}":\n' + "\n".join(context_lines)
        )
    else:
        reply = (
            f'[{agent.name}] No matching knowledge chunks found for "{user_text}". '
            "Live LLM generation will be wired in BE-03."
        )

    latency_ms = max(1, int((time.perf_counter() - started) * 1000))

    if not payload.is_sandbox:
        now = datetime.now(timezone.utc)
        conv_result = await db.execute(
            select(ConversationORM).where(ConversationORM.session_id == payload.session_id)
        )
        conversation = conv_result.scalar_one_or_none()
        if conversation is None:
            conversation = ConversationORM(
                id=f"conv_{uuid4().hex[:10]}",
                session_id=payload.session_id,
                agent_id=agent.id,
                agent_name=agent.name,
                channel="web_widget",
                last_message_preview=reply[:240],
                created_at=now,
                updated_at=now,
            )
            db.add(conversation)
            await db.flush()
        else:
            conversation.last_message_preview = reply[:240]
            conversation.updated_at = now

        db.add(
            MessageORM(
                id=f"msg_{uuid4().hex[:10]}",
                conversation_id=conversation.id,
                role="user",
                content=user_text,
                created_at=now,
            )
        )
        db.add(
            MessageORM(
                id=f"msg_{uuid4().hex[:10]}",
                conversation_id=conversation.id,
                role="assistant",
                content=reply,
                sources_used=[item.model_dump() for item in sources_used],
                model_used=agent.default_model_id,
                latency_ms=latency_ms,
                created_at=now + timedelta(milliseconds=latency_ms),
            )
        )
        await db.commit()

    return ChatResponse(
        session_id=payload.session_id,
        reply=reply,
        sources_used=sources_used,
        model_used=agent.default_model_id,
        latency_ms=latency_ms,
    )
