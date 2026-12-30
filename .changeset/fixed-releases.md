---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

Sites' overrides now take glob 15.0.5, minimatch 11.0.25 (under both of the packages sigstore brings that use it), and ws 8.23.2 (under happy-dom, and under wrangler's miniflare and Vite plugin on full-stack sites), which fix security advisories. Updates move older sites to them. The sign-in service's wrangler takes the same ws.
