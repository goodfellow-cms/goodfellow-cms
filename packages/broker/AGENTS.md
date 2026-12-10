# Token Broker (`@goodfellow-cms/broker`)

Package invariants for the static token broker page. See [AGENTS.md](../../AGENTS.md) for repo-wide rules and
[architecture/token-broker.md](../../architecture/token-broker.md) for full protocol, setup, and test details.

## Invariants

- **Static, single-script page:** published as `site/` (built with Vite into one script with no inline code). It keeps
  editors' git tokens and AI keys in its own origin's storage so site pages and the framed admin panel never see them.
- **Framing boundaries:** the broker itself refuses to be framed. It frames the admin panel with `allow-same-origin`
  only (never `allow-top-navigation`), never frames its own origin (`sameOrigin`), respects pinned `BrokerSite.admin`,
  and prompts before framing a changed origin (`SHOWN_KEY`).
- **Default-deny policy (`policy.ts`):** every `GitBackend` call arriving over `serveBackend()` passes through
  `decide()`. Refuse workflow paths (`isWorkflowPath()`), refuse unknown methods (`reason: "unknown"`), validate every
  argument kind for `UNASKED` calls, and prompt the editor for code changes, custom code, executable media
  (`media-code`), Site address changes, access/domain/update changes, and plugin tasks. Every method in `brokerCalls()`
  must have a decision tested in `policy.test.ts`.
- **Anti-clickjacking and TOCTOU safety:** enforce `holdAnswers()` (`ANSWER_DELAY_MS`) after opening or refocusing a
  confirmation dialog. Reconstruct changes (`rebuiltChanges()`) before checking so the check and backend see identical
  inputs, and bind draft publishes to the exact changes checked.
- **Streaming AI proxy:** forward AI requests over the second `MessagePort` (`brokerAi()` / `brokerAiAnswers()`) without
  ever sending AI keys to the admin panel, and propagate `ai-stop` cancellations.
- **Release digests:** the build writes `site/files.json` with SHA-256 digests, which `@goodfellow-cms/admin` embeds as
  `BROKER_DIGESTS` so the Security tab copies only verified released files.
