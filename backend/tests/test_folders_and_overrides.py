import re
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.config import settings
from app.models import AgentKnowledgeFolderORM, AgentKnowledgeORM, KnowledgeFolderORM
from app.services.folder_service import get_agent_effective_source_ids

pytestmark = pytest.mark.asyncio


async def _create_folder(
    client: httpx.AsyncClient,
    name: str,
    parent_id: str | None = None,
) -> dict:
    resp = await client.post(
        "/api/knowledge/folders",
        json={"name": name, "parent_id": parent_id},
    )
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_nested_folders_duplicate_names_and_cycle_prevention(
    client: httpx.AsyncClient,
) -> None:
    suffix = uuid4().hex[:6]
    created_folders: list[str] = []

    try:
        root = await _create_folder(client, f"Root-{suffix}")
        created_folders.append(root["id"])
        assert re.fullmatch(r"fld_[0-9a-f]{10}", root["id"])
        assert root["parent_id"] is None

        child = await _create_folder(client, f"Child-{suffix}", parent_id=root["id"])
        created_folders.append(child["id"])
        assert child["parent_id"] == root["id"]

        grandchild = await _create_folder(
            client, f"Grandchild-{suffix}", parent_id=child["id"]
        )
        created_folders.append(grandchild["id"])
        assert grandchild["parent_id"] == child["id"]

        # Case-insensitive duplicate sibling at root fails with 409
        dup_root = await client.post(
            "/api/knowledge/folders",
            json={"name": f"root-{suffix.upper()}", "parent_id": None},
        )
        assert dup_root.status_code == 409

        # Case-insensitive duplicate sibling under same parent fails with 409
        dup_child = await client.post(
            "/api/knowledge/folders",
            json={"name": f"child-{suffix.upper()}", "parent_id": root["id"]},
        )
        assert dup_child.status_code == 409

        # Same folder name inside a different parent folder succeeds
        shared_under_grandchild = await _create_folder(
            client, f"Child-{suffix}", parent_id=grandchild["id"]
        )
        created_folders.append(shared_under_grandchild["id"])
        assert shared_under_grandchild["parent_id"] == grandchild["id"]

        # Moving Root into Grandchild fails with 400 (cycle prevention)
        cycle_move = await client.patch(
            f"/api/knowledge/folders/{root['id']}",
            json={"parent_id": grandchild["id"]},
        )
        assert cycle_move.status_code == 400

        # Moving a folder into itself fails with 400
        self_move = await client.patch(
            f"/api/knowledge/folders/{root['id']}",
            json={"parent_id": root["id"]},
        )
        assert self_move.status_code == 400

        # Deleting non-empty parent fails with 409
        non_empty_del = await client.delete(f"/api/knowledge/folders/{root['id']}")
        assert non_empty_del.status_code == 409

        # Verify listing includes created folders
        list_resp = await client.get("/api/knowledge/folders")
        assert list_resp.status_code == 200
        listed_ids = {item["id"] for item in list_resp.json()}
        assert set(created_folders).issubset(listed_ids)
    finally:
        for folder_id in reversed(created_folders):
            await client.delete(f"/api/knowledge/folders/{folder_id}")


async def test_move_document_preserves_agent_knowledge_and_folder_precedence(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
) -> None:
    suffix = uuid4().hex[:6]
    folder_a_id: str | None = None
    folder_b_id: str | None = None
    folder_child_id: str | None = None
    source_id: str | None = None
    agent_id: str | None = None

    try:
        folder_a = await _create_folder(client, f"FolderA-{suffix}")
        folder_a_id = folder_a["id"]
        folder_child = await _create_folder(
            client, f"ChildA-{suffix}", parent_id=folder_a_id
        )
        folder_child_id = folder_child["id"]
        folder_b = await _create_folder(client, f"FolderB-{suffix}")
        folder_b_id = folder_b["id"]

        # Create document directly in ChildA
        doc_resp = await client.post(
            "/api/knowledge",
            json={
                "title": f"Folder Doc {suffix}",
                "content": "Kaio phase B folder inheritance verification document.",
                "source_type": "text",
                "folder_id": folder_child_id,
            },
        )
        assert doc_resp.status_code == 201, doc_resp.text
        source = doc_resp.json()
        source_id = source["id"]
        assert source["folder_id"] == folder_child_id

        # Non-empty folder deletion blocked while document lives inside
        del_non_empty = await client.delete(f"/api/knowledge/folders/{folder_child_id}")
        assert del_non_empty.status_code == 409

        # Create isolated test agent
        agent_resp = await client.post(
            "/api/agents",
            json={"name": f"Folder Test Agent {suffix}"},
        )
        assert agent_resp.status_code == 201, agent_resp.text
        agent_id = agent_resp.json()["id"]

        # Enable FolderA -> ChildA inherits enabled -> doc in ChildA becomes effective
        fold_on = await client.patch(
            f"/api/agents/{agent_id}/folders/{folder_a_id}",
            json={"is_enabled": True},
        )
        assert fold_on.status_code == 200
        assert fold_on.json()["is_enabled"] is True

        effective = await get_agent_effective_source_ids(
            db_session, settings.default_workspace_id, agent_id
        )
        assert source_id in effective

        # Disable ChildA explicitly -> nearest ancestor override excludes doc
        child_off = await client.patch(
            f"/api/agents/{agent_id}/folders/{folder_child_id}",
            json={"is_enabled": False},
        )
        assert child_off.status_code == 200
        assert child_off.json()["is_enabled"] is False
        effective = await get_agent_effective_source_ids(
            db_session, settings.default_workspace_id, agent_id
        )
        assert source_id not in effective

        # Clear ChildA rule (is_enabled: null) -> inherits True from FolderA again
        child_inherit = await client.patch(
            f"/api/agents/{agent_id}/folders/{folder_child_id}",
            json={"is_enabled": None},
        )
        assert child_inherit.status_code == 200
        assert child_inherit.json()["is_enabled"] is None
        rule_row = await db_session.get(AgentKnowledgeFolderORM, (agent_id, folder_child_id))
        assert rule_row is None
        effective = await get_agent_effective_source_ids(
            db_session, settings.default_workspace_id, agent_id
        )
        assert source_id in effective

        # Explicit document-level False override takes precedence over FolderA=True
        doc_off = await client.patch(
            f"/api/agents/{agent_id}/knowledge/{source_id}",
            json={"is_enabled": False},
        )
        assert doc_off.status_code == 200
        assert doc_off.json()["is_enabled"] is False
        effective = await get_agent_effective_source_ids(
            db_session, settings.default_workspace_id, agent_id
        )
        assert source_id not in effective

        # Move document from ChildA -> FolderB without modifying agent_knowledge override rows
        before_overrides = (
            await db_session.execute(
                select(AgentKnowledgeORM.source_id, AgentKnowledgeORM.is_enabled).where(
                    AgentKnowledgeORM.agent_id == agent_id
                )
            )
        ).all()
        move_resp = await client.patch(
            f"/api/knowledge/{source_id}/move",
            json={"folder_id": folder_b_id},
        )
        assert move_resp.status_code == 200, move_resp.text
        assert move_resp.json()["folder_id"] == folder_b_id

        db_session.expire_all()
        after_overrides = (
            await db_session.execute(
                select(AgentKnowledgeORM.source_id, AgentKnowledgeORM.is_enabled).where(
                    AgentKnowledgeORM.agent_id == agent_id
                )
            )
        ).all()
        assert after_overrides == before_overrides == [(source_id, False)]

        # Move document back to ChildA, then clear document override -> inherits FolderA=True
        move_back = await client.patch(
            f"/api/knowledge/{source_id}/move",
            json={"folder_id": folder_child_id},
        )
        assert move_back.status_code == 200
        clear_override = await client.delete(
            f"/api/agents/{agent_id}/knowledge/{source_id}"
        )
        assert clear_override.status_code == 204
        db_session.expire_all()
        assert await db_session.get(AgentKnowledgeORM, (agent_id, source_id)) is None
        effective = await get_agent_effective_source_ids(
            db_session, settings.default_workspace_id, agent_id
        )
        assert source_id in effective

        # Toggling parent FolderA OFF clears child folder rules & doc overrides inside subtree
        assert (
            await client.patch(
                f"/api/agents/{agent_id}/folders/{folder_child_id}",
                json={"is_enabled": True},
            )
        ).status_code == 200
        assert (
            await client.patch(
                f"/api/agents/{agent_id}/knowledge/{source_id}",
                json={"is_enabled": True},
            )
        ).status_code == 200
        parent_off = await client.patch(
            f"/api/agents/{agent_id}/folders/{folder_a_id}",
            json={"is_enabled": False},
        )
        assert parent_off.status_code == 200
        db_session.expire_all()
        assert await db_session.get(AgentKnowledgeFolderORM, (agent_id, folder_child_id)) is None
        assert await db_session.get(AgentKnowledgeORM, (agent_id, source_id)) is None
        effective = await get_agent_effective_source_ids(
            db_session, settings.default_workspace_id, agent_id
        )
        assert source_id not in effective
    finally:
        if agent_id:
            await client.delete(f"/api/agents/{agent_id}")
        if source_id:
            await client.delete(f"/api/knowledge/{source_id}")
        for fid in (folder_child_id, folder_b_id, folder_a_id):
            if fid:
                await client.delete(f"/api/knowledge/folders/{fid}")
