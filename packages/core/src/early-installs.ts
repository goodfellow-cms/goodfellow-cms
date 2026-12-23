/**
 * Finding the plugins and themes a change installs before they're
 * `RELEASE_AGE_DAYS` old, with nothing but the change and the files as they
 * are, so a server on any runtime can see them. Checking them needs npm's
 * registry and Sigstore, which only `@goodfellow-cms/core/node` does
 * (`nodeProvenance()`, `checkEarlyInstall()`).
 */
// From the main entry, which the server's and Node's builds share rather than bundling copies of.
import {
  type EarlyInstallRecord,
  type FileChange,
  INSTALLED_PLUGINS_FILE,
  parseInstalledPlugins,
  pathKey,
  THEME_FILE,
  themeRecordSchema,
} from "./index.js";

/** A plugin or theme an install record says was installed early. */
export interface EarlyInstall {
  kind: "plugin" | "theme";
  name: string;
  release: string;
  early: EarlyInstallRecord;
}

/** Why a release's provenance doesn't count. */
export type ProvenanceProblem = "no-provenance" | "unverified" | "unavailable";

/** Why an early install can't be used. */
export type EarlyProblem = "not-installed" | "not-newer" | "other-source" | ProvenanceProblem;

/** An early install that can't be used, and why. */
export interface EarlyInstallProblem {
  install: EarlyInstall;
  problem: EarlyProblem;
  message: string;
}

/** An early install a change brings, with the release it updates as the site has it now (`""` for none). */
export interface FoundEarlyInstall {
  install: EarlyInstall;
  installed: string;
}

/**
 * Checks early installs, giving what's wrong with each, for a server to
 * refuse them: `nodeProvenance()` from `@goodfellow-cms/core/node` checks
 * their provenance with npm's registry and Sigstore.
 */
export type EarlyInstallCheck = (installs: readonly FoundEarlyInstall[]) => Promise<EarlyInstallProblem[]>;

function changeText(change: FileChange): string | undefined {
  if ("delete" in change) return undefined;
  return "bytes" in change ? new TextDecoder().decode(change.bytes) : change.content;
}

/**
 * The early installs a set of changes brings, with the release each updates
 * as the site has it now (`read` gives a file as it is), so a server can check
 * them before it writes them: in `plugins/installed/installed.json` and the
 * theme record, those that weren't there before.
 */
export async function earlyInstallsIn(
  changes: readonly FileChange[],
  read: (path: string) => Promise<string | undefined>,
): Promise<FoundEarlyInstall[]> {
  const found: FoundEarlyInstall[] = [];
  // Files are found by `pathKey()`, since one written otherwise can be the same file where the site is checked out.
  const changesTo = (path: string) => changes.filter((change) => pathKey(change.path) === path);
  // Hosts write the last change to a file, and only one is checked here, so two to one file are refused outright.
  for (const path of [INSTALLED_PLUGINS_FILE, THEME_FILE]) {
    if (changesTo(path).length > 1) {
      throw new Error(`The changes change ${path} twice.`);
    }
  }
  const [plugins] = changesTo(INSTALLED_PLUGINS_FILE);
  const pluginsText = plugins && changeText(plugins);
  if (pluginsText !== undefined) {
    const now = parseInstalledPlugins(pluginsText);
    const before = parseInstalledPlugins(await read(INSTALLED_PLUGINS_FILE)).plugins;
    for (const [name, plugin] of Object.entries(now.plugins)) {
      const was = before[name];
      if (!plugin.early || (was?.release === plugin.release && was.early)) continue;
      found.push({
        install: { kind: "plugin", name, release: plugin.release, early: plugin.early },
        installed: was?.release ?? "",
      });
    }
  }
  const [theme] = changesTo(THEME_FILE);
  const themeText = theme && changeText(theme);
  if (themeText !== undefined) {
    const now = themeRecordSchema.safeParse(parsedJson(themeText));
    const beforeText = await read(THEME_FILE);
    const was = beforeText === undefined ? undefined : themeRecordSchema.safeParse(parsedJson(beforeText)).data;
    const record = now.success ? now.data : undefined;
    if (record?.early && !(was?.name === record.name && was.release === record.release && was.early)) {
      found.push({
        install: { kind: "theme", name: record.name, release: record.release, early: record.early },
        installed: was?.name === record.name ? was.release : "",
      });
    }
  }
  return found;
}

/** JSON as it's read, or `undefined` where it isn't JSON, which a record's schema then refuses. */
function parsedJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}
