from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import AgentORM
from app.schemas import ChatRequest, ChatResponse
from app.services.auth_service import WorkspaceContext, get_workspace_context
from app.services.chat_service import execute_agent_chat
from app.services.llm_router import generate_chat_completion
from app.services.retriever import retrieve_chunks

router = APIRouter(prefix="/chat", tags=["chat"])


@router.post("", response_model=ChatResponse)
async def send_chat(
    payload: ChatRequest,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> ChatResponse:
    agent_result = await db.execute(
        select(AgentORM).where(
            AgentORM.id == payload.agent_id,
            AgentORM.workspace_id == ctx.workspace_id,
            AgentORM.archived_at.is_(None),
        )
    )
    agent = agent_result.scalar_one_or_none()
    if agent is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Agent '{payload.agent_id}' not found",
        )

    return await execute_agent_chat(
        db=db,
        agent=agent,
        session_id=payload.session_id,
        message=payload.message,
        is_sandbox=payload.is_sandbox,
        history=payload.history,
        channel="web_widget",
        retrieve_fn=retrieve_chunks,
        completion_fn=generate_chat_completion,
    )
