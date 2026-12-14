/**
 * Keeping an app's copy of a site up to date from its content API, with no
 * React Native, so it's tested in Node: the manifest says what each file's
 * hash is, so only what changed is downloaded, and what's kept is shown
 * offline. Content newer than the app reads is left until the app updates.
 */
import { CURRENT_VERSION, mediaKind, trimChars } from "@goodfellow-cms/core";
import type {
  ApiCollectionsFile,
  ApiFile,
  ApiLayoutFile,
  ApiManifest,
  ApiPageFile,
  ApiSiteFile,
} from "@goodfellow-cms/core/content-api";
import { isSearchFile, type SearchFile } from "@goodfellow-cms/core/site-search";

/** Where the app keeps its copy: text files by name, and downloaded media. */
export interface ContentStorage {
  read(name: string): Promise<string | undefined>;
  write(name: string, text: string): Promise<void>;
  remove(name: string): Promise<void>;
  /** Every file kept, text and media, by name. */
  list(): Promise<string[]>;
  /** Downloads a file from the web into `name`, such as a picture, and gives the address the app shows it from. */
  download?(url: string, name: string): Promise<string>;
  /** The address a downloaded file is shown from, if it's kept. */
  fileUri?(name: string): Promise<string | undefined>;
}

/** Keeps everything in memory, for tests and for apps that don't keep content between launches. */
export function memoryStorage(): ContentStorage & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    read: async (name) => files.get(name),
    write: async (name, text) => {
      files.set(name, text);
    },
    remove: async (name) => {
      files.delete(name);
    },
    list: async () => [...files.keys()],
  };
}

/** A page the manifest lists. */
export type ManifestPage = ApiManifest["pages"][number];

export interface SyncOptions {
  /** The Site address, where the site is published, such as `https://parish.example/` or `https://name.github.io/site/`. */
  site: string;
  storage: ContentStorage;
  fetch?: typeof fetch;
  /**
   * Which pages to download ahead, so they show offline. Every page by
   * default; larger sites can keep fewer, and the rest load when they're opened.
   */
  keep?: (page: ManifestPage) => boolean;
  /** Whether to download the pictures kept pages and the site's files show, so they show offline too. On by default. */
  media?: boolean;
}

export interface SyncResult {
  /** The manifest the app's copy now follows, if it has one. */
  manifest?: ApiManifest;
  /** The files downloaded. */
  changed: string[];
  /** The files removed, since the site no longer has them, or they changed and aren't kept ahead. */
  removed: string[];
  /** Why the copy wasn't brought up to date, if it wasn't. */
  problem?: "offline" | "newer-content" | "no-api";
}

/** Where the app keeps the manifest it follows. */
export const MANIFEST_FILE = "manifest.json";

/** Where downloaded media is kept, by its address on the site: `media/` then the address after `/media/`. */
export const MEDIA_FOLDER = "media/";

/**
 * Whether `name`, which the site's manifest or pages gave, is a file the app
 * may keep and ask for: a path of plain parts within the copy (no `.` or
 * `..`, no leading or trailing `/`), with no backslash, `%`, `:`, `?`, `#`, or
 * control characters, which a store reading it as an address or a path on the
 * phone could take for a way out of its folder, or an address for another file
 * than the one it's kept as (`apiAddress()` would ask for `a` for `a#b.json`),
 * and never the manifest's own name, nor in a folder of that name, in any case
 * or spelling (`folded()`), since a phone's files can be case-insensitive,
 * where `Manifest.json` is the same file, and a folder there would leave no
 * room for the manifest.
 */
export function isKeptName(name: unknown): name is string {
  return (
    typeof name === "string" &&
    name.length <= 1024 &&
    folded(name).split("/")[0] !== MANIFEST_FILE &&
    // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it refuses.
    !/[\\%:?#\u0000-\u001f\u007f]/.test(name) &&
    name.split("/").every((part) => part !== "" && part !== "." && part !== "..")
  );
}

/**
 * A name as a case-insensitive file system may compare it, or more strictly: its compatibility form (so `ſ` is `s`,
 * as case folding has it), in lower case.
 */
function folded(name: string): string {
  return name.normalize("NFKC").toLowerCase();
}

/** The media folder's own name, without its slash. */
const MEDIA_NAME = MEDIA_FOLDER.slice(0, -1);

/**
 * Whether `name` is a content API file the app may keep (`isKeptName()`), and neither the media folder nor in it, in
 * any case, where it could take the place of a downloaded picture or of the folder they're kept in, or be removed as a
 * picture no page shows. The content API never puts its files there.
 */
export function isContentName(name: unknown): name is string {
  return isKeptName(name) && folded(name).split("/")[0] !== MEDIA_NAME;
}

/** The content API's address on the site: `/api/` under its address. */
export function apiAddress(site: string, file = MANIFEST_FILE): string {
  if (file !== MANIFEST_FILE && !isKeptName(file)) throw new Error(`Not a content API file: ${JSON.stringify(file)}`);
  const api = new URL("api/", site.endsWith("/") ? site : `${site}/`);
  const address = new URL(file, api);
  if (address.origin !== api.origin || !address.pathname.startsWith(api.pathname)) {
    throw new Error(`Not a content API file: ${JSON.stringify(file)}`);
  }
  return address.href;
}

/** A language's files in the manifest, only where it lists that language, never what every object has, such as `constructor`. */
function languageOf(manifest: ApiManifest, language: string): ApiManifest["languages"][string] | undefined {
  return Object.hasOwn(manifest.languages, language) ? manifest.languages[language] : undefined;
}

/**
 * Whether every file a manifest names is one the app may keep (`isContentName()`), so none can reach outside its copy
 * or take the place of its manifest or pictures, and whether a phone can keep them all: no two the same but for case
 * or spelling (`folded()`), which a case-insensitive file system keeps as one file, and none named as a folder another
 * is in (`a` and `a/b.json`), where a file and a folder can't both be.
 */
function namesKeptFiles(manifest: ApiManifest): boolean {
  const names = [...hashes(manifest).keys()];
  if (!names.every(isContentName)) return false;
  const files = new Set<string>();
  const folders = new Set<string>();
  for (const name of names) {
    const parts = folded(name).split("/");
    const file = parts.join("/");
    if (files.has(file) || folders.has(file)) return false;
    files.add(file);
    for (let at = 1; at < parts.length; at++) folders.add(parts.slice(0, at).join("/"));
  }
  return [...files].every((file) => !folders.has(file));
}

/**
 * The manifest's base path, such as `/site/`, where it's one: slash-separated
 * plain names between slashes. Anything else, such as `@other.example/`,
 * which would put another host in the site's addresses, counts as none.
 */
export function basePath(base: unknown): string {
  return typeof base === "string" &&
    /^\/([A-Za-z0-9._~-]+\/)*$/.test(base) &&
    !base.split("/").some((part) => part === "." || part === "..")
    ? base
    : "/";
}

/** A site address as the app opens it: a root-relative one (`/about`) at the site, with its base path. */
export function siteAddress(site: string, manifest: Pick<ApiManifest, "base"> | undefined, href: string): string {
  if (!href.startsWith("/") || href.startsWith("//")) return href;
  const root = new URL(site.endsWith("/") ? site : `${site}/`);
  const base = basePath(manifest?.base);
  // The Site address already includes the base path, such as https://name.github.io/site/.
  const origin = root.pathname.endsWith(base) ? root.href.slice(0, root.href.length - base.length) : root.origin;
  return `${origin}${base}${href.slice(1)}`;
}

/**
 * The web address a redirect to another site opens, read against the site's own as a browser would, so `//host/…`
 * and `/\\host/…` take its scheme, or `undefined` for anything but `http:` and `https:`.
 */
export function redirectAddress(site: string, target: string): string | undefined {
  try {
    const url = new URL(target, site.endsWith("/") ? site : `${site}/`);
    return url.protocol === "https:" || url.protocol === "http:" ? url.href : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The media files of `names`, a kept copy's, that the app reads: `media/` files whose names `isKeptName()` takes, so
 * one an earlier release kept under a name it now refuses is passed over rather than stopping the site showing.
 */
export function keptMedia(names: string[]): string[] {
  return names.filter((name) => name.startsWith(MEDIA_FOLDER) && isKeptName(name));
}

/**
 * The kept media files `storage` can show, by their `/media/` address, read as the app starts: only `keptMedia()`'s,
 * since a store such as `fileStorage()` refuses the names `isKeptName()` doesn't take, and one refused would leave the
 * app loading.
 */
export async function readKeptMedia(storage: ContentStorage): Promise<Map<string, string>> {
  const media = new Map<string, string>();
  if (!storage.fileUri) return media;
  for (const name of keptMedia(await storage.list())) {
    const uri = await storage.fileUri(name);
    if (uri) media.set(`/media/${name.slice(MEDIA_FOLDER.length)}`, uri);
  }
  return media;
}

/** Whether the app reads every kind of content file the site's build did, so it can show what it downloads. */
export function readsContent(manifest: Pick<ApiManifest, "version" | "content">): boolean {
  if (manifest.version !== 1) return false;
  return Object.entries(manifest.content).every(
    ([kind, version]) => version <= (CURRENT_VERSION[kind as keyof typeof CURRENT_VERSION] ?? 0),
  );
}

/** A language's files that the app always keeps: its site, collections, header, footer, and search index if it has one. */
function languageFiles(language: ApiManifest["languages"][string]): ApiFile[] {
  return [
    language.site,
    language.collections,
    language.header,
    language.footer,
    ...(language.search ? [language.search] : []),
  ];
}

/** Every file of the manifest's that the app keeps: each language's files, and the pages it keeps ahead. */
function wantedFiles(manifest: ApiManifest, keep: (page: ManifestPage) => boolean): Map<string, string> {
  const files = new Map<string, string>();
  for (const language of Object.values(manifest.languages)) {
    for (const file of languageFiles(language)) files.set(file.file, file.hash);
  }
  for (const page of manifest.pages) if (keep(page)) files.set(page.file, page.hash);
  return files;
}

/** Every file's hash, as a manifest lists them. */
function hashes(manifest: ApiManifest | undefined): Map<string, string> {
  const files = new Map<string, string>();
  if (!manifest) return files;
  for (const language of Object.values(manifest.languages)) {
    for (const file of languageFiles(language)) files.set(file.file, file.hash);
  }
  for (const page of manifest.pages) files.set(page.file, page.hash);
  return files;
}

/**
 * The pictures a file shows: every `/media/…` address of an image in it.
 * Videos, sound, and other files are left to the site, which plays them as
 * they're needed, since keeping them would fill the phone.
 */
export function mediaAddresses(text: string): string[] {
  return [...new Set([...text.matchAll(/"(\/media\/[^"\\?#]+)/g)].map((match) => match[1] ?? ""))].filter(
    (address) => address && mediaKind(address) === "image" && isKeptName(mediaFile(address)),
  );
}

/** Where a media address is kept. */
export function mediaFile(address: string): string {
  return `${MEDIA_FOLDER}${address.slice("/media/".length)}`;
}

/** The app's copy's manifest, or `undefined` where it has none it can read. */
export function readManifest(storage: ContentStorage): Promise<ApiManifest | undefined> {
  return readJson<ApiManifest>(storage, MANIFEST_FILE);
}

/** Runs tasks a few at a time, so a phone isn't asked for hundreds of downloads at once. */
async function inTurn<T>(items: readonly T[], run: (item: T) => Promise<void>, at = 4): Promise<void> {
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(at, items.length) }, async () => {
      while (next < items.length) {
        const item = items[next++] as T;
        await run(item);
      }
    }),
  );
}

/**
 * Brings the app's copy of the site up to date: reads the manifest, downloads
 * the files whose hash changed, removes the ones the site no longer has, and
 * downloads the pictures they show. Offline, or when the site's content is
 * newer than the app reads, it keeps the copy it has.
 */
export async function syncSite(options: SyncOptions): Promise<SyncResult> {
  const { site, storage } = options;
  const get = options.fetch ?? fetch;
  const keep = options.keep ?? (() => true);
  const kept = await readManifest(storage);
  let manifest: ApiManifest;
  try {
    const response = await get(apiAddress(site), { cache: "no-store" });
    if (!response.ok) {
      return { ...(kept && { manifest: kept }), changed: [], removed: [], problem: "no-api" };
    }
    manifest = (await response.json()) as ApiManifest;
  } catch {
    return { ...(kept && { manifest: kept }), changed: [], removed: [], problem: "offline" };
  }
  if (!readsContent(manifest)) {
    return { ...(kept && { manifest: kept }), changed: [], removed: [], problem: "newer-content" };
  }
  // A manifest naming a file outside the copy isn't one the app can follow, so it keeps the copy it has.
  if (!namesKeptFiles(manifest)) {
    return { ...(kept && { manifest: kept }), changed: [], removed: [], problem: "no-api" };
  }

  const before = hashes(kept);
  const after = hashes(manifest);
  // Only the names it keeps: a file an earlier release kept under a name this one refuses (`isKeptName()`) is left
  // where it is, never read or removed, since a store refuses to touch such a name, which would stop every sync.
  const stored = new Set((await storage.list()).filter((name) => name === MANIFEST_FILE || isKeptName(name)));
  const wanted = wantedFiles(manifest, keep);
  const changed: string[] = [];
  const removed: string[] = [];
  /** Kept as it was: stored, and the same as the site has it now. */
  const current = (name: string) => stored.has(name) && after.get(name) === before.get(name);

  // Every new file is downloaded before anything kept is changed, so a sync that stops part way leaves the copy
  // it had, all of it, with its manifest.
  const texts = new Map<string, string>();
  try {
    await inTurn([...wanted.keys()], async (name) => {
      if (current(name)) return;
      const response = await get(apiAddress(site, name));
      if (!response.ok) throw new Error(`${name}: ${response.status}`);
      texts.set(name, await response.text());
    });
  } catch {
    return { ...(kept && { manifest: kept }), changed: [], removed: [], problem: "offline" };
  }
  // Files the site no longer has, or whose content changed and that weren't downloaded again: only those whose path
  // conflicts with a new write (such as `pages/About.json` renamed `pages/about.json` on a case-insensitive file
  // system, or a file where a folder is now needed) go before writing; unrelated removals wait until every new write
  // succeeds. Conflicting files are backed up before removal and restored if writing fails, so a failed sync leaves
  // the old manifest with all of its pages intact.
  const pathMatcher = (names: Iterable<string>): ((candidate: string) => boolean) => {
    const files = new Set<string>();
    const folders = new Set<string>();
    for (const name of names) {
      const parts = folded(name).split("/");
      files.add(parts.join("/"));
      for (let at = 1; at < parts.length; at++) folders.add(parts.slice(0, at).join("/"));
    }
    return (candidate: string) => {
      const parts = folded(candidate).split("/");
      const file = parts.join("/");
      if (files.has(file) || folders.has(file)) return true;
      for (let at = 1; at < parts.length; at++) {
        if (files.has(parts.slice(0, at).join("/"))) return true;
      }
      return false;
    };
  };
  const conflictsWithWrite = pathMatcher(texts.keys());
  const earlyRemovals: string[] = [];
  const deferredRemovals: string[] = [];
  for (const name of [...stored]) {
    if (name === MANIFEST_FILE || name.startsWith(MEDIA_FOLDER) || texts.has(name)) continue;
    if (after.get(name) !== before.get(name)) {
      if (conflictsWithWrite(name)) earlyRemovals.push(name);
      else deferredRemovals.push(name);
    }
  }
  const earlyBackups = new Map<string, string>();
  for (const name of earlyRemovals) {
    const text = await storage.read(name);
    if (text !== undefined) earlyBackups.set(name, text);
  }
  const removedEarly: string[] = [];
  const writtenNew: string[] = [];
  try {
    for (const name of earlyRemovals) {
      await storage.remove(name);
      removedEarly.push(name);
      removed.push(name);
      stored.delete(name);
    }
    for (const [name, text] of texts) {
      await storage.write(name, text);
      if (!before.has(name)) writtenNew.push(name);
      stored.add(name);
      changed.push(name);
    }
  } catch (error) {
    if (removedEarly.length > 0) {
      const conflictsWithBackup = pathMatcher(removedEarly);
      for (const name of writtenNew) {
        if (!conflictsWithBackup(name)) continue;
        try {
          await storage.remove(name);
        } catch {
          // Best-effort rollback: keep restoring the rest and surface the original write error.
        }
      }
      for (const name of removedEarly) {
        const backup = earlyBackups.get(name);
        if (backup === undefined) continue;
        try {
          await storage.write(name, backup);
        } catch {
          // Best-effort rollback: surface the original write error.
        }
      }
    }
    throw error;
  }
  for (const name of deferredRemovals) {
    await storage.remove(name);
    removed.push(name);
    stored.delete(name);
  }

  /** Replaced media whose new file couldn't be downloaded, which keep their old hash so the next sync tries again. */
  const stale = new Map<string, string>();
  if (options.media !== false && storage.download) {
    const shown = new Set<string>();
    // Search indexes hold pages' words, not the pictures they show.
    const searchFiles = new Set(Object.values(manifest.languages).flatMap((language) => language.search?.file ?? []));
    for (const name of wanted.keys()) {
      if (searchFiles.has(name)) continue;
      const text = texts.get(name) ?? (await storage.read(name)) ?? "";
      for (const address of mediaAddresses(text)) shown.add(mediaFile(address));
    }
    const download = storage.download.bind(storage);
    // A file replaced at the same address is downloaded again, once the kept manifest has hashes to compare.
    const replaced = (file: string) => {
      const address = `/media/${file.slice(MEDIA_FOLDER.length)}`;
      const was = kept?.media?.[address];
      const now = manifest.media?.[address];
      return kept?.media !== undefined && now !== undefined && was !== now;
    };
    const toDownload = [...shown].filter((file) => !stored.has(file) || replaced(file));
    // Remove only media aliases that conflict with files about to be downloaded (e.g. case-only renames), and defer
    // unrelated removals until downloads finish so the displayed copy keeps its local images while downloads wait.
    const conflictsWithDownload = pathMatcher(toDownload);
    const earlyMediaRemovals: string[] = [];
    const deferredMediaRemovals: string[] = [];
    for (const file of [...stored]) {
      if (file.startsWith(MEDIA_FOLDER) && !shown.has(file)) {
        if (conflictsWithDownload(file)) earlyMediaRemovals.push(file);
        else deferredMediaRemovals.push(file);
      }
    }
    for (const file of earlyMediaRemovals) {
      await storage.remove(file);
      removed.push(file);
      stored.delete(file);
    }
    await inTurn(toDownload, async (file) => {
      try {
        await download(siteAddress(site, manifest, `/media/${file.slice(MEDIA_FOLDER.length)}`), file);
        changed.push(file);
      } catch {
        // A picture that can't be downloaded shows from the site while the app is online.
        const address = `/media/${file.slice(MEDIA_FOLDER.length)}`;
        const was = kept?.media?.[address];
        if (stored.has(file) && was !== undefined) stale.set(address, was);
      }
    });
    for (const file of deferredMediaRemovals) {
      await storage.remove(file);
      removed.push(file);
      stored.delete(file);
    }
  }

  // Last, so the manifest never names a copy the app doesn't have yet.
  const keptManifest =
    stale.size > 0 && manifest.media
      ? { ...manifest, media: { ...manifest.media, ...Object.fromEntries(stale) } }
      : manifest;
  await storage.write(MANIFEST_FILE, JSON.stringify(keptManifest));
  return { manifest, changed, removed };
}

/** The files of the app's copy, read as their types. */
export interface SiteFiles {
  site: ApiSiteFile;
  collections: ApiCollectionsFile;
  header: ApiLayoutFile;
  footer: ApiLayoutFile;
}

/** A kept file, or `undefined` where it's missing or can't be read, as a corrupt one would be, so it's downloaded again. */
async function readJson<T>(storage: ContentStorage, name: string): Promise<T | undefined> {
  if (name !== MANIFEST_FILE && !isContentName(name)) return undefined;
  try {
    const text = await storage.read(name);
    return text ? (JSON.parse(text) as T) : undefined;
  } catch {
    return undefined;
  }
}

/** A language's site, collections, header, and footer from the app's copy, if it has them. */
export async function readSiteFiles(
  storage: ContentStorage,
  manifest: ApiManifest,
  language = manifest.mainLanguage,
): Promise<SiteFiles | undefined> {
  const files = languageOf(manifest, language) ?? languageOf(manifest, manifest.mainLanguage);
  if (!files) return undefined;
  const [site, collections, header, footer] = await Promise.all([
    readJson<ApiSiteFile>(storage, files.site.file),
    readJson<ApiCollectionsFile>(storage, files.collections.file),
    readJson<ApiLayoutFile>(storage, files.header.file),
    readJson<ApiLayoutFile>(storage, files.footer.file),
  ]);
  return site && collections && header && footer ? { site, collections, header, footer } : undefined;
}

/**
 * A language's search index from the app's copy, where the site searches with
 * MiniSearch in apps (`ApiManifest`'s `search`), or `undefined` where it has
 * none, or one of a version this release doesn't read.
 */
export async function readSearchFile(
  storage: ContentStorage,
  manifest: ApiManifest,
  language: string,
): Promise<SearchFile | undefined> {
  const file = languageOf(manifest, language)?.search;
  const index = file && (await readJson<unknown>(storage, file.file));
  return isSearchFile(index) ? index : undefined;
}

/** An address's path, without its `?…`, `#…` or trailing slash. */
function pathOf(href: string): string {
  const path = href.split(/[?#]/)[0] ?? "";
  return path.length > 1 ? trimChars(path, "/", { start: false }) : path;
}

/** The longest chain of redirects followed, in case a site's lead in a circle. */
const MAX_REDIRECTS = 5;

/**
 * Whether a redirect's target is a page of the site's own: a path, never `//other.example` or `/\other.example`,
 * which browsers take for another site's address though they start with a slash.
 */
export function isSitePath(target: string): boolean {
  return target.startsWith("/") && target[1] !== "/" && target[1] !== "\\";
}

/**
 * Where an old address sends visitors, by the manifest's redirects, as the
 * website would: a page's address (with its `?…` and `#…`) or another site's.
 * `undefined` where the address has a page, or isn't redirected.
 */
export function redirectFor(manifest: ApiManifest, href: string): string | undefined {
  let path = pathOf(href);
  let target: string | undefined;
  for (let hop = 0; hop < MAX_REDIRECTS; hop++) {
    if (manifest.pages.some((page) => page.path === path)) break;
    const redirect = manifest.redirects?.find((candidate) => candidate.from === path);
    if (!redirect) break;
    target = redirect.to;
    if (!isSitePath(target)) break;
    path = pathOf(target);
  }
  return target;
}

/**
 * The manifest's page for an address, ignoring its `?…`, `#…` and a trailing
 * slash, and following redirects to the site's pages; "Page not found"
 * (`/404`) for one it doesn't have.
 */
export function findPage(manifest: ApiManifest, path: string): ManifestPage | undefined {
  const wanted = pathOf(path);
  const redirected = redirectFor(manifest, wanted);
  const shown = redirected !== undefined && isSitePath(redirected) ? pathOf(redirected) : wanted;
  return manifest.pages.find((page) => page.path === shown) ?? manifest.pages.find((page) => page.path === "/404");
}

/**
 * A page from the app's copy, or downloaded and kept when it's opened if the
 * app doesn't keep it ahead. `undefined` when it's neither kept nor reachable.
 */
export async function loadPage(
  options: Pick<SyncOptions, "site" | "storage" | "fetch">,
  manifest: ApiManifest,
  path: string,
): Promise<ApiPageFile | undefined> {
  const page = findPage(manifest, path);
  if (!page || !isContentName(page.file)) return undefined;
  const kept = await readJson<ApiPageFile>(options.storage, page.file);
  if (kept) return kept;
  try {
    const response = await (options.fetch ?? fetch)(apiAddress(options.site, page.file));
    if (!response.ok) return undefined;
    const text = await response.text();
    await options.storage.write(page.file, text);
    return JSON.parse(text) as ApiPageFile;
  } catch {
    return undefined;
  }
}

/** The address the app shows a site's media from: its downloaded copy, or the site's own. */
export async function mediaUri(
  options: Pick<SyncOptions, "site" | "storage">,
  manifest: Pick<ApiManifest, "base"> | undefined,
  address: string,
): Promise<string> {
  const file = mediaFile(address.split(/[?#]/)[0] ?? address);
  if (address.startsWith("/media/") && isKeptName(file) && options.storage.fileUri) {
    const kept = await options.storage.fileUri(file);
    if (kept) return kept;
  }
  return siteAddress(options.site, manifest, address);
}
