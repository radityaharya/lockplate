---
name: OpenBao Studio
description: Dense, calm, dark-first control plane for a stock OpenBao server — the env matrix is the product.
colors:
  canvas: 'oklch(0.215 0 0)'
  sidebar: 'oklch(0.19 0 0)'
  surface: 'oklch(0.235 0 0)'
  surface-elevated: 'oklch(0.265 0 0)'
  surface-hover: 'oklch(0.29 0 0)'
  row: 'oklch(0.235 0 0)'
  row-hover: 'oklch(0.255 0 0)'
  hairline: 'oklch(1 0 0 / 0.075)'
  hairline-strong: 'oklch(1 0 0 / 0.13)'
  ink: 'oklch(0.93 0 0)'
  ink-muted: 'oklch(0.74 0 0)'
  ink-subtle: 'oklch(0.65 0 0)'
  vault-green: 'oklch(0.74 0.15 158)'
  vault-green-ink: 'oklch(0.18 0.03 158)'
  signal-red: 'oklch(0.66 0.19 25)'
  signal-amber: 'oklch(0.8 0.14 85)'
  signal-blue: 'oklch(0.72 0.11 245)'
  env-dev: 'oklch(0.74 0.15 158)'
  env-staging: 'oklch(0.8 0.14 85)'
  env-prod: 'oklch(0.66 0.19 25)'
typography:
  page-title:
    fontFamily: 'IBM Plex Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '1.5rem'
    fontWeight: 600
    lineHeight: 1.33
    letterSpacing: '-0.015em'
  section-title:
    fontFamily: 'IBM Plex Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.875rem'
    fontWeight: 500
    lineHeight: 1.57
  body:
    fontFamily: 'IBM Plex Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.8125rem'
    fontWeight: 400
    lineHeight: 1.54
  label:
    fontFamily: 'IBM Plex Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.75rem'
    fontWeight: 500
    lineHeight: 1.33
  meta:
    fontFamily: 'IBM Plex Sans, ui-sans-serif, system-ui, sans-serif'
    fontSize: '0.6875rem'
    fontWeight: 400
    lineHeight: 1.45
  data:
    fontFamily: 'JetBrains Mono Variable, JetBrains Mono, ui-monospace, monospace'
    fontSize: '0.8125rem'
    fontWeight: 400
    lineHeight: 1.54
rounded:
  sm: '4px'
  md: '6px'
  lg: '8px'
  full: '9999px'
spacing:
  1: '4px'
  2: '8px'
  3: '12px'
  4: '16px'
  6: '24px'
  8: '32px'
components:
  button-primary:
    backgroundColor: 'oklch(0.74 0.15 158 / 0.1)'
    textColor: '{colors.vault-green}'
    rounded: '{rounded.md}'
    height: '32px'
    padding: '0 12px'
  button-secondary:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.md}'
    height: '32px'
    padding: '0 12px'
  button-ghost:
    backgroundColor: 'transparent'
    textColor: '{colors.ink-muted}'
    rounded: '{rounded.md}'
    height: '32px'
    padding: '0 8px'
  button-pill:
    backgroundColor: 'transparent'
    textColor: '{colors.ink}'
    rounded: '{rounded.full}'
    height: '32px'
    padding: '0 14px'
  input:
    backgroundColor: '{colors.surface}'
    textColor: '{colors.ink}'
    rounded: '{rounded.md}'
    height: '32px'
    padding: '0 10px'
  table-header:
    backgroundColor: '{colors.surface-elevated}'
    textColor: '{colors.ink-muted}'
    typography: '{typography.label}'
    height: '40px'
  table-row:
    backgroundColor: '{colors.row}'
    textColor: '{colors.ink}'
    typography: '{typography.data}'
    height: '40px'
  sidebar-item:
    backgroundColor: 'transparent'
    textColor: '{colors.ink-muted}'
    rounded: '{rounded.md}'
    height: '32px'
    padding: '0 8px'
  sidebar-item-active:
    backgroundColor: '{colors.surface-hover}'
    textColor: '{colors.ink}'
  dialog:
    backgroundColor: '{colors.surface-elevated}'
    textColor: '{colors.ink}'
    rounded: '{rounded.lg}'
---

# Design System: OpenBao Studio

## Overview

**Creative North Star: "The Spreadsheet in the Vault"**

OpenBao Studio is an instrument, not a showcase. Its centre of gravity is one surface — an application's secrets laid out as a spreadsheet, one column per environment — and every other screen borrows that surface's discipline: hairline-ruled tables, monospace data, quiet neutral chrome, and colour spent only where it carries meaning (which environment, what changed, what's wrong). The reference is Phase Enterprise's secret matrix (`docs/design/reference-phase.png`): matte charcoal, a thin coloured rule over each environment column, numbered rows, and controls that only appear when the pointer asks for them.

Density is a feature. Engineers come here mid-task with a terminal open beside it; the UI should let them scan forty keys across three environments without scrolling the eye past decoration. Calm comes from removing, not adding: no hero blocks, no KPI tiles, no icon tiles, no eyebrow labels, no glows, no gradients, no glass. When a screen feels empty, it gets better data or less chrome — never ornament.

The previous build is the anti-reference: emerald solid-fill CTAs, tinted logo squares beside every heading, uppercase micro-labels, badge-stacked rows, health-score gauges, nested bordered cards, and marketing subtitles under every title.

**Key Characteristics:**

- Neutral charcoal greys with zero hue; one green accent used for primary actions, focus, the active tab and "on" switches only.
- Environment colour appears only as 2px column rules and 6px dots, always beside the env name.
- IBM Plex Sans for UI, JetBrains Mono for every key, value, path, ID, version, TTL and code sample.
- 40px rows, 32px controls, 13px body. Hairlines, not boxes.
- Row actions on hover; nothing interactive shouts at rest.

## Colors

Restrained: a seven-step neutral ramp carries 95% of the interface; four signal hues carry meaning.

### Primary

- **Vault Green** (oklch(0.74 0.15 158)): primary action text + 10% tint fill, focus rings (at 20–50% alpha), active page-tab underline, switch "on" thumb, success state, and the `development` env. Never a large solid fill.

### Neutral

- **Canvas** (oklch(0.215 0 0)): main pane background.
- **Sidebar** (oklch(0.19 0 0)): navigation rail, one step darker than canvas.
- **Surface / Row** (oklch(0.235 0 0)): inputs, table bodies, cards.
- **Surface Elevated** (oklch(0.265 0 0)): table header row, menus, popovers, dialogs, sheets.
- **Surface Hover** (oklch(0.29 0 0)): hover and selected states for items and nav.
- **Hairline** (white 7.5%) and **Hairline Strong** (white 13%): every divider and border.
- **Ink** (oklch(0.93 0 0)), **Ink Muted** (oklch(0.74 0 0)), **Ink Subtle** (oklch(0.65 0 0)): text. Subtle is the floor — it clears 4.5:1 on canvas, surface and elevated. Nothing dimmer is allowed for text.

### Signals

- **Signal Red** (oklch(0.66 0.19 25)): destructive, error, `production` env, "differs" status.
- **Signal Amber** (oklch(0.8 0.14 85)): warning, staged/unsaved edits, `staging` env, "missing in some env".
- **Signal Blue** (oklch(0.72 0.11 245)): informational only (rare).

### Named Rules

**The Meaning-Only Colour Rule.** If removing a colour loses no information, remove it. Tags, type chips, app icons and section headings are neutral.

**The Never-Alone Rule.** Colour never carries information by itself: env colour sits beside the env name; status dots have a tooltip or adjacent text.

## Typography

**UI Font:** IBM Plex Sans (400/500/600), self-hosted via Fontsource. Engineered, slightly technical, very legible at 12–13px.
**Data Font:** JetBrains Mono Variable, self-hosted. Ligatures off, so `!=` and `->` in secret values render literally.

### Hierarchy

- **Page title** (600, 24px, 1.33, −0.015em): one per page, plain text, no icon, no eyebrow.
- **Section title** (500, 14px): titles of blocks on a page.
- **Body** (400, 13px, 1.54): default for UI text and table cells.
- **Label** (500, 12px): form labels, table header cells, button text in `sm` size.
- **Meta** (400, 11px): timestamps, counts, helper text. Minimum size anywhere; never interactive text below 12px.
- **Data** (JetBrains Mono 400, 13px): keys, values, paths, IDs, hashes, versions, TTLs, code.

Rules: sentence case everywhere. The only uppercase is the matrix `KEY` column header (11px, 500, +0.04em). No `font-bold` (700). Mono is for data only, never as a "technical" costume on prose or labels.

## Layout

- App = sidebar (240px, collapsible to 56px; off-canvas under 768px) + main pane scrolling independently. No top bar; each page owns its header.
- Page gutter 32px (16px under 640px), top padding 28px. Page header → 20px → page tabs (full-bleed underline row) → 24px → content.
- Section rhythm 24–32px between sections, 12px between a section title and its content.
- Tables are full content width; forms cap at 640px; prose caps at 70ch.
- Two-pane engine layouts (list + detail): list 320px fixed, detail fluid; collapse to stacked under 1024px.
- Matrix: horizontal scroll with sticky `#` and `KEY` columns; env columns min 280px, equal flex.

## Elevation & Depth

Flat with tonal layering. Depth comes from the neutral ramp (canvas → surface → elevated), not shadows.

**Shadow Vocabulary**

- `float` — `0 8px 24px -4px rgb(0 0 0 / 0.45), 0 0 0 1px oklch(1 0 0 / 0.06)`: menus, popovers, dialogs, sheets, toasts, staged-changes dock. Nothing else gets a shadow.

Overlays: `bg-black/50`, no blur.

## Shapes

- Radii: 4px chips/badges/kbd, 6px controls (buttons, inputs, menu items), 8px containers (tables, cards, dialogs). Never above 8px except `full` for avatars, dots, switches and pill buttons.
- Borders: 1px hairline. Containers use a full border or a tint — never a coloured bar down one side of a box. Exception: the 2px env rule across the _top_ of a matrix column header, which is a column marker, not a box accent.

## Components

**Buttons** — quiet, rectangular, 32px. Primary = vault-green text on 10% green tint with a 40% green border (the "+ New Secret" look); one per view. Secondary = surface fill + hairline. Ghost = muted text, hover tint. Pill = transparent + strong hairline, fully rounded — for page-header actions (Connect, Activity). Destructive = red text + red 40% border, red 10% tint on hover. Icons 16px, gap 6px. States: hover tint step, focus ring `0 0 0 2px oklch(0.74 0.15 158 / 0.35)`, disabled 45% opacity, loading replaces the icon with a spinner and keeps width.

**Split button** — primary + attached chevron menu sharing one border, divided by a 1px green/30 line.

**Inputs** — 32px, surface fill, hairline border, 10px inset; focus = green/50 border + 2px green/20 ring. Leading 16px icon for search. Error = red border + 12px red helper text below.

**Badges** — 20px tall, 4px radius, 11px/500, tint only (no border). Used only for real state (deleted, destroyed, locked, renewable). Never for type labels or counts in prose.

**Page tabs** — underline style: 40px tall text tabs on a full-bleed hairline; active = ink text + 2px green bar. **Segmented control** (small in-panel toggles: login method, transit operation): surface track, 2px inset, active segment surface-hover.

**Tables** — 8px-radius bordered container; header row elevated, 12px/500 muted labels; 40px rows separated by hairlines; hover = row-hover; actions right-aligned, visible on hover/focus only. Identifiers mono; metadata muted.

**Property list** — label (12px muted) over value (13px ink, mono when data) in a 2–3 column grid inside a hairline box. Replaces KPI cards everywhere.

**Sidebar** — sidebar fill, 32px items, 16px icons, muted text; hover/active = surface-hover tint + ink text. Apps list nests under a 1px hairline tree guide. Bottom: collapse + help, then user row (28px initials avatar, name, token TTL in mono meta) opening a menu.

**Dialogs & sheets** — elevated, strong hairline, 8px radius, `float` shadow. Header: title 14px/500, optional one-line muted description; no icons in titles. Footer: right-aligned, primary last.

**Empty states** — dashed strong hairline box, left-aligned: 20px subtle icon, 13px/500 title, one muted sentence that teaches, one button.

**Signature: the Env Matrix** — see `docs/design/UNSLOP_SPEC.md §7` for the full anatomy.

## Do's and Don'ts

### Do:

- **Do** use the page scaffolding in `src/components/layout/page.tsx` (`Page`, `PageHeader`, `PageTabsList`, `Section`, `PropertyList`, `TableShell`/`Th`/`Tr`/`Td`, `RowActions`, `EmptyState`, `EnvLabel`, `envRuleClass`).
- **Do** render every key, value, path, version and TTL in JetBrains Mono at 13px.
- **Do** keep row actions hidden until hover/focus, and reachable by keyboard.
- **Do** mask secret values with exactly 12 bullets regardless of length.
- **Do** pair env colour with the env name, always.

### Don't:

- **Don't** use gradients, glows, `backdrop-blur`, glass, or translucent surfaces.
- **Don't** put an icon in a tinted rounded square next to a heading, list item or card title.
- **Don't** add eyebrow/kicker labels, uppercase micro-labels, or "BETA/NEW/LIVE" pills.
- **Don't** build KPI tiles, score gauges, progress rings or sparklines.
- **Don't** nest a bordered card inside another bordered card.
- **Don't** fill a button with solid vault green; don't use more than one primary per view.
- **Don't** put a coloured bar down one side of a rounded box (staged cells use a tint + amber dot instead).
- **Don't** use radii above 8px, `font-bold`, arbitrary pixel values (`text-[10px]`), or text dimmer than Ink Subtle.
- **Don't** write marketing subtitles; a page description is one line and only when the title isn't enough.
