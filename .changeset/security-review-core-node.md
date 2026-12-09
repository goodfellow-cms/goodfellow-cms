---
"@goodfellow-cms/core": patch
"goodfellow": patch
---

Hardening from a security review of Goodfellow's Node.js tools and sanitizing:

- Plugins' build steps may write only plain paths in the built site, never a pattern or the admin panel's and builds' own folders and files (`admin/`, `assets/`, `_next/`, `_headers`, `_redirects`, or `goodfellow-*.json`), checked with `isPluginWritePath()`; a step in a file at the site's root reads only that file, and a plugin's declarations are checked before its steps or tasks run.
- The task runner holds a plugin installed as a package to what its own `goodfellow-plugin.json` declares, and refuses a description naming a plugin by another's id; the accessibility checks read built pages with their scripts and navigation turned off.
- SVG uploads keep CSS addresses only where CSS reads them as the address that was checked, and the CSS reader behind custom code's and themes' checks now skips strings and escapes as browsers do, so a comment's end inside one can't hide an address from them.
- Editors' limits read every page file at an address, so a translation can't be published into someone else's section under another file name.
- On Windows, npm and npx run as their own scripts under Node, so no shell reads their arguments, and the shell is used only where those can't be found, refusing what cmd.exe would read inside quotes.
- `goodfellow broker add` copies only the token broker's files with the SHA-256 the release's build recorded, as the Security tab does.
- Provenance is refused where npm's integrity isn't SHA-512, rather than matching a statement with no digest, and a build whose checkout is too shallow to show which theme release the site had stops while an early-installed theme is still young.
- The development servers' file list refuses a folder linked outside the editable folders, as reading does.
- Host rules cover `/admin` without a trailing slash and the editor's page a Next.js export without trailing slashes writes (`admin/editor.html`), on Cloudflare, Netlify, and Vercel, and the starters' `vercel.ts` writes the same.
- Rich text's image `srcset` addresses are checked with character references spelled out.
