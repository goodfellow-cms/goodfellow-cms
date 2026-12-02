---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

Sites' overrides now take glob 14.0.6, minimatch 11.0.8, ws 8.23.0 (under happy-dom, and under wrangler's miniflare and Vite plugin on full-stack sites), and fflate 0.7.5 (under satori, which vinext brings full-stack sites), which fix security advisories. Updates move older sites' overrides to them, and install again the copies their lockfile keeps that the overridden packages use, wherever npm put them, where the override no longer takes their release.
