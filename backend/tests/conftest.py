from collections.abc import AsyncGenerator
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from uuid import uuid4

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
    UserORM,
    UserSessionORM,
    WhatsAppChannelORM,
    WhatsAppProcessedMessageORM,
    WidgetLeadORM,
    WorkspaceMembershipORM,
    WorkspaceORM,
)
from app.services.auth_service import (
    clear_login_throttle,
    generate_session_token,
    hash_password,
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
    whatsapp_channel_ids: set[str]
    whatsapp_processed_ids: set[str]
    session_ids: set[str]
    membership_ids: set[str]
    user_ids: set[str]
    workspace_ids: set[str]


async def _snapshot_baseline(session: AsyncSession) -> _DbBaseline:
    conv_ids = set((await session.execute(select(ConversationORM.id))).scalars().all())
    agent_ids = set((await session.execute(select(AgentORM.id))).scalars().all())
    source_ids = set((await session.execute(select(KnowledgeSourceORM.id))).scalars().all())
    folder_ids = set((await session.execute(select(KnowledgeFolderORM.id))).scalars().all())
    skill_ids = set((await session.execute(select(SkillORM.id))).scalars().all())
    model_ids = set((await session.execute(select(ModelConfigORM.id))).scalars().all())
    lead_ids = set((await session.execute(select(WidgetLeadORM.id))).scalars().all())
    whatsapp_channel_ids = set(
        (await session.execute(select(WhatsAppChannelORM.id))).scalars().all()
    )
    whatsapp_processed_ids = set(
        (
            await session.execute(
                select(WhatsAppProcessedMessageORM.external_message_id)
            )
        )
        .scalars()
        .all()
    )
    session_ids = set((await session.execute(select(UserSessionORM.id))).scalars().all())
    membership_ids = set(
        (await session.execute(select(WorkspaceMembershipORM.id))).scalars().all()
    )
    user_ids = set((await session.execute(select(UserORM.id))).scalars().all())
    workspace_ids = set((await session.execute(select(WorkspaceORM.id))).scalars().all())
    return _DbBaseline(
        conversation_ids=conv_ids,
        agent_ids=agent_ids,
        source_ids=source_ids,
        folder_ids=folder_ids,
        skill_ids=skill_ids,
        model_ids=model_ids,
        lead_ids=lead_ids,
        whatsapp_channel_ids=whatsapp_channel_ids,
        whatsapp_processed_ids=whatsapp_processed_ids,
        session_ids=session_ids,
        membership_ids=membership_ids,
        user_ids=user_ids,
        workspace_ids=workspace_ids,
    )


async def _cleanup_since_baseline(
    session: AsyncSession, baseline: _DbBaseline
) -> None:
    new_session_ids = (
        set((await session.execute(select(UserSessionORM.id))).scalars().all())
        - baseline.session_ids
    )
    if new_session_ids:
        await session.execute(
            delete(UserSessionORM).where(UserSessionORM.id.in_(new_session_ids))
        )

    new_membership_ids = (
        set((await session.execute(select(WorkspaceMembershipORM.id))).scalars().all())
        - baseline.membership_ids
    )
    if new_membership_ids:
        await session.execute(
            delete(WorkspaceMembershipORM).where(
                WorkspaceMembershipORM.id.in_(new_membership_ids)
            )
        )

    new_user_ids = (
        set((await session.execute(select(UserORM.id))).scalars().all())
        - baseline.user_ids
    )
    if new_user_ids:
        await session.execute(delete(UserORM).where(UserORM.id.in_(new_user_ids)))

    new_whatsapp_processed_ids = (
        set(
            (
                await session.execute(
                    select(WhatsAppProcessedMessageORM.external_message_id)
                )
            )
            .scalars()
            .all()
        )
        - baseline.whatsapp_processed_ids
    )
    if new_whatsapp_processed_ids:
        await session.execute(
            delete(WhatsAppProcessedMessageORM).where(
                WhatsAppProcessedMessageORM.external_message_id.in_(
                    new_whatsapp_processed_ids
                )
            )
        )

    new_whatsapp_channel_ids = (
        set((await session.execute(select(WhatsAppChannelORM.id))).scalars().all())
        - baseline.whatsapp_channel_ids
    )
    if new_whatsapp_channel_ids:
        await session.execute(
            delete(WhatsAppChannelORM).where(
                WhatsAppChannelORM.id.in_(new_whatsapp_channel_ids)
            )
        )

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

    new_workspace_ids = (
        set((await session.execute(select(WorkspaceORM.id))).scalars().all())
        - baseline.workspace_ids
    )
    if new_workspace_ids:
        await session.execute(
            delete(WorkspaceORM).where(WorkspaceORM.id.in_(new_workspace_ids))
        )

    await session.commit()


async def _create_test_session_token(
    session: AsyncSession,
    *,
    workspace_id: str,
    role: str = "owner",
    is_superadmin: bool = False,
) -> str:
    workspace = await session.get(WorkspaceORM, workspace_id)
    if workspace is None:
        workspace = WorkspaceORM(
            id=workspace_id,
            name="Test Workspace",
            slug=workspace_id.replace("_", "-"),
            plan_tier="internal",
            entitlement_overrides={},
        )
        session.add(workspace)
        await session.flush()

    now = datetime.now(timezone.utc)
    user = UserORM(
        id=f"usr_{uuid4().hex[:12]}",
        email=f"test-{uuid4().hex[:10]}@klaudsense.test",
        password_hash=hash_password("TestPassword123!"),
        full_name="Test Owner",
        is_active=True,
        is_superadmin=is_superadmin,
    )
    session.add(user)
    await session.flush()

    membership = WorkspaceMembershipORM(
        id=f"wm_{uuid4().hex[:12]}",
        workspace_id=workspace.id,
        user_id=user.id,
        role=role,
    )
    session.add(membership)

    raw_token, token_hash = generate_session_token()
    session_row = UserSessionORM(
        id=f"sess_{uuid4().hex[:14]}",
        user_id=user.id,
        active_workspace_id=workspace.id,
        token_hash=token_hash,
        expires_at=now + timedelta(hours=settings.auth_session_idle_hours),
        absolute_expires_at=now + timedelta(days=settings.auth_session_absolute_days),
        created_at=now,
        last_seen_at=now,
    )
    session.add(session_row)
    await session.commit()
    return raw_token


@pytest_asyncio.fixture
async def client() -> AsyncGenerator[httpx.AsyncClient, None]:
    clear_login_throttle()
    test_engine = create_async_engine(settings.database_url, poolclass=NullPool)
    session_factory = async_sessionmaker(
        bind=test_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )

    async with session_factory() as snap_session:
        baseline = await _snapshot_baseline(snap_session)

    async with session_factory() as auth_session:
        raw_token = await _create_test_session_token(
            auth_session,
            workspace_id=settings.default_workspace_id,
            role="owner",
        )

    async def override_get_db() -> AsyncGenerator[AsyncSession, None]:
        async with session_factory() as session:
            yield session

    app.dependency_overrides[get_db] = override_get_db
    try:
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app),
            base_url="http://testserver",
            cookies={settings.auth_cookie_name: raw_token},
            headers={
                "Origin": "http://localhost:5173",
                "X-Requested-With": "XMLHttpRequest",
            },
        ) as async_client:
            yield async_client
    finally:
        clear_login_throttle()
        app.dependency_overrides.clear()
        async with session_factory() as cleanup_session:
            await _cleanup_since_baseline(cleanup_session, baseline)
        await test_engine.dispose()


@pytest_asyncio.fixture
async def anon_client() -> AsyncGenerator[httpx.AsyncClient, None]:
    clear_login_throttle()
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
        clear_login_throttle()
        app.dependency_overrides.clear()
        async with session_factory() as cleanup_session:
            await _cleanup_since_baseline(cleanup_session, baseline)
        await test_engine.dispose()


@pytest_asyncio.fixture
async def db_session() -> AsyncGenerator[AsyncSession, None]:
    clear_login_throttle()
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
        clear_login_throttle()
        app.dependency_overrides.clear()
        async with session_factory() as cleanup_session:
            await _cleanup_since_baseline(cleanup_session, baseline)
        await test_engine.dispose()
