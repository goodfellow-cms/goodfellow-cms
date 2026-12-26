# @goodfellow-cms/github

## 0.18.2

### Patch Changes

- Updated dependencies [c728e72]
- Updated dependencies [d280280]
- Updated dependencies [1234490]
  - @goodfellow-cms/core@0.18.2

## 0.18.1

### Patch Changes

- ae2d60a: Claude can publish a draft in which it moved a page to an address the site already had, such as a new About page in place of the old one. Moving a page without a redirect from its old address also takes away a redirect from its new one.
  
  On GitHub, a site whose own workflow uploads it to another host shows as up to date once the workflow has run, and the admin panel stops asking about a rebuild that hasn't finished after 20 minutes.
  
  The token broker asks its questions one at a time.
- de65697: On GitHub Pages, publishing again while the last publish is still being built no longer waits for it: the newer build, which includes both, takes its place. This comes with new sites' setup files. For an existing site, a developer can copy the starter's `.github/workflows/deploy.yml`.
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

- b1b6f43: Fix findings from a security review of the admin panel. With a token broker, the owner token is asked for in the broker's dialog, the AI panel takes no keys where the editor signed in at the broker, and says a service of one's own can't be used there, and a sign-in or AI keys kept at the admin panel's address from before are forgotten even where the host can't be reached, through a new `GitHost.forget()`, and in the owner's browser as soon as they publish the broker's address. Signing out forgets drafts kept in the browser, after any save under way, and keeps nothing saved later, in any tab, saying so rather than reporting a save, even where the browser's local storage is full, and says so where the browser can neither remove them nor mark them for removal and tell its other tabs. A sign-in kept from before the broker is forgotten after ten seconds where the host doesn't answer, and the host keeps nothing a restore already under way saves after that. Plugins' server requests don't follow redirects, and frames connect only while they show the admin panel's own page, which sends back a key its address carries, plugins' only once. The registry's and broker's files are refused where the admin panel was built without their digests. Imports and media moved back from storage are downloaded without the site's cookies, and imports refuse the site's own address. SVGs shown from memory are cleaned first. English's words about signing in, tokens, and the like stay Goodfellow's, language packs can't be for English, and more of the admin panel's security prompts show their English beside a translation. Site imports say when the admin panel's words, a comments service, or a form service come in, and refuse archives larger than an export could be, counting what a stored file says it holds and what it really copies. A plugin's code review that fails, or couldn't fetch a package's code, says so and doesn't allow installing, uploads to media storage refuse files that start as a page does, and owners-only settings are locked in lists, groups, and settings a block resolves. A block drawn for an editor plugin (`session.draw()`) has only the places for slots drawing made, not ones its own markup made, and none of what would style or run in the plugin's page, which a Custom HTML block used as written could hold.
- 6ae3cee: Fix findings from a security review of full-stack sites' API, the token broker, and the GitHub, GitLab, and Bitbucket backends. Full-stack sites' API refuses two changes to one file in one write, and reviews of changes made from an older version of the site. The broker refuses paths that aren't plain. Backends refuse `.` and `..` wherever a value goes into the host's addresses, send sign-ins only to `https://` host addresses, and refuse writes to paths that aren't plain. GitHub's sign-in revokes tokens a renewal brings after signing out, its publishing app's token is never given out again once GitHub refuses it, and its setup takes only `https://` links. GitLab's backend publishes against the branch's newest commit, lists every open review, never counts "No one" as editors being able to publish, ends its OAuth sign-in at GitLab on sign-out, keeping nothing a renewal brings afterwards, passes tasks' input in base64 so GitLab can't read variables in it, and turns updates on only where the pipeline has an update job, keeping wildcard protections' levels, read from every page of the project's protections. GitLab Pages domains given with capitals are still taken. Bitbucket's sign-in needs write access, and its changed files are listed in full or not at all. Redirect sign-ins always take the code or token out of the address, even where what the tab kept can't be read.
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

### Minor Changes

- cba9d2f: Cloudflare Workers is a host of its own beside Cloudflare Pages: `npm create goodfellow -- --host cloudflare-workers`, and the setup page, give a site `wrangler.jsonc`, which has Cloudflare serve the files the build writes, Wrangler to deploy them with, and the same nightly update and rebuild as Cloudflare Pages, through the Worker's deploy hook. The admin panel tells a Workers site from a Pages one, for its domain steps, the admin address check, and the note on videos. The steps for Cloudflare Pages now say how to reach Pages from Cloudflare's Create application page, and to turn on its build cache. `fakeGitHub()`'s `cloudflare.workers` simulates Workers Builds' check run, which comes only once a build is done.
- e9d4a9a: The admin panel now says when someone else publishes while it's open. It checks about once a minute while its tab is shown, and as soon as you come back to it. If they changed what you're editing, the editor offers **Load their version**, keeping your own changes to put back afterwards, or **Keep editing**. Other screens show a bar with **Show their changes**. Backends have a new `latestRevision()`, which gives the live branch's newest commit without moving the revision reads see.

### Patch Changes

- 203af32: The starters' GitHub Pages workflows check `package-lock.json` in the build job itself, before any of the site's code runs, so a publish that doesn't change the site's packages no longer waits for a job of its own before the build. Where the lockfile is out of date, the build stops there, and the `lockfile` and `publish-lockfile` jobs write and publish it, then `build-lockfile` builds the site with it, as before. The update job checks the lockfile itself and waits for the next night while it's out of date, which the Updates screen reads as no update having run. Existing sites keep their workflows until a developer copies the starter's.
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

- 638710d: Security and correctness fixes:
  
  - With an admin address, a build now stops at any file that starts with `<` under a name a host may type by its content. Before, only a `<` followed by an ASCII letter, `!`, `?`, or `/` counted, so an XML file whose root element's name starts with `_` or a letter outside ASCII got past the check. Uploads, imports, and the token broker's question check files the same way.
  - A theme's install screen now lists an address such as `https:tracker.example/pixel`. Without its slashes, an address like that stays on the site for visitors at `https://`, but goes to another site for visitors at `http://`.
  - The token broker asks about the domain a call actually changes. It refuses a domain name that isn't spelled as one. On GitHub Pages, which secures or removes the site's own domain whatever name it's given, it refuses any name but the site's own. When securing a domain makes it the one visitors are sent to, the question says so. The GitHub backend itself secures or removes a domain only while it's still the site's domain on GitHub Pages, so an answer given for one domain can't change another.
  - Comment moderation reaches only the repository the site's settings name for comments. The GitHub backend's `comments` hides, shows, deletes, locks, and unlocks only comments and pages its `threads()` listed. Through the token broker, `threads()` lists the repository the site's settings name, whatever the admin panel asked for. `comments.find()` turns Discussions on only when asked to with `turnOn: true`. The Comments screen asks for it, and the token broker asks before allowing it.
  - The token broker's Publish and Allow buttons work only a second after a question appears, and again after the window comes back into focus, so a click timed by the admin panel's frame can't answer a question.
  - AI answers through the token broker now arrive as they're written, so the assistant shows its progress. If sending the request fails, or the answer breaks off, the admin panel is told instead of waiting, and a whole answer with no body, such as a 204, arrives too. Stopping a request stops the broker's request too. Older admin panels and brokers still work with newer ones.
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

### Minor Changes

- 3c311f4: Full-stack sites made on the setup page now publish with a GitHub App of their own, which the page makes and installs on the content repository alone, so nobody makes or renews a token by hand. `@goodfellow-cms/github/app` makes the app's manifest and turns GitHub's answer into its key (`publishingAppManifest()`, `convertAppManifest()`), and gives the site's server hour-long tokens for the content repository only (`publishingAppToken()`), each made once the installation is checked: not on all repositories, on no others, and with no permissions besides Contents (`publishingToken()`, `checkPublishingApp()`, `PublishingAppError`).
  
  The setup page saves the app's key and the Cloudflare token you paste as the code repository's secrets and starts Set up Cloudflare itself, through `SetupAccount`'s new `saveSecrets()`, `startWorkflow()`, and `readFile()`, and links to the site's `/setup/` page with the setup code in the address's fragment, which the page takes out at once.
  
  The company example, which `--server cloudflare` starts from, publishes with the app's `GOODFELLOW_APP_ID` and `GOODFELLOW_APP_KEY`, or else `GOODFELLOW_GIT_TOKEN`. Its Deploy workflow runs each night, so new photos reach the site, puts only the main branch's newest commit online, and gives the Worker the site's domain where its zone is on the Cloudflare account. Set up Cloudflare finds the account the token is for and writes its id into `wrangler.jsonc`. The content repository no longer has a workflow or a token that starts the code's builds (`deploySiteWorkflow()` is gone).

### Patch Changes

- 31abc4e: Editors' ids, file paths, and revisions are checked before they go into GitHub's, GitLab's, and Bitbucket's addresses, so `..` can't reach another of the host's addresses. The token broker names the editor the site's own list gives an id, and makes reads only with plain paths at commits.
- 28469ad: A full-stack site's server asks its token for a new one where GitHub, GitLab, or Bitbucket refuses the one it has, as once it's been revoked, and tries the request again, as the admin panel's sign-in already does: `GitHost.server({ token })` and `goodfellowApi({ token })` take a function that's given `{ refresh: true }` then. A token given as text is still tried once.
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

- 64be137: The owner token link asks for the Variables permission by GitHub's name for it, `actions_variables`, so the token it makes can change when the site rebuilds overnight. The sign-in service's owners' app asks for it the same way, since GitHub refuses an app that asks for `variables`, and its setup finds the service's address on a custom domain.
- Updated dependencies [0306a3f]
- Updated dependencies [e21c530]
- Updated dependencies [2c1b773]
- Updated dependencies [4a2cffd]
- Updated dependencies [3e63b37]
- Updated dependencies [67863e4]
- Updated dependencies [d1d54cc]
  - @goodfellow-cms/core@0.12.0

## 0.11.0

### Patch Changes

- c4ecba5: On GitLab, the job that makes the nightly update or writes a plugin's lockfile, which runs the code of every package the site installs, no longer publishes. The starters' `.gitlab-ci.yml` makes them in a `prepare` job, which only commits, and a `publish` job that runs none of the site's code checks they change only what an update or a lockfile does and publishes them with a deploy key of its own, whose private half only that job gets. Turning on updates on the Updates screen adds the key, lets it publish to the main branch, and turns off job token pushes; the setup page does the same for a code project it creates. A developer copies the starter's `.gitlab-ci.yml` to an older site, after which an owner turns updates on again.
  
  On Bitbucket, the pipeline steps that run the site's code (the lockfile, the nightly update, and plugins' tasks) now ask only to read the repository, so their token can't publish, and a step after each, which runs none of the site's code, checks what they committed and publishes it, as on GitHub. Where the main branch has branch restrictions, add main under its Pipelines write access. A developer copies the newer `bitbucket-pipelines.yml` to an older site.
- f6fcc1a: Goodfellow's documentation is now at https://goodfellowcms.com, and the links the packages give, in their READMEs, the admin panel's help links, and the Claude Desktop extension, go there. The old address, https://goodfellow-cms.github.io/goodfellow-cms/, sends people to the same page at the new one.
- d813bd5: The backends', the command line's, the Claude connector's, create-goodfellow's, and the token broker's English use the Oxford comma in lists ("GitHub, GitLab, or Bitbucket").
- 6210740: Fix small problems found in review:
  
  - The checks of built pages read a character reference past Unicode's last (`&#x110000;`) as browsers do, rather than stopping.
  - Moving a page leaves links to the pages a block adds under a page that stays (`/news/events/page/2` when `/news` moves) where they are.
  - The content API's manifest leaves out redirects the checks refuse, as builds do.
  - Plugins can't ask for Netlify's variables (`NETLIFY_*`) as secrets.
  - On GitHub, starting a draft from a revision GitHub doesn't have says so, rather than that a draft by that name exists, and a pull request from a deleted fork is no longer taken for one of the site's drafts.
- 749d66b: Security fixes from the second November review:
  
  - Markdown items show text after an inline `<kbd>`, `<code>`, `<pre>`, or `<script>` tag as text, where it could carry live HTML onto the site's pages.
  - A full-stack site's server publishes only on top of the live site as it is now, whatever revision the browser names, so a change waiting for review can't come along with an editor's own; the GitHub backend checks the same before every commit, moves the branch only from that commit in the same request, and takes only commits' ids as revisions.
  - The sign-in service finishes a sign-in only in the browser that started it, so a link to GitHub that someone else started can't send an owner's sign-in to them. New sign-in services get it; an existing one gets it with its next weekly update, or by copying create-goodfellow's `templates/sign-in/` over it.
  - `next dev`'s local backend answers nothing while other computers can reach the development server, and the Next.js starter starts it with `next dev --port 4321 -H 127.0.0.1`. On a site made by an earlier release, change the `dev` script in `package.json` to that.
  - Publishing a draft refuses one that changes files the admin panel never edits, such as the site's configuration, packages, or workflows (anything outside its content, its media, and the folders the admin panel installs blocks and plugins into), which only reach a draft when someone saves them there on the site's host, and publishes exactly the changes the admin panel's **Publish all** and Claude's `publish` checked, media included.
  - A token broker makes each change again before checking it, so the change it checks is the one it publishes, and checks the changes a draft is asked to publish, and theme and plugin records written as bytes.
- 2627f6d: Signing in with a sign-in service now brings the one-time grant back after the address's `#`, so it never reaches the site's host or its logs. Sign-in services from before still work: their grant comes back in the query, as before.
- db80e2f: The Updates screen counts an update job that only commits as set up only where a later job publishes what it commits, and Bitbucket's last update reads as failed where the step publishing it failed. GitLab's starter Pages job writes the lockfile only where it builds, letting editors publish keeps the publishing key's access to the main branch on older GitLab, and the Updates screen asks to turn updates on again where the main branch's protection no longer names the key.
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

- 181d734: Netlify as a host, for sites on GitHub and GitLab: `create-goodfellow --host netlify` and the setup page write `netlify.toml` (which never builds drafts or plugins' tasks) and the nightly update and scheduled changes, which ask Netlify to rebuild through its build hook (`NETLIFY_BUILD_HOOK`). Builds on Netlify write header rules suited to it (`netlifySiteHeaders()`), an admin address works there with the guards alone, as on GitLab Pages, the Domain screen explains Netlify's domains, and the admin panel follows Netlify's deploys on GitHub.

### Patch Changes

- d0a47cb: Packages' npm descriptions, and the Claude Desktop extension's name, say Goodfellow CMS, the official name, so they're easier to find.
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

### Minor Changes

- d21884a: On sites kept on GitHub, Site Settings has a Comments screen that sets up comments: it makes a public repository of their own beside the site's, with Discussions turned on, or connects one you already have, and publishes where they're kept as `content/site.json`'s `comments`, which the Comments block now shows without Giscus's code. The same screen lists visitors' comments page by page, and hides, shows and deletes them and closes pages to new ones. Where the sign-in can't reach that repository, as with the sign-in service, it asks for a GitHub token of the owner's own, kept only in the tab. GitHub backends offer this as `comments` (`SiteComments`), and the token broker asks before making the repository or deleting a comment.

### Patch Changes

- 4010248: Backends list every draft and review, past the first hundred, on GitHub and GitLab. The Bitbucket backend sends its sign-in only to Bitbucket's API, even when an answer names another address. It also reads what others published when its own commit is too far down the branch to find, rather than showing old text. And it refuses a `repo` that isn't `workspace/repository`, as the GitHub backend does.
- 4e12d00: Publishing refuses, rather than retries on top, when GitHub or GitLab can't list every file someone else changed meanwhile, so a large change such as a WordPress import is never written over. `goodfellow preview` answers only this computer unless given `--network`. AI services' addresses must be `https://`, unless the service runs on this computer, and the assistant is told the site's own text is content, not instructions. Registry addresses are compared as they'd be fetched, so `..` can't leave a trusted registry. New sites ignore every `.env` file but `.env.example`.
- 86ad949: Security fixes from a review:
  
  - The token broker refuses calls it doesn't list, and asks before changing domains, taking someone's access away, running a plugin's task, setting up updates or throwing away a draft. It also never publishes `bitbucket-pipelines.yml`.
  - `goodfellow task` and `goodfellow-next task` load the site's config in a process of its own that has none of the job's secrets, so the config and the packages it loads can't read them.
  - The GitHub backend lists every pending invitation and organization, not only the first 100.
  - GitLab removes a scheduled-change pipeline schedule it couldn't give its variable.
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

- 42cf54b: Owners can limit what each editor changes, on the Editors screen's Limits section: page sections with their translations, collections' items, the media library, the header and footer, the menus, and languages, kept in `content/permissions.json`. Everything else is read-only to them, and publishing changes outside their limits offers Submit for review, which asks the site's reviewers (every owner, unless the file names some) on GitHub, GitLab and Bitbucket. Owners see drafts waiting for their review in the draft bar, and publishing or throwing away a draft closes its review. The token broker and the Claude connector keep to the same limits, and full-stack sites' servers refuse writes outside them. The sign-in service's everyday app now asks for Pull requests, which submitting for review needs.

### Patch Changes

- 4f79454: The Claude connector on your computer works on several sites at once, with a token for each host, and on sites in folders on your computer through their development server. It finds a site's address on GitHub Pages or GitLab Pages when Site settings has none, and its screenshots no longer wait for pages to go quiet for good, run without the GPU, are tried again when the browser closes, and say what the browser said. Backends wait and try again when a host limits requests (`withRateLimits()`, `RateLimitError`), and the GitLab backend no longer lists the whole site again after each of its own saves.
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

- f591bc0: Plugins can keep a site's media in a storage service in place of `public/media/`, as S3 storage (`goodfellow-plugin-s3`, in a repository of its own) does. A plugin with `mediaStorage` takes the Media screen's uploads, larger ones too, and `content/media-storage.json` lists the files it keeps by their `/media/` addresses, which builds, `goodfellow dev` and Next.js show from the storage's public address, so pages don't change. The Media screen moves the site's own files there and back.
  
  Plugins can also run tasks in the site's CI, with secrets the admin panel never holds: an admin module calls `api.task(id, input)`, and the starters' new `.github/workflows/plugin-task.yml`, or the `plugin-task` job in `.gitlab-ci.yml`, runs `goodfellow task` (`goodfellow-next task`) with only the secrets the plugin declared, sealing the answer to a key only that admin panel holds. It takes about a minute. `goodfellow dev` and `next dev` run tasks on the computer, and full-stack sites pass them through their server. Sites made earlier copy the starter's `plugin-task.yml`, or the `plugin-task` job and the `pages` job's new rule, to run tasks.
  
  Plugins' screens fill the screen as the admin panel's own do, drawing their own heading in a frame as tall as what they draw. `api.secretsHelp()` tells a plugin how the site's owner adds its secrets for this site, in steps for GitHub, GitLab, the development servers' `.env.local` or a full-stack site's server, and a site's config can give a plugin `options`.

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

- 043358b: Add a token broker from the admin panel: Site Settings' Security tab makes the broker's repository from Goodfellow's released page, with a token that can create repositories, and puts it online with GitHub Pages (at a domain of its own) or GitLab Pages (at the project's unique domain), or leaves it ready for Cloudflare Pages or Vercel. `goodfellow broker add`, `use` and `remove` do the same from a computer. `create-goodfellow` (`--admin`, `--broker`, `--broker-domain`) and the setup page offer an admin address or a sign-in page of its own for new sites. The docs have a new Security page.
- 938e468: An address of its own for the admin panel, such as `admin.example.org`, so the site's pages can't reach what it keeps. Site Settings' Domain screen sets it on GitLab Pages, Cloudflare Pages and Vercel, writing the config's new `admin` line: `goodfellow build` and `goodfellow-next finish` then start every page with a script that sends it to the Site address when it's opened at the admin address, fail if a page can't start with it, and write Cloudflare Pages' header rules, while the starters' `vercel.ts` and `withGoodfellow()` give Vercel's. Once the admin panel has checked the address from there, it opens only there and refuses to be shown in a frame. The sign-in worker gives tokens to the admin address too. The Blocks screen offers blocks from the config's `registries`, and shadcn/ui's own, only at a checked admin address and in `goodfellow dev` and `next dev`. GitLab's backend can publish files outside the editable folders, such as the config.
- e819602: Cloudflare Pages as a host. `create-goodfellow --host cloudflare-pages` and the setup page give a site a nightly update and rebuild, and the checks for scheduled changes, on GitHub Actions or GitLab CI, which ask Cloudflare to rebuild through the project's deploy hook (`CLOUDFLARE_DEPLOY_HOOK`). The admin panel shows when Cloudflare has built the site, from its check runs and commit statuses, and GitHub token links ask for Commit statuses. `goodfellow build` and `goodfellow-next finish` write `_redirects`, so Cloudflare sends the site's redirects itself. The Domain screen explains connecting a domain in Cloudflare, and the media library notes Cloudflare's terms for videos.
- e62801d: Drafts in the admin panel. The editors' **Add to draft**, beside **Publish**, keeps a change on a draft branch instead of publishing it, and while a draft is open every Publish adds to it. A bar on every screen shows the draft, with **Publish all**, which runs the site checks over everything in it and publishes it in one change with one rebuild, **Submit for review**, **Throw away** and **Back to the live site**. Drafts stay when the tab closes, other editors see them, and ones started from Claude can be finished there. Full-stack sites, demos and the development servers keep the draft in the browser instead (`keptDrafts()`). Drafts can be listed (`SiteDrafts.list()`), list the files they changed (`Draft.paths()`), and start at a given revision (`create(name, { from })`). The starters' `vercel.ts` turns off Vercel's previews of draft branches; existing sites on Vercel can add its `git: { deploymentEnabled: { "goodfellow-draft-*": false } }` line, and sites on Cloudflare Pages can set preview branches to None.
- 9b96dd3: The editor's sandbox. The admin panel's page, which signs in and publishes, no longer loads the site's config or any block's code: Puck, the config and every block run in frames sandboxed without `allow-same-origin`, which talk to the page through one message port, so blocks can't reach editors' tokens or AI keys. The page draws the editor's header, Undo and Redo, preview widths, Publish and the AI panel outside the frame; the Settings, Version history and Site history previews, the pages rendered to check a publish and the preview page for screenshots are frames too. The site's CSS is kept to the editor's canvas, with its width media queries as container queries, so the phone and tablet buttons show the site at those widths. The frames' Content Security Policy lets them fetch nothing and run only the site's own scripts, which first remove WebRTC.
  
  `Admin` takes `site` (`adminSite()` from `@goodfellow-cms/react`) and `frames` in place of `config`; `GitHost.source` lets the admin panel make the site's git host again. `goodfellow build` writes the frames' page at `admin/editor/`. Next.js sites get `app/admin/editor/page.tsx` (`GoodfellowEditor` from `@goodfellow-cms/next/editor`), their `app/admin/page.tsx` becomes a server component passing `site.admin()` to `GoodfellowAdmin`, and `goodfellow-next finish` writes the editor page's policy. An `app/admin/page.tsx` that still passes `config` loads every block's code itself, so the admin panel only says how to update it there and never signs in; `goodfellow-next update` replaces it with the starter's, and adds the editor page, wherever nobody has changed it, on its first run after this release. Every frame is sandboxed with `allow-scripts` alone, in `goodfellow dev` and `next dev` too: they bundle the frames as builds do, rebuild them as the site's code changes and reload the frames, leaving the admin panel's page as it is. `@goodfellow-cms/next` depends on Rolldown for that, loaded only in `next dev`.
- 564d1dc: Sites rebuild overnight only when visitors would see something new. Every build writes `goodfellow-build.json` with what it was built from and when what it shows by today's date next changes, and the starters' setups run `goodfellow nightly` (or `goodfellow-next nightly`) first each night, building only when there are fixes to install, something dated has changed, or the live site isn't the newest build. On GitLab Pages, a night with nothing new publishes the live site's files again. The Updates screen lets owners choose to rebuild overnight only when something changed, every night or never, and has Rebuild now. On GitHub the choice is the `GOODFELLOW_NIGHTLY` repository variable, which the sign-in service's owners' app now asks for the Variables permission to set.
- 8ac5d0e: Restore the whole site as it was at an earlier publish, from Site Settings → Site history: every publish that changed the site's pages, items, settings or media, how the site looked after each, with its pictures, what has changed since, and restoring everything in `content/` and `public/media/` in one publish. Backends gain `filesAt(revision)`, which reads the site's files as they were, and `history()` lists a folder's publishes as well as a file's.
- 200f868: Safer builds on GitHub: every job in the starters' workflows, and in the ones new sites get, has only the permissions it needs. The jobs that run the site's code can only read the repository and keep no credentials in it, and the nightly update builds the site before a separate job, which runs none of its code, publishes it (`goodfellow update --commit`). Sites' `.npmrc` turns off packages' install scripts. The admin panel's page has a Content Security Policy that keeps its frames on the editor's pages. Existing sites can copy the starter's `.github/workflows/` and `.npmrc` to get the same.
- 74bb2ad: Scheduled publishing: pages and collection items can be shown from a time and hidden after one (`showFrom` and `hideAfter` in their files, in the site's time zone), which builds, `goodfellow dev` and Next.js apply, leaving menus' links to them out until they're shown. The admin panel schedules pages from the Pages screen and items in their editor, lists what's coming up, and warns that scheduled content can be read early on a public repository. On GitLab it adds a pipeline schedule at each time, so changes go live then; the starters' new `.github/workflows/scheduled.yml` checks each hour with the new `goodfellow due` command and builds the site only when something has come due. Letting editors publish on GitLab now lets Developers merge too, which adding those schedules needs.

### Patch Changes

- 93c5b2c: Goodfellow needs Node.js 22.23.4, 24.22.1 or 26.12.1 or later. Earlier versions decompress Brotli unsafely (CVE-2026-111497, "Node2Shell"). Builds read other sites, such as Calendar blocks' feeds, so a feed's server could run code on the computer building the site. New sites' GitHub workflows (`deploy.yml`, `scheduled.yml`) set up Node with `check-latest: true`, so they always get the newest Node 22 instead of an older copy on GitHub's runner. To do the same on an existing site, add `check-latest: true` under `node-version: 22` in each `actions/setup-node` step of its `.github/workflows/` files. GitLab's `node:22` image already has the fix. On Cloudflare Pages and Vercel, check the Node.js version in the project's build settings.
- 2901de0: A publish made while a GitLab Pages site is still building now cancels that build and builds both, so publishing several pages one after another mostly costs one build: the starters' and the content repository's GitLab Pages jobs are `interruptible`. The admin panel no longer reports a build that a newer publish cancelled or replaced as failed, on GitLab or GitHub: it follows the newer build instead.
  
  Existing sites on GitLab Pages can add `interruptible: true` to the `pages` job in their `.gitlab-ci.yml` to get the same.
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

- 6328aff: Finishing content in a repository of its own (roadmap step 25).
  
  - The setup page offers it under "Where to keep the content". It creates the code's repository and the content's, and connects them: on GitHub, private repositories get read-only deploy keys, with their private halves as Actions secrets of the repository that reads them; on GitLab, each project joins the other's job token allowlist, and the code project's job token may publish updates, with a nightly pipeline schedule. `SetupAccount.createSite()` takes `more` and `link` for this, and `separateSetupLinks()` says what connects a site's repositories.
  - `github({ repo, contentOnly: true, code })` and `gitlab({ project, contentOnly: true, code })` name the code repository, which new sites' configs now do, and the Updates screen follows its update job: the site's release, running updates and the last run, for people who can see it (`SiteUpdates.code`, and `no-access` where they can't). Going back to an older release from the Updates screen also skips the release it left. On GitHub, the sign-in service gives a second token for the code repository, which can only read it and its workflow runs, or for owners, run them.
  - The GitHub setup page's token links ask for Secrets as well, for the deploy keys.
- 72607c8: A site's content can be kept in a repository of its own (roadmap step 25), so editors' sign-in, publishing and a full-stack site's server can change the content but never the code.
  
  - `github({ repo, contentOnly: true })` and `gitlab({ project, contentOnly: true })` point the admin panel at a repository that holds only `content/` and `public/media/`. Backends refuse to write anything else (`CodeChangeError`), and so does a full-stack site's API. The admin panel has no Blocks screen there, since adding a block changes the code, and its Updates screen says updates run where the code is.
  - `goodfellow content link` and `goodfellow-next content link` link `content/` and `public/media/` to the content repository in `content-repository/`, so `goodfellow dev` and `next dev` read and save its files; `content copy` copies them instead, as builds do. The dev servers and builds say what to run when the content hasn't been put in place.
  - `npm create goodfellow` asks where the content should be kept, or takes `--content your-name/your-site-content` and, on Vercel, `--build content|code`. It makes both repositories, with setup files for each: GitHub Pages and GitLab Pages build the site from the content repository, which checks out the code, while the code's repository runs the nightly update and asks for a rebuild after each change to the code; Vercel builds from either.
  - The Next.js starter's GitHub Pages and GitLab Pages setups now build with `npm run build`, so they run `goodfellow-next finish out` too, which writes the search index, calendar files and redirect pages.
- 4caf245: Full-stack Next.js sites (roadmap step 24): a Next.js app with a server of its own can be a Goodfellow site whose editors sign in with the app's own sign-in, while its server reads and publishes through GitHub or GitLab with one token that never reaches a browser.
  
  - `goodfellowApi()` from `@goodfellow-cms/next/server` is the admin panel's API, as a catch-all route. The app's `authorize(request)` says who's signed in and whether they're an `editor` or an `owner`; only owners change Site Settings, blocks, and collections' settings and templates, which the server checks on every write. Commits name the editor as their author.
  - `<GoodfellowAdmin server="/api/goodfellow" />` signs in through the app, and `withGoodfellow(config, { server: true })` builds for a server instead of static files.
  - `ai: { anthropic: process.env.ANTHROPIC_API_KEY }` sends the AI assistant's requests through the server with the site's key (`aiServer()` in `@goodfellow-cms/ai`), so editors don't need keys of their own.
  - `github()` and `gitlab()` have `server({ token })`, and core's `appApi()` (in `@goodfellow-cms/core/node`) is the API for other frameworks.
  - Calendar files and search are static on full-stack sites too: `goodfellow-next finish --server`, after `next build`, writes the calendar files into `public/calendars/` and indexes the pages Next.js rendered into `public/pagefind/`.
- e8cd390: Goodfellow doesn't run a hosted sign-in service yet, so `github()` and `githubSetup()` no longer default to one: without `signIn`, editors sign in with a token, as they always could. Sites that run their own sign-in service name its address in `github({ signIn })`, as before. `GOODFELLOW_SIGN_IN` is removed.

### Patch Changes

- Updated dependencies [6328aff]
- Updated dependencies [72607c8]
- Updated dependencies [4caf245]
  - @goodfellow-cms/core@0.4.0

## 0.3.0

### Minor Changes

- 6532990: Work on your site from Claude. Add Goodfellow's connector to Claude, sign in with GitHub or GitLab and choose your sites; Claude can then read and change pages, items, the header and footer, menus and settings in a draft, show you screenshots of them, and publish the draft or submit it for review, as a pull request or merge request. The new `@goodfellow-cms/mcp` package runs the same tools on your own computer, for Claude Code (`npx @goodfellow-cms/mcp`) and as a Claude Desktop extension, signed in with a token. A site's config can stop Claude publishing with `claude: { publish: false }`, so it only submits its changes for review. Claude sees the media library's sizes and credits, and can look at its images in screenshots. The GitHub and GitLab backends say how large files are without reading them (`fileSizes()`).
  
  For this, every build publishes `goodfellow-site.json`, describing the site's blocks and the content formats it reads, and the admin panel has a preview page (`#/preview`) that shows unpublished content for screenshots. The GitHub and GitLab backends can keep changes in drafts (`drafts`) and read many files at once (`readFiles()`), and the admin panel's change helpers are in `@goodfellow-cms/core`.
- 2264969: Sign in with GitHub, through Goodfellow's sign-in service. Editors get a token for the site's repository only, lasting an hour and renewed while they're signed in, and what they publish names them as its author. The service stores nothing about anyone's sign-in: editors' own GitHub tokens are revoked as soon as they've signed in. The first time someone signs in, the sign-in screen offers to install Goodfellow on the site, and GitHub's install page signs them in too. It works at the address in the site's settings, never on this computer; elsewhere, and when the service's daily limit is reached, editors sign in with a token as before. Owners sign in with a second app, for one tab, on the Editors, Domain and Updates screens, and the setup page signs in, and installs Goodfellow where it creates sites, through the service too. `github({ signIn })` names your own copy of the service, or `false` turns it off.

### Patch Changes

- Updated dependencies [6532990]
- Updated dependencies [ace4b9c]
- Updated dependencies [7e618c6]
- Updated dependencies [2264969]
- Updated dependencies [4d70cd8]
  - @goodfellow-cms/core@0.3.0

## 0.2.0

### Minor Changes

- f776202: Plain-language explanations of failed rebuilds: the top bar's **What went wrong?** says whether the host didn't start the build, packages couldn't be installed, Pages isn't set up, a content file has a problem (linking to its version history), or the site's code couldn't be built, with the host's details behind a toggle. `goodfellow build` prints what went wrong for the admin panel, and an annotation on GitHub Actions. The GitHub backend now reads the deploy workflow's run, so a build that fails before deploying is reported as failed rather than building; the sign-in token link asks for Actions: read. The owner token now lasts a day, the shortest GitHub allows, instead of a week.
- c8a935e: Custom domains: **Site settings → Domain** connects a domain to a site on GitHub Pages or GitLab Pages, lists the records to add at the registrar, and checks until it works (the records, the host's HTTPS certificate, and the site at its new address), then sends everyone to the secure address. Backends' new optional `pages` capability does the host's part; `checkRecords()` and `domainZone()` in core check DNS. GitHub tokens need the Pages permission to connect a domain, and the screen links to one that has it. Where editors sign in by being sent to the host and back, the screen reminds owners to allow the admin panel's new address.
- 03dc28f: Editors: **Site settings → Editors** lists who edits the site, and lets owners invite people (by username, or on GitLab by email), make them editors or owners, and remove them. Backends gain an optional `editors` capability. On GitHub, changing editors and GitHub Pages settings needs an owner token, which the new `ownerAccess` keeps in memory for the tab only; it replaces the Pages token link (`PagesDomains.tokenLink` is removed). On GitLab, owners can let editors publish to the main branch.
- 8176568: `githubSetup()` and `gitlabSetup()` create a site's repository from the browser, for the documentation site's setup page: they list the accounts and groups the person can create it in, create it on the branch `main` with every file in one first commit, and turn on GitHub Pages (or make a private project's GitLab Pages public). On GitHub they also add a rule that stops the main branch's history being rewritten or deleted, where the plan allows it. GitLab sign-in can be by redirect, with PKCE. The fakes in `@goodfellow-cms/github/testing` and `@goodfellow-cms/gitlab/testing` can create repositories too.
- d09a681: Automatic updates: `goodfellow update` (and `goodfellow-next update`) updates a site to Goodfellow's newest fixes, or a release it's given, with the Puck version that release uses, and updates blocks from Goodfellow's registry, replacing only files nobody changed (`planUpdate()`). It publishes the update only once the site installs and builds with it, and otherwise puts everything back. The starters' GitHub Pages and GitLab Pages setups run it each night. **Site settings → Updates** shows the site's release, fixes and newer releases, and the last update, installs fixes now, lets owners install a newer release, and on GitLab turns on job token pushes and a nightly schedule. Owners can turn automatic fixes off and go back to the previous release, which updates then skip until it's allowed again; these settings live in a new content file, `content/updates.json`. Backends gain an optional `updates` capability; the GitHub owner token can now run workflows.
- 7785ef5: Version history: pages, the header and footer, and collections' items have a **Version history** screen in the admin panel, listing every published version with who published it and when, a preview of each, and **Restore this version**, which publishes it again. Backends gain `history()` and `readAt()`, implemented for GitHub and GitLab and their fakes.

### Patch Changes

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

- 1bfecf7: Publishing to GitHub and GitLab. New `@goodfellow-cms/github` and `@goodfellow-cms/gitlab` backends edit a site's repository straight from the browser: GitHub with an access token from a prefilled link, GitLab with one-click OAuth (PKCE) or a token. Set `backend` in `goodfellow.config.tsx` and `goodfellow build` includes the admin panel at `/admin/`, with a sign-in screen, an account menu and a live-site status that follows the deploy after each publish. `@goodfellow-cms/core` adds the `GitHost` and `GitBackend` interfaces, `writeChanges()` (which saves over other people's changes to other files but never the same ones), and `@goodfellow-cms/core/testing` with an in-memory repository for fakes. `goodfellow dev` gives each site its own Vite cache and keeps watching content when folders are replaced.
- ece9ba5: The media library. A new **Media** screen uploads, replaces and deletes images and files in `public/media/`, saying where a file is used before deleting it. Image fields in blocks, page settings, collection items and site settings get a **Choose image** button that picks from the library or uploads a new file. Large photos are shrunk, JPEGs lose hidden details such as location, SVGs lose scripts, and only file types that can't run code are accepted. Previews show new uploads straight away, and add the site's base path to media addresses. `FileChange` can now carry `bytes`, and every store implements `readBytes()`, with both backends, their fakes and the development server supporting uploads. `@goodfellow-cms/react` adds `mediaField()`, used by the Image and Section blocks, and the AI assistant is told which images the site has.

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
