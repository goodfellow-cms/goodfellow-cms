# Core (`@goodfellow-cms/core`)

Package invariants for `@goodfellow-cms/core`. See [AGENTS.md](../../AGENTS.md) for repo-wide rules.

## Runtime boundaries

- **No React and no DOM** in the main entry (`tsconfig.json`, `src/` excluding `src/node*.ts` and `src/server*.ts`). It
  must run in Node and the browser. Type-only imports from `@puckeditor/core` are fine.
- **Node-only code** lives in `src/node.ts` and `src/node-*.ts` (`@goodfellow-cms/core/node`, checked with
  `tsconfig.node.json`): reading sites from disk, the local file store, the development API, site updates, and
  WordPress/Goodfellow importers.
- **Server runtime code** lives in `src/server.ts` and `src/server-*.ts` (`@goodfellow-cms/core/server`, checked with
  `tsconfig.server.json`): full-stack sites' API for any server runtime, Cloudflare Workers included. Use Web `Request`
  and `Response` only and never Node modules (`server.test.ts` checks everything it imports); pass Node-dependent
  capabilities as options from `core/node`.

## Invariants

- **Content files:** serialize with `serializeContent()` (2-space indentation, stable key order, trailing newline, and
  `version` field). Never call `JSON.stringify()` on content directly. Any shape change needs a migration in
  `packages/core/migrations` and a migration test.
- **Shared change helpers:** put content mutation helpers in `src/content/changes.ts` (re-exported by
  `@goodfellow-cms/admin` and used by `@goodfellow-cms/mcp`) rather than duplicating them in callers.
- **Backends:** every backend capability goes through `GitBackend` in `src/git.ts` and must be implemented for
  `@goodfellow-cms/github`, `@goodfellow-cms/gitlab`, and `@goodfellow-cms/bitbucket` in the same change (or exposed as
  a capability flag when a host cannot support it).
- **Spawning programs:** start external commands with `commandToRun()` (`src/node-command.ts`, which runs npm's and
  npx's own scripts under Node on Windows, from `npm_execpath` or beside Node, falling back to cmd.exe with quoted
  arguments, `cmdArgument()`, only where neither has them and refusing what cmd.exe reads in quotes, and runs everything
  else without a shell) or `npmCommand()` (`src/node-provenance.ts`) when arguments come from a site's files. Never pass
  `shell: true` with an argument list. Use `slashes()` for Vite/watcher globs.
- **Patterns on long text:** avoid quadratic/polynomial regular expressions on untrusted or long text (such as `/\/+$/`,
  `/^-+|-+$/`, or `/<!--[\s\S]*?-->/`). Use `trimChars()`, `withoutTags()`, and forward scans (`withoutCssComments()`,
  `cssRegion()`, `prologEnd()`, `tagEnd()`, `replaceEnclosing()`, `tokens()`), and cover them in
  `slow-patterns.test.ts`.
- **Inline script escaping:** escape `<`, `>`, U+2028, and U+2029 with `scriptString()` (`src/admin-domain.ts`) or
  `scriptValue()` (`src/block-scripts.ts`, `src/consent.ts`), never `JSON.stringify()` alone.

## Detailed guides

- [Collections and synced blocks](../../architecture/collections.md)
- [Publishing, languages, and multi-repo sites](../../architecture/publishing-and-i18n.md)
- [Site features, media, and checks](../../architecture/site-features.md)
- [Imports and exports](../../architecture/imports-and-exports.md)
- [Git backends and hosting](../../architecture/backends.md)
- [Themes and plugins](../../architecture/plugins-and-themes.md)
