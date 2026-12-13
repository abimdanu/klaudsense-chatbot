from datetime import datetime, timedelta, timezone
from uuid import uuid4

import httpx
import pytest
from fastapi import HTTPException
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.cli import provision_admin_user
from app.config import settings
from app.models import (
    AgentORM,
    ConversationORM,
    KnowledgeFolderORM,
    KnowledgeSourceORM,
    SkillORM,
    UserORM,
    UserSessionORM,
    WidgetLeadORM,
    WorkspaceMembershipORM,
    WorkspaceORM,
)
from app.services.auth_service import (
    WorkspaceContext,
    hash_password,
    hash_session_token,
    require_entitlement,
    require_role,
)
from app.services.entitlements import resolve_entitlements

STUDIO_HEADERS = {
    "Origin": "http://localhost:5173",
    "X-Requested-With": "XMLHttpRequest",
}


async def _create_workspace_and_user(
    db: AsyncSession,
    *,
    slug_prefix: str,
    plan_tier: str = "starter",
    overrides: dict[str, bool | int] | None = None,
    role: str = "owner",
    is_active: bool = True,
    is_superadmin: bool = False,
    with_membership: bool = True,
    password: str = "SecurePass123!",
) -> tuple[WorkspaceORM, UserORM]:
    suffix = uuid4().hex[:8]
    workspace = WorkspaceORM(
        id=f"ws_{slug_prefix}_{suffix}",
        name=f"Workspace {slug_prefix.upper()} {suffix}",
        slug=f"{slug_prefix}-{suffix}",
        plan_tier=plan_tier,
        entitlement_overrides=overrides or {},
    )
    user = UserORM(
        id=f"usr_{slug_prefix}_{suffix}",
        email=f"{slug_prefix}-{suffix}@klaudsense.test",
        password_hash=hash_password(password),
        full_name=f"User {slug_prefix.upper()}",
        is_active=is_active,
        is_superadmin=is_superadmin,
    )
    db.add(workspace)
    db.add(user)
    await db.flush()

    if with_membership:
        db.add(
            WorkspaceMembershipORM(
                id=f"wm_{slug_prefix}_{suffix}",
                workspace_id=workspace.id,
                user_id=user.id,
                role=role,
            )
        )

    await db.commit()
    return workspace, user


@pytest.mark.asyncio
async def test_login_sets_httponly_cookie_hashes_token_and_unlocks_studio(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    workspace, user = await _create_workspace_and_user(
        db_session,
        slug_prefix="login",
        plan_tier="pro",
        overrides={"channels_whatsapp": True, "max_agents": 12},
        password="StrongPassword!1",
    )

    login_res = await anon_client.post(
        "/api/auth/login",
        json={"email": user.email.upper(), "password": "StrongPassword!1"},
    )
    assert login_res.status_code == 200
    body = login_res.json()
    assert body["user"]["email"] == user.email
    assert body["workspace"]["id"] == workspace.id
    assert body["workspace"]["plan_tier"] == "pro"
    assert body["role"] == "owner"
    assert body["entitlements"]["channels_whatsapp"] is True
    assert body["entitlements"]["max_agents"] == 12

    set_cookie = login_res.headers.get("set-cookie", "")
    assert f"{settings.auth_cookie_name}=" in set_cookie
    assert "httponly" in set_cookie.lower()
    assert "samesite=lax" in set_cookie.lower()
    assert "path=/" in set_cookie.lower()
    assert "domain=" not in set_cookie.lower()

    raw_token = anon_client.cookies.get(settings.auth_cookie_name)
    assert raw_token is not None

    session_row = (
        await db_session.execute(
            select(UserSessionORM).where(UserSessionORM.user_id == user.id)
        )
    ).scalar_one()
    assert session_row.token_hash != raw_token
    assert session_row.token_hash == hash_session_token(raw_token)
    assert session_row.revoked_at is None

    me_res = await anon_client.get("/api/auth/me")
    assert me_res.status_code == 200
    assert me_res.json()["user"]["id"] == user.id

    agents_res = await anon_client.get("/api/agents")
    assert agents_res.status_code == 200
    assert agents_res.json() == []


@pytest.mark.asyncio
async def test_secure_cookie_uses_host_prefix(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _, user = await _create_workspace_and_user(
        db_session,
        slug_prefix="hostcookie",
        password="StrongPassword!1",
    )
    monkeypatch.setattr(settings, "auth_cookie_secure", True)

    res = await anon_client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "StrongPassword!1"},
    )
    assert res.status_code == 200
    set_cookie = res.headers.get("set-cookie", "")
    assert "__Host-kaio_session=" in set_cookie
    assert "secure" in set_cookie.lower()
    assert "httponly" in set_cookie.lower()
    assert "path=/" in set_cookie.lower()
    assert "domain=" not in set_cookie.lower()


@pytest.mark.asyncio
async def test_unauthenticated_studio_routes_fail_closed_while_public_routes_stay_open(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    workspace, _ = await _create_workspace_and_user(db_session, slug_prefix="pub")
    widget_key = f"pk_live_{uuid4().hex}"
    agent = AgentORM(
        id=f"agt_pub_{uuid4().hex[:8]}",
        workspace_id=workspace.id,
        name="Public Widget Agent",
        description="Widget test agent",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Be helpful.",
        widget_enabled=True,
        widget_key=widget_key,
        widget_title="Public Assistant",
    )
    db_session.add(agent)
    await db_session.commit()

    protected_get_paths = [
        "/api/auth/me",
        "/api/workspaces",
        "/api/workspaces/current",
        "/api/agents",
        "/api/knowledge",
        "/api/skills",
        "/api/conversations",
        "/api/models",
    ]
    for path in protected_get_paths:
        res = await anon_client.get(path)
        assert res.status_code == 401, f"Expected 401 for {path}, got {res.status_code}"

    chat_res = await anon_client.post(
        "/api/chat",
        json={"agent_id": agent.id, "message": "Hello"},
    )
    assert chat_res.status_code == 401

    assert (await anon_client.get("/health")).status_code == 200
    assert (await anon_client.get("/api/health")).status_code == 200
    assert (await anon_client.get("/widget.js")).status_code == 200

    widget_cfg = await anon_client.get(f"/api/widget/config?key={widget_key}")
    assert widget_cfg.status_code == 200
    assert widget_cfg.json()["title"] == "Public Assistant"


@pytest.mark.asyncio
async def test_logout_revokes_session_and_rejects_reused_cookie(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, user = await _create_workspace_and_user(
        db_session,
        slug_prefix="logout",
        password="LogoutPass123!",
    )

    login_res = await anon_client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "LogoutPass123!"},
    )
    assert login_res.status_code == 200
    raw_token = anon_client.cookies.get(settings.auth_cookie_name)
    assert raw_token is not None

    logout_res = await anon_client.post("/api/auth/logout", headers=STUDIO_HEADERS)
    assert logout_res.status_code == 200

    db_session.expire_all()
    session_row = (
        await db_session.execute(
            select(UserSessionORM).where(
                UserSessionORM.token_hash == hash_session_token(raw_token)
            )
        )
    ).scalar_one()
    assert session_row.revoked_at is not None

    anon_client.cookies.set(settings.auth_cookie_name, raw_token)
    reused_res = await anon_client.get("/api/auth/me")
    assert reused_res.status_code == 401


@pytest.mark.asyncio
async def test_invalid_login_variants_return_generic_401_and_throttle(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, active_user = await _create_workspace_and_user(
        db_session,
        slug_prefix="badpw",
        password="CorrectPassword1!",
    )
    _, inactive_user = await _create_workspace_and_user(
        db_session,
        slug_prefix="inactive",
        is_active=False,
        password="CorrectPassword1!",
    )
    _, orphan_user = await _create_workspace_and_user(
        db_session,
        slug_prefix="orphan",
        with_membership=False,
        password="CorrectPassword1!",
    )

    cases = [
        (active_user.email, "WrongPassword!"),
        ("does-not-exist@klaudsense.test", "WrongPassword!"),
        (inactive_user.email, "CorrectPassword1!"),
        (orphan_user.email, "CorrectPassword1!"),
    ]
    for email, password in cases:
        res = await anon_client.post(
            "/api/auth/login",
            json={"email": email, "password": password},
        )
        assert res.status_code == 401
        assert res.json()["detail"] == "Invalid email or password"

    # Trigger per-email throttle (1 failure already recorded above + 4 more = 5).
    for _ in range(4):
        res = await anon_client.post(
            "/api/auth/login",
            json={"email": active_user.email, "password": "WrongPassword!"},
        )
        assert res.status_code == 401

    throttled = await anon_client.post(
        "/api/auth/login",
        json={"email": active_user.email, "password": "CorrectPassword1!"},
    )
    assert throttled.status_code == 429


@pytest.mark.asyncio
async def test_cross_workspace_bola_isolation(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    ws_a, user_a = await _create_workspace_and_user(
        db_session, slug_prefix="tenant-a", plan_tier="internal"
    )
    ws_b, _ = await _create_workspace_and_user(
        db_session, slug_prefix="tenant-b", plan_tier="internal"
    )

    folder_b = KnowledgeFolderORM(
        id=f"fld_b_{uuid4().hex[:8]}",
        workspace_id=ws_b.id,
        name="Tenant B Folder",
    )
    source_b = KnowledgeSourceORM(
        id=f"src_b_{uuid4().hex[:8]}",
        workspace_id=ws_b.id,
        folder_id=folder_b.id,
        title="Tenant B Secret Doc",
        source_type="text",
        content="Confidential tenant B data",
        status="ready",
    )
    skill_b = SkillORM(
        id=f"skl_b_{uuid4().hex[:8]}",
        workspace_id=ws_b.id,
        name="Tenant B Skill",
        slug=f"tenant-b-skill-{uuid4().hex[:6]}",
        description="Private skill",
        instructions="Only for tenant B.",
    )
    agent_b = AgentORM(
        id=f"agt_b_{uuid4().hex[:8]}",
        workspace_id=ws_b.id,
        name="Tenant B Agent",
        description="Private agent",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Secret prompt",
    )
    conv_b = ConversationORM(
        id=f"conv_b_{uuid4().hex[:8]}",
        workspace_id=ws_b.id,
        agent_id=agent_b.id,
        agent_name=agent_b.name,
        channel="web_widget",
        session_id=f"sess_b_{uuid4().hex[:8]}",
    )
    lead_b = WidgetLeadORM(
        id=f"lead_b_{uuid4().hex[:8]}",
        agent_id=agent_b.id,
        session_id=conv_b.session_id,
        name="Secret Prospect",
        contact_info="secret@tenant-b.test",
    )
    agent_a = AgentORM(
        id=f"agt_a_{uuid4().hex[:8]}",
        workspace_id=ws_a.id,
        name="Tenant A Agent",
        description="Tenant A own agent",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Hello A",
    )
    db_session.add_all([folder_b, source_b, skill_b, agent_b, conv_b, lead_b, agent_a])
    await db_session.commit()

    login_res = await anon_client.post(
        "/api/auth/login",
        json={"email": user_a.email, "password": "SecurePass123!"},
    )
    assert login_res.status_code == 200

    # Lists only contain Tenant A resources.
    listed_agents = (await anon_client.get("/api/agents")).json()
    assert [a["id"] for a in listed_agents] == [agent_a.id]
    assert (await anon_client.get("/api/knowledge")).json() == []
    assert (await anon_client.get("/api/skills")).json() == []
    assert (await anon_client.get("/api/conversations")).json() == []

    # Direct single-resource reads/mutations against Tenant B return 404.
    assert (await anon_client.get(f"/api/agents/{agent_b.id}")).status_code == 404
    assert (
        await anon_client.patch(
            f"/api/agents/{agent_b.id}",
            json={"name": "Hijacked"},
            headers=STUDIO_HEADERS,
        )
    ).status_code == 404
    assert (
        await anon_client.delete(f"/api/agents/{agent_b.id}", headers=STUDIO_HEADERS)
    ).status_code == 404
    assert (await anon_client.get(f"/api/agents/{agent_b.id}/leads")).status_code == 404
    assert (await anon_client.get(f"/api/knowledge/{source_b.id}")).status_code == 404
    assert (
        await anon_client.patch(
            f"/api/knowledge/folders/{folder_b.id}",
            json={"name": "Hijacked"},
            headers=STUDIO_HEADERS,
        )
    ).status_code == 404
    assert (
        await anon_client.put(
            f"/api/skills/{skill_b.id}",
            json={"name": "Hijacked"},
            headers=STUDIO_HEADERS,
        )
    ).status_code == 404
    assert (
        await anon_client.delete(f"/api/skills/{skill_b.id}", headers=STUDIO_HEADERS)
    ).status_code == 404
    assert (
        await anon_client.get(f"/api/conversations/{conv_b.id}/messages")
    ).status_code == 404
    assert (
        await anon_client.delete(
            f"/api/conversations/{conv_b.id}", headers=STUDIO_HEADERS
        )
    ).status_code == 404

    # Cross-tenant linking and workspace switch are also blocked.
    assert (
        await anon_client.patch(
            f"/api/agents/{agent_a.id}/skills/{skill_b.id}",
            json={"is_enabled": True},
            headers=STUDIO_HEADERS,
        )
    ).status_code == 404
    assert (
        await anon_client.patch(
            f"/api/agents/{agent_a.id}/knowledge/{source_b.id}",
            json={"is_enabled": True},
            headers=STUDIO_HEADERS,
        )
    ).status_code == 404
    assert (
        await anon_client.patch(
            f"/api/agents/{agent_a.id}/folders/{folder_b.id}",
            json={"is_enabled": True},
            headers=STUDIO_HEADERS,
        )
    ).status_code == 404
    assert (
        await anon_client.post(
            "/api/workspaces/switch",
            json={"workspace_id": ws_b.id},
            headers=STUDIO_HEADERS,
        )
    ).status_code == 404


@pytest.mark.asyncio
async def test_csrf_protects_cookie_studio_mutations_but_not_public_widget(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    workspace, user = await _create_workspace_and_user(
        db_session, slug_prefix="csrf", plan_tier="internal"
    )
    widget_key = f"pk_live_{uuid4().hex}"
    agent = AgentORM(
        id=f"agt_csrf_{uuid4().hex[:8]}",
        workspace_id=workspace.id,
        name="CSRF Test Agent",
        description="Agent",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Prompt",
        widget_enabled=True,
        widget_key=widget_key,
    )
    db_session.add(agent)
    await db_session.commit()

    login_res = await anon_client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "SecurePass123!"},
    )
    assert login_res.status_code == 200

    # Missing X-Requested-With -> 403
    missing_header = await anon_client.post(
        "/api/skills",
        json={"name": "Blocked", "description": "d", "instructions": "i"},
        headers={"Origin": "http://localhost:5173"},
    )
    assert missing_header.status_code == 403

    # Untrusted Origin -> 403
    bad_origin = await anon_client.post(
        "/api/skills",
        json={"name": "Blocked", "description": "d", "instructions": "i"},
        headers={
            "Origin": "https://evil.example.com",
            "X-Requested-With": "XMLHttpRequest",
        },
    )
    assert bad_origin.status_code == 403

    # Logout with active cookie also enforces CSRF
    bad_logout = await anon_client.post(
        "/api/auth/logout",
        headers={"Origin": "https://evil.example.com"},
    )
    assert bad_logout.status_code == 403

    # Valid Origin + X-Requested-With -> succeeds
    valid_create = await anon_client.post(
        "/api/skills",
        json={"name": "Allowed Skill", "description": "d", "instructions": "i"},
        headers=STUDIO_HEADERS,
    )
    assert valid_create.status_code == 201

    # Public widget endpoint does not require X-Requested-With or Studio origin
    lead_res = await anon_client.post(
        "/api/widget/leads",
        json={
            "key": widget_key,
            "session_id": "w_csrf_test",
            "name": "External Visitor",
            "contact_info": "visitor@external.test",
        },
        headers={"Origin": "https://klaudsense.co.id"},
    )
    assert lead_res.status_code == 201


def test_entitlement_resolution_merges_plan_defaults_with_overrides() -> None:
    internal = resolve_entitlements("internal")
    assert internal["models"] is True
    assert internal["channels_whatsapp"] is True
    assert internal["max_agents"] == 100

    starter_default = resolve_entitlements("starter")
    assert starter_default["knowledge"] is True
    assert starter_default["models"] is False
    assert starter_default["channels_whatsapp"] is False
    assert starter_default["max_agents"] == 3

    starter_override = resolve_entitlements(
        "starter",
        {"models": True, "max_agents": 15, "channels_whatsapp": True},
    )
    assert starter_override["models"] is True
    assert starter_override["channels_whatsapp"] is True
    assert starter_override["max_agents"] == 15
    assert starter_override["skills"] is True


@pytest.mark.asyncio
async def test_require_role_and_require_entitlement_helpers(
    db_session: AsyncSession,
) -> None:
    workspace, viewer = await _create_workspace_and_user(
        db_session,
        slug_prefix="rbac",
        plan_tier="starter",
        role="viewer",
    )
    membership = (
        await db_session.execute(
            select(WorkspaceMembershipORM).where(
                WorkspaceMembershipORM.user_id == viewer.id
            )
        )
    ).scalar_one()
    now = datetime.now(timezone.utc)
    dummy_session = UserSessionORM(
        id=f"sess_rbac_{uuid4().hex[:8]}",
        user_id=viewer.id,
        active_workspace_id=workspace.id,
        token_hash=uuid4().hex,
        expires_at=now + timedelta(hours=24),
        absolute_expires_at=now + timedelta(days=7),
        created_at=now,
        last_seen_at=now,
    )
    ctx = WorkspaceContext(
        user=viewer,
        workspace=workspace,
        membership=membership,
        session=dummy_session,
        workspace_id=workspace.id,
        user_id=viewer.id,
        role=membership.role,
        entitlements=resolve_entitlements(workspace.plan_tier, workspace.entitlement_overrides),
    )

    admin_dep = require_role("owner", "admin")
    with pytest.raises(HTTPException) as exc_role:
        await admin_dep(ctx=ctx)
    assert exc_role.value.status_code == 403

    viewer_dep = require_role("viewer", "editor")
    assert await viewer_dep(ctx=ctx) is ctx

    whatsapp_dep = require_entitlement("channels_whatsapp")
    with pytest.raises(HTTPException) as exc_ent:
        await whatsapp_dep(ctx=ctx)
    assert exc_ent.value.status_code == 403

    knowledge_dep = require_entitlement("knowledge")
    assert await knowledge_dep(ctx=ctx) is ctx


@pytest.mark.asyncio
async def test_sliding_session_refresh_throttled_and_capped(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    _, user = await _create_workspace_and_user(
        db_session,
        slug_prefix="slide",
        password="SlidePassword1!",
    )

    login_res = await anon_client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "SlidePassword1!"},
    )
    assert login_res.status_code == 200
    raw_token = anon_client.cookies.get(settings.auth_cookie_name)
    assert raw_token is not None

    session_row = (
        await db_session.execute(
            select(UserSessionORM).where(
                UserSessionORM.token_hash == hash_session_token(raw_token)
            )
        )
    ).scalar_one()
    initial_last_seen = session_row.last_seen_at

    # Within 15 minutes, last_seen_at is not rewritten.
    assert (await anon_client.get("/api/auth/me")).status_code == 200
    await db_session.refresh(session_row)
    assert session_row.last_seen_at == initial_last_seen

    # Older than 15 minutes: extends expires_at but never past absolute_expires_at.
    now = datetime.now(timezone.utc)
    hard_cap = now + timedelta(hours=2)
    session_row.last_seen_at = now - timedelta(minutes=20)
    session_row.expires_at = now + timedelta(hours=1)
    session_row.absolute_expires_at = hard_cap
    await db_session.commit()

    assert (await anon_client.get("/api/auth/me")).status_code == 200
    await db_session.refresh(session_row)
    assert session_row.last_seen_at >= now
    assert session_row.expires_at == hard_cap


@pytest.mark.asyncio
async def test_cli_provision_admin_user_creates_and_updates(
    db_session: AsyncSession,
) -> None:
    email = f"cli-admin-{uuid4().hex[:8]}@klaudsense.test"
    user, workspace, membership, created = await provision_admin_user(
        email=email.upper(),
        password="CliPassword123!",
        full_name="CLI Admin",
        is_superadmin=True,
        role="owner",
        db=db_session,
    )
    assert created is True
    assert user.email == email
    assert user.is_superadmin is True
    assert workspace.id == settings.default_workspace_id
    assert membership.role == "owner"

    updated_user, _, updated_membership, created_again = await provision_admin_user(
        email=email,
        password="NewCliPassword123!",
        full_name="CLI Admin Updated",
        role="admin",
        db=db_session,
    )
    assert created_again is False
    assert updated_user.id == user.id
    assert updated_user.full_name == "CLI Admin Updated"
    assert updated_membership.role == "admin"
