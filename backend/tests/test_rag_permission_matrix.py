from uuid import uuid4

import httpx
import pytest
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.services.folder_service import get_agent_effective_source_ids
from app.services.retriever import retrieve_agent_context

pytestmark = pytest.mark.asyncio


async def _create_doc(
    client: httpx.AsyncClient,
    title: str,
    content: str,
    folder_id: str | None = None,
) -> str:
    payload: dict = {"title": title, "content": content, "source_type": "text"}
    if folder_id is not None:
        payload["folder_id"] = folder_id
    resp = await client.post("/api/knowledge", json=payload)
    assert resp.status_code == 201, resp.text
    return resp.json()["id"]


async def test_two_step_rag_permission_matrix(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    suffix = uuid4().hex[:6]
    marker = f"MatrixToken_{suffix}"
    agent_id: str | None = None
    enabled_folder_id: str | None = None
    disabled_folder_id: str | None = None
    doc_ids: list[str] = []

    try:
        # Setup folders
        f_on_resp = await client.post(
            "/api/knowledge/folders", json={"name": f"EnabledDir-{suffix}"}
        )
        assert f_on_resp.status_code == 201
        enabled_folder_id = f_on_resp.json()["id"]

        f_off_resp = await client.post(
            "/api/knowledge/folders", json={"name": f"DisabledDir-{suffix}"}
        )
        assert f_off_resp.status_code == 201
        disabled_folder_id = f_off_resp.json()["id"]

        # Create 4 documents with identical high-overlap query token
        # 1. Root document with no override -> excluded
        doc_root = await _create_doc(
            client,
            f"RootDoc-{suffix}",
            f"{marker} root unfiled document without override.",
            folder_id=None,
        )
        doc_ids.append(doc_root)

        # 2. Document inside enabled folder with no override -> included
        doc_inherited = await _create_doc(
            client,
            f"InheritedDoc-{suffix}",
            f"{marker} document inheriting access from enabled folder.",
            folder_id=enabled_folder_id,
        )
        doc_ids.append(doc_inherited)

        # 3. Document inside enabled folder with explicit false override -> excluded
        doc_blocked = await _create_doc(
            client,
            f"BlockedOverrideDoc-{suffix}",
            f"{marker} document explicitly disabled inside enabled folder.",
            folder_id=enabled_folder_id,
        )
        doc_ids.append(doc_blocked)

        # 4. Document inside disabled folder with explicit true override -> included
        doc_allowed = await _create_doc(
            client,
            f"AllowedOverrideDoc-{suffix}",
            f"{marker} document explicitly enabled inside disabled folder.",
            folder_id=disabled_folder_id,
        )
        doc_ids.append(doc_allowed)

        # Create isolated test agent
        agent_resp = await client.post(
            "/api/agents", json={"name": f"RAG Matrix Agent {suffix}"}
        )
        assert agent_resp.status_code == 201
        agent_id = agent_resp.json()["id"]

        # Empty permissions -> retrieve_agent_context immediately returns []
        empty_hits = await retrieve_agent_context(
            db=db_session,
            agent_id=agent_id,
            query=marker,
            workspace_id=settings.default_workspace_id,
        )
        assert empty_hits == []

        # Apply folder rules and document overrides
        assert (
            await client.patch(
                f"/api/agents/{agent_id}/folders/{enabled_folder_id}",
                json={"is_enabled": True},
            )
        ).status_code == 200
        assert (
            await client.patch(
                f"/api/agents/{agent_id}/folders/{disabled_folder_id}",
                json={"is_enabled": False},
            )
        ).status_code == 200
        assert (
            await client.patch(
                f"/api/agents/{agent_id}/knowledge/{doc_blocked}",
                json={"is_enabled": False},
            )
        ).status_code == 200
        assert (
            await client.patch(
                f"/api/agents/{agent_id}/knowledge/{doc_allowed}",
                json={"is_enabled": True},
            )
        ).status_code == 200

        # Step 1 permission resolution check
        allowed_ids = set(
            await get_agent_effective_source_ids(
                db_session, settings.default_workspace_id, agent_id
            )
        )
        assert doc_root not in allowed_ids
        assert doc_inherited in allowed_ids
        assert doc_blocked not in allowed_ids
        assert doc_allowed in allowed_ids

        # Step 2 pgvector retrieval check (top_k=10 so all matching docs return)
        citations = await retrieve_agent_context(
            db=db_session,
            agent_id=agent_id,
            query=marker,
            top_k=10,
            min_score=0.1,
            workspace_id=settings.default_workspace_id,
        )
        cited_source_ids = {item.source_id for item in citations}
        assert cited_source_ids == {doc_inherited, doc_allowed}

        # Verify AgentOut includes persisted folder rules & document overrides
        agent_get = await client.get(f"/api/agents/{agent_id}")
        assert agent_get.status_code == 200
        agent_data = agent_get.json()
        assert agent_data["knowledge_folder_rules"] == {
            enabled_folder_id: True,
            disabled_folder_id: False,
        }
        assert agent_data["knowledge_overrides"] == {
            doc_blocked: False,
            doc_allowed: True,
        }
    finally:
        if agent_id:
            await client.delete(f"/api/agents/{agent_id}")
        for doc_id in doc_ids:
            await client.delete(f"/api/knowledge/{doc_id}")
        for folder_id in (enabled_folder_id, disabled_folder_id):
            if folder_id:
                await client.delete(f"/api/knowledge/folders/{folder_id}")
