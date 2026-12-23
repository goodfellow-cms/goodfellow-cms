import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import {
  EDITOR_PRELUDE,
  type GoodfellowPlugin,
  isPluginName,
  PLUGINS_PATH,
  pluginFrameEntry,
  pluginFramePage,
  pluginId,
} from "@goodfellow-cms/core";
import {
  checkFrameFolder,
  type FrameBuild,
  LICENSES_FILE,
  licensesPlugin,
  mediaStorageOrigins,
} from "@goodfellow-cms/core/node";
import { type Plugin, type Rolldown, build as viteBuild } from "vite";
import { writeAfter } from "./editor-bundle.js";
import { findEntry, type Manifest } from "./manifest.js";

const ENTRY = "virtual:goodfellow/plugin-frame";
const RESOLVED_ENTRY = `\0${ENTRY}`;

export interface PluginFrameOptions {
  root: string;
  base: string;
  outDir: string;
  /** The build that empties `outDir`, which this one can overlap but only writes after (`writeAfter()`). */
  after?: Promise<unknown>;
  /** Rebuilds as the plugin's code changes, as `goodfellow dev` does, calling `onBuilt` after each build. */
  watch?: { onBuilt: (error?: Error) => void };
}

/** A plugin's admin module as the bundler imports it: a package's export, or a path from the site's root. */
function adminModule(root: string, specifier: string): string {
  return specifier.startsWith("./") || specifier.startsWith("../") ? resolve(root, specifier) : specifier;
}

/**
 * Bundles a plugin's admin module into its frame: one classic script, like
 * the editor's frames, starting with `EDITOR_PRELUDE`, so it runs only
 * sandboxed, with the page `pluginFramePage()` writes beside it, whose Content
 * Security Policy reaches only the addresses the plugin declared, and the
 * notices of what it bundles (`LICENSES_FILE`), since serving it distributes
 * them. Built on its own, without the site's Vite plugins, since a plugin's
 * frame has nothing of the site's.
 */
export async function buildPluginFrame(
  plugin: GoodfellowPlugin,
  { root, base, outDir, after, watch }: PluginFrameOptions,
): Promise<{ url: string; close(): Promise<void> }> {
  if (!plugin.admin) throw new Error(`${plugin.name} has no admin module.`);
  // Its id names its folder, so a name that isn't a plugin's could write anywhere under the build.
  if (!isPluginName(plugin.name)) throw new Error(`${JSON.stringify(plugin.name)} isn't a plugin's name.`);
  const id = pluginId(plugin.name);
  const dir = `${PLUGINS_PATH}${id}/`;
  const manifestName = `${dir}manifest.json`;
  const entry: Plugin = {
    name: "goodfellow:plugin-frame",
    resolveId: (source) => (source === ENTRY ? RESOLVED_ENTRY : undefined),
    load: (source) => (source === RESOLVED_ENTRY ? pluginFrameEntry(adminModule(root, plugin.admin ?? "")) : undefined),
  };
  // Rebuilding while watching keeps the folder, so each build's check takes out what an earlier build left.
  let built: FrameBuild | undefined;
  let started = 0;
  const record: Plugin = {
    name: "goodfellow:plugin-frame-written",
    buildStart() {
      started = Date.now();
    },
    writeBundle(_options, bundle) {
      const written = Object.keys(bundle)
        .filter((file) => file.startsWith(dir))
        .map((file) => file.slice(dir.length));
      built = { written: new Set(written), since: started };
    },
  };
  const writePage = async () => {
    const manifestPath = join(outDir, manifestName);
    const manifest = JSON.parse(await readFile(manifestPath, "utf8")) as Manifest;
    if (!watch) await rm(manifestPath);
    const script = findEntry(manifest, "plugin");
    if (!script) throw new Error(`${plugin.title}'s admin frame is missing from the build.`);
    const stylesheets = Object.values(manifest)
      .map((chunk) => chunk.file)
      .filter((file) => file.endsWith(".css"));
    await mkdir(join(outDir, dir), { recursive: true });
    await writeFile(
      join(outDir, dir, "index.html"),
      pluginFramePage({
        permissions: plugin.permissions ?? {},
        scripts: [`${base}${script.file}`],
        stylesheets: stylesheets.map((file) => `${base}${file}`),
        licenses: `${base}${dir}${LICENSES_FILE}`,
        editor: Boolean(plugin.editor),
        // Where the site keeps media outside the repository, as the page is written, for its editor to show.
        ...(plugin.editor && { media: await mediaStorageOrigins(root) }),
      }),
    );
    // Nothing else the bundle wrote there may open as a page at the admin panel's address.
    await checkFrameFolder(join(outDir, dir), { ...(watch && built && { stale: built }) });
  };

  const output = await viteBuild({
    root,
    configFile: false,
    logLevel: "warn",
    plugins: [
      entry,
      licensesPlugin(plugin.title, `${dir}${LICENSES_FILE}`),
      ...(after ? [writeAfter(after)] : []),
      ...(watch ? [record] : []),
    ],
    base,
    ...(watch && { mode: "development" }),
    build: {
      outDir,
      emptyOutDir: false,
      copyPublicDir: false,
      assetsDir: dir.slice(0, -1),
      manifest: manifestName,
      cssCodeSplit: false,
      chunkSizeWarningLimit: 4096,
      ...(watch && { watch: {}, minify: false, sourcemap: true }),
      rolldownOptions: {
        input: { plugin: ENTRY },
        output: { format: "iife", banner: EDITOR_PRELUDE },
        onLog(level, log, handler) {
          if (log.code === "MODULE_LEVEL_DIRECTIVE") return;
          if (log.code === "EMPTY_IMPORT_META" && log.id?.includes("vite/preload-helper")) return;
          handler(level, log);
        },
      },
    },
  });

  const url = `${base}${dir}`;
  if (!watch) {
    await writePage();
    return { url, close: async () => {} };
  }
  const watcher = output as Rolldown.RolldownWatcher;
  // One build's page and check at a time, so none reads the folder while another takes files out of it.
  let queue = Promise.resolve();
  watcher.on("event", (event) => {
    if (event.code === "BUNDLE_END") {
      void event.result.close();
      queue = queue.then(() =>
        writePage().then(
          () => watch.onBuilt(),
          (error: Error) => watch.onBuilt(error),
        ),
      );
    } else if (event.code === "ERROR") {
      void event.result?.close();
      watch.onBuilt(event.error);
    }
  });
  return { url, close: () => watcher.close() };
}

/**
 * Plugins' frames in `goodfellow dev`, each built the first time it's asked
 * for, from the config as it is then, and rebuilt as its code changes.
 */
export function devPluginFrames(options: {
  root: string;
  outDir: string;
  plugins: () => Promise<readonly GoodfellowPlugin[]>;
  onError: (message: string) => void;
}) {
  const started = new Map<string, Promise<boolean>>();
  const closers: Array<() => Promise<void>> = [];
  const start = async (id: string): Promise<boolean> => {
    let plugins: readonly GoodfellowPlugin[];
    try {
      plugins = await options.plugins();
    } catch (error) {
      options.onError(`The site's plugins couldn't be read: ${(error as Error).message}`);
      return false;
    }
    const plugin = plugins.find((candidate) => pluginId(candidate.name) === id && candidate.admin);
    if (!plugin) return false;
    await new Promise<void>((done) => {
      buildPluginFrame(plugin, {
        root: options.root,
        base: "/",
        outDir: options.outDir,
        watch: {
          onBuilt(error) {
            if (error) options.onError(`${plugin.title}'s admin frame couldn't be built: ${error.message}`);
            done();
          },
        },
      }).then(
        (frame) => closers.push(frame.close),
        (error: Error) => {
          options.onError(`${plugin.title}'s admin frame couldn't be built: ${error.message}`);
          done();
        },
      );
    });
    return true;
  };
  return {
    /**
     * Builds a plugin's frame, by its id, if the config has it and it isn't built yet. Answers whether there is one.
     * Requests that arrive together share one build, since each starts a watcher; one for a plugin the config
     * doesn't have is asked again next time, as the config may have it by then.
     */
    ensure(id: string): Promise<boolean> {
      let ready = started.get(id);
      if (!ready) {
        ready = start(id);
        started.set(id, ready);
        void ready.then((found) => {
          if (!found && started.get(id) === ready) started.delete(id);
        });
      }
      return ready;
    },
    async close() {
      await Promise.all(closers.map((close) => close()));
    },
  };
}
