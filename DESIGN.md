---
name: "Kaio — Klaudsense AI Studio"
description: "High-density, dark-mode B2B AI engineering console on midnight-obsidian surfaces with 1px structural borders and #216CFD-#6F34FD brand anchors."
---

## Overview

Kaio (Klaudsense AI Studio) is a high-density, dark-mode B2B AI engineering console built for technical teams configuring AI agents, knowledge sources, models, and modular skills. Visual hierarchy relies on deep obsidian surface contrast, crisp `1px` structural borders, and focused blue-to-violet brand anchors (`#216CFD` to `#6F34FD`).

## Colors

- **Surfaces:** Main canvas `#090B11`, sidebar and cards `#11141E`, top bar `#0E111A`, elevated/hover surfaces `#171B28`, active nav tint `#161F38`, user message bubble `#141B30`.
- **Borders:** Universal `1px solid #23293D` hairline borders (`--color-outline`) on cards, inputs, dividers, and tables, sharpening to `#2E3650` on hover.
- **Brand Anchors (`#216CFD` – `#6F34FD`):**
  - Primary action buttons (`+ Add agent`, `+ Add knowledge`, `+ Add skill`, `Save`, `Send`) use `.btn-brand` (`linear-gradient(135deg, #216CFD 0%, #6F34FD 100%)` with crisp white text, `1px solid rgba(111, 52, 253, 0.55)`, and subtle top inner highlight).
  - Top-right `Klaudsense Admin` workspace trigger stays neutral dark (`#11141E` fill, `#23293D` border, emerald status dot).
- **Sidebar Navigation (`208px` expanded / `64px` collapsed rail):**
  - Each row occupies a `40px` (`h-10`) slot with a `36px` (`h-9`) inner highlight.
  - **Inactive Hover:** Full-width edge-to-edge highlight (`bg-[#171B28] text-white`) across icon and label.
  - **Active Selection:** Borderless `bg-[#216CFD]/14` right-anchored label fill (or `36px × 36px` `rounded-md bg-[#216CFD]/14` icon backing in compact mode) paired with a crisp `#216CFD` icon highlight. Do not add purple borders or outlines around selected sidebar items.
- **Do's and Don'ts:**
  - DO reserve borders strictly for interactive controls (buttons, inputs) and structural containers (cards, dividers, tables, modals).
  - DO NOT wrap non-interactive metadata (model IDs, counts, source types, timestamps, status labels) in bordered pills or boxes.
  - DO NOT use neon outer glows, glassmorphism, backdrop blurs, gradient card backgrounds, rounded-pill nav buttons, or sparkle/magic AI icons.

```yaml
colors:
  primary: "#216CFD"
  primary-hover: "#1B5CE0"
  secondary: "#6F34FD"
  surface: "#090B11"
  sidebar: "#11141E"
  topbar: "#0E111A"
  card: "#11141E"
  elevated: "#171B28"
  outline: "#23293D"
  outline-hover: "#2E3650"
  active-nav: "#161F38"
  active-nav-border: "#2B3960"
  bubble-user: "#141B30"
  ink: "#F3F4F6"
  ink-muted: "#8B92A5"
  success: "#22C55E"
```

## Typography & Inline Metadata

**Inter** is used for UI headings, labels, navigation, and forms. **JetBrains Mono** is reserved for technical metadata: model IDs, section eyebrows, counts, timestamps, and status indicators. Icons use `lucide-react` at `1.5px` stroke.

- **Borderless Inline Metadata Rule:** Secondary metadata renders as clean borderless monospace text (`text-slate-400` / `tabular-nums`) separated by middle dots (`·`):
  - Agent card subtitle: `BEDROCK · GLOBAL.AMAZON.NOVA-2-LITE-V1:0`
  - Agent grounding/status labels: colored status dot + uppercase text (`● GROUNDED`, `● READY`, `● ACTIVE`, `● DRAFT`, `PHASE 2`) without a border box
  - Knowledge row metadata: `TEXT · 1 chunk · 05 Dec 2026`
  - Sticky detail header metadata: `model · temperature · timestamp`

```yaml
typography:
  display-kpi:
    fontFamily: "Inter"
    fontSize: 28px
    fontWeight: 600
    lineHeight: 34px
    letterSpacing: -0.5px
  headline-lg:
    fontFamily: "Inter"
    fontSize: 24px
    fontWeight: 600
    lineHeight: 32px
    letterSpacing: -0.4px
  title-lg:
    fontFamily: "Inter"
    fontSize: 16px
    fontWeight: 600
    lineHeight: 22px
    letterSpacing: -0.2px
  title-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 600
    lineHeight: 20px
  body-md:
    fontFamily: "Inter"
    fontSize: 14px
    fontWeight: 400
    lineHeight: 20px
  body-sm:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 400
    lineHeight: 18px
  label-md:
    fontFamily: "Inter"
    fontSize: 13px
    fontWeight: 500
    lineHeight: 18px
  mono-eyebrow:
    fontFamily: "JetBrains Mono"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.8px
  mono-meta:
    fontFamily: "JetBrains Mono"
    fontSize: 11px
    fontWeight: 500
    lineHeight: 16px
    letterSpacing: 0.4px
```

## Layout & Spacing

- Collapsible left sidebar (`208px` expanded / `w-52`, `64px` collapsed / `w-16` with hover-peek expansion, `1px` right border `#23293D`).
- `48px` top breadcrumb bar (`#0E111A` with `14px` micro-dot matrix and `110px` cursor-proximity mask, `1px` bottom border `#23293D`).
- Fluid main content (`#090B11`) on a `4px`/`8px` grid with 3-column summary strips (`AI Agents` and `Knowledge`) framed in `1px` `#23293D` cards (`#11141E`) with `divide-outline`.

## Shapes, Motion & Interactive Patterns

- **Shapes:** Corner radii stay within `4px`–`8px` (`rounded`, `rounded-md`, `rounded-lg`). Full-pill (`9999px`) buttons are forbidden; only `6px`–`8px` status dots are circular.
- **Motion:** Mechanical `100ms`–`150ms` `ease-out` transitions on hover borders and surfaces. Respects `prefers-reduced-motion`.
- **Destructive Actions:** Every delete action across Agents, Knowledge (folders and documents), and Skills opens the unified `DeleteConfirmModal` (`Escape` closing, loading lock, consistent red action button). Native `window.confirm()` is forbidden.
- **Tooltips:** Compact icon action buttons use the shared `0ms`-delay hover-only portal `<Tooltip>` (`src/components/Tooltip.tsx`, closes immediately on pointer leave/down/scroll/route change; no focus mount). Never use native `title=` attributes, and do not attach `<Tooltip>` to self-expanding sidebar navigation links (only `Collapse sidebar` uses it).
- **Nested Tree Pickers:** Folder selection modals (`Move Document`, parent folder moves) render `FolderTreePicker` with expandable chevrons, depth indentation, and a pinned `Root (No folder)` option.
- **Chat Rendering:** Test Sandbox and Conversation transcripts render assistant messages with `react-markdown` + `remark-gfm` (`MarkdownMessage`), single-line latency + formatted local `created_at` timestamps with full date-time `<Tooltip>` on hover.
