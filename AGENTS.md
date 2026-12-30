# AGENTS.md — Kaio (Klaudsense AI Studio)

## Project Overview
Kaio is a multi-model, custom-built chatbot engine and platform for PT. Klaudsense Era Solusi.
Current milestone: **Monday MVP** (Admin Dashboard + Embeddable Website Chat Widget + Backend API).

## Required Reading (Read Before Editing Code)
1. `docs/DECISIONS.md` — Locked architecture decisions and rationale (read before changing auth, channels, chat plumbing, LLM routing, or UI guards).
2. `DESIGN.md` — Visual tokens, midnight-obsidian palette, inline metadata rules, and interaction standards.
3. `docs/PRD-MVP.md` — Locked feature scope, 6 routes, and explicit Phase 2 exclusions.
4. `docs/DATA-CONTRACT.md` — Canonical TypeScript interfaces and REST API contracts.

## Active Cloud & Vector Stack
- **AWS Region:** `ap-southeast-3` (Jakarta) via Bedrock `Converse` / `invoke_model` APIs.
- **Default Chat LLM:** `bedrock/global.amazon.nova-2-lite-v1:0` (also supports Google Gemini and OpenAI).
- **Embeddings:** `bedrock/global.cohere.embed-v4:0` (`1536` dimensions, asymmetric `search_document` on ingestion and `search_query` on retrieval) stored in PostgreSQL `pgvector` (`vector(1536)`).

## Frontend Tech Stack & Conventions
- **Framework:** React + TypeScript (Vite), `react-router-dom`, `react-markdown` + `remark-gfm`.
- **Styling:** Tailwind CSS v4 (`#090B11` canvas, `#11141E` panels, `#171B28` hover/elevated, `1px` `#23293D` borders, `#216CFD`–`#6F34FD` `.btn-brand` primary CTAs).
- **Icons:** `lucide-react` (clean 1.5px stroke line icons only; never use generic sparkle/magic AI icons). Vendor/provider logos use local SVG assets in `frontend/public/vendors/` via `ModelProviderIcon` (no hand-drawn brand paths, no external CDN hotlinks).
- **UI Consistency Rules:**
  - Render non-interactive metadata (model IDs, counts, source types, timestamps, status labels) as borderless inline monospace text separated by middle dots (`·`)—never in bordered boxes or pills.
  - Route every destructive action (deletes, WhatsApp disconnect) through `DeleteConfirmModal` with type-to-confirm (`confirm` keyword by default); never use `window.confirm()`.
  - Use the `0ms`-delay hover-only portal `<Tooltip>` on compact icon buttons (never native `title=` attributes, and never on sidebar nav links).
  - Use `FolderTreePicker` for nested folder selection; render assistant replies in Test Sandbox/Conversations via `MarkdownMessage` with `created_at` timestamps.
- **State & Data:** Keep all data access behind `src/lib/api.ts`. Auth state lives in `components/auth/AuthProvider.tsx` with `RouteGuards.tsx`.

## Directory Structure (`frontend/`)
```text
frontend/
├── public/
│   ├── kaio-logomark.svg
│   └── vendors/             # Local LLM vendor SVGs (amazon, claude, deepseek, gemini, grok, meta, minimax, mistral, moonshot, openai, qwen, zai)
├── src/
│   ├── components/
│   │   ├── Tooltip.tsx      # 0ms hover-only portal tooltip
│   │   ├── RichSelect.tsx   # Custom dropdown selector
│   │   ├── agents/          # AgentCard, AgentOverviewTab, SystemPromptTab, KnowledgeTab, SkillsTab, McpTab, AgentEmbedTab, AgentLeadsTab, LeadChatModal, TestChatDrawer
│   │   ├── auth/            # AuthProvider, RouteGuards
│   │   ├── knowledge/       # FolderTreePicker
│   │   ├── layout/          # AppShell, CollapsibleSidebar, TopBar, UnsavedChangesContext
│   │   ├── skills/          # SkillLinkedAgentsTab, SkillPreviewModal
│   │   └── ui/              # DeleteConfirmModal (type-to-confirm), ConfirmUnsavedModal, DangerZone, MarkdownMessage, ModelProviderIcon, ToggleSwitch, SegmentedControl, EmptyState, SourceStatusDot, ToastProvider
│   ├── pages/               # LoginPage, AgentsListPage, AgentDetailPage, KnowledgePage, KnowledgeDetailPage, SkillsPage, SkillDetailPage, ModelsPage, ConversationsPage, ChannelsPage (Web Widget + WhatsApp panel)
│   ├── types/               # Exact mirrors of docs/DATA-CONTRACT.md
│   ├── utils/               # format.ts, knowledgeTree.ts
│   ├── mocks/               # seed.ts (in-memory mock store for VITE_USE_MOCKS=true)
│   └── lib/                 # api.ts (swappable mock/live HTTP client)
```

## Long-Term Engineering Rules
- Every new feature or bug fix must include at least one automated regression test (`pytest` for backend; `npx tsc --noEmit` + `npm run build` for frontend).
- Never mutate production DB schema manually. Always add an Alembic migration and register new ORM tables in `backend/tests/conftest.py` baseline snapshot and cleanup.
- Keep files modular. Split new domains into dedicated routers, services, and components instead of growing monolithic files.

## Active Skills & Boundaries
- **Frontend UI / Styling:** Follow `DESIGN.md` and Impeccable (`Operate` mode: precision, high scanability, restraint).
- **Code & Copy Hygiene:** Apply `antislop-code` across both `frontend/` and `backend/` (no redundant AI comments) and `antislop-copywriting` for all UI labels and empty states.

## Response Format
- Keep every reply short, scannable, and human-readable.
- Use concise bullet points—avoid walls of text, narration, or repeating my prompt back to me.
- Structure task updates strictly as:
  - **Done:** 1–3 short bullets (files created/edited + what changed)
  - **Checks:** pass/fail status of `tsc` / `build` / `lint`
  - **Check by Eye:** what mechanisms/design update should be verified by me (human)
  - **Next / Questions:** only blockers or decisions needed (omit if none)

<!-- antislop:start -->
## antislop
For UI, copy, people, mobile layout, code comments, or a pixel clone from a reference, read these installed skill files directly (use these paths even if a same-named global skill exists):
- Core filter, always on: `antislop`: `.agents/skills/antislop/SKILL.md`
- Code comments: `antislop-code`: `.agents/skills/antislop-code/SKILL.md`
- Copy & text: `antislop-copywriting`: `.agents/skills/antislop-copywriting/SKILL.md`
Before starting, follow the core's "Two Usage Modes" section in strict order: explicit session instruction first, then global preference, then ask. A session instruction always wins. For a resolved mode, say `antislop active: <mode> (session override).` or `antislop active: <mode> (global preference).` once before presenting findings or making edits, using the actual mode and source. Acknowledging the user's request without naming the source does not replace this notice.
Only an explicit choice of antislop during or after selects a session mode. A request to review, audit, or avoid file edits does not select a mode; read the global preference in that case. Another skill's mode does not select antislop's mode.
If the mode is unresolved, ask during/after and end the response; wait for the answer before any UI review, planning, or concept. For read-only tasks, put the active-mode notice only at the start of the final answer, never in progress messages. For editing tasks, announce before the first edit and omit it from the final answer.
To update antislop later: `npx antislop-ai --update`, or run `npx antislop-ai` and pick Overwrite them.
<!-- antislop:end -->
