---
version: 1
title: Quickstart
description: Create a Goodfellow site and edit your first page in a few minutes, in your browser or on your computer.
section: start
order: 1.5
---

Pick the path that fits you best. To try the editor first without creating anything, open [the demo](https://goodfellowcms.com/demo/admin/).

## In your browser

No tools to install—everything happens in your browser tab, with a free GitLab or GitHub account.

1. Open the [setup page](/new-site).
2. Choose what the site is for and which starter to begin from, and keep the recommended host (**GitLab Pages** works free for personal, nonprofit, and business sites, including private projects).
3. Click **Continue**, sign in with GitLab (or GitHub), name the site, and create it. Goodfellow creates the repository and starts its first build.
4. Once the build finishes (usually a minute or two), open your site's address followed by `/admin/` and sign in with your account.
5. On the **Pages** screen, click **Edit** beside the home page. Click a heading to change its text, or drag a block from the list on the left onto the page.
6. Click **Publish**. Your host rebuilds the site, and the admin panel shows when the change is live.

If you chose Cloudflare, Netlify, or Vercel, connect the new repository to your host in [Put it online](/docs/put-it-online#3-choose-a-host) before opening `/admin/`. For one-click sign-in and inviting other editors, see [Editors and sign-in](/docs/sign-in).

## On your computer

If you'd rather try Goodfellow locally first, with [Node.js](https://nodejs.org) installed (see [supported versions](/docs/create-a-site#with-create-goodfellow)):

```sh
npm create goodfellow@latest my-site -- -y
cd my-site
npm run dev
```

1. Open <http://localhost:4321> to view the site, and <http://localhost:4321/admin> to open the admin panel. Locally there's no sign-in: changes save straight to the files in `content/`.
2. On the **Pages** screen, click **Edit** beside a page, change a block or add a new one, and click **Publish**.
3. Reload <http://localhost:4321> to see your change.

When you're ready to deploy it, follow [Put it online](/docs/put-it-online).

## Where to go next

- [Create a site](/docs/create-a-site) — all starters, hosts, CLI options, and what's in a site's folder.
- [Put it online](/docs/put-it-online) — GitHub, GitLab, Bitbucket, static hosts, and one-click sign-in.
- [Edit pages](/docs/edit-pages) — blocks, styling, drafts, and keyboard shortcuts.
- [Write blocks](/docs/write-blocks) — build your own React blocks, or use Goodfellow with [Next.js](/docs/nextjs).
