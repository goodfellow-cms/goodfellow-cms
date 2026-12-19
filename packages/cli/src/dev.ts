import { type FSWatcher, realpathSync, watch } from "node:fs";
import { readFile } from "node:fs/promises";
import type { IncomingMessage, ServerResponse } from "node:http";
import { join, resolve, sep } from "node:path";
import {
  ADMIN_PAGE_HEADERS,
  adminSiteForCopy,
  CONTENT_DIR,
  ContentError,
  type ContentSource,
  describedForCopy,
  findRedirect,
  findSitePage,
  loadSiteContent,
  MEDIA_DIR,
  PLUGINS_PATH,
  redirectPage,
  SITE_DESCRIPTION_PATH,
  SITE_HEADERS,
  shownContent,
  siteCopyFrom,
  TRAILING_SLASH_VARIABLE,
  todayIn,
} from "@goodfellow-cms/core";
import {
  builtSiteSource,
  fileSystemSource,
  handleDevApi,
  isAllowedDevHost,
  localFileStore,
  localRegistryDir,
  sendBuildFile,
} from "@goodfellow-cms/core/node";
import react from "@vitejs/plugin-react";
import { createServer, type Plugin, type ViteDevServer } from "vite";
import {
  ADMIN_ENTRY,
  adminEntryPlugin,
  adminHtml,
  DEV_ADMIN_SITE_PATH,
  EDITOR_PATH,
  EDITOR_REBUILT_EVENT,
} from "./admin-entry.js";
import { buildEditor } from "./editor-bundle.js";
import { sendFrameFile } from "./frame-files.js";
import { addHeaders, mediaFileHeaders, requestPath, setHeaders, staysInside } from "./host-headers.js";
import { type ClientModules, ISLANDS_DEV_URL, slashes } from "./islands.js";
import { devPluginFrames } from "./plugin-frames.js";
import {
  baseViteConfig,
  checkCustomCss,
  devUrl,
  findConfigFile,
  loadServerEntry,
  loadSourcedSite,
  type StylesEntries,
  sourcedIds,
  writeStylesEntries,
} from "./site.js";

export interface DevOptions {
  root?: string;
  port?: number;
}

const CONTENT_CHANGED = "goodfellow:content-changed";

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function errorPage(title: string, lines: string[]): string {
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title></head>
<body style="font-family:system-ui,sans-serif;max-width:48rem;margin:3rem auto;padding:0 1rem;line-height:1.5">
<h1 style="color:#b91c1c">${escapeHtml(title)}</h1><ul>${lines.map((line) => `<li><code>${escapeHtml(line)}</code></li>`).join("")}</ul>
</body></html>`;
}

/** Reloads site pages when content changes on disk. The admin panel doesn't listen, so saving never reloads the editor. */
const RELOAD_ON_CONTENT_CHANGE = `<script type="module">
import { createHotContext } from "/@vite/client";
createHotContext("/__goodfellow/reload").on("${CONTENT_CHANGED}", () => location.reload());
</script>`;

/**
 * Tells site pages to reload when content changes, after making Vite recompile
 * the site's CSS (Tailwind scans content/ for class names).
 *
 * content/ is hidden from Vite's own watcher on purpose: Tailwind's Vite plugin
 * reloads every open page when a file it scans changes, which would reload the
 * admin panel (and lose the editor's state) each time it publishes.
 */
function watchContent(server: ViteDevServer, root: string, styles: () => StylesEntries): void {
  const dir = join(root, CONTENT_DIR);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let watcher: FSWatcher | undefined;
  let closed = false;

  const changed = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      const { moduleGraph } = server.environments.client;
      for (const entry of [styles().site, styles().preview]) {
        for (const module of moduleGraph.getModulesByFile(entry) ?? []) moduleGraph.invalidateModule(module);
      }
      server.environments.client.hot.send({ type: "custom", event: CONTENT_CHANGED });
    }, 50);
  };

  // Watching breaks if folders are deleted while it scans them (for example when
  // content/ is replaced wholesale), so start again whenever it fails.
  const start = () => {
    if (closed) return;
    try {
      watcher = watch(dir, { recursive: true }, changed);
      watcher.on("error", () => {
        watcher?.close();
        changed();
        setTimeout(start, 250);
      });
    } catch {
      setTimeout(start, 250);
    }
  };
  start();

  server.httpServer?.once("close", () => {
    closed = true;
    clearTimeout(timer);
    watcher?.close();
  });
}

/** Globs for a folder and, if it's a link, the folder it links to. */
function watchedPaths(dir: string): string[] {
  const real = (() => {
    try {
      return realpathSync(dir);
    } catch {
      return dir;
    }
  })();
  // Globs take \ for an escape, so Windows' paths are written with forward slashes.
  return [...new Set([dir, real])].map((path) => `${slashes(path)}/**`);
}

const MEDIA_TYPES: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  svg: "image/svg+xml",
  ico: "image/x-icon",
  pdf: "application/pdf",
  mp3: "audio/mpeg",
  m4a: "audio/mp4",
  mp4: "video/mp4",
  webm: "video/webm",
};

/**
 * Serves `public/media/` straight from disk. Vite serves `public/` from a list
 * it keeps as files change, which misses files when the folder itself is
 * replaced (such as by switching branches), and uploads must show up at once.
 * With the headers builds give media (`SITE_HEADERS`, and SVGs sandboxed), since
 * an SVG opened here at the admin panel's address could otherwise use the
 * development API as the admin panel does; and only files in the folder once
 * links are followed, though the folder itself may be a link
 * (`goodfellow content link`).
 */
export function serveMedia(root: string) {
  const dir = resolve(root, MEDIA_DIR);
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    // Decoded once, as Vite reads it, so `/%6dedia/` is media here too, and never passed on to be served without
    // these headers.
    let pathname: string;
    try {
      pathname = decodeURIComponent(requestPath(req.url) ?? "");
    } catch {
      return next();
    }
    if (!pathname.startsWith("/media/")) return next();
    const file = resolve(dir, pathname.slice("/media/".length));
    // Anything outside the folder, through a link or `..`, is answered here, since Vite would serve it as it is.
    if (!file.startsWith(`${dir}${sep}`) || !(await staysInside(dir, file))) {
      res.statusCode = 404;
      res.end();
      return;
    }
    try {
      const data = await readFile(file);
      const extension = file.slice(file.lastIndexOf(".") + 1).toLowerCase();
      const headers = addHeaders(addHeaders(new Map(), SITE_HEADERS), mediaFileHeaders(file));
      addHeaders(headers, {
        "Content-Type": MEDIA_TYPES[extension] ?? "application/octet-stream",
        "Cache-Control": "no-cache",
      });
      setHeaders(res, headers);
      res.end(req.method === "HEAD" ? undefined : data);
    } catch {
      next();
    }
  };
}

/** How long the editor's frames stay as built before the admin panel reloads them. */
const REBUILT_DELAY = 300;

/** The editor's frames' bundle, which `goodfellow dev` rebuilds as the site's code changes. */
export interface DevEditor {
  outDir: string;
  /** Settles once the first build has finished, whether or not it worked. */
  ready: Promise<void>;
}

/**
 * Serves the editor's frames from their bundle, as `goodfellow build` writes
 * it: a classic script, which a frame sandboxed with `allow-scripts` alone can
 * load without the server letting other websites' sandboxed frames read it.
 */
export function serveEditor(editor: DevEditor) {
  const prefix = `/${EDITOR_PATH}`;
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const pathname = requestPath(req.url);
    if (!pathname?.startsWith(prefix)) return next();
    await editor.ready;
    // Only the frames' own folder, never the rest of the bundle's, such as its manifest.
    const folder = resolve(editor.outDir, EDITOR_PATH);
    let file: string;
    try {
      file = resolve(
        editor.outDir,
        decodeURIComponent(pathname === prefix ? `${prefix}index.html` : pathname).slice(1),
      );
    } catch {
      return next();
    }
    if (!file.startsWith(`${folder}${sep}`)) return next();
    if (!(await sendFrameFile(req, res, folder, file))) next();
  };
}

/**
 * Serves plugins' admin frames from their bundles, each built the first time
 * it's asked for (`devPluginFrames()`), as classic scripts like the editor's.
 */
export function servePluginFrames(frames: DevPluginFrames) {
  const prefix = `/${PLUGINS_PATH}`;
  return async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    if (req.method !== "GET" && req.method !== "HEAD") return next();
    const pathname = requestPath(req.url);
    if (!pathname?.startsWith(prefix)) return next();
    let file: string;
    let id: string;
    try {
      const rest = decodeURIComponent(pathname.slice(prefix.length));
      id = rest.split("/")[0] ?? "";
      file = resolve(frames.outDir, `${PLUGINS_PATH}${rest.endsWith("/") || rest === id ? `${id}/index.html` : rest}`);
    } catch {
      return next();
    }
    // Only that plugin's own folder, never another's, or the bundles' manifests beside them.
    const folder = resolve(frames.outDir, PLUGINS_PATH, id);
    if (!id || !file.startsWith(`${folder}${sep}`) || !(await frames.ensure(id))) return next();
    if (!(await sendFrameFile(req, res, folder, file))) next();
  };
}

export type DevPluginFrames = ReturnType<typeof devPluginFrames> & { outDir: string };

/** Serves the local backend's API, the admin panel at /admin, and pages rendered on request from the files on disk. */
function devPlugin(
  root: string,
  styles: () => StylesEntries,
  editor: DevEditor,
  pluginFrames: DevPluginFrames,
): Plugin {
  const store = localFileStore(root);
  const registryDir = localRegistryDir(root);
  return {
    name: "goodfellow:dev",
    configureServer(server: ViteDevServer) {
      watchContent(server, root, styles);
      // These run before Vite's own check of the address asked for, so they check it themselves.
      const allowedHosts = server.config.server.allowedHosts;
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (isAllowedDevHost(req.headers.host, allowedHosts)) return next();
        res.statusCode = 403;
        res.end();
      });
      server.middlewares.use(serveMedia(root));
      server.middlewares.use(serveEditor(editor));
      server.middlewares.use(servePluginFrames(pluginFrames));

      // Runs after Vite's own middleware, so modules, assets, and public/ files are served first.
      return () => {
        server.middlewares.use(async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
          if (req.url === DEV_ADMIN_SITE_PATH) {
            const { admin } = await loadServerEntry(server);
            res.setHeader("Content-Type", "application/json");
            res.setHeader("Cache-Control", "no-cache");
            res.end(JSON.stringify(adminSiteForCopy(admin(), siteCopyFrom(process.env))));
            return;
          }
          const tasks = {
            root,
            plugins: async () => (await loadServerEntry(server)).config.plugins ?? [],
            server: "goodfellow-dev" as const,
          };
          // Calendar files and feeds, as builds write them, from the content as it is now, with what sources give,
          // here and at the development API's own addresses alike.
          const sourcedSite = async (files: ContentSource) =>
            loadSourcedSite(server, root, (await loadServerEntry(server)).config, files);
          // An address that can't be read is answered here, before anything reads it.
          let url: URL;
          try {
            url = new URL(req.url ?? "/", "http://localhost");
          } catch {
            res.statusCode = 400;
            res.end();
            return;
          }
          if (await handleDevApi(store, req, res, { registryDir, tasks, allowedHosts, load: sourcedSite })) return;
          if (req.method !== "GET" && req.method !== "HEAD") return next();

          res.setHeader("Content-Type", "text/html; charset=utf-8");
          if (url.pathname === "/admin" || url.pathname === "/admin/") {
            // As hosts send it: no other website can frame it, or keep a window of it, while it writes to the site.
            setHeaders(res, addHeaders(addHeaders(new Map(), SITE_HEADERS), ADMIN_PAGE_HEADERS));
            // Content with a problem still opens the admin panel, which explains it.
            const sourced = await sourcedIds(server);
            const icon = await loadSiteContent(fileSystemSource(root), { sourced }).then(
              (content) => content.settings.favicon,
              () => undefined,
            );
            const html = adminHtml({ scripts: [`/@id/__x00__${ADMIN_ENTRY}`], ...(icon && { icon }) });
            res.end(await server.transformIndexHtml("/admin", html));
            return;
          }
          if (url.pathname === `/${SITE_DESCRIPTION_PATH}`) {
            const { describe } = await loadServerEntry(server);
            res.setHeader("Content-Type", "application/json");
            res.setHeader("Cache-Control", "no-cache");
            res.end(JSON.stringify(describedForCopy(describe(), siteCopyFrom(process.env)), null, 2));
            return;
          }
          // One that can't be made, such as when a collection's source can't be read, answers as a failure, said here,
          // never as a file that isn't there, as the development API does in next dev.
          const logError = (message: string) => server.config.logger.error(message, { timestamp: true });
          if (await sendBuildFile(builtSiteSource(root), url.pathname, res, sourcedSite, logError)) return;
          if (/\.[a-z0-9]+$/i.test(url.pathname)) {
            // Old addresses such as /news.html send visitors on, as the built site's pages there do.
            // The files alone, without what sources give, which no redirect needs, or the item files they replace.
            const sourced = await sourcedIds(server);
            const content = await loadSiteContent(builtSiteSource(root), { sourced }).then(
              shownContent,
              () => undefined,
            );
            const redirect = content && findRedirect(content, url.pathname);
            if (content && redirect) return void res.end(redirectPage(content, redirect.to));
            return next();
          }

          try {
            // As a build now would show the site: pages and items scheduled for later are left out.
            const { config, renderPage } = await loadServerEntry(server);
            const content = shownContent(await loadSourcedSite(server, root, config, builtSiteSource(root)));
            const match = findSitePage(content, todayIn(content.settings.timeZone), config.blocks, url.pathname);
            // Pages win over redirects, as in builds.
            const redirect = (!match || match.status === 404) && findRedirect(content, url.pathname);
            if (redirect) {
              res.end(redirectPage(content, redirect.to));
              return;
            }
            if (!match) {
              res.statusCode = 404;
              res.end(errorPage("Page not found", [`No page is stored for ${url.pathname}.`]));
              return;
            }
            const html = await renderPage(content, match.page, {
              stylesheets: [`${devUrl(root, styles().site)}?direct`],
              islands: { script: ISLANDS_DEV_URL },
              development: true,
              root,
            });
            res.statusCode = match.status;
            if (match.status === 404) {
              // Says which address wasn't found, since the site's own "not found" page doesn't.
              server.config.logger.warn(`Page not found: ${JSON.stringify(url.pathname)}`, { timestamp: true });
            }
            const transformed = await server.transformIndexHtml(url.pathname, html);
            // Before the page's own end, never a `</body>` written in its content, such as in a code sample.
            const end = transformed.lastIndexOf("</body>");
            res.end(
              end === -1
                ? `${transformed}${RELOAD_ON_CONTENT_CHANGE}`
                : `${transformed.slice(0, end)}${RELOAD_ON_CONTENT_CHANGE}${transformed.slice(end)}`,
            );
          } catch (error) {
            res.statusCode = 500;
            if (error instanceof ContentError) {
              res.end(
                errorPage(
                  "Some content files have problems",
                  error.problems.map((p) => `${p.file}: ${p.message}`),
                ),
              );
            } else {
              const err = error as Error;
              server.ssrFixStacktrace(err);
              res.end(errorPage("The page couldn't be rendered", [err.stack ?? err.message]));
            }
          }
        });
      };
    },
  };
}

/** Starts the development server, with the admin panel at /admin. Resolves once it's listening. */
export async function dev(options: DevOptions = {}): Promise<ViteDevServer> {
  const root = resolve(options.root ?? ".");
  // Before anything starts, so nothing is left running when it stops.
  await checkCustomCss(root);
  const configFile = findConfigFile(root);
  let styles: StylesEntries | undefined;
  const getStyles = () => {
    if (!styles) throw new Error("The development server isn't ready yet.");
    return styles;
  };

  const modules: ClientModules = new Map();
  const base = baseViteConfig(root, configFile, modules);

  // The editor's frames are bundled as builds bundle them, and rebuilt as the site's code changes.
  let server: ViteDevServer | undefined;
  let built: () => void = () => {};
  let builds = 0;
  let reload: ReturnType<typeof setTimeout> | undefined;
  const editor: DevEditor = {
    outDir: join(root, "node_modules/.goodfellow/editor"),
    ready: new Promise<void>((resolve) => {
      built = resolve;
    }),
  };
  const bundle = await buildEditor(base, adminEntryPlugin(configFile, { mode: "dev", previewStylesheet: "" }), {
    base: "/",
    outDir: editor.outDir,
    watch: {
      onStart() {
        clearTimeout(reload);
      },
      onBuilt(error) {
        builds += 1;
        built();
        if (error) server?.config.logger.error(`The editor's frames couldn't be built: ${error.message}`);
        // A change such as adding a block writes several files, which can take several builds: the frames
        // reload once, after the last.
        else if (builds > 1) {
          reload = setTimeout(() => server?.ws.send({ type: "custom", event: EDITOR_REBUILT_EVENT }), REBUILT_DELAY);
        }
      },
    },
  });

  // Plugins' admin frames, each bundled the first time it's asked for, from the config as it is then.
  const pluginOutDir = join(root, "node_modules/.goodfellow/plugins");
  const pluginFrames: DevPluginFrames = {
    ...devPluginFrames({
      root,
      outDir: pluginOutDir,
      plugins: async () => (server ? ((await loadServerEntry(server)).config.plugins ?? []) : []),
      onError: (message) => server?.config.logger.error(message),
    }),
    outDir: pluginOutDir,
  };

  server = await createServer({
    ...base,
    appType: "custom",
    logLevel: "info",
    server: {
      port: options.port ?? 4321,
      strictPort: options.port !== undefined,
      // content/ is watched separately by watchContent(), and media is served by serveMedia(). Vite
      // mustn't watch either: Tailwind's plugin reloads every open page when a file it scans changes,
      // which would reload the admin panel in the middle of publishing.
      // Where content kept in a repository of its own is linked in (`goodfellow content link`), Vite sees the
      // repository's own folders too.
      watch: { ignored: [CONTENT_DIR, MEDIA_DIR].flatMap((dir) => watchedPaths(join(root, dir))) },
    },
    // Finds the packages the site's blocks use in the browser when the server starts, rather than when a page with
    // Client Components first loads them, which reloads the page. The admin panel's WordPress import loads its HTML
    // parser only when it's opened, which would reload it in the middle of an import.
    optimizeDeps: { entries: [configFile], include: ["react-dom/client", "@goodfellow-cms/core > htmlparser2"] },
    plugins: [
      react(),
      ...(base.plugins ?? []),
      adminEntryPlugin(configFile, {
        mode: "dev",
        get previewStylesheet() {
          return `${devUrl(root, getStyles().preview)}?direct`;
        },
      }),
      devPlugin(root, getStyles, editor, pluginFrames),
    ],
  });
  const closeServer = server.close.bind(server);
  server.close = async () => {
    await bundle.close();
    await pluginFrames.close();
    await closeServer();
  };

  const { config } = await loadServerEntry(server);
  // Pages' full addresses end as the config says, as in builds, unless the environment says otherwise.
  process.env[TRAILING_SLASH_VARIABLE] ||= String(config.trailingSlash ?? true);
  styles = await writeStylesEntries(root, config);
  await server.listen();
  server.printUrls();
  server.config.logger.info(`  ➜  Admin:   ${server.resolvedUrls?.local[0] ?? "/"}admin`);
  return server;
}
