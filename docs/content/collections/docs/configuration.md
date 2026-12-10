---
version: 1
title: Configuration
description: Every option in goodfellow.config.tsx, which both the site and its admin panel import.
section: developers
order: 1
---

A site's `goodfellow.config.tsx` says which blocks it has and where it's stored. The site's pages and its admin panel import the same file, so the editor always offers exactly the blocks the site renders.

```tsx
import { blocks, categories } from "@goodfellow-cms/blocks";
import { defineConfig } from "@goodfellow-cms/core";
import { github } from "@goodfellow-cms/github";
import { installedBlocks, installedCategories } from "./blocks/installed";
import { MassTimes } from "./blocks/mass-times";

export default defineConfig({
  blocks: { ...blocks, ...installedBlocks, MassTimes },
  categories: { ...categories, ...installedCategories, parish: { title: "Parish", components: ["MassTimes"] } },
  backend: github({ repo: "your-name/your-site" }),
});
```

## Options

| Option | What it does |
|---|---|
| `blocks` | The blocks the editor offers, keyed by the name content files store. Never rename a key once pages use it. |
| `categories` | Groups for the editor's block list, as in Puck: `{ id: { title, components } }`. The built-in groups start open where they fit what's edited (`OPEN_CATEGORIES` in `@goodfellow-cms/react`); your own start open unless you set `defaultExpanded: false`. |
| `backend` | Where the site is stored: `github({ … })`, `gitlab({ … })` or `bitbucket({ … })`. Builds include the admin panel at `/admin` only when this or `demo` is set. |
| `base` | The address the site is served from, for hosts that use a subfolder, such as `/my-repo/`. Defaults to `/`. See [Commands](/docs/commands). |
| `styles` | The site's stylesheet. Defaults to `src/styles.css`. |
| `trailingSlash` | Whether pages' addresses end with a slash, as `https://example.org/about/`, in their canonical links, the sitemap, feeds, links between pages, and wherever else the site gives a page's address. `true` where it's missing, as most hosts serve the folders builds write; `false` for a host that serves pages without one. `GOODFELLOW_TRAILING_SLASH` where the site is built overrides it, and Next.js sites use Next.js's own `trailingSlash`. See [Host anywhere](/docs/any-host#addresses-with-or-without-a-slash). |
| `preact` | `false` keeps the site's interactive blocks on React in `goodfellow build`, which otherwise uses Preact where every one says it works with it. See [Interactive blocks](/docs/interactive-blocks). |
| `ai` | The AI assistant: `false` removes it, `{ providers: ["anthropic", "manual"] }` limits the services offered, and `{ stockPhotos: false }` stops it finding photos on Openverse. |
| `registries` | Block registries the Blocks screen offers blocks from, besides Goodfellow's: `{ "@acme": "https://acme.example/r/{name}.json" }`. List only registries you trust; see [Block registries](/docs/block-registries). |
| `broker` | The site's [token broker](/docs/token-broker), `{ url: "https://broker.example.org" }`, a sign-in page on an address of its own that keeps editors' tokens and AI keys and shows the admin panel in a frame. Site Settings' Security tab writes it. Editors then sign in only there. |
| `admin` | The admin panel's own address, `{ url: "https://admin.example.org", checked: true }`, which the Domain screen writes (see [An admin address](/docs/custom-domains#an-admin-address)). With `url`, builds start every page with a script that sends it to the Site address when it's opened at the admin address, and fail if a page can't start with it, such as one with a script or an event handler before it; with `checked`, the admin panel opens only there. Not for full-stack Next.js sites. |
| `copies` | The addresses of the site's other copies, such as a staging site built from another branch, where the [sign-in service](/docs/sign-in-service) signs editors in too: `["https://staging.example.org"]`. Each copy is built with its own address and search engine setting; see [Staging and production](/docs/staging). The live site publishes these addresses in `goodfellow-site.json` and its admin panel, so anyone can find them. |
| `claude` | What Claude can do through the Claude connector: `{ publish: false }` stops it publishing, so it can only submit its changes for review. It takes effect once the site has been rebuilt. See [Work with Claude](/docs/claude#turning-off-publishing). |
| `demo` | `true` makes the admin panel a [demo](/docs/demo-mode) anyone can try. |
| `api` | `false` leaves the [content API](/docs/content-api), the site's content as JSON at `/api/`, out of builds. It's on by default. |
| `collections` | Collections whose items come from another system, such as the site's database, by collection id: `{ jobs: { source: "./lib/jobs.ts", options: { table: "jobs" } } }`, naming the module that reads them and what it's given. The site's description names only the module, but the options are public all the same, since the config loads in the admin panel's browser, so they're never a secret. See [Items from another system](/docs/collections#items-from-another-system). |
| `plugins` | [Plugins](/docs/plugins), such as `[...installedPlugins, s3({ … })]`, where `installedPlugins` (from `./plugins/installed`) lists those installed from the admin panel, which add screens and code in the admin panel, steps in the build, and routes on full-stack sites' servers, as well as blocks, which are added to `blocks`. Each gets only the permissions it declares, where Goodfellow can enforce them. |

## GitHub

```tsx
github({ repo: "owner/name", branch: "main" })
```

- `repo`: the repository, as `owner/name`.
- `branch`: the branch the live site is built from, and editors publish to. Defaults to the repository's default branch. A staging copy can take it from the environment (see [Staging and production](/docs/staging)).
- `signIn`: the address of a [sign-in service](/docs/sign-in-service) you run, for **Sign in with GitHub**. Without it, editors sign in with tokens.
- `contentOnly`: `true` where the repository holds only the site's content, with its code in a repository of its own (see [Content in a repository of its own](/docs/content-repository)).
- `code`: with `contentOnly`, the code's repository, as `owner/name`, whose updates the Updates screen follows.
- `apiUrl`, `webUrl`: for GitHub Enterprise. Like `signIn`, they must be `https://` addresses (`http://` only on this computer), since sign-ins are sent there.

## GitLab

```tsx
gitlab({ project: "group/site", clientId: "…" })
```

- `project`: the project's path, such as `group/site` or `group/subgroup/site`.
- `clientId`: the Application ID of the site's OAuth application, for one-click **Sign in with GitLab**. Without it, editors sign in with a token.
- `branch`: the branch the live site is built from.
- `contentOnly` and `code`: as for GitHub, with the code project's path.
- `url`: for self-managed GitLab, an `https://` address (`http://` only on this computer). Defaults to `https://gitlab.com`.

## Bitbucket

```tsx
bitbucket({ repo: "workspace/site", clientId: "…" })
```

- `repo`: the repository, as `workspace/name`.
- `clientId`: the Key of the workspace's OAuth consumer, for one-click **Sign in with Bitbucket**. Without it, editors sign in with a token.
- `branch`: the branch the live site is built from.
- `contentOnly` and `code`: as for GitHub, with the code repository as `workspace/name`.

Bitbucket Cloud only.

## AI services

`ai.providers` takes these ids: `anthropic`, `openai`, `gemini`, `groq`, `mistral`, `openrouter`, `ovhcloud`, `custom` (any OpenAI-compatible service) and `manual` (copying the request into a chat app).
