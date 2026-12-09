from uuid import uuid4

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.routers import chat as chat_router
from app.services import retriever
from app.services.retriever import build_retrieval_query, retrieve_chunks


def test_build_retrieval_query_contextualizes_short_and_referential_followups() -> None:
    turn1 = "do you guys do custom-built ai chatbot for property sales?"
    turn2 = "what feature does it cover?"
    turn3 = "mainly whatsapp and syncing to our crm"

    assert build_retrieval_query(turn1, recent_messages=[]) == turn1

    history_after_turn1 = [
        {"role": "user", "content": turn1},
        {"role": "assistant", "content": "Yes, we build custom chatbots for property sales."},
    ]
    assert build_retrieval_query(turn2, recent_messages=history_after_turn1) == (
        f"{turn1} — {turn2}"
    )

    history_after_turn2 = [
        *history_after_turn1,
        {"role": "user", "content": turn2},
        {"role": "assistant", "content": "It covers lead qualification and scheduling."},
    ]
    assert build_retrieval_query(turn3, recent_messages=history_after_turn2) == (
        f"{turn1} — {turn2} — {turn3}"
    )

    assert build_retrieval_query(
        "fiturnya apa saja untuk integrasi whatsapp",
        recent_messages=history_after_turn1,
    ) == f"{turn1} — fiturnya apa saja untuk integrasi whatsapp"

    # Long standalone query (>= 10 words, no referential pronouns) stays unchanged
    long_standalone = (
        "What enterprise SLA response guarantees and dedicated VPC deployment "
        "timelines apply for corporate clients?"
    )
    assert (
        build_retrieval_query(long_standalone, recent_messages=history_after_turn1)
        == long_standalone
    )


@pytest.mark.asyncio
async def test_retrieve_chunks_and_chat_pass_contextualized_query_to_embed_query(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    suffix = uuid4().hex[:6]
    embedded_queries: list[str] = []
    source_id: str | None = None
    agent_id: str | None = None

    async def _fake_embed_query(query: str) -> list[float]:
        embedded_queries.append(query)
        return [0.01] * 1536

    async def _fake_llm(**kwargs):
        return "Custom property sales chatbot covers WhatsApp and CRM sync.", "bedrock/global.amazon.nova-2-lite-v1:0"

    monkeypatch.setattr(retriever, "embed_query", _fake_embed_query)
    monkeypatch.setattr(chat_router, "generate_chat_completion", _fake_llm)

    try:
        doc_resp = await client.post(
            "/api/knowledge",
            json={
                "title": f"Property Chatbot Spec {suffix}",
                "content": "Custom-built AI chatbot for property sales with WhatsApp and CRM integration.",
                "source_type": "text",
            },
        )
        assert doc_resp.status_code == 201, doc_resp.text
        source_id = doc_resp.json()["id"]

        agent_resp = await client.post(
            "/api/agents",
            json={
                "name": f"Property Sales Bot {suffix}",
                "enabled_knowledge_ids": [source_id],
            },
        )
        assert agent_resp.status_code == 201, agent_resp.text
        agent_id = agent_resp.json()["id"]

        await retrieve_chunks(
            db=db_session,
            agent_id=agent_id,
            query="what feature does it cover?",
            recent_messages=[
                {
                    "role": "user",
                    "content": "do you guys do custom-built ai chatbot for property sales?",
                },
                {"role": "assistant", "content": "Yes, we do."},
            ],
        )
        assert embedded_queries[-1] == (
            "do you guys do custom-built ai chatbot for property sales? — what feature does it cover?"
        )

        # Sandbox follow-up request passes client history into retriever
        sandbox_resp = await client.post(
            "/api/chat",
            json={
                "agent_id": agent_id,
                "session_id": f"sandbox_{suffix}",
                "message": "what feature does it cover?",
                "is_sandbox": True,
                "history": [
                    {
                        "role": "user",
                        "content": "do you guys do custom-built ai chatbot for property sales?",
                    },
                    {"role": "assistant", "content": "Yes, we do."},
                ],
            },
        )
        assert sandbox_resp.status_code == 200, sandbox_resp.text
        assert embedded_queries[-1] == (
            "do you guys do custom-built ai chatbot for property sales? — what feature does it cover?"
        )

        # Web widget persistent session loads DB history before retrieval on turn 2
        web_session = f"web_{suffix}"
        turn1_resp = await client.post(
            "/api/chat",
            json={
                "agent_id": agent_id,
                "session_id": web_session,
                "message": "do you guys do custom-built ai chatbot for property sales?",
                "is_sandbox": False,
            },
        )
        assert turn1_resp.status_code == 200, turn1_resp.text
        assert embedded_queries[-1] == "do you guys do custom-built ai chatbot for property sales?"

        turn2_resp = await client.post(
            "/api/chat",
            json={
                "agent_id": agent_id,
                "session_id": web_session,
                "message": "what feature does it cover?",
                "is_sandbox": False,
            },
        )
        assert turn2_resp.status_code == 200, turn2_resp.text
        assert embedded_queries[-1] == (
            "do you guys do custom-built ai chatbot for property sales? — what feature does it cover?"
        )
    finally:
        if agent_id:
            await client.delete(f"/api/agents/{agent_id}")
        if source_id:
            await client.delete(f"/api/knowledge/{source_id}")
