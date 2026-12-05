# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

PT. Klaudsense Era Solusi technical and admin teams configuring multi-model AI agents, managing hierarchical knowledge bases and skill playbooks, testing grounded responses, and deploying website chat widgets.

## Product Purpose

Provide a model-agnostic B2B AI chatbot studio (**Kaio**) that unifies agent configuration (AWS Bedrock in Jakarta `ap-southeast-3` with `bedrock/global.amazon.nova-2-lite-v1:0` and `bedrock/global.cohere.embed-v4:0`, Google Gemini, OpenAI), pgvector RAG grounding, modular skills, sandbox testing, and live web-widget inbox monitoring in one high-density console.

## Positioning

A technical, multi-provider AI operations console built for direct engineering control (explicit default/fallback models, temperature presets, folder/document RAG overrides, per-agent skill toggles, and source-cited sandbox testing) rather than a consumer no-code bot builder.

## Operating Context

- **Mode:** Operate (high-density technical engineering console; precision, scanability, and restraint outrank decoration).
- **Source Specs:** `docs/PRD-MVP.md` (locked MVP scope and 6 routes), `docs/DATA-CONTRACT.md` (canonical TypeScript schemas and REST contracts), `DESIGN.md` (visual tokens and component conventions), and `AGENTS.md` (engineering rules).

## Capabilities and Constraints

- **Stack:** React 19, TypeScript (Vite), `react-router-dom`, Tailwind CSS v4, `lucide-react` (`1.5px` stroke), `react-markdown` + `remark-gfm`, with data access isolated behind `src/lib/api.ts`; FastAPI, async SQLAlchemy 2.x, PostgreSQL 16 + `pgvector` (`vector(1536)`).
- **MVP Boundaries:** No auth/RBAC, no drag-and-drop flow builder, no live MCP execution, no CRM/tags/human takeover.

## Brand Commitments

- **Identity:** Kaio (Klaudsense AI Studio), dark-first technical console (`#090B11` canvas, `#11141E` sidebar/cards, `#171B28` elevated surfaces, `1px solid #23293D` structural borders, `4px–8px` radius, `#216CFD`–`#6F34FD` blue-to-violet brand CTAs).
- **Typography:** `Inter` for UI/headings and `JetBrains Mono` for technical metadata, model IDs, and uppercase eyebrows. Non-interactive metadata renders as borderless inline monospace text separated by middle dots (`·`).
- **Hard Bans:** Zero pill navs, zero bordered metadata boxes/pills, zero drop-shadow card stacks, zero glassmorphism, zero native `window.confirm()` or browser `title=` tooltips, zero sparkle AI icons.
- **Voice:** Concise, technical, direct; Title Case headings, uppercase monospace eyebrows, `KEY · Value` metadata rows.

## Product Principles

1. **Precision over ornament:** High-contrast midnight-obsidian surfaces, `1px` borders, and borderless inline monospace metadata keep scanability sharp.
2. **Explicit model control:** Expose provider/model IDs, fallback routing, temperature presets, and scored RAG citations clearly.
3. **Strict MVP scope:** Keep every route and control functional within `docs/PRD-MVP.md` and `docs/DATA-CONTRACT.md`.
