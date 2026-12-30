/**
 * Updating a site to newer Goodfellow releases: which release to update to,
 * the line `goodfellow update` prints about what it did, and what a backend's
 * optional `updates` capability does with the site's nightly update job.
 */

import type { BuildCause } from "./build-problems.js";
import { ContentError } from "./content/errors.js";
import { parseContentFile } from "./content/load.js";
import { UPDATES_FILE } from "./content/paths.js";
import { type UpdateSettings, updateSettingsSchema } from "./content/schemas.js";
import { serializeContent } from "./content/serialize.js";
import type { FileVersion, HistoryOptions } from "./git.js";
import { CURRENT_VERSION } from "./migrations/index.js";
import type { ProvenanceSource } from "./provenance.js";

/** npm's registry, which answers browsers too. */
export const NPM_REGISTRY = "https://registry.npmjs.org";

/** The release of Puck's command line that Puck 0.24.3 is installed with (see `SITE_OVERRIDES`). */
export const PUCK_CLI = "0.25.0-canary.8b6e0f33";

/**
 * npm overrides every site's `package.json` has, by the package whose own
 * dependency they replace, as Goodfellow's workspace has them
 * (`pnpm-workspace.yaml`): releases that fix security advisories, for
 * packages Goodfellow's dependencies ask for older ones of. Puck 0.23 depends on
 * `@tiptap/html`, for rendering rich text, which asks for happy-dom 20 (Goodfellow
 * renders rich text itself, but sites still install it);
 * 21.0.4 and later fix GHSA-834v-8h66-3h79 and GHSA-c8p4-j97h-3vg8. Puck 0.24
 * asks for 21 itself, but a site going back to a release with Puck 0.23 is
 * installed with this release's overrides, so it keeps this one. Puck 0.24.3
 * depends on its command line, `@puckeditor/cli`, at `latest`, which moves
 * whenever Puck publishes one (every release so far a canary), so a site
 * installed without a lockfile would take whatever it was that day: it's pinned
 * to the one that was `latest` when 0.24.3 was published, which no page, build
 * or admin panel runs (it's only `npx @puckeditor/core`'s). Sigstore, which
 * checks plugins' early updates, brings cacache, which asks for glob 13 or 14
 * (15.0.5 fixes GHSA-ph72-6qx5-m2gq, which no glob 14 does, and
 * GHSA-3g3m-2fjr-6pw4, GHSA-qxr8-q827-836c, GHSA-c2rc-mfgr-7g6v, and
 * GHSA-hp5p-9wvv-f553 before it), and `@tufjs/models`, which asks for minimatch
 * 10 or 11 (11.0.25 fixes GHSA-p9q2-3w37-w9wr, and GHSA-g3hv-75wg-m249,
 * GHSA-cf2h-pxjq-68xw, GHSA-c859-jr93-m5j4, and GHSA-hqmv-qgp3-jx75 before it).
 * glob 15.0.5 asks for minimatch 11.0.13 and up, which new sites take at a
 * fixed release, but an older site's lockfile keeps the one it has.
 * happy-dom asks for ws 8.21.0 and up, which new sites take at a fixed
 * release, but an older site's lockfile keeps the one it has; and full-stack
 * sites' wrangler tools pin it, miniflare at 8.21.0 and
 * `@cloudflare/vite-plugin` at 8.22.0 (8.23.2 fixes GHSA-rx28-c24h-x234
 * and GHSA-w7p6-25gg-jppr, and GHSA-37g9-w4hg-h9qr before them).
 * satori, which vinext's Open Graph images bring them, asks for fflate 0.7.3
 * (0.7.5 fixes GHSA-px8p-9vwx-vf98). sharp, which Next.js, wrangler and
 * Goodfellow's image resizing bring sites, asks for semver 7.8.5 and up
 * (7.8.6 fixes GHSA-rfgr-cjwv-66j6). htmlparser2, which this package reads HTML
 * with, asks for domutils 4.0.2 and up, which new sites take at a fixed release,
 * but an older site's lockfile keeps the one it has (4.1.0 fixes
 * GHSA-42h4-gpjh-8xhf and four advisories with it). The workspace's other overrides
 * (cross-spawn, terser, node-forge, Zod, Hono, and semver for Babel and
 * React Native) are for packages sites don't install: React Native's and
 * Expo's tools, the MCP SDK, and Vite's optional terser, which npm doesn't
 * install for them.
 */
export const SITE_OVERRIDES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  "@puckeditor/core": { "happy-dom": "^21.0.4", "@puckeditor/cli": PUCK_CLI },
  cacache: { glob: "^15.0.5", minimatch: "^11.0.25" },
  "@tufjs/models": { minimatch: "^11.0.25" },
  "happy-dom": { ws: "^8.23.2" },
  miniflare: { ws: "^8.23.2" },
  "@cloudflare/vite-plugin": { ws: "^8.23.2" },
  satori: { fflate: "^0.7.5" },
  sharp: { semver: "^7.8.6" },
  htmlparser2: { domutils: "^4.1.0" },
};

/**
 * The values earlier releases wrote for each override in `SITE_OVERRIDES`,
 * pins and ranges alike. An update keeps every override a site has, since it
 * may be the site's own choice, but a value here is Goodfellow's, so it's
 * replaced with today's: otherwise only new sites would ever get a newer pin,
 * or a newer lowest release that fixes an advisory. A release that changes an
 * override adds the value before to its list; a test checks every override has
 * a list, so it's beside the value to change, and that today's value isn't in
 * it.
 */
export const EARLIER_SITE_OVERRIDES: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
  "@puckeditor/core": { "happy-dom": [], "@puckeditor/cli": ["0.25.0-canary.7c155274"] },
  cacache: { glob: ["^14.0.2", "^14.0.6"], minimatch: [] },
  "@tufjs/models": { minimatch: ["^11.0.1", "^11.0.8"] },
  "happy-dom": { ws: ["^8.23.0"] },
  miniflare: { ws: ["^8.23.0"] },
  "@cloudflare/vite-plugin": { ws: ["^8.23.0"] },
  satori: { fflate: [] },
  sharp: { semver: [] },
  htmlparser2: { domutils: [] },
};

/**
 * A site's `package.json` overrides with `SITE_OVERRIDES` in them, keeping
 * every override of the site's own, but replacing a pin an earlier release
 * wrote (`EARLIER_SITE_OVERRIDES`), and the packages it added or changed
 * overrides for, as `[package, dependency]`.
 */
export function withSiteOverrides(
  overrides: unknown,
  earlier: typeof EARLIER_SITE_OVERRIDES = EARLIER_SITE_OVERRIDES,
): {
  overrides: Record<string, unknown>;
  added: [string, string][];
} {
  const result: Record<string, unknown> =
    typeof overrides === "object" && overrides !== null && !Array.isArray(overrides) ? { ...overrides } : {};
  const added: [string, string][] = [];
  for (const [name, children] of Object.entries(SITE_OVERRIDES)) {
    const own = result[name];
    // A site that overrides the package itself, as `"@puckeditor/core": "1.2.3"`, chose its own.
    if (own !== undefined && (typeof own !== "object" || own === null || Array.isArray(own))) continue;
    const merged: Record<string, unknown> = { ...(own as Record<string, unknown> | undefined) };
    for (const [child, range] of Object.entries(children)) {
      const current = merged[child];
      const ours = typeof current === "string" && current !== range && earlier[name]?.[child]?.includes(current);
      if (current !== undefined && !ours) continue;
      merged[child] = range;
      added.push([name, child]);
    }
    result[name] = merged;
  }
  return { overrides: result, added };
}

/**
 * The release of Next.js Goodfellow's Next.js sites use, as `templates/next` has it (a test checks they're the
 * same). `update()` moves a Next.js site's `next` to the one the Goodfellow release it installs uses, or to this one
 * where Goodfellow is already up to date, unless the site chose its own (`EARLIER_SITE_NEXT`).
 */
export const SITE_NEXT = "16.5.2";

/**
 * Every release of Next.js Goodfellow's Next.js starter had before `SITE_NEXT`. A site whose `next` is one of
 * these, or `SITE_NEXT`, still has the release Goodfellow wrote, which updates move on; any other value, such as
 * another release or a range, is the site's own choice, which they leave alone, as `withSiteOverrides()` does with
 * overrides. A release that changes `SITE_NEXT` adds the value before to this list; a test checks today's value
 * isn't in it.
 */
export const EARLIER_SITE_NEXT: readonly string[] = ["16.3.8", "16.4.1", "16.4.3", "16.4.5", "16.5.1"];

/** Next.js's packages that are released with it, on the same version: `next`, `eslint-config-next`, and `@next/*`. */
export function isNextjsPackage(name: string): boolean {
  return name === "next" || name === "eslint-config-next" || name.startsWith("@next/");
}

/**
 * What an update does with a site's Next.js, to move it to `version`: nothing, for a site without `next`, or with
 * that release or a newer one; leave it (`own`), where the site chose its own (`EARLIER_SITE_NEXT`); or move `next`,
 * and its other packages (`isNextjsPackage()`) where they're on the same release as `next`, which `packages` lists.
 */
export type NextjsPlan =
  | { state: "none" }
  | { state: "own"; from: string; to: string }
  | { state: "move"; from: string; to: string; packages: string[] };

/** What an update does with a site's Next.js (`NextjsPlan`), from its `package.json`. */
export function planNextjs(
  site: { dependencies?: Record<string, string>; devDependencies?: Record<string, string> },
  version: string,
  written: readonly string[] = [...EARLIER_SITE_NEXT, SITE_NEXT],
): NextjsPlan {
  const current = site.dependencies?.next ?? site.devDependencies?.next;
  // Only a plain release is ever moved to, and never an older one, as going back to an older Goodfellow would.
  if (typeof current !== "string" || releaseVersion(version) !== version || current === version) {
    return { state: "none" };
  }
  if (!written.includes(current)) return { state: "own", from: current, to: version };
  if (compareReleases(version, current) <= 0) return { state: "none" };
  const packages = [site.dependencies, site.devDependencies].flatMap((group) =>
    Object.entries(group ?? {}).flatMap(([name, range]) => (isNextjsPackage(name) && range === current ? [name] : [])),
  );
  return { state: "move", from: current, to: version, packages };
}

/** `package.json`'s dependencies with a `NextjsPlan`'s move made. */
export function withNextjs<
  Site extends { dependencies?: Record<string, string>; devDependencies?: Record<string, string> },
>(site: Site, plan: Extract<NextjsPlan, { state: "move" }>): Site {
  const move = (group: Record<string, string> | undefined) =>
    group &&
    Object.fromEntries(
      Object.entries(group).map(([name, range]) => [
        name,
        plan.packages.includes(name) && range === plan.from ? plan.to : range,
      ]),
    );
  return {
    ...site,
    ...(site.dependencies && { dependencies: move(site.dependencies) }),
    ...(site.devDependencies && { devDependencies: move(site.devDependencies) }),
  };
}

/** Text every release's update check (`UPDATE_CHECK`) has, as written into a site's setup files. */
export const UPDATE_CHECK_MARK = "The update changed what an update never does";

/** Text only an update check that lets updates move Next.js (`isNextjsPackage()`) has. */
export const UPDATE_CHECK_NEXTJS_MARK = "nextjs(name)";

/**
 * Whether a site's setup files, by their text, check updates with a check from before updates moved Next.js, which
 * refuses an update that changes it. An update can't change those files, so such a site keeps its Next.js until a
 * developer brings them up to date. Comments don't count, since they run nothing.
 */
export function setupRefusesNextjs(texts: readonly (string | undefined)[]): boolean {
  return texts.some((text) => {
    if (text === undefined) return false;
    return setupLines(text).some(
      (line) => line.includes(UPDATE_CHECK_MARK) && !line.includes(UPDATE_CHECK_NEXTJS_MARK),
    );
  });
}

/** What `package-lock.json` says of one installed package, at its path under `packages`. */
export interface LockfileEntry {
  version?: unknown;
  name?: unknown;
  link?: unknown;
  dependencies?: unknown;
  optionalDependencies?: unknown;
  peerDependencies?: unknown;
}

/** The path of the folder a lockfile path is in: `node_modules/a/node_modules/b` is in `node_modules/a`. */
function lockParent(path: string): string {
  const at = path.lastIndexOf("/node_modules/");
  return at < 0 ? "" : path.slice(0, at);
}

/** A lockfile entry's package name: its own `name` where it's installed under an alias, else its path's. */
function lockedName(path: string, entry: LockfileEntry): string {
  if (typeof entry.name === "string") return entry.name;
  const at = path.lastIndexOf("node_modules/");
  return path.slice(at + "node_modules/".length);
}

/**
 * The lockfile paths an update takes out so npm installs them again under the
 * overrides it `added`, since npm keeps a copy its lockfile already has though
 * an override no longer allows it: for each `[name, child]`, every copy of
 * `child` that a `name` package, or anything it depends on, however deep,
 * resolves to as Node.js would (its own folder's `node_modules`, then each folder
 * above it, so hoisted copies are found wherever npm put them), whose release
 * is another than a pin's or one a range leaves out, with everything installed
 * inside it. A copy no such package uses, such as an older glob another
 * package needs at the top, stays as it is. Prereleases count as outside a
 * range, as npm reads ranges.
 */
export function outdatedOverriddenCopies(
  packages: Readonly<Record<string, LockfileEntry>>,
  overrides: Readonly<Record<string, unknown>>,
  added: readonly (readonly [string, string])[],
): string[] {
  const resolve = (from: string, dependency: string): string | undefined => {
    for (let folder: string | undefined = from; folder !== undefined; ) {
      const path = folder === "" ? `node_modules/${dependency}` : `${folder}/node_modules/${dependency}`;
      if (packages[path] && !packages[path]?.link) return path;
      folder = folder === "" ? undefined : lockParent(folder);
    }
    return undefined;
  };
  const dependenciesOf = (entry: LockfileEntry) =>
    [entry.dependencies, entry.optionalDependencies, entry.peerDependencies].flatMap((names) =>
      names && typeof names === "object" ? Object.keys(names) : [],
    );
  const outdated = new Set<string>();
  for (const [name, child] of added) {
    const value = (overrides[name] as Record<string, unknown> | undefined)?.[child];
    if (typeof value !== "string") continue;
    const outside = (version: unknown) =>
      /^\d/.test(value) ? version !== value : typeof version !== "string" || !inRange(version, value);
    // Every package the override reaches: each copy of `name`, and what it depends on, however deep.
    const seen = new Set<string>();
    const queue = Object.entries(packages)
      .filter(([path, entry]) => path !== "" && !entry.link && lockedName(path, entry) === name)
      .map(([path]) => path);
    while (queue.length > 0) {
      const path = queue.pop() as string;
      if (seen.has(path)) continue;
      seen.add(path);
      for (const dependency of dependenciesOf(packages[path] ?? {})) {
        const resolved = resolve(path, dependency);
        if (!resolved) continue;
        if (dependency === child && outside(packages[resolved]?.version)) outdated.add(resolved);
        queue.push(resolved);
      }
    }
  }
  // What's installed inside a copy goes with it, or npm would keep it with nothing to need it.
  return Object.keys(packages).filter((path) =>
    [...outdated].some((copy) => path === copy || path.startsWith(`${copy}/node_modules/`)),
  );
}

/** The package whose version is the site's Goodfellow version: every Goodfellow package has the same one. */
export const VERSION_PACKAGE = "@goodfellow-cms/react";

type Parts = [number, number, number];

/**
 * How many days old a Goodfellow release must be before automatic updates
 * install it, so a release published by mistake, or by someone with a stolen
 * npm token, can be found and deprecated before sites install it by
 * themselves. Updates someone asks for install a release at once.
 */
export const UPDATE_AGE_DAYS = 2;

/**
 * Where Goodfellow's packages are built, which automatic updates check each
 * release's provenance against: the release workflow, run on master, the only
 * branch it releases from.
 */
export const GOODFELLOW_RELEASE_SOURCE: ProvenanceSource = {
  repository: "https://github.com/goodfellow-cms/goodfellow-cms",
  workflow: ".github/workflows/release.yml",
  ref: "refs/heads/master",
};

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The releases automatic updates may install, oldest first: those npm's
 * metadata says were published at least `days` before `now`, and doesn't say
 * are deprecated. Releases without a publish time are left out.
 */
export function agedReleases(metadata: unknown, now: Date, days = UPDATE_AGE_DAYS): string[] {
  const { time = {}, versions = {} } = (metadata ?? {}) as {
    time?: Record<string, unknown>;
    versions?: Record<string, { deprecated?: unknown } | undefined>;
  };
  const cutoff = now.getTime() - days * DAY_MS;
  return releaseVersions(metadata).filter((version) => {
    const published = typeof time[version] === "string" ? Date.parse(time[version] as string) : Number.NaN;
    return !Number.isNaN(published) && published <= cutoff && !versions[version]?.deprecated;
  });
}

/** A release's version, such as `0.4.2`, from a version or a range such as `^0.4.2`; pre-releases don't count. */
function parse(version: string): Parts | undefined {
  const match = /^[\^~=v]*(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : undefined;
}

function compare(a: Parts, b: Parts): number {
  return a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
}

/** Negative when release `a` is older than `b`, positive when it's newer, and 0 when they're the same or either isn't a release. */
export function compareReleases(a: string, b: string): number {
  const first = parse(a);
  const second = parse(b);
  return first && second ? compare(first, second) : 0;
}

/** A release version without a range's `^` or `~`, or `undefined` if it isn't one. */
export function releaseVersion(version: string): string | undefined {
  const parts = parse(version);
  return parts?.join(".");
}

/** The releases of a package, oldest first, from npm's metadata for it. */
export function releaseVersions(metadata: unknown): string[] {
  const versions = Object.keys((metadata as { versions?: Record<string, unknown> } | null)?.versions ?? {});
  return versions
    .flatMap((version) => {
      const parts = parse(version);
      return parts ? [{ version, parts }] : [];
    })
    .sort((a, b) => compare(a.parts, b.parts))
    .map(({ version }) => version);
}

/** What a site can update to: the newest fixes for its release, and the newest release, if they're newer. */
export interface AvailableUpdates {
  /** The newest release with the same major and minor version, which installs on its own each night. */
  fixes?: string;
  /** The newest release, when it's a newer minor or major release, which an owner chooses to install. */
  newer?: string;
}

/** Releases in `skip`, such as one the site went back from, are left out. */
export function availableUpdates(
  current: string,
  versions: readonly string[],
  skip: readonly string[] = [],
): AvailableUpdates {
  const now = parse(current);
  if (!now) return {};
  let fixes: Parts | undefined;
  let newer: Parts | undefined;
  for (const version of versions) {
    const parts = parse(version);
    if (!parts || compare(parts, now) <= 0 || skip.includes(parts.join("."))) continue;
    if (parts[0] === now[0] && parts[1] === now[1]) {
      if (!fixes || compare(parts, fixes) > 0) fixes = parts;
    } else if (!newer || compare(parts, newer) > 0) {
      newer = parts;
    }
  }
  return { ...(fixes && { fixes: fixes.join(".") }), ...(newer && { newer: newer.join(".") }) };
}

/**
 * Whether `target` is something the update job can install: `fixes`, `automatic`, `latest`, or a release such as
 * `0.16.0`. Hosts' `start()` send nothing else, since a host such as GitLab expands `$VARIABLES` in what it's sent.
 */
export function isUpdateTarget(target: unknown): target is string {
  return (
    typeof target === "string" &&
    (["fixes", "automatic", "latest"].includes(target) || /^\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?$/.test(target))
  );
}

/**
 * The release to update to: `fixes` for the newest release with the same
 * major and minor version, `latest` for the newest of all, leaving out the
 * releases in `skip`, or a release itself, which may be older to go back to
 * it. `undefined` when there's nothing to install.
 */
export function chooseUpdate(
  current: string,
  versions: readonly string[],
  target: string,
  skip: readonly string[] = [],
): string | undefined {
  const available = availableUpdates(current, versions, skip);
  if (target === "fixes") return available.fixes;
  if (target === "latest") return available.newer ?? available.fixes;
  const wanted = releaseVersion(target);
  return wanted && versions.includes(wanted) && compareReleases(wanted, current) !== 0 ? wanted : undefined;
}

type Test = (version: Parts) => boolean;

/** A version with parts left out or written `x` or `*`, such as `1.2` or `1.x`, as the parts given; `undefined` if it isn't one. */
function partial(text: string): number[] | undefined {
  if (text === "" || text === "*") return [];
  const parts = text.replace(/^v/, "").split(".");
  if (parts.length > 3) return undefined;
  const given: number[] = [];
  for (const part of parts) {
    if (/^[xX*]$/.test(part)) break;
    if (!/^\d+$/.test(part)) return undefined;
    given.push(Number(part));
  }
  return given;
}

const filled = (given: number[]): Parts => [given[0] ?? 0, given[1] ?? 0, given[2] ?? 0];

/** The first version after every one a partial version covers: `1.2` → `1.3.0`. */
function after(given: number[]): Parts | undefined {
  if (given.length === 0) return undefined;
  const next = [...given];
  next[next.length - 1] = (next[next.length - 1] ?? 0) + 1;
  return filled(next);
}

function between(low: Parts, high: Parts | undefined): Test[] {
  return [(v) => compare(v, low) >= 0, ...(high ? [(v: Parts) => compare(v, high) < 0] : [])];
}

/** The tests one comparator of a range, such as `^0.4.2` or `<1.0`, stands for; `undefined` if it isn't one. */
function comparator(text: string): Test[] | undefined {
  const match = /^(\^|~|>=|<=|>|<|=)?(.*)$/.exec(text);
  const operator = match?.[1] ?? "";
  const given = partial(match?.[2] ?? "");
  if (!given) return undefined;
  const low = filled(given);
  const exact = given.length === 3;
  switch (operator) {
    case "^": {
      const [major, minor, patch] = low;
      if (given.length === 0) return [];
      if (major > 0 || given.length === 1) return between(low, [major + 1, 0, 0]);
      if (minor > 0 || given.length === 2) return between(low, [0, minor + 1, 0]);
      return between(low, [0, 0, patch + 1]);
    }
    case "~":
      return given.length === 0 ? [] : between(low, given.length === 1 ? [low[0] + 1, 0, 0] : [low[0], low[1] + 1, 0]);
    case ">": {
      if (exact) return [(v) => compare(v, low) > 0];
      const next = after(given);
      return next ? [(v) => compare(v, next) >= 0] : [() => false];
    }
    case ">=":
      return [(v) => compare(v, low) >= 0];
    case "<":
      return [(v) => compare(v, low) < 0];
    case "<=": {
      if (exact) return [(v) => compare(v, low) <= 0];
      const next = after(given);
      return next ? [(v) => compare(v, next) < 0] : [];
    }
    default:
      return exact ? [(v) => compare(v, low) === 0] : between(low, after(given));
  }
}

/**
 * Whether a release is in a range as npm writes them, such as `^0.4.0`,
 * `>=0.4.0 <1.0.0`, `0.4.x`, or `^0.4.0 || ^0.5.0`. Ranges this can't read,
 * and pre-releases, are never in range.
 */
export function inRange(version: string, range: string): boolean {
  const release = /^v?(\d+)\.(\d+)\.(\d+)$/.exec(version.trim());
  if (!release) return false;
  const parts: Parts = [Number(release[1]), Number(release[2]), Number(release[3])];
  return range.split("||").some((set) => {
    const normalized = set
      .trim()
      .replace(/(\^|~|>=|<=|>|<|=)\s+/g, "$1")
      .replace(/^(\S+)\s+-\s+(\S+)$/, (_, from: string, to: string) => `>=${from} <=${to}`);
    const tests: Test[] = [];
    for (const text of normalized.split(/\s+/).filter(Boolean)) {
      const more = comparator(text);
      if (!more) return false;
      tests.push(...more);
    }
    return tests.every((test) => test(parts));
  });
}

/** A site that has no `content/updates.json` installs fixes on its own and skips nothing. */
export const DEFAULT_UPDATE_SETTINGS: UpdateSettings = { version: 1, automatic: true, skip: [] };

/** The site's update settings from `content/updates.json`'s text, or the defaults when it has none. Throws a `ContentError` if it can't be used. */
export function parseUpdateSettings(text: string | undefined): UpdateSettings {
  if (text === undefined) return DEFAULT_UPDATE_SETTINGS;
  const result = parseContentFile("updates", updateSettingsSchema, UPDATES_FILE, text);
  if (!result.ok) throw new ContentError([result.problem]);
  return result.value;
}

/** `content/updates.json`'s text for these settings, with the skipped releases oldest first. */
export function updateSettingsFile(settings: Pick<UpdateSettings, "automatic" | "skip">): string {
  const skip = [...new Set(settings.skip)].sort(compareReleases);
  return serializeContent({ version: CURRENT_VERSION.updates, automatic: settings.automatic, skip });
}

/** The site's Goodfellow version, from its `package.json`. */
export function siteVersion(packageJson: string): string | undefined {
  try {
    const { dependencies = {}, devDependencies = {} } = JSON.parse(packageJson) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
    };
    const range = dependencies[VERSION_PACKAGE] ?? devDependencies[VERSION_PACKAGE];
    return range ? releaseVersion(range) : undefined;
  } catch {
    return undefined;
  }
}

/** What `goodfellow update` did. */
export interface UpdateResult {
  /** Nothing newer; updated and published; or not published, because the site didn't build or install with it. */
  state: "up-to-date" | "updated" | "failed";
  from: string;
  to?: string;
  /** For a failed update, the step that failed. */
  step?: "provenance" | "install" | "build" | "blocks" | "publish";
  /** What the build said, when building the site with the update failed. */
  cause?: BuildCause;
  /** Installed blocks' files and site files someone changed, which the update left as they were. */
  kept?: string[];
  /** Site files the update brought up to date (`SiteFile`), even where Goodfellow itself already was. */
  files?: string[];
  /** For an automatic update that didn't run, because the site's settings turn them off. */
  paused?: boolean;
  /** When `to` is older: the site went back to it, and `from` is now skipped. */
  rollback?: boolean;
  /**
   * Where the update moved the site's Next.js (`planNextjs()`), from which release to which; or, with `waits`, where
   * it would have, but the site's setup files check updates with a check that refuses it (`setupRefusesNextjs()`),
   * or a later update moves it (`later`), such as once the site's Goodfellow release is old enough.
   */
  nextjs?: { from: string; to: string; waits?: "setup" | "later" };
}

/**
 * A setup file's lines without comments, which run nothing: whole comment lines, and from a `#` after a space to
 * the end of a line, outside quotes, as both YAML and the shell read them. Setup files are read to tell what a
 * site's builds do, so commented-out commands mustn't count. Everything here reads a line in one pass, with no
 * regex, since the files may be anyone's.
 */
export function setupLines(text: string): string[] {
  return text
    .split("\n")
    .filter((line) => !isCommentLine(line))
    .map(withoutTrailingComment);
}

/** A line that is only a comment, or a list item that is (`- # …`). Read without a regex, as files may be anyone's. */
function isCommentLine(line: string): boolean {
  const text = line.trimStart();
  return text.startsWith("#") || (text.startsWith("-") && text.slice(1).trimStart().startsWith("#"));
}

/**
 * A line up to a `#` after a space or tab that isn't in quotes. A quote opens only where a word starts (after a
 * space, tab, `:`, `=` or `(`, or at the start), so an apostrophe within a word doesn't; in double quotes, a
 * backslash keeps the next character.
 */
function withoutTrailingComment(line: string): string {
  let quote: string | undefined;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    const before = index === 0 ? " " : (line[index - 1] ?? " ");
    if (quote) {
      if (quote === '"' && char === "\\") index++;
      else if (char === quote) quote = undefined;
    } else if ((char === '"' || char === "'") && " \t:=(".includes(before)) {
      quote = char;
    } else if (char === "#" && index > 0 && (before === " " || before === "\t")) {
      return line.slice(0, index - 1);
    }
  }
  return line;
}

/**
 * Whether a line is the YAML key `key` opening a mapping: `key:`, quoted or not, with nothing after it but an
 * anchor or a tag (`update: &update`).
 */
function opensSection(line: string, key: string): boolean {
  const text = line.trim();
  for (const name of [key, `"${key}"`, `'${key}'`]) {
    if (!text.startsWith(`${name}:`)) continue;
    const rest = text.slice(name.length + 1).trim();
    if (rest === "") return true;
    // Only node properties, such as an anchor and a tag, each one word.
    return rest
      .replaceAll("\t", " ")
      .split(" ")
      .filter((word) => word !== "")
      .every((word) => word.length > 1 && (word.startsWith("&") || word.startsWith("!")));
  }
  return false;
}

/**
 * The lines of a setup file's section named `key` (such as a workflow's job or a pipeline), at whatever indent,
 * down to the next line indented no further, without comments (`setupLines()`). Empty where there's none.
 */
export function setupSection(text: string, key: string): string {
  const lines = setupLines(text);
  const start = lines.findIndex((line) => opensSection(line, key));
  if (start < 0) return "";
  const indent = (lines[start] ?? "").search(/\S/);
  const end = lines.findIndex((line, index) => index > start && line.trim() !== "" && line.search(/\S/) <= indent);
  return lines.slice(start, end < 0 ? undefined : end).join("\n");
}

/** Starts the line `goodfellow update` prints about what it did. */
export const UPDATE_RESULT_MARKER = "goodfellow-update ";

export function formatUpdateResult(result: UpdateResult): string {
  return `${UPDATE_RESULT_MARKER}${JSON.stringify(result)}`;
}

/** The last result `goodfellow update` printed in a log, if any. */
export function findUpdateResult(log: string): UpdateResult | undefined {
  const lines = log.split("\n");
  for (let index = lines.length - 1; index >= 0; index--) {
    const line = lines[index] ?? "";
    const at = line.indexOf(UPDATE_RESULT_MARKER);
    if (at === -1) continue;
    try {
      const found = JSON.parse(line.slice(at + UPDATE_RESULT_MARKER.length).trim()) as UpdateResult;
      if (["up-to-date", "updated", "failed"].includes(found.state) && typeof found.from === "string") return found;
    } catch {
      // Not a line goodfellow update wrote; keep looking.
    }
  }
  return undefined;
}

/** The site's last run of its update job. */
export interface UpdateRun {
  /** Still running; or what it did, where the host says; `unknown` when it finished without saying. */
  state: "running" | "unknown" | UpdateResult["state"];
  /** When it started, as an ISO 8601 date. */
  date?: string;
  result?: UpdateResult;
  /** Where to see it on the host. */
  detailsUrl?: string;
}

/**
 * Whether the site's update job can run: `ready`; `needs-setup` when the host
 * still needs something turned on, which `enable()` does; `missing` when the
 * site's build setup has no update job, such as older sites or sites on Vercel;
 * `no-access` when the job is in the site's code repository (`SiteUpdates.code`)
 * and the sign-in can't see it.
 */
export type UpdatesSetup = "ready" | "needs-setup" | "missing" | "no-access";

/**
 * The repository a site's code is kept in, where its content is in a
 * repository of its own: its update job runs there, and its `package.json`
 * says which release the site uses.
 */
export interface CodeRepository {
  /** `owner/name`, or the GitLab project's full path. */
  repo: string;
  /** Where to see it on the host. */
  webUrl: string;
  /** A file as it is now. */
  read(path: string): Promise<string | undefined>;
  history(path: string, options?: HistoryOptions): Promise<FileVersion[]>;
  readAt(path: string, revision: string): Promise<string | undefined>;
}

/** A git host's runs of the site's nightly update job. */
export interface SiteUpdates {
  /** Where the job runs in the site's code repository, not the repository the admin panel edits. */
  code?: CodeRepository;
  setup(): Promise<UpdatesSetup>;
  /** Turns on what the host needs, such as letting the job publish and running it each night. */
  enable?(): Promise<void>;
  lastRun(): Promise<UpdateRun | undefined>;
  /** Runs the update job now: `fixes` for the newest fixes, or a release, such as a newer one an owner chose or an older one to go back to. */
  start(target: string): Promise<void>;
  /** When the site rebuilds overnight, where its setup can say. */
  nightly?: NightlyBuilds;
  /**
   * Builds the site again now, without publishing anything or updating, as
   * an owner's Rebuild now does. Throws `UpdatesError` with `not-allowed`
   * where the sign-in can't run the site's builds.
   */
  rebuild?(): Promise<void>;
}

/** The site's nightly build setting (`NightlyMode`), which the host keeps outside its files. */
export interface NightlyBuilds {
  /** Whether the site's setup files check before building at night, so the setting does anything. */
  supported(): Promise<boolean>;
  /** The setting, or `undefined` where the sign-in can't read it, or the nightly build isn't set up. */
  get(): Promise<NightlyMode | undefined>;
  /** Throws `UpdatesError` with `not-allowed` where the sign-in can't change it. */
  set(mode: NightlyMode): Promise<void>;
}

/** When the site rebuilds overnight: only when something changed (the default), every night, or never. */
export type NightlyMode = "changed" | "always" | "off";

/** The repository variable (GitHub) or schedule variable (GitLab) that holds the site's `NightlyMode`. */
export const NIGHTLY_VARIABLE = "GOODFELLOW_NIGHTLY";

export const NIGHTLY_MODES: readonly NightlyMode[] = ["changed", "always", "off"];

/** A mode from the variable's value: anything that isn't one is the default. */
export function nightlyMode(value: string | undefined): NightlyMode {
  const mode = value?.trim().toLowerCase();
  return NIGHTLY_MODES.includes(mode as NightlyMode) ? (mode as NightlyMode) : "changed";
}

/** Why the update job couldn't be run or set up, in a form the admin panel turns into plain words. */
export type UpdatesProblem =
  /** The sign-in, or the owner token, can't run it or change the host's settings. */
  | "not-allowed"
  /** The site's build setup has no update job. */
  | "missing"
  /** The host didn't let the key the update job publishes with publish to the main branch. */
  | "publishing"
  /** People who can't change the main branch could reach the key from another protected branch or tag. */
  | "exposed";

export class UpdatesError extends Error {
  override name = "UpdatesError";
  constructor(
    readonly problem: UpdatesProblem,
    message: string,
  ) {
    super(message);
  }
}
