# Goodfellow Admin — Interface Design System

## Direction & Feel

- **Human:** A non-technical site owner or parish/organization editor opening `/admin` to update a page, schedule an announcement, or review a draft before publishing.
- **Feel:** Calm, workbench-tight editorial publishing studio — inspired by newsprint proof sheets, typesetting galleys, and quiet drafting desks rather than generic SaaS dashboards.
- **Signature:** Editorial clarity — warm stone/linen paper surfaces, charcoal ink typography, hairline translucent rules, and a restrained cobalt/indigo publishing accent paired with press-proof forest green for live/published states.

## Depth & Surface Architecture

- **Depth strategy:** Borders-first with whisper-quiet surface elevation steps. Layered translucent `box-shadow` is reserved strictly for floating overlays (dialogs, popovers, dropdowns, floating toasts); dark mode pairs overlays with a crisp `1px` translucent ring (`rgba(255, 255, 255, 0.08)`).
- **4-level surface scale** (one warm neutral hue, shifting lightness only):
  - `--gfa-bg` (canvas): `light-dark(#f7f6f2, #111110)`
  - `--gfa-surface` (cards, tables, bars): `light-dark(#ffffff, #191917)`
  - `--gfa-surface-raised` (popovers, menus, dialogs): `light-dark(#ffffff, #222220)`
  - `--gfa-surface-inset` (inputs, code chips, subtle hover fills): `light-dark(#f1efe9, #141412)`
- **Border progression** (translucent so edges blend with surfaces):
  - `--gfa-border`: `light-dark(rgb(28 25 23 / 0.1), rgb(250 248 245 / 0.09))`
  - `--gfa-border-subtle`: `light-dark(rgb(28 25 23 / 0.06), rgb(250 248 245 / 0.05))`
  - `--gfa-input-border`: `light-dark(rgb(28 25 23 / 0.18), rgb(250 248 245 / 0.18))`
  - `--gfa-input-border-hover`: `light-dark(rgb(28 25 23 / 0.3), rgb(250 248 245 / 0.3))`
- **4-level text hierarchy:**
  - `--gfa-text` (primary): `light-dark(#1c1917, #f5f3ef)`
  - `--gfa-text-secondary` (supporting copy, table values): `light-dark(#44403c, #d6d3cd)`
  - `--gfa-muted` (tertiary labels, column headers, hints): `light-dark(#6b655e, #a09a90)`
  - `--gfa-text-faint` (disabled, placeholders, divider labels): `light-dark(#9a938a, #6e6961)`
- **Accent & semantic palette:**
  - `--gfa-accent`: `light-dark(#1d4ed8, #60a5fa)` (hover: `light-dark(#1e40af, #93c5fd)`)
  - `--gfa-accent-text`: `light-dark(#ffffff, #0c1220)`
  - `--gfa-current-bg`: `light-dark(rgb(29 78 216 / 0.08), rgb(96 165 250 / 0.14))`
  - `--gfa-danger`: `light-dark(#c81e1e, #f87171)` (hover bg: `light-dark(#fef2f2, rgb(248 113 113 / 0.12))`)
  - `--gfa-success-bg` / `--gfa-success-text` / `--gfa-published-bg`: desaturated press-proof forest green

## Typography & Spacing

- **Typeface:** Native UI sans (`ui-sans-serif, system-ui, -apple-system, "Segoe UI", sans-serif`) with `-webkit-font-smoothing: antialiased` on `.gfa-app` and `.gfa-sign-in`.
- **Scale (14px base, ~1.25 ratio):**
  - Caption / badge / section label: `11px`–`12px` (weight `500`–`600`)
  - Supporting / hint / table header / code: `13px`
  - Body / controls / sidebar items: `14px` (line-height `1.5`, `text-wrap: pretty`)
  - Card title / section heading: `16px` (weight `600`, `-0.01em` tracking)
  - Dialog title: `18px`–`20px` (weight `600`, `-0.015em` tracking)
  - Screen `h1`: `24px` (weight `650`, `-0.02em` tracking, `text-wrap: balance`)
- **Tabular numbers:** `font-variant-numeric: tabular-nums` on timestamps, counts, version rows, and numeric columns.
- **Spacing base unit:** `4px` (multiples: `4, 6, 8, 12, 16, 20, 24, 32px`).
- **Radius scale:**
  - Small controls / inner items: `--gfa-radius-sm: 4px`
  - Standard buttons, inputs, cards, tables: `--gfa-radius: 6px`
  - Modals, sign-in card, popovers: `--gfa-radius-lg: 10px`
  - Concentric nesting: `outerRadius = innerRadius + padding` (e.g. `.gfa-media-card` uses `10px` outer around `4px` thumb with `6px` padding).

## Motion & States

- **Easing:** `--gfa-ease-out: cubic-bezier(0.23, 1, 0.32, 1)` for interactive transitions (120–180ms); no `transition: all`.
- **Press feedback:** `transform: scale(0.98)` on `:active:not(:disabled)` for buttons.
- **Reduced motion:** All animations and transforms respect `@media (prefers-reduced-motion: reduce)`.
- **Required states:** Every interactive control defines default, `:hover`, `:active`, `:focus-visible`, and `:disabled`.

## Key Component Patterns

- **Button (`Button` in `ui.tsx`):** `min-height: 36px` · `padding: 0 14px` · `6px` radius · `14px/500` · variants `primary`, `secondary`, `danger`, `ghost`. Compact action buttons in cards/choosers: `min-height: 30px` · `padding: 0 10px` · `13px`.
- **Input (`.gfa-input`):** `min-height: 36px` · `padding: 6px 10px` · `6px` radius · inset surface background (`--gfa-surface-inset`) · translucent border that tightens on `:hover` and switches to accent focus ring on `:focus-visible`.
- **Table (`.gfa-table`):** `border-collapse: separate; border-spacing: 0; overflow: hidden` so `border-radius: var(--gfa-radius)` clips cleanly; subtle row hover highlight; no double bottom border on last row.
- **Overflow Menu (`ActionMenu` in `ui.tsx`):** Accessible `menu`/`menuitem` popover anchored to a `⋯` trigger (`aria-haspopup="menu"`, Escape/click-outside/arrow-key support) for secondary & destructive table row actions.
- **Dialog (`Dialog` in `ui.tsx`):** Native `<dialog>`, `--gfa-surface-raised`, `10px` radius, subtle border + layered shadow, `24px` padding.
- **Settings Sidebar (`SettingsSidebar`):** `224px` expanded / `56px` collapsed, grouped under muted uppercase `11px` section labels (`Site`, `Publishing & tools`, `Plugins`) that collapse cleanly to hairline dividers.
