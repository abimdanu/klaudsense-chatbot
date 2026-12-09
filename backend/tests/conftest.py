from collections.abc import AsyncGenerator
from dataclasses import dataclass

import httpx
import pytest_asyncio
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from app.database import get_db
from app.main import app
from app.models import (
    AgentORM,
    ConversationORM,
    KnowledgeFolderORM,
    KnowledgeSourceORM,
    ModelConfigORM,
    SkillORM,
    WidgetLeadORM,
)


@dataclass(frozen=True)
class _DbBaseline:
    conversation_ids: set[str]
    agent_ids: set[str]
    source_ids: set[str]
    folder_ids: set[str]
    skill_ids: set[str]
    model_ids: set[str]
    lead_ids: set[str]


async def _snapshot_baseline(session: AsyncSession) -> _DbBaseline:
    conv_ids = set((await session.execute(select(ConversationORM.id))).scalars().all())
    agent_ids = set((await session.execute(select(AgentORM.id))).scalars().all())
    source_ids = set((await session.execute(select(KnowledgeSourceORM.id))).scalars().all())
    folder_ids = set((await session.execute(select(KnowledgeFolderORM.id))).scalars().all())
    skill_ids = set((await session.execute(select(SkillORM.id))).scalars().all())
    model_ids = set((await session.execute(select(ModelConfigORM.id))).scalars().all())
    lead_ids = set((await session.execute(select(WidgetLeadORM.id))).scalars().all())
    return _DbBaseline(
        conversation_ids=conv_ids,
        agent_ids=agent_ids,
        source_ids=source_ids,
        folder_ids=folder_ids,
        skill_ids=skill_ids,
        model_ids=model_ids,
        lead_ids=lead_ids,
    )


async def _cleanup_since_baseline(
    session: AsyncSession, baseline: _DbBaseline
) -> None:
    # Remove test-created records in reverse FK order (conversations -> agents -> sources -> leaf-to-root folders -> skills).
    new_lead_ids = set((await session.execute(select(WidgetLeadORM.id))).scalars().all()) - baseline.lead_ids
    if new_lead_ids:
        await session.execute(delete(WidgetLeadORM).where(WidgetLeadORM.id.in_(new_lead_ids)))

    new_conv_ids = set((await session.execute(select(ConversationORM.id))).scalars().all()) - baseline.conversation_ids
    new_agent_ids = set((await session.execute(select(AgentORM.id))).scalars().all()) - baseline.agent_ids
    if new_conv_ids or new_agent_ids:
        cond = ConversationORM.id.in_(new_conv_ids) if new_conv_ids else ConversationORM.agent_id.in_(new_agent_ids)
        if new_conv_ids and new_agent_ids:
            cond = ConversationORM.id.in_(new_conv_ids) | ConversationORM.agent_id.in_(new_agent_ids)
        await session.execute(delete(ConversationORM).where(cond))

    if new_agent_ids:
        await session.execute(delete(AgentORM).where(AgentORM.id.in_(new_agent_ids)))

    new_source_ids = set((await session.execute(select(KnowledgeSourceORM.id))).scalars().all()) - baseline.source_ids
    if new_source_ids:
        await session.execute(
            delete(KnowledgeSourceORM).where(KnowledgeSourceORM.id.in_(new_source_ids))
        )

    remaining_folders = (
        set((await session.execute(select(KnowledgeFolderORM.id))).scalars().all())
        - baseline.folder_ids
    )
    while remaining_folders:
        parent_ids_in_use = set(
            (
                await session.execute(
                    select(KnowledgeFolderORM.parent_id).where(
                        KnowledgeFolderORM.parent_id.is_not(None)
                    )
                )
            )
            .scalars()
            .all()
        )
        leaf_ids = remaining_folders - parent_ids_in_use
        if not leaf_ids:
            break
        await session.execute(
            delete(KnowledgeFolderORM).where(KnowledgeFolderORM.id.in_(leaf_ids))
        )
        remaining_folders -= leaf_ids

    new_skill_ids = set((await session.execute(select(SkillORM.id))).scalars().all()) - baseline.skill_ids
    if new_skill_ids:
        await session.execute(delete(SkillORM).where(SkillORM.id.in_(new_skill_ids)))

    new_model_ids = set((await session.execute(select(ModelConfigORM.id))).scalars().all()) - baseline.model_ids
    if new_model_ids:
        await session.execute(delete(ModelConfigORM).where(ModelConfigORM.id.in_(new_model_ids)))

    await session.commit()


@pytest_asyncio.fixture
async def client() -> AsyncGenerator[httpx.AsyncClient, None]:
    test_engine = create_async_engine(settings.database_url, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    async with session_factory() as snap_session:
        baseline = await _snapshot_baseline(snap_session)

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
        ) as async_client:
            yield async_client
    finally:
        app.dependency_overrides.clear()
        async with session_factory() as cleanup_session:
            await _cleanup_since_baseline(cleanup_session, baseline)
        await test_engine.dispose()


@pytest_asyncio.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    test_engine = create_async_engine(settings.database_url, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    async with session_factory() as snap_session:
        baseline = await _snapshot_baseline(snap_session)

    try:
        async with session_factory() as session:
            yield session
    finally:
        async with session_factory() as cleanup_session:
            await _cleanup_since_baseline(cleanup_session, baseline)
        await test_engine.dispose()
