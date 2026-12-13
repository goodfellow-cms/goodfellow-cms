/**
 * What sites' workflows read to tell whether `package-lock.json` is up to
 * date, with no imports, so the update's and the lockfile's setups both use it.
 */

/**
 * A Node.js script that exits with 1 when `package.json` names packages, or
 * ranges, that `package-lock.json` doesn't have, as `npm ci` would refuse:
 * read before anything's installed, on one line, with no single quotes. Each
 * package `package.json` names needs its root's entry and an entry of its own
 * under `node_modules/`, but for a peer npm doesn't install, one marked
 * optional or any where `.npmrc` sets `legacy-peer-deps`, so a lockfile
 * missing an entry is written again, as the publish jobs' lockfile script
 * (`updateLockfileScript()`) waits for. `lockfileMatches()` asks the same.
 */
export const LOCKFILE_CHECK = [
  'const fs = require("fs"); const read = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return undefined; } };',
  'const site = read("package.json") || {}; const packages = (read("package-lock.json") || {}).packages || {}; const root = packages[""];',
  'let npmrc = ""; try { npmrc = fs.readFileSync(".npmrc", "utf8"); } catch {}',
  // No $ in it: GitLab expands variables in a variable's value.
  'const legacy = npmrc.split("\\n").some((line) => line.replace(/\\s/g, "") === "legacy-peer-deps=true");',
  "const same = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort());",
  'const groups = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"];',
  'const unneeded = (key, name) => key === "peerDependencies" && (legacy || ((site.peerDependenciesMeta || {})[name] || {}).optional === true);',
  'const listed = (key) => Object.keys(site[key] || {}).every((name) => unneeded(key, name) || Object.hasOwn(packages, "node_modules/" + name));',
  "process.exit(root && groups.every((key) => same(site[key], root[key]) && listed(key)) ? 0 : 1);",
].join(" ");

/**
 * The name of the update job's step that runs only when the lockfile isn't up
 * to date yet, so the update waits for the next night, as a skipped update job
 * did before: the GitHub backend's `lastRun()` reads it as no update having run.
 */
export const LOCKFILE_WAIT_STEP = "Wait for package-lock.json";
