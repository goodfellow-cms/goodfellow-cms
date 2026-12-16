---
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

Publishing an update now checks `content/updates.json` too: an update may only add the release it went back from to `skip`, or take out the release it chose, as `goodfellow update` does, and leaves `automatic` as it was. Sites made before this keep the earlier check in their workflows until they copy the new one from the starter.
