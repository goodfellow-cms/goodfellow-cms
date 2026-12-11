import { spawnSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import {
  type Backend,
  type BrokerHost,
  BUNDLED_NAMES,
  brokerDomainProblem,
  CONTENT_REPOSITORY_DIR,
  chooseRelease,
  fetchPluginPackage,
  GOODFELLOW_REGISTRY,
  type Host,
  isPluginName,
  newSiteSource,
  PackageError,
  type PackageFetch,
  type PluginPackage,
  planBroker,
  planServerSite,
  planSite,
  pluginReleases,
  RELEASE_AGE_DAYS,
  type SeparateContent,
  type SetupRegistry,
  type SiteFiles,
  sitePackageName,
} from "@goodfellow-cms/core";
import { setUpContentRepository } from "@goodfellow-cms/core/node";

export {
  allowsAdminAddress,
  type Backend,
  BLOCK_CHOICES,
  type BlockChoice,
  type BrokerHost,
  BUNDLED_GITIGNORE,
  BUNDLED_NPMRC,
  brokerDomainProblem,
  brokerHostsFor,
  CONTENT_BUILDS,
  CONTENT_REPOSITORY_DIR,
  type ContentBuild,
  configureBackend,
  contentBuildsFor,
  HOSTS,
  type Host,
  hostsFor,
  parseRepo,
  type SeparateContent,
  sitePackageJson,
  TEMPLATES,
  type TemplateName,
  withoutRepositoryNotes,
} from "@goodfellow-cms/core";

/** A problem the person creating the site can fix, described in plain words. */
export class ScaffoldError extends Error {
  override name = "ScaffoldError";
}

/** Never copied, wherever they are: installed packages and build caches. */
const SKIPPED = new Set(["node_modules", ".turbo"]);

/** Never copied from the template's own folder: build output, and files only the Goodfellow repository uses. */
const SKIPPED_AT_ROOT = new Set(["dist", "out", ".next", "next-env.d.ts", "turbo.json"]);

/**
 * Copies a template's files, leaving out installed packages and build output.
 * `bundling` renames `.gitignore` and `.npmrc` files for publishing; otherwise they're renamed back.
 */
export async function copyTemplate(from: string, to: string, { bundling = false } = {}): Promise<void> {
  await cp(from, to, {
    recursive: true,
    filter: (source) => {
      const path = relative(from, source).split(sep);
      return !path.some((part) => SKIPPED.has(part)) && !SKIPPED_AT_ROOT.has(path[0] ?? "");
    },
  });
  const names = new Map(
    Object.entries(BUNDLED_NAMES).map(([bundled, name]) => (bundling ? [name, bundled] : [bundled, name])),
  );
  for (const file of await readdir(to, { recursive: true })) {
    const replace = names.get(basename(file));
    if (replace) await rename(join(to, file), join(dirname(join(to, file)), replace));
  }
}

/** The secrets a template's folder can hold on a developer's computer: `.env` files and wrangler's `.dev.vars`. */
const SECRET_FILE = /^(?:\.env|\.dev\.vars)(?:\..*)?$/;
/** Those that show what to put in one, and hold nothing. */
const SECRET_EXAMPLES = new Set([".env.example", ".dev.vars.example"]);

/** The files among `paths` that look like they hold secrets, which a published template must never have. */
export function secretFiles(paths: Iterable<string>): string[] {
  return [...paths].filter((path) => {
    const name = basename(path);
    return SECRET_FILE.test(name) && !SECRET_EXAMPLES.has(name);
  });
}

/**
 * Copies a template from a git repository's `source` folder for publishing, taking only the files git keeps, since a
 * developer's copy holds build output and secrets that its `.gitignore` leaves out (`.env.local` for trying plugins,
 * `.dev.vars`). Throws, leaving nothing at `to`, where the copy still has a file that looks like a secret.
 */
export async function bundleTemplate(repo: string, source: string, to: string): Promise<void> {
  const listed = spawnSync("git", ["ls-files", "-z", "--", source], { cwd: repo, encoding: "utf8" });
  if (listed.status !== 0) throw new ScaffoldError(`git couldn't list ${source}'s files: ${listed.stderr.trim()}`);
  let folder = source;
  while (folder.endsWith("/")) folder = folder.slice(0, -1);
  const prefix = `${folder}/`;
  const tracked = await mkdtemp(join(tmpdir(), "goodfellow-template-"));
  try {
    for (const path of listed.stdout.split("\0").filter(Boolean)) {
      if (!path.startsWith(prefix)) continue;
      const into = join(tracked, path.slice(prefix.length));
      await mkdir(dirname(into), { recursive: true });
      await cp(join(repo, path), into);
    }
    await copyTemplate(tracked, to, { bundling: true });
  } finally {
    await rm(tracked, { recursive: true, force: true });
  }
  const secrets = secretFiles(await readdir(to, { recursive: true }));
  if (secrets.length > 0) {
    await rm(to, { recursive: true, force: true });
    throw new ScaffoldError(
      `${source} has files that look like secrets, which are never published: ${secrets.join(", ")}`,
    );
  }
}

/** A valid npm package name from a folder name, such as `My Parish` → `my-parish`. */
export function packageName(folder: string): string {
  return sitePackageName(basename(resolve(folder)));
}

/** Reads a built registry from disk, as the admin panel would read it from its address. */
function localRegistry(dir: string): SetupRegistry {
  const base = "https://registry.invalid/r/";
  return {
    registries: { [GOODFELLOW_REGISTRY]: `${base}{name}.json` },
    fetchJson: async (url) => JSON.parse(await readFile(join(dir, url.slice(base.length)), "utf8")),
  };
}

/** Reads a template's files, leaving out installed packages and build output, as `copyTemplate()` does. */
export async function readTemplate(dir: string): Promise<SiteFiles> {
  const files: SiteFiles = new Map();
  for (const entry of await readdir(dir, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = relative(dir, join(entry.parentPath, entry.name)).split(sep);
    if (path.some((part) => SKIPPED.has(part)) || SKIPPED_AT_ROOT.has(path[0] ?? "")) continue;
    files.set(path.join("/"), new Uint8Array(await readFile(join(dir, ...path))));
  }
  return files;
}

export interface ScaffoldOptions {
  /** The template's folder. */
  template: string;
  /** The new site's folder. It must be empty or not exist yet. */
  target: string;
  /** Versions of Goodfellow's packages, by name, to replace the template's workspace links. */
  versions: Record<string, string>;
  backend?: Backend;
  /** Keeps only this host's setup file. All are kept if it isn't set. */
  host?: Host;
  /** The built block registry to install recommended blocks from. Without it, the site has the built-in blocks only. */
  registryDir?: string;
  /**
   * Keeps the content in a repository of its own, in the site's
   * `content-repository/` folder, which `content/` and `public/media/` link to.
   * `backend` is then the code's repository.
   */
  content?: SeparateContent;
  /** An admin address of its own, such as `https://admin.example.org`, which the config names. */
  admin?: string;
  /** Plugins to install, from `findPlugin()`. */
  plugins?: PluginPackage[];
}

async function isEmptyFolder(path: string): Promise<boolean> {
  try {
    return (await readdir(path)).length === 0;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return true;
    throw error;
  }
}

/** What `initGitRepository()` did: made a repository, or why it didn't. */
export type GitResult = { created: true; remote?: string } | { created: false; reason: "no-git" | "inside-repository" };

/** Where a backend's repository is pushed to, over HTTPS. */
export function remoteUrl(backend: Backend): string {
  const host = { github: "github.com", gitlab: "gitlab.com", bitbucket: "bitbucket.org" }[backend.host];
  return `https://${host}/${backend.repo}.git`;
}

/**
 * Makes the new site a git repository on the branch `main`, which the deploy
 * setups build from, with `origin` set when the site's repository is known.
 * A folder inside another repository, such as a monorepo, is left as it is.
 */
export function initGitRepository(target: string, backend?: Backend): GitResult {
  const git = (...args: string[]) => spawnSync("git", args, { cwd: target, encoding: "utf8" });
  const inside = git("rev-parse", "--is-inside-work-tree");
  if (inside.error) return { created: false, reason: "no-git" };
  if (inside.status === 0) return { created: false, reason: "inside-repository" };
  // `-b` needs git 2.28 or later; older ones start on their default branch, which is then renamed.
  if (git("init", "-q", "-b", "main").status !== 0) {
    if (git("init", "-q").status !== 0) return { created: false, reason: "no-git" };
    git("symbolic-ref", "HEAD", "refs/heads/main");
  }
  if (!backend) return { created: true };
  const remote = remoteUrl(backend);
  git("remote", "add", "origin", remote);
  return { created: true, remote };
}

/**
 * Runs `npm install` in the new site, showing its output. Its `package-lock.json`
 * goes in the first commit, since the deploy setups install with `npm ci`.
 */
export function installPackages(target: string): boolean {
  // npm is a .cmd file on Windows, which Node only starts through a shell.
  const result =
    process.platform === "win32"
      ? spawnSync("npm install", { cwd: target, stdio: "inherit", shell: true })
      : spawnSync("npm", ["install"], { cwd: target, stdio: "inherit" });
  return result.status === 0;
}

/** How the first commit went: made, or not because git doesn't know who's committing yet, or failed. */
export type CommitResult = "committed" | "no-identity" | "failed";

/** Commits everything in the new site, which `.gitignore` doesn't leave out. */
export function commitAll(target: string, message: string): CommitResult {
  const git = (...args: string[]) => spawnSync("git", args, { cwd: target, encoding: "utf8" });
  if (git("add", "-A").status !== 0) return "failed";
  const commit = git("commit", "-q", "-m", message);
  if (commit.status === 0) return "committed";
  return /user\.(name|email)|tell me who you are|identity/i.test(commit.stderr) ? "no-identity" : "failed";
}

/** Creates a new site in `target` from a template. */
export async function scaffold({
  template,
  target,
  versions,
  backend,
  host,
  registryDir,
  content,
  admin,
  plugins,
}: ScaffoldOptions): Promise<void> {
  if (!(await isEmptyFolder(target))) {
    throw new ScaffoldError(`The folder ${target} already has files in it. Choose a new folder for the site.`);
  }
  const files = await planSite({
    template: await readTemplate(template),
    name: packageName(target),
    versions,
    backend,
    host,
    registry: registryDir ? localRegistry(registryDir) : undefined,
    content,
    ...(admin && { admin }),
    ...(plugins?.length && { plugins }),
  });
  await mkdir(target, { recursive: true });
  for (const [path, file] of files) {
    await mkdir(dirname(join(target, path)), { recursive: true });
    await writeFile(join(target, path), file);
  }
  // So `npm run dev` reads and saves the content repository's own files.
  if (content) await setUpContentRepository(target);
}

export interface ServerScaffoldOptions {
  /** The company example: create-goodfellow's bundled `templates/company/`. */
  template: string;
  /** The new site's folder. It must be empty or not exist yet. */
  target: string;
  /** Versions of Goodfellow's packages, by name, to replace the template's workspace links. */
  versions: Record<string, string>;
  /** The code's GitHub repository, such as `your-name/your-site`. */
  code?: string;
  /** The content's GitHub repository, such as `your-name/your-site-content`. */
  content?: string;
  /** The site's address, such as `https://www.example.org`. */
  siteUrl?: string;
}

/**
 * Creates a full-stack site in `target` from the company example (`planServerSite()`): a Cloudflare Worker with a
 * D1 database, whose content is in `content-repository/`, a repository of its own that `content/` and
 * `public/media/` link to.
 */
export async function scaffoldServer({
  template,
  target,
  versions,
  code,
  content,
  siteUrl,
}: ServerScaffoldOptions): Promise<void> {
  if (!(await isEmptyFolder(target))) {
    throw new ScaffoldError(`The folder ${target} already has files in it. Choose a new folder for the site.`);
  }
  const files = planServerSite({
    template: await readTemplate(template),
    name: packageName(target),
    versions,
    ...(code && { code }),
    ...(content && { content }),
    ...(siteUrl && { siteUrl }),
  });
  await mkdir(target, { recursive: true });
  for (const [path, file] of files) {
    await mkdir(dirname(join(target, path)), { recursive: true });
    await writeFile(join(target, path), file);
  }
  // So `npm run dev` reads and saves the content repository's own files.
  await setUpContentRepository(target);
}

export interface BrokerScaffoldOptions {
  /** The broker's released page: create-goodfellow's bundled `templates/broker/`. */
  release: string;
  /** Its folder, beside the site's. It must be empty or not exist yet. */
  target: string;
  /** The site's repository, which the broker signs in to. */
  backend: Backend;
  host: BrokerHost;
  /** Its own domain, which GitHub Pages needs. */
  domain?: string;
  /** The site's name, for its README. */
  name?: string;
  /** Where the site keeps its content apart from its code: the broker signs in to that repository then. */
  content?: SeparateContent;
}

/** Writes a site's token broker's repository into a folder of its own, as the Security tab makes it. */
export async function scaffoldBroker({ release, target, backend, host, domain, name, content }: BrokerScaffoldOptions) {
  if (!(await isEmptyFolder(target))) {
    throw new ScaffoldError(`The folder ${target} already has files in it. Choose a new folder for the sign-in page.`);
  }
  if (host === "github-pages" && !domain) {
    throw new ScaffoldError("A sign-in page on GitHub Pages needs a domain of its own (--broker-domain).");
  }
  const problem = domain === undefined ? undefined : brokerDomainProblem(domain);
  if (problem) throw new ScaffoldError(brokerDomainMessage(problem));
  const files = planBroker({
    release: new Map(
      [...(await readTemplate(release))].map(([path, file]) => [
        path,
        typeof file === "string" ? new TextEncoder().encode(file) : file,
      ]),
    ),
    // Editors sign in to the repository they publish to, which is the content's where it's kept apart, never the
    // code's, which their tokens may not change.
    site: content
      ? newSiteSource({ host: backend.host, repo: content.repo }, { code: backend.repo })
      : newSiteSource(backend),
    host,
    ...(domain && { domain }),
    ...(name && { name }),
  });
  for (const file of files) {
    if ("delete" in file) continue;
    await mkdir(dirname(join(target, file.path)), { recursive: true });
    await writeFile(join(target, file.path), "content" in file ? file.content : file.bytes);
  }
}

/** What to tell someone whose sign-in page's domain `brokerDomainProblem()` refuses. */
export function brokerDomainMessage(problem: "domain" | "shared"): string {
  return problem === "shared"
    ? "github.io and gitlab.io addresses are shared with other sites. Give the sign-in page a domain of yours, such as signin.example.org."
    : "The sign-in page's domain is its name alone, in lowercase, such as signin.example.org.";
}

/** The content repository's folder, inside the site's. */
export function contentRepositoryDir(target: string): string {
  return join(target, CONTENT_REPOSITORY_DIR);
}

/**
 * A plugin's release to install on a new site, as the admin panel would
 * choose it: the newest that's a few days old and says it works with the
 * site's Goodfellow release, with what it asks to do.
 */
export async function findPlugin(
  name: string,
  goodfellow: string,
  options: { fetch?: PackageFetch; now?: Date } = {},
): Promise<PluginPackage> {
  if (!isPluginName(name))
    throw new ScaffoldError(`${name} isn't a plugin's name: plugins are called goodfellow-plugin-<name>.`);
  try {
    const choice = chooseRelease(await pluginReleases(name, options), goodfellow, options.now);
    if (!choice.release) {
      throw new ScaffoldError(
        choice.waiting
          ? `${name}'s versions are too new to install: versions can be installed once they're ${RELEASE_AGE_DAYS} days old.`
          : `No version of ${name} says it works with Goodfellow ${goodfellow}.`,
      );
    }
    return await fetchPluginPackage(name, choice.release, options);
  } catch (error) {
    if (error instanceof PackageError) throw new ScaffoldError(`${name} can't be installed: ${error.message}`);
    throw error;
  }
}

/** What a plugin asks to do, a line each, for the terminal. */
export function pluginAsks(plugin: PluginPackage): string[] {
  const { manifest } = plugin;
  const { permissions } = manifest;
  const list = (values: readonly string[] | undefined, words: string) =>
    values?.length ? [`${words}: ${values.map(printable).join(", ")}`] : [];
  const named = (items: readonly { id: string; title?: string | undefined }[] | undefined) =>
    items?.map((item) => item.title ?? item.id);
  return [
    ...list(permissions.connect, "Reach these addresses from the admin panel"),
    ...list(permissions.files, "Read and publish these files"),
    ...list(permissions.secrets, "Get these secrets when the site is built"),
    ...list(permissions.read, "Read these parts of the site when it's built"),
    ...list(permissions.write, "Write these parts of the built site"),
    ...list(manifest.blocks, "Add these blocks"),
    ...(manifest.admin ? ["Run in the admin panel, in a frame of its own"] : []),
    ...list(named(manifest.screens), "Add these screens to Site Settings"),
    ...list(named(manifest.build), "Run these steps when the site is built"),
    ...list(named(manifest.tasks), "Run these tasks with its secrets when the admin panel asks"),
    ...(manifest.mediaStorage ? ["Keep the site's media in a storage service, outside the site's own files"] : []),
    ...(manifest.editor
      ? [
          `Offer its own page editor, ${printable(manifest.editor.title)}, which anyone editing the site can choose, and which is given what they edit there`,
        ]
      : []),
    ...(manifest.server ? ["Answer requests on the site's server, with everything the server can do"] : []),
    "Like any plugin, its code is included when the site is built, and its blocks run on the site's pages, where nothing holds them to what it asks",
  ];
}

/**
 * Text a plugin's package wrote, put on one line for the terminal: control characters, its escapes among them, become
 * spaces, so a manifest can't redraw what the person is asked or hide a line of it.
 */
export function printable(text: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: control characters are what it takes out.
  return text.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, " ");
}
