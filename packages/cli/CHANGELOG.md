# goodfellow

## 0.18.2

### Patch Changes

- Updated dependencies [c728e72]
- Updated dependencies [d280280]
- Updated dependencies [1234490]
- Updated dependencies [ad6980c]
  - @goodfellow-cms/core@0.18.2
  - @goodfellow-cms/react@0.18.2
  - @goodfellow-cms/admin@0.18.2

## 0.18.1

### Patch Changes

- 08d0a1c: Publishing is faster. `goodfellow build` makes the site's, the editor's, and plugins' bundles at once rather than one after another, and looks for each time zone's clock changes once rather than for every event. GitHub Pages workflows for new sites notice sooner that a publish is live. Existing sites can copy the `reporting_interval` and `error_count` lines at the end of the starter's `.github/workflows/deploy.yml`.
- Updated dependencies [08d0a1c]
- Updated dependencies [a7b83de]
- Updated dependencies [a06cd2b]
- Updated dependencies [edae184]
- Updated dependencies [ae2d60a]
- Updated dependencies [de65697]
- Updated dependencies [d6173e8]
- Updated dependencies [bfb617d]
- Updated dependencies [64d39c5]
- Updated dependencies [05193c5]
  - @goodfellow-cms/core@0.18.1
  - @goodfellow-cms/admin@0.18.1
  - @goodfellow-cms/react@0.18.1

## 0.18.0

### Minor Changes

- ecce389: Generate `/llms.txt` automatically in `goodfellow build` and `goodfellow-next finish` when the site's address is set (respecting `noIndex`, members-only visibility, and custom `public/llms.txt`; the file `goodfellow-next finish --server` writes into `public/` ends with a hidden line marking it as generated, so it's still refreshed after a fresh clone), and advertise parallel `.md` files in `public/` via `<link rel="alternate" type="text/markdown">`.
- bf97ed9: Add `sameAs` organization profile links in Site Settings (`Organization.sameAs`), `author` (`Person`) and `updated` (`dateModified`, `article:modified_time`) metadata on dated collection items, `<lastmod>` in `sitemap.xml`, and `data-language` / `language-*` tags on Code blocks.

### Patch Changes

- 5c51c98: Custom CSS can't use rules that make the site's build load other files: `@import` of anything but an `http://` or `https://` address, `@plugin`, `@config`, `@reference`, `@source`, and `@tailwind`. `goodfellow build`, `goodfellow dev`, and Next.js builds and development servers (as `withGoodfellow()` reads the config) stop with a message naming them, and the admin panel's Custom CSS tab says so before publishing. They belong in the site's own stylesheet. `customCssBuildRules()` and `customCssBuildProblem()` find them.
- d0a6b5e: `goodfellow due`, `goodfellow-next due`, and the site checks a build lists put a page's title, a link's address, and other text from the site's content on one line in the log, as the build's note about the next scheduled change already did.
- bf8f183: The line `goodfellow build` prints about a failed build writes each `#` in its JSON as an escape, which reads back the same, and its GitHub Actions annotation shows `##[` in the message as `## [`. The nightly check's report keeps the live site's date to one line, and the WordPress and Markdown import and export reports write each line as one line, with control characters and `##[` taken out of the names and notes they show. An export's report names the file or folder written as it is, in quotes with escapes where its name holds a control character or `##[`.
- f2f4981: Goodfellow's Next.js sites use Next.js 16.5.2, Next.js's security release for 16.5, and updates now keep existing Next.js sites on it. `goodfellow-next update`, the nightly update, and the Updates screen move `next` (with `eslint-config-next` and `@next/*` packages on the same release) to the release Goodfellow's Next.js sites use (`SITE_NEXT`), where the site still has one Goodfellow's starter wrote (`EARLIER_SITE_NEXT`: 16.3.8, 16.4.1, 16.4.3, 16.4.5, or 16.5.1). A release or range of Next.js the site chose itself is left alone, as site-chosen overrides are, and going back to an older Goodfellow release never moves Next.js back. Where Goodfellow is already up to date, the update moves only Next.js, once the Goodfellow release the site has installed is three days old, and publishes it as "Update Next.js to …", so sites get 16.5.2 the night after they install this release.
  
  The check that publishes the nightly update now lets it change Next.js's packages to plain versions. Sites' setup files keep the check they were made with, since updates can't change them, so on a site whose check is older, the update still installs Goodfellow, leaves Next.js as it is, and the Updates screen says that Next.js waits until a developer brings the setup files up to date, after which updates move it by themselves. Setup files that can't be read keep Next.js where it is too, rather than stopping the update, and the Updates screen says when Next.js waits for a later night. New sites, and the company example, start on Next.js 16.5.2.
- c80b0b3: Goodfellow uses Puck 0.24.3 (from 0.24.1), which includes Puck's fix for sanitizing richtext fallback HTML (`GHSA-39mc-c4jc-8q4q`), retains the selected item when switching viewports, fixes dragging in Firefox, keeps inline edits syncing after keyboard undo, avoids duplicate drawer items and nested interactive aria attributes in the outline, and fixes nested slot and `resolveFields` handling. Puck's `@puckeditor/cli` pin (`PUCK_CLI`) moves to `0.25.0-canary.8b6e0f33` (the release tagged `latest` when 0.24.3 was published), with the previous pin recorded in `EARLIER_SITE_OVERRIDES` so `goodfellow update` updates older sites' overrides while leaving any site-chosen pin alone.
- e0aab5e: The `goodfellow` CLI uses Vite 8.3.8 (from 8.3.4), and the broker's page is built with it too.
- Updated dependencies [b0d3156]
- Updated dependencies [dbe1343]
- Updated dependencies [c86555d]
- Updated dependencies [be647df]
- Updated dependencies [80aca2d]
- Updated dependencies [93c9882]
- Updated dependencies [fb1de2d]
- Updated dependencies [5c51c98]
- Updated dependencies [6b5ecf4]
- Updated dependencies [8947a60]
- Updated dependencies [41e6e01]
- Updated dependencies [be12ecd]
- Updated dependencies [38350d1]
- Updated dependencies [3820451]
- Updated dependencies [9b62121]
- Updated dependencies [febec70]
- Updated dependencies [40d4388]
- Updated dependencies [ecce389]
- Updated dependencies [d0a6b5e]
- Updated dependencies [bf8f183]
- Updated dependencies [32f7374]
- Updated dependencies [f2f4981]
- Updated dependencies [573c033]
- Updated dependencies [140515d]
- Updated dependencies [d0853f2]
- Updated dependencies [c607944]
- Updated dependencies [c80b0b3]
- Updated dependencies [5f05130]
- Updated dependencies [49af9df]
- Updated dependencies [a757814]
- Updated dependencies [bf97ed9]
- Updated dependencies [f5dc46f]
- Updated dependencies [76a3aea]
- Updated dependencies [bab23e3]
- Updated dependencies [e65bfe8]
- Updated dependencies [997d7e0]
  - @goodfellow-cms/admin@0.18.0
  - @goodfellow-cms/core@0.18.0
  - @goodfellow-cms/react@0.18.0

## 0.17.0

### Minor Changes

- c2e4390: Every plugin with tasks now needs a `goodfellow-plugin.json`, a plugin of the site's own (`./…`) included, beside its task's module or in the nearest folder above it, written with `pluginManifest()`. The task runner holds a plugin to what that file declares, read from the site's files rather than the description the site's code wrote, and doesn't run a plugin without one, whatever `plugins/installed/installed.json` approved. Add one to each plugin of your site's own that has tasks before updating.

### Patch Changes

- e3c0e07: New Next.js sites, and the company example, use Next.js 16.5.1, whose builds are faster. Goodfellow's own sharp moves to 0.35.6, the release Next.js 16.5 asks for, so a Next.js site installs one copy of it rather than two. Sites made before keep the Next.js they have until a developer moves it on.
- b1b6f43: Fix findings from a security review of the admin panel. With a token broker, the owner token is asked for in the broker's dialog, the AI panel takes no keys where the editor signed in at the broker, and says a service of one's own can't be used there, and a sign-in or AI keys kept at the admin panel's address from before are forgotten even where the host can't be reached, through a new `GitHost.forget()`, and in the owner's browser as soon as they publish the broker's address. Signing out forgets drafts kept in the browser, after any save under way, and keeps nothing saved later, in any tab, saying so rather than reporting a save, even where the browser's local storage is full, and says so where the browser can neither remove them nor mark them for removal and tell its other tabs. A sign-in kept from before the broker is forgotten after ten seconds where the host doesn't answer, and the host keeps nothing a restore already under way saves after that. Plugins' server requests don't follow redirects, and frames connect only while they show the admin panel's own page, which sends back a key its address carries, plugins' only once. The registry's and broker's files are refused where the admin panel was built without their digests. Imports and media moved back from storage are downloaded without the site's cookies, and imports refuse the site's own address. SVGs shown from memory are cleaned first. English's words about signing in, tokens, and the like stay Goodfellow's, language packs can't be for English, and more of the admin panel's security prompts show their English beside a translation. Site imports say when the admin panel's words, a comments service, or a form service come in, and refuse archives larger than an export could be, counting what a stored file says it holds and what it really copies. A plugin's code review that fails, or couldn't fetch a package's code, says so and doesn't allow installing, uploads to media storage refuse files that start as a page does, and owners-only settings are locked in lists, groups, and settings a block resolves. A block drawn for an editor plugin (`session.draw()`) has only the places for slots drawing made, not ones its own markup made, and none of what would style or run in the plugin's page, which a Custom HTML block used as written could hold.
- 6ae3cee: Fix findings from a security review of full-stack sites' API, the token broker, and the GitHub, GitLab, and Bitbucket backends. Full-stack sites' API refuses two changes to one file in one write, and reviews of changes made from an older version of the site. The broker refuses paths that aren't plain. Backends refuse `.` and `..` wherever a value goes into the host's addresses, send sign-ins only to `https://` host addresses, and refuse writes to paths that aren't plain. GitHub's sign-in revokes tokens a renewal brings after signing out, its publishing app's token is never given out again once GitHub refuses it, and its setup takes only `https://` links. GitLab's backend publishes against the branch's newest commit, lists every open review, never counts "No one" as editors being able to publish, ends its OAuth sign-in at GitLab on sign-out, keeping nothing a renewal brings afterwards, passes tasks' input in base64 so GitLab can't read variables in it, and turns updates on only where the pipeline has an update job, keeping wildcard protections' levels, read from every page of the project's protections. GitLab Pages domains given with capitals are still taken. Bitbucket's sign-in needs write access, and its changed files are listed in full or not at all. Redirect sign-ins always take the code or token out of the address, even where what the tab kept can't be read.
- ed34449: Hardening from a security review of Goodfellow's Node.js tools and sanitizing:
  
  - Plugins' build steps may write only plain paths in the built site, never a pattern or the admin panel's and builds' own folders and files (`admin/`, `admin.html`, `assets/`, `_next/`, `_headers`, `_redirects`, Cloudflare's `_worker.js` and `_routes.json`, or `goodfellow-site.json`, `goodfellow-build.json`, and `goodfellow-checks.json`), checked with `isPluginWritePath()`; a step in a file at the site's root reads only that file, a step's own folder is checked for secrets whatever it's called (`..shared` included), a step isn't run where a path it may write goes through a link in the built site, and a plugin's declarations are checked before its steps or tasks run.
  - The task runner holds every plugin to what its own `goodfellow-plugin.json` declares, read from the site's files rather than the description: a package's at its root, and a plugin of the site's own from beside its task's module or the nearest folder above it. A plugin whose `goodfellow-plugin.json` can't be read isn't run. The runner also refuses a description naming a plugin by another's id; the accessibility checks read built pages with their scripts and navigation turned off.
  - SVG uploads keep CSS addresses only where CSS reads them as the address that was checked (a quoted one may have spaces and parentheses, and a quoted picture in the file its type's `;`), and the CSS reader behind custom code's and themes' checks now skips strings and escapes as browsers do, so a comment's end inside one can't hide an address from them, a hash or at-keyword (`#url`, `@url`) is never read as a `url(`, a `/*` in an unquoted `url(…)` starts no comment, and an escaped CR LF carries a string on, as browsers read them. Custom code's links are read with the URL parser browsers follow, so controls at an address's ends and backslashes after `https:` don't hide another site.
  - Editors' limits read every page file at an address, so a translation can't be published into someone else's section under another file name.
  - On Windows, npm and npx run as their own scripts under Node, so no shell reads their arguments, and the shell is used only where those can't be found, refusing what cmd.exe would read inside quotes.
  - `goodfellow broker add` copies only the token broker's files with the SHA-256 the release's build recorded, as the Security tab does.
  - Provenance is refused where npm's integrity isn't SHA-512, rather than matching a statement with no digest, and a build whose git history can't show which theme release the site had stops while an early-installed theme is still young, saying whether the checkout is shallow, isn't a git repository, hasn't the release before in its history, or has a record there it can't read; a release old enough goes ahead whatever the history shows.
  - The development servers' file list refuses a folder linked outside the editable folders, as reading does, checking the folder itself.
  - Host rules cover `/admin` without a trailing slash and the editor's page a Next.js export without trailing slashes writes (`admin/editor.html`), on Cloudflare, Netlify, and Vercel, and the starters' `vercel.ts` writes the same.
  - Rich text's image `srcset` addresses are checked with character references spelled out, and written as they came, so browsers spell them out only once.
- 7667ff8: `goodfellow dev` and `goodfellow preview` send the headers hosts send. The media library's SVGs are sandboxed, at any spelling of their address, the preview's files and the dev server's media, admin panel, and frames say `nosniff`, the admin panel can't be framed by other sites, and the preview follows the build's `_headers` rules. Both serve only files inside their folders, even where a link in them leads elsewhere, and each frame's files come only from its own folder. The preview listens only on this computer unless it's given `--network`, and answers only `GET` and `HEAD`. An address the dev server can't read no longer stops it.
  
  A site whose editors sign in at a token broker can now use the editor on Cloudflare, Netlify, and Vercel. The editor's frames had refused to load under the broker's page. On Vercel, the header rules keep the site's own Content Security Policy where another rule replaces it, and the admin panel's rules hold at every address it opens at, `/admin` and `/admin.html` included. A static site on Vercel gets these by copying the starter's `vercel.ts`.
  
  `create-goodfellow --broker` with `--content` points the sign-in page at the content's repository, and every way of making a sign-in page refuses a domain other sites share, or one that isn't a domain, in any case. `--plugin` lists everything a plugin asks for, in plain text, and, run at a terminal without `--yes`, asks before installing it (with `--yes`, or where its input isn't a terminal, naming the plugin approves it). A sign-in page's domain is checked before anything is written. Build logs print an editor's page title on one line, with GitHub Actions' older `##[` commands broken up.
- e3427ab: Hardening from a security review of Goodfellow's rendering, blocks, and registry:
  
  - The Code block and Entry field show only HTML they made as the page was prepared, never highlighted code or Markdown a page's file says they made: until then, and wherever it isn't prepared, Code shows its code as text and Entry field its Markdown without highlighting, with its links canonical and under the base path as preparing the page leaves them. The editor runs `resolveData` on the header, footer, and synced blocks it draws, so they stay highlighted there, showing what's chosen now while it's resolving, never what was chosen before.
  - Islands, and the site data pages with islands carry for the browser, get the site without members-only collections, as Next.js's Client Components do.
  - On sites that ask visitors first, Custom HTML used as written waits for their agreement when it has anything that loads or runs, such as images, media, CSS addresses, or event handlers, not only scripts and frames (styles without addresses, drawings, and forms show at once; CSS is read with its character references and escapes spelled out, a CR LF ending an escape as one character, tags read by HTML's own spaces, so a no-break space starts or stays in a value, only in tags, values included, while text that names `url()` and references in text stay text, and an `=` or a quote in an unquoted attribute value starts nothing), and its scripts run after Next.js's navigations however their tag is written. HTML that would end the held template early is made safe, and what still loads after that waits too.
  - An item's values never go into a `style` attribute of HTML a template shows as written, and go into a table's formatted cells escaped, as into rich text.
  - The Document viewer frames a PDF only where its address, read as a browser reads it, is in the media library or its storage's own folder.
  - Islands' HTML keeps every template in its place whatever characters the page's text holds.
  - Numeric character references to no character read as the replacement character in feeds and highlighted code, rather than throwing; islands and images read only the build's own modules and the media library's own details; and photo credits never link to an address that would run code.
- Updated dependencies [c088d09]
- Updated dependencies [c2e4390]
- Updated dependencies [b1b6f43]
- Updated dependencies [6ae3cee]
- Updated dependencies [65a63ac]
- Updated dependencies [ed34449]
- Updated dependencies [7667ff8]
- Updated dependencies [e3427ab]
- Updated dependencies [2b2c52c]
  - @goodfellow-cms/core@0.17.0
  - @goodfellow-cms/admin@0.17.0
  - @goodfellow-cms/react@0.17.0

## 0.16.0

### Minor Changes

- 072533d: Builds check the accessibility of only the pages whose HTML has changed. `goodfellow build` and `goodfellow-next finish` publish what axe-core found on each page as `goodfellow-checks.json`, and the next build reads it from the Site address and keeps what it found on pages that are the same, so a publish that changes one page checks one page. A page's scripts and `<link>`s don't count as a change, since their files' names change from build to build. On the docs site's 64 pages, that takes the checks from about 22 seconds to under a second. The file holds only hashes of pages and the rules they broke. Set `GOODFELLOW_CHECK_ALL=1` to check every page.
- 83dab8a: Builds keep the Google Fonts files they copy into the site in the same cache as photos' smaller copies, and read them from there next time. Where Google can't be reached, pages use the files an earlier build kept, rather than loading them from Google.
- 6d41d87: Builds keep the smaller copies of the media library's photos between builds, so a publish makes copies only of photos that are new or changed: each copy is kept by a hash of the photo, its width, and sharp's release and settings, in `node_modules/.cache/goodfellow/` for `goodfellow build` and `.next/cache/goodfellow/` for Next.js, or in the folder `GOODFELLOW_CACHE_DIR` names. New sites' GitHub Pages builds keep that folder, and the Next.js starter's keep Next.js's whole cache, which took a build from about 25 seconds to 7; their GitLab Pages job keeps it in a cache of its own. Existing sites keep their workflows until a developer copies the starter's.

### Patch Changes

- 635516b: Calendar files' events are stamped (`DTSTAMP`) with when each file last changed, rather than when it was built: `SOURCE_DATE_EPOCH` where it's set and otherwise the latest commit's time, or, where it's later, the last `showFrom` or `hideAfter` that came due of an event the file has or had, since that puts an event in or takes one out with no new commit. So `goodfellow build` and `goodfellow-next finish` write the same calendars from the same files, an unchanged site's nightly build doesn't upload them again, and one calendar's schedules leave the others as they were. Schedules of items that aren't events, or that hide them before they show them, change no calendar. Collections whose items come from another system are still stamped when they're written, since their items change without a commit, and so are a site's calendars where it has neither `SOURCE_DATE_EPOCH` nor a git history. A calendar's time zone (`VTIMEZONE`) still covers the years around the build's, and comes from Node.js's time zone data, so it can change at New Year in UTC, or with a newer Node.js. `sourceDate()` from `@goodfellow-cms/core/node` gives the files' time, and `calendarStamp()` from `@goodfellow-cms/core` each calendar file's.
- Updated dependencies [fc74817]
- Updated dependencies [cba9d2f]
- Updated dependencies [072533d]
- Updated dependencies [83dab8a]
- Updated dependencies [6d41d87]
- Updated dependencies [e9d4a9a]
- Updated dependencies [203af32]
- Updated dependencies [c37a2eb]
- Updated dependencies [c7a6b1e]
- Updated dependencies [635516b]
  - @goodfellow-cms/core@0.16.0
  - @goodfellow-cms/admin@0.16.0
  - @goodfellow-cms/react@0.16.0

## 0.15.1

### Patch Changes

- 4ebfa16: Goodfellow uses Puck 0.24.1, which fixes a crash in the rich text editor, shows headings in Puck's heading outline as soon as a page opens, hides the sidebar's resize handle while the sidebar is closed, and removes resize listeners when the editor closes. Puck 0.24.1 depends on its own command line, `@puckeditor/cli`, at whatever release is newest, which so far is always a test release, so sites' `package.json` overrides pin it to the one that was newest when 0.24.1 was published (`PUCK_CLI`); `goodfellow update` adds the override to older sites, and moves it on when a later release pins another, leaving a pin a site chose itself alone. Nothing on a site's pages, its builds, or the admin panel runs it.
- Updated dependencies [4ebfa16]
  - @goodfellow-cms/admin@0.15.1
  - @goodfellow-cms/core@0.15.1
  - @goodfellow-cms/react@0.15.1

## 0.15.0

### Minor Changes

- 76e37ae: Sites can choose what searches them, on Site Settings' General tab (`content/site.json`'s `search.engine`): Pagefind on the website, as before and still the default; MiniSearch on the website and in apps, from one index, so both find the same pages for the same words; or Pagefind on the website and MiniSearch in apps. With MiniSearch, the Search block in Expo apps searches every page's words, offline too, where before it found pages by their titles only. MiniSearch's index is written for each language into `minisearch/` and, for apps, into the content API (each language's `search` in the manifest), with every file named by its hash, so the header rules builds write for Cloudflare Pages, Netlify, and Vercel let browsers keep them for a year. Sites with their own `vercel.ts` from the starter can copy its two new header rules, for `/minisearch/assets/` and `/api/search/`.

### Patch Changes

- f026d10: Security and correctness fixes:
  
  - In Custom HTML used exactly as written, an item's value no longer goes into an address the page design itself starts with `javascript:` or `data:`, where the browser would run it.
  - The full-stack example's deploy job downloads what the build made into a folder of its own, and takes only `dist/` and the build's config from it, so a file of the build's own, such as a `.env` that sends wrangler's requests elsewhere, never reaches the job that holds the Cloudflare token. Sites made before this keep their `.github/workflows/deploy.yml`: copy the example's download step, with its `path`, its **Check what the build handed over** step, and `scripts/check-build.ts`.
  - With an admin address, builds stop at a file that starts as a page does under a name that doesn't say so, such as a `.txt` that starts `<html>`, which GitLab Pages would serve as a page, and guard more kinds of XML file. The media library refuses such files, a site import leaves them out, and the token broker asks before publishing one.
  - A Bluesky post's address with a stray `%` no longer stops its page, or a static site's build.
  - A theme's install screen lists every address its header and footer would load, whatever it ends in, and in `srcset` (read as browsers read it, commas and character references included) or unquoted attributes, and no longer counts links or words that are an address.
  - Plugins' build steps and tasks can't be given `.env` files, `.git`, `.npmrc`, or `.netrc` in another letter case or a Windows short name, a link to one, outside the site, or to nowhere, or a folder holding one, a link out of it, or a folder that can't be read, and a plugin can't keep the site's media unless that was approved.
  - A site import says when pages come in with blocks set as only owners would, such as Custom HTML used exactly as written, or with a visit counter's script.
  - A publish that would leave a content file the site can't read is stopped, naming the file in the admin panel's language, with the technical reason behind Details, unless someone else's change had already left it so.
- a316f44: The editor's and plugins' frames' folders hold only their pages, scripts, styles, fonts, and pictures that aren't SVGs: a build stops, naming the file, where a block's or plugin's code brings a page or an SVG as a file (such as `import help from "./help.html?url"`), which could open as a page at the admin panel's address, and the header rules builds write for Cloudflare Pages, Netlify, and Vercel sandbox both folders (`sandbox allow-scripts`), as the admin panel frames them. `goodfellow dev` and `next dev` don't serve what a stopped build left there. Sites with their own `vercel.ts` from the starter can copy its frames' rule. A build with an admin address also stops at a file that starts as markup in UTF-16 or UTF-32, and a theme's install screen lists a header's or footer's picture from another site however its address is spelled, such as `\\tracker.example/p`.
- Updated dependencies [f026d10]
- Updated dependencies [a316f44]
- Updated dependencies [638710d]
- Updated dependencies [6f369f4]
- Updated dependencies [76e37ae]
  - @goodfellow-cms/core@0.15.0
  - @goodfellow-cms/react@0.15.0
  - @goodfellow-cms/admin@0.15.0

## 0.14.1

### Patch Changes

- @goodfellow-cms/admin@0.14.1
  - @goodfellow-cms/core@0.14.1
  - @goodfellow-cms/react@0.14.1

## 0.14.0

### Patch Changes

- 8d24eda: A theme's list of what it loads from other sites, and the head code a site that asks visitors first holds back, now see `@import` written with no space after it, CSS escapes and `image-set()`. Editors' limits count what a page translates only for a page in another language translating one the main language has, and only one such page in each language. `goodfellow preview` answers requests only by `localhost` or an IP address, as `goodfellow dev` does, so a website can't point its own name at this computer to read it, `--network` or not; only this computer can open it, as before, unless `--network` is given, when other computers open it by this computer's IP address. WordPress exports write a Heading's alignment only where it's one WordPress has. WordPress exports, imports and pastes no longer stop at a linked file whose address has a stray `%` in it: they name it by its address as written.
- Updated dependencies [718f2e9]
- Updated dependencies [47d580a]
- Updated dependencies [36833de]
- Updated dependencies [31abc4e]
- Updated dependencies [3c311f4]
- Updated dependencies [29abe52]
- Updated dependencies [7fd0470]
- Updated dependencies [8a0f8bc]
- Updated dependencies [b11c956]
- Updated dependencies [8c3a822]
- Updated dependencies [8d24eda]
- Updated dependencies [adb8e2c]
- Updated dependencies [28469ad]
  - @goodfellow-cms/core@0.14.0
  - @goodfellow-cms/admin@0.14.0
  - @goodfellow-cms/react@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [d3b061d]
  - @goodfellow-cms/core@0.13.0
  - @goodfellow-cms/admin@0.13.0
  - @goodfellow-cms/react@0.13.0

## 0.12.0

### Minor Changes

- 0306a3f: A collection's items can come from another system, such as the site's database, while its fields, page design, and address stay in the admin panel. The config's new `collections` names each collection's source, a module whose default export reads its items (`defineCollectionSource()` in `@goodfellow-cms/core`), with options it's given: `collections: { jobs: { source: "./lib/jobs.ts", options: { table: "jobs" } } }`. Items are checked as items' files are, with only the values of the collection's own fields, and one that doesn't fit is left out with a warning, so a bad row never stops the site; item files left in a sourced collection's folder aren't read (`loadSiteContent(files, { sourced })`). `goodfellow build`, `goodfellow dev`, and `goodfellow-next finish` load the modules themselves; Next.js sites pass them to `goodfellowPages()` and `goodfellowApi()` as `sources`, since Next.js bundles only what's imported. Pages, feeds, calendars, the content API, and the site checks show the source's items as the collection's (`withSourcedCollections()`), and `sourceChanges()` says which pages to render again when a source's `changed()` reports changes, for a site's own route to pass to `revalidatePath()`. Each source is read on its own: one that can't be read just now shows the items it gave last in the same process, with a warning, and one never read stops the build or the page, rather than show the collection empty. `loadSourceModules()` in `@goodfellow-cms/core/node` loads the config's sources' modules for tools that load them themselves. The admin panel shows them read-only, from a full-stack site's server (`/api/goodfellow/collections/<id>/items`), counts their pages in its publish checks, moves their pages with a new address pattern, and names the source in the collection's settings; where a source can't be read just now, the collection says so with **Try again**, and a change to its settings waits until it can be, while anything else is published without checking links that could go to its items' pages. Claude's tools list no items for a sourced collection, say where they come from, and won't change them. Next.js sites make their sources only once the site or its items are read, so a source that can't be made fails only those. The site's description names each source's module, never its options.
- 2c1b773: Full-stack sites can mark pages, and collections' items, for signed-in members only: a page's **Who can see this page** setting, and a collection's settings, store `visibility: "members"`, and `isMembersOnly()` tells the site's own code which pages they are. Members' pages and collections are left out of the site's search, feeds, calendar files, and the content API, and the calendar blocks offer no files for members' calendars. Only a site's owners can change who a page is for, which the full-stack site's server checks. Only full-stack sites are offered the setting, and `goodfellow build` and `goodfellow-next finish` warn when a static site has pages marked for members, which they publish to everyone.

### Patch Changes

- Updated dependencies [0306a3f]
- Updated dependencies [e21c530]
- Updated dependencies [2c1b773]
- Updated dependencies [4a2cffd]
- Updated dependencies [3e63b37]
- Updated dependencies [67863e4]
- Updated dependencies [d1d54cc]
  - @goodfellow-cms/core@0.12.0
  - @goodfellow-cms/react@0.12.0
  - @goodfellow-cms/admin@0.12.0

## 0.11.0

### Minor Changes

- 3184524: Goodfellow uses Puck 0.24.0. In the editor, each block's toolbar has a drag handle, so a large block such as a section can be moved without dragging the block itself. A page's settings are in groups: the title, description, and whether search engines show the page come first, the rarer search engine settings are in **More for search engines**, which starts closed, and the image, picture size, and link preview are under **Sharing**; a collection's page design has the same. A site's own blocks can use Puck's new checkbox fields, which the AI assistant, the Claude connector, and the checks of what an editor hands back know: their value is a list of the chosen options.

### Patch Changes

- b26b5ae: The content API's manifest lists a hash of each media library file (`media`), which both builds write, so apps download a picture replaced at the same address again. The field is optional, so apps that don't know it keep working.
- 44a825d: Resolves the rest of the code scanner's findings. Reading long theme CSS, Google Fonts stylesheets, pages that get the admin address's guard, and addresses with many slashes now takes time in proportion to their length. Values put into the guards' and blocks' inline scripts can't end the script early. A plugin's early install runs npm without a shell on Windows. The content API's rich text keeps any block id, `__proto__` included, as an ordinary key. The Comments block loads Garrul's script only from a web address.
- f6fcc1a: Goodfellow's documentation is now at https://goodfellowcms.com, and the links the packages give, in their READMEs, the admin panel's help links, and the Claude Desktop extension, go there. The old address, https://goodfellow-cms.github.io/goodfellow-cms/, sends people to the same page at the new one.
- f287d1c: The messages Goodfellow's commands print, and the rest of core's English, use the Oxford comma in lists ("pages, items, and media").
- d813bd5: The backends', the command line's, the Claude connector's, create-goodfellow's, and the token broker's English use the Oxford comma in lists ("GitHub, GitLab, or Bitbucket").
- 0255dbc: More fixes from November's security review:
  
  - The local backend in `goodfellow dev` and `next dev`, and the Claude connector's folders, never follow a link inside an editable folder to files outside it; the folders themselves may still be links, as a content repository's are.
  - The Claude connector's screenshots run the browser in Chrome's sandbox, without the connector's tokens in its environment.
  - A plugin can't ask to read `*`, `.git`, or files of secrets such as `.env.local`, or for Goodfellow's own `GOODFELLOW_` variables.
  - Bitbucket sites' lockfile step publishes `package-lock.json` only once every new package comes from npm's registry, as GitHub's and GitLab's do. Sites made by an earlier release keep their `bitbucket-pipelines.yml` until it's copied from a new site's.
  - WordPress imports take only web addresses for attachments, and importing on a computer downloads them only from public `https://` addresses or the site it was read from, no larger than the upload limit.
  - Expo apps open redirects to other sites only over the web, and take the site's base path only where it's a path.
  - Cleaning an SVG's CSS goes on until taking out an `@import` or `url()` can't join what's around it into another, and leaves the CSS out whole where something would still load from elsewhere, as an unfinished `url(` would.
  - Rich text can't take an id Goodfellow's own scripts look up by spelling it with character references, such as `&#103;f-consent`.
  - A full-stack site's AI proxy (`aiServer()`) sends on only the fields the AI assistant sends: Claude's own models, answers no longer than the assistant asks for, text messages and structured answers, and only its beta, so an editor can't spend the site's key on tools, files, or other models. `models` on a service's key limits the models editors may ask for.
  - GitLab and Bitbucket sites list and close only their own repository's merge and pull requests as drafts' reviews, never one from a fork that uses a draft's branch name.
  - The sign-in worker that `create-goodfellow` carries, which owners deploy, takes its setup page's forms only from that page, and always writes a new session key while it's being set up.
  - The token broker publishes a draft with exactly the changes it checked, so nothing added to the draft in between goes live unchecked, and frames the admin panel at the screen an address names without what a sign-in brought back, such as the sign-in worker's grant or Bitbucket's token.
  - The Claude connector reads a site's description as builds read other sites' files: from public `https://` addresses only (or a folder's development server), no larger than 5 MB, and within 15 seconds.
  - A plugin installed from the admin panel runs its tasks only from its own package, so a task's description can't send its secrets to a file of the site's.
  - The nightly update no longer changes blocks from Goodfellow's registry, and its publishing job on GitHub refuses `blocks/installed/`, `components/`, `lib/`, and `hooks/`, since the job that made the update ran the site's packages, which could have written code there. The Blocks screen offers **Update** where a newer version of an added block is ready, and `goodfellow update --blocks` (or `goodfellow-next update --blocks`) updates them all. GitHub sites made by an earlier release keep their workflow's older check until it's copied from a new site's, since updates can't change workflows.
- Updated dependencies [639a7af]
- Updated dependencies [a7ee62a]
- Updated dependencies [b26b5ae]
- Updated dependencies [f4a0a43]
- Updated dependencies [44a825d]
- Updated dependencies [810503b]
- Updated dependencies [c4ecba5]
- Updated dependencies [f6fcc1a]
- Updated dependencies [ec40324]
- Updated dependencies [b683b3e]
- Updated dependencies [c39766d]
- Updated dependencies [1408dbd]
- Updated dependencies [1008a42]
- Updated dependencies [5f09d89]
- Updated dependencies [f287d1c]
- Updated dependencies [3184524]
- Updated dependencies [d7098cb]
- Updated dependencies [bc2f3bd]
- Updated dependencies [7698210]
- Updated dependencies [6210740]
- Updated dependencies [e3678d8]
- Updated dependencies [c7c70ef]
- Updated dependencies [0255dbc]
- Updated dependencies [749d66b]
- Updated dependencies [3bcdfa1]
- Updated dependencies [db80e2f]
  - @goodfellow-cms/admin@0.11.0
  - @goodfellow-cms/core@0.11.0
  - @goodfellow-cms/react@0.11.0

## 0.10.1

### Patch Changes

- Updated dependencies [5c28336]
  - @goodfellow-cms/core@0.10.1
  - @goodfellow-cms/admin@0.10.1
  - @goodfellow-cms/react@0.10.1

## 0.10.0

### Minor Changes

- cfa0a83: Setting up one-click sign-in no longer needs a developer.
  
  - **Sign in with GitHub:** the sign-in service is put online from the browser, with Cloudflare's Deploy to Cloudflare button. The deployed service's own setup page, at `/setup`, takes a Cloudflare API token once, made from a link that fills it in, with the sites' addresses. It saves its settings in Cloudflare and makes its two GitHub Apps with the owner, never keeping the token. Copies update themselves each week from create-goodfellow on npm, which now carries the service as `templates/sign-in/`.
  - **Naming the service:** Site Settings → Security has a **Sign in with GitHub** section. It checks the service is set up and publishes its address in the site's config.
  - **GitLab and Bitbucket:** the same section walks owners through GitLab's application form or Bitbucket's consumer form, with every value to copy. It then publishes the Application ID or the consumer's Key.
  - **Content repositories:** for sites whose content is kept in a repository of its own, `goodfellow sign-in service <address>`, `goodfellow sign-in client-id <id>` and `goodfellow sign-in remove` do the same, with `goodfellow-next sign-in` for Next.js sites.
- 86b7c5d: Export a site as a folder of Markdown files, for Hugo, Jekyll, Eleventy, Astro, notes apps and AI tools: each page and collection item at its address with YAML front matter, the media library and the menus. Site Settings → Import / Export has **Export as Markdown**, which downloads a zip, and `goodfellow export markdown` and `goodfellow-next export markdown` write a folder. Links keep the site's addresses, or link to the files with `--links files`. Layout, the header and footer, and blocks Markdown can't hold, such as forms and calendars, are left out and listed. The WordPress export now gives images without alt text of their own the media library's description.
- 378dd68: Move content between Goodfellow sites with nothing lost. **Export for another Goodfellow site** on Site Settings → Import / Export, and `goodfellow export site`, download the same zip as Download a copy, which now includes `goodfellow-transfer.json`. **Import from another Goodfellow site**, and `goodfellow import site`, bring it into another site. They either add to its content, with a choice for each thing both sites have differently, or replace its content. The Site address, editors' limits, update settings and media storage always stay as they are. Blocks the export used from Goodfellow's block registry can be added in the same publish.

### Patch Changes

- Updated dependencies [cfa0a83]
- Updated dependencies [93fdd74]
- Updated dependencies [cdc5103]
- Updated dependencies [20babd9]
- Updated dependencies [86b7c5d]
- Updated dependencies [378dd68]
  - @goodfellow-cms/core@0.10.0
  - @goodfellow-cms/admin@0.10.0
  - @goodfellow-cms/react@0.10.0

## 0.9.0

### Minor Changes

- 0177574: The admin panel speaks any language a site has its text in: `content/admin-text/<code>.json` holds its words, Puck's and blocks' labels, each with a hash of the English it was made from, and the language menu offers it beside English and Spanish. Every string is checked as it's used, falling back to English where it's empty, too long or has other placeholders than the English, and the English is shown beside the site's own words for signing in, tokens, owners' screens, plugins and what can't be undone. Only owners change the files. `goodfellow build` and `goodfellow-next finish` publish them beside the admin panel, in `admin/text/`, so the sign-in screen speaks them too; full-stack Next.js sites get them in `public/admin/text/`, which the starter's `.gitignore` now leaves out.
- 19d7812: Owners can install an update of a plugin or theme the site has before it's three days old, with **Install now**, where both the version installed and the new one have npm provenance from the same repository and workflow. First installs, releases without provenance and releases built anywhere else still wait, and waiting stays the default. Where the site is built, the check is made again with Sigstore's signatures: the lockfile job (through `goodfellow-early`, run from npm) for plugins, `goodfellow build` and `goodfellow-next finish` for themes, and the full-stack server before review, failing loudly rather than falling back. The token broker names the release's repository in its own dialog. The starters' workflows have the new lockfile step, and their builds don't run after the lockfile job fails.
- bd82b21: Import a folder of Markdown files, such as another static site's content: Site Settings' Import tab (formerly WordPress) and `goodfellow import markdown <folder>` (`goodfellow-next import markdown`) bring each folder in as pages or a collection, with links between the files at their new addresses, the pictures beside them copied into the media library, front matter as pages' settings and items' fields, and redirects from addresses that changed. `planMarkdownImport()` in `@goodfellow-cms/core/wordpress` plans it with no disk or network access.
- d345032: The media library's **Details** keeps an image's focal point in view wherever it's cut to fit, on images and Section backgrounds, and gives files tags, which filter the Media screen and the image picker; several files can be tagged at once. Photos can be cropped and turned in the browser, saved as a new image or in place of the original. Builds' smaller copies of photos are now WebP, about a third smaller. `content/media.json` gains optional `focus` and `tags`, and `mediaDetailsOf()` reads all of it for `mediaFileChange()`.
- 8dcf967: Use fonts of your own: Colors & fonts' new Add a font uploads a font's WOFF2 files, checked in the browser, once the owner confirms its license allows websites, and the font menus offer it first. Pages load it from the site with `@font-face`, preloading the text's and headings' files, with size-matched stand-ins measured from the files, and the admin panel's editor and previews show it from its bytes.
- cf403e0: Plugins' tasks run in two parts, so the site's code never runs where their secrets are. Loading a site's config runs every package it imports, plugins' own included, and on Linux a process can read the environment its parent started with, so a package could read every secret of the job that ran a task. Now `goodfellow task --describe` (and `goodfellow-next task --describe`) loads the config in a job with no secrets and writes the task down, and the job with them installs Goodfellow's task runner from npm apart from the site's packages, installs those without running their scripts, and runs the new `goodfellow-task` bin of `@goodfellow-cms/core`, which never loads the config and checks what was written down: the task must be the plugin's own module, ask for none of the hosts' own variables, and for a plugin installed from the Plugins screen ask for no more than its owner approved.
  
  The starters' `plugin-task.yml`, `.gitlab-ci.yml` and the Bitbucket and Cloudflare setups `planSite()` writes are the new ones. On GitLab, scope plugins' variables to the `goodfellow-tasks` environment so only the task's job has them; Bitbucket gives every step every repository variable. Sites made before this run tasks in one job until a developer copies the starter's task setup, since updates can't change a site's workflows.
  
  The lockfile jobs' early-update check now refuses a `package.json` that names `@goodfellow-cms/core` as anything but a release from npm, such as a URL or a git repository, which `npm exec` would otherwise install and run.
- 0b22859: Pages can ask search engines not to follow their links or show their text, and choose a large or small picture when shared. Every page lets search engines show its pictures large, and link previews name the site, the page's language, the picture's description and size, and a dated item's date. Site Settings can ask AI companies' training crawlers to leave the site alone. Pages' full addresses (canonical links, the sitemap, feeds and the rest) now end with a slash, as most hosts serve the folders builds write, and so do links between pages, so following one needs no redirect; a site whose host serves them without one sets `trailingSlash: false` in its config, or Next.js's own. The docs say how to host a site anywhere, such as on AWS, Google Cloud or DigitalOcean, and the Domain screen explains connecting a domain on any host.
- 1023c64: Count visits with Plausible, Umami or GoatCounter: Site Settings' new Visit counts screen reads the service's code, adds its script to every page (waiting for visitors to allow statistics on a site that asks them first, unless the owner says it needn't), and links to the service's dashboard.

### Patch Changes

- d0a47cb: Packages' npm descriptions, and the Claude Desktop extension's name, say Goodfellow CMS, the official name, so they're easier to find.
- 9c6cb6f: Harden more of what the code review found:
  
  - Builds read other calendars and News feed blocks' feeds only from `https://` addresses that aren't on the building computer or a private network, checking each redirect, and stop reading past their size limit as they read (`readRemoteText()`, `isPrivateHost()`).
  - Markdown headings never get an id starting `gf-`, which Goodfellow's own scripts look up, so a heading can't stop a page's interactive blocks from starting.
  - Calendar files never let a carriage return in a name or event start a line of its own; sitemaps escape `"` in addresses.
  - Players and social posts refuse every spelling of this computer's address (`localhost.`, `*.localhost`, `[::ffff:127.0.0.1]`).
  - Registry items' files go only into their own block's folder or the shared components, whatever their `target` says.
  - Next.js sites' redirects to addresses with `:`, `*`, `(` and the like no longer fail `next build`.
  - `next dev`'s local server refuses requests for any name but this computer's before serving the editor's frames, reading the name Next.js passes on as `x-forwarded-host`.
  - Sites that ask visitors first also hold back head styles that load from other sites, a `base` and a `meta` refresh.
  - Apps download a kept file again where it's corrupt, keep the classes they can read where twrnc can't read one, and keep other sites' frames from opening other apps; on Android, links from them now open in the browser.
  - GitLab's "let editors publish" changes the branch's protection in one step where GitLab can, and checks it after where it can't.
  - Local screenshots never let a site's scripts write through the development server's API.
- Updated dependencies [1004f6f]
- Updated dependencies [8b2322e]
- Updated dependencies [0177574]
- Updated dependencies [0177574]
- Updated dependencies [d345032]
- Updated dependencies [e7dd766]
- Updated dependencies [19d7812]
- Updated dependencies [58556ef]
- Updated dependencies [b4f074a]
- Updated dependencies [cde2373]
- Updated dependencies [19d7812]
- Updated dependencies [19d7812]
- Updated dependencies [bff0a8a]
- Updated dependencies [d0a47cb]
- Updated dependencies [78f1f14]
- Updated dependencies [15ef491]
- Updated dependencies [1004f6f]
- Updated dependencies [bd82b21]
- Updated dependencies [78f1f14]
- Updated dependencies [d345032]
- Updated dependencies [181d734]
- Updated dependencies [8dcf967]
- Updated dependencies [cf403e0]
- Updated dependencies [9c6cb6f]
- Updated dependencies [19d7812]
- Updated dependencies [19d7812]
- Updated dependencies [0b22859]
- Updated dependencies [19d7812]
- Updated dependencies [19d7812]
- Updated dependencies [cb72911]
- Updated dependencies [dfd7ea3]
- Updated dependencies [01b7691]
- Updated dependencies [1023c64]
- Updated dependencies [78f1f14]
  - @goodfellow-cms/admin@0.9.0
  - @goodfellow-cms/core@0.9.0
  - @goodfellow-cms/react@0.9.0

## 0.8.0

### Minor Changes

- 7a9a116: `goodfellow build` runs a site's Client Components with Preact (`preact/compat`) instead of React where every one of them says it works with it (`export const worksWithPreact = true` in its `"use client"` file), which every interactive block in Goodfellow's registry now does: pages with them load about 32 kB of JavaScript instead of about 230 kB. Islands are rendered with Preact where pages are built too, so `useId()` gives the same ids as in the browser, each island's with a prefix of its own. A Client Component that doesn't say so keeps the site on React, and the build names it; `preact: false` in the config keeps React whatever they say, and `goodfellow build --react` or `GOODFELLOW_REACT=1` uses React for one build, such as to find out whether a problem is Preact's. `goodfellow dev` and Next.js always use React. `@goodfellow-cms/react/island` has `setIslandRenderer()` for this.
- 5869562: Builds make smaller copies of the media library's photos, 480, 800, 1200 and 1600 pixels wide, and images list them in `srcset`, so phones download no more than they show. `goodfellow build` and `goodfellow-next finish` (for static exports without an image loader of their own) write them into `media-sizes/`. Base paths now also apply to `srcset` as React spells it.

### Patch Changes

- b9f619e: `goodfellow dev` and `next dev`'s local backend now refuse requests to any name other than this computer's (`localhost`, its IP addresses, and Vite's `server.allowedHosts`), so a website that points its own name at your computer can't save to your files through the admin panel's API. The terminal's "Saved:" line leaves out control characters.
- 65239e6: Editor plugins' frames show the site's media as the standard editor does: from the site's folder on a site in a folder of its domain, from memory for a picture just uploaded that the site doesn't have yet, and from the storage a plugin keeps the site's media in, whose address their frames may now load images and videos from. Text edited in place keeps content's `/media/` addresses. Plugins can tell from `session.showsMedia` and leave the addresses as they are.
- 4e12d00: Publishing refuses, rather than retries on top, when GitHub or GitLab can't list every file someone else changed meanwhile, so a large change such as a WordPress import is never written over. `goodfellow preview` answers only this computer unless given `--network`. AI services' addresses must be `https://`, unless the service runs on this computer, and the assistant is told the site's own text is content, not instructions. Registry addresses are compared as they'd be fetched, so `..` can't leave a trusted registry. New sites ignore every `.env` file but `.env.example`.
- 86ad949: Security fixes from a review:
  
  - The token broker refuses calls it doesn't list, and asks before changing domains, taking someone's access away, running a plugin's task, setting up updates or throwing away a draft. It also never publishes `bitbucket-pipelines.yml`.
  - `goodfellow task` and `goodfellow-next task` load the site's config in a process of its own that has none of the job's secrets, so the config and the packages it loads can't read them.
  - The GitHub backend lists every pending invitation and organization, not only the first 100.
  - GitLab removes a scheduled-change pipeline schedule it couldn't give its variable.
- 7be53b5: Sites on Cloudflare Pages and Vercel get safer headers: every file is sent with `X-Content-Type-Options: nosniff` and a referrer policy, the media library's SVGs open sandboxed, so they can never run as the site, and the admin panel can't be framed by another site and opens in a window the site's pages can't reach. Builds add the rules to `_headers` after the site's own; the starters' `vercel.ts` and `withGoodfellow()` give them to Vercel. A static site on Vercel from before this keeps its own `vercel.ts`: copy the starter's to get them.
- a10f9ae: `goodfellow update` installs only the packages npm had a day after the release it installs came out (`npm install --before`), so a package published, or taken over, since then isn't installed into every site that updates overnight.
- 1335733: On Windows, `goodfellow update --commit` and `--publish` no longer fail on the commit message, and `goodfellow blocks add` keeps addresses with `&` in them whole: npm and npx get their arguments quoted for cmd.exe, and git runs without a shell. `goodfellow dev` no longer watches `content/` and `public/media/` on Windows, which reloaded the admin panel in the middle of publishing.
- Updated dependencies [a341e5f]
- Updated dependencies [911f778]
- Updated dependencies [8d9d46c]
- Updated dependencies [d21884a]
- Updated dependencies [f3e81fb]
- Updated dependencies [2e22322]
- Updated dependencies [9ccc5bb]
- Updated dependencies [293bbf0]
- Updated dependencies [46cf9d9]
- Updated dependencies [368f04e]
- Updated dependencies [b9f619e]
- Updated dependencies [65239e6]
- Updated dependencies [b072536]
- Updated dependencies [141a23d]
- Updated dependencies [ecfbab6]
- Updated dependencies [676ab5c]
- Updated dependencies [8622adc]
- Updated dependencies [90e3369]
- Updated dependencies [7a9a116]
- Updated dependencies [5869562]
- Updated dependencies [5113b06]
- Updated dependencies [4e12d00]
- Updated dependencies [1a25a31]
- Updated dependencies [e558acd]
- Updated dependencies [4744a5f]
- Updated dependencies [9731fc0]
- Updated dependencies [86ad949]
- Updated dependencies [7be53b5]
- Updated dependencies [fcb4100]
- Updated dependencies [51a992a]
- Updated dependencies [a10f9ae]
- Updated dependencies [5e9a95b]
- Updated dependencies [1335733]
  - @goodfellow-cms/core@0.8.0
  - @goodfellow-cms/admin@0.8.0
  - @goodfellow-cms/react@0.8.0

## 0.7.0

### Minor Changes

- 3bb8c96: Builds write a content API at `/api/`: the site's content as static JSON, each page as it's shown after preparation, with each language's settings, menus, collections, header and footer, and a manifest listing every file with a hash, so apps and other sites can show the site without a server. Rich text and Markdown are written as sanitized HTML, as pages have them, and also as a simple structure an app can draw without an HTML renderer. `goodfellow build` and `goodfellow-next finish` write the same files, and the config's `api: false` leaves them out. Numbered lists that start past 1 keep their start when rich text is sanitized.
- cedcb3a: Editor plugins' frames are the editor's alone: they keep the admin panel's colors and font but no longer get a screen's spacing or plain element styles, which reached the site's blocks drawn in them. Their policy lets them load the theme's Google Fonts, as the standard editor's frames do, and `session.styles()` gives the fonts' stylesheet as `fonts`.
- 45a692b: Apps with Expo: `@goodfellow-cms/expo` shows a Goodfellow site natively in an Expo app for iPhone and Android from its content API, with no server. The app reads the manifest when it starts and when it comes back to the front, downloads only what changed and keeps it with its pictures, so it works offline; large sites choose which pages it keeps ahead. It stays on the copy it has when the site's content is newer than it reads. Every built-in block has a version for apps, `nativeBlocks` from `@goodfellow-cms/blocks/native`, sharing its props and what it shows with the website's, and blocks the app has no version of show a placeholder, or the app's own fallback, such as an Expo DOM component. `goodfellow blocks add --native <app>` also makes a block's version for the app with shadcn-tamagui-codemod. The content API's manifest now lists the site's redirects, which the app follows as the website does, and its pages carry their blocks' default props and the page's links to its translations, and the Form block has messages for the app to show once answers are sent or when they couldn't be.
- db58e5d: `goodfellow blocks add <item>` (and `goodfellow-next blocks add`) installs any shadcn registry item with shadcn's own CLI and makes a block of its component. Its fields come from the component's props, read with TypeScript 7, and its defaults from the component's code. The command then typechecks and renders the block, and lists what it couldn't do. With `--registry <folder>`, it writes the block into a block registry instead. The new `@goodfellow-cms/core/shadcn` entry does the work.
  
  New sites' `components.json` says `"rsc": true`, since with `false` shadcn drops `"use client"` from what it installs, and interactive components never run in the browser. The command fixes older sites' when it runs.
- a52b217: Staging copies of a site: a build with `GOODFELLOW_SITE_URL` uses that address in place of the Site address, and `GOODFELLOW_NO_INDEX=true` keeps every page out of search engines, without either one reaching content. The config's `copies` lists them for the sign-in service, through `goodfellow-site.json`. A copy at an address of its own keeps its admin panel there, and the Domain screen says where it is.

### Patch Changes

- Updated dependencies [c6afe19]
- Updated dependencies [a8e3581]
- Updated dependencies [48366cf]
- Updated dependencies [8f7fa14]
- Updated dependencies [4f79454]
- Updated dependencies [3bb8c96]
- Updated dependencies [cedcb3a]
- Updated dependencies [a50ae8f]
- Updated dependencies [42cf54b]
- Updated dependencies [45a692b]
- Updated dependencies [45a692b]
- Updated dependencies [45a692b]
- Updated dependencies [db58e5d]
- Updated dependencies [a52b217]
- Updated dependencies [dd3da3e]
- Updated dependencies [6701c92]
  - @goodfellow-cms/admin@0.7.0
  - @goodfellow-cms/react@0.7.0
  - @goodfellow-cms/core@0.7.0

## 0.6.0

### Minor Changes

- 1b9781e: Sites stored on Bitbucket Cloud, with `@goodfellow-cms/bitbucket`: sign-in with a repository access token, an Atlassian API token or Bitbucket's own sign-in, publishing as one commit that fails when someone else has published since, version history, drafts and pull requests, editors from the workspace, failed rebuilds explained, the nightly update, scheduled changes that go live at their time (each with a one-off Pipelines schedule) and plugins' tasks through Bitbucket Pipelines, and content in a repository of its own, with Vercel putting the site online. `create-goodfellow --bitbucket` creates such sites, with `--content` too, `goodfellow due` and `goodfellow-next due` take `--output`, and the token broker, the Claude extension, the Claude connector service and the admin panel know Bitbucket too.
- f591bc0: Plugins can keep a site's media in a storage service in place of `public/media/`, as S3 storage (`goodfellow-plugin-s3`, in a repository of its own) does. A plugin with `mediaStorage` takes the Media screen's uploads, larger ones too, and `content/media-storage.json` lists the files it keeps by their `/media/` addresses, which builds, `goodfellow dev` and Next.js show from the storage's public address, so pages don't change. The Media screen moves the site's own files there and back.
  
  Plugins can also run tasks in the site's CI, with secrets the admin panel never holds: an admin module calls `api.task(id, input)`, and the starters' new `.github/workflows/plugin-task.yml`, or the `plugin-task` job in `.gitlab-ci.yml`, runs `goodfellow task` (`goodfellow-next task`) with only the secrets the plugin declared, sealing the answer to a key only that admin panel holds. It takes about a minute. `goodfellow dev` and `next dev` run tasks on the computer, and full-stack sites pass them through their server. Sites made earlier copy the starter's `plugin-task.yml`, or the `plugin-task` job and the `pages` job's new rule, to run tasks.
  
  Plugins' screens fill the screen as the admin panel's own do, drawing their own heading in a frame as tall as what they draw. `api.secretsHelp()` tells a plugin how the site's owner adds its secrets for this site, in steps for GitHub, GitLab, the development servers' `.env.local` or a full-stack site's server, and a site's config can give a plugin `options`.
- b803050: Plugins' frames come with the notices of what they bundle: `goodfellow build`, `goodfellow dev`, `goodfellow-next finish` and `next dev` write `admin/plugins/<id>/LICENSES.txt` beside each frame, listing every package it bundles with its version, license and where its source is, then each license text once, and the frame's page links to it. Editor plugins' `session.styles()` gives `{ stylesheets, tailwind }`, with Tailwind's source for classes the site's last build hasn't seen, and `htmlBlocks()` in `@goodfellow-cms/core/wordpress` turns pasted HTML into the site's blocks with the WordPress import's conversion.
- 11a429f: Plugins, which developers add in the site's config (`plugins`), add what blocks can't: an admin module run in a sandboxed frame of its own whose Content Security Policy reaches only the addresses it declares, screens in Site Settings that read and publish only the files it declares, build steps each run in a Node process of its own with Node's permission model and only the secrets it declares, and routes on full-stack Next.js sites' servers, as well as blocks of their own. Blocks in the editor ask a plugin's services with `useSite().callPlugin`. See the docs' Plugins page.

### Patch Changes

- fbf76bb: Inline code, plain code blocks and table headings in rich text and Markdown take their tint from the text around them, so they stay readable on sections with a primary or dark background. `goodfellow dev` runs a block's interactive parts again after the block is removed and added back.
- Updated dependencies [1b9781e]
- Updated dependencies [3436a92]
- Updated dependencies [2f6c59e]
- Updated dependencies [f591bc0]
- Updated dependencies [6bf08ae]
- Updated dependencies [b803050]
- Updated dependencies [4c909ac]
- Updated dependencies [11a429f]
- Updated dependencies [be7bbec]
- Updated dependencies [b9b0434]
  - @goodfellow-cms/core@0.6.0
  - @goodfellow-cms/admin@0.6.0
  - @goodfellow-cms/react@0.6.0

## 0.5.0

### Minor Changes

- 043358b: Add a token broker from the admin panel: Site Settings' Security tab makes the broker's repository from Goodfellow's released page, with a token that can create repositories, and puts it online with GitHub Pages (at a domain of its own) or GitLab Pages (at the project's unique domain), or leaves it ready for Cloudflare Pages or Vercel. `goodfellow broker add`, `use` and `remove` do the same from a computer. `create-goodfellow` (`--admin`, `--broker`, `--broker-domain`) and the setup page offer an admin address or a sign-in page of its own for new sites. The docs have a new Security page.
- 938e468: An address of its own for the admin panel, such as `admin.example.org`, so the site's pages can't reach what it keeps. Site Settings' Domain screen sets it on GitLab Pages, Cloudflare Pages and Vercel, writing the config's new `admin` line: `goodfellow build` and `goodfellow-next finish` then start every page with a script that sends it to the Site address when it's opened at the admin address, fail if a page can't start with it, and write Cloudflare Pages' header rules, while the starters' `vercel.ts` and `withGoodfellow()` give Vercel's. Once the admin panel has checked the address from there, it opens only there and refuses to be shown in a frame. The sign-in worker gives tokens to the admin address too. The Blocks screen offers blocks from the config's `registries`, and shadcn/ui's own, only at a checked admin address and in `goodfellow dev` and `next dev`. GitLab's backend can publish files outside the editable folders, such as the config.
- e819602: Cloudflare Pages as a host. `create-goodfellow --host cloudflare-pages` and the setup page give a site a nightly update and rebuild, and the checks for scheduled changes, on GitHub Actions or GitLab CI, which ask Cloudflare to rebuild through the project's deploy hook (`CLOUDFLARE_DEPLOY_HOOK`). The admin panel shows when Cloudflare has built the site, from its check runs and commit statuses, and GitHub token links ask for Commit statuses. `goodfellow build` and `goodfellow-next finish` write `_redirects`, so Cloudflare sends the site's redirects itself. The Domain screen explains connecting a domain in Cloudflare, and the media library notes Cloudflare's terms for videos.
- ba80f97: Sites whose content is kept in a repository of their own can have an admin address. The Domain screen connects it and shows what a developer runs: `goodfellow admin add` names it in the code's `goodfellow.config.tsx`, and `goodfellow admin check` checks it from a computer, as the Domain screen does from the address, then marks it checked (`goodfellow-next admin` for Next.js sites, which also get `goodfellow-next broker use` and `remove`). Where Vercel builds the site from the content repository, the address's header rules are written into its `vercel.ts`. `create-goodfellow --admin` and the setup page offer an admin address with a content repository too.
- 9b96dd3: The editor's sandbox. The admin panel's page, which signs in and publishes, no longer loads the site's config or any block's code: Puck, the config and every block run in frames sandboxed without `allow-same-origin`, which talk to the page through one message port, so blocks can't reach editors' tokens or AI keys. The page draws the editor's header, Undo and Redo, preview widths, Publish and the AI panel outside the frame; the Settings, Version history and Site history previews, the pages rendered to check a publish and the preview page for screenshots are frames too. The site's CSS is kept to the editor's canvas, with its width media queries as container queries, so the phone and tablet buttons show the site at those widths. The frames' Content Security Policy lets them fetch nothing and run only the site's own scripts, which first remove WebRTC.
  
  `Admin` takes `site` (`adminSite()` from `@goodfellow-cms/react`) and `frames` in place of `config`; `GitHost.source` lets the admin panel make the site's git host again. `goodfellow build` writes the frames' page at `admin/editor/`. Next.js sites get `app/admin/editor/page.tsx` (`GoodfellowEditor` from `@goodfellow-cms/next/editor`), their `app/admin/page.tsx` becomes a server component passing `site.admin()` to `GoodfellowAdmin`, and `goodfellow-next finish` writes the editor page's policy. An `app/admin/page.tsx` that still passes `config` loads every block's code itself, so the admin panel only says how to update it there and never signs in; `goodfellow-next update` replaces it with the starter's, and adds the editor page, wherever nobody has changed it, on its first run after this release. Every frame is sandboxed with `allow-scripts` alone, in `goodfellow dev` and `next dev` too: they bundle the frames as builds do, rebuild them as the site's code changes and reload the frames, leaving the admin panel's page as it is. `@goodfellow-cms/next` depends on Rolldown for that, loaded only in `next dev`.
- 1590ea2: Export a site to WordPress, as a WordPress export file that WordPress's importer reads: from Site Settings → WordPress, or with `goodfellow export wordpress` and `goodfellow-next export wordpress`. Pages keep their addresses and their blocks become WordPress's, items of collections with pages become posts with their categories and tags, and the menus and media library come too. The Import tab is now called WordPress.
- 78d29e5: Import a WordPress site's pages, posts, categories, tags, menus and media, from its export file or its address: in Site Settings → WordPress, with `goodfellow import wordpress` and `goodfellow-next import wordpress`, or when creating a site with `create-goodfellow --wordpress`. WordPress's blocks become Goodfellow's built-in blocks, posts become a collection of Markdown items, and old addresses send visitors on to the new ones.
- 564d1dc: Sites rebuild overnight only when visitors would see something new. Every build writes `goodfellow-build.json` with what it was built from and when what it shows by today's date next changes, and the starters' setups run `goodfellow nightly` (or `goodfellow-next nightly`) first each night, building only when there are fixes to install, something dated has changed, or the live site isn't the newest build. On GitLab Pages, a night with nothing new publishes the live site's files again. The Updates screen lets owners choose to rebuild overnight only when something changed, every night or never, and has Rebuild now. On GitHub the choice is the `GOODFELLOW_NIGHTLY` repository variable, which the sign-in service's owners' app now asks for the Variables permission to set.
- 0b4972a: Site checks on rendered pages, finishing roadmap step 26. Publishing warns about images without a description, headings that skip a level and links whose text, such as "Click here", doesn't say where they go, on the pages it changes as they'll show. `goodfellow build`, and `goodfellow-next finish` for Next.js sites, check every built page for those and with axe-core's accessibility rules, explained in plain words, and say that automated checks find only some problems. Core's new `@goodfellow-cms/core/accessibility` entry has `checkBuiltPages()` and `reportSiteProblems()`, and `renderedProblems()` is in the main entry.
  
  Blocks' output is more accessible: the Image block has an "Only decoration" setting; logos beside the site's name and Collection list's pictures are marked as decoration; Collection list's item titles are level 2 headings when the list has no heading of its own, and Calendar's days are level 2; photo credits are no longer an `<aside>` inside the page's main content.
- 200f868: Safer builds on GitHub: every job in the starters' workflows, and in the ones new sites get, has only the permissions it needs. The jobs that run the site's code can only read the repository and keep no credentials in it, and the nightly update builds the site before a separate job, which runs none of its code, publishes it (`goodfellow update --commit`). Sites' `.npmrc` turns off packages' install scripts. The admin panel's page has a Content Security Policy that keeps its frames on the editor's pages. Existing sites can copy the starter's `.github/workflows/` and `.npmrc` to get the same.
- 74bb2ad: Scheduled publishing: pages and collection items can be shown from a time and hidden after one (`showFrom` and `hideAfter` in their files, in the site's time zone), which builds, `goodfellow dev` and Next.js apply, leaving menus' links to them out until they're shown. The admin panel schedules pages from the Pages screen and items in their editor, lists what's coming up, and warns that scheduled content can be read early on a public repository. On GitLab it adds a pipeline schedule at each time, so changes go live then; the starters' new `.github/workflows/scheduled.yml` checks each hour with the new `goodfellow due` command and builds the site only when something has come due. Letting editors publish on GitLab now lets Developers merge too, which adding those schedules needs.
- 91b9a4c: Search engines and feeds: pages carry schema.org structured data (the site and its organization on the home page, events with their times and places, and dated items as articles), and collections whose items have pages and a date, such as news, get RSS and Atom feeds at `/feeds/<collection>.rss` and `.atom`, which every page links to. Both need the site's address. A page's settings can hide it from search engines, which also leaves it out of the sitemap, and the page editor shows how links to the page look when shared. `sendCalendarFile()` in `@goodfellow-cms/core/node` is now `sendBuildFile()`, which serves feeds too.
- 22ab254: Builds copy the site's Google Fonts into it: `goodfellow build` and `goodfellow-next finish` write them, with Google's stylesheet, into `fonts/google/`, and point every page at them, so visitors' browsers load them from the site without connecting to Google. Where Google can't be reached during the build, pages keep loading them from Google, and the build says so. For a site in a subfolder, such as `your-name.github.io/your-site/`, builds also say that search engines read `robots.txt` only at the domain's root, and how to have them find the sitemap.
- 884a0be: Sites in several languages. Add languages in Site Settings → Languages, each with the site's name and description in it; its pages go under its code, such as `/es/about`. The Pages screen and collections' lists translate pages and items into each language, say when a translation is out of date, and the AI assistant can translate a page or item. Each language can have menus of its own, the new Language switch block links to the page in each language, and pages say their language, link to their translations with `hreflang`, and are listed with them in the sitemap. Search finds only pages in the page's own language, and lists, feeds and calendars show only that language's items.
- 31217e1: Site checks (roadmap step 26). Publishing in the admin panel now stops when it would leave links to pages, items or media that don't exist, including links a deletion would break, and lists suggestions editors can publish anyway: pages without a title or description, and theme colors text is hard to read on, which Site Settings → Colors & fonts also shows as colors are chosen. `goodfellow build` lists what the checks find, and `goodfellow build --strict` fails on errors. Core exports `checkSite()`, `publishProblems()`, `contrastProblems()`, `contrastRatio()` and `formatSiteProblem()`.
  
  Moving a page, renaming an item or changing a collection's address pattern now changes every link to them on the site in the same publish (blocks, rich text, Markdown, items' fields, menus and redirects), so moves never stop a publish, and the move dialog no longer asks about menu links. `movePageChanges()` and `moveEntryChanges()` take the site's content (and its blocks, which say where links are) in place of its menus, `relinkSite()` and `relinkedChanges()` do the same for any change of addresses, and `updateMenuLinks()` is gone.
  
  The default muted text color is a little darker (`#6b6b6b`), so it's easy enough to read on the subtle background color.
- f9a405e: The token broker: a sign-in page on an address of its own, released as `@goodfellow-cms/broker`, which keeps editors' GitHub or GitLab sign-in and AI keys, shows the admin panel in a frame and makes every call to the git host and AI services for it, so nothing on the site's address can read them. It asks the editor in its own part of the page before publishing the site's code, custom code or a new Site address, installing a release or giving someone access, never changes workflows, and asks for owner tokens itself. The config's new `broker` line, which Site Settings' Security tab sets, makes the admin panel open only inside the broker, which the sign-in worker then gives tokens to alone. With a broker, the Blocks screen offers the config's other registries too. The admin address's guard and header rules let the broker frame the admin panel.

### Patch Changes

- 93c5b2c: Goodfellow needs Node.js 22.23.4, 24.22.1 or 26.12.1 or later. Earlier versions decompress Brotli unsafely (CVE-2026-111497, "Node2Shell"). Builds read other sites, such as Calendar blocks' feeds, so a feed's server could run code on the computer building the site. New sites' GitHub workflows (`deploy.yml`, `scheduled.yml`) set up Node with `check-latest: true`, so they always get the newest Node 22 instead of an older copy on GitHub's runner. To do the same on an existing site, add `check-latest: true` under `node-version: 22` in each `actions/setup-node` step of its `.github/workflows/` files. GitLab's `node:22` image already has the fix. On Cloudflare Pages and Vercel, check the Node.js version in the project's build settings.
- eb68b5d: Security updates: Vite 8.3.4 for `goodfellow dev` and `goodfellow build`, and the MCP TypeScript SDK 1.32.1 for the Claude connector's tools, both fixing published advisories.
- Updated dependencies [043358b]
- Updated dependencies [938e468]
- Updated dependencies [e819602]
- Updated dependencies [ba80f97]
- Updated dependencies [e62801d]
- Updated dependencies [38dcc3a]
- Updated dependencies [9b96dd3]
- Updated dependencies [1590ea2]
- Updated dependencies [78d29e5]
- Updated dependencies [11d4f6a]
- Updated dependencies [564d1dc]
- Updated dependencies [93c5b2c]
- Updated dependencies [0b4972a]
- Updated dependencies [2901de0]
- Updated dependencies [8ac5d0e]
- Updated dependencies [200f868]
- Updated dependencies [74bb2ad]
- Updated dependencies [91b9a4c]
- Updated dependencies [fd00d26]
- Updated dependencies [22ab254]
- Updated dependencies [93fb9fa]
- Updated dependencies [884a0be]
- Updated dependencies [31217e1]
- Updated dependencies [f9a405e]
- Updated dependencies [e1e236d]
  - @goodfellow-cms/core@0.5.0
  - @goodfellow-cms/admin@0.5.0
  - @goodfellow-cms/react@0.5.0

## 0.4.0

### Minor Changes

- 72607c8: A site's content can be kept in a repository of its own (roadmap step 25), so editors' sign-in, publishing and a full-stack site's server can change the content but never the code.
  
  - `github({ repo, contentOnly: true })` and `gitlab({ project, contentOnly: true })` point the admin panel at a repository that holds only `content/` and `public/media/`. Backends refuse to write anything else (`CodeChangeError`), and so does a full-stack site's API. The admin panel has no Blocks screen there, since adding a block changes the code, and its Updates screen says updates run where the code is.
  - `goodfellow content link` and `goodfellow-next content link` link `content/` and `public/media/` to the content repository in `content-repository/`, so `goodfellow dev` and `next dev` read and save its files; `content copy` copies them instead, as builds do. The dev servers and builds say what to run when the content hasn't been put in place.
  - `npm create goodfellow` asks where the content should be kept, or takes `--content your-name/your-site-content` and, on Vercel, `--build content|code`. It makes both repositories, with setup files for each: GitHub Pages and GitLab Pages build the site from the content repository, which checks out the code, while the code's repository runs the nightly update and asks for a rebuild after each change to the code; Vercel builds from either.
  - The Next.js starter's GitHub Pages and GitLab Pages setups now build with `npm run build`, so they run `goodfellow-next finish out` too, which writes the search index, calendar files and redirect pages.

### Patch Changes

- Updated dependencies [6328aff]
- Updated dependencies [72607c8]
- Updated dependencies [4caf245]
- Updated dependencies [e8cd390]
  - @goodfellow-cms/core@0.4.0
  - @goodfellow-cms/admin@0.4.0
  - @goodfellow-cms/react@0.4.0

## 0.3.0

### Minor Changes

- 6532990: Work on your site from Claude. Add Goodfellow's connector to Claude, sign in with GitHub or GitLab and choose your sites; Claude can then read and change pages, items, the header and footer, menus and settings in a draft, show you screenshots of them, and publish the draft or submit it for review, as a pull request or merge request. The new `@goodfellow-cms/mcp` package runs the same tools on your own computer, for Claude Code (`npx @goodfellow-cms/mcp`) and as a Claude Desktop extension, signed in with a token. A site's config can stop Claude publishing with `claude: { publish: false }`, so it only submits its changes for review. Claude sees the media library's sizes and credits, and can look at its images in screenshots. The GitHub and GitLab backends say how large files are without reading them (`fileSizes()`).
  
  For this, every build publishes `goodfellow-site.json`, describing the site's blocks and the content formats it reads, and the admin panel has a preview page (`#/preview`) that shows unpublished content for screenshots. The GitHub and GitLab backends can keep changes in drafts (`drafts`) and read many files at once (`readFiles()`), and the admin panel's change helpers are in `@goodfellow-cms/core`.

### Patch Changes

- Updated dependencies [6532990]
- Updated dependencies [ace4b9c]
- Updated dependencies [7e618c6]
- Updated dependencies [2264969]
- Updated dependencies [4d70cd8]
  - @goodfellow-cms/core@0.3.0
  - @goodfellow-cms/react@0.3.0
  - @goodfellow-cms/admin@0.3.0

## 0.2.0

### Minor Changes

- f776202: Plain-language explanations of failed rebuilds: the top bar's **What went wrong?** says whether the host didn't start the build, packages couldn't be installed, Pages isn't set up, a content file has a problem (linking to its version history), or the site's code couldn't be built, with the host's details behind a toggle. `goodfellow build` prints what went wrong for the admin panel, and an annotation on GitHub Actions. The GitHub backend now reads the deploy workflow's run, so a build that fails before deploying is reported as failed rather than building; the sign-in token link asks for Actions: read. The owner token now lasts a day, the shortest GitHub allows, instead of a week.
- caa6d55: Calendars: collections get a "Date and time, for events" field (`event`), with all-day events, end times and repeats (daily, weekly on chosen days, monthly on a date or a weekday of the month, yearly, every so often, until a date, with dates to skip), in the site's new time zone setting. A collection whose settings name its event field (`calendar`) is a calendar: builds write it as `/calendars/<id>.ics` for visitors to subscribe to, and each event as its own file. The new Calendar block shows events coming up, or a month at a time with a page for each month, from a collection, another calendar's `.ics` address (read when the site is built) or both, with "Add to calendar" and "Subscribe" links; Add to calendar does the same on an event's page. Collection list and Entry field show events' next times. New collections can start as Events. `sitePages()` lists the pages builds write, month pages included, and `goodfellow-next finish` writes calendar files into Next.js exports. Repeats are expanded, and calendar files read and written, with [ical.js](https://github.com/kewisch/ical.js).
- 8ea3680: Redirects: Site Settings has a Redirects tab for sending visitors from old addresses to new ones, and changing a page's address adds a redirect from its old one. Builds write a page at each old address that sends visitors on at once, which works on every host, `goodfellow dev` and `next dev` follow them too, and `goodfellow-next finish` writes them into Next.js exports.
- a210b23: Showing collections. Collection list gets a heading with a link beside it, filters by a choice or tags field, Z to A and any-field ordering, later pages (`/news/page/2`) and a page for each choice of a field (`/news/topics/music`). The new Collection loop block repeats blocks designed in the editor once for each item, with its values in placeholders such as `{title}`. Collections get a Tags field type (`tags`), for any number of a list's choices. Blocks can add pages to the page they're on with `withPages()` from `@goodfellow-cms/core`, which the Calendar block's month pages now use: `sitePages()` takes the site's blocks, and `Page.view` and `useSite().view` replace `Page.month` and `useSite().month`. `repeatsForEntries()` from `@goodfellow-cms/react` makes a block repeat its blocks for each item.
- d09a681: Automatic updates: `goodfellow update` (and `goodfellow-next update`) updates a site to Goodfellow's newest fixes, or a release it's given, with the Puck version that release uses, and updates blocks from Goodfellow's registry, replacing only files nobody changed (`planUpdate()`). It publishes the update only once the site installs and builds with it, and otherwise puts everything back. The starters' GitHub Pages and GitLab Pages setups run it each night. **Site settings → Updates** shows the site's release, fixes and newer releases, and the last update, installs fixes now, lets owners install a newer release, and on GitLab turns on job token pushes and a nightly schedule. Owners can turn automatic fixes off and go back to the previous release, which updates then skip until it's allowed again; these settings live in a new content file, `content/updates.json`. Backends gain an optional `updates` capability; the GitHub owner token can now run workflows.

### Patch Changes

- 84cfc23: The admin panel's tab shows the site's icon, as its pages do, instead of the browser's default: the admin page names it before the admin panel loads, and the admin panel follows a new icon as soon as it's published, even before the live site has been rebuilt with it. Next.js sites show it in the sign-in screen too by using `site.adminMetadata()` in `app/admin/layout.tsx`, as the starter now does.
- 2c07c71: Hardening from code scanning: trimming slashes and other characters no longer uses patterns that slow down on long runs of them (core's new `trimChars()`), and nor do reading SVG sizes, typed domains, link targets and README notes; heading anchors and rich text as plain text take tags out by scanning the text. Search results show any `<` or `>` in an excerpt as text, apart from Pagefind's highlights. Link targets decode an address's entities once, as browsers do. SVG uploads also lose `vbscript:` links and `data:` links other than images. Islands' generated module escapes `<`, `>` and line separators in names and paths.
- 699e0dd: Goodfellow's repository moved to the `goodfellow-cms` organization on GitHub. Package READMEs and repository links, and the admin panel's link to release notes, now point to https://github.com/goodfellow-cms/goodfellow-cms and the documentation at https://goodfellow-cms.github.io/goodfellow-cms/.
  
  The starters' READMEs link to the documentation instead of sections of Goodfellow's README, which is now shorter.
- 63d23b4: On Windows, `goodfellow dev` and `goodfellow build` point the `@/` alias at the site's folder with forward slashes, so blocks from block registries find `@/components/ui/…`.
- Updated dependencies [84cfc23]
- Updated dependencies [f776202]
- Updated dependencies [caa6d55]
- Updated dependencies [2c07c71]
- Updated dependencies [c8a935e]
- Updated dependencies [4000e48]
- Updated dependencies [0e97dd2]
- Updated dependencies [03dc28f]
- Updated dependencies [4b44513]
- Updated dependencies [c97095c]
- Updated dependencies [b61d3f2]
- Updated dependencies [699e0dd]
- Updated dependencies [b55c95c]
- Updated dependencies [ed49c5e]
- Updated dependencies [30c5903]
- Updated dependencies [8ea3680]
- Updated dependencies [66d7d1c]
- Updated dependencies [a210b23]
- Updated dependencies [8176568]
- Updated dependencies [a5fe669]
- Updated dependencies [d09a681]
- Updated dependencies [7785ef5]
- Updated dependencies [8f9eff2]
  - @goodfellow-cms/admin@0.2.0
  - @goodfellow-cms/core@0.2.0
  - @goodfellow-cms/react@0.2.0

## 0.1.0

### Minor Changes

- fd6f851: Blocks from block registries. The admin panel has a **Blocks** screen that adds blocks built with shadcn/ui to the editor, and removes them, with no developer: adding one publishes its code into the site's `blocks/installed/` and the shadcn components it uses into `components/ui/`, in one commit, and the editor offers it once the site has been rebuilt. Removing a block is refused while content uses it, and keeps files someone has changed.
  
  `@goodfellow-cms/registry` is Goodfellow's registry, with nine blocks: Hero, Cards, Call to action, Testimonials, Notice, Pricing table, FAQ, Tabs and Image carousel. Its README documents the format for registries of blocks built with other libraries, which a site offers once its config lists them in `registries`.
  
  `create-goodfellow` starts new sites with the recommended blocks, or with `--blocks built-in` the built-in blocks only. `@goodfellow-cms/core` plans installs and removals (`planInstall()`, `planRemove()`), and its stores and the GitLab backend read and write the folders installed blocks use. `goodfellow dev` and `next dev` serve the site's copy of the registry, and `goodfellow` resolves `@/` imports from the site's root, as shadcn code expects. `@goodfellow-cms/react`'s theme adds the colors shadcn components use, such as `card` and `destructive`.
- 5492e22: Collections and templates. A collection, such as videos or events, lives in `content/collections/<name>/`: a `_collection.json` with its fields, an address pattern such as `/videos/{slug}` and a Puck template, plus one file per item. `goodfellow build` and `goodfellow dev` give every item a page from its collection's template, where `{field}` placeholders and the new template-only Entry field block show the item's values. The new Collection list block shows a collection's items on any page, as a list or cards, newest first, upcoming only, and so on. The admin panel has a Collections screen for creating collections, editing their fields and page design, and adding, editing, renaming and deleting items. `@goodfellow-cms/core` adds `allPages()`, `findEntry()` and the collection schemas; `@goodfellow-cms/react` adds a `template` Puck config, `templateOnly()` and `applyEntry()`.
- 88ac239: Demo mode. A site whose config sets `demo: true` opens its admin panel to anyone, with no sign-in and a banner saying it's a demo. Visitors can try everything editors can, but nothing is published: Publish saves their changes, uploads included, in their own browser (IndexedDB), where they stay until the visitor clicks Start over. The Blocks screen lists blocks without adding or removing them.
  
  The demo starts from a copy of the site's content that builds include at `/admin/demo-content.json`, so no git host is called and the repository can stay private. `goodfellow build` writes it, along with the admin panel, for demo sites; Next.js sites serve it with `demoContent` from `goodfellowPages()`, in a new `app/admin/demo-content.json/route.ts`. `@goodfellow-cms/core` adds `demoContent()`, `demoStore()` and the config's `demo` option.
- 652b180: Markdown collections, code highlighting, search and blocks for documentation sites.
  
  - **Markdown collections:** a collection can store its items as Markdown files (`markdown: { body }` in its settings), with the other fields as YAML front matter. The admin panel's collection settings turn it on and convert every item; the body is edited in the formatted editor or a Markdown tab, and Markdown the formatted editor can't show, such as a table, is edited as Markdown only. `@goodfellow-cms/core` adds `parseMarkdownEntry()`, `serializeMarkdownEntry()`, `markdownToHtml()`, `markdownParts()`, `markdownHeadings()` and `canFormatMarkdown()`; HTML in Markdown is shown as text, and only safe addresses are kept.
  - **Code block:** code highlighted with Shiki when the site is built, with a title and a copy button. Code in Markdown text is highlighted too.
  - **Search block:** searches the site in the visitor's browser with Pagefind. Builds index a site only when a page has a search block (`data-goodfellow-search`); `goodfellow build` does it, `goodfellow index` indexes any built site, and Next.js sites run `goodfellow-next index out` after `next build`. Pages mark their main content for indexing.
  - **Collection navigation**, **Previous and next** and **On this page** blocks, for documentation and other sites with ordered collections.
  - Formatted text styles tables, images and code.
- 1bfecf7: Publishing to GitHub and GitLab. New `@goodfellow-cms/github` and `@goodfellow-cms/gitlab` backends edit a site's repository straight from the browser: GitHub with an access token from a prefilled link, GitLab with one-click OAuth (PKCE) or a token. Set `backend` in `goodfellow.config.tsx` and `goodfellow build` includes the admin panel at `/admin/`, with a sign-in screen, an account menu and a live-site status that follows the deploy after each publish. `@goodfellow-cms/core` adds the `GitHost` and `GitBackend` interfaces, `writeChanges()` (which saves over other people's changes to other files but never the same ones), and `@goodfellow-cms/core/testing` with an in-memory repository for fakes. `goodfellow dev` gives each site its own Vite cache and keeps watching content when folders are replaced.
- 405de70: Client Components in blocks (`"use client"`) now run in the browser on sites built with `goodfellow build` and served by `goodfellow dev`, not only with Next.js. Each one a block uses becomes an island: its HTML is in the page as before, and the page loads React and that component's code to bring it to life, with `useSite()`, `useId()` and content passed as `children` working as they do in Next.js. Pages without Client Components still load no JavaScript. Client Components in packages of blocks are found too.
  
  `goodfellow build` now always bundles for production, so the admin panel no longer ships React's development build. `@goodfellow-cms/core` is published one file per module, so browser bundles that only need a helper such as `withBase()` leave out the content schemas.
- 809001e: The admin panel, running against local files. `goodfellow dev` now serves it at `/admin`: edit pages, the header and footer in Puck, and site settings (general, colors and fonts, menus and custom CSS) with a live preview. Classes typed in the editor are styled immediately by Tailwind running in the browser. Saves are single writes that refuse to overwrite changes made since the editor loaded. `@goodfellow-cms/core` adds the `ContentStore` interface, `ConflictError`, `isEditablePath` and reserved page addresses (`/admin`).
- ece9ba5: The media library. A new **Media** screen uploads, replaces and deletes images and files in `public/media/`, saying where a file is used before deleting it. Image fields in blocks, page settings, collection items and site settings get a **Choose image** button that picks from the library or uploads a new file. Large photos are shrunk, JPEGs lose hidden details such as location, SVGs lose scripts, and only file types that can't run code are accepted. Previews show new uploads straight away, and add the site's base path to media addresses. `FileChange` can now carry `bytes`, and every store implements `readBytes()`, with both backends, their fakes and the development server supporting uploads. `@goodfellow-cms/react` adds `mediaField()`, used by the Image and Section blocks, and the AI assistant is told which images the site has.
- de03c18: Add `@goodfellow-cms/next`, which puts a Goodfellow site in a Next.js app, exported as static files. Pages render as Server Components; blocks' links to the site's pages use `next/link` and images `next/image`, sites can be served from a subfolder (`basePath` or `GOODFELLOW_BASE`), and blocks can render Client Components with any hooks. In `next dev` the admin panel saves to the files on disk. `create-goodfellow` can start from a Next.js version of the starter (`--template next`).
  
  `@goodfellow-cms/react` gains a Server Components version (picked through the `react-server` condition), `preparePage()`, and `SiteLink` and `SiteImage`, which blocks use for links and images so they follow the site's base path and the renderer's components. The built-in blocks use them. `@goodfellow-cms/core` gains `withBase()`, `applyBasePath()` and `imageSize()`, and `@goodfellow-cms/core/node` reading sites from disk, image sizes, the local file store and the development API.
- cff2c58: Static rendering. `goodfellow build` turns a site's `content/` folder into static HTML, with Tailwind CSS built from the class names used in content, a sitemap, and support for serving from a subfolder. `goodfellow dev` re-renders pages as content changes, and `goodfellow preview` serves the built site. Includes the content file format (with versioning and migrations), the page renderer, and ten built-in blocks.

### Patch Changes

- 7d1f8e9: `goodfellow dev` prints the address of any page it can't find, since the site's own "not found" page doesn't say.
- fe36989: `goodfellow dev` keeps running Client Components after a block with one is removed, instead of failing to load the browser's islands script until the dev server restarts.
- 536f2a8: License under MIT.
- 4ca2dc1: Every package has a README, keywords and links to its documentation, repository and issues, for its page on npm. All the packages are released together with the same version.
- d91eea1: The packages are published under the `@goodfellow-cms` scope on npm, such as `@goodfellow-cms/core` and `@goodfellow-cms/react`, since `@goodfellow` was taken. `goodfellow` and `create-goodfellow` keep their names, and the block registry's name in `components.json` and refs such as `@goodfellow/shadcn-faq` stays `@goodfellow`.
- ff76bee: Fix `goodfellow build` and `goodfellow dev` on Windows, where pages with Client Components failed with "Invalid array length". The islands plugin compared Vite's module ids, which use forward slashes, with folders written with backslashes, so it turned `@goodfellow-cms/react`'s own Client Components and installed packages' into islands.
- Updated dependencies [1d4191f]
- Updated dependencies [1414af7]
- Updated dependencies [fd6f851]
- Updated dependencies [b4b80a6]
- Updated dependencies [2e85621]
- Updated dependencies [5492e22]
- Updated dependencies [2af75b7]
- Updated dependencies [ce5faee]
- Updated dependencies [88ac239]
- Updated dependencies [652b180]
- Updated dependencies [1bfecf7]
- Updated dependencies [405de70]
- Updated dependencies [c7ab18e]
- Updated dependencies [809001e]
- Updated dependencies [ece9ba5]
- Updated dependencies [536f2a8]
- Updated dependencies [04fc203]
- Updated dependencies [de03c18]
- Updated dependencies [4ca2dc1]
- Updated dependencies [d91eea1]
- Updated dependencies [56dbc36]
- Updated dependencies [8c69eb5]
- Updated dependencies [cff2c58]
- Updated dependencies [3a4c60d]
  - @goodfellow-cms/admin@0.1.0
  - @goodfellow-cms/core@0.1.0
  - @goodfellow-cms/react@0.1.0
