import asyncio
from datetime import datetime, timezone
import hashlib
import hmac
import json
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool

from app.config import settings
from app.models import (
    AgentORM,
    ConversationORM,
    UserORM,
    WhatsAppChannelORM,
    WorkspaceMembershipORM,
    WorkspaceORM,
)
from app.routers import webhooks_waha
from app.schemas import ChatResponse
from app.services.auth_service import hash_password
from app.services.waha_client import WahaClientError, waha_client

STUDIO_HEADERS = {
    "Origin": "http://localhost:5173",
    "X-Requested-With": "XMLHttpRequest",
}


@pytest.fixture(autouse=True)
def _fast_waha_presence(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(settings, "whatsapp_typing_delay_seconds", 0.0)
    monkeypatch.setattr(settings, "whatsapp_seen_to_typing_delay_seconds", 0.0)
    monkeypatch.setattr(settings, "whatsapp_min_typing_duration_seconds", 0.0)

    async def _noop_presence(_session_name: str, _chat_id: str) -> None:
        return None

    monkeypatch.setattr(waha_client, "send_seen", _noop_presence)
    monkeypatch.setattr(waha_client, "start_typing", _noop_presence)
    monkeypatch.setattr(waha_client, "stop_typing", _noop_presence)


def _sign_waha_payload(raw_body: bytes, algorithm: str = "sha512") -> dict[str, str]:
    digestmod = hashlib.sha512 if algorithm == "sha512" else hashlib.sha256
    signature = hmac.new(
        settings.waha_webhook_secret.encode("utf-8"),
        raw_body,
        digestmod,
    ).hexdigest()
    return {
        "Content-Type": "application/json",
        "X-Webhook-Hmac": signature,
        "X-Webhook-Hmac-Algorithm": algorithm,
    }


async def _create_workspace_and_user(
    db: AsyncSession,
    *,
    slug_prefix: str,
    plan_tier: str = "internal",
    password: str = "SecurePass123!",
) -> tuple[WorkspaceORM, UserORM]:
    suffix = uuid4().hex[:8]
    workspace = WorkspaceORM(
        id=f"ws_{slug_prefix}_{suffix}",
        name=f"Workspace {slug_prefix.upper()} {suffix}",
        slug=f"{slug_prefix}-{suffix}",
        plan_tier=plan_tier,
        entitlement_overrides={},
    )
    user = UserORM(
        id=f"usr_{slug_prefix}_{suffix}",
        email=f"{slug_prefix}-{suffix}@klaudsense.test",
        password_hash=hash_password(password),
        full_name=f"User {slug_prefix.upper()}",
        is_active=True,
        is_superadmin=False,
    )
    db.add(workspace)
    db.add(user)
    await db.flush()
    db.add(
        WorkspaceMembershipORM(
            id=f"wm_{slug_prefix}_{suffix}",
            workspace_id=workspace.id,
            user_id=user.id,
            role="owner",
        )
    )
    await db.commit()
    return workspace, user


def _patch_bg_session_factory(monkeypatch: pytest.MonkeyPatch):
    bg_engine = create_async_engine(settings.database_url, poolclass=NullPool)
    bg_factory = async_sessionmaker(
        bind=bg_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    monkeypatch.setattr(webhooks_waha, "AsyncSessionLocal", bg_factory)
    return bg_engine


@pytest.mark.asyncio
async def test_whatsapp_entitlement_and_auth_gating(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    # Unauthenticated -> 401
    unauth = await anon_client.get("/api/channels/whatsapp")
    assert unauth.status_code == 401

    # Starter tier has channels_whatsapp=False -> 403
    _, starter_user = await _create_workspace_and_user(
        db_session, slug_prefix="wa-starter", plan_tier="starter"
    )
    login_starter = await anon_client.post(
        "/api/auth/login",
        json={"email": starter_user.email, "password": "SecurePass123!"},
    )
    assert login_starter.status_code == 200
    forbidden = await anon_client.get("/api/channels/whatsapp")
    assert forbidden.status_code == 403

    # Internal tier has channels_whatsapp=True -> 200 (also tests graceful degradation when WAHA is down)
    async def _unreachable(_session_name: str):
        raise WahaClientError("connection refused")

    monkeypatch.setattr(waha_client, "get_session", _unreachable)

    _, internal_user = await _create_workspace_and_user(
        db_session, slug_prefix="wa-internal", plan_tier="internal"
    )
    login_internal = await anon_client.post(
        "/api/auth/login",
        json={"email": internal_user.email, "password": "SecurePass123!"},
    )
    assert login_internal.status_code == 200
    ok_res = await anon_client.get("/api/channels/whatsapp")
    assert ok_res.status_code == 200
    body = ok_res.json()
    assert body["session_name"] == settings.waha_default_session
    assert body["status"] == "STOPPED"
    assert body["waha_reachable"] is False


@pytest.mark.asyncio
async def test_whatsapp_connect_qr_disconnect_and_bola(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ws_a, user_a = await _create_workspace_and_user(
        db_session, slug_prefix="wa-a", plan_tier="internal"
    )
    ws_b, _ = await _create_workspace_and_user(
        db_session, slug_prefix="wa-b", plan_tier="internal"
    )
    agent_a = AgentORM(
        id=f"agt_wa_a_{uuid4().hex[:8]}",
        workspace_id=ws_a.id,
        name="WA Agent A",
        description="A",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Hello A",
    )
    agent_b = AgentORM(
        id=f"agt_wa_b_{uuid4().hex[:8]}",
        workspace_id=ws_b.id,
        name="WA Agent B",
        description="B",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Hello B",
    )
    db_session.add_all([agent_a, agent_b])
    await db_session.commit()

    login_res = await anon_client.post(
        "/api/auth/login",
        json={"email": user_a.email, "password": "SecurePass123!"},
    )
    assert login_res.status_code == 200

    # BOLA: assigning another workspace's agent returns 404
    bola_patch = await anon_client.patch(
        "/api/channels/whatsapp",
        json={"agent_id": agent_b.id},
        headers=STUDIO_HEADERS,
    )
    assert bola_patch.status_code == 404

    bola_connect = await anon_client.post(
        "/api/channels/whatsapp/connect",
        json={"agent_id": agent_b.id},
        headers=STUDIO_HEADERS,
    )
    assert bola_connect.status_code == 404

    # Connecting without an assigned agent returns 400
    no_agent_connect = await anon_client.post(
        "/api/channels/whatsapp/connect",
        headers=STUDIO_HEADERS,
    )
    assert no_agent_connect.status_code == 400

    started_calls: list[tuple[str, str, str]] = []
    disconnected_calls: list[str] = []

    async def _fake_start(session_name: str, webhook_url: str, webhook_secret: str):
        started_calls.append((session_name, webhook_url, webhook_secret))
        return {"name": session_name, "status": "SCAN_QR_CODE"}

    async def _fake_get_session(session_name: str):
        return {"name": session_name, "status": "SCAN_QR_CODE"}

    async def _fake_get_qr(_session_name: str):
        return ("image/png", "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB")

    async def _fake_logout_stop(session_name: str):
        disconnected_calls.append(session_name)

    monkeypatch.setattr(waha_client, "start_session", _fake_start)
    monkeypatch.setattr(waha_client, "get_session", _fake_get_session)
    monkeypatch.setattr(waha_client, "get_qr_base64", _fake_get_qr)
    monkeypatch.setattr(waha_client, "logout_and_stop_session", _fake_logout_stop)

    assign_res = await anon_client.patch(
        "/api/channels/whatsapp",
        json={"agent_id": agent_a.id},
        headers=STUDIO_HEADERS,
    )
    assert assign_res.status_code == 200
    assert assign_res.json()["agent_id"] == agent_a.id
    assert assign_res.json()["agent_name"] == "WA Agent A"

    connect_res = await anon_client.post(
        "/api/channels/whatsapp/connect",
        headers=STUDIO_HEADERS,
    )
    assert connect_res.status_code == 200
    assert connect_res.json()["is_enabled"] is True
    assert connect_res.json()["status"] == "SCAN_QR_CODE"
    assert len(started_calls) == 1
    assert started_calls[0] == (
        settings.waha_default_session,
        settings.waha_webhook_url,
        settings.waha_webhook_secret,
    )

    qr_res = await anon_client.get("/api/channels/whatsapp/qr")
    assert qr_res.status_code == 200
    assert qr_res.json() == {
        "status": "SCAN_QR_CODE",
        "mimetype": "image/png",
        "data": "iVBORw0KGgoAAAANSUhEUgAAAAEAAAAB",
    }

    disc_res = await anon_client.post(
        "/api/channels/whatsapp/disconnect",
        headers=STUDIO_HEADERS,
    )
    assert disc_res.status_code == 200
    assert disc_res.json()["status"] == "STOPPED"
    assert disc_res.json()["is_enabled"] is False
    assert disc_res.json()["phone_number"] is None
    assert disconnected_calls == [settings.waha_default_session]


@pytest.mark.asyncio
async def test_waha_webhook_hmac_validation(anon_client: httpx.AsyncClient) -> None:
    raw_body = json.dumps({"event": "session.status", "session": "default", "payload": {}}).encode(
        "utf-8"
    )

    missing = await anon_client.post(
        "/api/webhooks/waha",
        content=raw_body,
        headers={"Content-Type": "application/json"},
    )
    assert missing.status_code == 401

    invalid = await anon_client.post(
        "/api/webhooks/waha",
        content=raw_body,
        headers={
            "Content-Type": "application/json",
            "X-Webhook-Hmac": "deadbeef",
            "X-Webhook-Hmac-Algorithm": "sha512",
        },
    )
    assert invalid.status_code == 403

    valid = await anon_client.post(
        "/api/webhooks/waha",
        content=raw_body,
        headers=_sign_waha_payload(raw_body, "sha512"),
    )
    assert valid.status_code == 200


@pytest.mark.asyncio
async def test_waha_webhook_filters_dedup_media_fallback_and_happy_path(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ws, user = await _create_workspace_and_user(
        db_session, slug_prefix="wa-hook", plan_tier="internal"
    )
    agent = AgentORM(
        id=f"agt_wa_h_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="WA Webhook Agent",
        description="Handler",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Reply briefly.",
    )
    session_name = f"wa_sess_{uuid4().hex[:8]}"
    channel = WhatsAppChannelORM(
        id=f"wa_{uuid4().hex[:10]}",
        workspace_id=ws.id,
        session_name=session_name,
        agent_id=agent.id,
        is_enabled=True,
        status="WORKING",
    )
    db_session.add_all([agent, channel])
    await db_session.commit()

    bg_engine = _patch_bg_session_factory(monkeypatch)
    sent_messages: list[tuple[str, str, str]] = []
    chat_calls: list[dict] = []

    async def _fake_send_text(sess: str, chat_id: str, text: str):
        sent_messages.append((sess, chat_id, text))
        return {"id": "sent_1"}

    async def _fake_completion(**kwargs):
        chat_calls.append(kwargs)
        return "Halo dari Kaio WhatsApp!", "bedrock/global.amazon.nova-2-lite-v1:0"

    async def _fake_retrieve(**_kwargs):
        return []

    monkeypatch.setattr(waha_client, "send_text", _fake_send_text)
    monkeypatch.setattr("app.services.chat_service.generate_chat_completion", _fake_completion)
    monkeypatch.setattr("app.services.chat_service.retrieve_chunks", _fake_retrieve)

    try:
        # Filtered events: fromMe, group chat, status broadcast
        ignored_payloads = [
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_me_{uuid4().hex[:6]}",
                    "fromMe": True,
                    "from": "62811111111@c.us",
                    "body": "self message",
                },
            },
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_grp_{uuid4().hex[:6]}",
                    "fromMe": False,
                    "from": "120363000000000@g.us",
                    "body": "group message",
                },
            },
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_bc_{uuid4().hex[:6]}",
                    "fromMe": False,
                    "from": "status@broadcast",
                    "body": "status update",
                },
            },
        ]
        for item in ignored_payloads:
            raw = json.dumps(item).encode("utf-8")
            res = await anon_client.post(
                "/api/webhooks/waha",
                content=raw,
                headers=_sign_waha_payload(raw),
            )
            assert res.status_code == 200
            assert res.json()["status"] == "ignored"

        assert chat_calls == []
        assert sent_messages == []

        # Media-only fallback: sends static reply without invoking LLM/chat
        media_id = f"msg_media_{uuid4().hex[:8]}"
        media_body = json.dumps(
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": media_id,
                    "fromMe": False,
                    "from": "62822222222@c.us",
                    "body": "",
                    "hasMedia": True,
                },
            }
        ).encode("utf-8")
        media_res = await anon_client.post(
            "/api/webhooks/waha",
            content=media_body,
            headers=_sign_waha_payload(media_body),
        )
        assert media_res.status_code == 200
        assert media_res.json()["status"] == "accepted"
        assert chat_calls == []
        assert sent_messages == [
            (
                session_name,
                "62822222222@c.us",
                settings.whatsapp_unsupported_media_reply,
            )
        ]

        # Happy path + deduplication
        sent_messages.clear()
        chat_calls.clear()
        ext_id = f"msg_txt_{uuid4().hex[:8]}"
        customer_chat = "62833333333@c.us"
        text_body = json.dumps(
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": ext_id,
                    "fromMe": False,
                    "from": customer_chat,
                    "body": "Halo, mau tanya tentang AI chatbot",
                    "hasMedia": False,
                },
            }
        ).encode("utf-8")

        first_res = await anon_client.post(
            "/api/webhooks/waha",
            content=text_body,
            headers=_sign_waha_payload(text_body),
        )
        assert first_res.status_code == 200
        assert first_res.json()["status"] == "accepted"

        second_res = await anon_client.post(
            "/api/webhooks/waha",
            content=text_body,
            headers=_sign_waha_payload(text_body),
        )
        assert second_res.status_code == 200
        assert second_res.json()["status"] == "duplicate"

        assert len(chat_calls) == 1
        assert sent_messages == [
            (session_name, customer_chat, "Halo dari Kaio WhatsApp!")
        ]

        conv = (
            await db_session.execute(
                select(ConversationORM).where(
                    ConversationORM.workspace_id == ws.id,
                    ConversationORM.session_id == f"wa:{customer_chat}",
                )
            )
        ).scalar_one()
        assert conv.channel == "whatsapp"
        assert conv.agent_id == agent.id

        # Verify conversation appears in GET /api/conversations with channel="whatsapp"
        login_res = await anon_client.post(
            "/api/auth/login",
            json={"email": user.email, "password": "SecurePass123!"},
        )
        assert login_res.status_code == 200
        convs_res = await anon_client.get("/api/conversations")
        assert convs_res.status_code == 200
        matching = [c for c in convs_res.json() if c["session_id"] == f"wa:{customer_chat}"]
        assert len(matching) == 1
        assert matching[0]["channel"] == "whatsapp"
        assert matching[0]["message_count"] == 2
    finally:
        await bg_engine.dispose()


@pytest.mark.asyncio
async def test_waha_media_fallback_does_not_call_execute_agent_chat(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ws, _ = await _create_workspace_and_user(
        db_session, slug_prefix="wa-mf", plan_tier="internal"
    )
    agent = AgentORM(
        id=f"agt_wa_mf_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="WA Media Fallback Agent",
        description="Handler",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Reply briefly.",
    )
    session_name = f"wa_mf_{uuid4().hex[:8]}"
    channel = WhatsAppChannelORM(
        id=f"wa_{uuid4().hex[:10]}",
        workspace_id=ws.id,
        session_name=session_name,
        agent_id=agent.id,
        is_enabled=True,
        status="WORKING",
    )
    db_session.add_all([agent, channel])
    await db_session.commit()

    bg_engine = _patch_bg_session_factory(monkeypatch)
    execute_called = False
    sent_messages: list[tuple[str, str, str]] = []

    async def _fail_if_called(**_kwargs):
        nonlocal execute_called
        execute_called = True
        return ChatResponse(
            session_id="wa:test",
            reply="should not happen",
            sources_used=[],
            model_used="mock",
            latency_ms=1,
            created_at=datetime.now(timezone.utc),
        )

    async def _fake_send_text(sess: str, chat_id: str, text: str):
        sent_messages.append((sess, chat_id, text))
        return {"id": "sent_media"}

    monkeypatch.setattr(webhooks_waha, "execute_agent_chat", _fail_if_called)
    monkeypatch.setattr(waha_client, "send_text", _fake_send_text)

    try:
        raw = json.dumps(
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_img_{uuid4().hex[:8]}",
                    "fromMe": False,
                    "from": "62844444444@c.us",
                    "body": "   ",
                    "hasMedia": True,
                },
            }
        ).encode("utf-8")
        res = await anon_client.post(
            "/api/webhooks/waha",
            content=raw,
            headers=_sign_waha_payload(raw),
        )
        assert res.status_code == 200
        assert res.json()["status"] == "accepted"
        assert execute_called is False
        assert sent_messages == [
            (
                session_name,
                "62844444444@c.us",
                settings.whatsapp_unsupported_media_reply,
            )
        ]
    finally:
        await bg_engine.dispose()


@pytest.mark.asyncio
async def test_waha_presence_sequence_order_on_happy_path(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ws, _ = await _create_workspace_and_user(
        db_session, slug_prefix="wa-seq", plan_tier="internal"
    )
    agent = AgentORM(
        id=f"agt_wa_seq_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="WA Presence Agent",
        description="Handler",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Reply briefly.",
    )
    session_name = f"wa_seq_{uuid4().hex[:8]}"
    channel = WhatsAppChannelORM(
        id=f"wa_{uuid4().hex[:10]}",
        workspace_id=ws.id,
        session_name=session_name,
        agent_id=agent.id,
        is_enabled=True,
        status="WORKING",
    )
    db_session.add_all([agent, channel])
    await db_session.commit()

    bg_engine = _patch_bg_session_factory(monkeypatch)
    events: list[str] = []

    async def _fake_seen(sess: str, chat_id: str) -> None:
        events.append(f"send_seen:{sess}:{chat_id}")

    async def _fake_start_typing(sess: str, chat_id: str) -> None:
        events.append(f"start_typing:{sess}:{chat_id}")

    async def _fake_stop_typing(sess: str, chat_id: str) -> None:
        events.append(f"stop_typing:{sess}:{chat_id}")

    async def _fake_send_text(sess: str, chat_id: str, text: str):
        events.append(f"send_text:{sess}:{chat_id}:{text}")
        return {"id": "sent_seq"}

    async def _fake_execute(**_kwargs):
        await asyncio.sleep(0)
        return ChatResponse(
            session_id="wa:seq",
            reply="Halo urutan benar!",
            sources_used=[],
            model_used="mock",
            latency_ms=10,
            created_at=datetime.now(timezone.utc),
        )

    monkeypatch.setattr(waha_client, "send_seen", _fake_seen)
    monkeypatch.setattr(waha_client, "start_typing", _fake_start_typing)
    monkeypatch.setattr(waha_client, "stop_typing", _fake_stop_typing)
    monkeypatch.setattr(waha_client, "send_text", _fake_send_text)
    monkeypatch.setattr(webhooks_waha, "execute_agent_chat", _fake_execute)

    try:
        customer_chat = "62855555555@c.us"
        raw = json.dumps(
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_seq_{uuid4().hex[:8]}",
                    "fromMe": False,
                    "from": customer_chat,
                    "body": "Tes urutan typing",
                    "hasMedia": False,
                },
            }
        ).encode("utf-8")
        res = await anon_client.post(
            "/api/webhooks/waha",
            content=raw,
            headers=_sign_waha_payload(raw),
        )
        assert res.status_code == 200
        assert res.json()["status"] == "accepted"
        assert events == [
            f"send_seen:{session_name}:{customer_chat}",
            f"start_typing:{session_name}:{customer_chat}",
            f"stop_typing:{session_name}:{customer_chat}",
            f"send_text:{session_name}:{customer_chat}:Halo urutan benar!",
        ]
    finally:
        await bg_engine.dispose()


@pytest.mark.asyncio
async def test_waha_presence_failures_still_send_reply(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ws, _ = await _create_workspace_and_user(
        db_session, slug_prefix="wa-perr", plan_tier="internal"
    )
    agent = AgentORM(
        id=f"agt_wa_perr_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="WA Presence Error Agent",
        description="Handler",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Reply briefly.",
    )
    session_name = f"wa_perr_{uuid4().hex[:8]}"
    channel = WhatsAppChannelORM(
        id=f"wa_{uuid4().hex[:10]}",
        workspace_id=ws.id,
        session_name=session_name,
        agent_id=agent.id,
        is_enabled=True,
        status="WORKING",
    )
    db_session.add_all([agent, channel])
    await db_session.commit()

    bg_engine = _patch_bg_session_factory(monkeypatch)
    stop_called = False
    sent_messages: list[tuple[str, str, str]] = []

    async def _fail_presence(_sess: str, _chat_id: str) -> None:
        raise WahaClientError("presence unavailable", status_code=503)

    async def _track_stop(_sess: str, _chat_id: str) -> None:
        nonlocal stop_called
        stop_called = True

    async def _fake_send_text(sess: str, chat_id: str, text: str):
        sent_messages.append((sess, chat_id, text))
        return {"id": "sent_ok"}

    async def _fake_execute(**_kwargs):
        return ChatResponse(
            session_id="wa:perr",
            reply="Tetap terkirim!",
            sources_used=[],
            model_used="mock",
            latency_ms=5,
            created_at=datetime.now(timezone.utc),
        )

    monkeypatch.setattr(waha_client, "send_seen", _fail_presence)
    monkeypatch.setattr(waha_client, "start_typing", _fail_presence)
    monkeypatch.setattr(waha_client, "stop_typing", _track_stop)
    monkeypatch.setattr(waha_client, "send_text", _fake_send_text)
    monkeypatch.setattr(webhooks_waha, "execute_agent_chat", _fake_execute)

    try:
        customer_chat = "62866666666@c.us"
        raw = json.dumps(
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_perr_{uuid4().hex[:8]}",
                    "fromMe": False,
                    "from": customer_chat,
                    "body": "Halo meski presence gagal",
                    "hasMedia": False,
                },
            }
        ).encode("utf-8")
        res = await anon_client.post(
            "/api/webhooks/waha",
            content=raw,
            headers=_sign_waha_payload(raw),
        )
        assert res.status_code == 200
        assert res.json()["status"] == "accepted"
        assert stop_called is False
        assert sent_messages == [(session_name, customer_chat, "Tetap terkirim!")]
    finally:
        await bg_engine.dispose()


@pytest.mark.asyncio
async def test_waha_chat_failure_stops_typing_and_sends_error_fallback(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ws, _ = await _create_workspace_and_user(
        db_session, slug_prefix="wa-cerr", plan_tier="internal"
    )
    agent = AgentORM(
        id=f"agt_wa_cerr_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="WA Chat Error Agent",
        description="Handler",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Reply briefly.",
    )
    session_name = f"wa_cerr_{uuid4().hex[:8]}"
    channel = WhatsAppChannelORM(
        id=f"wa_{uuid4().hex[:10]}",
        workspace_id=ws.id,
        session_name=session_name,
        agent_id=agent.id,
        is_enabled=True,
        status="WORKING",
    )
    db_session.add_all([agent, channel])
    await db_session.commit()

    bg_engine = _patch_bg_session_factory(monkeypatch)
    typing_started_event = asyncio.Event()
    events: list[str] = []
    sent_texts: list[str] = []

    async def _fake_seen(_sess: str, _chat_id: str) -> None:
        events.append("send_seen")

    async def _fake_start_typing(_sess: str, _chat_id: str) -> None:
        events.append("start_typing")
        typing_started_event.set()

    async def _fake_stop_typing(_sess: str, _chat_id: str) -> None:
        events.append("stop_typing")

    async def _fake_send_text(_sess: str, _chat_id: str, text: str):
        events.append("send_text")
        sent_texts.append(text)
        return {"id": "fallback_sent"}

    async def _failing_execute(**_kwargs):
        await typing_started_event.wait()
        raise RuntimeError("Bedrock temporarily failed")

    monkeypatch.setattr(waha_client, "send_seen", _fake_seen)
    monkeypatch.setattr(waha_client, "start_typing", _fake_start_typing)
    monkeypatch.setattr(waha_client, "stop_typing", _fake_stop_typing)
    monkeypatch.setattr(waha_client, "send_text", _fake_send_text)
    monkeypatch.setattr(webhooks_waha, "execute_agent_chat", _failing_execute)

    try:
        raw = json.dumps(
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_cerr_{uuid4().hex[:8]}",
                    "fromMe": False,
                    "from": "62877777777@c.us",
                    "body": "Pemicu error LLM",
                    "hasMedia": False,
                },
            }
        ).encode("utf-8")
        res = await anon_client.post(
            "/api/webhooks/waha",
            content=raw,
            headers=_sign_waha_payload(raw),
        )
        assert res.status_code == 200
        assert res.json()["status"] == "accepted"
        assert events == ["send_seen", "start_typing", "stop_typing", "send_text"]
        assert sent_texts == [settings.whatsapp_error_fallback_reply]
    finally:
        await bg_engine.dispose()
