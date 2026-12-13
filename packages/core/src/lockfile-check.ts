/**
 * What sites' workflows read to tell whether `package-lock.json` is up to
 * date, with no imports, so the update's and the lockfile's setups both use it.
 */

/**
 * Whether `.npmrc` turns on `legacy-peer-deps`, matching npm's INI and boolean
 * config parsing (`@npmcli/config` + `ini`): ignores comments and sections,
 * handles quoted keys/values and inline `#`/`;` comments, treats a bare key or
 * empty value as true, keeps `false`/`null`/`undefined` false, and lets later
 * lines override earlier ones.
 */
export function hasLegacyPeerDeps(npmrc: string): boolean {
  const unquote = (raw: string): string => {
    const trimmed = raw.trim();
    if (
      trimmed.length >= 2 &&
      ((trimmed[0] === '"' && trimmed.endsWith('"')) || (trimmed[0] === "'" && trimmed.endsWith("'")))
    ) {
      if (trimmed[0] === '"') {
        try {
          return String(JSON.parse(trimmed));
        } catch {}
      }
      return trimmed.slice(1, -1);
    }
    let escaped = false;
    let out = "";
    for (const ch of trimmed) {
      if (escaped) {
        out += "\\;#".includes(ch) ? ch : `\\${ch}`;
        escaped = false;
      } else if (ch === "#" || ch === ";") {
        break;
      } else if (ch === "\\") {
        escaped = true;
      } else {
        out += ch;
      }
    }
    return (escaped ? `${out}\\` : out).trim();
  };
  let legacy = false;
  for (const raw of npmrc.split(/\r?\n/)) {
    const line = raw.trim();
    if (!line || line[0] === "#" || line[0] === ";") continue;
    if (line[0] === "[" && line.indexOf("]") === line.length - 1) break;
    const eq = line.indexOf("=");
    if (unquote(eq < 0 ? line : line.slice(0, eq)) !== "legacy-peer-deps") continue;
    if (eq < 0) {
      legacy = true;
      continue;
    }
    const value = unquote(line.slice(eq + 1)).trim();
    legacy = value !== "false" && value !== "null" && value !== "undefined";
  }
  return legacy;
}

/**
 * One-line Node.js snippet defining `legacyPeerDeps(text)`, matching
 * `hasLegacyPeerDeps()` with no single quotes or `$` (for YAML and GitLab).
 */
export const LEGACY_PEER_DEPS_FN =
  'const legacyPeerDeps = (text) => { const unq = (s) => { const t = s.trim(); if (t.length >= 2 && ((t[0] === "\\"" && t.endsWith("\\"")) || (t[0] === "\\x27" && t.endsWith("\\x27")))) { if (t[0] === "\\"") { try { return String(JSON.parse(t)); } catch {} } return t.slice(1, -1); } let esc = false, out = ""; for (const c of t) { if (esc) { out += "\\\\;#".includes(c) ? c : "\\\\" + c; esc = false; } else if (c === "#" || c === ";") break; else if (c === "\\\\") esc = true; else out += c; } return (esc ? out + "\\\\" : out).trim(); }; let on = false; for (const raw of text.split(/\\r?\\n/)) { const line = raw.trim(); if (!line || line[0] === "#" || line[0] === ";") continue; if (line[0] === "[" && line.indexOf("]") === line.length - 1) break; const eq = line.indexOf("="); if (unq(eq < 0 ? line : line.slice(0, eq)) !== "legacy-peer-deps") continue; if (eq < 0) { on = true; continue; } const val = unq(line.slice(eq + 1)).trim(); on = val !== "false" && val !== "null" && val !== "undefined"; } return on; };';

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
  LEGACY_PEER_DEPS_FN,
  "const legacy = legacyPeerDeps(npmrc);",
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
