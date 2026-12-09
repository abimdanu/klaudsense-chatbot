import socket
from uuid import uuid4

import httpx
import pytest
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import KnowledgeChunkORM, KnowledgeSourceORM
from app.routers import knowledge as knowledge_router
from app.services import url_ingestion

pytestmark = pytest.mark.asyncio


def _mock_public_dns(monkeypatch: pytest.MonkeyPatch) -> None:
    real_getaddrinfo = socket.getaddrinfo

    def _fake_getaddrinfo(host: str, port: int, *args, **kwargs):
        if host in {"klaudsense.co.id", "www.klaudsense.co.id", "example.com"}:
            return [
                (
                    socket.AF_INET,
                    socket.SOCK_STREAM,
                    6,
                    "",
                    ("93.184.216.34", int(port or 443)),
                )
            ]
        return real_getaddrinfo(host, port, *args, **kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", _fake_getaddrinfo)


@pytest.mark.parametrize(
    "blocked_url",
    [
        "http://127.0.0.1/admin",
        "http://127.0.0.1:8000/api/health",
        "http://169.254.169.254/latest/meta-data/",
        "http://10.0.0.5/internal",
        "http://192.168.1.10/",
        "http://[::1]/",
        "http://localhost/health",
    ],
)
async def test_ssrf_blocks_loopback_private_and_metadata_targets(
    client: httpx.AsyncClient,
    blocked_url: str,
) -> None:
    resp = await client.post("/api/knowledge/url", json={"url": blocked_url})
    assert resp.status_code == 400, resp.text


async def test_ssrf_blocks_dns_resolving_to_private_ip(
    client: httpx.AsyncClient,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    real_getaddrinfo = socket.getaddrinfo

    def _private_dns(host: str, port: int, *args, **kwargs):
        if host == "rebind.example.com":
            return [(socket.AF_INET, socket.SOCK_STREAM, 6, "", ("169.254.169.254", int(port or 80)))]
        return real_getaddrinfo(host, port, *args, **kwargs)

    monkeypatch.setattr(socket, "getaddrinfo", _private_dns)

    resp = await client.post(
        "/api/knowledge/url",
        json={"url": "https://rebind.example.com/"},
    )
    assert resp.status_code == 400, resp.text
    assert "blocked" in resp.json()["detail"].lower()


async def test_url_ingestion_subpage_crawl_and_resync(
    client: httpx.AsyncClient,
    db_session: AsyncSession,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    _mock_public_dns(monkeypatch)
    suffix = uuid4().hex[:6]
    folder_id: str | None = None
    created_source_ids: list[str] = []

    home_v1 = """
    <html>
      <head>
        <title>Klaudsense Enterprise AI</title>
        <style>body { color: #fff; }</style>
        <script>console.log("ignore script");</script>
      </head>
      <body>
        <nav>
          <a href="/services">Services</a>
          <a href="/assets/brochure.pdf">PDF</a>
          <a href="/logo.png">Logo</a>
          <a href="https://external-site.example.org/about">External</a>
        </nav>
        <main>
          <h1>Enterprise Chatbot Engineering</h1>
          <p>Kaio powers custom AI agents across AWS Jakarta infrastructure.</p>
          <ul>
            <li>Multi-model routing</li>
            <li>PostgreSQL pgvector grounding</li>
          </ul>
          <a href="/contact">Contact Sales</a>
        </main>
      </body>
    </html>
    """
    services_html = """
    <html>
      <head><title>Klaudsense Services</title></head>
      <body>
        <main>
          <h1>Managed AI Delivery</h1>
          <p>Dedicated VPC deployment and custom RAG evaluation pipelines for enterprise teams.</p>
        </main>
      </body>
    </html>
    """
    contact_html = """
    <html>
      <head><title>Contact Klaudsense</title></head>
      <body>
        <main>
          <h1>Get in Touch</h1>
          <p>Reach PT. Klaudsense Era Solusi at hello@klaudsense.co.id for architecture consultations.</p>
        </main>
      </body>
    </html>
    """
    home_v2 = """
    <html>
      <head><title>Klaudsense Enterprise AI</title></head>
      <body>
        <main>
          <h1>Enterprise Chatbot Engineering v2</h1>
          <p>Updated Jakarta Bedrock Nova 2 Lite deployment guide and Cohere Embed v4 indexing details.</p>
        </main>
      </body>
    </html>
    """

    page_state = {"version": 1, "fail_sync": False}

    def _handler(request: httpx.Request) -> httpx.Response:
        path = request.url.path or "/"
        if path == "/" and page_state["fail_sync"]:
            return httpx.Response(503, text="Upstream temporarily unavailable")
        if path == "/":
            html = home_v1 if page_state["version"] == 1 else home_v2
            return httpx.Response(
                200,
                text=html,
                headers={"content-type": "text/html; charset=utf-8"},
            )
        if path == "/services":
            return httpx.Response(
                200,
                text=services_html,
                headers={"content-type": "text/html; charset=utf-8"},
            )
        if path == "/contact":
            return httpx.Response(
                200,
                text=contact_html,
                headers={"content-type": "text/html; charset=utf-8"},
            )
        return httpx.Response(404, text="Not Found")

    embed_input_types: list[str] = []

    async def _fake_embed_texts(
        texts: list[str],
        input_type: str = "search_document",
    ) -> list[list[float]]:
        embed_input_types.append(input_type)
        return [[0.01] * 1536 for _ in texts]

    monkeypatch.setattr(knowledge_router, "embed_texts", _fake_embed_texts)

    monkeypatch.setattr(
        url_ingestion,
        "build_http_client",
        lambda transport=None: httpx.AsyncClient(
            transport=httpx.MockTransport(_handler),
            follow_redirects=True,
        ),
    )

    try:
        folder_resp = await client.post(
            "/api/knowledge/folders", json={"name": f"Website-{suffix}"}
        )
        assert folder_resp.status_code == 201
        folder_id = folder_resp.json()["id"]

        # Single URL import extracts <title>, strips noise, sets source_type="url"
        single_resp = await client.post(
            "/api/knowledge/url",
            json={
                "url": "https://klaudsense.co.id/",
                "folder_id": folder_id,
                "crawl_subpages": False,
            },
        )
        assert single_resp.status_code == 201, single_resp.text
        single_items = single_resp.json()
        assert len(single_items) == 1
        main_source = single_items[0]
        created_source_ids.append(main_source["id"])

        assert main_source["title"] == "Klaudsense Enterprise AI"
        assert main_source["source_type"] == "url"
        assert main_source["source_url"] == "https://klaudsense.co.id/"
        assert main_source["folder_id"] == folder_id
        assert main_source["status"] == "ready"
        assert main_source["chunk_count"] >= 1
        assert main_source["last_synced_at"] is not None
        assert "ignore script" not in main_source["content_preview"]
        assert embed_input_types == ["search_document"]

        # Same-domain crawl discovers /services and /contact, skips .pdf, .png, and external host
        crawl_resp = await client.post(
            "/api/knowledge/url",
            json={
                "url": "https://klaudsense.co.id/",
                "folder_id": folder_id,
                "crawl_subpages": True,
                "max_pages": 15,
            },
        )
        assert crawl_resp.status_code == 201, crawl_resp.text
        crawled_items = crawl_resp.json()
        for item in crawled_items:
            created_source_ids.append(item["id"])
        crawled_urls = {item["source_url"] for item in crawled_items}
        assert crawled_urls == {
            "https://klaudsense.co.id/",
            "https://klaudsense.co.id/services",
            "https://klaudsense.co.id/contact",
        }

        # Re-sync updates chunks, preview, and last_synced_at
        old_chunks = (
            await db_session.execute(
                select(KnowledgeChunkORM).where(
                    KnowledgeChunkORM.source_id == main_source["id"]
                )
            )
        ).scalars().all()
        old_chunk_ids = {c.id for c in old_chunks}

        page_state["version"] = 2
        sync_resp = await client.post(f"/api/knowledge/{main_source['id']}/sync")
        assert sync_resp.status_code == 200, sync_resp.text
        synced = sync_resp.json()
        assert synced["status"] == "ready"
        assert synced["last_synced_at"] != main_source["last_synced_at"]
        assert "Nova 2 Lite" in synced["content_preview"]

        db_session.expire_all()
        new_chunks = (
            await db_session.execute(
                select(KnowledgeChunkORM).where(
                    KnowledgeChunkORM.source_id == main_source["id"]
                )
            )
        ).scalars().all()
        assert new_chunks
        assert not ({c.id for c in new_chunks} & old_chunk_ids)

        # Failed re-sync marks status='failed' with error_message and returns HTTP 400
        page_state["fail_sync"] = True
        fail_sync = await client.post(f"/api/knowledge/{main_source['id']}/sync")
        assert fail_sync.status_code == 400

        db_session.expire_all()
        failed_row = await db_session.get(KnowledgeSourceORM, main_source["id"])
        assert failed_row is not None
        assert failed_row.status == "failed"
        assert failed_row.error_message is not None
    finally:
        for sid in created_source_ids:
            await client.delete(f"/api/knowledge/{sid}")
        if folder_id:
            await client.delete(f"/api/knowledge/folders/{folder_id}")
