# Kaio (Klaudsense AI Studio)

Multi-model chatbot engine and B2B operations console for PT. Klaudsense Era Solusi. Kaio unifies AI agent configuration, hierarchical pgvector RAG knowledge grounding, modular skill playbooks, live website chat widget delivery, and split-pane conversation inspection.

## Architecture & Tech Stack

- **Frontend:** React 19 + TypeScript + Vite (`frontend/`), Tailwind CSS v4, `react-router-dom`, `lucide-react` (`1.5px` strokes), `react-markdown` + `remark-gfm`. All data access sits behind `frontend/src/lib/api.ts`.
- **Backend:** FastAPI + Pydantic v2 + async SQLAlchemy 2.x + `asyncpg` (`backend/`), Alembic migrations, PyPDF ingestion.
- **Database & Vector Store:** PostgreSQL 16 with `pgvector` (`vector(1536)` with HNSW cosine index).
- **AWS Bedrock (Jakarta `ap-southeast-3`):**
  - **Default Chat LLM:** `bedrock/global.amazon.nova-2-lite-v1:0` via Bedrock `Converse` API (`bedrock-runtime`).
  - **Embeddings:** `bedrock/global.cohere.embed-v4:0` (`1536` dimensions) with asymmetric `input_type` (`search_document` for chunk ingestion, `search_query` for query retrieval).
  - **Additional Providers:** Google Gemini (`google/gemini-2.5-flash`, `google/gemini-embedding-001`) and OpenAI (`openai/gpt-4o-mini`, `openai/text-embedding-3-small`), plus a deterministic SHA-256 fallback vector when no embedding key is configured.

## Key UI & UX Conventions

- **Midnight-Obsidian Palette (`frontend/src/index.css`):** `#090B11` page canvas, `#11141E` sidebar and cards, `#0E111A` top bar, `#171B28` elevated/hover surfaces, `1px` `#23293D` borders (`#2E3650` on hover), and `#216CFD`–`#6F34FD` blue-violet brand CTAs (`.btn-brand`).
- **Borderless Inline Metadata:** Non-interactive metadata (model IDs, `TEXT · 1 chunk · 05 Dec 2026`, `● GROUNDED`, `● READY`, `PHASE 2`, timestamps, counts) renders as clean borderless monospace text separated by middle dots (`·`), never wrapped in bordered boxes or pills.
- **Standardized Interactions:**
  - Every destructive action confirms through `DeleteConfirmModal` (`frontend/src/components/ui/DeleteConfirmModal.tsx`), never `window.confirm()`.
  - Compact icon buttons use the `0ms`-delay hover-only portal `<Tooltip>` (`frontend/src/components/Tooltip.tsx`), never native `title=` attributes (sidebar nav items omit tooltips so the hover drawer never collides).
  - Folder and document moves use the recursive expandable `FolderTreePicker`.
  - Test Sandbox and Conversations render assistant Markdown via `MarkdownMessage` (`react-markdown` + `remark-gfm`) alongside persisted `created_at` timestamps.

## Local Setup

### 1. Start PostgreSQL (`pgvector`)

```bash
docker compose up -d
```

### 2. Configure & Run Backend

```bash
cd backend
cp .env.example .env
# Populate AWS_REGION=ap-southeast-3 and Bedrock credentials (AWS_BEARER_TOKEN_BEDROCK or IAM keys)
source .venv/bin/activate
pip install -r requirements.txt
alembic upgrade head
uvicorn app.main:app --reload --port 8000
```

### 3. Re-Embed Existing Knowledge Chunks (When Switching Embedding Models)

```bash
cd backend
source .venv/bin/activate
python -m app.scripts.reembed_knowledge
```

### 4. Configure & Run Frontend

```bash
cd frontend
npm install
npm run dev
```

Set `VITE_USE_MOCKS=true` in `frontend/.env` to run against the in-memory mock store instead of `http://localhost:8000`.

## Verification Commands

```bash
# Backend syntax & test suite
cd backend && source .venv/bin/activate
python -m compileall app
pytest

# Frontend typecheck & production build
cd frontend
npx tsc --noEmit
npm run build
```

## Documentation Index

- [AGENTS.md](AGENTS.md) & [backend/AGENTS.md](backend/AGENTS.md): engineering rules, directory maps, and response guidelines
- [DESIGN.md](DESIGN.md): color tokens, typography scale, layout spacing, and UI component rules
- [PRODUCT.md](PRODUCT.md): product positioning, operating mode, and MVP boundaries
- [docs/PRD-MVP.md](docs/PRD-MVP.md): MVP feature specifications and 6-route navigation map
- [docs/DATA-CONTRACT.md](docs/DATA-CONTRACT.md): canonical TypeScript interfaces and FastAPI API contracts
