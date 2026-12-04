---
"@goodfellow-cms/core": minor
"@goodfellow-cms/admin": minor
"create-goodfellow": minor
"@goodfellow-cms/github": minor
---

Cloudflare Workers is a host of its own beside Cloudflare Pages: `npm create goodfellow -- --host cloudflare-workers`, and the setup page, give a site `wrangler.jsonc`, which has Cloudflare serve the files the build writes, Wrangler to deploy them with, and the same nightly update and rebuild as Cloudflare Pages, through the Worker's deploy hook. The admin panel tells a Workers site from a Pages one, for its domain steps, the admin address check, and the note on videos. The steps for Cloudflare Pages now say how to reach Pages from Cloudflare's Create application page, and to turn on its build cache. `fakeGitHub()`'s `cloudflare.workers` simulates Workers Builds' check run, which comes only once a build is done.
