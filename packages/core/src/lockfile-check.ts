/**
 * What sites' workflows read to tell whether `package-lock.json` is up to
 * date, with no imports, so the update's and the lockfile's setups both use it.
 */

/**
 * Options for resolving npm's effective `legacy-peer-deps` setting across
 * environment, project, user, and global config.
 */
export interface LegacyPeerDepsOptions {
  /** Environment variables (e.g. `process.env`). */
  env?: Record<string, string | undefined>;
  /** Explicit user `.npmrc` content; overrides reading `userconfig` via `readFile`. */
  user?: string;
  /** Explicit global `npmrc` content; overrides reading `globalconfig` via `readFile`. */
  global?: string;
  /** Reads a config file path (used to load user and global npmrc when not provided directly). */
  readFile?: (filePath: string) => string | undefined;
  /** Home directory used to resolve `~/.npmrc` and `~/` config paths. */
  home?: string;
  /** Default global prefix used to locate `<prefix>/etc/npmrc` when `globalconfig` is unset. */
  globalPrefix?: string;
}

/**
 * Whether npm's effective configuration turns on `legacy-peer-deps`, matching
 * `@npmcli/config` + `ini` precedence: environment (`npm_config_legacy_peer_deps`),
 * then project `.npmrc`, then user config (`userconfig` / `~/.npmrc`), then
 * global config (`globalconfig` / `<prefix>/etc/npmrc`), defaulting to `false`.
 */
export function hasLegacyPeerDeps(npmrc: string, options: LegacyPeerDepsOptions = {}): boolean {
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
  const parse = (text: string): Record<string, string> => {
    const out: Record<string, string> = Object.create(null);
    for (const raw of text.split(/\r?\n/)) {
      const line = raw.trim();
      if (!line || line[0] === "#" || line[0] === ";") continue;
      if (line[0] === "[" && line.indexOf("]") === line.length - 1) break;
      const eq = line.indexOf("=");
      const key = unquote(eq < 0 ? line : line.slice(0, eq));
      out[key] = eq < 0 ? "true" : unquote(line.slice(eq + 1)).trim();
    }
    return out;
  };
  const rawEnv = options.env ?? {};
  const interp = (value: string) =>
    value.replace(/\$\{([^}$?]+)(\?)?\}/g, (match, name: string, opt: string | undefined) => {
      const found = rawEnv[name];
      return found !== undefined ? found : opt ? "" : match;
    });
  // Match @npmcli/config parse-field.js: literal boolean keywords convert before ${NAME} interpolation,
  // so legacy-peer-deps=false is false while legacy-peer-deps=${LEGACY} (with LEGACY=false) stays truthy.
  const asBool = (raw: string) => {
    const value = raw.trim();
    if (value === "" || value === "true") return true;
    if (value === "false" || value === "null" || value === "undefined") return false;
    return Boolean(interp(value));
  };
  const env: Record<string, string> = Object.create(null);
  for (const [rawKey, rawVal] of Object.entries(rawEnv)) {
    if (!/^npm_config_/i.test(rawKey) || !rawVal) continue;
    const key = rawKey.slice(11);
    env[key.startsWith("//") ? key : key.replace(/(?!^)_/g, "-").toLowerCase()] = rawVal.trim();
  }
  if (env["legacy-peer-deps"] !== undefined) return asBool(env["legacy-peer-deps"]);

  const project = parse(npmrc);
  if (project["legacy-peer-deps"] !== undefined) return asBool(project["legacy-peer-deps"]);

  const home = options.home ?? rawEnv.HOME ?? rawEnv.USERPROFILE ?? "";
  const trimEndSlashes = (value: string) => {
    let end = value.length;
    while (end > 0 && (value[end - 1] === "/" || value[end - 1] === "\\")) end--;
    return value.slice(0, end);
  };
  const expand = (raw: string) => {
    const p = interp(raw);
    if (!p || !home) return p;
    if (p.startsWith("~/") || p.startsWith("~\\")) return `${trimEndSlashes(home)}/${p.slice(2)}`;
    return p;
  };
  const userPath = expand(env.userconfig || project.userconfig || (home ? `${trimEndSlashes(home)}/.npmrc` : ""));
  const userText = options.user ?? (userPath && options.readFile ? (options.readFile(userPath) ?? "") : "");
  const user = parse(userText);
  if (user["legacy-peer-deps"] !== undefined) return asBool(user["legacy-peer-deps"]);

  const prefix = interp(env.prefix || user.prefix || options.globalPrefix || "");
  const globalPath = expand(
    env.globalconfig ||
      project.globalconfig ||
      user.globalconfig ||
      (prefix ? `${trimEndSlashes(prefix)}/etc/npmrc` : ""),
  );
  const globalText = options.global ?? (globalPath && options.readFile ? (options.readFile(globalPath) ?? "") : "");
  const globalConfig = parse(globalText);
  return globalConfig["legacy-peer-deps"] !== undefined ? asBool(globalConfig["legacy-peer-deps"]) : false;
}

/**
 * One-line Node.js snippet defining `legacyPeerDeps(text)`, matching
 * `hasLegacyPeerDeps()` across environment, project, user, and global npm
 * config with no single quotes or `$` (for YAML and GitLab).
 */
export const LEGACY_PEER_DEPS_FN =
  'const legacyPeerDeps = (projectText) => { const _fs = require("fs"), _os = require("os"), _path = require("path"); const unq = (s) => { const t = s.trim(); if (t.length >= 2 && ((t[0] === "\\"" && t.endsWith("\\"")) || (t[0] === "\\x27" && t.endsWith("\\x27")))) { if (t[0] === "\\"") { try { return String(JSON.parse(t)); } catch {} } return t.slice(1, -1); } let esc = false, out = ""; for (const c of t) { if (esc) { out += "\\\\;#".includes(c) ? c : "\\\\" + c; esc = false; } else if (c === "#" || c === ";") break; else if (c === "\\\\") esc = true; else out += c; } return (esc ? out + "\\\\" : out).trim(); }; const parse = (text) => { const res = Object.create(null); for (const raw of (text || "").split(/\\r?\\n/)) { const line = raw.trim(); if (!line || line[0] === "#" || line[0] === ";") continue; if (line[0] === "[" && line.indexOf("]") === line.length - 1) break; const eq = line.indexOf("="); res[unq(eq < 0 ? line : line.slice(0, eq))] = eq < 0 ? "true" : unq(line.slice(eq + 1)).trim(); } return res; }; const interp = (s) => s.replace(/\\x24\\{([^}\\x24?]+)(\\?)?\\}/g, (m, k, q) => (process.env[k] !== undefined ? process.env[k] : q ? "" : m)); const bool = (raw) => { const v = raw.trim(); if (v === "" || v === "true") return true; if (v === "false" || v === "null" || v === "undefined") return false; return Boolean(interp(v)); }; const readF = (p) => { try { return p ? _fs.readFileSync(p, "utf8") : ""; } catch { return ""; } }; const home = process.env.HOME || process.env.USERPROFILE || _os.homedir(); const expand = (raw) => { const p = interp(raw); return p && home && (p.startsWith("~/") || p.startsWith("~\\\\")) ? _path.resolve(home, p.slice(2)) : p; }; const env = Object.create(null); for (const [k, v] of Object.entries(process.env)) { if (!/^npm_config_/i.test(k) || !v) continue; const nk = k.slice(11); env[nk.startsWith("//") ? nk : nk.replace(/(?!^)_/g, "-").toLowerCase()] = v.trim(); } if (env["legacy-peer-deps"] !== undefined) return bool(env["legacy-peer-deps"]); const proj = parse(projectText); if (proj["legacy-peer-deps"] !== undefined) return bool(proj["legacy-peer-deps"]); const user = parse(readF(expand(env.userconfig || proj.userconfig || (home ? _path.join(home, ".npmrc") : "")))); if (user["legacy-peer-deps"] !== undefined) return bool(user["legacy-peer-deps"]); const gPrefix = interp(env.prefix || user.prefix || ""); const gEtc = gPrefix ? _path.join(gPrefix, "etc") : process.platform === "win32" ? (process.env.APPDATA ? _path.join(process.env.APPDATA, "npm/etc") : _path.join(_path.dirname(process.execPath), "etc")) : _path.join(process.env.PREFIX || _path.dirname(_path.dirname(process.execPath)), "etc"); const glob = parse(readF(expand(env.globalconfig || proj.globalconfig || user.globalconfig || (gEtc ? _path.join(gEtc, "npmrc") : "")))); return glob["legacy-peer-deps"] !== undefined ? bool(glob["legacy-peer-deps"]) : false; };';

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
