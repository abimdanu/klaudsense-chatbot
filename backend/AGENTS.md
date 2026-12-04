# AGENTS.md — Kaio Backend

## Stack & Environment
- **Python:** 3.11+ inside an isolated virtual environment at `backend/.venv`.
- **Framework:** FastAPI + Pydantic v2 + `pydantic-settings`.
- **Database:** PostgreSQL 16 with `pgvector` (`Vector(1536)`), async SQLAlchemy 2.x, and `asyncpg`.
- **Schema Authority:** All request and response models in `app/schemas.py` must mirror `../docs/DATA-CONTRACT.md`.

## Coding & Hygiene Rules
- Follow `antislop-code`: no decorative banner comments, no workflow narration, no comments that restate the next line. Add comments only for non-obvious invariants or protocol constraints.
- Use async SQLAlchemy sessions (`AsyncSession`) everywhere; never use synchronous DB calls inside FastAPI route handlers.
- Keep route handlers thin and explicit; validate payloads via Pydantic v2 schemas and return proper HTTP status codes (`404` when a resource ID does not exist).
- Never commit `.env` or real cloud/LLM credentials; keep placeholder keys in `.env.example`.

## Verification Commands
```bash
# Start local Postgres + pgvector
docker compose up -d

# Activate venv and syntax-check
cd backend
source .venv/bin/activate
python -m compileall app

# Run API server
uvicorn app.main:app --reload --port 8000
```
