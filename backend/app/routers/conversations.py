from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.database import get_db
from app.models import ConversationORM, MessageORM, WidgetLeadORM
from app.schemas import ConversationOut, MessageOut
from app.services.auth_service import WorkspaceContext, get_workspace_context

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.get("", response_model=list[ConversationOut])
async def list_conversations(
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> list[ConversationOut]:
    message_count_subq = (
        select(func.count(MessageORM.id))
        .where(MessageORM.conversation_id == ConversationORM.id)
        .correlate(ConversationORM)
        .scalar_subquery()
    )
    lead_name_subq = (
        select(WidgetLeadORM.name)
        .where(
            WidgetLeadORM.agent_id == ConversationORM.agent_id,
            WidgetLeadORM.session_id == ConversationORM.session_id,
        )
        .order_by(WidgetLeadORM.created_at.desc(), WidgetLeadORM.id.desc())
        .limit(1)
        .correlate(ConversationORM)
        .scalar_subquery()
    )

    stmt = (
        select(
            ConversationORM,
            func.coalesce(message_count_subq, 0).label("message_count"),
            lead_name_subq.label("lead_name"),
        )
        .where(ConversationORM.workspace_id == ctx.workspace_id)
        .order_by(ConversationORM.last_message_at.desc())
    )
    rows = (await db.execute(stmt)).all()
    return [
        ConversationOut(
            id=conv.id,
            session_id=conv.session_id,
            agent_id=conv.agent_id,
            agent_name=conv.agent_name,
            channel=conv.channel,  # type: ignore[arg-type]
            last_message_preview=conv.last_message_preview,
            message_count=int(msg_count or 0),
            lead_name=lead_name,
            visitor_name=conv.visitor_name,
            updated_at=conv.updated_at,
            created_at=conv.created_at,
        )
        for conv, msg_count, lead_name in rows
    ]


@router.get("/{conversation_id}/messages", response_model=list[MessageOut])
async def list_conversation_messages(
    conversation_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> list[MessageORM]:
    conversation = await db.get(ConversationORM, conversation_id)
    if conversation is None or conversation.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation '{conversation_id}' not found",
        )

    result = await db.execute(
        select(MessageORM)
        .where(MessageORM.conversation_id == conversation_id)
        .order_by(MessageORM.created_at.asc(), MessageORM.id.asc())
    )
    return list(result.scalars().all())


@router.delete("/{conversation_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_conversation(
    conversation_id: str,
    ctx: WorkspaceContext = Depends(get_workspace_context),
    db: AsyncSession = Depends(get_db),
) -> None:
    conversation = await db.get(ConversationORM, conversation_id)
    if conversation is None or conversation.workspace_id != ctx.workspace_id:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Conversation '{conversation_id}' not found",
        )

    await db.delete(conversation)
    await db.commit()
