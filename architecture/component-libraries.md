# Component Libraries and Block Registries

Detailed reference for shadcn/ui block registries and installing registry blocks. Read
[packages/registry/AGENTS.md](../packages/registry/AGENTS.md) first for package invariants.

## Component libraries

Blocks built with a component library come from block registries: shadcn registries whose items are Goodfellow blocks.
Goodfellow publishes one for shadcn/ui, `@goodfellow-cms/registry`, and builds no other library's blocks. Others publish
registries in the same format, which `packages/registry/README.md` documents for them; keep it up to date with
`registry.ts`.

- **Planning:** `planInstall()` and `planRemove()` in `@goodfellow-cms/core` (`registry.ts`) work out the file changes,
  which `create-goodfellow` writes to disk. The Blocks screen (`blocks-screen.tsx`) marks blocks to add and remove, and
  publishes them as one commit with `planBlockChanges()`, which plans each in turn as if the ones before had been
  published. Don't install blocks any other way.
- **Installing** copies an item's files, and those of its `registryDependencies`, into the site, as the shadcn CLI
  would: the block's own files to `blocks/installed/<name>/`, shared ones to `components/ui/`, `components/`, `lib/`, or
  `hooks/` (`EDITABLE_FOLDERS`, which every `ContentStore` can read and write). Shared files the site already has stay
  as they are. It rewrites `blocks/installed/index.ts` (`installedIndex()`), which every site's config imports, so the
  editor offers the block once the site has rebuilt.
- **The record**, `blocks/installed/installed.json`, says where each block came from, its version, and a hash of each
  file written. Removing deletes only files whose hash still matches and that no other block uses; updates replace only
  files nobody has changed (`planUpdate()`), which the Blocks screen offers owners where the registry has a newer
  `version` (`AvailableBlock.version`, a `BlockChange` `update` in `planBlockChanges()`), and `update()` does only with
  `blocks`.
- **Removing** a block that any page, template, header, or footer uses is refused (`blockUses()`), since content refers
  to blocks by name.
- **Trust:** installed code runs in the admin panel with the editor's git token (rule 8), and `itemUrl()` compares full
  addresses as they'd be fetched (`new URL()`, refusing encoded dots and slashes), so `..` can't leave a trusted
  registry's folder, so the admin panel installs only from Goodfellow's registry, and from registries in the config's
  `registries` and shadcn/ui's own (`SHADCN_NAMESPACE`, for plain names such as `"button"`) only where it's out of the
  site's pages' reach (`useAdmin().outOfReach`): at a checked admin address (`atAdminAddress()`), or in the development
  servers (the `registry` prop), whose admin panel holds no tokens. `itemUrl()` trusts plain names only where
  `registries["@shadcn"]` is given. A site with a token broker counts too, since the admin panel holds no tokens there
  and the broker asks before publishing code.
- **Packages:** the admin panel can't update a lockfile, so every site includes `REGISTRY_PACKAGES` (plus React, Puck,
  `@goodfellow-cms/core`, and `@goodfellow-cms/react`), and items needing anything else are refused. Adding a package to
  the list means adding it to every site and to `e2e/package.json` in the same change.
- **Stable names:** a registry item's name is its block's key in content, so it never changes. Goodfellow's shadcn/ui
  blocks start with `shadcn-`; its others, built with Tailwind alone (`custom-html`, `feed-list`, `map`, `social-links`,
  `panel`, `slideshow-hero`, `section-links`, `people`, `logos`, `numbers`, `timeline`, `countdown`, `comments`), are
  lowercase too, so they can't clash with built-in blocks' names. They're there rather than built in because they're for
  some sites only, and so need no version for apps. `feed-list` reads its feed in `resolveData` only where pages are
  built, as the Calendar block does, with `changesOn()` for the next day; `map` shows only Google Maps' and
  OpenStreetMap's embedded maps (`osmMapAddress()`: its embed code, a link to a place on it or a latitude and longitude,
  never an address, since looking one up would ask OpenStreetMap's search), in a sandboxed frame. `countdown` reports
  its day with `changesOn()` and passes its Client Component the time already worded, so hydrating matches. `comments`
  loads Giscus's, Disqus's, or Garrul's script only where pages are built, from a Client Component, or, on a site that
  asks visitors first, from a held template of its own, as `custom-html` does, with its settings read from Giscus's code
  (`giscusSettings()`) Disqus's (`disqusShortname()`) or Garrul's (`garrulAddress()`), else Site Settings' `comments`
  (see Comments), and escaped.
- **Releases:** the admin panel installs from the `@goodfellow-cms/registry` release it was built with
  (`__GOODFELLOW_REGISTRY_VERSION__`), through jsDelivr, so a version always means the same files, and takes each item
  only where its text has the SHA-256 that release's build wrote (`r/digests.json`, `REGISTRY_DIGESTS_FILE`, embedded as
  `__GOODFELLOW_REGISTRY_DIGESTS__` and checked by `checkedFetchJson()` in `registry-fetch.ts`, refusing others as
  `changed`), whatever the address answers; `goodfellow update --blocks` checks what it fetched against the digests of
  the registry npm installed (a dependency of the admin panel) before the site builds. Its `registry` prop points
  elsewhere; the dev servers serve the site's installed copy at `/__goodfellow/api/registry/{name}.json`
  (`localRegistryDir()`).
- **Snapshot:** the registry's shadcn components in `packages/registry/site/components/ui/` are copied from shadcn/ui by
  `pnpm --filter @goodfellow-cms/registry update-shadcn`, since shadcn's registry isn't versioned. Never edit them by
  hand; review and commit what the script writes. `pnpm build` writes the published `r/` folder.
- **Registry blocks** follow every rule under Blocks. Interactive ones say they work with Preact
  (`export const worksWithPreact = true`, see Islands), which `preact.spec.ts` tries for each, and put every part that
  shares React context (an `Accordion` with its items) in one `"use client"` file, since islands don't share context,
  and keep hidden content in the HTML (`forceMount`, hidden with CSS). The registry's tests install and render every
  block.
- **Any shadcn item as a block:** `goodfellow blocks add <item>` and `goodfellow-next blocks add` (`addShadcnBlock()` in
  `@goodfellow-cms/core/shadcn`, `node-shadcn.ts`, an entry of its own so nothing else loads TypeScript) run shadcn's
  CLI (`npxShadcn`, at `SHADCN_VERSION`, a release tried with it; a `ShadcnRunner` in tests, which never ask shadcn's
  registry), read the component's props with TypeScript 7's checker (`typescript/unstable/sync`, loaded from the site's
  packages as `typescript` or `typescript-7`, `TYPESCRIPT_PACKAGES`, since sites don't depend on it and Next.js sites
  keep TypeScript 5), and write the block with `componentBlockSource()` (`component-blocks.ts`, which reads nothing, so
  its output is tested on its own). Props declared in packages are inherited HTML attributes, left out; the interface
  they come from (`ButtonHTMLAttributes`) says when `children` is words. Parts that share context get shadcn's
  `<item>-demo` copied into the block's folder as one `"use client"` file. It sets `components.json`'s `"rsc"` to
  `true`, since shadcn drops `"use client"` otherwise, typechecks the block, and renders it through the caller's
  `PageRender` (the CLI's Vite server, whose server entry exports `createPageRenderer` so the block shares the config's
  context; `blockPageRender()` in `@goodfellow-cms/next/export`, with `loadSiteModule()`), and records it as
  `planInstall()` does, or with `--registry` writes it into a block registry instead. Nothing in the site changes before
  it knows it can go ahead. It never calls a block finished: `ShadcnNote`s say what's left, and `blockWorks()` is false
  only where the block doesn't typecheck or render.

Don't copy or adapt any code from `puckeditor/puck-configs` until that repository has a license.
