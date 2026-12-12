---
"goodfellow": patch
"@goodfellow-cms/core": patch
"create-goodfellow": patch
---

`goodfellow dev` and `goodfellow preview` send the headers hosts send. The media library's SVGs are sandboxed, at any spelling of their address, the preview's files and the dev server's media, admin panel, and frames say `nosniff`, the admin panel can't be framed by other sites, and the preview follows the build's `_headers` rules. Both serve only files inside their folders, even where a link in them leads elsewhere, and each frame's files come only from its own folder. The preview listens only on this computer unless it's given `--network`, and answers only `GET` and `HEAD`. An address the dev server can't read no longer stops it.

A site whose editors sign in at a token broker can now use the editor on Cloudflare, Netlify, and Vercel. The editor's frames had refused to load under the broker's page. On Vercel, the header rules keep the site's own Content Security Policy where another rule replaces it, and the admin panel's rules hold at every address it opens at, `/admin` and `/admin.html` included. A static site on Vercel gets these by copying the starter's `vercel.ts`.

`create-goodfellow --broker` with `--content` points the sign-in page at the content's repository, and every way of making a sign-in page refuses a domain other sites share, or one that isn't a domain, in any case. `--plugin` lists everything a plugin asks for, in plain text, and, run at a terminal without `--yes`, asks before installing it (with `--yes`, or where its input isn't a terminal, naming the plugin approves it). A sign-in page's domain is checked before anything is written. Build logs print an editor's page title on one line, with GitHub Actions' older `##[` commands broken up.
