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
    MessageORM,
    UserORM,
    WhatsAppChannelORM,
    WidgetLeadORM,
    WorkspaceMembershipORM,
    WorkspaceORM,
)
from app.routers import webhooks_waha
from app.routers.webhooks_waha import (
    _extract_sender_contact,
    format_markdown_for_whatsapp,
)
from app.schemas import AgentBehaviorFlags
from app.services.auth_service import hash_password
from app.services.chat_service import (
    _sanitize_visitor_name,
    execute_agent_chat,
    extract_lead_payload,
    extract_visitor_payload,
)
from app.services.waha_client import waha_client


def _sign_waha_payload(raw_body: bytes) -> dict[str, str]:
    signature = hmac.new(
        settings.waha_webhook_secret.encode("utf-8"),
        raw_body,
        hashlib.sha512,
    ).hexdigest()
    return {
        "Content-Type": "application/json",
        "X-Webhook-Hmac": signature,
        "X-Webhook-Hmac-Algorithm": "sha512",
    }


async def _create_workspace_and_user(
    db: AsyncSession,
    *,
    slug_prefix: str,
) -> tuple[WorkspaceORM, UserORM]:
    suffix = uuid4().hex[:8]
    workspace = WorkspaceORM(
        id=f"ws_{slug_prefix}_{suffix}",
        name=f"Workspace {slug_prefix.upper()} {suffix}",
        slug=f"{slug_prefix}-{suffix}",
        plan_tier="internal",
        entitlement_overrides={},
    )
    user = UserORM(
        id=f"usr_{slug_prefix}_{suffix}",
        email=f"{slug_prefix}-{suffix}@klaudsense.test",
        password_hash=hash_password("SecurePass123!"),
        full_name="Lead Tester",
        is_active=True,
        is_superadmin=False,
    )
    db.add_all([workspace, user])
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


def test_agent_behavior_flags_normalizes_escalation_url() -> None:
    empty = AgentBehaviorFlags(auto_capture_leads=True, escalation_contact_url="   ")
    assert empty.escalation_contact_url is None

    trimmed = AgentBehaviorFlags(
        auto_capture_leads=True,
        escalation_contact_url="  https://klaudsense.co.id/#contact  ",
    )
    assert trimmed.escalation_contact_url == "https://klaudsense.co.id/#contact"

    with pytest.raises(ValueError):
        AgentBehaviorFlags(escalation_contact_url="x" * 501)


def test_extract_lead_payload_variants() -> None:
    raw = (
        "Baik, saya jadwalkan follow-up dengan tim kami.\n\n"
        "```xml\n"
        '<kaio_lead>{"name":"Atta","contact_info":"","company":"PT Maju","notes":"Demo AI chatbot Kamis 14:00"}</kaio_lead>\n'
        "```"
    )
    cleaned, payload = extract_lead_payload(raw)
    assert "<kaio_lead>" not in cleaned
    assert "```" not in cleaned
    assert cleaned == "Baik, saya jadwalkan follow-up dengan tim kami."
    assert payload == {
        "name": "Atta",
        "contact_info": "",
        "company": "PT Maju",
        "notes": "Demo AI chatbot Kamis 14:00",
    }

    malformed = 'Halo!\n<KAIO_LEAD>{not valid json}</KAIO_LEAD>'
    cleaned_bad, payload_bad = extract_lead_payload(malformed)
    assert cleaned_bad == "Halo!"
    assert payload_bad is None
    assert "kaio_lead" not in cleaned_bad.lower()

    unclosed = 'Terima kasih!\n<kaio_lead>{"name":"Budi"'
    cleaned_unclosed, payload_unclosed = extract_lead_payload(unclosed)
    assert cleaned_unclosed == "Terima kasih!"
    assert payload_unclosed is None

    only_tag = '<kaio_lead>{"name":"Sari","notes":"Mau demo"}</kaio_lead>'
    cleaned_only, payload_only = extract_lead_payload(only_tag)
    assert cleaned_only != ""
    assert "<kaio_lead>" not in cleaned_only
    assert payload_only == {"name": "Sari", "notes": "Mau demo"}


def test_format_markdown_for_whatsapp() -> None:
    sample = (
        "### Ringkasan Layanan\n"
        "## **Langkah Berikutnya**\n"
        "Ini adalah **solusi utama** dan ~~harga lama~~.\n"
        "Hubungi [Contact](https://klaudsense.co.id/#contact) atau [https://klaudsense.co.id](https://klaudsense.co.id).\n"
        "Kunjungi **klaudsense.co.id/#contact** atau email **info@klaudsense.co.id*.\n"
        "- Integrasi WhatsApp\n"
        "- Sinkronisasi CRM"
    )
    result = format_markdown_for_whatsapp(sample)
    assert result == (
        "*Ringkasan Layanan*\n"
        "*Langkah Berikutnya*\n"
        "Ini adalah *solusi utama* dan ~harga lama~.\n"
        "Hubungi Contact (https://klaudsense.co.id/#contact) atau https://klaudsense.co.id.\n"
        "Kunjungi klaudsense.co.id/#contact atau email info@klaudsense.co.id.\n"
        "- Integrasi WhatsApp\n"
        "- Sinkronisasi CRM"
    )


@pytest.mark.asyncio
async def test_auto_lead_capture_whatsapp_upsert_and_guards(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ws, user = await _create_workspace_and_user(db_session, slug_prefix="lead-wa")
    agent = AgentORM(
        id=f"agt_lead_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="Lead Capture Agent",
        description="Sales advisor",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="You are a helpful sales advisor.",
        behaviors={
            "allow_resolve_conversations": False,
            "strict_rag_grounding": True,
            "allow_silent_replies": False,
            "auto_capture_leads": True,
            "escalation_contact_url": "https://klaudsense.co.id/#contact",
        },
    )
    session_name = f"wa_lead_{uuid4().hex[:8]}"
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

    monkeypatch.setattr(settings, "whatsapp_typing_delay_seconds", 0.0)
    monkeypatch.setattr(settings, "whatsapp_seen_to_typing_delay_seconds", 0.0)
    monkeypatch.setattr(settings, "whatsapp_min_typing_duration_seconds", 0.0)

    bg_engine = create_async_engine(settings.database_url, poolclass=NullPool)
    bg_factory = async_sessionmaker(
        bind=bg_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    monkeypatch.setattr(webhooks_waha, "AsyncSessionLocal", bg_factory)

    async def _noop_presence(_sess: str, _chat_id: str) -> None:
        return None

    sent_messages: list[tuple[str, str, str]] = []

    async def _fake_send_text(sess: str, chat_id: str, text: str):
        sent_messages.append((sess, chat_id, text))
        return {"id": f"sent_{len(sent_messages)}"}

    captured_prompts: list[str] = []
    replies = [
        (
            "Baik **Atta**, silakan hubungi **klaudsense.co.id/#contact** atau email **info@klaudsense.co.id*.\n"
            '<kaio_lead>{"name":"Atta","contact_info":"","company":"","notes":"Tertarik demo chatbot"}</kaio_lead>'
        ),
        (
            "Noted, jadwal Kamis 14:00 online sudah saya catat.\n"
            '<kaio_lead>{"name":"","contact_info":"","company":"PT Nusantara","notes":"Demo chatbot Kamis 14:00 online"}</kaio_lead>'
        ),
    ]

    async def _fake_completion(**kwargs):
        captured_prompts.append(kwargs["system_prompt"])
        return replies.pop(0), "bedrock/global.amazon.nova-2-lite-v1:0"

    async def _fake_retrieve(**_kwargs):
        return []

    monkeypatch.setattr(waha_client, "send_seen", _noop_presence)
    monkeypatch.setattr(waha_client, "start_typing", _noop_presence)
    monkeypatch.setattr(waha_client, "stop_typing", _noop_presence)
    monkeypatch.setattr(waha_client, "send_text", _fake_send_text)
    monkeypatch.setattr("app.services.chat_service.generate_chat_completion", _fake_completion)
    monkeypatch.setattr("app.services.chat_service.retrieve_chunks", _fake_retrieve)

    customer_chat = "6281234567890@c.us"
    expected_session_id = f"wa:{customer_chat}"

    try:
        turn1 = json.dumps(
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_l1_{uuid4().hex[:8]}",
                    "fromMe": False,
                    "from": customer_chat,
                    "body": "Saya Atta, mau jadwalkan demo chatbot",
                    "hasMedia": False,
                    "_data": {"Info": {"PushName": "Atta GOWS"}},
                },
            }
        ).encode("utf-8")
        res1 = await anon_client.post(
            "/api/webhooks/waha",
            content=turn1,
            headers=_sign_waha_payload(turn1),
        )
        assert res1.status_code == 200
        assert res1.json()["status"] == "accepted"

        # Prompt includes lead capture section, escalation URL, and known WhatsApp sender info
        assert "## Lead Capture & Escalation" in captured_prompts[0]
        assert "https://klaudsense.co.id/#contact" in captured_prompts[0]
        assert "+6281234567890" in captured_prompts[0]
        assert "Atta GOWS" in captured_prompts[0]

        # Outbound WA message has <kaio_lead> stripped and markdown formatted cleanly
        assert "<kaio_lead>" not in sent_messages[0][2]
        assert "*Atta*" in sent_messages[0][2]
        assert "klaudsense.co.id/#contact" in sent_messages[0][2]
        assert "**klaudsense.co.id/#contact**" not in sent_messages[0][2]
        assert "info@klaudsense.co.id" in sent_messages[0][2]
        assert "**info@klaudsense.co.id*" not in sent_messages[0][2]

        # Turn 2 updates existing lead row instead of duplicating
        turn2 = json.dumps(
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_l2_{uuid4().hex[:8]}",
                    "fromMe": False,
                    "from": customer_chat,
                    "body": "Dari PT Nusantara, Kamis jam 14:00 online",
                    "hasMedia": False,
                    "notifyName": "Atta GOWS",
                },
            }
        ).encode("utf-8")
        res2 = await anon_client.post(
            "/api/webhooks/waha",
            content=turn2,
            headers=_sign_waha_payload(turn2),
        )
        assert res2.status_code == 200
        assert res2.json()["status"] == "accepted"

        leads = list(
            (
                await db_session.execute(
                    select(WidgetLeadORM).where(WidgetLeadORM.agent_id == agent.id)
                )
            )
            .scalars()
            .all()
        )
        assert len(leads) == 1
        assert leads[0].session_id == expected_session_id
        assert leads[0].name == "Atta"
        assert leads[0].contact_info == "+6281234567890"
        assert leads[0].company == "PT Nusantara"
        assert leads[0].notes == "Demo chatbot Kamis 14:00 online"

        # Stored assistant messages do not contain <kaio_lead>
        conv = (
            await db_session.execute(
                select(ConversationORM).where(
                    ConversationORM.agent_id == agent.id,
                    ConversationORM.session_id == expected_session_id,
                )
            )
        ).scalar_one()
        assistant_msgs = list(
            (
                await db_session.execute(
                    select(MessageORM).where(
                        MessageORM.conversation_id == conv.id,
                        MessageORM.role == "assistant",
                    )
                )
            )
            .scalars()
            .all()
        )
        assert len(assistant_msgs) == 2
        for msg in assistant_msgs:
            assert "<kaio_lead>" not in msg.content

        # API endpoints expose lead and Conversations LEAD badge field
        login_res = await anon_client.post(
            "/api/auth/login",
            json={"email": user.email, "password": "SecurePass123!"},
        )
        assert login_res.status_code == 200

        leads_res = await anon_client.get(f"/api/agents/{agent.id}/leads")
        assert leads_res.status_code == 200
        assert len(leads_res.json()) == 1
        assert leads_res.json()[0]["name"] == "Atta"
        assert leads_res.json()[0]["session_id"] == expected_session_id

        convs_res = await anon_client.get("/api/conversations")
        assert convs_res.status_code == 200
        matched = [c for c in convs_res.json() if c["session_id"] == expected_session_id]
        assert len(matched) == 1
        assert matched[0]["lead_name"] == "Atta"
    finally:
        await bg_engine.dispose()


@pytest.mark.asyncio
async def test_lead_tag_stripped_without_saving_when_disabled_or_sandbox(
    db_session: AsyncSession,
) -> None:
    ws, _ = await _create_workspace_and_user(db_session, slug_prefix="lead-off")
    disabled_agent = AgentORM(
        id=f"agt_loff_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="No Lead Capture Agent",
        description="Disabled",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Help users.",
        behaviors={
            "allow_resolve_conversations": False,
            "strict_rag_grounding": True,
            "allow_silent_replies": False,
            "auto_capture_leads": False,
        },
    )
    enabled_agent = AgentORM(
        id=f"agt_lsb_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="Sandbox Lead Agent",
        description="Enabled",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Help users.",
        behaviors={
            "allow_resolve_conversations": False,
            "strict_rag_grounding": True,
            "allow_silent_replies": False,
            "auto_capture_leads": True,
        },
    )
    db_session.add_all([disabled_agent, enabled_agent])
    await db_session.commit()

    async def _fake_retrieve(**_kwargs):
        return []

    async def _fake_completion(**_kwargs):
        return (
            'Oke dicatat!\n<kaio_lead>{"name":"Ghost","contact_info":"08111","notes":"Should not save"}</kaio_lead>',
            "bedrock/global.amazon.nova-2-lite-v1:0",
        )

    disabled_resp = await execute_agent_chat(
        db=db_session,
        agent=disabled_agent,
        session_id="web_disabled_1",
        message="Mau demo",
        is_sandbox=False,
        channel="web_widget",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )
    assert disabled_resp.reply == "Oke dicatat!"

    sandbox_resp = await execute_agent_chat(
        db=db_session,
        agent=enabled_agent,
        session_id="sandbox_1",
        message="Mau demo",
        is_sandbox=True,
        channel="sandbox",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )
    assert sandbox_resp.reply == "Oke dicatat!"

    saved_leads = list(
        (
            await db_session.execute(
                select(WidgetLeadORM).where(
                    WidgetLeadORM.agent_id.in_([disabled_agent.id, enabled_agent.id])
                )
            )
        )
        .scalars()
        .all()
    )
    assert saved_leads == []


def test_extract_sender_contact_resolves_gows_sender_alt_and_ignores_lid() -> None:
    lid_chat = "10293847561029@lid"
    payload_with_alt = {
        "from": lid_chat,
        "_data": {"Info": {"SenderAlt": "6281234567890:4@s.whatsapp.net"}},
    }
    assert _extract_sender_contact(lid_chat, payload_with_alt) == "+6281234567890"

    payload_lid_only = {"from": lid_chat, "_data": {"Info": {"Sender": lid_chat}}}
    assert _extract_sender_contact(lid_chat, payload_lid_only) is None


@pytest.mark.asyncio
async def test_waha_lid_lookup_fallback_and_placeholder_filtering(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    ws, _ = await _create_workspace_and_user(db_session, slug_prefix="lead-lid")
    agent = AgentORM(
        id=f"agt_lid_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="LID Lead Agent",
        description="Sales",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Help visitors.",
        behaviors={
            "allow_resolve_conversations": False,
            "strict_rag_grounding": True,
            "allow_silent_replies": False,
            "auto_capture_leads": True,
        },
    )
    session_name = f"wa_lid_{uuid4().hex[:8]}"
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

    monkeypatch.setattr(settings, "whatsapp_typing_delay_seconds", 0.0)
    monkeypatch.setattr(settings, "whatsapp_seen_to_typing_delay_seconds", 0.0)
    monkeypatch.setattr(settings, "whatsapp_min_typing_duration_seconds", 0.0)

    bg_engine = create_async_engine(settings.database_url, poolclass=NullPool)
    bg_factory = async_sessionmaker(
        bind=bg_engine,
        class_=AsyncSession,
        expire_on_commit=False,
    )
    monkeypatch.setattr(webhooks_waha, "AsyncSessionLocal", bg_factory)

    lid_chat = "998877665544@lid"
    lookup_calls: list[tuple[str, str]] = []

    async def _fake_resolve_lid(sess: str, lid: str) -> str | None:
        lookup_calls.append((sess, lid))
        return "+6289988776655"

    async def _noop_presence(_sess: str, _chat_id: str) -> None:
        return None

    async def _fake_send_text(_sess: str, _chat_id: str, _text: str):
        return {"id": "sent_lid"}

    async def _fake_retrieve(**_kwargs):
        return []

    captured_prompts: list[str] = []

    async def _fake_completion(**kwargs):
        captured_prompts.append(kwargs["system_prompt"])
        return (
            "Siap Mas Abim, permintaan meeting online sudah kami catat.\n"
            '<kaio_lead>{"name":"Mas Abim","contact_info":"belum diberikan","company":"belum diketahui","notes":"Mau meet online"}</kaio_lead>',
            "bedrock/global.amazon.nova-2-lite-v1:0",
        )

    monkeypatch.setattr(waha_client, "resolve_lid_to_phone", _fake_resolve_lid)
    monkeypatch.setattr(waha_client, "send_seen", _noop_presence)
    monkeypatch.setattr(waha_client, "start_typing", _noop_presence)
    monkeypatch.setattr(waha_client, "stop_typing", _noop_presence)
    monkeypatch.setattr(waha_client, "send_text", _fake_send_text)
    monkeypatch.setattr("app.services.chat_service.retrieve_chunks", _fake_retrieve)
    monkeypatch.setattr("app.services.chat_service.generate_chat_completion", _fake_completion)

    try:
        raw = json.dumps(
            {
                "event": "message",
                "session": session_name,
                "payload": {
                    "id": f"msg_lid_{uuid4().hex[:8]}",
                    "fromMe": False,
                    "from": lid_chat,
                    "body": "Saya Mas Abim, mau meet online",
                    "hasMedia": False,
                    "_data": {"Info": {"PushName": "Abim"}},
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

        assert lookup_calls == [(session_name, lid_chat)]
        assert "+6289988776655" in captured_prompts[0]
        assert "belum diketahui" in captured_prompts[0]

        lead = (
            await db_session.execute(
                select(WidgetLeadORM).where(
                    WidgetLeadORM.agent_id == agent.id,
                    WidgetLeadORM.session_id == f"wa:{lid_chat}",
                )
            )
        ).scalar_one()
        assert lead.name == "Mas Abim"
        assert lead.contact_info == "+6289988776655"
        assert lead.company is None
        assert lead.notes == "Mau meet online"
    finally:
        await bg_engine.dispose()


@pytest.mark.asyncio
async def test_delete_agent_lead_same_workspace_and_bola(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    ws_a, user_a = await _create_workspace_and_user(db_session, slug_prefix="dlead-a")
    ws_b, _ = await _create_workspace_and_user(db_session, slug_prefix="dlead-b")

    agent_a = AgentORM(
        id=f"agt_dla_{uuid4().hex[:8]}",
        workspace_id=ws_a.id,
        name="Lead Delete Agent A",
        description="A",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Help.",
    )
    agent_b = AgentORM(
        id=f"agt_dlb_{uuid4().hex[:8]}",
        workspace_id=ws_b.id,
        name="Lead Delete Agent B",
        description="B",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Help.",
    )
    lead_a = WidgetLeadORM(
        id=f"lead_a_{uuid4().hex[:8]}",
        agent_id=agent_a.id,
        session_id="wa:628111@c.us",
        name="Lead A",
        contact_info="+628111",
    )
    lead_b = WidgetLeadORM(
        id=f"lead_b_{uuid4().hex[:8]}",
        agent_id=agent_b.id,
        session_id="wa:628222@c.us",
        name="Lead B",
        contact_info="+628222",
    )
    db_session.add_all([agent_a, agent_b, lead_a, lead_b])
    await db_session.commit()

    login_res = await anon_client.post(
        "/api/auth/login",
        json={"email": user_a.email, "password": "SecurePass123!"},
    )
    assert login_res.status_code == 200

    studio_headers = {
        "Origin": "http://localhost:5173",
        "X-Requested-With": "XMLHttpRequest",
    }

    # Cross-workspace and mismatched/non-existent IDs return 404
    assert (
        await anon_client.delete(
            f"/api/agents/{agent_b.id}/leads/{lead_b.id}", headers=studio_headers
        )
    ).status_code == 404
    assert (
        await anon_client.delete(
            f"/api/agents/{agent_a.id}/leads/{lead_b.id}", headers=studio_headers
        )
    ).status_code == 404
    assert (
        await anon_client.delete(
            f"/api/agents/{agent_a.id}/leads/lead_missing", headers=studio_headers
        )
    ).status_code == 404

    # Owner in same workspace can delete their lead
    del_res = await anon_client.delete(
        f"/api/agents/{agent_a.id}/leads/{lead_a.id}", headers=studio_headers
    )
    assert del_res.status_code == 204

    remaining = await anon_client.get(f"/api/agents/{agent_a.id}/leads")
    assert remaining.status_code == 200
    assert remaining.json() == []


@pytest.mark.asyncio
async def test_web_widget_requires_real_contact_before_persisting_lead(
    db_session: AsyncSession,
) -> None:
    ws, _ = await _create_workspace_and_user(db_session, slug_prefix="lead-web")
    agent = AgentORM(
        id=f"agt_wlead_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="Consent-First Web Agent",
        description="Web advisor",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Help visitors.",
        behaviors={
            "allow_resolve_conversations": False,
            "strict_rag_grounding": True,
            "allow_silent_replies": False,
            "auto_capture_leads": True,
        },
    )
    db_session.add(agent)
    await db_session.commit()

    captured_prompts: list[str] = []
    scripted_replies = [
        (
            "Maaf mendengarnya. Segera isolasi sistem dan simpan log.\n"
            '<kaio_lead>{"name":"","contact_info":"","notes":"sistem kena hack"}</kaio_lead>'
        ),
        (
            "Baik Pak Budi, boleh share email atau WhatsApp?\n"
            '<kaio_lead>{"name":"Budi","contact_info":"Via chat session","notes":"sistem kena hack"}</kaio_lead>'
        ),
        (
            "Siap Pak Budi, permintaan sudah dicatat.\n"
            '<kaio_lead>{"name":"Budi","contact_info":"budi@ptmaju.co.id","company":"PT Maju","notes":"Incident response follow-up"}</kaio_lead>'
        ),
    ]

    async def _fake_retrieve(**_kwargs):
        return []

    async def _fake_completion(**kwargs):
        captured_prompts.append(kwargs["system_prompt"])
        return scripted_replies.pop(0), "bedrock/global.amazon.nova-2-lite-v1:0"

    session_id = f"web_guard_{uuid4().hex[:8]}"

    # Premature empty contact tag is stripped without creating any lead row.
    resp1 = await execute_agent_chat(
        db=db_session,
        agent=agent,
        session_id=session_id,
        message="sistem saya kena hack",
        is_sandbox=False,
        channel="web_widget",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )
    assert "<kaio_lead>" not in resp1.reply
    assert "explicitly agrees to be contacted" in captured_prompts[0]
    assert "On non-WhatsApp channels" in captured_prompts[0]
    assert "merely because the visitor described a problem" in captured_prompts[0]

    # Dummy placeholder contact ("Via chat session") is also rejected.
    resp2 = await execute_agent_chat(
        db=db_session,
        agent=agent,
        session_id=session_id,
        message="saya Budi, masih online",
        is_sandbox=False,
        channel="web_widget",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )
    assert "<kaio_lead>" not in resp2.reply

    leads_before_contact = list(
        (
            await db_session.execute(
                select(WidgetLeadORM).where(WidgetLeadORM.agent_id == agent.id)
            )
        )
        .scalars()
        .all()
    )
    assert leads_before_contact == []

    # Real email contact persists cleanly on the same session.
    resp3 = await execute_agent_chat(
        db=db_session,
        agent=agent,
        session_id=session_id,
        message="boleh hubungin saya di budi@ptmaju.co.id",
        is_sandbox=False,
        channel="web_widget",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )
    assert "<kaio_lead>" not in resp3.reply

    leads_after_contact = list(
        (
            await db_session.execute(
                select(WidgetLeadORM).where(WidgetLeadORM.agent_id == agent.id)
            )
        )
        .scalars()
        .all()
    )
    assert len(leads_after_contact) == 1
    assert leads_after_contact[0].name == "Budi"
    assert leads_after_contact[0].contact_info == "budi@ptmaju.co.id"
    assert leads_after_contact[0].company == "PT Maju"


def test_extract_visitor_payload_and_sanitizer() -> None:
    assert _sanitize_visitor_name("Muhammad") == "Muhammad"
    assert _sanitize_visitor_name("  Pak Budi  ") == "Pak Budi"
    assert _sanitize_visitor_name("doglover12") == "doglover12"
    assert _sanitize_visitor_name("René") == "René"

    for invalid in ["", "   ", "~", ".", "😊", "😊~", "a", "unknown", "Chat Visitor", "WhatsApp Visitor", "n/a", None]:
        assert _sanitize_visitor_name(invalid) is None

    raw = (
        "Halo Pak Budi, ada yang bisa saya bantu?\n\n"
        "```xml\n"
        '<KAIO_VISITOR>{"name":"Pak Budi"}</KAIO_VISITOR>\n'
        "```"
    )
    cleaned, name = extract_visitor_payload(raw)
    assert cleaned == "Halo Pak Budi, ada yang bisa saya bantu?"
    assert name == "Pak Budi"
    assert "kaio_visitor" not in cleaned.lower()

    unclosed, unclosed_name = extract_visitor_payload('Hai!\n<kaio_visitor>{"name":"Yunus"')
    assert unclosed == "Hai!"
    assert unclosed_name is None

    malformed, malformed_name = extract_visitor_payload('Hai!</kaio_visitor><kaio_visitor>{bad}</kaio_visitor>')
    assert malformed == "Hai!"
    assert malformed_name is None

    combined = (
        "Siap dicatat.\n"
        '<kaio_visitor>{"name":"Muhammad"}</kaio_visitor>\n'
        '<kaio_lead>{"name":"Muhammad","contact_info":"m@co.id","notes":"Demo"}</kaio_lead>'
    )
    after_visitor, v_name = extract_visitor_payload(combined)
    after_lead, lead_data = extract_lead_payload(after_visitor)
    assert after_lead == "Siap dicatat."
    assert v_name == "Muhammad"
    assert lead_data == {"name": "Muhammad", "contact_info": "m@co.id", "notes": "Demo"}


@pytest.mark.asyncio
async def test_conversation_visitor_name_pushname_and_explicit_overwrite(
    anon_client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    ws, user = await _create_workspace_and_user(db_session, slug_prefix="vis-name")
    agent = AgentORM(
        id=f"agt_vis_{uuid4().hex[:8]}",
        workspace_id=ws.id,
        name="Visitor Name Agent",
        description="Advisor",
        default_model_id="bedrock/global.amazon.nova-2-lite-v1:0",
        system_prompt="Help visitors.",
        behaviors={
            "allow_resolve_conversations": False,
            "strict_rag_grounding": True,
            "allow_silent_replies": False,
            "auto_capture_leads": False,
        },
    )
    db_session.add(agent)
    await db_session.commit()

    async def _fake_retrieve(**_kwargs):
        return []

    captured_prompts: list[str] = []
    replies = [
        "Halo! Ada yang bisa dibantu?",
        'Halo Pak Budi!\n<kaio_visitor>{"name":"Pak Budi"}</kaio_visitor>',
        "Baik Pak Budi, lanjut ya.",
        "Halo! Siapa nama Anda?",
        'Senang bertemu, Yunus!\n<kaio_visitor>{"name":"Yunus"}</kaio_visitor>',
    ]

    async def _fake_completion(**kwargs):
        captured_prompts.append(kwargs["system_prompt"])
        return replies.pop(0), "bedrock/global.amazon.nova-2-lite-v1:0"

    wa_session = f"wa:vis_{uuid4().hex[:8]}@c.us"
    wa_sym_session = f"wa:sym_{uuid4().hex[:8]}@c.us"
    web_session = f"web:vis_{uuid4().hex[:8]}"

    # WA pushName initializes visitor_name when usable.
    await execute_agent_chat(
        db=db_session,
        agent=agent,
        session_id=wa_session,
        message="halo",
        is_sandbox=False,
        channel="whatsapp",
        sender_name="doglover12",
        sender_contact="+628111111111",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )
    assert "<kaio_visitor>" in captured_prompts[0]

    # Explicit <kaio_visitor> overwrites pushName and strips the tag from reply.
    r2 = await execute_agent_chat(
        db=db_session,
        agent=agent,
        session_id=wa_session,
        message="nama saya Pak Budi",
        is_sandbox=False,
        channel="whatsapp",
        sender_name="doglover12",
        sender_contact="+628111111111",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )
    assert "<kaio_visitor>" not in r2.reply

    # Subsequent turn with symbol-only pushName and no tag keeps "Pak Budi".
    await execute_agent_chat(
        db=db_session,
        agent=agent,
        session_id=wa_session,
        message="mau tanya cloud",
        is_sandbox=False,
        channel="whatsapp",
        sender_name="😊~",
        sender_contact="+628111111111",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )

    # New WA chat with symbol-only pushName leaves visitor_name as None.
    await execute_agent_chat(
        db=db_session,
        agent=agent,
        session_id=wa_sym_session,
        message="halo",
        is_sandbox=False,
        channel="whatsapp",
        sender_name="😊~",
        sender_contact="+628222222222",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )

    # Web Widget captures explicit visitor_name even when auto_capture_leads is False.
    r5 = await execute_agent_chat(
        db=db_session,
        agent=agent,
        session_id=web_session,
        message="I'm Yunus",
        is_sandbox=False,
        channel="web_widget",
        retrieve_fn=_fake_retrieve,
        completion_fn=_fake_completion,
    )
    assert "<kaio_visitor>" not in r5.reply

    login_res = await anon_client.post(
        "/api/auth/login",
        json={"email": user.email, "password": "SecurePass123!"},
    )
    assert login_res.status_code == 200

    convs_res = await anon_client.get("/api/conversations")
    assert convs_res.status_code == 200
    by_session = {c["session_id"]: c for c in convs_res.json()}
    assert by_session[wa_session]["visitor_name"] == "Pak Budi"
    assert by_session[wa_sym_session]["visitor_name"] is None
    assert by_session[web_session]["visitor_name"] == "Yunus"

    leads = list(
        (
            await db_session.execute(
                select(WidgetLeadORM).where(WidgetLeadORM.agent_id == agent.id)
            )
        )
        .scalars()
        .all()
    )
    assert leads == []
