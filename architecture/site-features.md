# Site Features, Media, and Checks

Detailed reference for SEO and feeds, forms, visitors' consent, comments, visit counts, the content API, redirects, site
checks, and media. See [AGENTS.md](../AGENTS.md) for repo-wide rules.

## Search engines and feeds

- **Page settings:** pages' and templates' root props include `noIndex` (the "Search engines" radio in
  `pageRootFields`), `noFollow`, `noSnippet`, and `card` (`auto`, `large`, `small`), which the editor shows chosen where
  a page leaves them out (`shownSettings()` in `frame/page-settings.ts`, whose `keep()` takes the defaults out again),
  and on "Page not found", which is never in search results or the site's search, as set and read-only (`noIndex` and
  `noSearch`, whatever its file says). `getPageHead()` turns them into the head's `noIndex`, `noFollow`, `noSnippet`,
  and `card` (`summary_large_image` where there's a picture, unless `small`), and `robotsContent()` into the robots meta
  both renderers write (in the order Next.js's metadata writes them): `noindex` for a page hidden from search engines,
  as for "Page not found", and otherwise `max-image-preview:large` after the page's own asks, so every page has one.
  Both renderers' sitemaps leave out every page whose head says `noIndex`. `noSearch` ("The site's search") is separate:
  `PageContent` leaves `data-pagefind-body` off a page whose root says so, as it does for "Page not found" and pages
  blocks add, so neither renderer's index has it; an item's page takes it from its collection's template.
- **Link previews:** `pageHead()` adds what needs the site: the picture's description (`socialImageAlt`, from
  `content/media.json`) and, on a dated item's page (not a calendar's), `type: "article"` with `publishedTime`, as
  structured data does; `getPageHead()` gives `siteName` and `locale`. `goodfellow build` writes them as `og:` tags with
  the picture's size from `RenderOptions.media`, and `twitter:card`; Next.js's `pageMetadata()` gives them as
  `openGraph` and `twitter`, with `media` from `renderOptions()`.
- **AI training:** `content/site.json`'s `noAiTraining` (Site Settings' General tab) asks `AI_TRAINING_CRAWLERS` to stay
  out in `robots.txt` (`robotsRules()`, `robotsTxt()` in core's `head.ts`, which `goodfellow build` writes and Next.js's
  `robots()` gives), leaving search engines' crawlers and assistants' page fetchers alone.
- **How addresses end:** every full address of a page the site gives (canonical links, `og:url`, the sitemap,
  `hreflang`, structured data, feeds, calendar files, redirect pages' targets, forms' thank-you pages, Share buttons)
  goes through `pageUrl()` (`pageAddressPath()`), which ends it with `/` unless `settings.trailingSlash` is `false`,
  since builds write pages as folders that most hosts serve there; files and `/` keep theirs. `trailingSlash` is never
  stored (`siteSettingsFileChange()` strips it): `fileSystemSource()` with an `env` sets it from
  `GOODFELLOW_TRAILING_SLASH` (`TRAILING_SLASH_VARIABLE`, `trailingSlashFrom()`, `withTrailingSlash()`), which
  `goodfellow build` and `goodfellow dev` fill in from the config's `trailingSlash` (`withConfiguredTrailingSlash()`),
  `withGoodfellow()` passes from Next.js's `trailingSlash` in its `env` (which `loadSite()` reads by name, so Next.js
  inlines it), and `goodfellow-next finish` reads from `.next/required-server-files.json` (`exportTrailingSlash()`).
  Links to the site's own pages within pages end the same way, so following one needs no redirect: `SiteLink` writes its
  `href` with `pageLink()`, `preparePage()`'s rich text and prepared HTML go through `pageLinksInHtml()` (`<a>`
  elements' `href`s only, so code shown as text stays as written), and the consent notice's policy link too;
  `pageLink()` changes only what `linkTarget()` calls a page, keeping `?…` and `#…`. They're in
  `content/page-address.ts`, which imports nothing but the reserved paths, since `SiteLink` runs in visitors' browsers.
  The page and template editors lay out the page's settings with `PageFields` (`frame/page-fields.tsx`, Puck's `fields`
  override when no block is selected, which is given the fields Puck drew): `noFollow` and `noSnippet` in a Puck
  `FieldGroup` that starts closed, then `image`, `card` and, on pages, `SharePreview` (`share-preview.tsx`) in another,
  which shows `getPageHead()`'s title, description, and image as link previews would, and the Style setting last; fields
  of a site's own root stay where Puck puts them.
- **Entry details:** collections don't name their date, summary, or image fields, so `entryDetails()`
  (`content/entry-details.ts`) finds them by type: the date field the collection sorts by, or its first (`dateField()`);
  a calendar's summary or the first `textarea`, else the start of the first `richtext` (or Markdown body), at most
  `SUMMARY_LENGTH`; and the first image. Feeds and structured data both use it.
- **Structured data:** `structuredData(content, page, today)` (`content/structured-data.ts`) gives schema.org things:
  `WebSite` and `Organization` on the home page, an `Event` on a calendar item's page (its `shownOccurrence()`, written
  with `zonedIso()`), an `Article` on a dated item's page, both with the page's `inLanguage`, and nothing on other
  pages, pages blocks add, pages hidden from search engines, members-only pages (whose items' summaries a teaser would
  publish), or any page without the Site address (`describesPage()`). Blocks add their own with `withStructuredData()`
  in `@goodfellow-cms/react`, which `preparePage()` collects where `describesPage()` allows, and `withBlocksData()`
  joins every `FAQPage` (the Questions and answers block's, `faq-data.ts`) into one. `preparePage()` writes it with
  `structuredDataScript()` (which escapes `<`) into `PreparedPage.structuredData`, and `PageContent` puts it at the end
  of `<main>` in both renderers, so pages' HTML stays the same in Next.js.
- **Sites in a subfolder:** search engines read `robots.txt` only at a domain's root, so `goodfellow build` and
  `goodfellow-next finish` say where (`rootRobotsUrl()`, `buildNotes()`) for a Site address with a path, and the docs'
  Search engines page says how to name the sitemap there.
- **Feeds:** `feedFiles()` (`content/feeds.ts`) writes RSS 2.0 and Atom feeds, `/feeds/<id>.rss` and `.atom`
  (`feedPath()`, `FEEDS_DIR`), for each collection with pages and a date field that isn't a calendar
  (`feedCollections()`), newest first, at most `FEED_LENGTH`, and only with the Site address. `goodfellow build` writes
  them, `goodfellow-next finish` writes them into the export (`writeFeedFiles()`, and into `public/feeds/` with
  `--server`), and the dev API serves them (`sendBuildFile()`), which `withGoodfellow()` rewrites `/feeds/*` to in
  `next dev`. Pages link to each RSS feed (`feedLinks()`: a `<link rel="alternate">` in `goodfellow build`,
  `alternates.types` in Next.js's metadata). RSS titles and descriptions are escaped twice (`rssText()`), since many
  readers show them as HTML; Atom's text is text. Summaries' text has every entity decoded (`markdownText()`,
  `richTextToPlainText()`), so none is escaped twice.

## Forms

- **No server:** the Form block (`form.tsx` in `@goodfellow-cms/blocks`) is a plain HTML form that posts to the form
  service in `content/site.json`'s `forms`. `formTarget()` in `@goodfellow-cms/core` (`forms.ts`) gives the service's
  address, its hidden fields (Web3Forms' `access_key`, `subject`, `from_name`, and `redirect`; Formspree's and others'
  `_subject` and `_next`) and its honeypot (`botcheck` or `_gotcha`), or a `FormProblem` the admin panel and the editor
  explain; a form with a problem isn't shown on the site. `formRedirect()` makes the thank-you page's full address from
  the Site address, as services need. Formspree sets its thank-you page in its own settings, on paid plans, so it gets
  no `_next`.
- **At least one of several choices:** HTML can't require one of several checkboxes, so a "checkboxes" question that
  must be answered carries `ONE_OF_ATTRIBUTE`, with what it says (`pickText`), and `oneOfScript()` makes its first box a
  required one while none is ticked, just before the browser checks the form. The words are under the question too,
  since a group of checkboxes has no way to tell screen readers it's required.
- **Text at least 1rem on touch screens** (`TOUCH_TEXT` in `inputs.ts`), in every built-in field, since iPhones zoom in
  on smaller fields and stay zoomed. `packages/admin/styles.css` does the same for the admin panel's.
- **Answers' names** are their questions' wording (`answerNames()`), with the first email address as `email`, which
  services reply to, and never a name a service reads itself. Each of "Any of several choices" is its own answer, since
  services show repeated names differently.
- **Rendered on the server only:** published pages are always rendered on the server, so a Form rendered in the browser
  is the admin panel's (the editor, or the Settings and Version history previews, which share its address): it has no
  `action` and doesn't send. Web3Forms' hCaptcha script (`WEB3FORMS_SCRIPT`, when `forms.captcha` is on) is added only
  where `typeof document === "undefined"`, so it never runs where it could reach the editor's sign-in.
- **Newsletters:** the Newsletter signup block (`newsletter.tsx`, `newsletter-data.ts`) is a plain form like the Form
  block's, posting only to the newsletter service's own address, read from its embed code or address by
  `newsletterTarget()` (Mailchimp's `list-manage.com` with its honeypot, Buttondown's `embed-subscribe`, Kit's
  `app.kit.com/forms/<id>/subscriptions`), to any other service's `https://` form read from its HTML by
  `htmlSignupForm()` (its email and first name boxes, hidden fields, and a `tabindex="-1"` honeypot, counting the
  questions it leaves out as `leftOut`, which the editor mentions), or to the site's form service through
  `formTarget()`. Forms that are only a script or a frame go in the registry's Custom HTML block, which the docs say.
  Its native version sends only the site's form service itself, as the Form block does, and opens the website's page for
  the others, which answer with pages for browsers.
- **Google Forms:** `googleFormUrl()` reads a form's embed code or address into its embedded address, with the embed
  code's height; the block shows it in a sandboxed iframe. `forms.gle` links can't be followed from a browser, so
  they're refused with an explanation.

## Visitors' consent

- **The setting:** `content/site.json`'s `consent` (`consentSchema`, its words defaulting to `CONSENT_DEFAULTS`, which
  `siteSettingsSchema` puts in the main language's words where `consentDefaults()` has some (English and Spanish), each
  language's own in `translations.<code>.consent`, which `localizedSettings()` lays over the main language's after
  `consentInLanguage()` puts the ones left as they come in that language's words) makes pages ask before loading other
  sites' content; without it nothing changes, and pages' HTML stays as it was. `consent.policy` is a link the checks and
  moves follow (`mapSiteLinks()`). Visitors allow each of `CONSENT_KINDS` on its own: `content` (other sites' frames and
  scripts, always asked about), and `statistics` and `marketing` where `consent.code.head` or `.body` (`CODE_PURPOSES`)
  says the site's code is for them; `needed` code isn't held (`heldCode()`). `consentKinds()` gives what a site asks
  about (with its visit counts, see Visit counts), and `consent.days` (`CONSENT_DAYS`, at most `MAX_CONSENT_DAYS`) how
  long an answer lasts.
- **Holding back:** where pages are built (`typeof document === "undefined"`), `ConsentFrame` (`consent-shared.tsx` in
  `@goodfellow-cms/react`, made for each entry like `SiteLink`) renders another site's frame with its `src` as
  `CONSENT_SRC_ATTRIBUTE`, keeping its props' order, and a placeholder over its positioned parent (or `box`, which is
  drawn wherever the frame is, the editor included, and takes the block's Style as `boxClassName`, since it's the
  block's outermost element); `ConsentScript` does the same for a script (Web3Forms' hCaptcha). The Video block's
  players, the Social post block's posts (`Embed`), Google forms and the registry's `map` use them, the registry's
  `comments` holds Giscus's script the same way, and the registry's `custom-html` used as written holds what loads
  anything in a template of its own (its whole HTML one element's, so React never looks inside it; its tags read as the
  standard's tokenizer reads them, past comments, bogus comments, and text elements' text, and HTML a browser could read
  two ways, or that leaves a comment, tag, text element, or template open, which would hide the template's end, its
  note, and the rest of the page, is made safe before it's held, as HTML that would end its template early is); blocks
  that show another site's frame should too. `HeadCode` and `BodyCode` with `held` put the code in `<template>`s
  (`CONSENT_CODE_ATTRIBUTE`), keeping the head's `meta`, `style`, and links to the site's own files, by every copy of
  their `href` and their `imagesrcset` (`isHeldHeadElement()` with the Site address, `headElementHtml()`), and leave out
  code that would end its template early (`endsHeldTemplate()`, which the custom-html block makes safe instead and Site
  Settings refuses to publish while the site asks). The editor and previews render in the browser, so they show
  everything.
- **Asking:** `ConsentNotice` comes after the footer in `PageFooter`, so both renderers show it once a page in its
  language, `hidden` until `consentScript()` (core's `consent.ts`, no imports), which both renderers add at the end of
  the body, shows it, with the kinds it asks about (`CONSENT_KINDS_ATTRIBUTE`) and its days (`CONSENT_DAYS_ATTRIBUTE`)
  on it, and, for more than one kind, Choose and a box for each (`CONSENT_CHOICES_ATTRIBUTE`). What's held back carries
  its kind (`CONSENT_KIND_ATTRIBUTE`, `content` where it doesn't say), and a placeholder's button allows only `content`
  (`CONSENT_ACCEPT_ATTRIBUTE="content"`). The script keeps the answer in `localStorage` (`CONSENT_STORAGE_KEY`, a
  `ConsentAnswer`: the kinds allowed, the kinds asked about, and when; anything else, or one older than the notice's
  days, is asked again, as is one that wasn't asked about a kind the notice now asks about), loads what was held back of
  each kind the visitor allows (writing scripts again so they run), watches the page for what Next.js's navigations add,
  and opens the notice from links to `#consent`, giving its first button the keyboard's focus. It finds the notice by
  `CONSENT_NOTICE_ATTRIBUTE`, never its id, since rich text keeps ids; the notice is named by its message
  (`CONSENT_MESSAGE_ID`). No React runs for it. It never moves or removes the page's elements, since Next.js's React may
  hydrate before or after it runs: players get their `src` in place, placeholders are hidden, held elements are
  `suppressHydrationWarning`, other sites' scripts and the head's code go at the end of the head, and the body's code in
  one element after its template, marked `CONSENT_DONE_ATTRIBUTE`, so it's added once.

## Comments

- **Where they're kept:** visitors' comments are GitHub Discussions in a public repository of their own, kept apart from
  the site's, which Giscus shows on pages (the registry's `comments` block), or Disqus's, or Garrul's, which the owner
  runs as a Cloudflare Worker of their own. `content/site.json`'s `comments` (`SiteCommentsPlace` in core's
  `comments.ts`: a `CommentsPlace`, `repo`, `repoId`, `category`, `categoryId`, checked with `COMMENTS_REPO` and
  `COMMENTS_ID`, since the block writes them into Giscus's attributes, a `DisqusPlace`, `disqus`, a shortname checked
  with `DISQUS_SHORTNAME`, or a `GarrulPlace`, `garrul`, the Worker's origin as `garrulAddress()` gives it; `isDisqus()`
  and `isGarrul()` tell them apart) says where, which the block reads where it isn't given Giscus's, Disqus's, or
  Garrul's code (Garrul's only where Site Settings names the same address, `commentsPlace()`, since its script comes
  from wherever its address says and any editor can change a block) (`disqusShortname()` reads Disqus's code, its
  addresses, or the shortname; `garrulAddress()` Garrul's code's `data-api` or script, or its address, `https://` only
  but for this computer).
- **Setting up and moderating:** a backend's optional `comments` (`SiteComments`) makes that repository (`create()`,
  beside the site's, in its organization or the person's account, with Discussions on), or checks one (`find()`: public,
  Discussions turned on where it may, only with `turnOn`, which the Comments screen passes and the broker asks about),
  finds its Announcements category, which only Giscus and owners can start discussions in, and lists (`threads()`, those
  changed most recently first), and, by the ids it listed only, hides (`HIDE_REASONS`), shows, deletes, locks, and
  unlocks pages' comments. Only GitHub has it (`githubComments()` in `@goodfellow-cms/github`'s `comments.ts`: REST for
  repositories, GraphQL for discussions); GitLab and Bitbucket sites, full-stack sites, and the local backend don't, and
  the screen says how it's done on GitHub. Problems are `CommentsError`s, with a `link` where GitHub has a page to fix
  them. Giscus's app can't be installed for anyone, so the screen links to its install page for the repository's account
  (`CommentsRepository.installUrl`).
- **Its token:** the sign-in worker's tokens reach only the site's repository, so `comments.access` (`CommentsAccess`)
  takes a classic token with `public_repo` (`commentsTokenLink()`), in memory only and forgotten on sign-out, as
  `ownerAccess` is; through a token broker it's asked for in the broker's own dialog (`requestToken`,
  `askCommentsToken()`). The broker asks before `comments.create`, `comments.remove`, and `comments.find` with
  `turnOn`, and makes the rest unasked, since they can be undone.
- **Disqus** works on every site and in the development servers, but not in demos: the Comments screen publishes its
  shortname and links to Disqus's own moderation (`disqusModerationUrl()`), since Disqus's API needs a secret key. The
  block shows `#disqus_thread` with `DisqusFrame` (`disqus-frame.tsx`, which loads `disqusEmbedUrl()` with the page's
  address as Disqus's identifier, and calls `DISQUS.reset()` after Next.js's navigations), or, on a site that asks
  visitors first, holds `disqusLoader()`'s script, which does the same, in a template. Garrul works the same way,
  linking to its own queue (`garrulModerationUrl()`), since it has no moderation API: `GarrulFrame` (`garrul-frame.tsx`)
  renders `#garrul` with `data-api`, `data-slug` (`garrulSlug()` of the page's path, in the letters Garrul's threads'
  names may have), `data-title`, `data-url`, `data-lang`, and `data-theme`, and adds `garrulEmbedUrl()`'s script, which
  runs again each time it's added, so Next.js's navigations add it again for the new element; held, it's the same script
  in a template.
- **The admin panel:** Site Settings' Comments screen (`comments-screen.tsx`) sets them up, publishing `comments` with
  `siteSettingsFileChange()`, shows the install link, stops them, and moderates. The block's note in the editor links
  there (`AdminPlace` `comments-settings`). The fake keeps Discussions (`FakeCreatedRepo.categories` and `threads`,
  `addDiscussion()`), and `comments.spec.ts` goes through it all on the GitHub site.

## Visit counts

- **The setting:** `content/site.json`'s `stats` (`StatsSettings` in core's `stats.ts`: Plausible's `domain` and
  `script`, Umami's `website` and `script`, or GoatCounter's `endpoint` and optional `script`, each with `purpose`,
  `STATS_PURPOSES`) names a service that counts visits without cookies. Its addresses are `statsAddress()`'s: `https://`
  only, never `isPrivateHost()`'s, and `statsElements()` writes nothing for settings it can't use. Site Settings' Visit
  counts screen (`stats-screen.tsx`) reads what the owner pastes with `readStatsCode()` (the service's `<script>`, read
  without a DOM, or its domain, website id, or code; Plausible's site scripts, `pa-….js`, name the site themselves, so
  the screen asks for the domain), publishes it with `siteSettingsFileChange()`, and links to the service's dashboard in
  a new tab (`statsDashboard()`), since the counts stay there. The Claude connector's `update_settings` can't change it
  (`CLAUDE_SETTINGS`).
- **On pages:** `StatsCode` (`custom-code.tsx` in `@goodfellow-cms/react`) puts `statsElements()`' `async` scripts in
  the head, in `goodfellow build`'s pages (not on "Page not found", `neverIndexed()`) and in Next.js's layout (whose
  not-found page is outside it), never in the admin panel, its previews, `next dev` (where `NODE_ENV` is `development`)
  or `goodfellow dev` (`PageAssets.development`). Plausible and Umami count Next.js's navigations themselves;
  GoatCounter's are counted by `GoatCounterNavigation` (`components.tsx` in `@goodfellow-cms/next`).
- **Consent:** on a site that asks visitors (see Visitors' consent), the script is held in a `head` template of kind
  `statistics` (`heldStats()`), and `consentKinds(consent, stats)` adds `statistics` to the notice, unless `purpose` is
  `needed`, which the owner chooses for services their visitors' rules don't ask agreement to.

## Content API

- **What it is:** builds write the site's content as static JSON at `/api/` (`CONTENT_API_DIR`), for apps and other
  sites, with no server: `contentApiFiles()` in `@goodfellow-cms/core/content-api` (`src/content-api.ts`, an entry of
  its own since it reads HTML with htmlparser2, with `content-api/files.ts` and `content-api/rich-text.ts`) writes them
  from what `prepareContentApi()` in `@goodfellow-cms/react/server` (`content-api.ts`) gives: the site as
  `shownContent()` gives it, each of `sitePages()`' pages as `preparePage()` leaves it, and each language's header and
  footer from `prepareLayout()`, all without the base path, so both renderers write the same files. `contentApi()` does
  both, or nothing where the config's `api` is `false`.
- **Files:** `manifest.json` (`ApiManifest`, `CONTENT_API_MANIFEST`) lists every other file, relative to it, with
  `hashText()` of its text, the blocks the pages, headers, and footers use, the content versions
  (`SiteDescription.content`), `base`, `redirects` (`ApiRedirect`s, as `redirectFrom()` and `redirectTarget()` spell
  them, leaving out old addresses pages have, since pages win), and `media` (each media library file's hash by address,
  from `readMediaHashes()` in `@goodfellow-cms/core/node`, which both builds pass, so apps download a replaced file
  again; optional, so version 1 apps ignore it); `pages/<address>.json` (`apiPageFile()`) is a page's `head`
  (`pageHead()` without the favicon), `entry`, `view`, prepared `data` (blocks' props with their `defaultProps` filled
  in, so apps get every prop), `richText`, `credits`, and `languages` (its `LanguageLink`s); each language has
  `site.json` (settings, menus, `pageLinks()`), `collections.json` (settings without the template, and items' fields
  with rich text sanitized and Markdown bodies as `markdownToHtml()`), `header.json` and `footer.json`, other languages
  under `languagePrefix()`'s folder. Like content files, their shape is an interface for apps: change it only with the
  manifest's `version`.
- **Rich text:** the description's fields say where it is (`richtext`, in `slot`s, `array`s, and `object`s), and
  Markdown a block prepared (`isMarkdownParts()`, the Entry field block's `markdown`) is read too; rich text is
  `cleanRichText()`ed in `data`, as pages show it, and given as `RichTextBlock`s (`richTextNodes()`,
  `markdownPartsNodes()`) in `richText`, by block id and prop path.
- **Builds:** `goodfellow build` writes it through the server entry's `api`, before redirects' pages, and returns
  `BuildResult.apiPages`; `goodfellow-next finish` writes it with `writeContentApi()` (into `public/api/` with
  `--server`), loading the config in Node with `loadSiteConfig()`. `output.test.ts` checks that the Next.js starter's
  export has the same files as the starter's build. The dev servers don't serve it.

## Redirects

- **Files:** `content/redirects.json` (`redirectsFileSchema` in `@goodfellow-cms/core`'s `content/redirects.ts`) lists
  `from` and `to`. `redirectFrom()` spells old addresses one way (a path without a trailing slash, from a full address
  too) and refuses ones static files can't serve (`?`, the home page, `isReservedRedirect()`); `redirectTarget()` takes
  addresses on the site and `https://` ones only; `redirectProblems()` checks a list, which the loader and the admin
  panel both use.
- **No server:** builds write a page at each old address (`redirectFiles()` and `redirectPage()`: `location.replace()`,
  so Back skips it, an instant `<meta http-equiv="refresh">` for browsers without JavaScript, and
  `<link rel="canonical">`, which search engines treat as a permanent redirect, with the file's `message`, or
  `REDIRECT_MESSAGE`, linking to the target), since static hosts can't send redirects. `goodfellow build` writes them
  with the base path, `goodfellow-next finish` writes them into a Next.js export (`writeRedirectFiles()`, with the
  export's `basePath` from `.next/routes-manifest.json`), `goodfellow dev` serves the same page, and the Next.js page
  route calls `redirect()` in `next dev`. Pages, and files already in the output, always win over redirects.
- **Cloudflare Pages and Workers** send them themselves from `_redirects` (`cloudflareRedirects()`,
  `CLOUDFLARE_REDIRECTS_PATH`), which `goodfellow build` and `goodfellow-next finish` (`writeRedirectFiles()`) write
  beside the redirect pages, unless the site has its own. Cloudflare follows a redirect even where the site has a file,
  so it lists only the redirects a build wrote a page for (`redirectFiles()` gives each `RedirectFile` its `from` and
  `to`), two lines each (without and with the trailing slash), and past `CLOUDFLARE_REDIRECTS_LIMIT` lines the build
  says how many are left to their pages. `/_redirects` is reserved, so no redirect can come from it.
- **Vercel** sends them itself, leaving out redirects from addresses pages and collections' items have (`allPages()`),
  so pages win there too; pages that blocks add aren't known before the build, so a redirect from one of those would win
  on Vercel. The starter's and examples' `vercel.ts` (in place of `vercel.json`) reads `content/redirects.json` when
  Vercel builds. It uses only Node's own modules, since Vercel may read it before installing packages, so it works
  addresses out itself; keep it in step with `pageFileToPath()` and `entryPathIn()`, items' languages included. The
  Next.js starter has no `vercel.ts`: `withGoodfellow()` adds the redirects to `next build`'s (`siteRedirects()`,
  loading the config to find sourced collections only where the site has redirects), which Vercel's Next.js builder
  sends even for a static export.
- **The admin panel** edits them on Site Settings' Redirects tab (`redirects-editor.tsx`), and the move dialog adds one
  from a page's old address with `movedPageRedirects()`, pointing redirects to the old address at the new one.

## Site checks

- **From content alone:** `checkSite()` in `@goodfellow-cms/core` (`content/checks.ts`) finds a site's `SiteProblem`s
  without rendering pages, so the admin panel and builds run the same checks. Errors: links to pages and items
  (`missing-page`, against `sitePages()` and redirects' `from`) and media (`missing-media`) that don't exist, and links
  that would run code (`unsafe-link`, `isScriptUrl()`: `javascript:`, `vbscript:`, `data:`, `blob:` and `file:`, as
  browsers read schemes). Warnings: pages without a title or description (`no-title`, `no-description`) and theme colors
  text is hard to read on (`low-contrast`, `contrastProblems()`, with `contrastRatio()` from `contrast.ts`, WCAG's
  ratio, below `MINIMUM_CONTRAST`). `siteLinks()` finds links in blocks' props by their fields (a text field whose whole
  value is an address, and `href`, `src`, and `poster` in HTML), root props, menus, Site Settings' media, redirects'
  `to`, and items' link, image, and rich text fields and Markdown bodies; values with `{placeholders}` and addresses
  `linkTarget()` leaves out (files, `/admin`, `/calendars/`, `/pagefind/`) aren't checked. The default theme colors, and
  the starters', must pass the contrast check; a test checks this.
- **When publishing:** `useAdmin().publish()` runs `checkPublish()` (`site-checks.ts`), which loads the site as the
  changes would leave it and compares it with the site as loaded (`publishProblems()`): errors the publish brings stop
  it, a file the changes leave unreadable as content too (`unreadable`, from the loader's `ContentError`, unless the
  site as it is now can't read the same file either), since neither builds nor the admin panel could open the site with
  it, and warnings it brings to the files it changes (rendered problems compared with the same pages rendered as they
  were) are listed, so a warning published anyway isn't asked about again. `ChecksDialog` lists them, in the string
  table's words (`describeProblem()`), and offers **Publish anyway** for warnings only. Going back returns `reason:
  "checks"`, which screens show nothing for. Publishes that can't break a link and that the editor didn't write
  (uploads, the Domain screen's address, update settings, stock photos) pass `{ checks: false }`. The Theme tab shows
  `contrastProblems()` as colors are chosen.
- **Moves update links:** moving a page (`movePageChanges()`), renaming an item (`moveEntryChanges()`) and changing a
  collection's address pattern (the admin panel's `collectionSettingsChanges()` given the site) point every link to the
  old addresses at the new ones in the same save, so moves are never stopped by the checks. `relinkSite()`
  (`content/links.ts`) rewrites links with the same traversal the checks find them with (`mapSiteLinks()`), keeping each
  link's `?…` and `#…` and moving addresses under a moved one with it unless they're pages of their own;
  `relinkedChanges()` writes the files it changed. Markdown bodies' links are changed outside code.
- **On rendered pages:** `renderedProblems()` (`content/rendered-checks.ts`) reads a page's HTML as text, so it runs
  anywhere, and finds images without alt text (`no-alt`; an empty `alt` counts, unless the image or what's around it is
  `aria-hidden` or `role="presentation"`), headings that skip a level (`skipped-heading`, within each of `gf-header`,
  `gf-main`, and `gf-footer`; the page's own content may start at level 1 or 2), and links with no text or English text
  like "Click here" (`empty-link`, `vague-link`), each put down to the header, the footer, or the page's file. The admin
  panel renders the pages a publish changes (`pagesToRender()` in `site-code.ts`, at most `MAX_RENDERED`: a collection's
  design on its first item's page, a synced block on the first page showing it, the header and footer on the home page)
  in the frame that runs the site's code (`SiteCodeService.renderedProblems()`, `preparePage()` and `PageBody` into a
  detached element), so these are warnings.
- **In builds:** `goodfellow build` returns them in `BuildResult.problems` and prints them (`reportSiteProblems()`, with
  `formatSiteProblem()` and GitHub Actions annotations); they fail the build only with `--strict`, so nightly updates
  never fail on content. It also checks every built page with `checkBuiltPages()` from
  `@goodfellow-cms/core/accessibility` (`node-accessibility.ts`, an entry of its own so nothing else loads axe-core):
  `renderedProblems()` and axe-core in happy-dom (which every site already has through Puck), leaving out the rules the
  site checks cover and the ones that need layout (`LEFT_OUT`), with axe's rules explained in `PLAIN_WORDS` (add the
  ones sites break); where a page breaks any and has responsive display classes (`max-sm:hidden`, `hidden lg:flex`, as
  the Style setting's Hide on writes), it checks those rules again at a width on each side of every breakpoint they use,
  without what each hides (`screenWidths()`, `hiddenAt()`), and keeps what those find, so blocks shown only on phones
  and their stand-ins on computers aren't counted as two of the same. The header's and footer's problems are listed
  once. `goodfellow-next finish` checks exported pages the same way (`exportedPages()`, `checkPages()` in
  `@goodfellow-cms/next/export`), before writing redirects' pages; Next.js builds don't run the content checks yet. A
  build keeps what the live site's last build found on pages whose HTML is the same (`checkBuiltPagesKept()`:
  `goodfellow-checks.json`, `CHECKS_RECORD_PATH`, which each build writes beside its pages, and `goodfellow-next finish
  --server` into `public/`, read from the Site address with `readChecksRecord()`, by `checkedHash()`, the HTML without
  its scripts and `<link>`s, whose files' names change from build to build), where the same checks made it (`checker()`:
  Goodfellow's release, axe-core's code, and the module's own), so a publish that changes one page checks one; the
  record names no page or file, nor holds members-only pages (`BuiltPage.membersOnly`), and `GOODFELLOW_CHECK_ALL`
  (`CHECK_ALL_VARIABLE`, which CI sets for every job) checks every page. The pages left to check are checked on worker
  threads (`checkThreads()`: one for every `PAGES_PER_THREAD`, one per processor, at most `MAX_THREADS`, none for fewer
  than two), each taking the next page as it finishes one, from `node-accessibility-worker.ts` beside the module in
  core's build, which imports the module rather than a copy so `checker()` still names the code; where that script isn't
  there (core's own tests, or the module bundled elsewhere) they're checked in the main thread, and
  `packages/cli/src/checks.test.ts` checks both find the same. Never say a site is accessible because nothing was found:
  automated checks find only some problems.

## Media

- **Files** live in `public/media/` and content refers to them as `/media/name.jpg`. Uploads are binary `FileChange`s
  (`{ path, bytes }`), and every `ContentStore` implements `readBytes()`.
- **Media fields:** a prop that holds a media address uses `mediaField()` from `@goodfellow-cms/react`, which marks it
  with `metadata: { media: "image" | "video" | "audio" | "file" }`. The admin panel adds the media library's chooser to
  those fields in Puck; its own forms use `MediaField`.
- **Uploads** go through `prepareUpload()`, which refuses file types that could run code, shrinks large photos, re-saves
  JPEGs to drop hidden details such as location (even when that's a little larger) wherever the browser can draw them
  (`createImageBitmap()` and a canvas; a JPEG it can't draw goes up as it is), takes Exif, text, and XMP out of PNGs and
  WebPs without re-saving them (`withoutImageDetails()` in core's `image-size.ts`, which `importWordPress()` uses too,
  so animations keep moving), and keeps only SVG's own drawing elements and safe attributes in SVGs (`cleanSvg()`, an
  allowlist by namespace and name, since a denylist missed prefixed scripts, entity-spelled `javascript:` and animated
  links), and what an SVG loads as it draws (images, `use`, CSS's `url()` and `@import`) only from the file itself or
  the site, so opening one tells no other site. Keep the allowed types in core's `content/media-files.ts`
  (`mediaKind()`, which the admin panel's `media.ts` re-exports) to ones that can't run code on the site's address.
  `useAdmin().publish()` passes every change through `safeMediaChanges()` (`upload.ts`), which refuses files in
  `public/media/` that aren't one of them by the name they're saved under and cleans every SVG again, so a replaced file
  or a plugin's publish can't skip the checks; a replacement must be the same kind as the file it replaces.
- **Videos:** the Video block (`video.tsx` in `@goodfellow-cms/blocks`) plays uploads with `<video>` and players in
  `<iframe>`s, with no player library, so pages need no JavaScript and no player's script runs in the editor's own page.
  `youtubeVideo()` and `vimeoVideo()` in `@goodfellow-cms/core` (`video.ts`) read every address those sites give, embed
  codes included, and `youtubePlayerUrl()` (privacy-enhanced, `youtube-nocookie.com`) and `vimeoPlayerUrl()` (`dnt=1`)
  write their players'; both are allowlisted, so they aren't sandboxed. Other sites' players are sandboxed, and
  `embedPlayerUrl()` accepts only `https://` addresses on another site: never the site's own address, this computer, or,
  in the editor, the admin panel's own address, since a player there would have the editor's access. Media fields can
  hold videos (`mediaField(label, "video")`), whose chooser offers only videos. Uploads stay in the repository's history
  for good, so `MAX_UPLOAD_BYTES` stays at 25 MB. On a site Cloudflare Pages or Workers builds, the media library says
  Cloudflare's terms ask free plans to serve video through its paid services, once it has a video, and suggests YouTube
  or Vimeo.
- **Social posts:** the Social post block (`Embed`, `embed.tsx` in `@goodfellow-cms/blocks`, sharing `embed-data.ts`
  with its native version) shows posts from Bluesky, Mastodon, Instagram, X, Spotify, and SoundCloud. `embeddedPost()`
  in core (`embeds.ts`) reads a post's address or its site's embed code into the site's own embed page, with no request
  to any site, and refuses short links, which only their site can follow, and addresses on the site's own or this
  computer, as `embedPlayerUrl()` does; the frame is sandboxed as other sites' players are, through `ConsentFrame`, as
  tall as `EmbeddedPost.height` unless the editor says otherwise, since frames can't size themselves without a script on
  the page. Bluesky's embed needs its author's DID, so a post by handle is looked up (`blueskyDid()`, Bluesky's public
  API) in `resolveData` only where pages are built, never in the editor, which links it where Bluesky can't be reached.
- **Documents:** the Document viewer (`Document` in `media.tsx`, sharing `media-data.ts` with its native version) frames
  only PDFs (`documentAddress()`), since the site's own pages of any other kind would run in the frame, and only the
  media library's (`isFramedDocument()`: `/media/`, or under `useSite().mediaStorage`, the storage's public address,
  which `preparePage()` and `prepareLayout()` give), since browsers won't show a PDF in a sandboxed frame and another
  site could answer for a `.pdf` with a page, so other sites' are only linked; the editor shows a box in its place,
  since its frame can't open the site's files. Apps open the PDF in the phone's viewer.
- **Giving and sharing:** the Donate button and Share buttons (`share.tsx`, sharing `share-data.ts` with their native
  versions) are links only, so pages load nothing from the services. `givingPage()` takes only `https://` addresses,
  naming the services people know, and `shareLink()` writes each site's share address for the page's full address
  (`pageAddress()`, from the Site address, without which Share buttons show nothing).
- **Kept by a plugin:** where `content/media-storage.json` says a plugin keeps media (see Plugins' Media storage),
  uploads go to it through its frame, larger ones too, up to its `mediaStorage.maxBytes`, prepared with
  `prepareStoredUpload()`, which refuses a file that starts as a page does, as `safeMediaChanges()` does the site's own,
  and never into `public/media/`.
- **Smaller copies:** builds write copies of the media library's JPEG, PNG, and WebP photos at each of `IMAGE_WIDTHS`
  narrower than them (by `imageSize()`, which swaps a JPEG's width and height where Exif says it's turned,
  `exifOrientation()`), into `media-sizes/<width>/`, as WebP named after the photo with `.webp` after it
  (`MEDIA_SIZES_DIR`, `imageVariantPath()`), with `writeImageSizes()` in `@goodfellow-cms/core/node`, given sharp's
  resizer (`sharpImageResizer()`, which writes WebP, shared by both builds' `sharpResizer()`), copying the photo as it
  is where sharp can't load or read it (browsers read an image by its bytes, not its name), so every address a page
  lists is there (`buildNotes()` says which). `SiteImage`, and the Item field block for Markdown's pictures
  (`withSizedPictures()`), list them in `srcset` (`imageSrcSet()`) only where the site's context has `imageWidths`,
  which only builds that write them set: `goodfellow build`, and Next.js static exports whose images aren't optimized,
  where `withGoodfellow()` sets `IMAGE_SIZES_ENV` and leaves `IMAGE_SIZES_MARK` in `.next/` for `goodfellow-next finish`
  (`writeImageFiles()`). `SiteImage` then renders a plain `<img>` in both renderers, since `next/image` drops `srcset`
  when unoptimized and pages' HTML must stay the same. Dev servers, the editor, and full-stack sites never list them.
  Builds keep the copies they make in a cache (`ImageSizesCache`), each by a hash of the photo's bytes, its width, and
  the resizer's `key` (sharp's and libvips' releases and the settings), and copy from there what an earlier build made,
  never caching a photo copied as it is, and taking out copies the build didn't use, and ones a stopped build left half
  written, that are older than it: `node_modules/.cache/goodfellow/images/` for `goodfellow build`,
  `.next/cache/goodfellow/images/` for Next.js, or in a folder of each site's own, named by a hash of where it is, under
  `GOODFELLOW_CACHE_DIR` (`CACHE_DIR_VARIABLE` in core's `build-cache.ts`, `buildCacheDir()`), so sites sharing it never
  take out each other's copies. The starters' GitHub Pages builds restore and save the folder with `actions/cache` after
  `npm ci` (`githubBuildCacheStep()`, `.next/cache` whole for Next.js, saved only by their own runs on the main branch),
  and their GitLab Pages job sets `GOODFELLOW_CACHE_DIR` to `GITLAB_BUILD_CACHE` in a cache of its own
  (`prefix: pages`), since GitLab restores it before `npm ci` empties `node_modules` and every job sharing a key
  replaces it; content repositories' setups do the same.
- **Descriptions:** `content/media.json`'s `descriptions` (`mediaDescriptionSchema`: `text` in the main language,
  `translations` by code, at most `MAX_DESCRIPTION_LENGTH`) say what images show, written on the Media screen
  (`DescribeMediaDialog` in `media-library.tsx`). `preparePage()` and `prepareLayout()` give `useSite().descriptions`
  those of the images the page uses, in its language (`pageDescriptions()`, `describedIn()`), and the editor's frame all
  of them; `SiteImage` uses one where a block's `alt` is empty and the image isn't `aria-hidden` or
  `role="presentation"`, so blocks keep `alt=""` with `aria-hidden` for images only there to look nice. The content
  API's `site.json` carries them (`ApiSiteFile.descriptions`), which `NativeImage` reads through
  `useNativeSite().describe()` unless it's `decorative`. `withStoredMedia()` maps their addresses as it does credits'.
- **Focal points and tags:** `content/media.json`'s `focus` (`mediaFocusSchema`, percent from the left and top) and
  `tags` (`cleanTags()`: trimmed, once whatever their case, at most `MAX_TAGS` of `MAX_TAG_LENGTH`), loaded as
  `SiteContent.focus` and `mediaTags`; read all of the file with `mediaDetailsOf()` before writing it with
  `mediaFileChange()`, so a change to one part keeps the rest. `preparePage()` and `prepareLayout()` give
  `useSite().focus` the positions of the images a page uses (`pageFocus()`, `focusPosition()`), which `SiteImage` puts
  in `object-position` unless the block sets its own, as Section does where its own Keep in view isn't left in the
  middle (one that keeps a CSS background puts it in `background-position`); the content API's `site.json` carries them
  too, which apps don't use yet. Replacing a file keeps its tags (`withoutMediaDetails()`'s `keepTags`).
- **The Details dialog** (`MediaDetailsDialog` in `media-details.tsx`) publishes a file's focal point (`FocusPicker`, a
  button whose clicks and arrow keys place it), description and tags at once; `TagFilesDialog` tags several files, and
  `TagFilter` narrows the Media screen and the picker by tag, which the search (`matchesMedia()`) reads too, with
  descriptions.
- **Crop and turn:** `CropDialog` crops and turns JPEG, PNG, and WebP photos in the site's own files (`canCrop()`), read
  with `readBytes()` so the canvas may read them back, and saves them through the usual upload (`useUploadMedia()`) as a
  new image (`croppedName()`) or in place of the original. Its arithmetic is `crop.ts` (`fittedBox()`, `movedBox()`,
  `resizedBox()`, `cropPixels()`), with no DOM.
- **Deleting several:** the Media screen's **Select** chooses files to delete together, in one publish, through
  the same `DeleteMediaDialog` as one file.
- **Previews** never use `/media/` addresses as they are: `showMediaInPreview()` adds the site's base path, shows new
  uploads from memory, and reads files the live site doesn't have yet from the repository, in render frames, the
  editor's and editor plugins' frames alike.
