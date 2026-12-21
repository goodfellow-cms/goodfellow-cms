---
"@goodfellow-cms/broker": patch
---

The token broker asks about a plugin install only where `plugins/installed/index.ts` and `package.json`'s dependencies match the plugin record it names, and refuses the publish otherwise.
