/**
 * What sites' workflows read to tell whether `package-lock.json` is up to
 * date, with no imports, so the update's and the lockfile's setups both use it.
 */

/**
 * A Node.js script that exits with 1 when `package.json` names packages, or
 * ranges, that `package-lock.json` doesn't have, as `npm ci` would refuse:
 * read before anything's installed, on one line, with no single quotes.
 */
export const LOCKFILE_CHECK =
  'const fs = require("fs"); const read = (file) => { try { return JSON.parse(fs.readFileSync(file, "utf8")); } catch { return undefined; } }; const site = read("package.json") || {}; const root = ((read("package-lock.json") || {}).packages || {})[""]; const same = (a, b) => JSON.stringify(Object.entries(a || {}).sort()) === JSON.stringify(Object.entries(b || {}).sort()); process.exit(root && ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"].every((key) => same(site[key], root[key])) ? 0 : 1);';

/**
 * The name of the update job's step that runs only when the lockfile isn't up
 * to date yet, so the update waits for the next night, as a skipped update job
 * did before: the GitHub backend's `lastRun()` reads it as no update having run.
 */
export const LOCKFILE_WAIT_STEP = "Wait for package-lock.json";
