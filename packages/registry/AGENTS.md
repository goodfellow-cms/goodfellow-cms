# Block Registry (`@goodfellow-cms/registry`)

Package invariants for Goodfellow's shadcn/ui block registry and third-party registry format. See
[AGENTS.md](../../AGENTS.md) for repo-wide rules, [packages/blocks/AGENTS.md](../blocks/AGENTS.md) for block rules, and
[architecture/component-libraries.md](../../architecture/component-libraries.md) for full details.

## Invariants

- **Block rules apply:** registry blocks follow every rule in [packages/blocks/AGENTS.md](../blocks/AGENTS.md) (stable
  prop names, `classNameField`, `cx()`, `useParts()` prefixed with `gf-<item>-`, complete Tailwind classes, theme
  tokens, `SiteLink`/`SiteImage`, and accessible output).
- **Stable lowercase names:** an item's name is its block key in content and never changes. shadcn/ui blocks start with
  `shadcn-`; Tailwind-only optional blocks use lowercase names so they never clash with built-in blocks.
- **Install and remove through core:** all installation, updates, and removals go through `planInstall()`,
  `planUpdate()`, `planRemove()`, and `planBlockChanges()` in `@goodfellow-cms/core` (`registry.ts`). Keep
  `packages/registry/README.md` in sync with `registry.ts`.
- **Trust and digests:** installed code runs in the editor with site access (architecture rule 8). Verify SHA-256
  digests (`r/digests.json`, `checkedFetchJson()`) for Goodfellow's registry, and only allow third-party registries or
  `@shadcn` when the admin panel is out of the site's pages' reach (checked admin address, token broker, or dev server).
- **Allowed packages:** sites cannot update lockfiles from the admin panel, so every item must only use
  `REGISTRY_PACKAGES` (plus React, Puck, `@goodfellow-cms/core`, and `@goodfellow-cms/react`). Adding a package to
  `REGISTRY_PACKAGES` requires adding it to every starter/example and to `e2e/package.json` in the same change.
- **Shadcn snapshot:** never hand-edit `packages/registry/site/components/ui/`. Update via `pnpm --filter
  @goodfellow-cms/registry update-shadcn` and review the diff. `pnpm build` writes `r/`.
- **Islands and Preact:** interactive registry blocks export `export const worksWithPreact = true` (tested by
  `e2e/preact.spec.ts`), keep parts sharing React context in one `"use client"` file, and keep hidden content in HTML
  (`forceMount` + CSS).
- **Licensing:** never copy or adapt code from `puckeditor/puck-configs` until that repository has a license.
