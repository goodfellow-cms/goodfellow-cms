import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { access, mkdir, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve } from "node:path";
import {
  absoluteUrl,
  allPages,
  CALENDARS_DIR,
  CLOUDFLARE_REDIRECTS_PATH,
  type ContentSource,
  calendarFiles,
  calendarStamp,
  cloudflareRedirects,
  dueContent,
  EDITOR_PRELUDE,
  editorPolicy,
  FEEDS_DIR,
  feedFiles,
  type GoodfellowConfig,
  hasLanguages,
  isMembersOnly,
  llmsTxt,
  loadSourcedContent,
  membersPages,
  type Page,
  type PluginTaskRequest,
  parseSiteDescription,
  pathLanguage,
  pluginId,
  type Redirect,
  redirectFiles,
  rootRobotsUrl,
  type SelfHostedResult,
  SITE_DESCRIPTION_PATH,
  type SiteContent,
  type SiteProblem,
  sealTaskAnswer,
  shownContent,
  siteLanguages,
  sitePages,
  TASK_RESULT_FILE,
  type TaskAnswer,
  type TaskResultFile,
  taskRequestProblem,
  todayIn,
} from "@goodfellow-cms/core";
import {
  type BuiltPage as CheckedPage,
  checkBuiltPagesKept,
  type KeptChecks,
  readChecksRecord,
  writeChecksRecord,
} from "@goodfellow-cms/core/accessibility";
import { CONTENT_API_DIR } from "@goodfellow-cms/core/content-api";
import {
  BUILD_DATES_DIR,
  buildCacheDir,
  builtSiteSource,
  guardBuiltSite,
  type ImageResizer,
  type ImageSizesResult,
  readMediaHashes,
  reportedDate,
  runPluginBuildSteps,
  runPluginTask,
  type SharpModule,
  selfHostFonts,
  sharpImageResizer,
  sitePluginsApart,
  sourceDate,
  taskSecretsFrom,
  writeBuildRecord,
  writeImageSizes,
  writeSiteHeaders,
} from "@goodfellow-cms/core/node";
import type { PageRender } from "@goodfellow-cms/core/shadcn";
import { bundleEditorFrames } from "./editor-frames.js";
import { DIST_DIR_RECORD, IMAGE_SIZES_MARK, SITE_SERVING, type SiteServing } from "./image-sizes-mark.js";
import {
  buildPluginFrames,
  configHasPlugins,
  loadCollectionSources,
  loadSiteConfig,
  loadSiteFiles,
  loadSiteModule,
  sourcedCollectionIds,
} from "./plugins.js";

export { EDITOR_FRAMES_PAGE, EDITOR_FRAMES_PATH } from "./editor-frames-path.js";
export { NEXT_SITE_FILES, nextSiteFiles, siteFilesRecord } from "./site-files.js";

const loaded = new Map<string, Promise<SiteContent>>();

/**
 * The site as it's loaded for an export: from its files, with its collections'
 * sources read in where its config names any (`loadCollectionSources()`).
 * Loaded once a process for each site, as its sources are read once, so the
 * steps of `goodfellow-next finish` all show the same site, and a source's
 * warnings are given once; one that fails to load is loaded again by the next
 * step.
 */
function loadedSite(root: string): Promise<SiteContent> {
  const dir = resolve(root);
  let site = loaded.get(dir);
  if (!site) {
    site = loadSourcedContent(builtSiteSource(dir), loadCollectionSources(dir));
    loaded.set(dir, site);
    site.catch(() => loaded.delete(dir));
  }
  return site;
}

/**
 * How `goodfellow-next due` loads the site: as `goodfellow-next finish`
 * does, with its collections' sources read in, so their items' schedules come
 * due and the item files they replace don't. Where the config names no
 * sources, the files alone. The config is loaded whatever its text says, since
 * it can name its collections in any way JavaScript allows. A source
 * that can't be read here, as where the hourly check has none of its secrets,
 * leaves its collection's items out, saying so, rather than fail every check.
 */
export async function dueSite(files: ContentSource, root = process.cwd()): Promise<SiteContent> {
  const dir = resolve(root);
  return dueContent(files, await sourcedCollectionIds(dir), () => loadCollectionSources(dir));
}

/** The site as an export shows it (`loadedSite()`), without what its schedules hide. */
async function exportedSite(root: string): Promise<SiteContent> {
  return shownContent(await loadedSite(root));
}

/**
 * Writes the calendar files of the site's collections of events into the
 * export, as `goodfellow build` does: Next.js has no route for them. Returns
 * how many it wrote.
 */
export async function writeCalendarFiles(outDir: string, root = process.cwd()): Promise<number> {
  // Events are stamped with when each calendar file last changed, by the files or by its events' schedules that came
  // due (read from the site as loaded, which still has hidden items), so exporting the same files in a year writes the
  // same ones.
  const now = new Date();
  const site = await loadedSite(root);
  const stamp = calendarStamp(site, sourceDate(root), now);
  const files = calendarFiles(shownContent(site, now), now, { ...(stamp && { stamp }) });
  for (const file of files) {
    const target = join(outDir, file.path.slice(1));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.content);
  }
  return files.length;
}

/**
 * Writes the feeds of the site's collections into the export, as `goodfellow
 * build` does. Returns how many it wrote: none without the site's address.
 */
export async function writeFeedFiles(outDir: string, root = process.cwd()): Promise<number> {
  const files = feedFiles(await exportedSite(root));
  for (const file of files) {
    const target = join(outDir, file.path.slice(1));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.content);
  }
  return files.length;
}

const LLMS_TXT_RECORD = "node_modules/.goodfellow/generated-llms-txt";

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

type LlmsRecord = Record<string, string | string[]>;

async function readLlmsRecord(dir: string): Promise<LlmsRecord> {
  try {
    const parsed = JSON.parse(await readFile(join(dir, LLMS_TXT_RECORD), "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as LlmsRecord) : {};
  } catch {
    return {};
  }
}

function ownsDigest(entry: string | string[] | undefined, digest: string): boolean {
  if (typeof entry === "string") return entry === digest;
  return Array.isArray(entry) && entry.includes(digest);
}

async function saveLlmsRecord(dir: string, record: LlmsRecord): Promise<void> {
  const path = join(dir, LLMS_TXT_RECORD);
  await mkdir(dirname(path), { recursive: true });
  await writeFile(path, `${JSON.stringify(record)}\n`);
}

/**
 * Writes `/llms.txt` into the export, as `goodfellow build` does, unless the
 * site provides its own custom `llms.txt`. Tracks generated files by digest so
 * repeated server builds refresh them when pages change and remove them when
 * generation no longer applies, while preserving custom or hand-edited files.
 */
export async function writeLlmsTxt(outDir: string, root = process.cwd()): Promise<boolean> {
  const dir = resolve(root);
  const target = resolve(outDir, "llms.txt");
  const key = relative(dir, target);
  const record = await readLlmsRecord(dir);
  let ownedDigest: string | undefined;
  try {
    const existing = await readFile(target, "utf8");
    const digest = sha256(existing);
    if (!ownsDigest(record[key], digest)) return false;
    ownedDigest = digest;
  } catch {
    // Not present yet.
  }
  const config = await loadSiteConfig(dir);
  const content = await exportedSite(dir);
  const pages = sitePages(content, todayIn(content.settings.timeZone), config.blocks);
  const txt = llmsTxt(content, pages);
  if (!txt) {
    if (ownedDigest !== undefined) {
      // Forget the file before removing it, so a failure to save the record can't leave it claiming a digest that a
      // hand-written llms.txt could later match.
      delete record[key];
      await saveLlmsRecord(dir, record);
      await rm(target, { force: true });
    }
    return false;
  }
  const nextDigest = sha256(txt);
  // Record the new digest alongside any existing owned digest before replacing the target, so a failure before the
  // file is swapped in leaves the old generated file still recognized as generated.
  record[key] = ownedDigest && ownedDigest !== nextDigest ? [ownedDigest, nextDigest] : [nextDigest];
  await saveLlmsRecord(dir, record);
  await mkdir(dirname(target), { recursive: true });
  // Written beside the target and renamed over it, so the file is always the old one or the new one, never part of
  // one, whose digest no record would hold.
  const temporary = `${target}.${randomUUID()}.tmp`;
  try {
    await writeFile(temporary, txt);
    await rename(temporary, target);
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
  if (ownedDigest && ownedDigest !== nextDigest) {
    record[key] = [nextDigest];
    // The new file is in place; a record still holding the old digest too only matters if someone writes those exact
    // bytes back by hand, so a failure here is reported rather than failing the build.
    await saveLlmsRecord(dir, record).catch((error: unknown) => {
      console.warn(`Couldn't update ${LLMS_TXT_RECORD}: ${error instanceof Error ? error.message : String(error)}`);
    });
  }
  return true;
}

/**
 * The addresses of the pages a static export publishes that are marked for
 * members only, which it has no server to keep to them, for `buildNotes()`.
 */
export async function exportedMembersPages(root = process.cwd()): Promise<string[]> {
  const content = await exportedSite(root);
  return membersPages(content, allPages(content)).map((page) => page.path);
}

/**
 * Writes the content API (`/api/`) into the export, as `goodfellow build`
 * does: the site's content as JSON, each page as it's shown, prepared in Node
 * with the site's config as `goodfellow build` prepares it, so both write the
 * same files. Returns how many pages it has, or `undefined` where the
 * config's `api` is `false`.
 */
export async function writeContentApi(outDir: string, root = process.cwd()): Promise<number | undefined> {
  const dir = resolve(root);
  const config = await loadSiteConfig(dir);
  if (config.api === false) return undefined;
  const { contentApi } = await import("@goodfellow-cms/react/server");
  const content = await exportedSite(dir);
  const pages = sitePages(content, todayIn(content.settings.timeZone), config.blocks);
  const files = await contentApi(config, content, pages, {
    base: await exportBasePath(dir),
    media: await readMediaHashes(dir),
  });
  await rm(join(outDir, CONTENT_API_DIR), { recursive: true, force: true });
  for (const file of files) {
    const target = join(outDir, file.path.slice(1));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.content);
  }
  return pages.length;
}

/**
 * The folders the calendar files and feeds go in: `calendars/` and `feeds/`,
 * and on a site in several languages, the same under each other language's
 * code, such as `es/feeds/`.
 */
export async function buildFileFolders(root = process.cwd()): Promise<string[]> {
  const { settings } = await loadSiteFiles(root);
  return siteLanguages(settings).flatMap((language) =>
    [CALENDARS_DIR, FEEDS_DIR].map((dir) => `${language.prefix.slice(1)}${language.prefix ? "/" : ""}${dir}`),
  );
}

/** The folder `next build` wrote into, as `withGoodfellow()` recorded it: the config's `distDir`, or `.next`. */
export async function nextDistDir(root = process.cwd()): Promise<string> {
  const recorded = await readFile(join(root, DIST_DIR_RECORD), "utf8").catch(() => "");
  return join(root, recorded.trim() || ".next");
}

const NEXT_CONFIG_FILES = ["next.config.ts", "next.config.mts", "next.config.mjs", "next.config.js"];

/** What `siteServing()` read, by site, since loading `next.config.ts` bundles it. */
const servings = new Map<string, Promise<SiteServing | undefined>>();

/**
 * How Next.js serves the site, as `withGoodfellow()` says in `next.config.ts`
 * (`SITE_SERVING`), read without building, for `goodfellow-next finish`
 * before a build that writes no `.next/`, such as vinext's; `undefined` where
 * the config isn't `withGoodfellow()`'s or can't be loaded.
 */
export function siteServing(root = process.cwd()): Promise<SiteServing | undefined> {
  const site = resolve(root);
  let serving = servings.get(site);
  if (!serving) {
    serving = (async () => {
      const file = NEXT_CONFIG_FILES.map((name) => join(site, name)).find((path) => existsSync(path));
      if (!file) return undefined;
      try {
        const config = (await loadSiteModule(site, file)).default as { [SITE_SERVING]?: SiteServing } | undefined;
        return config?.[SITE_SERVING];
      } catch {
        return undefined;
      }
    })();
    servings.set(site, serving);
  }
  return serving;
}

/**
 * The `basePath` the export was built with, which Next.js records in
 * `.next/routes-manifest.json`, or, before a build, `next.config.ts`'s (`siteServing()`).
 */
async function exportBasePath(root: string): Promise<string> {
  try {
    const manifest = JSON.parse(await readFile(join(await nextDistDir(root), "routes-manifest.json"), "utf8")) as {
      basePath?: unknown;
    };
    return typeof manifest.basePath === "string" ? manifest.basePath : "";
  } catch {
    return (await siteServing(root))?.basePath ?? "";
  }
}

/**
 * Whether the export's pages end their addresses with `/`, as Next.js's
 * `trailingSlash` says, which Next.js records in
 * `.next/required-server-files.json`, or, before a build, `next.config.ts`
 * says (`siteServing()`). `true` where neither can be read, as
 * `withGoodfellow()` sets it.
 */
export async function exportTrailingSlash(root = "."): Promise<boolean> {
  try {
    const files = JSON.parse(await readFile(join(await nextDistDir(root), "required-server-files.json"), "utf8")) as {
      config?: { trailingSlash?: unknown };
    };
    return files.config?.trailingSlash !== false;
  } catch {
    return (await siteServing(root))?.trailingSlash ?? true;
  }
}

/** What `writePluginFiles()` wrote and ran. */
export interface PluginFilesWritten {
  /** The plugins whose admin frames were written. */
  frames: string[];
  /** The build steps that ran, as `plugin: step`. */
  steps: string[];
}

/**
 * Plugins' parts that builds make: each plugin's admin frame, beside the
 * editor's frames at `admin/plugins/<id>/`, and its build steps, each in a
 * process of its own held to what the plugin declared. Into a static export
 * (`outDir`), or a full-stack site's `public/`, where `next start` serves
 * them. The config is loaded outside Next.js only when it lists plugins.
 */
export async function writePluginFiles(outDir: string, root = process.cwd()): Promise<PluginFilesWritten> {
  const site = resolve(root);
  if (!(await configHasPlugins(site))) return { frames: [], steps: [] };
  const config = await loadSiteConfig(site);
  const base = `${await exportBasePath(site)}/`;
  const dir = resolve(site, outDir);
  const frames = await buildPluginFrames(config.plugins, { root: site, outDir: dir });
  const steps = await runPluginBuildSteps({
    root: site,
    outDir: dir,
    base,
    plugins: config.plugins ?? [],
    onStep: (step) => console.log(`Running ${step.title}, from ${step.plugin}…`),
  });
  return { frames, steps: steps.map((step) => `${step.plugin}: ${step.title}`) };
}

async function exists(path: string): Promise<boolean> {
  return access(path).then(
    () => true,
    () => false,
  );
}

/** What `writeFontFiles()` did, for `buildNotes()`. */
export interface FontsWritten {
  fonts?: SelfHostedResult;
  robotsElsewhere?: string;
  sitemap?: string;
}

/**
 * Copies the site's Google Fonts into the export and points its pages at
 * them, as `goodfellow build` does (`selfHostFonts()`), with the export's base
 * path, and says where search engines read `robots.txt` for a site in a
 * subfolder (`rootRobotsUrl()`).
 */
export async function writeFontFiles(outDir: string, root = process.cwd()): Promise<FontsWritten> {
  const { settings } = await loadSiteFiles(root);
  const fonts = await selfHostFonts(outDir, settings.theme, {
    base: await exportBasePath(root),
    // Their files come from the cache in Next.js's own folder where an earlier build kept them, as photos' copies do.
    cache: join(buildCacheDir(resolve(root), join(await nextDistDir(resolve(root)), "cache/goodfellow")), "fonts"),
  });
  const robotsElsewhere = rootRobotsUrl(settings.url);
  return {
    ...(fonts && { fonts }),
    ...(robotsElsewhere && { robotsElsewhere }),
    ...(settings.url && { sitemap: absoluteUrl(settings.url, "/sitemap.xml") }),
  };
}

/**
 * Writes the build record (`goodfellow-build.json`) into the export, as
 * `goodfellow build` does, from the dates the processes that rendered its
 * pages wrote into `.next/` (see `withGoodfellow()`). Returns when the site
 * stops being current, if it does.
 */
export async function writeBuildRecordFile(outDir: string, root = process.cwd()): Promise<string | undefined> {
  const dir = resolve(root);
  // With sourced items' schedules, which say when the site next changes, as the export's own pages had them.
  const content = await loadedSite(dir);
  const date = await reportedDate(join(await nextDistDir(dir), BUILD_DATES_DIR));
  const record = await writeBuildRecord(outDir, { root: dir, content, now: new Date(), ...(date && { date }) });
  return record.currentUntil;
}

/** What `writeRedirectFiles()` wrote. */
export interface RedirectsWritten {
  /** How many pages at old addresses. */
  pages: number;
  /** How many redirects didn't fit in Cloudflare Pages' `_redirects`, and are left to their pages. */
  cloudflareLeft: number;
}

/**
 * Writes a page at each of the site's old addresses that sends visitors on, as
 * `goodfellow build` does, and the same redirects in `_redirects` for
 * Cloudflare Pages, which sends them itself. Pages win: an address the export
 * has a page at keeps it.
 */
export async function writeRedirectFiles(outDir: string, root = process.cwd()): Promise<RedirectsWritten> {
  const dir = resolve(root);
  const content = await exportedSite(dir);
  const base = await exportBasePath(dir);
  const files = redirectFiles(content, { taken: allPages(content).map((page) => page.path), base });
  const written: Redirect[] = [];
  for (const file of files) {
    const target = join(outDir, file.path.slice(1));
    // Next.js writes pages as `about.html`, such as ones blocks add.
    const page = join(outDir, `${file.path.replace(/\/index\.html$/, "")}.html`);
    if ((await exists(target)) || (await exists(page))) continue;
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, file.content);
    written.push(file);
  }
  const cloudflare = cloudflareRedirects(written, base, content.settings.trailingSlash !== false);
  const redirects = join(outDir, CLOUDFLARE_REDIRECTS_PATH.slice(1));
  // A site's own public/_redirects stays as it is.
  if (cloudflare.file && !(await exists(redirects))) await writeFile(redirects, cloudflare.file.content);
  return { pages: written.length, cloudflareLeft: cloudflare.left };
}

/**
 * Writes the smaller copies of the media library's photos that the export's
 * pages list in their `srcset` (`writeImageSizes()`), with sharp, where
 * `next build` said they list them (`IMAGE_SIZES_MARK`): a static export
 * whose images Next.js doesn't optimize. `undefined` where they don't.
 */
export async function writeImageFiles(outDir: string, root = process.cwd()): Promise<ImageSizesResult | undefined> {
  const dir = resolve(root);
  const dist = await nextDistDir(dir);
  if (!(await exists(join(dist, IMAGE_SIZES_MARK)))) return undefined;
  const resizer = await sharpResizer();
  // Those an earlier build made come from the cache in Next.js's own, which hosts and the starters' workflows keep.
  return writeImageSizes(dir, outDir, {
    ...(resizer && {
      resize: resizer.resize,
      cache: { dir: join(buildCacheDir(dir, join(dist, "cache/goodfellow")), "images"), key: resizer.key },
    }),
  });
}

/** Makes the copies with sharp (`sharpImageResizer()`), unless it can't load here. */
async function sharpResizer(): Promise<{ resize: ImageResizer; key: string } | undefined> {
  try {
    const { default: sharp } = await import("sharp");
    return sharpImageResizer(sharp as unknown as SharpModule);
  } catch {
    return undefined;
  }
}

/**
 * Adds Cloudflare Pages' header rules for every site to the export's
 * `_headers`, as `goodfellow build` does (`writeSiteHeaders()`), from the
 * admin address and broker the exported `goodfellow-site.json` names.
 */
export async function writeExportHeaders(outDir: string, root = process.cwd()): Promise<void> {
  const text = await readFile(join(outDir, SITE_DESCRIPTION_PATH), "utf8").catch(() => undefined);
  const parsed = text === undefined ? undefined : parseSiteDescription(text);
  const description = parsed?.ok ? parsed.description : undefined;
  await writeSiteHeaders(outDir, {
    base: `${await exportBasePath(resolve(root))}/`,
    ...(description?.admin && { admin: description.admin }),
    ...(description?.broker && { broker: description.broker }),
  });
}

/**
 * For a site with an admin address (its config's `admin`, which the exported
 * `goodfellow-site.json` carries), puts the guard first in every page of the
 * export and adds Cloudflare Pages' header rules, as `goodfellow build` does.
 * Run it last, once every page is written. Returns how many pages it guarded,
 * or `undefined` for a site without an admin address.
 */
export async function guardExport(outDir: string, root = process.cwd()): Promise<number | undefined> {
  const text = await readFile(join(outDir, SITE_DESCRIPTION_PATH), "utf8").catch(() => undefined);
  const parsed = text === undefined ? undefined : parseSiteDescription(text);
  const admin = parsed?.ok ? parsed.description.admin : undefined;
  if (!admin) return undefined;
  const dir = resolve(root);
  const content = await loadSiteFiles(dir);
  return guardBuiltSite(outDir, {
    admin,
    ...(parsed?.ok && parsed.description.broker && { broker: parsed.description.broker }),
    siteUrl: content.settings.url,
    base: `${await exportBasePath(dir)}/`,
  });
}

/**
 * Puts a static export's prefetch files where the browser asks for them.
 * Next.js names each after its segment path with `/` turned into `.`
 * (`__next.$oc$path.__PAGE__.txt`), but on Windows the path has `\` instead, so
 * the export writes folders (`__next.$oc$path/__PAGE__.txt`), and every
 * prefetch is "not found". Returns how many files it moved; none elsewhere.
 */
export async function fixSegmentFiles(outDir: string): Promise<number> {
  let moved = 0;
  async function visit(dir: string) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name === "_next") continue;
      const path = join(dir, entry.name);
      if (!entry.name.startsWith("__next.")) {
        await visit(path);
        continue;
      }
      for (const file of await readdir(path, { recursive: true, withFileTypes: true })) {
        if (!file.isFile()) continue;
        const source = join(file.parentPath, file.name);
        const parts = relative(path, source).split(/[\\/]/);
        await rename(source, join(dir, [entry.name, ...parts].join(".")));
        moved++;
      }
      await rm(path, { recursive: true, force: true });
    }
  }
  await visit(outDir);
  return moved;
}

/** Where the editor's frames' page is in an export, and in a full-stack site's build. */
export const EDITOR_PAGES = ["admin/editor/index.html", "admin/editor.html"];

function scriptHash(text: string): string {
  return `sha256-${createHash("sha256").update(text).digest("base64")}`;
}

/**
 * Gives the editor's frames' page (`app/admin/editor/`) its Content Security
 * Policy and first script, which removes WebRTC, as the first things in its
 * head, so they apply before anything Next.js put there. The policy runs only
 * the site's own scripts, Next.js's inline ones by their hashes, and fetches
 * nothing (`editorPolicy()`). Returns whether it found the page.
 */
export async function writeEditorPolicy(dir: string): Promise<boolean> {
  let found = false;
  for (const name of EDITOR_PAGES) {
    const file = join(dir, name);
    const html = await readFile(file, "utf8").catch(() => undefined);
    if (html === undefined || html.includes('http-equiv="Content-Security-Policy"')) continue;
    const inline = [...html.matchAll(/<script(?![^>]*\ssrc=)[^>]*>([\s\S]*?)<\/script>/g)].map(
      (match) => match[1] ?? "",
    );
    const policy = editorPolicy({ scriptHashes: [EDITOR_PRELUDE, ...inline].map(scriptHash), blobScripts: true });
    const head = `<meta http-equiv="Content-Security-Policy" content="${policy}"/><script>${EDITOR_PRELUDE}</script>`;
    await writeFile(
      file,
      html.replace(/<head([^>]*)>/, (open) => `${open}${head}`),
    );
    found = true;
  }
  return found;
}

/** Says a page's language on its `<html>`, in place of the root layout's. */
function withPageLanguage(html: string, language: string): string {
  return html.replace(/<html\b([^>]*?)\slang="[^"]*"/, `<html$1 lang="${language}"`);
}

/**
 * On a site in several languages, puts each page's language on its `<html>`,
 * which Next.js's root layout, shared by every page, says is the main one:
 * in a static export's pages (`outDir`), or, without one, in the pages a
 * full-stack site's `next build` rendered ahead. Returns how many it changed.
 */
export async function writePageLanguages(outDir: string | undefined, root = process.cwd()): Promise<number> {
  const dir = resolve(root);
  const { settings } = await loadSiteFiles(dir);
  if (!hasLanguages(settings)) return 0;
  const base = outDir ?? join(await nextDistDir(dir), "server/app");
  // Before a build, or after one that writes no .next/, such as vinext's, there's nothing rendered to mark.
  if (!existsSync(base)) return 0;
  const files = (await readdir(base, { recursive: true }))
    .map((file) => file.split("\\").join("/"))
    .filter((file) => file.endsWith(".html") && !/^(admin|_next|pagefind)\//.test(file));
  let changed = 0;
  for (const file of files) {
    const path = `/${file.replace(/(^|\/)index\.html$/, "").replace(/\.html$/, "")}`.replace(/\/$/, "") || "/";
    const html = await readFile(join(base, file), "utf8");
    const fixed = withPageLanguage(html, pathLanguage(settings, path));
    if (fixed === html) continue;
    await writeFile(join(base, file), fixed);
    changed++;
  }
  return changed;
}

/**
 * Bundles a full-stack site's editor frames into `<outDir>/admin/editor/frames/`,
 * such as its `public/`, from the site's code alone, as `next dev` bundles
 * them, so it needs nothing `next build` writes, with what Next.js would give
 * their code of `process.env`: the site's base path and how its addresses end.
 */
export async function writeEditorFrames(outDir: string, root = process.cwd()): Promise<string> {
  const site = resolve(root);
  return bundleEditorFrames(outDir, site, {
    GOODFELLOW_BASE_PATH: await exportBasePath(site),
    GOODFELLOW_TRAILING_SLASH: String(await exportTrailingSlash(site)),
  });
}

/** A page `next build` rendered ahead: its address on the site, and its HTML. */
export interface BuiltPage {
  url: string;
  html: string;
}

/**
 * The pages `next build` rendered ahead for a full-stack site (`withGoodfellow(config,
 * { server: true })`), at their addresses on the site, without its base path, as the
 * Search block looks them up. Next.js lists them in `.next/prerender-manifest.json`
 * and keeps their HTML in `.next/server/app/`. The admin panel and Next.js's own pages are left out.
 */
export async function builtPages(root = process.cwd()): Promise<BuiltPage[]> {
  const next = await nextDistDir(resolve(root));
  const manifest = JSON.parse(await readFile(join(next, "prerender-manifest.json"), "utf8")) as {
    routes?: Record<string, unknown>;
  };
  const settings = JSON.parse(await readFile(join(next, "required-server-files.json"), "utf8")) as {
    config?: { trailingSlash?: boolean };
  };
  const trailingSlash = settings.config?.trailingSlash === true;
  const pages: BuiltPage[] = [];
  for (const route of Object.keys(manifest.routes ?? {})) {
    if (route.startsWith("/_") || route === "/admin" || route.startsWith("/admin/")) continue;
    const file = join(next, "server/app", `${route === "/" ? "/index" : route}.html`);
    // Routes that aren't pages, such as robots.txt, have no HTML.
    if (!(await exists(file))) continue;
    const url = route === "/" ? "/" : trailingSlash ? `${route}/` : route;
    pages.push({ url, html: await readFile(file, "utf8") });
  }
  return pages;
}

/**
 * Every page of a full-stack site, rendered from its content and config in
 * Node as `goodfellow build` renders them, at their addresses on the site,
 * without its base path, as the Search block looks them up: each in its own
 * language, which Pagefind reads from `<html lang>`. It needs nothing
 * `next build` writes, so `goodfellow-next finish --server` indexes the
 * pages before a build that writes no `.next/`, such as vinext's, and after
 * one alike, since pages render the same HTML in Next.js.
 */
export async function renderedPages(root = process.cwd()): Promise<BuiltPage[]> {
  const site = resolve(root);
  const config = await loadSiteConfig(site);
  const { createPageRenderer } = await import("@goodfellow-cms/react/server");
  const render = createPageRenderer(config);
  const content = await exportedSite(site);
  const trailingSlash = await exportTrailingSlash(site);
  const pages: BuiltPage[] = [];
  // One at a time, so a large site's pages aren't all in memory while they render.
  for (const page of sitePages(content, todayIn(content.settings.timeZone), config.blocks)) {
    const url = page.path === "/" || !trailingSlash ? page.path : `${page.path}/`;
    pages.push({ url, html: await render(content, page, { root: site }) });
  }
  return pages;
}

/**
 * The pages a static export has, at their addresses on the site, without its
 * base path: `about.html` and `about/index.html` are `/about`. The admin panel
 * and Next.js's own files are left out.
 */
export async function exportedPages(outDir: string): Promise<BuiltPage[]> {
  const files = (await readdir(outDir, { recursive: true }))
    .map((file) => file.split("\\").join("/"))
    .filter(
      (file) =>
        file.endsWith(".html") &&
        !/^(admin|_next|pagefind)\//.test(file) &&
        !file.startsWith("_not-found") &&
        file !== "404/index.html",
    );
  const pages: BuiltPage[] = [];
  for (const file of files) {
    const url = `/${file.replace(/(^|\/)index\.html$/, "").replace(/\.html$/, "")}`.replace(/\/$/, "") || "/";
    pages.push({ url, html: await readFile(join(outDir, file), "utf8") });
  }
  return pages;
}

/** The page a built page comes from: its own, or, for pages blocks add such as a list's second page, its page. */
function contentPage(pages: readonly Page[], path: string): Page | undefined {
  const own = pages.find((page) => page.path === path);
  if (own) return own;
  const under = pages
    .filter((page) => page.path !== "/" && path.startsWith(`${page.path}/`))
    .sort((a, b) => b.path.length - a.path.length);
  return under[0];
}

/**
 * What automated checks find on the pages Next.js built, as `goodfellow build`
 * reports them: images without alt text, headings that skip a level, links
 * that don't say where they go, and axe-core's checks (`checkBuiltPages()`).
 * Pages that aren't the site's, such as Next.js's own, are left out.
 */
export async function checkPages(pages: readonly BuiltPage[], root = process.cwd()): Promise<SiteProblem[]> {
  return (await checkPagesKept(pages, root)).problems;
}

/**
 * `checkPages()`, keeping what the live site's last build found on pages whose
 * HTML hasn't changed, from the record it published at the Site address, and
 * writing this build's record into `outDir` (the export, or `public/` for a
 * site with a server), as `goodfellow build` does.
 */
export async function checkPagesKept(
  pages: readonly BuiltPage[],
  root = process.cwd(),
  outDir?: string,
): Promise<KeptChecks> {
  const site = await exportedSite(root);
  const known = allPages(site);
  const checked: CheckedPage[] = pages.flatMap((page) => {
    const path = page.url.replace(/(.)\/$/, "$1");
    const own = contentPage(known, path);
    if (!own) return [];
    return [{ path, file: own.file, html: page.html, membersOnly: isMembersOnly(own, site.collections) }];
  });
  // Only where the record will be published; a check made just to report keeps nothing.
  const previous = outDir ? await readChecksRecord(site.settings.url) : undefined;
  const result = await checkBuiltPagesKept(checked, previous);
  if (outDir) await writeChecksRecord(resolve(root, outDir), result.record);
  return result;
}

/**
 * Runs one of a plugin's tasks for the admin panel in one job, as
 * `goodfellow task` does for other sites, with the site's config loaded in
 * Node, and writes its answer sealed to the request's key, even when the task
 * fails: for sites' task setups from before 0.9. The config loads in a process
 * of its own, without the job's secrets in its environment, but where it can
 * read its parent's, so the starters now write the task down with
 * `goodfellow-next task --describe` in a job with no secrets and run it with
 * `@goodfellow-cms/core`'s `goodfellow-task`.
 */
export async function writeTaskResult(
  root: string,
  request: PluginTaskRequest,
  out: string = TASK_RESULT_FILE,
): Promise<TaskResultFile> {
  const secrets = taskSecretsFrom(process.env);
  const problem = taskRequestProblem(request);
  if (problem) throw new Error(problem);
  let answer: TaskAnswer;
  try {
    const plugins = await sitePluginsApart(resolve(root), { module: import.meta.url, export: "loadTaskConfig" });
    const plugin = plugins.find((candidate) => pluginId(candidate.name) === request.plugin);
    answer = plugin
      ? await runPluginTask({ root: resolve(root), plugin, task: request.task, input: request.input, secrets })
      : { ok: false, error: `The site has no plugin ${request.plugin}.` };
  } catch (error) {
    answer = { ok: false, error: `The site couldn't run the task: ${error instanceof Error ? error.message : error}` };
  }
  const sealed = await sealTaskAnswer(answer, request.key);
  await writeFile(resolve(root, out), `${JSON.stringify(sealed)}\n`);
  return sealed;
}

/** The site's config, loaded in Node, for `writeTaskResult()`'s process that loads it apart from the job's secrets. */
export function loadTaskConfig(root: string): Promise<GoodfellowConfig> {
  return loadSiteConfig(root);
}

/**
 * Renders a page with a block from its own file as well as the site's config's,
 * for `goodfellow-next blocks add`'s check that a block it made renders: both
 * loaded in Node, as `goodfellow-next finish` loads the config.
 */
export function blockPageRender(root: string): PageRender {
  return async (page, block) => {
    const site = resolve(root);
    const config = await loadSiteConfig(site);
    const entry = (await loadSiteModule(site, join(site, block.entry))).default as GoodfellowConfig["blocks"][string];
    const { createPageRenderer } = await import("@goodfellow-cms/react/server");
    const render = createPageRenderer({ ...config, blocks: { ...config.blocks, [block.name]: entry } });
    const content = await loadSiteFiles(site);
    return render(content, { path: "/", file: "content/pages/index.json", content: page });
  };
}
