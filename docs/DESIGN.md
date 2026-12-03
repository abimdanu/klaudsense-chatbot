---
name: "Kaio — Klaudsense AI Studio"
description: "High-density, dark-mode B2B AI engineering console with crisp 1px hairline borders, flat surfaces, and Linear/Vercel precision."
---

## Overview

Kaio (Klaudsense AI Studio) is a high-density, dark-mode B2B AI engineering console designed for technical teams configuring AI agents, knowledge sources, models, and modular skills. The visual language prioritizes precision, legibility, and zero visual noise—modeled after Linear, Vercel, and Supabase.

## Colors

The palette is strictly dark-mode with deep neutral surfaces (`#0B0D12` canvas, `#0E1117` sidebar, `#11141B` cards, `#161A23` elevated inputs/hover) separated by crisp 1px hairline borders (`#1F2430`). Primary action blue (`#216CFD`) provides sharp, flat interactive focus, while subtle violet (`#6F34FD`) is reserved sparingly for minor AI status tags or secondary accents.

- **Surfaces:** Main canvas `#0B0D12`, sidebar `#0E1117`, cards `#11141B`, elevated hover/inputs `#161A23`.
- **Borders:** Universal 1px solid `#1F2430` hairline borders on all cards, inputs, dividers, and containers.
- **Active Navigation:** Flat `#131C2E` fill, `#1F2D4A` 1px border, and a sharp 3px solid `#216CFD` left indicator bar.
- **Do's and Don'ts:**
  - DO use flat solid fills and 1px hairline borders for all hierarchy.
  - DO NOT use neon outer glows, glassmorphism, backdrop blurs, purple/blue gradient card backgrounds, or drop shadows.
  - DO NOT use rounded pill navigation buttons.

```yaml
colors:
  primary: "#216CFD"
  primary-hover: "#1B5CE0"
  on-primary: "#FFFFFF"
  secondary: "#6F34FD"
  on-secondary: "#FFFFFF"
  surface: "#0B0D12"
  surface-sidebar: "#0E1117"
  surface-card: "#11141B"
  surface-elevated: "#161A23"
  on-surface: "#F3F4F6"
  on-surface-muted: "#8B92A5"
  outline: "#1F2430"
  active-nav: "#131C2E"
  active-nav-border: "#1F2D4A"
  success: "#22C55E"
```

## Typography

Pure **Inter** is used for all UI labels, headings, navigation, and forms. **JetBrains Mono** is used exclusively for technical metadata: model IDs, timestamps, counts, monogram badges, and uppercase section eyebrows. All icons are crisp 1.5px-stroke inline SVGs; never use generic sparkle AI icons.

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
  label-sm:
    fontFamily: "Inter"
    fontSize: 11px
    fontWeight: 600
    lineHeight: 16px
    letterSpacing: 0.6px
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

A fixed-sidebar desktop console shell: 240px collapsible left sidebar (`#0E1117`, 1px right border `#1F2430`), 48px top breadcrumb bar (`1px` bottom border `#1F2430`), and a fluid main content area padded at `24px`–`32px` on a strict 4px/8px grid.

```yaml
spacing:
  gutter-xs: 4px
  gutter-sm: 8px
  gutter-md: 16px
  gutter-lg: 24px
  gutter-xl: 32px
  section: 24px
  page-margin: 32px
```

## Elevation & Depth

Strictly flat. Hierarchy is established through subtle surface value steps (`#0B0D12` -> `#0E1117` -> `#11141B` -> `#161A23`) and crisp 1px `#1F2430` hairline borders. Drop shadows, outer glows, and backdrop blurs are forbidden.

## Shapes

Technical rectangular geometry with corner radii strictly constrained to `6px`–`8px` across buttons, cards, inputs, badges, and navigation items. Full-pill (`9999px`) navigation buttons are forbidden; only tiny 6px–8px online status dots may be circular.

```yaml
rounded:
  sm: 4px
  DEFAULT: 6px
  md: 6px
  lg: 8px
  full: 9999px
```

## Motion & Micro-interaction

Immediate, mechanical transitions (`100ms`–`150ms` `ease-out`) on hover borders and background color shifts. Nothing bounces, loops, or glows.

```yaml
motion:
  state-change:
    duration: 100ms
    delay: 0ms
    timingFunction: ease-out
  surface-enter:
    duration: 150ms
    delay: 0ms
    timingFunction: cubic-bezier(0.2, 0, 0, 1)
```

## Voice & Content Strategy

Concise, technical, and direct. Headings use Title Case (`AI Agents`, `Klaudsense Sales Advisor`), section eyebrows and model identifiers use uppercase `JetBrains Mono` (`CONFIGURE`, `BEDROCK · ANTHROPIC.CLAUDE-HAIKU-4-5`), and metadata rows use `KEY · Value` formatting (`UPDATED · 02 Dec 2026`).

## Components

Component implementations live as individual HTML sticker sheet files in
`components/`. Each file contains the canonical, styled HTML components with
`<!-- COMPONENT: name -->` comment markers. Read each file before use.

- **Button** → `@components/button.html` — `button-primary`, `button-icon`, `button-with-icon`
- **Card** → `@components/card.html` — `card-elevated`, `card-action`, `card-interactive`, `card-interactive-2`
- **Input Field** → `@components/input-field.html` — `input-field-text`, `input-field-icon`
- **Typography** → `@components/typography.html` — `typography-display`, `typography-body`, `typography-label`
