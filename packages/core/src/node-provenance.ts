/**
 * Checking, where the site is built, that a plugin or theme installed before
 * it's `RELEASE_AGE_DAYS` old may be: the admin panel's choice is only a
 * request, since a browser can lie. A release counts only with provenance
 * whose Sigstore signature verifies (`sigstore`, loaded only here, never in
 * browsers), signed by the workflow its statement names, about this very
 * package file, from the same repository and workflow as the release it
 * updates. Then the lockfile is written with that release, and nothing newer
 * than it (`writeEarlyLockfile()`, which `goodfellow-early` runs in sites'
 * lockfile jobs); a theme's is checked as the site builds (`checkEarlyTheme()`).
 */
import { execFile, spawn } from "node:child_process";
import { readFileSync } from "node:fs";
import { readFile, rm, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join, win32 } from "node:path";
import { promisify } from "node:util";
import { INSTALLED_PLUGINS_FILE, THEME_FILE } from "./content/paths.js";
import type { FileChange } from "./content/store.js";
import { type ThemeRecord, themeRecordSchema } from "./content/themes.js";
import {
  type EarlyInstall,
  type EarlyInstallCheck,
  type EarlyInstallProblem,
  type EarlyProblem,
  earlyInstallsIn,
  type ProvenanceProblem,
} from "./early-installs.js";
import { hasLegacyPeerDeps, type LegacyPeerDepsOptions } from "./lockfile-check.js";
import { getPackageJson, oldEnough, type PackageFetch, packageMetadataUrl, RELEASE_AGE_DAYS } from "./npm-packages.js";
import { parseInstalledPlugins } from "./plugin-packages.js";
import {
  attestationsUrl,
  type ProvenanceSource,
  type ProvenanceStatement,
  provenanceAttestation,
  sameRef,
  sameSource,
} from "./provenance.js";
import { compareReleases, NPM_REGISTRY } from "./updates.js";

/** Who must have signed a statement: the OpenID issuer and the workflow's identity in the certificate. */
export interface SignerIdentity {
  issuer: string;
  uri: string;
}

/** Checks a Sigstore bundle's signature, certificate, and transparency log entries, throwing when it can't. */
export type BundleVerifier = (bundle: unknown, identity: SignerIdentity) => Promise<void>;

/** Sigstore's own verification, with its public trust root, loaded only when it's used. */
export function sigstoreVerifier(): BundleVerifier {
  return async (bundle, identity) => {
    const { verify } = await import("sigstore");
    await verify(bundle as Parameters<typeof verify>[0], {
      certificateIssuer: identity.issuer,
      certificateIdentityURI: identity.uri,
    });
  };
}

/**
 * The identity a workflow's certificate has, where npm's provenance comes
 * from: GitHub Actions' and GitLab.com's. Other places can't be checked, so
 * their releases are never installed early.
 */
export function signerIdentity(statement: ProvenanceStatement): SignerIdentity | undefined {
  if (!statement.ref) return undefined;
  const host = /^https:\/\/([^/]+)\//.exec(statement.repositoryUrl)?.[1]?.toLowerCase();
  if (host === "github.com") {
    return {
      issuer: "https://token.actions.githubusercontent.com",
      uri: `${statement.repositoryUrl}/${statement.workflow}@${statement.ref}`,
    };
  }
  if (host === "gitlab.com") {
    return { issuer: "https://gitlab.com", uri: `${statement.repositoryUrl}//${statement.workflow}@${statement.ref}` };
  }
  return undefined;
}

export interface ProvenanceOptions {
  fetch?: PackageFetch;
  verify?: BundleVerifier;
  now?: Date;
}

/** A release's verified source and when it was published, or why it has none. */
export type VerifiedRelease =
  | {
      ok: true;
      source: ProvenanceSource;
      published: string;
      /** The file's `integrity` the provenance was checked against, as npm's lockfiles name it. */
      integrity?: string;
    }
  | { ok: false; problem: ProvenanceProblem; published?: string; message: string };

function hexOf(integrity: string): string | undefined {
  const match = /^sha512-(.+)$/.exec(integrity);
  return match?.[1] ? Buffer.from(match[1], "base64").toString("hex") : undefined;
}

/** The package URL npm's statements name a release by: `pkg:npm/name@1.0.0`, `pkg:npm/%40scope/name@1.0.0`. */
function packageUrls(name: string, version: string): string[] {
  return [`pkg:npm/${name}@${version}`, `pkg:npm/${name.replace(/^@/, "%40")}@${version}`];
}

/**
 * Where a release was built, from its provenance, once its signature is
 * checked: signed by the workflow the statement names, about the file npm
 * serves for this release (its `integrity`).
 */
export async function verifiedSource(
  name: string,
  version: string,
  options: ProvenanceOptions = {},
): Promise<VerifiedRelease> {
  const fetcher = options.fetch ?? ((url) => fetch(url));
  let metadata: { versions?: Record<string, { dist?: { integrity?: unknown } }>; time?: Record<string, string> };
  let answer: unknown;
  try {
    metadata = (await getPackageJson(packageMetadataUrl(name), fetcher)) as typeof metadata;
    const published = metadata.time?.[version];
    const integrity = metadata.versions?.[version]?.dist?.integrity;
    if (!published || typeof integrity !== "string") {
      return { ok: false, problem: "unavailable", message: `npm has no release ${version} of ${name}.` };
    }
    try {
      answer = await getPackageJson(attestationsUrl(name, version), fetcher);
    } catch {
      return { ok: false, problem: "no-provenance", published, message: `${name} ${version} has no provenance.` };
    }
    const found = provenanceAttestation(answer);
    if (!found)
      return { ok: false, problem: "no-provenance", published, message: `${name} ${version} has no provenance.` };
    // An `integrity` that isn't SHA-512 gives no digest, which a subject without one would otherwise match.
    const digest = hexOf(integrity);
    const about =
      digest !== undefined &&
      found.statement.subjects.some(
        (subject) => packageUrls(name, version).includes(subject.name) && subject.sha512 === digest,
      );
    const identity = signerIdentity(found.statement);
    if (!about || !identity) {
      return {
        ok: false,
        problem: "unverified",
        published,
        message: `${name} ${version}'s provenance isn't about the file npm serves, or names a workflow that can't be checked.`,
      };
    }
    try {
      await (options.verify ?? sigstoreVerifier())(found.bundle, identity);
    } catch (error) {
      return {
        ok: false,
        problem: "unverified",
        published,
        message: `${name} ${version}'s provenance didn't verify: ${(error as Error).message}`,
      };
    }
    return {
      ok: true,
      published,
      integrity,
      // The ref is the certificate's, as `identity` named it, so it's as verified as the rest.
      source: { repository: found.statement.repository, workflow: found.statement.workflow, ref: found.statement.ref },
    };
  } catch (error) {
    return {
      ok: false,
      problem: "unavailable",
      message: `${name} ${version} couldn't be read: ${(error as Error).message}`,
    };
  }
}

export type EarlyCheck =
  | { ok: true; published: string; young: boolean }
  | { ok: false; problem: EarlyProblem; message: string };

/**
 * Whether a release installed early may be: an update of the release the
 * site had (`installed`, where that's known), with both releases' verified
 * provenance from the record's repository and workflow. A release old enough
 * by now needs none of that.
 */
export async function checkEarlyInstall(
  install: EarlyInstall,
  installed: string | undefined,
  options: ProvenanceOptions = {},
): Promise<EarlyCheck> {
  const { name, release, early } = install;
  const now = options.now ?? new Date();
  const next = await verifiedSource(name, release, options);
  // Old enough, it's no longer early, whatever the site had before it.
  if (next.published && oldEnough({ published: next.published }, now)) {
    return { ok: true, published: next.published, young: false };
  }
  if (installed !== undefined && installed !== early.from) {
    return {
      ok: false,
      problem: "not-installed",
      message: `${name} ${release} was installed early as an update of ${early.from}, but the site had ${installed || "no release of it"}.`,
    };
  }
  if (compareReleases(release, early.from) <= 0) {
    return { ok: false, problem: "not-newer", message: `${name} ${release} isn't newer than ${early.from}.` };
  }
  if (!next.ok) return { ok: false, problem: next.problem, message: next.message };
  const before = await verifiedSource(name, early.from, options);
  if (!before.ok) return { ok: false, problem: before.problem, message: before.message };
  if (!sameSource(next.source, early) || !sameSource(before.source, early)) {
    return {
      ok: false,
      problem: "other-source",
      message: `${name} ${release} was built by ${next.source.repository} (${next.source.workflow}) and ${early.from} by ${before.source.repository} (${before.source.workflow}), not both by ${early.repository} (${early.workflow}).`,
    };
  }
  // Built from the branch the release before was, or from a tag where it was: a branch only a writer pushed to can
  // run the same workflow file.
  if (!sameRef(next.source.ref, before.source.ref)) {
    return {
      ok: false,
      problem: "other-source",
      message: `${name} ${release} was built from ${next.source.ref ?? "an unknown ref"}, and ${early.from} from ${before.source.ref ?? "an unknown ref"}.`,
    };
  }
  return { ok: true, published: next.published, young: true };
}

/** Thrown when an early install can't be used, naming each. */
export class EarlyInstallError extends Error {
  override name = "EarlyInstallError";
  constructor(readonly problems: EarlyInstallProblem[]) {
    super(
      `These were installed before they were ${RELEASE_AGE_DAYS} days old, which their provenance doesn't allow:\n${problems.map((found) => `  ${found.message}`).join("\n")}`,
    );
  }
}

/** Runs npm in a folder, for `writeEarlyLockfile()`; tests pass their own. */
export type NpmRunner = (args: string[], cwd: string) => Promise<number>;

/**
 * What npm's arguments may hold here: its options, package names, exact
 * releases and dates. Names and releases come from the site's install
 * records, which anyone who can publish the site can change, so anything
 * else is refused, though npm runs without a shell (`npmCommand()`).
 */
const NPM_ARGUMENT = /^[\w@+=:,./~-]+$/;

/**
 * npm without a shell: on Windows, where `npm` is a .cmd file that only
 * cmd.exe starts, its own script run by this Node, so no argument is ever
 * read by a shell.
 */
export function npmCommand(
  args: readonly string[],
  platform: NodeJS.Platform = process.platform,
  execPath = process.execPath,
  env: Readonly<Record<string, string | undefined>> = process.env,
): { file: string; args: string[] } {
  if (platform !== "win32") return { file: "npm", args: [...args] };
  const own = env.npm_execpath;
  const cli = own?.endsWith("npm-cli.js")
    ? own
    : win32.join(win32.dirname(execPath), "node_modules", "npm", "bin", "npm-cli.js");
  return { file: execPath, args: [cli, ...args] };
}

const runNpm: NpmRunner = (args, cwd) =>
  new Promise((done) => {
    if (!args.every((arg) => NPM_ARGUMENT.test(arg))) {
      done(1);
      return;
    }
    const run = npmCommand(args);
    const child = spawn(run.file, run.args, { cwd, stdio: "inherit" });
    child.on("error", () => done(1));
    child.on("close", (code) => done(code ?? 1));
  });

const LOCK_ONLY = ["--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"];

async function readJson(path: string): Promise<Record<string, unknown> | undefined> {
  const text = await readFile(path, "utf8").catch(() => undefined);
  return text === undefined ? undefined : (JSON.parse(text) as Record<string, unknown>);
}

/** The release of a package the lockfile has, as installed in the site. */
function lockedRelease(lock: Record<string, unknown> | undefined, name: string): string | undefined {
  const entry = (lock?.packages as Record<string, { version?: unknown }> | undefined)?.[`node_modules/${name}`];
  return typeof entry?.version === "string" ? entry.version : undefined;
}

/**
 * Whether the lockfile has every package and range `package.json` names, as
 * `LOCKFILE_CHECK` asks: in its root's entry, and each as an entry of its own
 * under `node_modules/`, but for a peer npm doesn't install (one marked
 * optional, or any where npm's effective config — environment, `npmrc`, user,
 * or global config — sets `legacy-peer-deps`).
 */
export function lockfileMatches(
  site: Record<string, unknown>,
  lock: Record<string, unknown> | undefined,
  npmrc = "",
  options?: LegacyPeerDepsOptions,
): boolean {
  const packages = (lock?.packages ?? {}) as Record<string, Record<string, unknown>>;
  const root = packages[""];
  if (!root) return false;
  const same = (a: unknown, b: unknown) =>
    JSON.stringify(Object.entries((a as object) ?? {}).sort()) ===
    JSON.stringify(Object.entries((b as object) ?? {}).sort());
  const env = options?.env ?? process.env;
  const home = options?.home ?? env.HOME ?? env.USERPROFILE ?? homedir();
  const globalPrefix =
    options?.globalPrefix ??
    (process.platform === "win32"
      ? env.APPDATA
        ? join(env.APPDATA, "npm")
        : dirname(process.execPath)
      : env.PREFIX || dirname(dirname(process.execPath)));
  const readConfig =
    options?.readFile ??
    ((filePath: string) => {
      try {
        return readFileSync(filePath, "utf8");
      } catch {
        return undefined;
      }
    });
  const legacy = hasLegacyPeerDeps(npmrc, {
    ...options,
    env,
    home,
    globalPrefix,
    readFile: readConfig,
  });
  const meta = (site.peerDependenciesMeta ?? {}) as Record<string, { optional?: unknown } | undefined>;
  const unneeded = (key: string, name: string) =>
    key === "peerDependencies" && (legacy || meta[name]?.optional === true);
  return ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"].every(
    (key) =>
      same(site[key], root[key]) &&
      Object.keys((site[key] as object) ?? {}).every(
        (name) => unneeded(key, name) || Object.hasOwn(packages, `node_modules/${name}`),
      ),
  );
}

/**
 * Writes the lockfile, in a site's lockfile job, where plugins were installed
 * early: nothing when it has everything `package.json` names. Otherwise each
 * plugin installed early and still too new is checked first
 * (`checkEarlyInstall()`, with the release the lockfile has as the one
 * installed, unless it has this one already), throwing an `EarlyInstallError`
 * and changing nothing if any can't be used. Then the lockfile is written for
 * everything else with releases `RELEASE_AGE_DAYS` old, as ever, with those
 * plugins at the releases they update, and each is installed at its release
 * with nothing published after it, so its packages can't bring anything newer
 * than it; and anything else it brings has to be `RELEASE_AGE_DAYS` old, as
 * anything an install adds does, or it throws, putting the lockfile back as it
 * was. Returns whether it wrote the lockfile, and the plugins it installed
 * early.
 */
export async function writeEarlyLockfile(
  root: string,
  options: ProvenanceOptions & { npm?: NpmRunner } = {},
): Promise<{ written: boolean; early: EarlyInstall[] }> {
  const packagePath = join(root, "package.json");
  const packageText = await readFile(packagePath, "utf8");
  const site = JSON.parse(packageText) as Record<string, unknown> & { dependencies?: Record<string, string> };
  const lock = await readJson(join(root, "package-lock.json"));
  const npmrc = await readFile(join(root, ".npmrc"), "utf8").catch(() => "");
  if (lockfileMatches(site, lock, npmrc)) return { written: false, early: [] };

  const record = parseInstalledPlugins(
    await readFile(join(root, INSTALLED_PLUGINS_FILE), "utf8").catch(() => undefined),
  );
  const young: { install: EarlyInstall; published: string }[] = [];
  const problems: EarlyInstallError["problems"] = [];
  for (const [name, plugin] of Object.entries(record.plugins)) {
    if (!plugin.early || site.dependencies?.[name] !== plugin.release) continue;
    const locked = lockedRelease(lock, name);
    const install: EarlyInstall = { kind: "plugin", name, release: plugin.release, early: plugin.early };
    // A lockfile that has this release already had it checked when it was written.
    const checked = await checkEarlyInstall(install, locked === plugin.release ? undefined : (locked ?? ""), options);
    if (!checked.ok) problems.push({ install, problem: checked.problem, message: checked.message });
    else if (checked.young) young.push({ install, published: checked.published });
  }
  if (problems.length > 0) throw new EarlyInstallError(problems);

  const npm = options.npm ?? runNpm;
  const now = options.now ?? new Date();
  const before = new Date(now.getTime() - RELEASE_AGE_DAYS * 86_400_000).toISOString();
  // Everything else first, as the site's lockfile is always written: with each plugin installed early at the
  // release it updates, since npm won't take a release newer than --before.
  const waiting = structuredClone(site);
  for (const { install } of young) if (waiting.dependencies) waiting.dependencies[install.name] = install.early.from;
  const lockPath = join(root, "package-lock.json");
  const lockText = await readFile(lockPath, "utf8").catch(() => undefined);
  await writeFile(packagePath, `${JSON.stringify(waiting, null, 2)}\n`);
  try {
    if ((await npm(["install", ...LOCK_ONLY, `--before=${before}`], root)) !== 0) {
      throw new Error("npm couldn't write package-lock.json.");
    }
    const waited = lockedReleases(await readJson(join(root, "package-lock.json")));
    for (const { install, published } of young) {
      const code = await npm(
        ["install", `${install.name}@${install.release}`, "--save-exact", ...LOCK_ONLY, `--before=${published}`],
        root,
      );
      if (code !== 0) throw new Error(`npm couldn't install ${install.name} ${install.release}.`);
    }
    if (young.length > 0) {
      // What the plugins brought besides themselves was taken as of their own releases: each has to be as old as
      // anything else an install adds.
      const plugins = new Set(young.map(({ install }) => `${install.name}@${install.release}`));
      const added = [...lockedReleases(await readJson(join(root, "package-lock.json")))].filter(
        (release) => !waited.has(release) && !plugins.has(release),
      );
      const tooNew = await youngReleases(added, now, options);
      if (tooNew.length > 0) {
        throw new Error(
          `${young.map(({ install }) => `${install.name} ${install.release}`).join(", ")} ${young.length === 1 ? "brings" : "bring"} ${tooNew.join(", ")}, published less than ${RELEASE_AGE_DAYS} days ago, so the lockfile wasn't written. It can be once ${tooNew.length === 1 ? "it's" : "they're"} ${RELEASE_AGE_DAYS} days old.`,
        );
      }
    }
  } catch (error) {
    // npm wrote the lockfile on the way: it's put back as it was, so nothing is written.
    if (lockText === undefined) await rm(lockPath, { force: true });
    else await writeFile(lockPath, lockText);
    throw error;
  } finally {
    // npm writes package.json too: it's put back as it was, which names the same releases.
    await writeFile(packagePath, packageText);
  }
  return { written: true, early: young.map(({ install }) => install) };
}

/** A lockfile's entry, as far as `lockedReleases()` reads it. */
interface LockEntry {
  name?: unknown;
  version?: unknown;
  link?: unknown;
  inBundle?: unknown;
  resolved?: unknown;
}

/**
 * Every release a lockfile installs from npm's registry, as `name@version`: not the site's own folders, links, or
 * what a package brings inside its own tarball (`inBundle`), and not packages from other registries or elsewhere,
 * whose publishing dates npm's registry doesn't have. An entry with no `resolved` counts as npm's registry's.
 */
function lockedReleases(lock: unknown): Set<string> {
  const packages = (lock as { packages?: Record<string, LockEntry> })?.packages;
  const releases = new Set<string>();
  for (const [path, entry] of Object.entries(packages ?? {})) {
    const at = path.lastIndexOf("node_modules/");
    if (at === -1 || entry?.link || entry?.inBundle || typeof entry?.version !== "string") continue;
    // npm leaves `resolved` out for its registry's packages where omit-lockfile-registry-resolved is set.
    if (
      entry.resolved !== undefined &&
      (typeof entry.resolved !== "string" || !entry.resolved.startsWith(`${NPM_REGISTRY}/`))
    )
      continue;
    const name = typeof entry.name === "string" ? entry.name : path.slice(at + "node_modules/".length);
    releases.add(`${name}@${entry.version}`);
  }
  return releases;
}

/**
 * Those of `releases` (`name@version`) npm says were published less than `RELEASE_AGE_DAYS` before `now`, or doesn't
 * say when; throwing where npm's registry can't be asked.
 */
async function youngReleases(releases: string[], now: Date, options: ProvenanceOptions): Promise<string[]> {
  const fetcher = options.fetch ?? ((url) => fetch(url));
  const young: string[] = [];
  for (const release of releases) {
    const at = release.lastIndexOf("@");
    const name = release.slice(0, at);
    const version = release.slice(at + 1);
    let metadata: { time?: Record<string, unknown> } | undefined;
    try {
      metadata = (await getPackageJson(packageMetadataUrl(name), fetcher)) as typeof metadata;
    } catch (error) {
      throw new Error(
        `npm couldn't say when ${name} ${version} was published, so the lockfile wasn't written: ${(error as Error).message}`,
      );
    }
    const published = metadata?.time?.[version];
    if (typeof published !== "string" || !oldEnough({ published }, now)) young.push(`${name} ${version}`);
  }
  return young;
}

const run = promisify(execFile);

/** Why git's history can't say which theme the site had: see `earlierThemeRecord()`. */
type HistoryGap = "shallow" | "uncommitted" | "no-git" | "unreadable";

/**
 * The theme record as the commit before the one that last changed it had it:
 * `null` where it had none, and why not where git's history can't say: a
 * shallow checkout that starts at that commit, a record not committed yet,
 * no git repository git can read, or a record before it that isn't one.
 */
async function earlierThemeRecord(root: string): Promise<ThemeRecord | null | { gap: HistoryGap }> {
  const git = async (...args: string[]) => (await run("git", args, { cwd: root })).stdout.trim();
  const shallow = async () => (await git("rev-parse", "--is-shallow-repository")) === "true";
  try {
    // A repository with no commits yet has nothing for `git log` to read.
    if (!(await git("rev-parse", "--verify", "--quiet", "HEAD").catch(() => ""))) {
      await git("rev-parse", "--git-dir");
      return { gap: "uncommitted" };
    }
    const commit = await git("log", "-n", "1", "--format=%H", "--", THEME_FILE);
    if (!commit) return { gap: (await shallow()) ? "shallow" : "uncommitted" };
    const [, parent] = (await git("rev-list", "--parents", "-n", "1", commit)).split(" ");
    if (!parent) return (await shallow()) ? { gap: "shallow" } : null;
    const text = await git("show", `${parent}:${THEME_FILE}`).catch(() => undefined);
    if (text === undefined) return null;
    return earlierRecord(text);
  } catch {
    return { gap: "no-git" };
  }
}

/** A theme record from git's history, or why it can't be read: git read it, so a problem is the record's own. */
function earlierRecord(text: string): ThemeRecord | { gap: HistoryGap } {
  try {
    const parsed = themeRecordSchema.safeParse(JSON.parse(text));
    return parsed.success ? parsed.data : { gap: "unreadable" };
  } catch {
    return { gap: "unreadable" };
  }
}

/** What to do where git's history can't show the release a theme was installed early over. */
const HISTORY_GAPS: Record<HistoryGap, string> = {
  shallow:
    "this copy of the site is a shallow clone, without the history that shows it: build with the site's whole history (fetch-depth: 0 for actions/checkout, or the host's own setting for how much history it clones)",
  uncommitted: `its record, ${THEME_FILE}, isn't in git's history after one with the release before it: commit the record with the release before it first, then the update, or build from a clone with that history`,
  "no-git":
    "this copy of the site isn't a git repository git can read: build from a clone of the site with its history",
  unreadable: `${THEME_FILE} as the commit before it had it isn't a theme record Goodfellow can read`,
};

/**
 * Checks the site's theme, as it's built, where its record says it was
 * installed early: with the release before it from git's history, where the
 * checkout has it. Throws an `EarlyInstallError` when it can't be used.
 * Returns the theme it checked, if any.
 */
export async function checkEarlyTheme(
  root: string,
  options: ProvenanceOptions = {},
): Promise<EarlyInstall | undefined> {
  const text = await readFile(join(root, THEME_FILE), "utf8").catch(() => undefined);
  if (text === undefined) return undefined;
  const parsed = themeRecordSchema.safeParse(JSON.parse(text));
  const theme = parsed.success ? parsed.data : undefined;
  if (!theme?.early) return undefined;
  const install: EarlyInstall = { kind: "theme", name: theme.name, release: theme.release, early: theme.early };
  const earlier = await earlierThemeRecord(root);
  const gap = earlier && "gap" in earlier ? earlier.gap : undefined;
  const installed = gap
    ? undefined
    : earlier && "name" in earlier && earlier.name === theme.name
      ? earlier.release
      : "";
  const checked = await checkEarlyInstall(install, installed, options);
  if (!checked.ok) throw new EarlyInstallError([{ install, problem: checked.problem, message: checked.message }]);
  // Where git's history can't say which release the site had, a release that's still young can't be checked, so the
  // build stops until it's old enough or is given the site's history.
  if (gap && checked.young) {
    throw new EarlyInstallError([
      {
        install,
        problem: "not-installed",
        message: `${theme.name} ${theme.release} was installed early as an update of ${theme.early.from}, but git's history can't show the site had ${theme.early.from}, since ${HISTORY_GAPS[gap]}; or wait until ${theme.release} is ${RELEASE_AGE_DAYS} days old.`,
      },
    ]);
  }
  return install;
}

/**
 * Checks early installs as a server takes them: each with both releases'
 * verified provenance from npm's registry, Sigstore's signatures, and, unless
 * tests give their own, `fetch`. For `appApi({ provenance })`.
 */
export function nodeProvenance(options: ProvenanceOptions = {}): EarlyInstallCheck {
  return async (installs) => {
    const problems: EarlyInstallProblem[] = [];
    for (const { install, installed } of installs) {
      const checked = await checkEarlyInstall(install, installed, options);
      if (!checked.ok) problems.push({ install, problem: checked.problem, message: checked.message });
    }
    return problems;
  };
}

/**
 * Checks the early installs a set of changes brings (`earlyInstallsIn()`),
 * giving what's wrong with each, for a server to refuse them.
 */
export async function earlyChangeProblems(
  changes: readonly FileChange[],
  read: (path: string) => Promise<string | undefined>,
  options: ProvenanceOptions = {},
): Promise<EarlyInstallProblem[]> {
  return nodeProvenance(options)(await earlyInstallsIn(changes, read));
}

export {
  type EarlyInstall,
  type EarlyInstallProblem,
  type EarlyProblem,
  earlyInstallsIn,
  type ProvenanceProblem,
} from "./early-installs.js";
