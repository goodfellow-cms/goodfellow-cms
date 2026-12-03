import { readFileSync } from "node:fs";
import { defineConfig } from "tsdown";

const { version } = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")) as { version: string };

// GOODFELLOW_VERSION (site-description.ts), in every entry that might bundle its own copy of the module, as the Node
// entry does: without it, its build records and the token broker's release named 0.0.0.
const define = { __GOODFELLOW_VERSION__: JSON.stringify(version) };

export default defineConfig([
  {
    entry: ["src/index.ts", "src/testing.ts", "src/wordpress.ts", "src/content-api.ts", "src/site-search.ts"],
    format: "esm",
    dts: true,
    platform: "neutral",
    // One file per module, so bundles for the browser only include what they use, such as `withBase()` without the content schemas.
    unbundle: true,
    define,
  },
  {
    // The website's MiniSearch, one file with MiniSearch in it, which builds copy into `minisearch/assets/`
    // (`writeMiniSearch()`) for the Search box to load.
    entry: { "browser/minisearch": "src/browser/minisearch-module.ts" },
    format: "esm",
    dts: false,
    platform: "browser",
    minify: true,
    clean: false,
    deps: { alwaysBundle: [/^minisearch$/] },
  },
  {
    // Full-stack sites' servers, on any runtime with Web Request and Response, Cloudflare Workers included: no Node.
    entry: ["src/server.ts"],
    format: "esm",
    dts: true,
    platform: "neutral",
    clean: false,
    tsconfig: "tsconfig.server.json",
    define,
    deps: { neverBundle: [/^\.\/index\.js$/] },
  },
  {
    // Node only: reads and writes the site's files on disk, and (each on its own, since they run Pagefind,
    // axe-core and TypeScript) indexes built sites, checks their pages, and makes blocks of shadcn components.
    entry: [
      "src/node.ts",
      "src/node-search.ts",
      "src/node-accessibility.ts",
      "src/node-accessibility-worker.ts",
      "src/node-shadcn.ts",
    ],
    format: "esm",
    dts: true,
    platform: "node",
    fixedExtension: false,
    clean: false,
    tsconfig: "tsconfig.node.json",
    define,
    // Shares the main entry rather than bundling a second copy, so `instanceof ConflictError` works across both.
    deps: {
      neverBundle: [
        /^\.\/index\.js$/,
        /^\.\/server\.js$/,
        /^\.\/wordpress\.js$/,
        /^\.\/content-api\.js$/,
        /^\.\/site-search\.js$/,
      ],
    },
  },
]);
