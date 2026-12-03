---
name: "Kaio — Klaudsense AI Studio"
description: "High-density, dark-mode B2B AI engineering console with crisp 1px hairline borders, flat surfaces, and Linear/Vercel precision."
---

## Overview

Kaio (Klaudsense AI Studio) is a high-density, dark-mode B2B AI engineering console designed for technical teams configuring AI agents, knowledge sources, models, and modular skills. The visual language prioritizes precision, legibility, and zero visual noise—modeled after Linear, Vercel, and Supabase.

## Colors

The palette is strictly dark-mode with lifted slate surfaces (`#10131A` canvas, `#131720` sidebar, `#171C26` cards, `#1D2330` elevated inputs/hover, `#191F2B` top bar) separated by crisp 1px hairline borders (`#262E3D`). Primary action blue (`#216CFD`) provides sharp, flat interactive focus, while subtle violet (`#6F34FD`) is reserved sparingly for minor AI status tags or secondary accents.

- **Surfaces:** Main canvas `#10131A`, sidebar `#131720`, top bar `#191F2B`, cards `#171C26`, elevated hover/inputs `#1D2330`.
- **Borders:** Universal 1px solid `#262E3D` hairline borders on all cards, inputs, dividers, and containers.
- **Sidebar Navigation (Hover vs. Active Selection):**
  - Every menu row occupies a fixed `40px` (`h-10`) vertical slot, while both the inactive hover bar and detached active tab render at a `36px` (`h-9`) height centered inside the slot.
  - **Inactive Hover:** Full-width edge-to-edge `36px` row highlight (`w-full h-9 group-hover:bg-[#1D2330] group-hover:text-white`) covering both the `#8A94A6` icon and label with zero inner box, keeping a tight `12px` icon-to-text gap (`pl-0` on the label).
  - **Active Selection:** Detached `36px`-tall (`h-9`) right-anchored text-only tab with intentional staggered label offset: the `#216CFD` icon stays outside on the left (`22px` left padding, `20px` icon box) on the plain `#131720` sidebar surface with no row-wide hover fill (in minimized `64px` mode, the active icon uses a `36px × 36px` `#182338` `rounded-[6px]` highlight). A `10px` gap separates the icon from the tab's left border, plus `16px` inner left padding (`26px` total icon-to-text offset, intentionally indented further right than inactive labels) inside a right-anchored container (`#182338` fill, `1px solid #262E3D` border on top/left/bottom, `6px` left radius) flush to the sidebar's right border. Do not align active and inactive text labels vertically.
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
  surface: "#10131A"
  surface-sidebar: "#131720"
  surface-topbar: "#191F2B"
  surface-card: "#171C26"
  surface-elevated: "#1D2330"
  on-surface: "#F3F4F6"
  on-surface-muted: "#8B92A5"
  outline: "#262E3D"
  active-nav: "#182338"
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

A fixed-sidebar desktop console shell: 240px collapsible left sidebar (`#131720`, 1px right border `#262E3D`, 64px hover-peek rail when collapsed), 48px top breadcrumb bar (`#191F2B` with a `14px` micro-dot matrix and crisp `110px` cursor-proximity dot-illumination mask, zero blur/glow, active within `110px` of the top viewport edge; `1px` bottom border `#262E3D`), and a fluid main content area padded at `24px`–`32px` on a strict 4px/8px grid.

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

Strictly flat. Hierarchy is established through subtle surface value steps (`#10131A` -> `#131720` -> `#171C26` -> `#1D2330`) and crisp 1px `#262E3D` hairline borders. Drop shadows, outer glows, and backdrop blurs are forbidden.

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
