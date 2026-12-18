# AGENTS.md

Guidance for human contributors and coding agents changing this repository. Read [README.md](README.md) first for what
Goodfellow is. Package invariants live in nested `AGENTS.md` files and detailed notes live in `architecture/` (see
[Subsystem guides](#subsystem-guides)). Update the relevant guide when adding a tool, script, or subsystem.

## Architecture rules

These hold across the whole codebase. Breaking one needs an explicit decision from the maintainer, not a workaround.

1. **No server at runtime.** Deployed sites are static files only; the admin panel calls the GitHub, GitLab, or
   Bitbucket API from the browser. Server code is out of scope apart from
   [`packages/worker`](packages/worker/AGENTS.md), [`packages/connector`](packages/connector/AGENTS.md), and opt-in
   full-stack Next.js sites ([`packages/next`](packages/next/AGENTS.md)). Sites must keep working without them (token
   sign-in always works; Next.js exports statically by default). AI calls go from the browser with the editor's own key
   unless proxied by a full-stack server or [`packages/broker`](packages/broker/AGENTS.md). Dev-only local backends must
   never ship in a build.
2. **GitHub, GitLab, and Bitbucket are equal.** Every backend feature goes through `GitBackend` in
   `@goodfellow-cms/core` and must be implemented for `@goodfellow-cms/github`, `@goodfellow-cms/gitlab`, and
   `@goodfellow-cms/bitbucket` in the same change (or exposed via a capability flag handled by the admin panel). Nothing
   outside backend packages may call a git host API or branch on host names; servers use `GitHost.server()`.
3. **`@goodfellow-cms/core` has no React and no DOM.** Main entry runs in Node and browsers (type-only imports from
   `@puckeditor/core` are fine). Node-only code lives in `src/node*.ts` (`tsconfig.node.json`); runtime-agnostic server
   code lives in `src/server*.ts` (`tsconfig.server.json`, Web `Request`/`Response` only, checked by `server.test.ts`).
4. **The editor is built with the site's config; `/admin` isn't.** Editor frames (`/admin/editor/`) import
   `goodfellow.config.tsx`. The `/admin` page signs in and publishes without loading the config or any block's code; it
   gets `adminSite()` instead (see [architecture/admin-sandbox.md](architecture/admin-sandbox.md)).
5. **Blocks are configured in code; content is edited in the admin panel.** Everything an admin changes lives under
   `content/` or `public/media/` (including collection schemas and templates) without needing a rebuild. The sole
   exception is adding or removing registry blocks, which commits code and takes effect on rebuild.
6. **Site data is separate from layout.** Menus, logo, contact details, and site settings live in `content/site.json`
   and `content/menus.json`. Header and footer blocks read them via `useSite()` instead of storing copies.
7. **No library-specific code in shared packages.** `@goodfellow-cms/blocks` works with Tailwind alone. Component
   library blocks come from block registries ([`packages/registry`](packages/registry/AGENTS.md)).
8. **No code loaded at runtime from outside the build.** Third-party code is only included at build time; adding a
   registry block commits its code to the repository and runs only after a rebuild.

## Security

- **Tokens:** never log tokens, put them in error messages or URLs, or send them anywhere except the git host's API.
  Store them only where the user chose (session or local storage) and clear them on sign-out.
- **AI keys** follow the same rules: sent only to their own service, stored only where chosen, cleared on sign-out, and
  stripped from errors with `redact()`.
- **Custom CSS:** escape anything that could close `<style>` when injecting admin-written CSS.
- **Rich text and embeds:** sanitize rich text on render. Embeds render only in sandboxed iframes or via an allowlisted
  provider. Custom HTML uses `sanitizeHtml()` unless opted out; then the editor renders it in a fully sandboxed iframe
  with nothing allowed, and `content/code/` never renders in the admin panel.
- **Tests:** never call real GitHub, GitLab, Bitbucket, or AI APIs in tests; use the fakes (`@goodfellow-cms/ai/testing`
  for AI). Never commit real tokens or keys, even expired ones.

## Writing for non-technical users

The admin panel is for people who have never used git.

- **No git jargon in the UI.** Say "Publish" (not commit or push), "Submit for review" (not pull or merge request),
  "Someone else changed this page" (not merge conflict), and "Version history" (not commit log).
- **Errors** explain what happened and what to do next in plain language, with technical details behind "Details".
- **Admin settings** have sensible defaults so new sites work without configuration.
- **UI text** goes through Puck's dictionary or `useStrings()` (`packages/admin/src/strings.tsx`), never hard-coded.

## Content files

Content files are the product's data format; treat shape changes like API changes.

- **One file per page or entry.** `content/pages/about.json` serves `/about`; `content/pages/index.json` serves `/`.
- **Stable output.** Serialize with `serializeContent()` from `@goodfellow-cms/core` (2-space indent, trailing newline,
  stable key order); never call `JSON.stringify` directly on content.
- **Versioned.** Every content file has `version`. Shape changes need a migration in `packages/core/migrations` and a
  migration test.
- **Formatting is owned by the serializer.** Biome ignores `content/**/*.json` and `*.md`. Re-save hand-edited starter
  and example content files with `serializeContent()` (checked by tests).
- **Atomic saves.** Multi-file saves are a single commit from the starting revision so concurrent edits trigger conflict
  resolution instead of silently overwriting.

## Tooling

| Purpose | Tool |
|---|---|
| Package manager | pnpm 12 (`npm install -g pnpm@12`; disable Corepack shim if on) |
| Task runner | Turborepo |
| Language & builds | TypeScript (strict, ESM only), tsdown |
| Lint & format | Biome |
| Tests | Vitest (`*.test.ts(x)`, `vitest.shared.ts`), Playwright ([e2e/AGENTS.md](e2e/AGENTS.md)) |
| Releases | Changesets (one `fixed` version), `scripts/release.mjs`; see [RELEASING.md](RELEASING.md) |
| Node | 22.23.4, 24.22.1, or 26.12.1+ (`engines`; CVE-2026-111497) |

Run from the repo root before every commit (starters/examples use `workspace:*`, so `npm install` inside them fails;
`pnpm test` also requires `jq`):

```sh
pnpm install
pnpm lint
pnpm typecheck
pnpm test
pnpm build
pnpm test:e2e
```

- **Build order and preview:** tests and typechecks use workspace `dist/`, so run `pnpm build` before running Vitest in
  one package. Try changes live with `pnpm build`, then `pnpm dev` in `templates/starter` or `examples/parish`
  (`http://localhost:4321` and `/admin`).
- **Line endings and TS:** LF everywhere (`.gitattributes`). tsdown's TS 7 warning is expected; `templates/next` stays
  on TS 5.9 (commit `tsconfig.json` updates from `next dev`/`next build`).
- **CI, setup, overrides, and reviews:** see [architecture/tooling-and-ci.md](architecture/tooling-and-ci.md) and
  [e2e/AGENTS.md](e2e/AGENTS.md).

## Repository layout

A pnpm workspace managed with Turborepo. Linked paths have package-level `AGENTS.md` invariants.

| Path | Package | Purpose |
|---|---|---|
| [`packages/core`](packages/core/AGENTS.md) | `@goodfellow-cms/core` | Content model, config, collections, migrations, themes, plugins, `GitBackend`, `/node`, `/server` |
| `packages/github` | `@goodfellow-cms/github` | GitHub backend, worker/token sign-in, site setup |
| `packages/gitlab` | `@goodfellow-cms/gitlab` | GitLab backend, OAuth/token sign-in, site setup |
| [`packages/bitbucket`](packages/bitbucket/AGENTS.md) | `@goodfellow-cms/bitbucket` | Bitbucket Cloud backend, OAuth, Pipelines, site setup |
| [`packages/broker`](packages/broker/AGENTS.md) | `@goodfellow-cms/broker` | Static token broker holding tokens and AI keys |
| [`packages/worker`](packages/worker/AGENTS.md) | `@goodfellow-cms/worker` | GitHub sign-in Cloudflare Worker (private) |
| [`packages/mcp`](packages/mcp/AGENTS.md) | `@goodfellow-cms/mcp` | Claude connector MCP tools, `goodfellow-mcp`, Desktop extension |
| [`packages/connector`](packages/connector/AGENTS.md) | `@goodfellow-cms/connector` | Hosted Claude connector Cloudflare Worker (private) |
| [`packages/expo`](packages/expo/AGENTS.md) | `@goodfellow-cms/expo` | Native Expo apps reading the content API |
| `packages/react` | `@goodfellow-cms/react` | Page renderer, layout, theme, templates, islands |
| [`packages/admin`](packages/admin/AGENTS.md) | `@goodfellow-cms/admin` | `<Admin>` editor app and sandboxed editor frames |
| [`packages/ai`](packages/ai/AGENTS.md) | `@goodfellow-cms/ai` | AI assistant requests, validation, and clients (no React) |
| [`packages/blocks`](packages/blocks/AGENTS.md) | `@goodfellow-cms/blocks` | Built-in Tailwind-only blocks and `/native` versions |
| `packages/cli` | `goodfellow` | CLI (`dev`, `build`, `preview`, `update`, `import`, `export`) |
| [`packages/next`](packages/next/AGENTS.md) | `@goodfellow-cms/next` | Next.js Server Components, static export, full-stack API |
| [`packages/registry`](packages/registry/AGENTS.md) | `@goodfellow-cms/registry` | shadcn/ui block registry and format |
| `packages/create-goodfellow` | `create-goodfellow` | Site scaffolder for starters and examples |
| `templates/`, `examples/`, `docs/`, [`e2e/`](e2e/AGENTS.md) | | Starters, examples, docs site, Playwright tests |

## Subsystem guides

Read the relevant `architecture/` guide before changing a cross-cutting feature:

- **Content and publishing:** [collections](architecture/collections.md),
  [publishing and languages](architecture/publishing-and-i18n.md),
  [site features and media](architecture/site-features.md), and
  [imports and exports](architecture/imports-and-exports.md).
- **Editor, blocks, and rendering:** [admin panel](architecture/admin-panel.md),
  [editor sandbox and admin addresses](architecture/admin-sandbox.md),
  [Puck and blocks](architecture/blocks-and-puck.md), [islands, code, and search](architecture/islands-and-search.md),
  [Next.js and full-stack](architecture/nextjs.md), [themes and plugins](architecture/plugins-and-themes.md), and
  [component libraries](architecture/component-libraries.md).
- **Services, backends, and repo:** [backends and hosting](architecture/backends.md),
  [sign-in worker](architecture/sign-in-worker.md), [Claude connector](architecture/claude-connector.md),
  [token broker](architecture/token-broker.md), [company example](architecture/company-example.md),
  [starters, docs, and sponsors](architecture/starters-and-docs.md), and
  [tooling and CI](architecture/tooling-and-ci.md).

## Conventions

- **Agent docs and line length:** wrap prose in `AGENTS.md` and `architecture/*.md` at 120 characters (excluding tables,
  code blocks, and the Turborepo block). Keep root `AGENTS.md` ≤ 16 KB, each nested `AGENTS.md` ≤ 8 KB, and any
  root-to-nested chain ≤ 24 KB (`packages/core/src/agent-docs.test.ts` enforces limits, wrapping, and links).
- **Programs and long text:** spawn commands via `commandToRun()` or `npmCommand()` (never `shell: true` with an arg
  list), normalize globs with `slashes()`, avoid polynomial regexes on long text (`slow-patterns.test.ts`), and escape
  inline script values (`jsString()`, `scriptString()`, `scriptValue()`) instead of raw `JSON.stringify()`.
- **Exports and dependencies:** use named exports from `src/index.ts`. Keep runtime dependencies small (especially in
  browser bundles and `@goodfellow-cms/react`).
- **Lists:** use the Oxford comma in English ("pages, items, and media"), including generated lists from three items up
  (`a, b, c, and 2 more`); translations follow their own rules (e.g., Spanish omits the comma before "y"/"o"); leave
  external text alone.
- **Actions:** pin this repo's workflow actions to commit SHAs with version comments. Sites' workflows use GitHub's own
  actions by major tag (`actions/checkout@v5`) and no third-party actions (`site-actions.test.ts`).
- **Changesets:** any change to a published package needs one (`pnpm changeset`); see [RELEASING.md](RELEASING.md).
- **Pull request size:** at most 100 files (CodeRabbit's limit); split larger ones into self-contained PRs that pass CI
  with their own changeset.
- **Review before pushing:** before every push, review the whole diff and fix each problem's whole class (or accept it
  per Review rounds): alternate encodings/spellings, other routes or renderers, concurrent races (prefer DB guarantees
  over check-then-write), timing leaks, and new surface opened by the fix. Give each code fix a test that fails at the
  fixed step with the fix undone; read full check output.
- **[Review rounds](architecture/tooling-and-ci.md#review-rounds):** CodeRabbit reviews 1-10 pushes an hour per author,
  so add nothing unrelated, rethink fixes needing a second mechanism, and accept only unlikely findings outside
  security, privacy, and data loss.
- **The name:** use **Goodfellow CMS** where search engines and registries look (docs site name/home page, README first
  line, npm descriptions, Desktop extension, structured data); use **Goodfellow** everywhere else.
- **Docs and forms:** keep `README.md` and `CONTRIBUTING.md` short, add new subsystems to `.github/ISSUE_TEMPLATE/`'s
  bug form ("Where is the problem?"), update `docs/content/collections/docs/` for user-visible changes, and search all
  docs and READMEs (`AGENTS.md` and `architecture/` too) for stale mentions or promises ("will", "yet", "planned").

## Terminology

| Term | Meaning |
|---|---|
| Site / Page / Layout | Website in git; single URL in `content/pages/`; header and footer in Puck |
| Block / Block registry | Puck component placed in the editor; shadcn registry of Goodfellow blocks |
| Site settings / Menu | `content/site.json` (title, metadata, theme, fonts); `content/menus.json` |
| Collection / Template / Entry | Group of similar pages, their shared Puck layout, and one item's fields |
| Translation | Page or item in another language linked to the main language's version |
| Backend | `GitBackend` implementation for one git host |
| Publish / Draft | Commit to main branch; unpublished changes kept on a branch or in browser |
| Limits | Per-editor permissions in `content/permissions.json`; the rest goes to review |
| Content repository / Copy | Separate repo for content/media; same site built from another branch |

## Agents only

Human contributors can skip this section. The block below is managed automatically by `turbo` for coding agents.

<!-- BEGIN:turborepo-agent-rules -->

# This is NOT the Turborepo you know

Turborepo configuration, task behavior, and CLI commands can vary between installed versions and may differ from your training data. Resolve the `turbo` package from this file's directory or relevant workspace; in monorepos, it may not be visible from the repository root. For example, run `node -p "require.resolve('turbo/package.json')"` from a workspace that depends on `turbo`.

Read `docs/README.md` inside that installed package first, then read the relevant pages from its `docs/` directory before changing Turborepo configuration or commands. Heed deprecation notices. These bundled docs match the installed package version and are available without network access.

This block is written and re-added by `turbo` before repository-scoped commands when an AI agent is detected. In the Turborepo source repository, its template is defined in `crates/turborepo-cli/src/cli/agent_guidance.rs`. Removing the managed block while updates are enabled means a later qualifying invocation will add it again. Set `"agentGuidance": false` in the root `turbo.json` or `turbo.jsonc` to opt out; this does not remove an existing block. Keep the block committed with your work to avoid an uncommitted change on the next agent invocation.
<!-- END:turborepo-agent-rules -->
