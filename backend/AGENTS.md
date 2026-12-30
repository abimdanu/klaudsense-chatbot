# AGENTS.md — Kaio Backend

## Stack & Environment
- **Python:** 3.11+ inside an isolated virtual environment at `backend/.venv`.
- **Framework:** FastAPI + Pydantic v2 + `pydantic-settings`.
- **Database:** PostgreSQL 16 with `pgvector` (`Vector(1536)` with HNSW cosine index), async SQLAlchemy 2.x, `asyncpg`, and Alembic (`alembic upgrade head`).
- **AWS Bedrock (Jakarta `ap-southeast-3`):**
  - **Chat LLM:** `bedrock/global.amazon.nova-2-lite-v1:0` invoked via Bedrock `Converse` API (`boto3` `bedrock-runtime`). Google Gemini (`google/gemini-2.5-flash`) and OpenAI (`openai/gpt-4o-mini`) are also supported.
  - **Embeddings:** `bedrock/global.cohere.embed-v4:0` (`1536` dimensions), using asymmetric `input_type="search_document"` on chunk ingestion/re-embedding and `input_type="search_query"` on retrieval.
- **Schema Authority:** Request and response models in `app/schemas.py` must mirror `../docs/DATA-CONTRACT.md`. Locked design decisions live in `../docs/DECISIONS.md`.

## Trust Zones & Auth Invariants
- **Public trust zone:** `/health`, `/api/health`, `/widget.js`, `/api/widget/*` (domain-restricted via `widget_allowed_domains`, rate-limited, CORS scoped strictly to widget paths), `/api/webhooks/waha` (HMAC-verified), and `/api/auth/*` entry points.
- **Protected Studio trust zone:** All remaining `/api/*` routers run behind `Depends(get_workspace_context)` (fail-closed PostgreSQL opaque session + workspace membership + `Origin`/`X-Requested-With: XMLHttpRequest` CSRF checks on unsafe methods). Scope every DB query by `ctx.workspace_id`.
- **Feature gating:** Gate client-specific features (e.g., `channels_whatsapp`) with `Depends(require_entitlement("<feature_key>"))` backed by `workspaces.plan_tier` and `workspaces.entitlement_overrides` JSONB.

## WAHA Webhook & Background Task Invariants
- Verify `X-Webhook-Hmac` on the raw request body with `hmac.compare_digest` (`sha512` default; `sha256` supported).
- Deduplicate inbound messages durably in `whatsapp_processed_messages` (catch `IntegrityError`, rollback, return `{"status": "duplicate"}`).
- Ignore `fromMe`, groups (`@g.us`), `status@broadcast`, and newsletters (`@newsletter`). Resolve GOWS `@lid` senders via `_data.Info.SenderAlt` and `/api/{session}/lids/{lid}`.
- Inside `BackgroundTasks`, always open a fresh `AsyncSessionLocal()` session; never reuse the request-scoped `db` session.
- Keep `chat_service.py` strictly technical for `<kaio_lead>` output/stripping/upsert plumbing; never hardcode sales tone or escalation scripts in Python.

## Coding & Hygiene Rules
- Follow `antislop-code`: no decorative banner comments, no workflow narration, no comments that restate the next line. Add comments only for non-obvious invariants or protocol constraints.
- Use async SQLAlchemy sessions (`AsyncSession`) everywhere; never use synchronous DB calls inside FastAPI route handlers.
- Keep route handlers thin and explicit; validate payloads via Pydantic v2 schemas and return proper HTTP status codes (`404` when missing, `409` on duplicate names/slugs/non-empty folder deletes, `422` on validation failures).
- Whenever adding a new ORM table via Alembic migration, register it in `backend/tests/conftest.py` (`_DbBaseline`, `_snapshot_baseline`, and `_cleanup_since_baseline`) so pytest cleanup stays complete.
- Never commit `.env` or real cloud/LLM credentials; keep placeholder keys in `.env.example`.

## Verification & Maintenance Commands
```bash
# Start local Postgres + pgvector and WAHA (GOWS, loopback-only)
docker compose up -d

# Activate venv, run migrations, syntax-check, and run tests
cd backend
source .venv/bin/activate
alembic upgrade head
python -m compileall app
pytest

# Re-embed existing knowledge chunks after changing embedding provider/model
python -m app.scripts.reembed_knowledge

# Run API server (--host 0.0.0.0 is required so Dockerized kaio-waha reaches host.docker.internal:8000)
uvicorn app.main:app --reload --host 0.0.0.0 --port 8000
```
