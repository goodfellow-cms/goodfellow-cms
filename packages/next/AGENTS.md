# Next.js Adapter (`@goodfellow-cms/next`)

Package invariants for static and full-stack Next.js sites. See [AGENTS.md](../../AGENTS.md) for repo-wide rules,
[architecture/nextjs.md](../../architecture/nextjs.md) for full details, and
[architecture/company-example.md](../../architecture/company-example.md) for the Cloudflare Worker full-stack example.

## Static export and Server Components

- **Static by default:** Next.js sites export static files unless the developer explicitly opts into full-stack mode
  (`withGoodfellow(config, { server: true })`). Nothing else may depend on full-stack mode.
- **Same HTML as `goodfellow build`:** pages must render identical HTML (apart from `next/link` and `next/image`). Keep
  `templates/next` `content/` and `public/` identical to `templates/starter`; shared page prep belongs in
  `preparePage()`.
- **Server vs. browser entries in `@goodfellow-cms/react`:** `index.server.ts` (`react-server` condition) uses React's
  per-request `cache()` instead of React context and must export the exact same names as the browser entry. Keep browser
  context code out of server-imported modules, and keep `@goodfellow-cms/react` unbundled so Next.js starter pages load
  no Puck and stay under 250 kB of JS.
- **Per-page site data:** never rely on `SiteProvider` alone on the server (`not-found` renders in the same request as
  other pages); each block's server `render` calls `setSite()` for its own page first.
- **Layout has no `path`:** header and footer blocks rendered in `app/(site)/layout.tsx` receive an empty `path` and
  must not rely on it (current menu links are marked client-side by `CurrentMenuLinks`).
- **Base path and images:** pass `GOODFELLOW_BASE_PATH` via `withGoodfellow()`. `next/link` adds the base path itself,
  whereas `next/image` does not (`SiteImage` passes the full address).
- **Embedded assets and TypeScript 5.9:** `scripts/embed.mjs` writes theme CSS and Tailwind text into the ignored
  `src/generated/`. `templates/next` stays on TypeScript 5.9 because `next build` uses TypeScript's JS API; commit any
  `tsconfig.json` changes `next dev`/`next build` writes.

## Development and full-stack security

- **Dev server isolation:** `next dev` runs the local backend on `127.0.0.1`, refuses non-local hosts
  (`isAllowedDevHost()`), and turns itself off (HTTP 403) if `next dev` is listening on a network address
  (`answersNetwork()` / `exposureChecker()`). Never ship the local dev backend in production builds.
- **Full-stack authorization:** `goodfellowApi()` mounts `@goodfellow-cms/core/server`'s `appApi()` (Web `Request` and
  `Response` only). Enforce `authorize(request)` on every request, keep owners-only paths (`isSettingsPath()`) and
  owners-only block fields (`ownersOnlyChanges()`) off limits to editors, and require review for code changes unless
  `codeChanges: "publish"` is explicitly configured.
- **Server-side git access:** reach git hosts exclusively through `GitHost.server({ token })`, never direct host API
  calls.
