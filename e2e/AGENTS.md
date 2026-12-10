# End-to-End Tests (`e2e/`)

Guidance for Playwright end-to-end tests. See [AGENTS.md](../AGENTS.md) for repo-wide rules and
[architecture/tooling-and-ci.md](../architecture/tooling-and-ci.md) for CI details.

## Servers, spec groups, and running tests

- **End-to-end tests:** `pnpm test:e2e` runs Playwright against `goodfellow dev` serving a copy of the starter site in
  `e2e/.site` (reset before every test), against production builds of the starter with each git backend
  (`e2e/.site-github`, `e2e/.site-gitlab`, and `e2e/.site-bitbucket`, `bitbucket.spec.ts`), whose API calls go to the
  fakes, against `next dev` serving a copy of the Next.js starter (`e2e/.site-next`), against a static export of the
  Next.js starter served from `/site/` (`e2e/.site-next-base`), against a full-stack build of the Next.js starter run
  with `next start` (`e2e/.site-next-server`, see Full-stack Next.js sites), against the company example built into a
  Cloudflare Worker with vinext and served in workerd by `vite preview`, with a local D1 database holding an admin, an
  editor, a subscriber, and a reader who buys a subscription from a fake Stripe (`e2e/.site-company`,
  `start-company-site.mjs`, `company.spec.ts`, which fails where `vinext check` finds anything it doesn't fully
  support), against a production build of the starter as a demo (`e2e/.site-demo`, `demo.spec.ts`), against a production
  build of the starter with its content linked from a repository of its own (`e2e/.site-content`,
  `content-repository.spec.ts`), against a production build of the starter with an admin address, `localhost`, beside
  its Site address, `127.0.0.1` (`e2e/.site-admin`, `admin-domain.spec.ts`, also run in Firefox and WebKit, and
  `plugin-installs.spec.ts`), against a production build of the starter whose editors sign in at the built token broker
  (`e2e/.site-broker` and `e2e/.broker`, `broker.spec.ts`), against a production build of the starter with every
  registry block installed, whose islands run with Preact (`e2e/.site-preact`, `scripts/start-preact-site.mjs`,
  `preact.spec.ts`), and against the documentation site built and served from `/goodfellow-cms/` (`e2e/.site-docs`,
  `docs-site.spec.ts`, and `site-setup.spec.ts` for the setup page, against the fakes). The Next.js copies use the
  template's installed packages. Every copy but the subfolder export also has interactive test blocks from
  `e2e/fixtures/blocks`, which `islands.spec.ts` runs on each. `blocks.spec.ts` adds and removes registry blocks, with
  the built registry in place of jsDelivr; resetting a copy also resets its `blocks/installed/`, `components/`, `lib/`,
  and `hooks/`. A run that names spec files (`pnpm --filter @goodfellow-cms/e2e exec playwright test next islands`)
  starts only the `goodfellow dev` site and the servers those specs use, which `playwright.config.ts` finds by each
  server's `usedBy` pattern (its port, or the constant naming it), reading the run's filters as Playwright does
  (`testFilters()`, by `TEST_OPTIONS`, which `scripts/test-groups.mjs` checks against `playwright test --help` and
  `pnpm test` covers, so an option's value, such as `--trace off`'s, is never taken for a spec, and an option it doesn't
  know starts every server), since every server at once takes more memory than some computers have, CI's runners
  included; so `pnpm test:e2e` runs the specs in groups, one Playwright run after another (`scripts/test-groups.mjs`,
  with `specGroups()`, each group starting at most `GROUP_SERVERS` servers besides the `goodfellow dev` site, and naming
  its specs in `E2E_SPECS` (`SPECS_VARIABLE`), since the filters it gives Playwright are patterns, which the config
  never reads as such: other file filters are read as text), passing its options, such as `--project chromium`, to each.
  `playwright test` without files, or with `E2E_ALL_SERVERS=1`, starts them all. A new server needs a `usedBy` pattern
  its specs match. Install the browsers once with
  `pnpm --filter @goodfellow-cms/e2e exec playwright install chromium firefox webkit` (Firefox and WebKit only run
  `admin-domain.spec.ts` and `preact.spec.ts`; `--project chromium` runs without them), or point
  `PLAYWRIGHT_CHROMIUM_EXECUTABLE` at a Chromium that's already installed. Every server's Node processes, builds
  included, load `fixtures/google-fonts.mjs` through `NODE_OPTIONS` (`playwright.config.ts`'s `server()`), which answers
  Google Fonts' addresses with a made-up stylesheet and a subset of Inter, so no build depends on reaching Google.
