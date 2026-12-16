---
"create-goodfellow": patch
---

The sign-in service's setup page refuses a Cloudflare token that reaches a worker of the service's name in more than one account, and asks for a token for the one account it was deployed to. The setup pages that `pnpm run setup` opens on this computer, for the sign-in service and the Claude connector, now show themselves only in the browser that first opened them.
