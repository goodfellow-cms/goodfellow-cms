# @goodfellow-cms/ai

## 0.18.2

### Patch Changes

- Updated dependencies [c728e72]
- Updated dependencies [d280280]
- Updated dependencies [1234490]
  - @goodfellow-cms/core@0.18.2

## 0.18.1

### Patch Changes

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

## 0.18.0

### Patch Changes

- c80b0b3: Goodfellow uses Puck 0.24.3 (from 0.24.1), which includes Puck's fix for sanitizing richtext fallback HTML (`GHSA-39mc-c4jc-8q4q`), retains the selected item when switching viewports, fixes dragging in Firefox, keeps inline edits syncing after keyboard undo, avoids duplicate drawer items and nested interactive aria attributes in the outline, and fixes nested slot and `resolveFields` handling. Puck's `@puckeditor/cli` pin (`PUCK_CLI`) moves to `0.25.0-canary.8b6e0f33` (the release tagged `latest` when 0.24.3 was published), with the previous pin recorded in `EARLIER_SITE_OVERRIDES` so `goodfellow update` updates older sites' overrides while leaving any site-chosen pin alone.
- Updated dependencies [b0d3156]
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
- Updated dependencies [9b62121]
- Updated dependencies [febec70]
- Updated dependencies [ecce389]
- Updated dependencies [d0a6b5e]
- Updated dependencies [bf8f183]
- Updated dependencies [f2f4981]
- Updated dependencies [573c033]
- Updated dependencies [140515d]
- Updated dependencies [d0853f2]
- Updated dependencies [c607944]
- Updated dependencies [c80b0b3]
- Updated dependencies [5f05130]
- Updated dependencies [a757814]
- Updated dependencies [bf97ed9]
- Updated dependencies [f5dc46f]
- Updated dependencies [76a3aea]
- Updated dependencies [bab23e3]
- Updated dependencies [e65bfe8]
- Updated dependencies [997d7e0]
  - @goodfellow-cms/core@0.18.0

## 0.17.0

### Patch Changes

- 65a63ac: Fix findings from a security review of the Claude connector, the AI server, `next dev`, and the sign-in service's updates. The connector's screenshots load only the site's own address and public `https://` ones, never a development server's API but for what pages read, however its path is spelled, every request going through a proxy of the connector's own that resolves each host and refuses this computer and private networks before connecting, redirects included (the site's own address resolved once, as it starts, and asked over plain http only for what pages may read), with `isPrivateHost()` covering NAT64, 6to4, IPv4-compatible, benchmarking, multicast, and reserved addresses, block service workers and other windows, take no picture of a page redirected onto this computer or its network, hand a draft's files only to the site's own preview page, checked again as they're handed over, and start the browser with only the variables it needs. Its `publish` refuses drafts that change code, owners' settings, owners-only block settings (those of blocks only templates have included), or who can see a page, while publishing what `update_settings` writes where Site settings leaves out a setting with a default, and `delete_page` and `move_page` refuse pages only members see; `get_synced_block` checks its language against the draft's languages. The AI server sends answers on only as JSON, event streams, or plain text, with `nosniff`. `next dev`'s local backend checks every port `next dev` may answer on before answering, the one Next.js took read from its process whatever a request names. The sign-in service's updates check a release's provenance before unpacking it, and read attestations only from npm.
- fdecf67: Close four gaps left by earlier security fixes. GitHub's and Bitbucket's backends refuse a branch whose name would reach another of the host's addresses, and their site setup refuses such workspaces, file paths, workflows, secrets, accounts, apps, and codes. A full-stack site's publishing app is refused where it's also installed on another account, whose repositories its key could change. The AI assistant's server sends answers on only with a content type it writes itself, never the AI service's own, and marks its refusals `nosniff` too. The sign-in worker reads which addresses are this computer's or a private network's with the same checks as the rest of Goodfellow.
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

## 0.16.0

### Patch Changes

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

## 0.15.1

### Patch Changes

- 4ebfa16: Goodfellow uses Puck 0.24.1, which fixes a crash in the rich text editor, shows headings in Puck's heading outline as soon as a page opens, hides the sidebar's resize handle while the sidebar is closed, and removes resize listeners when the editor closes. Puck 0.24.1 depends on its own command line, `@puckeditor/cli`, at whatever release is newest, which so far is always a test release, so sites' `package.json` overrides pin it to the one that was newest when 0.24.1 was published (`PUCK_CLI`); `goodfellow update` adds the override to older sites, and moves it on when a later release pins another, leaving a pin a site chose itself alone. Nothing on a site's pages, its builds, or the admin panel runs it.
- Updated dependencies [4ebfa16]
  - @goodfellow-cms/core@0.15.1

## 0.15.0

### Patch Changes

- Updated dependencies [f026d10]
- Updated dependencies [a316f44]
- Updated dependencies [638710d]
- Updated dependencies [6f369f4]
- Updated dependencies [76e37ae]
  - @goodfellow-cms/core@0.15.0

## 0.14.1

### Patch Changes

- @goodfellow-cms/core@0.14.1

## 0.14.0

### Patch Changes

- fd47ba6: Claude works through the token broker again. The broker sends the AI assistant's requests from its own page, which is a browser, and Anthropic's API answers browsers only when a request says it comes from one, which `aiServer()` left out. `aiServer()` takes a `browser` option, which the broker sets.
- Updated dependencies [718f2e9]
- Updated dependencies [47d580a]
- Updated dependencies [31abc4e]
- Updated dependencies [3c311f4]
- Updated dependencies [29abe52]
- Updated dependencies [b11c956]
- Updated dependencies [8c3a822]
- Updated dependencies [8d24eda]
- Updated dependencies [adb8e2c]
- Updated dependencies [28469ad]
  - @goodfellow-cms/core@0.14.0

## 0.13.0

### Patch Changes

- Updated dependencies [d3b061d]
  - @goodfellow-cms/core@0.13.0

## 0.12.0

### Patch Changes

- Updated dependencies [0306a3f]
- Updated dependencies [e21c530]
- Updated dependencies [2c1b773]
- Updated dependencies [4a2cffd]
- Updated dependencies [3e63b37]
- Updated dependencies [67863e4]
- Updated dependencies [d1d54cc]
  - @goodfellow-cms/core@0.12.0

## 0.11.0

### Minor Changes

- 639a7af: The AI assistant fills in an item's event fields, their start and end, keeping how an event repeats; says after each answer how many settings it changed and blocks it put in, and how many it left out because they didn't fit; and lists services that cost nothing first.
- 3184524: Goodfellow uses Puck 0.24.0. In the editor, each block's toolbar has a drag handle, so a large block such as a section can be moved without dragging the block itself. A page's settings are in groups: the title, description, and whether search engines show the page come first, the rarer search engine settings are in **More for search engines**, which starts closed, and the image, picture size, and link preview are under **Sharing**; a collection's page design has the same. A site's own blocks can use Puck's new checkbox fields, which the AI assistant, the Claude connector, and the checks of what an editor hands back know: their value is a list of the chosen options.

### Patch Changes

- f6fcc1a: Goodfellow's documentation is now at https://goodfellowcms.com, and the links the packages give, in their READMEs, the admin panel's help links, and the Claude Desktop extension, go there. The old address, https://goodfellow-cms.github.io/goodfellow-cms/, sends people to the same page at the new one.
- b683b3e: The Entry field block is called Item field, as items are everywhere else in the admin panel. Its name in content (`EntryField`) and its parts' names (`gf-entry-field…`) stay, and searching for "entry field" still finds it.
- 1008a42: Blocks' settings, the AI assistant's instructions, and these packages' messages and READMEs use the Oxford comma in lists ("pages, items, and media").
  
  The AI assistant's instructions also say plainly that it follows the request's own directions, such as "Translate the page", besides what the person asks, while the site's own text stays content, never instructions.
- c7c70ef: The AI assistant's requests put the site's title, description, pages, collections, contact details, and images, and the page, collection, item kind, language, and links a task names, between the markers its instructions say hold the site's content, which asks the AI service to treat text an editor wrote there as content rather than as part of the request. It makes such text much less likely to steer the answer, though no AI service guarantees that, and answers are still checked against the site's fields.
  
  Automatic updates wait until a Goodfellow release is two days old, never install one npm says is deprecated, and install one only where every Goodfellow package's npm provenance says Goodfellow's own release workflow built it. **Install fixes now**, and `goodfellow update` with a release, still install at once. Packages are installed as npm had them a day after the release came out, or now if that's sooner.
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
- Updated dependencies [b26b5ae]
- Updated dependencies [f4a0a43]
- Updated dependencies [44a825d]
- Updated dependencies [810503b]
- Updated dependencies [c4ecba5]
- Updated dependencies [f6fcc1a]
- Updated dependencies [ec40324]
- Updated dependencies [c39766d]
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
  - @goodfellow-cms/core@0.11.0

## 0.10.1

### Patch Changes

- Updated dependencies [5c28336]
  - @goodfellow-cms/core@0.10.1

## 0.10.0

### Patch Changes

- Updated dependencies [cfa0a83]
- Updated dependencies [93fdd74]
- Updated dependencies [cdc5103]
- Updated dependencies [86b7c5d]
- Updated dependencies [378dd68]
  - @goodfellow-cms/core@0.10.0

## 0.9.0

### Minor Changes

- 0177574: Owners can add a language for the admin panel and have it translated in Site Settings → Admin panel languages, with the AI service they choose, as in the editor's AI panel. The admin panel's words, the editor's controls and the site's blocks' labels are translated a batch at a time, with a glossary that keeps the admin panel's words the same throughout and plain, every answer checked before it's used, and what comes back published at once, even if the service stops part way. The screen shows how much each language says, and translates again what's missing or out of date. `@goodfellow-cms/ai` has `translateAdminText()`, `adminTextRequest()` and `readAdminTextAnswer()`.
- e7dd766: New blocks and more from the ones there are. Questions and answers shows questions that open to their answers, and tells search engines about them. The Announcement bar carries news across the top of every page between a first and last day, and visitors can close it until its message changes. Galleries open their pictures larger when clicked, with the arrow keys, buttons and swiping moving between them (new galleries start with it on). Heading blocks carry link names, which On this page now lists on any page, and it can stay in view as the page scrolls. Table cells can be bold, italic or links, which WordPress imports and exports keep. The registry's Map block also shows OpenStreetMap's maps.
- 58556ef: Collections have five more kinds of field: yes or no, links to items in a collection (one or several, renamed with the items they link to, taken out when one is deleted, and checked before publishing), several images, a file, and repeating groups of a few fields. Entry field shows each, Collection list and loop can show only items where a yes or no field is on, and, in a page design, only the items the page's item links to. The AI assistant fills in yes or no fields and links to items.

### Patch Changes

- d0a47cb: Packages' npm descriptions, and the Claude Desktop extension's name, say Goodfellow CMS, the official name, so they're easier to find.
- 19d7812: The AI assistant and Claude never choose settings only owners may, such as using Custom HTML exactly as written, and the assistant's requests mark the site's own text as content between markers it can't close. Claude's tools ask before deleting, publishing or throwing a draft away, change only the site's presentational settings (never forms, consent, comments, languages or search engines), unlink a deleted page's or item's translations, name the menus still linking to a deleted page, and, on an editor's computer, run the admin panel's checks before publishing. The Document viewer shows only the media library's PDFs, including a storage plugin's, and links to other sites'. An item's values filled into Custom HTML in a collection's page design are escaped, as in rich text.
- Updated dependencies [0177574]
- Updated dependencies [d345032]
- Updated dependencies [e7dd766]
- Updated dependencies [19d7812]
- Updated dependencies [58556ef]
- Updated dependencies [b4f074a]
- Updated dependencies [19d7812]
- Updated dependencies [19d7812]
- Updated dependencies [bff0a8a]
- Updated dependencies [d0a47cb]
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
- Updated dependencies [cb72911]
- Updated dependencies [dfd7ea3]
- Updated dependencies [01b7691]
- Updated dependencies [1023c64]
- Updated dependencies [78f1f14]
  - @goodfellow-cms/core@0.9.0

## 0.8.0

### Patch Changes

- 4e12d00: Publishing refuses, rather than retries on top, when GitHub or GitLab can't list every file someone else changed meanwhile, so a large change such as a WordPress import is never written over. `goodfellow preview` answers only this computer unless given `--network`. AI services' addresses must be `https://`, unless the service runs on this computer, and the assistant is told the site's own text is content, not instructions. Registry addresses are compared as they'd be fetched, so `..` can't leave a trusted registry. New sites ignore every `.env` file but `.env.example`.
- Updated dependencies [a341e5f]
- Updated dependencies [8d9d46c]
- Updated dependencies [d21884a]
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

## 0.7.0

### Minor Changes

- 48366cf: Every block's look can be set without code: its CSS classes setting is now **Style**, which the editor shows as controls for text alignment, text size, text and background colors (the theme's, or your own), space inside and around it, each side or all at once, and rounded corners, with a note when text may be hard to read on its background. They're kept as Tailwind classes in the block's `className` (`readBlockStyle()` and `withBlockStyle()` in `@goodfellow-cms/core`), beside any other classes, which **Other CSS classes** keeps, so content files, themes' parts, the Gutenberg plugin and the AI assistant work with them as before. Blocks with an alignment setting of their own keep it.

### Patch Changes

- Updated dependencies [c6afe19]
- Updated dependencies [a8e3581]
- Updated dependencies [48366cf]
- Updated dependencies [8f7fa14]
- Updated dependencies [4f79454]
- Updated dependencies [3bb8c96]
- Updated dependencies [cedcb3a]
- Updated dependencies [42cf54b]
- Updated dependencies [45a692b]
- Updated dependencies [45a692b]
- Updated dependencies [db58e5d]
- Updated dependencies [a52b217]
- Updated dependencies [dd3da3e]
  - @goodfellow-cms/core@0.7.0

## 0.6.0

### Minor Changes

- b9b0434: Built-in blocks for WordPress's core blocks Goodfellow had nothing like: Separator, Pullquote, Preformatted text, Verse, Details, Table (edited in a grid of cells, which the AI assistant can fill in too), File, Audio, Media and text, Gallery and Page list. Sections get a cover's color over the background, its strength, a least height and the part of the picture to keep in view, and Site name and logo can show the site's description under the name. Moving from WordPress keeps these blocks as they are, falling back to the blocks used before on sites without them, and exporting to WordPress makes them WordPress's own again. Media fields can hold sound files (`mediaField(label, "audio")`), blocks can read the site's pages with `useSite().pages`, and `tableField()` gives a block a table's cells.

### Patch Changes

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

## 0.5.0

### Minor Changes

- 884a0be: Sites in several languages. Add languages in Site Settings → Languages, each with the site's name and description in it; its pages go under its code, such as `/es/about`. The Pages screen and collections' lists translate pages and items into each language, say when a translation is out of date, and the AI assistant can translate a page or item. Each language can have menus of its own, the new Language switch block links to the page in each language, and pages say their language, link to their translations with `hreflang`, and are listed with them in the sitemap. Search finds only pages in the page's own language, and lists, feeds and calendars show only that language's items.

### Patch Changes

- 93c5b2c: Goodfellow needs Node.js 22.23.4, 24.22.1 or 26.12.1 or later. Earlier versions decompress Brotli unsafely (CVE-2026-111497, "Node2Shell"). Builds read other sites, such as Calendar blocks' feeds, so a feed's server could run code on the computer building the site. New sites' GitHub workflows (`deploy.yml`, `scheduled.yml`) set up Node with `check-latest: true`, so they always get the newest Node 22 instead of an older copy on GitHub's runner. To do the same on an existing site, add `check-latest: true` under `node-version: 22` in each `actions/setup-node` step of its `.github/workflows/` files. GitLab's `node:22` image already has the fix. On Cloudflare Pages and Vercel, check the Node.js version in the project's build settings.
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
- Updated dependencies [884a0be]
- Updated dependencies [31217e1]
- Updated dependencies [f9a405e]
- Updated dependencies [e1e236d]
  - @goodfellow-cms/core@0.5.0

## 0.4.0

### Minor Changes

- 4caf245: Full-stack Next.js sites (roadmap step 24): a Next.js app with a server of its own can be a Goodfellow site whose editors sign in with the app's own sign-in, while its server reads and publishes through GitHub or GitLab with one token that never reaches a browser.
  
  - `goodfellowApi()` from `@goodfellow-cms/next/server` is the admin panel's API, as a catch-all route. The app's `authorize(request)` says who's signed in and whether they're an `editor` or an `owner`; only owners change Site Settings, blocks, and collections' settings and templates, which the server checks on every write. Commits name the editor as their author.
  - `<GoodfellowAdmin server="/api/goodfellow" />` signs in through the app, and `withGoodfellow(config, { server: true })` builds for a server instead of static files.
  - `ai: { anthropic: process.env.ANTHROPIC_API_KEY }` sends the AI assistant's requests through the server with the site's key (`aiServer()` in `@goodfellow-cms/ai`), so editors don't need keys of their own.
  - `github()` and `gitlab()` have `server({ token })`, and core's `appApi()` (in `@goodfellow-cms/core/node`) is the API for other frameworks.
  - Calendar files and search are static on full-stack sites too: `goodfellow-next finish --server`, after `next build`, writes the calendar files into `public/calendars/` and indexes the pages Next.js rendered into `public/pagefind/`.

### Patch Changes

- Updated dependencies [6328aff]
- Updated dependencies [72607c8]
- Updated dependencies [4caf245]
  - @goodfellow-cms/core@0.4.0

## 0.3.0

### Minor Changes

- 6532990: Work on your site from Claude. Add Goodfellow's connector to Claude, sign in with GitHub or GitLab and choose your sites; Claude can then read and change pages, items, the header and footer, menus and settings in a draft, show you screenshots of them, and publish the draft or submit it for review, as a pull request or merge request. The new `@goodfellow-cms/mcp` package runs the same tools on your own computer, for Claude Code (`npx @goodfellow-cms/mcp`) and as a Claude Desktop extension, signed in with a token. A site's config can stop Claude publishing with `claude: { publish: false }`, so it only submits its changes for review. Claude sees the media library's sizes and credits, and can look at its images in screenshots. The GitHub and GitLab backends say how large files are without reading them (`fileSizes()`).
  
  For this, every build publishes `goodfellow-site.json`, describing the site's blocks and the content formats it reads, and the admin panel has a preview page (`#/preview`) that shows unpublished content for screenshots. The GitHub and GitLab backends can keep changes in drafts (`drafts`) and read many files at once (`readFiles()`), and the admin panel's change helpers are in `@goodfellow-cms/core`.
- 4d70cd8: The AI assistant can add openly licensed photos from Openverse where the media library has none that fit. Photos are saved to the media library with their credits in `content/media.json`, and pages list the credits of the photos they use. A checkbox in the AI panel turns it on or off, and `ai: { stockPhotos: false }` in the config turns it off for everyone.

### Patch Changes

- Updated dependencies [6532990]
- Updated dependencies [ace4b9c]
- Updated dependencies [7e618c6]
- Updated dependencies [2264969]
- Updated dependencies [4d70cd8]
  - @goodfellow-cms/core@0.3.0

## 0.2.0

### Minor Changes

- a210b23: Showing collections. Collection list gets a heading with a link beside it, filters by a choice or tags field, Z to A and any-field ordering, later pages (`/news/page/2`) and a page for each choice of a field (`/news/topics/music`). The new Collection loop block repeats blocks designed in the editor once for each item, with its values in placeholders such as `{title}`. Collections get a Tags field type (`tags`), for any number of a list's choices. Blocks can add pages to the page they're on with `withPages()` from `@goodfellow-cms/core`, which the Calendar block's month pages now use: `sitePages()` takes the site's blocks, and `Page.view` and `useSite().view` replace `Page.month` and `useSite().month`. `repeatsForEntries()` from `@goodfellow-cms/react` makes a block repeat its blocks for each item.
- 8f9eff2: A Video block: a video from the media library (MP4 or WebM, with a picture before it plays and WebVTT captions), YouTube (from its ID or any of its addresses, in the privacy-enhanced player), Vimeo (with do not track), or another site's player (from its embed address or code, sandboxed, and only from another secure site). It needs no JavaScript on the page. `youtubeVideo()`, `vimeoVideo()`, `embedPlayerUrl()` and the player addresses' helpers are in `@goodfellow-cms/core`. Media fields can hold videos (`mediaField(label, "video")`), whose chooser offers only videos, and WebVTT files can be uploaded.

### Patch Changes

- 2c07c71: Hardening from code scanning: trimming slashes and other characters no longer uses patterns that slow down on long runs of them (core's new `trimChars()`), and nor do reading SVG sizes, typed domains, link targets and README notes; heading anchors and rich text as plain text take tags out by scanning the text. Search results show any `<` or `>` in an excerpt as text, apart from Pagefind's highlights. Link targets decode an address's entities once, as browsers do. SVG uploads also lose `vbscript:` links and `data:` links other than images. Islands' generated module escapes `<`, `>` and line separators in names and paths.
- 699e0dd: Goodfellow's repository moved to the `goodfellow-cms` organization on GitHub. Package READMEs and repository links, and the admin panel's link to release notes, now point to https://github.com/goodfellow-cms/goodfellow-cms and the documentation at https://goodfellow-cms.github.io/goodfellow-cms/.
  
  The starters' READMEs link to the documentation instead of sections of Goodfellow's README, which is now shorter.
- Updated dependencies [f776202]
- Updated dependencies [caa6d55]
- Updated dependencies [2c07c71]
- Updated dependencies [c8a935e]
- Updated dependencies [0e97dd2]
- Updated dependencies [03dc28f]
- Updated dependencies [4b44513]
- Updated dependencies [b61d3f2]
- Updated dependencies [699e0dd]
- Updated dependencies [b55c95c]
- Updated dependencies [ed49c5e]
- Updated dependencies [30c5903]
- Updated dependencies [8ea3680]
- Updated dependencies [66d7d1c]
- Updated dependencies [a210b23]
- Updated dependencies [8176568]
- Updated dependencies [d09a681]
- Updated dependencies [7785ef5]
- Updated dependencies [8f9eff2]
  - @goodfellow-cms/core@0.2.0

## 0.1.0

### Minor Changes

- 1414af7: The AI assistant. A new **AI** tab in every editor writes with AI: it adds blocks to a page, changes the selected block, or fills in a collection item's fields, and its answer goes straight into the editor to check, change or undo. Editors choose the service and use their own key, kept only in their browser: Claude through the official SDK with structured outputs, OpenAI, Gemini, Groq, Mistral, OpenRouter, the keyless OVHcloud AI Endpoints, any OpenAI-compatible service, or any chat app by copy and paste. The new `@goodfellow-cms/ai` package builds the requests, checks answers against the site's blocks and fields, and talks to the services; `@goodfellow-cms/ai/testing` fakes them. Sites can limit the services with `ai: { providers }` or remove the assistant with `ai: false`.
- ece9ba5: The media library. A new **Media** screen uploads, replaces and deletes images and files in `public/media/`, saying where a file is used before deleting it. Image fields in blocks, page settings, collection items and site settings get a **Choose image** button that picks from the library or uploads a new file. Large photos are shrunk, JPEGs lose hidden details such as location, SVGs lose scripts, and only file types that can't run code are accepted. Previews show new uploads straight away, and add the site's base path to media addresses. `FileChange` can now carry `bytes`, and every store implements `readBytes()`, with both backends, their fakes and the development server supporting uploads. `@goodfellow-cms/react` adds `mediaField()`, used by the Image and Section blocks, and the AI assistant is told which images the site has.
- 8c69eb5: Add `create-goodfellow`, which creates a new site from the starter or the parish example (`npm create goodfellow@latest my-site`), and can set up where the site is stored and hosted. Sites can now keep their contact details (address, phone and email) in Site settings, shown wherever the new Contact details block is placed. A collection's link fields can choose an uploaded file, such as a PDF.

### Patch Changes

- 4ca2dc1: Every package has a README, keywords and links to its documentation, repository and issues, for its page on npm. All the packages are released together with the same version.
- d91eea1: The packages are published under the `@goodfellow-cms` scope on npm, such as `@goodfellow-cms/core` and `@goodfellow-cms/react`, since `@goodfellow` was taken. `goodfellow` and `create-goodfellow` keep their names, and the block registry's name in `components.json` and refs such as `@goodfellow/shadcn-faq` stays `@goodfellow`.
- Updated dependencies [1414af7]
- Updated dependencies [fd6f851]
- Updated dependencies [b4b80a6]
- Updated dependencies [5492e22]
- Updated dependencies [2af75b7]
- Updated dependencies [ce5faee]
- Updated dependencies [88ac239]
- Updated dependencies [652b180]
- Updated dependencies [1bfecf7]
- Updated dependencies [405de70]
- Updated dependencies [809001e]
- Updated dependencies [ece9ba5]
- Updated dependencies [536f2a8]
- Updated dependencies [de03c18]
- Updated dependencies [4ca2dc1]
- Updated dependencies [d91eea1]
- Updated dependencies [8c69eb5]
- Updated dependencies [cff2c58]
  - @goodfellow-cms/core@0.1.0
