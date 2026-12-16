# Admin Panel (`@goodfellow-cms/admin`)

Package invariants for `@goodfellow-cms/admin`. See [AGENTS.md](../../AGENTS.md) for repo-wide rules,
[architecture/admin-panel.md](../../architecture/admin-panel.md) for screen and editor internals, and
[architecture/admin-sandbox.md](../../architecture/admin-sandbox.md) for the sandbox and admin addresses.

## Non-technical UI and localization

- **No hard-coded UI text:** every string goes through `useStrings()` and `src/strings.tsx` (or Puck's dictionary).
- **All shipped languages in the same change:** adding a string requires adding its translation to every language file
  in `src/languages/` (enforced by tests and the `Strings` type), keeping `{placeholders}` identical.
- **Status messages:** draw them with `StatusMessage` or `useStatus()` (`src/announce.tsx`), never `role="status"`, so
  screen readers hear them through the live region (see [admin panel](../../architecture/admin-panel.md)).
- **No git jargon:** a test fails if any shipped string uses git terms (commit, push, pull/merge request, branch, merge
  conflict) in any shipped language. Say "Publish", "Submit for review", "Someone else changed this page", and "Version
  history".

## Sandbox and security boundaries

- **Two realms:** the `/admin` page signs in, holds tokens and AI keys, and publishes; it must never import
  `goodfellow.config.tsx` or run any block's code. It receives `AdminSite` (made by `adminSite()`).
- **Sandboxed frames:** Puck, the site's config, and all blocks run only inside frames sandboxed with `allow-scripts`
  alone (`FRAME_SANDBOX`), never `allow-same-origin`. Never let a server answer `null`-origin reads.
- **Validate frame messages:** treat everything received over the `MessagePort` channel (`frame/channel.ts`,
  `frame/protocol.ts`) as untrusted site code.
- **Admin addresses and headers:** keep `ADMIN_POLICY` (`frame-src 'self'`) on the admin page and `editorPolicy()` on
  editor frames. Custom HTML (`sanitize: false`) renders only in a fully sandboxed iframe with nothing allowed;
  `content/code/` never renders in the admin panel.
- **Tokens and AI keys:** store them only where the editor chose, clear them on sign-out, and redact keys from errors
  with `redact()`.

## Editing and publishing

- **Atomic conflict-safe saves:** every save writes all affected files in one commit from the starting revision so
  concurrent changes trigger conflict resolution rather than overwriting.
- **Shared change builders:** add new content mutations in `@goodfellow-cms/core`'s `src/content/changes.ts`, which
  `src/changes.ts` re-exports.
- **Sourced collections are read-only:** never write sourced items to content files (`useCollectionSource()`).
- **Demo mode:** turned on only via site config; never lets editors publish to a git host or expose tokens.
- **Testing Puck:** follow the patterns in [architecture/admin-panel.md](../../architecture/admin-panel.md) for
  rendering and interacting with Puck in unit tests and `e2e/`.
