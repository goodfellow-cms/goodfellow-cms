---
"@goodfellow-cms/admin": patch
"@goodfellow-cms/core": patch
"@goodfellow-cms/github": patch
"@goodfellow-cms/gitlab": patch
"@goodfellow-cms/bitbucket": patch
"goodfellow": patch
---

Fix findings from a security review of the admin panel. With a token broker, the owner token is asked for in the broker's dialog, the AI panel takes no keys where the editor signed in at the broker, and says a service of one's own can't be used there, and a sign-in or AI keys kept at the admin panel's address from before are forgotten even where the host can't be reached, through a new `GitHost.forget()`. Signing out forgets drafts kept in the browser, after any save under way, and keeps nothing saved later. Plugins' server requests don't follow redirects, and frames connect only while they show the admin panel's own page, which sends back a key its address carries, plugins' only once. The registry's and broker's files are refused where the admin panel was built without their digests. Imports and media moved back from storage are downloaded without the site's cookies, and imports refuse the site's own address. SVGs shown from memory are cleaned first. English's words about signing in, tokens, and the like stay Goodfellow's, language packs can't be for English, and more of the admin panel's security prompts show their English beside a translation. Site imports say when the admin panel's words, a comments service, or a form service come in, and refuse archives larger than an export could be, counting what a stored file says it holds and what it really copies. A plugin's code review that fails, or couldn't fetch a package's code, says so and doesn't allow installing, uploads to media storage refuse files that start as a page does, and owners-only settings are locked in lists, groups, and settings a block resolves.
