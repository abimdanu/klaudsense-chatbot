# GEMINI.md — Kaio (Klaudsense AI Studio)

Read [AGENTS.md](AGENTS.md), [DESIGN.md](DESIGN.md), [docs/PRD-MVP.md](docs/PRD-MVP.md), [docs/DATA-CONTRACT.md](docs/DATA-CONTRACT.md), and [backend/AGENTS.md](backend/AGENTS.md) before editing code.

## Core Architecture & Design Summary
- **AWS Bedrock (`ap-southeast-3` Jakarta):** Default Chat LLM is `bedrock/global.amazon.nova-2-lite-v1:0` (Bedrock `Converse` API); embeddings use `bedrock/global.cohere.embed-v4:0` (`1536` dims, `search_document` for ingestion vs. `search_query` for retrieval) backed by PostgreSQL `pgvector` (`vector(1536)`).
- **Theme & UI Rules:** `#090B11` canvas, `#11141E` sidebar/cards, `1px` `#23293D` structural borders (`#2E3650` hover), and `#216CFD`–`#6F34FD` gradient CTAs (`.btn-brand`). Render non-interactive metadata as borderless inline monospace text separated by middle dots (`·`)—never bordered pills/boxes. Route every delete action through `DeleteConfirmModal`, use hover-only `0ms` `<Tooltip>` on compact icon buttons (never on sidebar links or native `title=`), use `FolderTreePicker` for nested folder selection, and render assistant Markdown via `MarkdownMessage` (`react-markdown` + `remark-gfm`) with persisted `created_at` timestamps.
- **Checks:** Backend `cd backend && alembic upgrade head && python -m compileall app && pytest`; Frontend `cd frontend && npx tsc --noEmit && npm run build`.

<!-- antislop:start -->
## antislop
For UI, copy, people, mobile layout, code comments, or a pixel clone from a reference, read these installed skill files directly (use these paths even if a same-named global skill exists):
- Core filter, always on: `antislop`: `.gemini/skills/antislop/SKILL.md`
- Code comments: `antislop-code`: `.gemini/skills/antislop-code/SKILL.md`
- Copy & text: `antislop-copywriting`: `.gemini/skills/antislop-copywriting/SKILL.md`
Before starting, follow the core's "Two Usage Modes" section in strict order: explicit session instruction first, then global preference, then ask. A session instruction always wins. For a resolved mode, say `antislop active: <mode> (session override).` or `antislop active: <mode> (global preference).` once before presenting findings or making edits, using the actual mode and source. Acknowledging the user's request without naming the source does not replace this notice.
Only an explicit choice of antislop during or after selects a session mode. A request to review, audit, or avoid file edits does not select a mode; read the global preference in that case. Another skill's mode does not select antislop's mode.
If the mode is unresolved, ask during/after and end the response; wait for the answer before any UI review, planning, or concept. For read-only tasks, put the active-mode notice only at the start of the final answer, never in progress messages. For editing tasks, announce before the first edit and omit it from the final answer.
To update antislop later: `npx antislop-ai --update`, or run `npx antislop-ai` and pick Overwrite them.
<!-- antislop:end -->
