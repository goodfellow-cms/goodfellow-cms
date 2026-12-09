---
"@goodfellow-cms/next": patch
"goodfellow": patch
"create-goodfellow": patch
---

New Next.js sites, and the company example, use Next.js 16.5.1, whose builds are faster. Goodfellow's own sharp moves to 0.35.6, the release Next.js 16.5 asks for, so a Next.js site installs one copy of it rather than two. Sites made before keep the Next.js they have until a developer moves it on.
