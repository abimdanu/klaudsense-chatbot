from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.database import get_db
from app.models import ConversationORM, MessageORM
from app.schemas import ConversationOut, MessageOut

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.get("", response_model=list[ConversationOut])
async def list_conversations(
    db: AsyncSession = Depends(get_db),
) -> list[ConversationORM]:
    result = await db.execute(
        select(ConversationORM)
        .where(ConversationORM.workspace_id == settings.default_workspace_id)
        .order_by(ConversationORM.last_message_at.desc())
    )
    return list(result.scalars().all())


@router.get("/{conversation_id}/messages", response_model=list[MessageOut])
async def list_conversation_messages(
    conversation_id: str,
    db: AsyncSession = Depends(get_db),
) -> list[MessageORM]:
    conversation = await db.get(ConversationORM, conversation_id)
    if conversation is None or conversation.workspace_id != settings.default_workspace_id:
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
