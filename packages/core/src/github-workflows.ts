/**
 * Parts of the GitHub workflows `planSite()` and `separateSetupFiles()` write,
 * kept as the starters' own `deploy.yml` has them: every job gets only the
 * permissions it needs, the jobs that run the site's code can only read the
 * repository and keep no credentials in it, and the jobs that publish run none
 * of the site's code.
 */

import { UPDATES_FILE } from "./content/paths.js";
import { LEGACY_PEER_DEPS_FN, LOCKFILE_CHECK, LOCKFILE_WAIT_STEP } from "./lockfile-check.js";
import { CURRENT_VERSION } from "./migrations/index.js";
import { RELEASE_AGE_DAYS } from "./npm-packages.js";
import { NPM_REGISTRY, VERSION_PACKAGE } from "./updates.js";

/**
 * A string as a script's literal, with nothing a page or a pipeline's file
 * could read as anything else: `<` and `>` are escaped, as are the line
 * separators JSON leaves in.
 */
function scriptString(value: string): string {
  return JSON.stringify(value).replace(
    /[<>\u2028\u2029]/g,
    (char) => `\\u${char.charCodeAt(0).toString(16).padStart(4, "0")}`,
  );
}

/** The job that publishes the update, which the job that builds the site with it can't. */
export const PUBLISH_UPDATE_JOB = "publish-update";

/**
 * The files an update may change (`update()`: `package.json` and its lockfile,
 * the releases it skips, and the site files releases bring, such as the
 * Next.js starter's admin pages). `publish-update` publishes nothing else, since
 * the job that made the update ran the site's code, which could have changed any
 * file; registry blocks' code is never among them, so owners update blocks on
 * the Blocks screen.
 */
export const UPDATE_FILES: readonly string[] = [
  "package.json",
  "package-lock.json",
  "content/updates.json",
  "vercel.json",
  "app/admin/page.tsx",
  "app/admin/editor/page.tsx",
];

/** Where an update's packages may come from. */
export const UPDATE_REGISTRY = "https://registry.npmjs.org/";

/**
 * The files of `UPDATE_FILES` that only the Next.js adapter's releases write
 * (`NEXT_SITE_FILES`), which an update may change only to a text the release
 * of `SITE_FILES_PACKAGE` its lockfile installs lists in `SITE_FILES_RECORD`.
 */
export const RELEASED_SITE_FILES: readonly string[] = [
  "vercel.json",
  "app/admin/page.tsx",
  "app/admin/editor/page.tsx",
];

/** The package whose releases say what `RELEASED_SITE_FILES` may hold. */
export const SITE_FILES_PACKAGE = "@goodfellow-cms/next";

/**
 * Where in `SITE_FILES_PACKAGE`'s package the record of its site files is: by
 * path, the SHA-256 (hex) of the text that release writes there
 * (`SiteFilesRecord`), never the texts earlier releases wrote, so an update
 * can't put back an earlier text while installing a release that replaced
 * it. A file it doesn't list is one it doesn't have, which going back to it
 * deletes.
 */
export const SITE_FILES_RECORD = "dist/site-files.json";

/** What `SITE_FILES_RECORD` holds. */
export interface SiteFilesRecord {
  version: 1;
  files: Record<string, string[]>;
}

/** A plain version, as an update writes one for Goodfellow's, Puck's, and Next.js's packages and their overrides. */
const PLAIN_VERSION = "/^[\\^~]?\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?$/";

/** A release as `siteVersion()` reads one from `package.json`, to name the release an update went from or to. */
const SITE_RELEASE = "/^[\\^~=v]*(\\d+)\\.(\\d+)\\.(\\d+)$/";

/** A version as a lockfile names one for a package from a registry. */
const LOCKED_VERSION = "/^\\d+\\.\\d+\\.\\d+(?:[-+][0-9A-Za-z.+-]+)?$/";

/**
 * A Node.js script, on one line with no single quotes, that exits with 1 when
 * the commits since `BASE` change anything an update doesn't: run by
 * `publish-update` (and GitLab's and Bitbucket's publish jobs) before it
 * publishes, reading git and npm's registry, never the site's packages, since
 * the job that made the commits ran the site's code and its packages' code,
 * any of which could have written anything. It refuses
 *
 * - any file but `UPDATE_FILES`, as plain files;
 * - in `package.json`, any change but a plain version for Goodfellow's
 *   packages, Puck, and Next.js's (`isNextjsPackage()`, which updates move
 *   to the release Goodfellow's Next.js sites use; checks written before
 *   refuse them, so `update()` leaves Next.js alone where a site's setup
 *   files have one) (`dependencies` and `devDependencies` keep the same
 *   packages), and overrides of plain versions, so no script, package, or
 *   address another can come in;
 * - in `package-lock.json`, a changed entry that installs another package
 *   than its path names, unless the lockfile already installed that package
 *   under that name (an alias such as `string-width-cjs` moving in the tree;
 *   a release that brings a new alias needs a developer to run the update), or
 *   whose tarball isn't npm's own for its name and version, unless the
 *   lockfile had that address before for the same package or the entry has
 *   none, which npm then fetches from the registry the site's `.npmrc` names,
 *   which an update can't change, so no package's code can be swapped for
 *   another's; and a lockfile npm would read other than by its `packages`
 *   (`lockfileVersion` 1, whose `dependencies` the check doesn't read);
 * - `RELEASED_SITE_FILES`, unless the text is one the lockfile's release of
 *   `SITE_FILES_PACKAGE` (installed as itself, never an alias) lists in its
 *   `SITE_FILES_RECORD`, read from its tarball on npm, at the address made
 *   from that package's own name, and checked against the lockfile's
 *   integrity, or the file
 *   is deleted and the record doesn't list it. Releases from before the
 *   record let an update change none of them;
 * - in `content/updates.json`, anything but what `update()` writes there:
 *   `automatic` stays as it was, the file's `version` stays as it was or
 *   becomes the one `update()` writes, each of them, where given, is of the
 *   kind the file's schema reads, and `skip` gains only the release
 *   `package.json` went from where it went back to an older one and loses only
 *   the one it went to (choosing a release), so an update can't turn automatic
 *   updates off, have them skip later releases, or leave a file they can't read.
 *
 * An update can still choose another release of a package it may change, or a
 * package's other release in the lockfile or an override, as going back does.
 * The check alone would let the lockfile bring any package from npm, at its
 * own tarball, so the jobs that publish an update write the lockfile again
 * themselves (`UPDATE_LOCKFILE`) and run the check once more on what they wrote.
 */
export const UPDATE_CHECK = [
  'const { execFileSync } = require("child_process"); const crypto = require("crypto"); const zlib = require("zlib");',
  'const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });',
  `const files = ${JSON.stringify(UPDATE_FILES)}; const released = ${JSON.stringify(RELEASED_SITE_FILES)};`,
  `const registry = ${JSON.stringify(UPDATE_REGISTRY)}; const plain = ${PLAIN_VERSION}; const locked = ${LOCKED_VERSION};`,
  'const refused = []; const refuse = (path, why) => refused.push(path + (why ? ": " + why : ""));',
  "const changed = [];",
  'const raw = git("diff", "--no-renames", "--raw", "-z", process.env.BASE, "HEAD").split("\\0");',
  "for (let i = 0; i + 1 < raw.length; i += 2) {",
  'const mode = raw[i].split(" ")[1]; const path = raw[i + 1];',
  'if (!["000000", "100644", "100755"].includes(mode) || !files.includes(path)) refuse(path); else changed.push(path); }',
  'const show = (rev, path) => { try { return git("show", rev + ":" + path); } catch { return undefined; } };',
  "const json = (rev, path) => { try { return JSON.parse(show(rev, path)); } catch { return undefined; } };",
  'const object = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});',
  "const own = (value, key) => (Object.hasOwn(object(value), key) ? object(value)[key] : undefined);",
  "const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);",
  'const goodfellow = (name) => name.startsWith("@goodfellow-cms/") || name === "goodfellow" || name === "create-goodfellow";',
  'const nextjs = (name) => name === "next" || name === "eslint-config-next" || name.startsWith("@next/");',
  'const overrides = (was, now, at) => { for (const [key, value] of Object.entries(object(now))) { const old = own(was, key); if (same(old, value)) continue; if (value && typeof value === "object" && !Array.isArray(value)) overrides(old, value, at + key + " "); else if (typeof value !== "string" || !plain.test(value)) refuse("package.json", "the override of " + at + key); } };',
  'if (changed.includes("package.json")) { const before = json(process.env.BASE, "package.json"); const after = json("HEAD", "package.json");',
  'if (!before || !after) refuse("package.json", "not JSON"); else {',
  'for (const key of new Set([...Object.keys(object(before)), ...Object.keys(object(after))])) if (!["dependencies", "devDependencies", "overrides"].includes(key) && !same(own(before, key), own(after, key))) refuse("package.json", key);',
  'for (const group of ["dependencies", "devDependencies"]) { const was = object(own(before, group)); const now = object(own(after, group));',
  'if (!same(Object.keys(was).sort(), Object.keys(now).sort())) refuse("package.json", "the packages in " + group);',
  'for (const [name, range] of Object.entries(now)) if (Object.hasOwn(was, name) && was[name] !== range && !((goodfellow(name) || name === "@puckeditor/core" || nextjs(name)) && typeof range === "string" && plain.test(range))) refuse("package.json", name); }',
  'overrides(own(before, "overrides"), own(after, "overrides"), ""); } }',
  `const settingsFile = ${scriptString(UPDATES_FILE)}; const sitePackage = ${scriptString(VERSION_PACKAGE)}; const siteRelease = ${SITE_RELEASE}; const settingsVersion = ${Number(CURRENT_VERSION.updates)};`,
  `const release = (rev) => { const site = json(rev, "package.json"); const range = own(own(site, "dependencies"), sitePackage) ?? own(own(site, "devDependencies"), sitePackage); const match = typeof range === "string" ? siteRelease.exec(range.trim()) : null; return match ? match.slice(1, 4).map(Number).join(".") : undefined; };`,
  "const given = (value, key, otherwise) => (Object.hasOwn(object(value), key) ? object(value)[key] : otherwise);",
  'const settings = (value) => ({ version: given(value, "version", 1), automatic: given(value, "automatic", true), skip: given(value, "skip", []) });',
  'const older = (a, b) => { const x = a.split(".").map(Number); const y = b.split(".").map(Number); const at = x.findIndex((part, i) => part !== y[i]); return at !== -1 && x[at] < y[at]; };',
  'if (changed.includes(settingsFile)) { const text = show("HEAD", settingsFile); const after = json("HEAD", settingsFile); const before = settings(json(process.env.BASE, settingsFile)); const now = settings(after);',
  'if (text === undefined || !after || typeof after !== "object" || Array.isArray(after)) refuse(settingsFile, "not settings"); else {',
  'for (const key of Object.keys(after)) if (!["version", "automatic", "skip"].includes(key)) refuse(settingsFile, key);',
  'if (typeof now.version !== "number" || !Object.hasOwn(after, "version") || (!same(before.version, now.version) && now.version !== settingsVersion)) refuse(settingsFile, "version");',
  'if (typeof now.automatic !== "boolean" || !same(before.automatic, now.automatic)) refuse(settingsFile, "automatic");',
  'const was = Array.isArray(before.skip) ? before.skip : []; if (!Array.isArray(now.skip) || now.skip.some((item) => typeof item !== "string")) refuse(settingsFile, "skip"); else {',
  'const from = release(process.env.BASE); const to = release("HEAD");',
  "const back = from !== undefined && to !== undefined && older(to, from);",
  'for (const item of now.skip) if (!was.includes(item) && !(back && item === from)) refuse(settingsFile, "skipping " + item);',
  'for (const item of was) if (!now.skip.includes(item) && item !== to) refuse(settingsFile, "no longer skipping " + item); } } }',
  'const lock = object(json("HEAD", "package-lock.json")); const entries = object(own(lock, "packages"));',
  'const pathName = (path) => path.slice(path.lastIndexOf("node_modules/") + 13);',
  'const tarball = (name, version) => registry + name + "/-/" + name.split("/").pop() + "-" + version + ".tgz";',
  'const named = (at, entry) => (typeof own(entry, "name") === "string" ? own(entry, "name") : pathName(at));',
  'if (changed.includes("package-lock.json")) { const was = object(own(json(process.env.BASE, "package-lock.json"), "packages"));',
  'if (!(typeof own(lock, "lockfileVersion") === "number" && own(lock, "lockfileVersion") >= 2) || !own(lock, "packages") || typeof own(lock, "packages") !== "object" || Array.isArray(own(lock, "packages"))) refuse("package-lock.json", "a lockfile read other than by its packages");',
  'const before = new Set(Object.entries(was).map(([at, entry]) => named(at, entry) + " " + own(entry, "resolved")));',
  'const aliases = new Set(Object.entries(was).flatMap(([at, entry]) => typeof own(entry, "name") === "string" && own(entry, "name") !== pathName(at) ? [pathName(at) + " " + own(entry, "name")] : []));',
  'for (const [path, item] of Object.entries(entries)) { if (path === "" || same(own(was, path), item)) continue; const entry = object(item);',
  'if (entry.link || typeof entry.version !== "string" || !locked.test(entry.version)) { refuse("package-lock.json", path); continue; }',
  "const name = named(path, entry);",
  'if (name !== pathName(path) && !aliases.has(pathName(path) + " " + name)) { refuse("package-lock.json", path + " installs " + name); continue; }',
  'if (entry.resolved !== undefined && !before.has(name + " " + entry.resolved) && entry.resolved !== tarball(name, entry.version)) refuse("package-lock.json", String(entry.resolved)); } }',
  "const main = async () => { const site = changed.filter((path) => released.includes(path)); if (site.length === 0) return;",
  `const path = "node_modules/${SITE_FILES_PACKAGE}"; const entry = object(own(entries, path)); let record;`,
  `if ((entry.name === undefined || entry.name === "${SITE_FILES_PACKAGE}") && typeof entry.version === "string" && locked.test(entry.version) && entry.resolved === tarball("${SITE_FILES_PACKAGE}", entry.version) && typeof entry.integrity === "string") {`,
  "const answer = await fetch(entry.resolved); const bytes = Buffer.from(await answer.arrayBuffer());",
  'if (answer.ok && "sha512-" + crypto.createHash("sha512").update(bytes).digest("base64") === entry.integrity) { const tar = zlib.gunzipSync(bytes);',
  'for (let at = 0; at + 512 <= tar.length; ) { const name = tar.toString("utf8", at, at + 100).split("\\0")[0]; if (!name) break;',
  'const prefix = tar.toString("utf8", at + 345, at + 500).split("\\0")[0]; const size = parseInt(tar.toString("ascii", at + 124, at + 136).split("\\0")[0].trim() || "0", 8);',
  `if ((prefix ? prefix + "/" : "") + name === "package/${SITE_FILES_RECORD}") record = JSON.parse(tar.toString("utf8", at + 512, at + 512 + size));`,
  "at += 512 + Math.ceil(size / 512) * 512; } } }",
  'const listed = own(record, "files"); for (const file of site) { const known = own(listed, file); const text = show("HEAD", file);',
  'const fits = text === undefined ? Boolean(listed) && typeof listed === "object" && known === undefined : Array.isArray(known) && known.includes(crypto.createHash("sha256").update(text).digest("hex"));',
  `if (!fits) refuse(file, "not what the release of ${SITE_FILES_PACKAGE} it installs writes"); } };`,
  'main().catch((error) => refuse("the check", String(error))).then(() => {',
  'for (const path of refused) console.log("::error::The update changed what an update never does, so it was not published: " + path);',
  "process.exit(refused.length > 0 ? 1 : 0); });",
].join(" ");

/**
 * A Node.js script, on one line with no single quotes, that writes
 * `package-lock.json` again where the commits since `BASE` change it, and
 * commits what it wrote: run by `publish-update` (and GitLab's and Bitbucket's
 * publish jobs) after `UPDATE_CHECK` has checked `package.json`, and before it
 * checks again, since the job that made the commits ran the site's code, which
 * could have put any package from npm in the lockfile, such as one whose
 * install script runs at the next `npm ci`, or whose command takes the place
 * of one the build runs. The update's lockfile is used only for which entries
 * it left out (a release's packages it no longer needs, or the copies of what
 * an override it added replaces, which `update()` leaves out for npm to
 * install again): npm starts from `BASE`'s lockfile without them and
 * `package.json` as the update left it, with `--package-lock-only` and
 * `--ignore-scripts`, so it installs nothing and runs no package's code, and
 * with a cache of its own, so nothing another job saved is read. As
 * `update()` does, it takes only what npm had a day after the Goodfellow
 * release `package.json` now names came out (`--before`, or now where that's
 * sooner, which takes the same packages, since npm has none newer than now),
 * or what's `RELEASE_AGE_DAYS` old where no Goodfellow release changed. Where
 * npm doesn't say when the release came out, it isn't published, unlike
 * `update()`, which then installs with no limit: the lockfile published is
 * the one that holds, so it never goes without one.
 *
 * Where `BASE`'s lockfile didn't list every package its `package.json` named,
 * both in its root's entry and as an entry of its own under `node_modules/`,
 * the lockfile isn't the update's, and npm would add those packages with no
 * check of their own, so the lockfile isn't published: the update waits for
 * the lockfile to be written first. With `writtenFirst`, the commits come from
 * a job that wrote the lockfile before running any of the site's code and ran
 * none after (`gitlabLockfileScript()`, and Bitbucket's lockfile step), so a
 * lockfile written there for `BASE`'s `package.json` is kept as it is, for
 * `UPDATE_CHECK` to check, and one that comes with an update is refused.
 */
export function updateLockfileScript({ writtenFirst = false }: { writtenFirst?: boolean } = {}): string {
  return [
    'const { execFileSync } = require("child_process"); const fs = require("fs"); const os = require("os"); const path = require("path");',
    'const git = (...args) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 1 << 28, stdio: ["ignore", "pipe", "pipe"] });',
    'const show = (rev, file) => { try { return git("show", rev + ":" + file); } catch { return undefined; } };',
    "const read = (text) => { try { return JSON.parse(text); } catch { return undefined; } };",
    'const object = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});',
    "const own = (value, key) => (Object.hasOwn(object(value), key) ? object(value)[key] : undefined);",
    "const same = (a, b) => JSON.stringify(Object.entries(object(a)).sort()) === JSON.stringify(Object.entries(object(b)).sort());",
    'const stop = (why) => { console.log("::error::package-lock.json was not published: " + why); process.exit(1); };',
    'const base = process.env.BASE; const changed = (file) => git("diff", "--name-only", base, "HEAD", "--", file).trim() !== "";',
    'if (!changed("package-lock.json")) process.exit(0);',
    'const site = read(show(base, "package.json")); const was = read(show(base, "package-lock.json")); const root = own(own(was, "packages"), "");',
    'const groups = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];',
    "const named = Boolean(site) && root !== undefined && groups.every((key) => same(own(site, key), own(root, key)));",
    // As `LOCKFILE_CHECK` asks: npm writes no entry for a peer it doesn't install, one marked optional or any
    // where .npmrc sets legacy-peer-deps, so those need none.
    LEGACY_PEER_DEPS_FN,
    'const legacy = legacyPeerDeps(show(base, ".npmrc") || "");',
    'const unneeded = (key, name) => key === "peerDependencies" && (legacy || own(own(own(site, "peerDependenciesMeta"), name), "optional") === true);',
    'const listed = named && groups.every((key) => Object.keys(object(own(site, key))).every((name) => unneeded(key, name) || own(own(was, "packages"), "node_modules/" + name) !== undefined));',
    // Where the job wrote the lockfile first, it did so exactly where `LOCKFILE_CHECK` failed, and then ran nothing else.
    writtenFirst
      ? 'if (!listed) { if (changed("package.json")) stop("it was written for packages package.json named before the update, which waits until it is published."); process.exit(0); }'
      : 'if (!listed) stop("package.json named packages it did not have before the update, so the update waits until it is written.");',
    'const kept = object(own(read(show("HEAD", "package-lock.json")), "packages"));',
    'const lock = { ...object(was), packages: Object.fromEntries(Object.entries(object(own(was, "packages"))).filter(([at]) => at === "" || Object.hasOwn(kept, at))) };',
    'const after = read(show("HEAD", "package.json")); const goodfellow = (name) => name.startsWith("@goodfellow-cms/") || name === "goodfellow" || name === "create-goodfellow";',
    'const release = ["dependencies", "devDependencies"].flatMap((group) => Object.entries(object(own(after, group))).filter(([name, range]) => goodfellow(name) && typeof range === "string" && range !== own(own(site, group), name)).map(([, range]) => range.replace(/^[~^]/, ""))).find((version) => /^\\d+\\.\\d+\\.\\d+(?:-[0-9A-Za-z.-]+)?$/.test(version));',
    "const main = async () => { let before;",
    `if (release) { const answer = await fetch(${JSON.stringify(`${NPM_REGISTRY}/${VERSION_PACKAGE}`)}); if (!answer.ok) stop("npm could not say when Goodfellow " + release + " came out.");`,
    'const published = Date.parse(own(own(await answer.json(), "time"), release)); if (Number.isNaN(published)) stop("npm did not say when Goodfellow " + release + " came out.");',
    "before = new Date(Math.min(published + 86400000, Date.now())).toISOString(); }",
    `else before = new Date(Date.now() - ${RELEASE_AGE_DAYS} * 86400000).toISOString();`,
    'const packageText = fs.readFileSync("package.json", "utf8"); fs.writeFileSync("package-lock.json", JSON.stringify(lock, null, 2) + "\\n");',
    'const cache = fs.mkdtempSync(path.join(os.tmpdir(), "goodfellow-npm-")); let written = true;',
    `try { execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund", "--cache", cache, ...(before ? ["--before=" + before] : []), ${JSON.stringify(`--registry=${NPM_REGISTRY}/`)}], { stdio: ["ignore", "inherit", "inherit"] }); } catch { written = false; }`,
    'fs.writeFileSync("package.json", packageText); fs.rmSync(cache, { recursive: true, force: true }); if (!written) stop("npm could not write it.");',
    'if (git("status", "--porcelain", "--", "package-lock.json").trim()) { git("add", "package-lock.json"); git("-c", "user.name=Goodfellow", "-c", "user.email=publish@goodfellow.invalid", "commit", "--quiet", "--message", "Write package-lock.json where the update is published"); } };',
    "main().catch((error) => stop(String(error)));",
  ].join(" ");
}

/** `updateLockfileScript()` for jobs whose commits only ever come from a job that ran the site's code. */
export const UPDATE_LOCKFILE = updateLockfileScript();

/**
 * How builds for GitHub Pages take turns, after the build job's `runs-on`: a
 * publish's build stops one still running for an older commit, rather than
 * waiting for it to be built and deployed. Only a push's own first run may,
 * since then the stopped run's commit is never the branch's newest, whose
 * status the admin panel shows in its place (`deployStatus()`). The others
 * queue (`queue: max`), since by default a job that starts waiting cancels the
 * one already waiting. Builds must
 * check out the branch (`GITHUB_NEWEST_REF`), not their run's commit: one that
 * started its run first can build last, as after a long nightly update.
 */
export const GITHUB_BUILD_CONCURRENCY = `    # Each build takes the main branch's newest commit, so a publish stops a build still running for an older one,
    # which its own includes. Any other build, and a publish's run again, waits its turn,
    # and none stops a deploy.
    concurrency:
      group: pages-build
      cancel-in-progress: \${{ github.event_name == 'push' && github.run_attempt == 1 }}
      queue: \${{ github.event_name == 'push' && github.run_attempt == 1 && 'single' || 'max' }}`;

/** The branch's newest commit, for `actions/checkout`'s `ref`, where without one it takes the run's own. */
export const GITHUB_NEWEST_REF = `\${{ github.ref }}`;

/** How deploys to GitHub Pages take turns, after the deploy job's `runs-on`: none is stopped once it has started. */
export const GITHUB_DEPLOY_CONCURRENCY = `    # One at a time, in order, each finishing before the next starts.
    concurrency:
      group: pages
      cancel-in-progress: false
      queue: max`;

/** The step that deploys to GitHub Pages, as the starters' workflows have it too. */
export const GITHUB_PAGES_DEPLOY_STEP = `        uses: actions/deploy-pages@v4
        with:
          # Asks every 2 seconds whether the site is live, rather than every 5, so a publish is said to be
          # live, and the next one starts, sooner. 15 failed answers, each waited on longer, take about as
          # long to give up as 10 would every 5 seconds.
          reporting_interval: 2000
          error_count: 15`;

/** The steps that set up Node.js and install the site's packages. */
export const GITHUB_INSTALL_STEPS = `      - uses: actions/setup-node@v5
        with:
          node-version: 22
          check-latest: true
          cache: npm
      - run: npm ci`;

/**
 * The step after `npm ci` in the build jobs of the GitHub Pages setups that
 * restores what the build keeps for later builds and saves it once the build
 * succeeds: the smaller copies of the media library's photos
 * (`writeImageSizes()`' cache, in `node_modules/.cache/goodfellow/` or, for
 * Next.js, `.next/cache/goodfellow/`), so a publish makes only new photos'
 * copies, and Next.js's own cache. Each run saves its own (GitHub keeps the
 * newest), and these workflows run only on the main branch, so only its
 * builds make what its builds restore. `when` is the step's `if`.
 */
export function githubBuildCacheStep({ next, when }: { next: boolean; when?: string }): string {
  return `      # What the build keeps for later builds: ${next ? "Next.js's cache, with " : ""}the smaller copies of the media library's
      # photos, so a publish makes only new photos' copies.${next ? "\n      # Where next.config.ts sets distDir, keep that folder's cache in its place." : ""}
${when ? `      - if: ${when}\n        uses: actions/cache@v5` : "      - uses: actions/cache@v5"}
        with:
          path: ${next ? ".next/cache" : "node_modules/.cache/goodfellow"}
          key: goodfellow-build-\${{ github.run_id }}-\${{ github.run_attempt }}-\${{ github.job }}
          restore-keys: goodfellow-build-`;
}

/**
 * The expression for `setup-node`'s `cache` in jobs that check the lockfile:
 * npm's cache only where there's a lockfile, since `setup-node` fails without
 * one, which would stop the job before the check could ask for one.
 */
export const LOCKFILE_CACHE = "hashFiles('package-lock.json') != '' && 'npm' || ''";

/**
 * `GITHUB_INSTALL_STEPS` with the lockfile checked first: where it's out of
 * date, nothing is installed and the update waits, in a step of its own
 * (`LOCKFILE_WAIT_STEP`).
 */
const LOCKFILE_INSTALL_STEPS = `      - uses: actions/setup-node@v5
        with:
          node-version: 22
          check-latest: true
          # Only with a lockfile: setup-node fails without one, before the check could say so, and never
          # because package.json names npm.
          cache: \${{ ${LOCKFILE_CACHE} }}
          package-manager-cache: false
      - id: lockfile
        env:
          CHECK: '${LOCKFILE_CHECK}'
        run: if node -e "$CHECK"; then echo "current=true" >> "$GITHUB_OUTPUT"; fi
      - if: steps.lockfile.outputs.current != 'true'
        name: ${LOCKFILE_WAIT_STEP}
        run: echo "::notice::package-lock.json doesn't have every package package.json names yet, so the update waits for the next night, once it's written."
      - if: steps.lockfile.outputs.current == 'true'
        run: npm ci`;

export interface UpdateJobsOptions {
  /** The update command, such as `npx goodfellow update`. */
  update: string;
  /**
   * The nightly check, such as `npx goodfellow nightly`, which a `check` job
   * runs first each night; without one, the update runs every night.
   */
  nightly?: string;
  /** Steps after the site's own checkout, such as checking out its content. */
  checkout?: string;
  /** Steps after installing its packages, such as copying its content in. */
  prepare?: string;
  /**
   * Whether the workflow has the lockfile jobs (`githubLockfileJobs()`): the
   * update then checks the lockfile before installing anything, and where it's
   * out of date, waits for the next night, once it's written
   * (`LOCKFILE_WAIT_STEP`). Not with `prepare`.
   */
  lockfile?: boolean;
}

/**
 * The nightly update, in two jobs: `update` installs it and builds the site with
 * it, with a token that can only read the repository, and commits it without
 * publishing it; then `publish-update` publishes that commit, running none of
 * the site's code, and gives its `sha`.
 */
export function githubUpdateJobs({ update, nightly, checkout, prepare, lockfile }: UpdateJobsOptions): string {
  const checkJob = nightly
    ? `  check:
    # Each night, unless GOODFELLOW_NIGHTLY is "off": whether to build the site, and update Goodfellow first.
    if: github.event_name == 'schedule' && vars.GOODFELLOW_NIGHTLY != 'off'
    runs-on: ubuntu-latest
    permissions:
      contents: read
    outputs:
      build: \${{ steps.nightly.outputs.build }}
      update: \${{ steps.nightly.outputs.update }}
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
${checkout ? `${checkout}\n` : ""}${GITHUB_INSTALL_STEPS}
${prepare ? `${prepare}\n` : ""}      - id: nightly
        env:
          GOODFELLOW_NIGHTLY: \${{ vars.GOODFELLOW_NIGHTLY }}
        run: ${nightly}

`
    : "";
  if (lockfile && prepare) throw new Error("The update's lockfile check can't come with steps of a site's own.");
  const lockfileWait = lockfile
    ? `
    # Not while package-lock.json is out of date: the next night's runs it, once it's written.`
    : "";
  const when = nightly
    ? `    # When the nightly check finds one, and when the admin panel's Updates screen asks. It installs
    # the update and builds the site with it, but can't publish it: ${PUBLISH_UPDATE_JOB} does.${lockfileWait}
    needs: check
    if: \${{ !cancelled() && ((github.event_name == 'schedule' && needs.check.outputs.update == 'true') || (github.event_name == 'workflow_dispatch' && inputs.update != '')) }}`
    : `    # Each night, and when the admin panel's Updates screen asks. It installs
    # the update and builds the site with it, but can't publish it: ${PUBLISH_UPDATE_JOB} does.
    if: github.event_name == 'schedule' || (github.event_name == 'workflow_dispatch' && inputs.update != '')`;
  return `${checkJob}  update:
${when}
    runs-on: ubuntu-latest
    permissions:
      contents: read
    outputs:
      commit: \${{ steps.update.outputs.commit }}
    steps:
      - uses: actions/checkout@v5
        with:
          persist-credentials: false
${checkout ? `${checkout}\n` : ""}${lockfile ? LOCKFILE_INSTALL_STEPS : GITHUB_INSTALL_STEPS}
${prepare ? `${prepare}\n` : ""}      - id: update
${lockfile ? "        if: steps.lockfile.outputs.current == 'true'\n" : ""}        env:
          TO: \${{ inputs.update || 'automatic' }}
        run: ${update} --commit --to "$TO"
      - if: steps.update.outputs.commit == 'true'
        run: git format-patch --binary --stdout "$GITHUB_SHA" > update.patch
      - if: steps.update.outputs.commit == 'true'
        uses: actions/upload-artifact@v4
        with:
          name: update
          path: update.patch
          retention-days: 1

  ${PUBLISH_UPDATE_JOB}:
    # Publishes the update the site built with, without running any of its code.
    needs: update
    if: needs.update.outputs.commit == 'true'
    runs-on: ubuntu-latest
    permissions:
      contents: write
    outputs:
      sha: \${{ steps.publish.outputs.sha }}
    steps:
      - uses: actions/checkout@v5
      - uses: actions/setup-node@v5
        with:
          node-version: 22
          check-latest: true
          package-manager-cache: false
      - uses: actions/download-artifact@v4
        with:
          name: update
          path: \${{ runner.temp }}
      - id: publish
        env:
          # The update was made where the site's code ran, so only what an update changes is published.
          CHECK: '${UPDATE_CHECK}'
          # Its lockfile could name any package, so it's written again here, installing nothing and running none of
          # the packages' code, and checked once more.
          LOCKFILE: '${UPDATE_LOCKFILE}'
        run: |
          base=$(git rev-parse HEAD)
          git -c user.name="Goodfellow updates" -c user.email=updates@goodfellow.invalid am "$RUNNER_TEMP/update.patch"
          BASE="$base" node -e "$CHECK"
          BASE="$base" node -e "$LOCKFILE"
          BASE="$base" node -e "$CHECK"
          git push origin "HEAD:$GITHUB_REF_NAME"
          echo "sha=$(git rev-parse HEAD)" >> "$GITHUB_OUTPUT"
`;
}

/** A job that asks Cloudflare Pages to rebuild the site through its deploy hook, running none of the site's code. */
export function cloudflareRebuildSteps(hook: string, hookName = "the Cloudflare Pages project's deploy hook"): string {
  return `      - env:
          HOOK: \${{ secrets.${hook} }}
        run: |
          if [ -z "$HOOK" ]; then
            echo "Add ${hookName} as this repository's ${hook} secret."
            exit 1
          fi
          curl --fail --silent --show-error --request POST "$HOOK"`;
}

/**
 * The hourly check for scheduled changes, in two jobs: `check` runs the site's
 * code to find whether one has come due, with a token that can only read, and
 * `start` runs `steps`, which start the build, without any of it.
 */
export function githubScheduledJobs(options: {
  due: string;
  checkout?: string;
  prepare?: string;
  start: string;
}): string {
  return `  check:
    runs-on: ubuntu-latest
    permissions:
      contents: read
      actions: read
    outputs:
      due: \${{ steps.due.outputs.due }}
    steps:
${
  options.checkout ??
  `      - uses: actions/checkout@v5
        with:
          persist-credentials: false`
}
${GITHUB_INSTALL_STEPS}
${options.prepare ? `${options.prepare}\n` : ""}      # Since the last check that worked.
      - id: since
        env:
          GH_TOKEN: \${{ github.token }}
        run: echo "since=$(gh run list --repo "$GITHUB_REPOSITORY" --workflow scheduled.yml --status success --limit 1 --json startedAt --jq '.[0].startedAt' || true)" >> "$GITHUB_OUTPUT"
      - id: due
        env:
          SINCE: \${{ steps.since.outputs.since }}
        run: ${options.due} --since "$SINCE"

  start:
    # Starts the build, without running any of the site's code.
    needs: check
    if: needs.check.outputs.due == 'true'
    runs-on: ubuntu-latest
${options.start}`;
}

/**
 * The condition of a job that builds the site, or asks a host to, after the
 * nightly check (`githubUpdateJobs({ nightly })`): at night only when the
 * check says so or couldn't tell, and otherwise always. `also` adds to it.
 */
export function nightlyBuildCondition(also = ""): string {
  return `\${{ !cancelled() && (github.event_name != 'schedule' || needs.check.outputs.build == 'true' || needs.check.result == 'failure')${also} }}`;
}
