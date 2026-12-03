# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

PT. Klaudsense Era Solusi technical and admin teams configuring multi-model AI agents, managing knowledge bases and skill playbooks, testing responses, and deploying website chat widgets.

## Product Purpose

Provide a model-agnostic B2B AI chatbot studio (**Kaio**) that unifies agent configuration (AWS Bedrock, Google Gemini, OpenAI), knowledge grounding, modular skills, sandbox testing, and live web-widget inbox monitoring in one high-density console.

## Positioning

A technical, multi-provider AI operations console built for direct engineering control (explicit default/fallback models, temperature presets, per-agent knowledge/skill toggles, and source-cited sandbox testing) rather than a consumer no-code bot builder.

## Operating Context

- **Mode:** Operate (high-density technical engineering console; precision, scanability, and restraint outrank decoration).
- **Source Specs:** `docs/PRD-MVP.md` (locked MVP scope and 6 routes), `docs/DATA-CONTRACT.md` (canonical TypeScript schemas and REST contracts), `DESIGN.md` (visual tokens), and `AGENTS.md` (engineering rules).

## Capabilities and Constraints

- **Stack:** React, TypeScript (Vite), `react-router-dom`, Tailwind CSS, `lucide-react` (1.5px stroke), with data access isolated behind `src/lib/api.ts`.
- **MVP Boundaries:** No auth/RBAC, no drag-and-drop flow builder, no live MCP execution, no CRM/tags/human takeover.

## Brand Commitments

- **Identity:** Kaio (Klaudsense AI Studio), dark-first technical console (`#10131A` canvas, `#171C26` cards, `1px solid #262E3D` hairlines, `6px–8px` radius, `#216CFD` primary blue, `#6F34FD` subtle secondary accent).
- **Typography:** `Inter` for UI/headings and `JetBrains Mono` for technical metadata, model IDs, and uppercase eyebrows.
- **Hard Bans:** Zero pill navs, zero drop shadows, zero glassmorphism, zero gradient card backgrounds, zero sparkle AI icons.
- **Voice:** Concise, technical, direct; Title Case headings, uppercase monospace eyebrows, `KEY · Value` metadata rows.

## Product Principles

1. **Precision over ornament:** Flat surface steps and 1px hairline borders establish all hierarchy.
2. **Explicit model control:** Expose provider/model IDs, fallback routing, temperature presets, and RAG citations clearly.
3. **Strict MVP scope:** Keep every route and control functional within `docs/PRD-MVP.md` and `docs/DATA-CONTRACT.md`.
