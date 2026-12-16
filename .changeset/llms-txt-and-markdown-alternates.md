---
"@goodfellow-cms/core": minor
"@goodfellow-cms/next": minor
"@goodfellow-cms/react": minor
"goodfellow": minor
---

Generate `/llms.txt` automatically in `goodfellow build` and `goodfellow-next finish` when the site's address is set (respecting `noIndex`, members-only visibility, and custom `public/llms.txt`; the file `goodfellow-next finish --server` writes into `public/` ends with a hidden line marking it as generated, so it's still refreshed after a fresh clone), and advertise parallel `.md` files in `public/` via `<link rel="alternate" type="text/markdown">`.
