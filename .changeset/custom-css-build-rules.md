---
"@goodfellow-cms/core": patch
"@goodfellow-cms/admin": patch
"@goodfellow-cms/next": patch
"goodfellow": patch
---

Custom CSS can't use rules that make the site's build load other files: `@import` of anything but an `http://` or `https://` address, `@plugin`, `@config`, `@reference`, `@source`, and `@tailwind`. `goodfellow build`, `goodfellow dev`, and Next.js builds and development servers (as `withGoodfellow()` reads the config) stop with a message naming them, and the admin panel's Custom CSS tab says so before publishing. They belong in the site's own stylesheet. `customCssBuildRules()` and `customCssBuildProblem()` find them.
