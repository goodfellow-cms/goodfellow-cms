---
"@goodfellow-cms/core": minor
"@goodfellow-cms/admin": minor
"@goodfellow-cms/github": minor
"@goodfellow-cms/gitlab": minor
"@goodfellow-cms/bitbucket": minor
"@goodfellow-cms/broker": minor
"@goodfellow-cms/mcp": minor
---

The admin panel now says when someone else publishes while it's open. It checks about once a minute while its tab is shown, and as soon as you come back to it. If they changed what you're editing, the editor offers **Load their version**, keeping your own changes to put back afterwards, or **Keep editing**. Other screens show a bar with **Show their changes**. Backends have a new `latestRevision()`, which gives the live branch's newest commit without moving the revision reads see.
