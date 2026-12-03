# AGENTS.md — Kaio (Klaudsense AI Studio)

## Project Overview
Kaio is a multi-model, custom-built chatbot engine and platform for PT. Klaudsense Era Solusi.
Current milestone: **Monday MVP** (Admin Dashboard + Embeddable Website Chat Widget + Backend API).

## Required Reading (Read Before Editing Code)
1. `docs/DESIGN.md` — Visual tokens, typography, surfaces, and anti-slop rules.
2. `docs/PRD-MVP.md` — Locked feature scope, routes, and explicit Phase 2 exclusions.
3. `docs/DATA-CONTRACT.md` — Canonical TypeScript interfaces and REST API contracts.

## Frontend Tech Stack
- **Framework:** React + TypeScript (Vite)
- **Routing:** `react-router-dom`
- **Styling:** Tailwind CSS (dark-first, technical console aesthetic)
- **Icons:** `lucide-react` (clean 1.5px stroke line icons only; never use generic sparkle/magic AI icons)
- **State & Data:** Keep all data access behind `src/lib/api.ts`.


## Directory Structure (`frontend/`)
```text
frontend/
├── public/
│   └── kaio-logomark.svg
├── src/
│   ├── components/
│   │   ├── layout/          # AppShell, CollapsibleSidebar, TopBar
│   │   ├── agents/          # AgentCard, AgentOverviewTab, SystemPromptTab, KnowledgeTab, SkillsTab, McpTab, TestChatDrawer
│   │   └── ui/              # Flat inputs, toggle switches, segmented buttons, hairline cards
│   ├── pages/               # AgentsListPage, AgentDetailPage, KnowledgePage, SkillsPage, ModelsPage, ConversationsPage, ChannelsPage
│   ├── types/               # Exact mirrors of docs/DATA-CONTRACT.md
│   ├── mocks/               # seed.ts (in-memory mock store for FE-01 to FE-03)
│   └── lib/                 # api.ts (swappable mock/live HTTP client)
```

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
