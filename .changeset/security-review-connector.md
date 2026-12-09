---
"@goodfellow-cms/mcp": patch
"@goodfellow-cms/ai": patch
"@goodfellow-cms/next": patch
"create-goodfellow": patch
---

Fix findings from a security review of the Claude connector, the AI server, `next dev`, and the sign-in service's updates. The connector's screenshots load only the site's own address and public `https://` ones, never a development server's API but for what pages read, however its path is spelled, every request going through a proxy of the connector's own that resolves each host and refuses this computer and private networks before connecting, redirects included, block service workers and other windows, take no picture of a page redirected onto this computer or its network, hand a draft's files only to the site's own preview page, and start the browser with only the variables it needs. Its `publish` refuses drafts that change code, owners' settings, owners-only block settings (those of blocks only templates have included), or who can see a page, while publishing what `update_settings` writes where Site settings leaves out a setting with a default, and `delete_page` and `move_page` refuse pages only members see; `get_synced_block` checks its language. The AI server sends answers on only as JSON, event streams, or plain text, with `nosniff`. `next dev`'s local backend checks every port `next dev` may answer on before answering. The sign-in service's updates check a release's provenance before unpacking it, and read attestations only from npm.
