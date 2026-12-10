---
"@goodfellow-cms/core": patch
"goodfellow": patch
---

Hardening from a security review of Goodfellow's Node.js tools and sanitizing:

- Plugins' build steps may write only plain paths in the built site, never a pattern or the admin panel's and builds' own folders and files (`admin/`, `admin.html`, `assets/`, `_next/`, `_headers`, `_redirects`, Cloudflare's `_worker.js` and `_routes.json`, or `goodfellow-*.json`), checked with `isPluginWritePath()`; a step in a file at the site's root reads only that file, a step's own folder is checked for secrets whatever it's called (`..shared` included), a step isn't run where a path it may write goes through a link in the built site, and a plugin's declarations are checked before its steps or tasks run.
- The task runner holds every plugin to what its own `goodfellow-plugin.json` declares, read from the site's files rather than the description: a package's at its root, and a plugin of the site's own from beside its task's module or the nearest folder above it. A plugin with tasks and no `goodfellow-plugin.json`, or one that can't be read, isn't run, so a plugin of the site's own with tasks now needs one, written with `pluginManifest()`. The runner also refuses a description naming a plugin by another's id; the accessibility checks read built pages with their scripts and navigation turned off.
- SVG uploads keep CSS addresses only where CSS reads them as the address that was checked (a quoted one may have spaces and parentheses), and the CSS reader behind custom code's and themes' checks now skips strings and escapes as browsers do, so a comment's end inside one can't hide an address from them, a `/*` in an unquoted `url(…)` starts no comment, and an escaped CR LF carries a string on, as browsers read them. Custom code's links are read with the URL parser browsers follow, so controls at an address's ends and backslashes after `https:` don't hide another site.
- Editors' limits read every page file at an address, so a translation can't be published into someone else's section under another file name.
- On Windows, npm and npx run as their own scripts under Node, so no shell reads their arguments, and the shell is used only where those can't be found, refusing what cmd.exe would read inside quotes.
- `goodfellow broker add` copies only the token broker's files with the SHA-256 the release's build recorded, as the Security tab does.
- Provenance is refused where npm's integrity isn't SHA-512, rather than matching a statement with no digest, and a build whose git history can't show which theme release the site had stops while an early-installed theme is still young, saying whether the checkout is shallow, isn't a git repository, hasn't the release before in its history, or has a record there it can't read; a release old enough goes ahead whatever the history shows.
- The development servers' file list refuses a folder linked outside the editable folders, as reading does, checking the folder itself.
- Host rules cover `/admin` without a trailing slash and the editor's page a Next.js export without trailing slashes writes (`admin/editor.html`), on Cloudflare, Netlify, and Vercel, and the starters' `vercel.ts` writes the same.
- Rich text's image `srcset` addresses are checked with character references spelled out, and written as they came, so browsers spell them out only once.
