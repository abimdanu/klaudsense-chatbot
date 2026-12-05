# AGENTS.md — Kaio Backend

## Stack & Environment
- **Python:** 3.11+ inside an isolated virtual environment at `backend/.venv`.
- **Framework:** FastAPI + Pydantic v2 + `pydantic-settings`.
- **Database:** PostgreSQL 16 with `pgvector` (`Vector(1536)` with HNSW cosine index), async SQLAlchemy 2.x, `asyncpg`, and Alembic (`alembic upgrade head`).
- **AWS Bedrock (Jakarta `ap-southeast-3`):**
  - **Chat LLM:** `bedrock/global.amazon.nova-2-lite-v1:0` invoked via Bedrock `Converse` API (`boto3` `bedrock-runtime`). Google Gemini (`google/gemini-2.5-flash`) and OpenAI (`openai/gpt-4o-mini`) are also supported.
  - **Embeddings:** `bedrock/global.cohere.embed-v4:0` (`1536` dimensions), using asymmetric `input_type="search_document"` on chunk ingestion/re-embedding and `input_type="search_query"` on retrieval.
- **Schema Authority:** Request and response models in `app/schemas.py` must mirror `../docs/DATA-CONTRACT.md`.

## Coding & Hygiene Rules
- Follow `antislop-code`: no decorative banner comments, no workflow narration, no comments that restate the next line. Add comments only for non-obvious invariants or protocol constraints.
- Use async SQLAlchemy sessions (`AsyncSession`) everywhere; never use synchronous DB calls inside FastAPI route handlers.
- Keep route handlers thin and explicit; validate payloads via Pydantic v2 schemas and return proper HTTP status codes (`404` when missing, `409` on duplicate names/slugs/non-empty folder deletes, `422` on validation failures).
- Never commit `.env` or real cloud/LLM credentials; keep placeholder keys in `.env.example`.

## Verification & Maintenance Commands
```bash
# Start local Postgres + pgvector
docker compose up -d

# Activate venv, run migrations, syntax-check, and run tests
cd backend
source .venv/bin/activate
alembic upgrade head
python -m compileall app
pytest

# Re-embed existing knowledge chunks after changing embedding provider/model
python -m app.scripts.reembed_knowledge

# Run API server
uvicorn app.main:app --reload --port 8000
```
