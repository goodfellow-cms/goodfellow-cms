# Claude Connector Service (`@goodfellow-cms/connector`)

Package invariants for the hosted Claude connector Cloudflare Worker. See [AGENTS.md](../../AGENTS.md) for repo-wide
rules, [packages/mcp/AGENTS.md](../mcp/AGENTS.md) for the shared MCP tools, and
[architecture/claude-connector.md](../../architecture/claude-connector.md) for full OAuth, storage, and screenshot
details.

## Invariants

- **Private Cloudflare Worker:** not published to npm and listed in Changesets' `ignore`. Runtime code uses Web APIs
  only (no Node built-ins) and mounts the shared MCP tools from `@goodfellow-cms/mcp`.
- **Workers CPU and subrequest limits:** the free plan allows 10 ms CPU and 50 subrequests per request. Never call
  `loadSiteContent()` directly against a git backend; read only needed files via `contentFiles()` and batch GraphQL
  `readFiles()`, and keep `ConnectorContext.siteChecks = false`.
- **Same security boundaries as the admin panel:** enforce OAuth/PKCE, origin checks, and per-user git tokens; never log
  tokens, secrets, or raw upstream error bodies.
- **Screenshot isolation:** preview files handed to the browser must exclude `content/permissions.json`, validate the
  target preview URL again on handoff, and never let a page redirect to internal or private network addresses.
- **Local setup (`scripts/setup.mjs`):** follow the same `127.0.0.1` binding, anti-DNS-rebinding cookie, and explicit
  `y`/`n` confirmation rules as `packages/worker`, keeping testable logic in `src/setup.ts`.
