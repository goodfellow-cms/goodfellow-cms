---
"@goodfellow-cms/core": minor
"goodfellow": minor
"@goodfellow-cms/next": minor
---

Builds check the accessibility of only the pages whose HTML has changed. `goodfellow build` and `goodfellow-next finish` publish what axe-core found on each page as `goodfellow-checks.json`, and the next build reads it from the Site address and keeps what it found on pages that are the same, so a publish that changes one page checks one page. A page's scripts and `<link>`s don't count as a change, since their files' names change from build to build. On the docs site's 64 pages, that takes the checks from about 22 seconds to under a second. The file holds only hashes of pages and the rules they broke. Set `GOODFELLOW_CHECK_ALL=1` to check every page.
