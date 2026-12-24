---
"@goodfellow-cms/core": patch
"@goodfellow-cms/github": patch
"create-goodfellow": patch
---

On GitHub Pages, publishing again while the last publish is still being built no longer waits for it: the newer build, which includes both, takes its place. This comes with new sites' setup files. For an existing site, a developer can copy the starter's `.github/workflows/deploy.yml`.
