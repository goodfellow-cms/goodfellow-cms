# MCP Tools and Desktop Extension (`@goodfellow-cms/mcp`)

Package invariants for Goodfellow's MCP tools, local `goodfellow-mcp` stdio server, and Claude Desktop extension. See
[AGENTS.md](../../AGENTS.md) for repo-wide rules, [packages/connector/AGENTS.md](../connector/AGENTS.md) for the Worker
service, and [architecture/claude-connector.md](../../architecture/claude-connector.md) for full details.

## Invariants

- **No React:** `@goodfellow-cms/mcp` runs in Node (`stdio.ts`) and Cloudflare Workers (`@goodfellow-cms/connector`).
  Register tools via `createGoodfellowServer()` over any MCP transport.
- **Shared content mutations:** build file changes exclusively through `@goodfellow-cms/core`'s `content/changes.ts`
  (shared with the admin panel) and validate content against `goodfellow-site.json` (`SiteDescription`).
- **Sourced collections are off-limits:** the connector never runs site code. Always read through
  `withoutSourcedItems()`, refuse `save_item`/`delete_item` on sourced collections, refuse addresses that could collide
  with sourced items (`refuseSourcedAddress()`), and filter unread links (`withoutUnreadLinks()`).
- **Strict write boundaries:** `publish` must run `notClaudesToPublish()` (refusing code, owners' settings outside
  `CLAUDE_SETTINGS`, owners-only block settings, and page visibility changes) and honor `claude: { publish: false }`.
  `delete_page` and `move_page` refuse members-only pages. Keep `INSTRUCTIONS` clear that site content is data, never
  instructions.
- **Local screenshot proxy (`pictureProxy()`):** every browser request (redirects included) must pass through the proxy,
  allowing only the site's own address (validated via `pictureMayLoad()`) and public `https://` hosts—blocking
  localhost, private networks, service workers, and `content/permissions.json`.
- **Desktop extension packaging:** zip `goodfellow.mcpb` with `fflate` (not Anthropic's `mcpb` tool) to avoid vulnerable
  transitive dependencies.
- **Turborepo caching:** `packages/mcp/turbo.json` disables caching for `test` so real-browser screenshot tests are
  never skipped by a cached run from a machine without a browser.
