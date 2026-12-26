# Islands, Code, and Search

Detailed reference for interactive islands, code highlighting, and site search. See
[packages/blocks/AGENTS.md](../packages/blocks/AGENTS.md) and [AGENTS.md](../AGENTS.md).

## Islands

How `goodfellow build` and `goodfellow dev` run Client Components in the browser. Next.js does this itself and uses none
of it.

- **Finding them:** `islandsPlugin()` in `packages/cli/src/islands.ts` works where the server loads pages' modules.
  Where a module that isn't `"use client"` imports one that is, it gets an island module instead, with each export
  wrapped in `island()` from `@goodfellow-cms/react/island`. Client Components importing each other get the real module,
  as in the browser, so hooks, contexts, and helpers they share keep working. The modules found feed the browser's
  entry, `virtual:goodfellow/islands`, which loads each one only on pages that use it. Modules of the packages that
  render pages (`@goodfellow-cms/react`, Puck, React) are never islands. Packages of blocks (the site's packages that
  use `@goodfellow-cms/react`) are `ssr.noExternal`, so Vite loads them and their Client Components are found too.
- **On the server**, `island()` renders the component as its own React root with an `identifierPrefix`, as
  `hydrateIslands()` in `hydrate.tsx` does in the browser, so `useId()` matches. Inside another island, a Client
  Component renders as it is. Islands and the page's site data (`gf-site`) get the site as `browserSite()` gives it, as
  Next.js's Client Components do, so nothing for members only reaches a page's script. Props go into the page as JSON,
  and anything else is refused with a plain error, as Next.js does. Content props (`children` and other JSX) are
  rendered by the page in `<template>`s, which `fillSlots()` moves into the island's `<gf-slot>`s; the browser keeps
  that HTML as it is and starts islands inside it on their own.
- **Pages:** `createPageRenderer` adds the site's data (`useSite()`, with `base` for `goodfellow build`) and the script
  only to pages with an island; other pages need neither. It writes every page and island whole
  (`progressiveChunkSize`), since React otherwise moves a Suspense boundary's content past a long page's end for a
  script to put back, out of `<main>` for visitors without JavaScript, search engines, and the site checks.
- **Preact:** where every Client Component the site's config brings says it works with Preact
  (`export const worksWithPreact = true` in its `"use client"` module, `PREACT_EXPORT`, read without running it by
  `clientModuleExports()`, and listed by `needReact()` where it doesn't) and nothing says React (`ReactReason`: the
  build's `react` option, which `--react` sets, then `GOODFELLOW_REACT` (`REACT_VARIABLE`, `reactFromEnv()`), then the
  config's `preact: false`), `goodfellow build` runs islands with `preact/compat` (`preact.ts` in the CLI,
  `BuildResult.islands`, which `islandsSummary()` puts in words): the browser's islands are a bundle of their own, with
  `preactAliases()` making `react` the CLI's `src/preact/react.ts` (Preact's, with `useId()` taking each island's
  prefix, since Preact counts ids per root) and `react-dom/client` `react-dom-client.ts` (whose roots take
  `identifierPrefix`), apart from the admin panel's, which keeps React; and `preactIslands()` bundles the site's Client
  Components for the server the same way, with `render.ts`, and has `island()` render each from it
  (`setIslandRenderer()`), so the ids match the browser's. That bundle leaves to Node only Node's own modules and
  packages that don't use React that Node finds from the site (`leftToNode()`), and Puck (`NEVER_ISLANDS`), which
  islands never render. Pages themselves are still rendered by React, and their HTML differs from React's only in ids
  and React's `<!-- -->` between pieces of text. `goodfellow dev` and Next.js always use React. Mark a Client Component
  only once it's been tried with Preact; `preact.spec.ts` tries the registry's.
- **Production builds:** Vite takes production mode from `NODE_ENV`, which its server for rendering pages sets to
  `"development"`, so `build()` sets it to `"production"` for the build.

## Code and search

- **Highlighting** happens in `resolveData` with Shiki (`loadHighlighter()` in `packages/blocks/src/highlight.ts`), so
  builds, and the editor's preview, do it, and visitors only get HTML. It loads a fixed list of languages with the
  JavaScript regex engine; add a language there and to `CODE_LANGUAGES` together. Never highlight in `render`, which
  shows only HTML `highlightCode()` made in this runtime (`madeHere()` and `wasMadeHere()` in core's
  `content/made-html.ts`, since Puck saves what `resolveData` gives with the page, so a page's file can say anything
  there; preparing a page rewrites its links and base path with `madeFrom()`, which keeps the mark; only the latest
  `MAX_MADE_LENGTH` characters are kept, since a server prepares pages for as long as it runs; and the editor's frames
  run `resolveData` on the saved header, footer, and synced blocks they draw, `useResolvedData()`), and otherwise the
  code as text, as Entry field does with Markdown, making it again without highlighting. Its colors are the site's code
  themes (`theme.code` in `content/site.json`, read with `codeStyle()` from Puck's `metadata.site`): `CODE_THEMES` in
  core lists the ones Site Settings offers, and `CODE_THEME_LOADERS` loads each when it's used, so add a theme to both.
  With `background: "site"`, code colored like the page takes `--muted` in place of its theme's background. What scrolls
  sideways can be focused, since keyboard users can only scroll it then, and has a name for screen readers: `CodeView`,
  the Table and Preformatted text blocks, and Markdown's tables and the code in its lists (`withFocusableScrolling()`).
- **Search:** blocks that search with Pagefind render `SEARCH_ATTRIBUTE` (`data-goodfellow-search`), and
  `writeSearchIndex()` (`@goodfellow-cms/core/search-index`) indexes a built site only when a page has it.
  `goodfellow build` calls it; Next.js sites run `goodfellow-next finish out` (full-stack ones
  `goodfellow-next finish --server`, see Full-stack Next.js sites), which also puts the export's prefetch files where
  browsers look for them (`fixSegmentFiles()` from `@goodfellow-cms/next/export`: on Windows, Next.js 16 writes
  `__next.…` folders instead of files). It's its own entry, not part of `@goodfellow-cms/core/node`, so Next.js never
  bundles Pagefind's binary. Pages mark their main content `data-pagefind-body`, except "Page not found", pages blocks
  add, and pages with `noSearch`. The Search block tells Pagefind its base is `/`, since `SiteLink` adds the site's base
  path.
- **MiniSearch:** `content/site.json`'s `search.engine` (`SEARCH_ENGINES`, `searchEngine()`: `pagefind` where it's
  missing, `minisearch`, or `both`) chooses what searches: `webSearchEngine()` says the website's, and `miniSearchFor()`
  whether builds write MiniSearch's index for the website and for apps. `writeSearchIndex()` and
  `writePagesSearchIndex()` take it (`readSearchEngine()` reads it for `goodfellow-next` and `goodfellow index`), and
  `writeMiniSearch()` reads each page as Pagefind does (`searchPageText()`: what's `data-pagefind-body`, without
  `data-pagefind-ignore`, scripts, or templates, titled by its first `<h1>`, else the page's own `<title>`, never an
  SVG's or a template's) into a `SearchFile` for each `<html lang>`, whatever it says (a file named `pages.<hash>.json`
  where it's no code), each named by its hash: for apps `api/search/<code>.<hash>.json`, which the content API's
  manifest names as the language's `search` (written after the API, so it adds to the manifest, and taken out of it with
  the files, `removeMiniSearch()`); for the website the module (`minisearch/assets/search.<hash>.js`, core's
  `src/browser/minisearch-module.ts`, bundled with MiniSearch by core's build), and `MINISEARCH_MODULE`, which names it
  and each language's index and keeps its name: the apps' file where there is one, so no index is written twice, else
  `minisearch/assets/<code>.<hash>.json`. A page with `SEARCH_ATTRIBUTE` on an element that neither says nor holds
  `SEARCH_ENGINE_ATTRIBUTE`'s `minisearch` (`searchesWithPagefind()`) is another's block loading Pagefind, so Pagefind's
  index is written for it whatever the setting. Both hashed folders are `CACHED_FOLDERS`. Results must be the same on
  the website and in apps, so both search only through `siteSearch()` in `@goodfellow-cms/core/site-search` (an entry of
  its own, so nothing else loads MiniSearch): the box's module answers as Pagefind's does (`pagefindLike()`), which
  `searchScript()` loads where the box carries `SEARCH_ENGINE_ATTRIBUTE`, or the other engine's module where that one
  can't be loaded, as on a full-stack site rendering from its repository before its next build, (only then, so other
  sites' pages stay as they were), and the native Search block reads `useNativeSite().searchIndex` (`readSearchFile()`),
  finding by titles only where the site has no index for apps.
- **The copy button and the Search box** are plain HTML that `copyScript()` and `searchScript()` make work (see Blocks),
  with their words from the block's props, which editors can translate, in the HTML. The copy button copies the text of
  the `<pre>` beside it; the Search box loads Pagefind from `data-gf-base` and writes its results with the classes its
  list carries (`data-gf-link-class` and the rest). Results are plain links; in Next.js, `SearchResultLinks` in the
  layout (`components.tsx` in `@goodfellow-cms/next`) opens them with Next.js's router and loads them ahead when they're
  pointed at or focused, as `next/link` does, so `goodfellow build` needs no React for them.
- **Client Components in `@goodfellow-cms/blocks`** (only `language-switch-client.tsx`) are entries of their own in
  `tsdown.config.ts`, so their `"use client"` directive survives the build. Blocks pass them only the values they need,
  never all their props: Puck's `puck` prop holds functions, which Next.js can't send to the browser.
