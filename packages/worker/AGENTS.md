# Sign-In Worker (`@goodfellow-cms/worker`)

Package invariants for the GitHub sign-in Cloudflare Worker. See [AGENTS.md](../../AGENTS.md) for repo-wide rules and
[architecture/sign-in-worker.md](../../architecture/sign-in-worker.md) for full flow and setup details.

## Invariants

- **Private Cloudflare Worker:** not published to npm and listed in Changesets' `ignore`. Uses Web APIs and
  `universal-github-app-jwt` only—never Node APIs in runtime code.
- **Two GitHub Apps:** keep the everyday app (`EDIT_*`, content and pull requests) strictly separate from the owners'
  app (`OWNER_*`, administration, actions, secrets, variables, workflows, and pages), which only the Editors, Domain,
  Updates, and setup flows use.
- **Token and secret hygiene:** never log, persist in plain cookies, return in error messages, or expose
  Cloudflare/GitHub error bodies or tokens. Seal in-flight setup tokens in `__Host-` cookies keyed by `keyId()`. Pass
  secrets to Wrangler via standard input (`wrangler secret bulk`), never CLI arguments or files.
- **Origin and CSRF checks:** `/setup` accepts forms only from its own page (`Sec-Fetch-Site` or `Origin`), checks
  `ALLOWED_ORIGINS`, and requires PKCE when exchanging grants at `/github/session`. Return grants after `#`
  (`fragment=1`) so host logs never see them.
- **Local CLI setup (`scripts/setup.mjs`):** bind strictly to `127.0.0.1` (redirect `localhost`), verify the per-port
  setup cookie (`setupCookieName()`) against DNS rebinding, and require an explicit `y`/`n` before saving keys. Keep
  testable logic in `src/setup.ts` and test against fakes (`GITHUB_WEB`, `GITHUB_API`).
- **Self-update provenance (`deploy/update.mjs`):** pack with `--ignore-scripts` and verify both the npm registry's
  signed in-toto provenance attestation (`release.yml` + integrity hash) and `npm audit signatures` before unpacking.
- **Sites must still work without it:** token sign-in must always remain a working fallback (architecture rule 1).
