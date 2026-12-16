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
- **Origin and CSRF checks:** `/setup` takes forms only from the worker's own page (`Sec-Fetch-Site` is
  `same-origin`, or else `Origin` is the worker's own origin) and writes the sites' addresses into `ALLOWED_ORIGINS`;
  the list is enforced when the worker gives tokens, never on `/setup` itself. Require PKCE when exchanging grants at
  `/github/session`, and return grants after `#` (`fragment=1`) so host logs never see them.
- **Local CLI setup (`scripts/setup.mjs`):** against DNS rebinding, `setupRequest()` answers only at `127.0.0.1:<port>`
  on every request (sending `localhost:<port>` there and refusing any other `Host`), and GitHub's way back (`/created…`)
  only with the per-port setup cookie (`setupCookieName()`) the page set. The page hands that cookie out once, only to a
  request with the `?key=` in the address it opens, then answers only requests that carry it (`given`), and tells the
  terminal each refusal's problem once (`problemsToTell()`). Require an explicit `y`/`n` before saving keys. Keep
  testable logic in `src/setup.ts` and test against fakes (`GITHUB_WEB`, `GITHUB_API`).
- **Self-update provenance (`deploy/update.mjs`):** pack with `--ignore-scripts`, and check the packed file's integrity
  and npm's signed in-toto provenance (`release.yml` and that integrity) against its bytes before unpacking anything.
  Only then unpack it into a folder of its own for `npm audit signatures`, and after that copy the deploy files over.
- **Sites must still work without it:** token sign-in must always remain a working fallback (architecture rule 1).
