import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { defineConfig } from "tsdown";

/**
 * The SHA-256 of each file of the token broker's page, from the broker built with this release, which
 * `goodfellow broker add` checks the files it downloads against. The build fails without them, as the admin panel's
 * does.
 */
const brokerFiles = join(
  dirname(createRequire(import.meta.url).resolve("@goodfellow-cms/broker/package.json")),
  "site",
  "files.json",
);
const brokerDigests: Record<string, string> = JSON.parse(readFileSync(brokerFiles, "utf8")).digests;
if (!brokerDigests || Object.keys(brokerDigests).length === 0) {
  throw new Error(`${brokerFiles} has no digests: build @goodfellow-cms/broker first.`);
}

export default defineConfig({
  // The task's config loader is an entry of its own, which `goodfellow task` imports in a process of its own.
  // Islands' React where they run with Preact are entries too, since the build points Vite at their files.
  entry: [
    "src/index.ts",
    "src/cli.ts",
    "src/task-config.ts",
    "src/preact/react.ts",
    "src/preact/react-dom-client.ts",
    "src/preact/render.ts",
  ],
  format: "esm",
  dts: true,
  platform: "node",
  fixedExtension: false,
  define: { __GOODFELLOW_BROKER_DIGESTS__: JSON.stringify(brokerDigests) },
});
