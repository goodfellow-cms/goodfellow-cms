# Blocks and Puck (`@goodfellow-cms/blocks`)

Package invariants for built-in blocks and Puck integration. See [AGENTS.md](../../AGENTS.md) for repo-wide rules,
[architecture/blocks-and-puck.md](../../architecture/blocks-and-puck.md) for full block details, and
[architecture/islands-and-search.md](../../architecture/islands-and-search.md) for islands, code highlighting, and
search.

## Puck rules

- **Package and pinning:** use `@puckeditor/core` (never `@measured/puck`). Pin an exact version across the workspace
  and upgrade it in one dedicated change, checking dependency overrides in
  [architecture/tooling-and-ci.md](../../architecture/tooling-and-ci.md).
- **Prefer Puck APIs:** use Puck's slots, `metadata`, `richtext` fields, plugins, overrides, dictionary, and
  `FieldGroup` rather than reimplementing them.
- **Field types:** any new Puck field type must be handled in `checkEditedData()`, `@goodfellow-cms/ai`'s
  `fieldSchema()` and `cleanValue()`, and the editor frame's `withLabels()`.
- **Rich text:** always render rich text through `richTextTransforms` from `@goodfellow-cms/react` (which sanitizes via
  `cleanRichText()`), never Puck's own renderer and never raw entry HTML.

## Block invariants

- **Tailwind only:** `@goodfellow-cms/blocks` must work with Tailwind alone, with no component-library code
  (architecture rule 7). Component-library blocks belong in `@goodfellow-cms/registry`.
- **Never rename keys, props, or part names:** content files reference block keys and props by name, and themes
  reference part names (`parts.ts`, checked by `parts.test.ts`). Renaming requires a content migration.
- **Default props:** `preparePage()` and `prepareLayout()` apply `defaultProps`. Mark settings whose absence is
  meaningful with `metadata: { noDefault: true }`.
- **Styling, parts, and Tailwind:** declare `className: classNameField`, combine classes with `cx()` from
  `@goodfellow-cms/react` (`className` last), name parts with `useParts()` and `withParts()`, write complete Tailwind
  class strings (lookup tables, never dynamic concatenation), and use theme tokens (`bg-primary`,
  `text-muted-foreground`, etc.) rather than fixed colors.
- **Site data, links, and images:** read site data via `useSite()` (never duplicate it in block props). Render links and
  images with `SiteLink` and `SiteImage` (never `<a>` or `<img>`), and pass other root-relative paths through
  `withBase(url, useSite().base)`.
- **No React in visitors' browsers for built-in blocks:** built-in blocks render static HTML (plus tiny inline scripts
  or native elements such as `<details>` where needed). Never call React hooks directly in a block's `render` function;
  put interactive parts in `"use client"` components (see
  [architecture/islands-and-search.md](../../architecture/islands-and-search.md)).
- **Template-only blocks:** wrap blocks that only make sense inside collection templates with `templateOnly()`.
- **Native versions and accessibility:** built-in blocks also ship `/native` versions for `@goodfellow-cms/expo` and
  must produce accessible HTML (checked by `axe-core`).
