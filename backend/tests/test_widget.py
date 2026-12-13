from uuid import uuid4

import httpx
import pytest

from app.routers import widget as widget_router
from app.services import chat_service
from app.services.llm_router import LLMProviderError

pytestmark = pytest.mark.asyncio


async def test_widget_js_endpoint_and_cors_preflight(client: httpx.AsyncClient) -> None:
    js_resp = await client.get("/widget.js")
    assert js_resp.status_code == 200
    assert "application/javascript" in js_resp.headers["content-type"]
    assert js_resp.headers.get("access-control-allow-origin") == "*"
    body = js_resp.text
    assert "attachShadow" in body
    assert "data-key" in body
    assert "/api/widget/config" in body
    assert "/api/widget/chat" in body
    assert "/api/widget/leads" in body
    assert "data.detail" not in body

    preflight = await client.options(
        "/api/widget/chat",
        headers={
            "Origin": "https://klaudsense.co.id",
            "Access-Control-Request-Method": "POST",
        },
    )
    assert preflight.status_code == 204
    assert preflight.headers.get("access-control-allow-origin") == "*"


async def test_widget_config_domain_allowlist_chat_leads_and_rate_limit(
    client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    widget_router.clear_widget_rate_limits()
    suffix = uuid4().hex[:6]

    create_agent_resp = await client.post(
        "/api/agents",
        json={"name": f"Widget Test Agent {suffix}"},
    )
    assert create_agent_resp.status_code == 201, create_agent_resp.text
    agent = create_agent_resp.json()
    agent_id = agent["id"]
    initial_key = agent["widget_key"]
    assert initial_key and initial_key.startswith("pk_live_")
    assert agent["widget_enabled"] is False

    # Disabled widget reports enabled=False on config and blocks chat/leads
    disabled_cfg = await client.get(f"/api/widget/config?key={initial_key}")
    assert disabled_cfg.status_code == 200
    assert disabled_cfg.json()["enabled"] is False

    blocked_chat = await client.post(
        "/api/widget/chat",
        json={"key": initial_key, "session_id": "sess_disabled", "message": "Hello"},
    )
    assert blocked_chat.status_code == 403

    # Missing key returns 404
    missing_cfg = await client.get("/api/widget/config?key=pk_live_missing")
    assert missing_cfg.status_code == 404

    # Configure and enable widget via admin endpoint
    patch_resp = await client.patch(
        f"/api/agents/{agent_id}/widget",
        json={
            "widget_enabled": True,
            "widget_title": "Klaudsense Assistant",
            "widget_subtitle": "AI, Cloud & Cybersecurity Advisory",
            "widget_accent_color": "#216cfd",
            "widget_welcome_message": "Welcome to Klaudsense!",
            "widget_allowed_domains": "klaudsense.co.id,www.klaudsense.co.id",
            "regenerate_key": True,
        },
    )
    assert patch_resp.status_code == 200, patch_resp.text
    updated_agent = patch_resp.json()
    widget_key = updated_agent["widget_key"]
    assert widget_key != initial_key
    assert widget_key.startswith("pk_live_")
    assert updated_agent["widget_enabled"] is True
    assert updated_agent["widget_accent_color"] == "#216CFD"

    # Old key no longer resolves
    old_cfg = await client.get(f"/api/widget/config?key={initial_key}")
    assert old_cfg.status_code == 404

    # Allowed domain passes
    ok_cfg = await client.get(
        f"/api/widget/config?key={widget_key}",
        headers={"Origin": "https://klaudsense.co.id"},
    )
    assert ok_cfg.status_code == 200
    assert ok_cfg.json() == {
        "enabled": True,
        "title": "Klaudsense Assistant",
        "subtitle": "AI, Cloud & Cybersecurity Advisory",
        "accent_color": "#216CFD",
        "welcome_message": "Welcome to Klaudsense!",
    }

    # Localhost passes even when domain allowlist is set
    local_cfg = await client.get(
        f"/api/widget/config?key={widget_key}",
        headers={"Origin": "http://localhost:4321"},
    )
    assert local_cfg.status_code == 200

    # Disallowed domain is rejected with 403
    evil_cfg = await client.get(
        f"/api/widget/config?key={widget_key}",
        headers={"Origin": "https://evil.example.com"},
    )
    assert evil_cfg.status_code == 403

    evil_chat = await client.post(
        "/api/widget/chat",
        headers={"Origin": "https://evil.example.com"},
        json={"key": widget_key, "session_id": "sess_evil", "message": "Hi"},
    )
    assert evil_chat.status_code == 403

    # Mock LLM completion & retrieval so widget/chat tests full conversation persistence
    async def fake_retrieve(**_kw):
        return []

    async def fake_completion(**kwargs):
        msgs = kwargs["messages"]
        return f"Echo ({len(msgs)} msgs): {msgs[-1]['content']}", "bedrock/global.amazon.nova-2-lite-v1:0"

    monkeypatch.setattr(chat_service, "retrieve_chunks", fake_retrieve)
    monkeypatch.setattr(chat_service, "generate_chat_completion", fake_completion)

    session_id = f"w_sess_{suffix}"
    turn1 = await client.post(
        "/api/widget/chat",
        headers={"Origin": "https://www.klaudsense.co.id"},
        json={"key": widget_key, "session_id": session_id, "message": "Hi Klaudsense"},
    )
    assert turn1.status_code == 200, turn1.text
    assert turn1.json()["session_id"] == session_id
    assert turn1.json()["reply"] == "Echo (1 msgs): Hi Klaudsense"

    # Second turn in same session loads prior turn from DB
    turn2 = await client.post(
        "/api/widget/chat",
        headers={"Origin": "https://www.klaudsense.co.id"},
        json={"key": widget_key, "session_id": session_id, "message": "Tell me pricing"},
    )
    assert turn2.status_code == 200, turn2.text
    assert turn2.json()["reply"] == "Echo (3 msgs): Tell me pricing"

    # Lead validation & persistence
    bad_lead = await client.post(
        "/api/widget/leads",
        headers={"Origin": "https://klaudsense.co.id"},
        json={"key": widget_key, "session_id": session_id, "name": "   ", "contact_info": "a@b.com"},
    )
    assert bad_lead.status_code == 422

    lead1_resp = await client.post(
        "/api/widget/leads",
        headers={"Origin": "https://klaudsense.co.id"},
        json={
            "key": widget_key,
            "session_id": session_id,
            "name": "Budi Santoso",
            "contact_info": "budi@example.co.id",
            "company": "PT Nusantara Cloud",
            "notes": "Need custom AI customer support widget",
        },
    )
    assert lead1_resp.status_code == 201, lead1_resp.text
    lead1 = lead1_resp.json()
    assert lead1["status"] == "ok"
    assert lead1["id"].startswith("lead_")

    lead2_resp = await client.post(
        "/api/widget/leads",
        headers={"Origin": "https://klaudsense.co.id"},
        json={
            "key": widget_key,
            "session_id": session_id,
            "name": "Sari Dewi",
            "contact_info": "+628123456789",
        },
    )
    assert lead2_resp.status_code == 201

    admin_leads_resp = await client.get(f"/api/agents/{agent_id}/leads")
    assert admin_leads_resp.status_code == 200, admin_leads_resp.text
    leads_list = admin_leads_resp.json()
    assert len(leads_list) == 2
    assert leads_list[0]["name"] == "Sari Dewi"
    assert leads_list[1]["name"] == "Budi Santoso"
    assert leads_list[1]["company"] == "PT Nusantara Cloud"

    # GET /api/conversations includes message_count & latest lead_name without duplicating rows
    conv_resp = await client.get("/api/conversations")
    assert conv_resp.status_code == 200, conv_resp.text
    matching_convs = [c for c in conv_resp.json() if c["session_id"] == session_id]
    assert len(matching_convs) == 1
    assert matching_convs[0]["message_count"] == 4
    assert matching_convs[0]["lead_name"] == "Sari Dewi"

    # DELETE /api/conversations/{id} removes the conversation while keeping captured leads intact
    conv_id = matching_convs[0]["id"]
    del_resp = await client.delete(f"/api/conversations/{conv_id}")
    assert del_resp.status_code == 204
    assert (await client.get(f"/api/conversations/{conv_id}/messages")).status_code == 404
    assert (await client.delete(f"/api/conversations/{conv_id}")).status_code == 404
    leads_after_del = (await client.get(f"/api/agents/{agent_id}/leads")).json()
    assert len(leads_after_del) == 2

    # Rate limit triggers 429 after 30 requests within 60s
    widget_router.clear_widget_rate_limits()
    for i in range(30):
        resp = await client.post(
            "/api/widget/leads",
            headers={"Origin": "https://klaudsense.co.id", "X-Forwarded-For": "203.0.113.55"},
            json={
                "key": widget_key,
                "name": f"Visitor {i}",
                "contact_info": f"visitor{i}@example.com",
            },
        )
        assert resp.status_code == 201
    limited = await client.post(
        "/api/widget/leads",
        headers={"Origin": "https://klaudsense.co.id", "X-Forwarded-For": "203.0.113.55"},
        json={
            "key": widget_key,
            "name": "Blocked Visitor",
            "contact_info": "blocked@example.com",
        },
    )
    assert limited.status_code == 429
    widget_router.clear_widget_rate_limits()


async def test_widget_chat_sanitizes_upstream_provider_errors(
    client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    widget_router.clear_widget_rate_limits()
    suffix = uuid4().hex[:6]

    create_agent_resp = await client.post(
        "/api/agents",
        json={"name": f"Sanitized Error Agent {suffix}"},
    )
    assert create_agent_resp.status_code == 201, create_agent_resp.text
    agent_id = create_agent_resp.json()["id"]

    patch_resp = await client.patch(
        f"/api/agents/{agent_id}/widget",
        json={"widget_enabled": True},
    )
    assert patch_resp.status_code == 200
    widget_key = patch_resp.json()["widget_key"]

    async def fake_retrieve(**_kw):
        return []

    async def failing_completion(**_kw):
        raise LLMProviderError(
            "Bedrock returned an empty completion for 'global.amazon.ergo-1.0' in ap-southeast-3"
        )

    monkeypatch.setattr(chat_service, "retrieve_chunks", fake_retrieve)
    monkeypatch.setattr(chat_service, "generate_chat_completion", failing_completion)

    resp = await client.post(
        "/api/widget/chat",
        json={"key": widget_key, "session_id": f"w_err_{suffix}", "message": "Halo"},
    )
    assert resp.status_code == 503
    body_text = resp.text
    payload = resp.json()
    assert payload["detail"]["error_code"] == "UPSTREAM_UNAVAILABLE"
    for forbidden in ("Bedrock", "global.amazon.ergo-1.0", "ap-southeast-3", "empty completion", "AWS"):
        assert forbidden not in body_text
