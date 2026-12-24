# Token Broker

Detailed reference for `@goodfellow-cms/broker`. Read [packages/broker/AGENTS.md](../packages/broker/AGENTS.md) first
for package invariants.

## Token broker

- **What it is:** `packages/broker` (`@goodfellow-cms/broker`, published, its `site/` folder the whole page, built with
  Vite into one script with no inline code) is a static page on an address of its own where editors sign in: it keeps
  their sign-in and AI keys in its own storage, shows the admin panel in a frame (`allow-same-origin`, since the admin
  panel runs at its own address, but never `allow-top-navigation`) and makes every call to the git host and AI services
  for it. It reads `broker.json` beside it (`BrokerConfig`: `sites`, each a `HostSource`, chosen with `?site=`), makes
  the host from Goodfellow's two (`main.ts`), refuses to be shown in a frame, and frames the admin panel at the Site
  address read from the repository, or the config's checked admin address, never at its own origin (`sameOrigin`), which
  could read its storage, naming the origin it frames in its bar; since editors can change the Site address, it frames
  only a `BrokerSite`'s `admin` where `broker.json` gives one (`pinnedElsewhere`), and otherwise asks before framing an
  origin other than the one it last showed in that browser (`SHOWN_KEY`, `moved`). Its words are in `strings.ts`.
- **Talking:** the admin panel posts `BROKER_READY_MESSAGE` to its parent at the config's broker origin; the broker
  checks it came from its own frame at the admin panel's origin and answers `BROKER_CONNECT_MESSAGE` with a
  `BrokerAccount` and two ports. On the first, `serveBackend()` (core's `broker.ts`) answers `remoteBackend()`'s calls
  for what `GitBackend` offers and nothing else, making changes again (`rebuiltChanges()`: one kind each, a plain string
  path, no path twice) before the check and the backend see the same ones (its `Shape`s: values, methods, objects
  within, objects methods return such as drafts, and `filesAt()`, whose factory gets exactly its `arity`'s arguments,
  and whose check must give back as many as it was given, so each is made where it was checked), with errors rebuilt as
  their classes (`receiveError()`) and values such as `ownerAccess.active` refreshed with every answer. The second
  carries AI requests (`BrokerServiceRequest`: the admin panel's `ai.fetch`, at `BROKER_AI_ADDRESS`, which the broker
  sends on with `aiServer()` and its keys, through `brokerAi()` in `ai.ts`, with `browser` set, since Anthropic's API
  answers a browser only when it's told the request comes from one, the admin panel's side `brokerAiFetch()` and the
  broker's `brokerAiAnswers()`, in core's `broker.ts`: answers come in parts as they arrive, `ai-start`, `ai-chunk`,
  then `ai-end` or `ai-error`, where the request asks with `stream`, and whole otherwise, as admin panels and brokers
  before them sent and still take, every request is answered, with `ai-error` or a 502 where it failed and no details,
  and `ai-stop`, sent when the admin panel stops a request or its body, stops the broker's) and the screen the admin
  panel shows, which the broker opens again after going to the host to sign in, keeping only its `#/…` screen without
  what a sign-in brought back (`adminRoute()`, `route.ts`), so no grant or token reaches the framed page's address. A
  draft's publish names the changes the broker checked (`serveBackend()` reads them before `check`), so nothing added to
  the draft meanwhile goes live unchecked.
- **What it checks:** every call goes through `check`, with its path in the backend (`write`, `draft.store.write`,
  `draft.publish`, `editors.invite`, …): `decide()` (`policy.ts`, with core's `brokerChangeCheck()`) refuses workflows
  (`isWorkflowPath()`: `.github/`, `.gitlab-ci.yml`, `.gitlab/`, and `bitbucket-pipelines.yml`) and asks the editor, in
  a dialog of the broker's own, before publishing code (anything outside `content/` and `public/media/`), custom code
  (`content/code/`), files in `public/media/` that could run on the site's address (`media-code`: SVGs, whose cleaning
  the broker can't check, and anything not one of `mediaKind()`'s; deleting asks nothing), or a new Site address
  (however `content/site.json` is written, or deleted), starting an update, giving someone access or taking it away
  (naming, and handing the backend, the editor `editors.list()` gives the id, through the decision's `args`, which
  `serveBackend()`'s `check` returns, `reason: "editor"` where it gives none), changing domains (`pages.connect`,
  `secure`, `disconnect`: only a domain as `normalizeDomain()` writes it, and, on a host with one domain, GitHub Pages,
  whose `secure()` and `disconnect()` change the site's own whatever they're told, only the one `site()` gives, `reason:
  "domain"` otherwise, and the GitHub backend's own go ahead only while it's still the site's domain, `DomainError`
  `changed`, saying where securing makes the domain the one visitors are sent to, `primary`), turning on Discussions in
  a comments repository (`comments.find` with `turnOn`), setting up updates, throwing away a draft, or running a
  plugin's task (`tasks.run`, asked once per task while the page is open). It makes unasked only the calls in `UNASKED`,
  each with what its arguments must be, and no more of them than it lists, so none moves another out of a checked place
  (`ArgKind`: plain paths, `isPlainPath()`, commits' ids, `isCommitId()`, both in core's `content/store.ts`, domains as
  `normalizeDomain()` writes them, repositories' `owner/name`, or a `value` only a body or query holds), since backends
  put them in the host's addresses (`reason: "read"`), and refuses the rest (`reason: "unknown"`), so a method added to
  `BACKEND` later is refused until it's listed or given a question; `policy.test.ts` checks every one of `brokerCalls()`
  has a decision. `comments.threads` lists the site's own comments, from `content/site.json` as the backend reads it,
  whatever place the admin panel names (the decision's `args`, which `allow` carries too), and GitHub's `comments`
  moderates only ids its `threads()` listed, so nothing in another repository can be hidden or locked. Owner tokens are
  asked for in the broker's own dialog (`ownerAccess.requestToken`, which it offers instead of `applyToken()`), so the
  admin panel never holds one. A question's answering buttons work only `ANSWER_DELAY_MS` after it opens, and again
  after the window comes back (`holdAnswers()` in `hold.ts`), so a click the frame timed for it does nothing. Dialogs
  open one at a time (`dialog()` in `broker.ts`), each once the one before is answered, however many calls come at once
  (`broker.test.ts`).
- **The admin panel:** with the config's `broker` (`BrokerAddress`, written by Site Settings' Security tab,
  `security-screen.tsx`, with `withBrokerConfig()`), `Admin` uses `BrokerGate` (`broker-gate.tsx`) in place of signing
  in: it waits for the broker, says where to sign in when it's opened anywhere else, and forgets any sign-in and AI keys
  kept at its own address (`forgetSignIn()`, signing out at the host where it answers within `FORGET_WAIT_MS`, then
  `GitHost.forget()`, which needs no network and after which the host saves nothing, so a restore still renewing the
  sign-in keeps nothing), and the Security tab's publish of the broker's address forgets them in the owner's browser at
  once (`publishBrokerAddress()`, `Account.forgetKept`), since a broker on another site gets a frame whose storage the
  browser keeps apart. The AI panel takes no keys there (`ai.keyInBroker`), nor asks a service of one's own
  (`ai.customInBroker`, `aiReady()`), and the owner token is asked for in the broker's dialog (`trackedOwnerAccess()`
  passes on `requestToken()`). The admin address's guard (`adminGuard(admin, broker)`) and header rules
  (`adminPageHeaders()`) let the broker frame it, and its frames' (`editorFrameHeaders()`) let the broker be above them,
  since `frame-ancestors` holds for every window above a frame; the sign-in worker gives tokens only to the broker once
  `goodfellow-site.json` names one. Full-stack sites don't use it: `server` wins.
- **Adding one:** `planBroker()` (core's `broker-setup.ts`) works out a broker's repository with no disk or network
  access: the released page in `site/` (`fetchBrokerRelease()` reads it from `brokerReleaseUrl()`, jsDelivr, by the
  `files.json` the broker's build writes, with each file's SHA-256; the admin panel's build keeps those from the broker
  built with it, `BROKER_DIGESTS` in `broker-digests.ts`, so the Security tab copies only the released files, and its
  build fails without them; `goodfellow broker add` checks them too, from the broker built with the CLI,
  `__GOODFELLOW_BROKER_DIGESTS__` in its `tsdown.config.ts`, and `addBroker()` refuses the default release where it
  isn't given digests for it, while a release address its caller gives, as tests do, is read unchecked unless digests
  come with it), `site/broker.json` naming the site (`newSiteSource()` for new sites), and the host's setup
  (`BrokerHost`: a GitHub Pages workflow that runs no code, with a `CNAME`, or a GitLab Pages job publishing `site/`;
  Cloudflare Pages and Vercel only get README steps). The Security tab's **Add a token broker** (`add-broker.tsx`)
  creates it with `GitHost.setup()`, which both backends implement with a token only (the sign-in worker sends setup
  sign-ins back to the setup page alone), and `NewSiteRepository.domain` gives its Pages a domain of its own;
  `goodfellow broker add`, `use`, and `remove` (`addBroker()` and `setBrokerAddress()` in `@goodfellow-cms/core/node`,
  `node-broker.ts`; `goodfellow-next broker use` and `remove` for Next.js sites) do the same from a computer;
  `create-goodfellow --broker` (`scaffoldBroker()`, from its bundled `templates/broker/`) and the setup page
  (`/starters/broker.json`) make one beside a new site. None of them publishes the broker's address in the config: that
  waits until it's online.
- **Tests:** `broker.spec.ts` serves the built broker at `127.0.0.1:4413` (`start-broker.mjs`, into `e2e/.broker`)
  beside a production build of the starter whose config names it (`e2e/.site-broker`, at `localhost:4412`), against the
  fake GitHub; core's `broker.test.ts` and the broker's `policy.test.ts` cover the protocol and the checks.
