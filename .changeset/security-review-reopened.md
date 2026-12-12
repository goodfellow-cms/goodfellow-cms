---
"@goodfellow-cms/github": patch
"@goodfellow-cms/bitbucket": patch
"@goodfellow-cms/ai": patch
---

Close four gaps left by earlier security fixes. GitHub's and Bitbucket's backends refuse a branch whose name would reach another of the host's addresses, and their site setup refuses such workspaces, file paths, workflows, secrets, accounts, apps, and codes. A full-stack site's publishing app is refused where it's also installed on another account, whose repositories its key could change. The AI assistant's server sends answers on only with a content type it writes itself, never the AI service's own, and marks its refusals `nosniff` too. The sign-in worker reads which addresses are this computer's or a private network's with the same checks as the rest of Goodfellow.
