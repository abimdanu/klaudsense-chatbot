from uuid import uuid4

import httpx
import pytest

pytestmark = pytest.mark.asyncio


async def test_skill_slug_creation_immutability_conflict_and_search(
    client: httpx.AsyncClient,
) -> None:
    suffix = uuid4().hex[:6]
    skill_id: str | None = None

    try:
        create_resp = await client.post(
            "/api/skills",
            json={
                "name": f"Custom Discovery {suffix}",
                "slug": f"  Custom_Slug_{suffix}! ",
                "description": "Captures onboarding scope.",
                "instructions": "Ask for architecture requirements.",
            },
        )
        assert create_resp.status_code == 201, create_resp.text
        skill = create_resp.json()
        skill_id = skill["id"]
        expected_slug = f"custom-slug-{suffix}"
        assert skill["slug"] == expected_slug

        # Duplicate slug (case-insensitive) fails with 409 Conflict
        dup_slug_resp = await client.post(
            "/api/skills",
            json={
                "name": f"Different Name {suffix}",
                "slug": f"CUSTOM-SLUG-{suffix}",
                "description": "Duplicate slug check.",
                "instructions": "Test instructions.",
            },
        )
        assert dup_slug_resp.status_code == 409
        assert "slug" in dup_slug_resp.json()["detail"].lower()

        # PUT does not alter slug even if client sends slug
        put_resp = await client.put(
            f"/api/skills/{skill_id}",
            json={
                "name": f"Updated Skill {suffix}",
                "slug": "tampered-slug",
                "instructions": "Updated instructions.",
            },
        )
        assert put_resp.status_code == 200, put_resp.text
        assert put_resp.json()["slug"] == expected_slug
        assert put_resp.json()["name"] == f"Updated Skill {suffix}"

        # GET /api/skills?q= searches by slug or name and includes accurate agent_count
        by_slug = await client.get(f"/api/skills?q={expected_slug}")
        assert by_slug.status_code == 200
        assert [item["id"] for item in by_slug.json()] == [skill_id]
        assert by_slug.json()[0]["agent_count"] == 0

        # Attach skill to a temporary active agent -> agent_count increments to 1
        agent_resp = await client.post(
            "/api/agents",
            json={
                "name": f"Skill Count Agent {suffix}",
                "enabled_skill_ids": [skill_id],
            },
        )
        assert agent_resp.status_code == 201, agent_resp.text
        temp_agent_id = agent_resp.json()["id"]
        try:
            with_agent = await client.get(f"/api/skills?q={expected_slug}")
            assert with_agent.status_code == 200
            assert with_agent.json()[0]["agent_count"] == 1
        finally:
            await client.delete(f"/api/agents/{temp_agent_id}")

        by_name = await client.get(f"/api/skills?q=Updated%20Skill%20{suffix}")
        assert by_name.status_code == 200
        assert [item["id"] for item in by_name.json()] == [skill_id]
        assert by_name.json()[0]["agent_count"] == 0
    finally:
        if skill_id:
            await client.delete(f"/api/skills/{skill_id}")


async def test_knowledge_detail_ordered_chunks_and_search(
    client: httpx.AsyncClient,
) -> None:
    suffix = uuid4().hex[:6]
    source_id: str | None = None

    try:
        # Multi-paragraph long text so chunker splits into > 1 chunk
        long_text = (
            f"ParagraphOne_{suffix} " + ("alpha beta gamma delta " * 35) + "\n\n"
            f"ParagraphTwo_{suffix} " + ("epsilon zeta eta theta " * 35)
        )
        create_resp = await client.post(
            "/api/knowledge",
            json={
                "title": f"Detail Test Doc {suffix}",
                "content": long_text,
                "source_type": "text",
            },
        )
        assert create_resp.status_code == 201, create_resp.text
        source_id = create_resp.json()["id"]

        detail_resp = await client.get(f"/api/knowledge/{source_id}")
        assert detail_resp.status_code == 200, detail_resp.text
        detail = detail_resp.json()
        assert detail["id"] == source_id
        assert detail["content_hash"] is not None
        assert detail["embedding_model"] is not None
        assert detail["updated_at"] is not None
        assert len(detail["chunks"]) >= 2
        indices = [chunk["chunk_index"] for chunk in detail["chunks"]]
        assert indices == sorted(indices)
        assert indices == list(range(len(indices)))

        # Non-existent source returns 404
        missing_resp = await client.get("/api/knowledge/ks_does_not_exist")
        assert missing_resp.status_code == 404

        # GET /api/knowledge?q= searches by title or content_preview
        by_title = await client.get(f"/api/knowledge?q=Detail%20Test%20Doc%20{suffix}")
        assert by_title.status_code == 200
        assert [item["id"] for item in by_title.json()] == [source_id]

        by_preview = await client.get(f"/api/knowledge?q=ParagraphOne_{suffix}")
        assert by_preview.status_code == 200
        assert [item["id"] for item in by_preview.json()] == [source_id]
    finally:
        if source_id:
            await client.delete(f"/api/knowledge/{source_id}")
