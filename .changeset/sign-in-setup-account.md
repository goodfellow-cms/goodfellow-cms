---
"create-goodfellow": patch
---

The sign-in service's setup page refuses a Cloudflare token that reaches a worker of the service's name in more than one account, or more than 20 accounts, and asks for a token for the one account it was deployed to. Each deploy gives the service a random `WORKER_ID`, and the setup page takes only the worker that has it for itself. The setup pages that `pnpm run setup` opens on this computer, for the sign-in service and the Claude connector, now open only at the address the setup prints, with its key, and show themselves only in the browser that first opened them; a browser that keeps no cookies is told to use one that does, and each problem is said once in the terminal.
