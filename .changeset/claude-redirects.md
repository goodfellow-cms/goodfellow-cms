---
"@goodfellow-cms/core": patch
"@goodfellow-cms/mcp": patch
---

Claude's `publish` takes a draft's redirects only where they follow the pages the draft moves; any other change to redirects goes for review. Adds `redirectsFollowMoves()` to core. A page the draft made and then moved counts as moved too.
