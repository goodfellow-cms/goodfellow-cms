import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { findBuildCause } from "./build-problems.js";
import { CONTENT_REPOSITORY_DIR, INSTALLED_RECORD_FILE, SITE_FILE, UPDATES_FILE } from "./content/paths.js";
import type { FileChange } from "./content/store.js";
import { commandToRun } from "./node-command.js";
import { type VerifiedRelease, verifiedSource } from "./node-provenance.js";
import { RELEASE_AGE_DAYS } from "./npm-packages.js";
import { type ProvenanceSource, sameSource } from "./provenance.js";
import {
  type FetchJson,
  GOODFELLOW_REGISTRY,
  goodfellowRegistryUrl,
  hashText,
  parseInstalledRecord,
  planUpdate,
  REGISTRY_DIGESTS_FILE,
  REGISTRY_PACKAGES,
  type RegistryDigests,
  RegistryError,
} from "./registry.js";
import {
  agedReleases,
  availableUpdates,
  chooseUpdate,
  compareReleases,
  GOODFELLOW_RELEASE_SOURCE,
  type LockfileEntry,
  type NextjsPlan,
  NPM_REGISTRY,
  outdatedOverriddenCopies,
  parseUpdateSettings,
  planNextjs,
  releaseVersion,
  releaseVersions,
  SITE_NEXT,
  setupRefusesNextjs,
  siteVersion,
  UPDATE_AGE_DAYS,
  type UpdateResult,
  updateSettingsFile,
  VERSION_PACKAGE,
  withNextjs,
  withSiteOverrides,
} from "./updates.js";

/**
 * A file sites start with that a release changes, such as a Next.js site's
 * admin pages. Updates bring it up to date where it's still exactly as an
 * earlier release wrote it, leave it where someone has changed it, and put
 * the earlier one back when going back to a release before `since`.
 */
export interface SiteFile {
  path: string;
  /** The first release with `content`. */
  since: string;
  content: string;
  /** What earlier releases wrote, oldest first; empty where they had no such file. */
  earlier: readonly string[];
}

/** The changes that bring site files to `release`, and the ones someone changed, which stay as they are. */
export async function siteFileChanges(
  files: readonly SiteFile[],
  release: string,
  read: (path: string) => Promise<string | undefined>,
): Promise<{ changes: FileChange[]; kept: string[] }> {
  const changes: FileChange[] = [];
  const kept: string[] = [];
  for (const file of files) {
    const text = (await read(file.path))?.replace(/\r\n/g, "\n");
    if (compareReleases(release, file.since) >= 0) {
      if (text === file.content) continue;
      const known = text === undefined ? file.earlier.length === 0 : file.earlier.includes(text);
      if (known) changes.push({ path: file.path, content: file.content });
      else if (text !== undefined) kept.push(file.path);
      continue;
    }
    // Going back to a release before the file changed puts back what that release wrote.
    if (text !== file.content) continue;
    const earlier = file.earlier.at(-1);
    changes.push(earlier === undefined ? { path: file.path, delete: true } : { path: file.path, content: earlier });
  }
  return { changes, kept };
}

/** Runs a command in the site's folder, and says how it went and what it printed. */
export type RunCommand = (command: string, args: string[], cwd: string) => Promise<{ code: number; output: string }>;

export interface UpdateOptions {
  /** The site's folder. Defaults to the current folder. */
  root?: string;
  /**
   * `fixes` (the default) for the newest fixes of the site's release; `automatic`
   * for the same, unless `content/updates.json` turns automatic updates off, as
   * the nightly update does; `latest`; or a release such as `0.5.0`. An older
   * release goes back to it, and skips the site's release from then on.
   */
  to?: string;
  /** Publishes the update, once the site has built with it, as a commit pushed to `branch`. */
  publish?: boolean;
  /**
   * Commits the update, once the site has built with it, without pushing it,
   * so a job that runs none of the site's code can publish it. In GitHub
   * Actions it says `commit=true` in the step's outputs when it made one.
   */
  commit?: boolean;
  /** The branch to publish to. Defaults to CI's branch, or `main`. */
  branch?: string;
  /**
   * Also updates the blocks the site installed from Goodfellow's registry. Off unless asked, since
   * the nightly update's publishing job takes only Goodfellow's packages and the site's files: the
   * job that made the update ran the site's packages, which could have written any code. Owners
   * update blocks on the Blocks screen, and developers with `--blocks`.
   */
  blocks?: boolean;
  /** Goodfellow's block registry, as `https://…/{name}.json`. Defaults to the release being installed. */
  registry?: string;
  /** Files of the site's own that releases change, such as `goodfellow-next`'s admin pages. */
  siteFiles?: readonly SiteFile[];
  /** For tests. */
  fetchJson?: FetchJson;
  /** Fetches the text of Goodfellow's registry's items. For tests; defaults to the network. */
  fetchText?: (url: string) => Promise<string>;
  /** The first release whose registry has digests (`FIRST_DIGESTS_RELEASE`). For tests. */
  digestsSince?: string;
  /** Checks Goodfellow's releases' provenance before an automatic update. Defaults to `verifiedSource()`. */
  verifyRelease?: ReleaseVerifier;
  now?: Date;
  run?: RunCommand;
  log?: (line: string) => void;
  env?: NodeJS.ProcessEnv;
}

/**
 * A day after npm says `version` was published, or now if that's sooner, for
 * `npm install --before`, or nothing where npm doesn't say. A time still to
 * come would hold nothing back.
 */
function installedBefore(packument: unknown, version: string, now: Date): string | undefined {
  const time = (packument as { time?: Record<string, unknown> } | undefined)?.time?.[version];
  const published = typeof time === "string" ? Date.parse(time) : Number.NaN;
  return Number.isNaN(published)
    ? undefined
    : new Date(Math.min(published + 24 * 60 * 60 * 1000, now.getTime())).toISOString();
}

/** Says where a release of a package was built, once its provenance is checked, as `verifiedSource()` does. */
export type ReleaseVerifier = (name: string, version: string) => Promise<VerifiedRelease>;

/**
 * The Goodfellow packages a release of `names` installs: those, and every
 * Goodfellow package their releases at `version` depend on, however deep, as
 * npm's metadata lists them, since all of them are released together.
 */
async function goodfellowPackagesAt(names: string[], version: string, fetchJson: FetchJson): Promise<string[]> {
  const found = new Set(names);
  const queue = [...names];
  for (let name = queue.shift(); name; name = queue.shift()) {
    // A release whose metadata can't be read throws, so the update stops rather than miss what it brings.
    const manifest = (await fetchJson(`${NPM_REGISTRY}/${name}/${version}`)) as {
      dependencies?: Record<string, unknown>;
      optionalDependencies?: Record<string, unknown>;
      peerDependencies?: Record<string, unknown>;
    };
    for (const group of [manifest.dependencies, manifest.optionalDependencies, manifest.peerDependencies]) {
      for (const dependency of Object.keys(group ?? {})) {
        if (isGoodfellowPackage(dependency) && !found.has(dependency)) {
          found.add(dependency);
          queue.push(dependency);
        }
      }
    }
  }
  return [...found].sort();
}

/** Where a release says it was built, in words. */
function builtBy(source: ProvenanceSource): string {
  return `${source.workflow} in ${source.repository}${source.ref ? ` from ${source.ref}` : ""}`;
}

/**
 * What's wrong with each Goodfellow package's release `version`, in words:
 * provenance that's missing, doesn't verify, or names anything but
 * Goodfellow's own release workflow.
 */
async function unverifiedReleases(names: string[], version: string, verify: ReleaseVerifier): Promise<string[]> {
  const problems = await Promise.all(
    names.map(async (name) => {
      const release = await verify(name, version);
      if (!release.ok) return release.message;
      return sameSource(release.source, GOODFELLOW_RELEASE_SOURCE)
        ? undefined
        : `${name} ${version} was built by ${builtBy(release.source)}, not by Goodfellow's release workflow on master.`;
    }),
  );
  return problems.filter((problem): problem is string => problem !== undefined);
}

/** A Goodfellow package as `package-lock.json` installs it: the file it came from, and its `integrity`. */
interface LockedPackage {
  name: string;
  version: string;
  resolved: unknown;
  integrity: unknown;
}

/**
 * The Goodfellow packages `package-lock.json` installs, by name and version,
 * wherever they are in its tree.
 */
async function lockedGoodfellowPackages(root: string): Promise<LockedPackage[]> {
  const lock = JSON.parse(await readFile(join(root, "package-lock.json"), "utf8")) as {
    packages?: Record<string, { version?: unknown; link?: unknown; resolved?: unknown; integrity?: unknown }>;
  };
  const locked = new Map<string, LockedPackage>();
  for (const [path, entry] of Object.entries(lock.packages ?? {})) {
    const at = path.lastIndexOf("node_modules/");
    if (at < 0) continue;
    const name = path.slice(at + "node_modules/".length);
    if (!isGoodfellowPackage(name)) continue;
    // A link is a folder of the site's own, which npm installs nothing into.
    if (entry.link === true) continue;
    if (typeof entry.version !== "string") throw new Error(`${path} in package-lock.json has no version.`);
    const { version, resolved, integrity } = entry;
    locked.set(`${name}@${version} ${String(integrity)}`, { name, version, resolved, integrity });
  }
  // A site always has some, so none means the lockfile isn't one this can read.
  if (locked.size === 0) throw new Error("package-lock.json names no Goodfellow packages.");
  return [...locked.values()];
}

/**
 * What's wrong with each Goodfellow package npm installed, in words: one that
 * didn't come from npm's registry, whose provenance doesn't verify as
 * `unverifiedReleases()` checks it, or whose file isn't the one that
 * provenance is about (its `integrity`).
 */
async function unverifiedInstalls(locked: LockedPackage[], verify: ReleaseVerifier): Promise<string[]> {
  const problems = await Promise.all(
    locked.map(async ({ name, version, resolved, integrity }) => {
      if (typeof resolved !== "string" || !resolved.startsWith(`${NPM_REGISTRY}/`)) {
        return [`${name} ${version} wasn't installed from npm's registry.`];
      }
      const release = await verify(name, version);
      if (!release.ok) return [release.message];
      if (!sameSource(release.source, GOODFELLOW_RELEASE_SOURCE)) {
        return [
          `${name} ${version} was built by ${builtBy(release.source)}, not by Goodfellow's release workflow on master.`,
        ];
      }
      return typeof integrity === "string" && integrity === release.integrity
        ? []
        : [`${name} ${version} as npm installed it isn't the file its provenance is about.`];
    }),
  );
  return problems.flat();
}

/** Goodfellow's packages, which are all released together with the same version. */
function isGoodfellowPackage(name: string): boolean {
  return name.startsWith("@goodfellow-cms/") || name === "goodfellow" || name === "create-goodfellow";
}

/** Who update commits say made them. */
const AUTHOR = ["-c", "user.name=Goodfellow updates", "-c", "user.email=updates@goodfellow.invalid"];

const runCommand: RunCommand = (command, args, cwd) =>
  new Promise((done) => {
    // Shown as it runs, as CI logs show it, and kept to find what the build said.
    let output = "";
    const run = commandToRun(command, args);
    const child = spawn(run.file, run.args, { cwd, stdio: ["ignore", "pipe", "pipe"], shell: run.shell });
    const keep = (chunk: Buffer, to: NodeJS.WriteStream) => {
      output += chunk.toString();
      to.write(chunk);
    };
    child.stdout.on("data", (chunk: Buffer) => keep(chunk, process.stdout));
    child.stderr.on("data", (chunk: Buffer) => keep(chunk, process.stderr));
    child.on("error", (error) => done({ code: 1, output: `${output}${error.message}` }));
    child.on("close", (code) => done({ code: code ?? 1, output }));
  });

/**
 * The first release of Goodfellow whose registry has digests (`r/digests.json`): going back to an older one goes on
 * without checking its blocks, and one of this or a newer release without them is refused, as an install that isn't
 * what npm published.
 */
const FIRST_DIGESTS_RELEASE = "0.14.0";

async function fetchTextFromNetwork(url: string): Promise<string> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.text();
}

/**
 * The release of Goodfellow's registry the site's packages installed, found as `@goodfellow-cms/admin`, which depends
 * on it, finds it, and the SHA-256 of each of its items: `undefined` digests where that release has none, as releases
 * from before they were written don't. Throws where it can't be found or read.
 */
async function installedRegistryDigests(root: string): Promise<{ version: string; digests?: RegistryDigests }> {
  const admin = createRequire(join(root, "package.json")).resolve("@goodfellow-cms/admin/package.json");
  const manifest = createRequire(admin).resolve("@goodfellow-cms/registry/package.json");
  const { version } = JSON.parse(await readFile(manifest, "utf8")) as { version: unknown };
  if (typeof version !== "string") throw new Error(`${manifest} has no version.`);
  let text: string;
  try {
    text = await readFile(join(dirname(manifest), "r", REGISTRY_DIGESTS_FILE), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version };
    throw error;
  }
  const digests = JSON.parse(text) as unknown;
  if (typeof digests !== "object" || digests === null || Array.isArray(digests)) {
    throw new Error(`The registry's ${REGISTRY_DIGESTS_FILE} isn't a list of digests.`);
  }
  return { version, digests: digests as RegistryDigests };
}

async function fetchJsonFromNetwork(url: string): Promise<unknown> {
  const response = await fetch(url, { headers: { accept: "application/json" } });
  if (!response.ok) throw new Error(`${url} answered ${response.status}`);
  return response.json();
}

/**
 * Updates a site to a newer Goodfellow release: its Goodfellow packages and the
 * Puck version they use, and, with `blocks`, blocks from Goodfellow's registry,
 * whose files are replaced only where nobody changed them. Then it installs the packages and
 * builds the site. If either fails, every file goes back as it was. With
 * `publish`, a site that built is published as one commit.
 */
export async function update(options: UpdateOptions = {}): Promise<UpdateResult> {
  const undo: { written: () => boolean; restore: () => Promise<void> } = {
    written: () => false,
    restore: async () => {},
  };
  try {
    return await updateSite(options, undo);
  } catch (error) {
    // Anything else that goes wrong once files are written, such as a file that can't be read, puts them back too.
    if (undo.written()) {
      try {
        await undo.restore();
      } catch (rollbackError) {
        // Both, so a rollback that didn't finish isn't hidden behind the error that started it, or the other way round.
        throw new AggregateError([error, rollbackError], "The update failed, and putting the site back failed too.");
      }
    }
    throw error;
  }
}

async function updateSite(
  options: UpdateOptions,
  undo: { written: () => boolean; restore: () => Promise<void> },
): Promise<UpdateResult> {
  const root = resolve(options.root ?? ".");
  const fetchJson = options.fetchJson ?? fetchJsonFromNetwork;
  const fetchText = options.fetchText ?? fetchTextFromNetwork;
  const run = options.run ?? runCommand;
  const log = options.log ?? ((line: string) => console.log(line));
  const env = options.env ?? process.env;
  // An automatic update installs only what Goodfellow's own release workflow built, as each package's provenance
  // says, so a release published any other way, such as with a stolen npm token, never reaches sites by itself.
  const verify: ReleaseVerifier = options.verifyRelease ?? ((name, version) => verifiedSource(name, version));

  // Only a file that isn't there is missing: one that can't be read stops the update, rather than being taken as
  // missing and written over, or deleted when the update is undone.
  const read = (path: string) =>
    readFile(join(root, path), "utf8").catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT") return undefined;
      throw error;
    });
  const packageText = await readFile(join(root, "package.json"), "utf8");
  const from = siteVersion(packageText);
  if (!from) {
    throw new Error(`${join(root, "package.json")} doesn't use a published release of ${VERSION_PACKAGE}.`);
  }
  const settingsText = await read(UPDATES_FILE);
  const settings = parseUpdateSettings(settingsText);
  const target = options.to ?? "fixes";
  if (target === "automatic" && !settings.automatic) {
    log(`Automatic updates are turned off in ${UPDATES_FILE}, so Goodfellow ${from} stays as it is.`);
    return { state: "up-to-date", from, paused: true };
  }
  const now = options.now ?? new Date();
  const packument = await fetchJson(`${NPM_REGISTRY}/${VERSION_PACKAGE}`);
  // Automatic updates wait until a release is old enough, and never take one that's deprecated.
  const versions = target === "automatic" ? agedReleases(packument, now) : releaseVersions(packument);
  const to = chooseUpdate(from, versions, target === "automatic" ? "fixes" : target, settings.skip);
  const waiting =
    // Only a release too young to install yet: one npm says is deprecated never is.
    target === "automatic" && !to
      ? chooseUpdate(from, agedReleases(packument, now, 0), "fixes", settings.skip)
      : undefined;
  if (waiting) {
    log(
      `Goodfellow ${waiting} isn't installed automatically yet: automatic updates wait until a release is ${UPDATE_AGE_DAYS} days old, and never install one npm says is deprecated. Update with \`--to ${waiting}\` to install it now.`,
    );
  }
  // Fixes leave out newer releases, such as 0.8.0 for a site on 0.7.x, which are only installed when asked for.
  const newer =
    !to && (target === "fixes" || target === "automatic")
      ? availableUpdates(from, versions, settings.skip).newer
      : undefined;
  const upToDate = newer
    ? `Goodfellow ${from} has every fix for its release. ${newer} is a newer release, with new features and changes: update with \`--to latest\` to install it.`
    : `Goodfellow ${from} is up to date.`;
  const siteFiles = options.siteFiles ?? [];
  const current = to ? undefined : await siteFileChanges(siteFiles, from, read);
  const rollback = to !== undefined && compareReleases(to, from) < 0;
  const nextjs = await siteNextjs(from);
  // What the update says of Next.js where it doesn't move it, and what its result says of it.
  const nextjsResult: Pick<UpdateResult, "nextjs"> =
    nextjs.state === "move"
      ? { nextjs: { from: nextjs.from, to: nextjs.to } }
      : nextjs.state === "setup"
        ? { nextjs: { from: nextjs.from, to: nextjs.to, waits: "setup" } }
        : nextjs.state === "later"
          ? { nextjs: { from: nextjs.from, to: nextjs.to, waits: "later" } }
          : {};
  const logNextjs = () => {
    if (nextjs.state === "own") {
      log(`Next.js stays at ${nextjs.from}, which the site chose itself: Goodfellow's Next.js sites use ${nextjs.to}.`);
    } else if (nextjs.state === "setup") {
      log(
        `Next.js stays at ${nextjs.from} for now: this site's setup files check updates with a check from before updates moved Next.js, which would refuse ${nextjs.to}. Once a developer brings them up to date, as "Upgrading an older site" in Goodfellow's docs says, updates move it by themselves.`,
      );
    } else if (nextjs.state === "later" && nextjs.why) {
      log(`Next.js stays at ${nextjs.from} for now, rather than moving to ${nextjs.to}: ${nextjs.why}`);
    } else if (nextjs.state === "later") {
      log(
        `Next.js ${nextjs.to} is installed by a later update: updates that change only Next.js wait until the Goodfellow release the site has installed is ${RELEASE_AGE_DAYS} days old, as the job that publishes them does.`,
      );
    }
  };
  if (!to && current?.changes.length === 0 && !options.blocks && nextjs.state !== "move") {
    log(upToDate);
    if (current.kept.length > 0) log(keptMessage(current.kept));
    logNextjs();
    return { state: "up-to-date", from, ...(current.kept.length > 0 && { kept: current.kept }), ...nextjsResult };
  }
  log(
    !to
      ? current?.changes.length === 0 && !options.blocks && nextjs.state === "move"
        ? `${upToDate} Moving Next.js from ${nextjs.from} to ${nextjs.to}…`
        : `${upToDate} Bringing the site's own files up to date for it…`
      : rollback
        ? `Going back from Goodfellow ${from} to ${to}…`
        : `Updating Goodfellow from ${from} to ${to}…`,
  );

  // Every file the update writes, as it was, to put back if the update doesn't work.
  const originals = new Map<string, string | undefined>();
  const remember = async (path: string) => {
    if (!originals.has(path)) originals.set(path, await read(path));
  };
  const apply = async (change: FileChange) => {
    // Writing what a file already holds changes nothing, so it's left out of what the run changed.
    if ("content" in change && (await read(change.path)) === change.content) return;
    await remember(change.path);
    const file = join(root, change.path);
    if ("delete" in change) await rm(file, { force: true });
    else if ("content" in change) {
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, change.content);
    }
  };
  // Whether packages were installed, which putting the site back undoes.
  let installed = false;
  const restore = async () => {
    // Nothing written and nothing installed, such as where the blocks' record can't be read first: nothing to undo,
    // and reinstalling could only leave the site's packages worse off.
    if (originals.size === 0 && !installed) return;
    for (const [path, text] of originals) {
      const file = join(root, path);
      if (text === undefined) await rm(file, { force: true });
      else await writeFile(file, text);
    }
    // Put the packages back as the lockfile says, for the build that follows.
    // Without scripts on an automatic run, as its install was.
    const restored = await run(
      "npm",
      ["ci", "--no-audit", "--no-fund", ...(target === "automatic" ? ["--ignore-scripts"] : [])],
      root,
    );
    if (restored.code !== 0) {
      throw new Error(
        `Putting the site's packages back didn't work (npm ci exited with ${restored.code}). Run \`npm ci\` to restore them.`,
      );
    }
  };
  undo.written = () => originals.size > 0 || installed;
  undo.restore = restore;
  const failed = async (result: Omit<UpdateResult, "state" | "from" | "to">): Promise<UpdateResult> => {
    await restore();
    log(`The update to ${to ?? from} didn't work, so nothing changed.`);
    return { state: "failed", from, ...(to && { to }), ...(rollback && { rollback }), ...result };
  };

  /**
   * The text of each item fetched from Goodfellow's registry on the network, by name: fetched once, so every block
   * that needs an item, such as a component two blocks share, gets the same text, the one that's checked.
   */
  const fetchedBlocks = new Map<string, string>();

  /**
   * What the update does with the site's Next.js (`planNextjs()`): moves it to the release the Goodfellow release it
   * installs uses, as `@goodfellow-cms/next`'s own `next` there says, or to `SITE_NEXT` where Goodfellow is up to
   * date; or leaves it where the site's setup files would refuse the move (`setup`), or where only Next.js would
   * change and npm might not have its release yet for the job that publishes the update (`later`). Going back
   * leaves Next.js as it is, since an older release would bring back what a newer one fixed. `release` is the
   * site's Goodfellow release.
   */
  async function siteNextjs(
    release: string,
  ): Promise<NextjsPlan | { state: "setup" | "later"; from: string; to: string; why?: string }> {
    const site = JSON.parse(packageText) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    if (rollback || typeof (site.dependencies?.next ?? site.devDependencies?.next) !== "string")
      return { state: "none" };
    let version = SITE_NEXT;
    if (to) {
      const adapter = (await fetchJson(`${NPM_REGISTRY}/${NEXTJS_ADAPTER}/${to}`).catch(() => undefined)) as
        | { devDependencies?: Record<string, unknown> }
        | undefined;
      const released = adapter?.devDependencies?.next;
      if (typeof released === "string" && releaseVersion(released) === released) version = released;
      // An older Next.js than the new release's is still one Goodfellow's sites use, and npm has it.
      else log(`npm doesn't say which Next.js ${NEXTJS_ADAPTER} ${to} uses, so the update takes ${SITE_NEXT}.`);
    }
    const plan = planNextjs(site, version);
    if (plan.state !== "move") return plan;
    if (!to)
      return nextjsOnlyPlan(root, plan, release, packument, now, read, Boolean(options.commit && !options.publish));
    // A job that runs the site's setup files' check publishes what's only committed here, and one from before
    // updates moved Next.js refuses the whole update where it changes it, so Goodfellow is updated without it.
    if (options.commit && !options.publish) {
      const checked = await checkSetupForNextjs(root, plan, read);
      if (checked) return checked;
    }
    return plan;
  }

  /**
   * Whether the blocks fetched from Goodfellow's registry are what `release` built, by the digests of the registry
   * npm installed, which is checked against npm's own record of the release: a block's files are the site's code, and
   * the address that served them could have answered with anything. Only going back to a release from before
   * registries had digests goes on without them, which it says: every newer release has them.
   */
  async function blocksAsReleased(release: string): Promise<boolean> {
    if (fetchedBlocks.size === 0) return true;
    let installedRegistry: Awaited<ReturnType<typeof installedRegistryDigests>>;
    try {
      installedRegistry = await installedRegistryDigests(root);
    } catch (error) {
      log(`The blocks registry npm installed can't be read: ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
    if (installedRegistry.version !== release) {
      log(
        `The blocks registry installed is ${installedRegistry.version}, not ${release}, so its blocks can't be checked.`,
      );
      return false;
    }
    const { digests } = installedRegistry;
    if (!digests) {
      if (rollback && compareReleases(release, options.digestsSince ?? FIRST_DIGESTS_RELEASE) < 0) {
        log(`Goodfellow ${release}'s blocks can't be checked, since its registry has no digests.`);
        return true;
      }
      log(`Goodfellow ${release}'s blocks registry has no digests, so its blocks can't be checked.`);
      return false;
    }
    for (const [name, text] of fetchedBlocks) {
      if (!Object.hasOwn(digests, name) || digests[name] !== (await hashText(text))) {
        log(`The block ${name} that was downloaded isn't the one Goodfellow ${release} released.`);
        return false;
      }
    }
    return true;
  }

  /**
   * Blocks from Goodfellow's registry, from `release`'s registry, as changes to write where nobody changed them, which
   * aren't written yet, so nothing can run them before `blocksAsReleased()` has checked them; the files someone did
   * change, or a failure.
   */
  async function updateBlocks(
    release: string,
  ): Promise<{ kept: string[]; changes: FileChange[] } | { failed: UpdateResult }> {
    const kept: string[] = [];
    const changes: FileChange[] = [];
    // What the changes so far would leave, which each block's plan reads, as a component two blocks share is.
    const pending = new Map<string, string | undefined>();
    const readPlanned = async (path: string) => (pending.has(path) ? pending.get(path) : read(path));
    let record: ReturnType<typeof parseInstalledRecord>;
    try {
      // Only a site without the record has no blocks: one that's there but can't be read isn't taken as empty,
      // which would skip every block.
      record = parseInstalledRecord(await read(INSTALLED_RECORD_FILE));
    } catch {
      // What was written before is put back, as for any other failure.
      log(`${INSTALLED_RECORD_FILE} can't be read, so the blocks weren't updated.`);
      return { failed: await failed({ step: "blocks" }) };
    }
    const registries = { [GOODFELLOW_REGISTRY]: options.registry ?? goodfellowRegistryUrl(release) };
    // Goodfellow's own release is fetched as text, so what came can be checked against the release npm installs.
    const prefix = options.registry ? undefined : goodfellowRegistryUrl(release).replace("{name}.json", "");
    const fetchItem: FetchJson = async (url) => {
      if (!prefix || !url.startsWith(prefix)) return fetchJson(url);
      // Only an item's own address, which the release's digests can check: anything else there, such as one with a
      // query, is refused.
      const name = /^([^/?#]+)\.json$/.exec(url.slice(prefix.length))?.[1];
      if (!name) throw new RegistryError({ code: "changed", url });
      let text = fetchedBlocks.get(name);
      if (text === undefined) {
        text = await fetchText(url);
        fetchedBlocks.set(name, text);
      }
      return JSON.parse(text);
    };
    const dependencies = (JSON.parse(packageText) as { dependencies?: Record<string, string> }).dependencies;
    const packages = [...REGISTRY_PACKAGES, ...Object.keys(dependencies ?? {})];
    for (const [name, block] of Object.entries(record.blocks)) {
      if (!block.source.startsWith(`${GOODFELLOW_REGISTRY}/`)) continue;
      try {
        const plan = await planUpdate({
          name,
          record,
          registries,
          fetchJson: fetchItem,
          readFile: readPlanned,
          packages,
        });
        for (const change of plan.changes) {
          changes.push(change);
          pending.set(change.path, "content" in change ? change.content : undefined);
        }
        record = plan.record;
        kept.push(...plan.kept);
      } catch (error) {
        if (!(error instanceof RegistryError)) {
          // Such as a block's file that can't be read, which is never taken as missing and written over.
          log(`The block ${name} couldn't be updated: ${error instanceof Error ? error.message : String(error)}`);
          return { failed: await failed({ step: "blocks" }) };
        }
        // A block newer than the release the site goes back to stays as it is.
        if (rollback && error.problem.code === "unreachable") {
          log(`The block ${name} isn't in Goodfellow ${release}'s blocks, so it stays as it is.`);
          continue;
        }
        log(`The block ${name} couldn't be updated: ${error.problem.code}.`);
        return { failed: await failed({ step: "blocks" }) };
      }
    }
    return { kept, changes };
  }

  // Goodfellow is up to date, but files of the site's own, or with `blocks` its registry blocks, may not be yet:
  // they're all this run changes.
  if (!to && current) {
    for (const change of current.changes) await apply(change);
    const kept = [...current.kept];
    if (nextjs.state === "move") {
      const site = JSON.parse(packageText) as Parameters<typeof withNextjs>[0];
      await apply({ path: "package.json", content: `${JSON.stringify(withNextjs(site, nextjs), null, 2)}\n` });
      await remember("package-lock.json");
      log("Installing packages…");
      // What npm had `RELEASE_AGE_DAYS` ago, as the job that publishes the update takes, which has Next.js's release
      // (`siteNextjs()`).
      const install = [
        "install",
        "--no-audit",
        "--no-fund",
        `--before=${new Date(now.getTime() - RELEASE_AGE_DAYS * DAY).toISOString()}`,
        ...(target === "automatic" ? ["--ignore-scripts"] : []),
      ];
      installed = true;
      if ((await run("npm", install, root)).code !== 0) {
        return failed({ step: "install", files: current.changes.map((change) => change.path) });
      }
      if (target === "automatic") {
        const problems = await lockedGoodfellowPackages(root).then(
          (locked) => unverifiedInstalls(locked, verify),
          (error: unknown) => [
            `The packages npm installed couldn't be read: ${error instanceof Error ? error.message : String(error)}`,
          ],
        );
        if (problems.length > 0) {
          for (const problem of problems) log(problem);
          return failed({ step: "provenance" });
        }
      }
    }
    if (options.blocks) {
      const blocks = await updateBlocks(from);
      if ("failed" in blocks) return blocks.failed;
      if (!(await blocksAsReleased(from))) return failed({ step: "blocks" });
      for (const change of blocks.changes) await apply(change);
      kept.push(...blocks.kept);
    }
    const files = current.changes.map((change) => change.path);
    if (originals.size === 0) {
      log(upToDate);
      if (kept.length > 0) log(keptMessage(kept));
      logNextjs();
      return { state: "up-to-date", from, ...(kept.length > 0 && { kept }), ...nextjsResult };
    }
    log(nextjs.state === "move" && files.length === 0 ? "Building the site with it…" : "Building the site with them…");
    const built = await run("npm", ["run", "build"], root);
    if (built.code !== 0) {
      const cause = findBuildCause(built.output);
      return failed({ step: "build", ...(cause && { cause }), files });
    }
    const message =
      nextjs.state !== "move"
        ? `Update the site's files for Goodfellow ${from}`
        : files.length === 0 && !options.blocks
          ? `Update Next.js to ${nextjs.to}`
          : `Update the site's files for Goodfellow ${from}, and Next.js to ${nextjs.to}`;
    if ((options.publish || options.commit) && !(await publish(message))) {
      return failed({ step: "publish", files });
    }
    const brought = [...originals.keys()].filter(
      (path) => nextjs.state !== "move" || (path !== "package.json" && path !== "package-lock.json"),
    );
    if (brought.length > 0) log(`Brought these files up to date for Goodfellow ${from}:\n  ${brought.join("\n  ")}`);
    if (nextjs.state === "move") log(`Moved Next.js from ${nextjs.from} to ${nextjs.to}.`);
    if (kept.length > 0) log(keptMessage(kept));
    logNextjs();
    return {
      state: "up-to-date",
      from,
      ...(files.length > 0 && { files }),
      ...(kept.length > 0 && { kept }),
      ...nextjsResult,
    };
  }
  if (!to) return { state: "up-to-date", from };

  // Every Goodfellow package to the same release, and Puck to the version that release uses.
  const site = JSON.parse(packageText) as Record<string, unknown> & {
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  if (target === "automatic") {
    // The site's own Goodfellow packages, and the ones they bring, such as @goodfellow-cms/ai with the Next.js adapter.
    const problems = await goodfellowPackagesAt(
      [...new Set([...Object.keys(site.dependencies ?? {}), ...Object.keys(site.devDependencies ?? {})])].filter(
        isGoodfellowPackage,
      ),
      to,
      fetchJson,
    ).then(
      (names) => unverifiedReleases(names, to, verify),
      (error: unknown) => [
        `Goodfellow ${to}'s packages couldn't be read from npm: ${error instanceof Error ? error.message : String(error)}`,
      ],
    );
    if (problems.length > 0) {
      for (const problem of problems) log(problem);
      log(
        `Goodfellow ${to} isn't installed automatically, since it can't be shown to come from Goodfellow's releases.`,
      );
      // Nothing has changed yet, so there's nothing to put back.
      return { state: "failed", from, to, step: "provenance" };
    }
  }
  const manifest = (await fetchJson(`${NPM_REGISTRY}/${VERSION_PACKAGE}/${to}`).catch(() => ({}))) as {
    dependencies?: Record<string, string>;
    peerDependencies?: Record<string, string>;
  };
  const puck = releaseVersion(
    manifest.dependencies?.["@puckeditor/core"] ?? manifest.peerDependencies?.["@puckeditor/core"] ?? "",
  );
  for (const dependencies of [site.dependencies, site.devDependencies]) {
    for (const [name, range] of Object.entries(dependencies ?? {})) {
      if (!dependencies) continue;
      if (isGoodfellowPackage(name)) dependencies[name] = `${/^[\^~]?/.exec(range)?.[0] ?? ""}${to}`;
      else if (name === "@puckeditor/core" && puck) dependencies[name] = puck;
    }
  }
  // Next.js to the release Goodfellow's Next.js sites use, where the site has the one Goodfellow wrote.
  const moved = nextjs.state === "move" ? withNextjs(site, nextjs) : site;
  // Overrides that fix security advisories, for sites made before Goodfellow added them.
  const { overrides, added } = withSiteOverrides(site.overrides);
  moved.overrides = overrides;
  await apply({ path: "package.json", content: `${JSON.stringify(moved, null, 2)}\n` });
  await remember("package-lock.json");
  // npm keeps a package's own copy its lockfile already has, though an override no longer allows it, so the copies
  // of what an added override replaces are left out for npm to install again.
  const lockText = added.length > 0 ? await read("package-lock.json") : undefined;
  if (lockText) {
    const lock = JSON.parse(lockText) as { packages?: Record<string, LockfileEntry> };
    const replaced = outdatedOverriddenCopies(lock.packages ?? {}, overrides, added);
    for (const path of replaced) delete lock.packages?.[path];
    if (replaced.length > 0) await apply({ path: "package-lock.json", content: `${JSON.stringify(lock, null, 2)}\n` });
  }

  // Going back skips the release the site went back from, so automatic updates don't install it again;
  // choosing a release no longer skips it.
  const exact = releaseVersion(target) === to;
  const skip = [...settings.skip.filter((version) => !(exact && version === to)), ...(rollback ? [from] : [])];
  const settingsFile = updateSettingsFile({ ...settings, skip });
  if (settingsFile !== updateSettingsFile(settings)) {
    // Content kept in a repository of its own is only a copy here, and isn't the code's to publish.
    if (existsSync(join(root, CONTENT_REPOSITORY_DIR, SITE_FILE))) {
      if (rollback) {
        log(
          `This site's content is kept in a repository of its own: add ${from} to "skip" in its ${UPDATES_FILE} there, or turn automatic updates off, so the nightly update doesn't install it again.`,
        );
      }
    } else await apply({ path: UPDATES_FILE, content: settingsFile });
  }

  // With `blocks`, blocks from Goodfellow's registry, from the release being installed.
  const kept: string[] = [];
  // Written only once npm has installed the release they're checked against, and they've been checked, so no package's
  // install script, nor the site's own, such as a `prepare` that builds it, runs them before.
  const blockChanges: FileChange[] = [];
  if (options.blocks) {
    const blocks = await updateBlocks(to);
    if ("failed" in blocks) return blocks.failed;
    blockChanges.push(...blocks.changes);
    kept.push(...blocks.kept);
  }

  // Files of the site's own, as the release being installed writes them.
  const own = await siteFileChanges(siteFiles, to, read);
  for (const change of own.changes) await apply(change);
  kept.push(...own.kept);
  const files = own.changes.map((change) => change.path);

  log("Installing packages…");
  // Only what npm had a day after the release came out, so a package published (or taken over) since
  // isn't installed into every site that updates overnight. The day lets in the release's own packages,
  // published one after another.
  const before = to ? installedBefore(packument, to, now) : undefined;
  // An automatic update runs no package's install script, whatever the site's `.npmrc` says, since what npm installed
  // is checked only once it has.
  const install = [
    "install",
    "--no-audit",
    "--no-fund",
    ...(before ? [`--before=${before}`] : []),
    ...(target === "automatic" ? ["--ignore-scripts"] : []),
  ];
  installed = true;
  if ((await run("npm", install, root)).code !== 0) return failed({ step: "install" });
  // What npm installed may not be what its metadata said, such as a newer release a range takes, so an automatic
  // update checks every Goodfellow package the lockfile names before any of the site's code runs.
  if (target === "automatic") {
    const problems = await lockedGoodfellowPackages(root).then(
      (locked) => unverifiedInstalls(locked, verify),
      (error: unknown) => [
        `The packages npm installed couldn't be read: ${error instanceof Error ? error.message : String(error)}`,
      ],
    );
    if (problems.length > 0) {
      for (const problem of problems) log(problem);
      return failed({ step: "provenance" });
    }
  }
  // Blocks are fetched before the release is installed, so they're checked against it once it is, and only then
  // written, before any of their code runs.
  if (!(await blocksAsReleased(to))) return failed({ step: "blocks" });
  for (const change of blockChanges) await apply(change);
  log("Building the site with the update…");
  const built = await run("npm", ["run", "build"], root);
  if (built.code !== 0) {
    const cause = findBuildCause(built.output);
    return failed({ step: "build", ...(cause && { cause }) });
  }

  if (
    (options.publish || options.commit) &&
    !(await publish(
      rollback
        ? `Go back to Goodfellow ${to}`
        : nextjs.state === "move"
          ? `Update Goodfellow to ${to}, and Next.js to ${nextjs.to}`
          : `Update Goodfellow to ${to}`,
    ))
  ) {
    return failed({ step: "publish" });
  }

  log(
    rollback
      ? `Went back from Goodfellow ${from} to ${to}. Updates won't install ${from} again.`
      : `Updated Goodfellow from ${from} to ${to}.`,
  );
  if (nextjs.state === "move") log(`Moved Next.js from ${nextjs.from} to ${nextjs.to}.`);
  if (files.length > 0) log(`Brought these files up to date for it:\n  ${files.join("\n  ")}`);
  if (kept.length > 0) log(keptMessage(kept));
  logNextjs();
  return {
    state: "updated",
    from,
    to,
    kept,
    ...(files.length > 0 && { files }),
    ...(rollback && { rollback }),
    ...nextjsResult,
  };

  /** Commits what the update wrote and pushes it, unless only committing, saying whether that worked. */
  async function publish(message: string): Promise<boolean> {
    const branch = options.branch ?? env.GITHUB_REF_NAME ?? env.CI_DEFAULT_BRANCH ?? "main";
    const head = (await run("git", ["rev-parse", "HEAD"], root)).output.trim();
    const paths = [...originals.keys()];
    const push = options.publish === true;
    const steps: string[][] = [
      ["add", "--all", "--", ...paths],
      [...AUTHOR, "commit", "--message", message],
      ...(push ? [["push", "origin", `HEAD:refs/heads/${branch}`]] : []),
    ];
    for (const args of steps) {
      if ((await run("git", args, root)).code === 0) continue;
      // Someone may have published meanwhile: nothing is lost, and the next run tries again.
      if (head) await run("git", ["reset", "--hard", head], root);
      return false;
    }
    if (env.GITHUB_OUTPUT && !push) await appendFile(env.GITHUB_OUTPUT, "commit=true\n");
    else if (env.GITHUB_OUTPUT) {
      const sha = (await run("git", ["rev-parse", "HEAD"], root)).output.trim();
      await appendFile(env.GITHUB_OUTPUT, `sha=${sha}\n`);
    }
    return true;
  }
}

/** A day, in milliseconds. */
const DAY = 24 * 60 * 60 * 1000;

/** The Next.js adapter, whose release says which Next.js it was built with (`siteNextjs()`). */
const NEXTJS_ADAPTER = "@goodfellow-cms/next";

type NextjsDecision = NextjsPlan | { state: "setup" | "later"; from: string; to: string; why?: string };

async function checkSetupForNextjs(
  root: string,
  plan: { from: string; to: string },
  read: (path: string) => Promise<string | undefined>,
): Promise<{ state: "setup" | "later"; from: string; to: string; why?: string } | undefined> {
  // A setup file that can't be read only keeps Next.js where it is: Goodfellow itself is still updated.
  let texts: (string | undefined)[];
  try {
    const workflows = await readdir(join(root, ".github", "workflows")).catch((error: NodeJS.ErrnoException) => {
      if (error.code === "ENOENT" || error.code === "ENOTDIR") return [];
      throw error;
    });
    const paths = [
      ...workflows.filter((name) => /\.ya?ml$/.test(name)).map((name) => `.github/workflows/${name}`),
      ".gitlab-ci.yml",
      "bitbucket-pipelines.yml",
    ];
    texts = await Promise.all(paths.map((path) => read(path)));
  } catch (error) {
    const why = `the site's setup files can't be read (${error instanceof Error ? error.message : String(error)}).`;
    return { state: "later", from: plan.from, to: plan.to, why };
  }
  if (setupRefusesNextjs(texts)) return { state: "setup", from: plan.from, to: plan.to };
  return undefined;
}

async function nextjsOnlyPlan(
  root: string,
  plan: Extract<NextjsPlan, { state: "move" }>,
  release: string,
  packument: unknown,
  now: Date,
  read: (path: string) => Promise<string | undefined>,
  checkSetup: boolean,
): Promise<NextjsDecision> {
  if (checkSetup) {
    const checked = await checkSetupForNextjs(root, plan, read);
    if (checked) return checked;
  }
  // With no Goodfellow release to install, the job that publishes the update writes the lockfile with what npm had
  // `RELEASE_AGE_DAYS` ago, so this waits until Next.js's release is surely that old: it came out before the
  // Goodfellow release that's installed, which carries it. That can be newer than the one package.json names, where
  // it names a range, so the later of the two counts.
  let installed: string | undefined;
  try {
    const lock = JSON.parse((await read("package-lock.json")) ?? "{}") as {
      packages?: Record<string, { version?: unknown }>;
    };
    const version = lock.packages?.[`node_modules/${VERSION_PACKAGE}`]?.version;
    installed = typeof version === "string" && releaseVersion(version) === version ? version : undefined;
  } catch {
    installed = undefined;
  }
  const carrier = installed && compareReleases(installed, release) > 0 ? installed : release;
  const time = (packument as { time?: Record<string, unknown> } | undefined)?.time?.[carrier];
  const published = typeof time === "string" ? Date.parse(time) : Number.NaN;
  if (Number.isNaN(published)) {
    const why = `npm doesn't say when Goodfellow ${carrier} came out, which says when npm surely has its Next.js.`;
    return { state: "later", from: plan.from, to: plan.to, why };
  }
  if (now.getTime() - published < RELEASE_AGE_DAYS * DAY) {
    return { state: "later", from: plan.from, to: plan.to };
  }
  return plan;
}

/** Whether a site whose Goodfellow release is current has a Next.js-only move ready to run. */
export async function nextjsUpdateReady(
  root: string,
  packageText: string,
  release: string,
  packument: unknown,
  now: Date,
  read: (path: string) => Promise<string | undefined>,
): Promise<boolean> {
  let site: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> };
  try {
    site = JSON.parse(packageText) as typeof site;
  } catch {
    return false;
  }
  if (typeof (site.dependencies?.next ?? site.devDependencies?.next) !== "string") return false;
  const plan = planNextjs(site, SITE_NEXT);
  if (plan.state !== "move") return false;
  return (await nextjsOnlyPlan(root, plan, release, packument, now, read, true)).state === "move";
}

function keptMessage(kept: readonly string[]): string {
  return `Kept these files as they were, since someone changed them:\n  ${kept.join("\n  ")}`;
}
