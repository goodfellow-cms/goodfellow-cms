---
"@goodfellow-cms/core": minor
"goodfellow": minor
"@goodfellow-cms/next": minor
"create-goodfellow": minor
---

Builds keep the smaller copies of the media library's photos between builds, so a publish makes copies only of photos that are new or changed: each copy is kept by a hash of the photo, its width, and sharp's release and settings, in `node_modules/.cache/goodfellow/` for `goodfellow build` and `.next/cache/goodfellow/` for Next.js, or in the folder `GOODFELLOW_CACHE_DIR` names. New sites' GitHub Pages builds keep that folder, and the Next.js starter's keep Next.js's whole cache, which took a build from about 25 seconds to 7; their GitLab Pages job keeps it in a cache of its own. Existing sites keep their workflows until a developer copies the starter's.
