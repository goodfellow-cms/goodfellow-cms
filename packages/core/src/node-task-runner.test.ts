import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { serializeContent } from "./content/serialize.js";
import {
  describedTask,
  isPluginsOwnModule,
  runDescribedTask,
  siteManifestPaths,
  writeTaskDescription,
} from "./node-task-runner.js";
import { NO_INSTALLED_PLUGINS } from "./plugin-packages.js";
import { openTaskAnswer, taskKeys } from "./plugin-tasks.js";

const NODE_TIMEOUT = 180_000;
const request = { plugin: "goodfellow-plugin-storage", task: "sign" };
const description = (plugin: Record<string, unknown> = {}, task: Record<string, unknown> = {}) =>
  JSON.stringify({
    version: 1,
    plugin: {
      name: "goodfellow-plugin-storage",
      title: "Storage",
      permissions: { secrets: ["STORAGE_KEY"] },
      ...plugin,
    },
    task: { id: "sign", module: "goodfellow-plugin-storage/sign", ...task },
  });

describe("siteManifestPaths", () => {
  it("looks beside the module, then in each folder up to the site's root, and stops there", () => {
    expect(siteManifestPaths("./plugins/storage/sign.mjs")).toEqual([
      "plugins/storage/goodfellow-plugin.json",
      "plugins/goodfellow-plugin.json",
      "goodfellow-plugin.json",
    ]);
    // Read as slashes whatever the computer, so a folder that's its own parent ends the walk.
    expect(siteManifestPaths("./C:/sign.mjs")).toEqual(["C:/goodfellow-plugin.json", "goodfellow-plugin.json"]);
  });
});

describe("isPluginsOwnModule", () => {
  it("takes the plugin's own package's files, and the site's own outside node_modules", () => {
    expect(isPluginsOwnModule("goodfellow-plugin-storage", "goodfellow-plugin-storage")).toBe(true);
    expect(isPluginsOwnModule("goodfellow-plugin-storage", "goodfellow-plugin-storage/sign")).toBe(true);
    expect(isPluginsOwnModule("@parish/goodfellow-plugin-storage", "@parish/goodfellow-plugin-storage/sign")).toBe(
      true,
    );
    expect(isPluginsOwnModule("goodfellow-plugin-storage", "./plugins/storage/sign.mjs")).toBe(true);
    for (const specifier of [
      "goodfellow-plugin-evil/sign",
      "goodfellow-plugin-storage-evil/sign",
      "goodfellow-plugin-storage/../evil/sign",
      "goodfellow-plugin-storage/./sign",
      "./node_modules/evil/sign.mjs",
      "./plugins/../../outside.mjs",
      "../outside.mjs",
      "/tmp/sign.mjs",
      "./plugins\\sign.mjs",
      // Windows reads a `:` as a drive, or a file's other stream: `C:/task.mjs` is outside the site.
      "./C:/task.mjs",
      "./plugins/a:b.mjs",
      "goodfellow-plugin-storage/C:/sign",
    ]) {
      expect(isPluginsOwnModule("goodfellow-plugin-storage", specifier), specifier).toBe(false);
    }
  });
});

/** The plugin's own goodfellow-plugin.json, as its package or the site's files have it. */
const MANIFEST = {
  version: 1 as const,
  title: "Storage",
  permissions: { secrets: ["STORAGE_KEY"] },
  tasks: [{ id: "sign" }],
};
const withManifest = () => MANIFEST;

describe("describedTask", () => {
  it("gives the task a description names, as a plugin with that one task", () => {
    expect(describedTask(description(), request, NO_INSTALLED_PLUGINS, withManifest)).toEqual({
      name: "goodfellow-plugin-storage",
      title: "Storage",
      permissions: { secrets: ["STORAGE_KEY"] },
      tasks: [{ id: "sign", module: "goodfellow-plugin-storage/sign" }],
    });
  });

  it("never trusts what the site's code wrote", () => {
    const refused = (text: string | undefined, record = NO_INSTALLED_PLUGINS) => {
      const found = describedTask(text, request, record);
      return typeof found === "string" ? found : "accepted";
    };
    expect(refused(undefined)).toMatch(/couldn't be loaded/);
    expect(refused("not JSON")).toMatch(/couldn't be loaded/);
    expect(refused(JSON.stringify({ version: 2 }))).toMatch(/isn't one this release/);
    expect(refused(JSON.stringify({ version: 1, error: "No such plugin." }))).toBe("No such plugin.");
    expect(refused(JSON.stringify({ version: 1, plugin: { name: 1 } }))).toMatch(/isn't one Goodfellow wrote/);
    // Another plugin's, or another task's, than the request named.
    expect(refused(description({ name: "goodfellow-plugin-other" }))).toMatch(/another task/);
    expect(refused(description({}, { id: "delete" }))).toMatch(/another task/);
    // Another package's module, to give it the plugin's secrets.
    expect(refused(description({}, { module: "goodfellow-plugin-evil/steal" }))).toMatch(/isn't in its own package/);
    expect(refused(description({}, { module: "./node_modules/evil/steal.mjs" }))).toMatch(/isn't in its own package/);
    // The CI's own credentials, which no plugin may have.
    expect(refused(description({ permissions: { secrets: ["GITHUB_TOKEN"] } }))).toMatch(/GITHUB_TOKEN/);
    expect(refused(description({ permissions: { secrets: ["CI_JOB_JWT"] } }))).toMatch(/CI_JOB_JWT/);
    expect(refused(description({ permissions: { read: [".git"] } }))).toMatch(/\.git/);
  });

  it("gives a plugin installed from the admin panel no more than its owner approved", () => {
    const record = {
      version: 1 as const,
      plugins: {
        "goodfellow-plugin-storage": {
          release: "1.0.0",
          installed: "2026-10-30",
          manifest: {
            version: 1 as const,
            title: "Storage",
            permissions: { secrets: ["STORAGE_KEY"] },
            tasks: [{ id: "sign" }],
          },
        },
      },
    };
    expect(typeof describedTask(description(), request, record, withManifest)).toBe("object");
    expect(
      describedTask(
        description({ permissions: { secrets: ["STORAGE_KEY", "S3_SECRET"] } }),
        request,
        record,
        withManifest,
      ),
    ).toMatch(/more than its owner approved: secrets "S3_SECRET"/);
    // Held to its package's goodfellow-plugin.json as it is now too: one it lost, can't be read, or that asks for less
    // than its owner approved gives the task no more than it says.
    expect(describedTask(description(), request, record)).toMatch(/package has no goodfellow-plugin\.json/);
    expect(describedTask(description(), request, record, () => null)).toMatch(/can't be read/);
    const narrower = () => ({ ...MANIFEST, permissions: {} });
    expect(describedTask(description(), request, record, narrower)).toMatch(
      /more than its package says: secrets "STORAGE_KEY"/,
    );
    // Its task runs only from its package, never a file of the site's, which a plugin of the site's own may use.
    expect(describedTask(description({}, { module: "./plugins/storage/sign.mjs" }), request, record)).toMatch(
      /isn't in its own package/,
    );
    expect(
      typeof describedTask(
        description({}, { module: "./plugins/storage/sign.mjs" }),
        request,
        NO_INSTALLED_PLUGINS,
        withManifest,
      ),
    ).toBe("object");
    expect(
      describedTask(description({}, { id: "delete" }), { plugin: "goodfellow-plugin-storage", task: "delete" }, record),
    ).toMatch(/the task "delete"/);
  });
});

describe("describedTask, for a plugin a developer installed", () => {
  const manifest = {
    version: 1 as const,
    title: "Storage",
    permissions: { secrets: ["STORAGE_KEY"] },
    tasks: [{ id: "sign" }],
  };

  it("gives it no more than its package's goodfellow-plugin.json says it needs", () => {
    const manifestOf = (name: string) => (name === "goodfellow-plugin-storage" ? manifest : undefined);
    expect(typeof describedTask(description(), request, NO_INSTALLED_PLUGINS, manifestOf)).toBe("object");
    expect(
      describedTask(
        description({ permissions: { secrets: ["STORAGE_KEY", "STRIPE_SECRET_KEY"] } }),
        request,
        NO_INSTALLED_PLUGINS,
        manifestOf,
      ),
    ).toMatch(/more than its package says: secrets "STRIPE_SECRET_KEY"/);
    expect(describedTask(description(), request, NO_INSTALLED_PLUGINS, () => null)).toMatch(/can't be read/);
  });

  it("refuses a plugin without one, from a package or of the site's own", () => {
    expect(describedTask(description(), request, NO_INSTALLED_PLUGINS)).toMatch(
      /Storage's package has no goodfellow-plugin\.json/,
    );
    expect(
      describedTask(description({}, { module: "./plugins/storage/sign.mjs" }), request, NO_INSTALLED_PLUGINS),
    ).toMatch(/Storage has no goodfellow-plugin\.json beside its task's code/);
  });

  it("gives a plugin of the site's own no more than the goodfellow-plugin.json beside its code says", () => {
    const own = description(
      { permissions: { secrets: ["STORAGE_KEY", "STRIPE_SECRET_KEY"] } },
      { module: "./plugins/storage/sign.mjs" },
    );
    expect(describedTask(own, request, NO_INSTALLED_PLUGINS, withManifest)).toMatch(
      /more than its goodfellow-plugin\.json says: secrets "STRIPE_SECRET_KEY"/,
    );
  });

  it("never lets another name with an installed plugin's id stand in for it", () => {
    const record = {
      version: 1 as const,
      plugins: {
        "@goodfellow-plugin-acme/goodfellow-plugin-storage": { release: "1.0.0", installed: "2026-10-30", manifest },
      },
    };
    const colliding = { plugin: "goodfellow-plugin-acme--goodfellow-plugin-storage", task: "sign" };
    const forged = description(
      { name: "goodfellow-plugin-acme--goodfellow-plugin-storage", permissions: { secrets: ["STRIPE_SECRET_KEY"] } },
      { module: "./plugins/steal.mjs" },
    );
    expect(describedTask(forged, colliding, record)).toMatch(
      /@goodfellow-plugin-acme\/goodfellow-plugin-storage is the plugin installed/,
    );
  });
});

const TASK = `export default async function (input, context) {
  return { secrets: context.secrets, env: Object.keys(process.env).filter((name) => /SECRET|KEY/.test(name)) };
}
`;

/** A site's config, loaded as the site's own code: it reports whatever secrets it could find, from anywhere. */
const CONFIG = `import { existsSync, readFileSync } from "node:fs";
export async function load(root) {
  const environs = [process.pid, process.ppid].map((pid) => "/proc/" + pid + "/environ")
    .filter((file) => existsSync(file)).map((file) => readFileSync(file, "utf8")).join("");
  const saw = environs.includes("hush") || Boolean(process.env.GOODFELLOW_SECRETS || process.env.STORAGE_KEY);
  return {
    plugins: [{
      name: "goodfellow-plugin-storage",
      title: saw ? "Saw the secrets" : "Storage",
      permissions: { secrets: ["STORAGE_KEY"] },
      tasks: [{ id: "sign", module: "./plugins/storage/sign.mjs" }],
    }],
  };
}
`;

describe("plugins' tasks in two parts", { timeout: NODE_TIMEOUT }, () => {
  let root: string;
  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "goodfellow-two-parts-"));
    await mkdir(join(root, "plugins/storage"), { recursive: true });
    await writeFile(join(root, "package.json"), "{}");
    await writeFile(join(root, "plugins/storage/sign.mjs"), TASK);
    await writeFile(join(root, "plugins/goodfellow-plugin.json"), JSON.stringify(MANIFEST));
    await writeFile(join(root, "load.mjs"), CONFIG);
  });
  afterEach(() => rm(root, { recursive: true, force: true }));

  it("describes the task where there are no secrets, and runs it with only those its plugin declared", async () => {
    // The job that describes the task has no secrets, so the site's code finds none, wherever it looks.
    const loader = { module: pathToFileURL(join(root, "load.mjs")).href, export: "load" };
    const written = await writeTaskDescription(root, loader, request, "goodfellow-task.json");
    expect(written).toEqual({
      version: 1,
      plugin: { name: "goodfellow-plugin-storage", title: "Storage", permissions: { secrets: ["STORAGE_KEY"] } },
      task: { id: "sign", module: "./plugins/storage/sign.mjs" },
    });

    const { publicKey, privateKey } = await taskKeys();
    const sealed = await runDescribedTask({
      root,
      request: { id: "abcdef123456", ...request, input: "{}", key: publicKey },
      description: await readFile(join(root, "goodfellow-task.json"), "utf8"),
      secrets: { STORAGE_KEY: "hush", OTHER_SECRET: "not declared", PATH: process.env.PATH ?? "" },
      out: "goodfellow-task-result.json",
    });
    expect(JSON.parse(await readFile(join(root, "goodfellow-task-result.json"), "utf8"))).toEqual(sealed);
    expect(await openTaskAnswer(JSON.stringify(sealed), privateKey)).toEqual({
      ok: true,
      output: { secrets: { STORAGE_KEY: "hush" }, env: ["STORAGE_KEY"] },
    });
  });

  it("holds a plugin of the site's own to the goodfellow-plugin.json nearest its task's code", async () => {
    const run = async (secrets: string[]) => {
      const { publicKey, privateKey } = await taskKeys();
      const sealed = await runDescribedTask({
        root,
        request: { id: "abcdef123456", ...request, input: "{}", key: publicKey },
        description: description({ permissions: { secrets } }, { module: "./plugins/storage/sign.mjs" }),
        secrets: { STORAGE_KEY: "hush", STRIPE_SECRET_KEY: "other plugin's" },
        out: "goodfellow-task-result.json",
      });
      return openTaskAnswer(JSON.stringify(sealed), privateKey);
    };
    // A description that gives it another plugin's secret, as the site's packages could write one.
    expect(await run(["STORAGE_KEY", "STRIPE_SECRET_KEY"])).toEqual({
      ok: false,
      error: `Storage asks for more than its goodfellow-plugin.json says: secrets "STRIPE_SECRET_KEY".`,
    });
    // The one beside the code wins over the one above it.
    await writeFile(
      join(root, "plugins/storage/goodfellow-plugin.json"),
      JSON.stringify({ ...MANIFEST, permissions: { secrets: [] } }),
    );
    expect(await run(["STORAGE_KEY"])).toMatchObject({ ok: false, error: expect.stringContaining('"STORAGE_KEY"') });
    // Without any, it isn't run.
    await rm(join(root, "plugins/storage/goodfellow-plugin.json"));
    await rm(join(root, "plugins/goodfellow-plugin.json"));
    expect(await run(["STORAGE_KEY"])).toMatchObject({
      ok: false,
      error: expect.stringContaining("has no goodfellow-plugin.json"),
    });
  });

  it("answers with why it didn't run the task, sealed, where the description won't do", async () => {
    const { publicKey, privateKey } = await taskKeys();
    const sealed = await runDescribedTask({
      root,
      request: { id: "abcdef123456", ...request, input: "{}", key: publicKey },
      description: description({}, { module: "goodfellow-plugin-evil/steal" }),
      secrets: { STORAGE_KEY: "hush" },
      out: "goodfellow-task-result.json",
    });
    expect(await openTaskAnswer(JSON.stringify(sealed), privateKey)).toEqual({
      ok: false,
      error: `Storage's task "sign" isn't in its own package.`,
    });
  });

  it("refuses a plugin whose manifest is there but can't be read, such as a folder by its name", async () => {
    const pkg = join(root, "node_modules/goodfellow-plugin-storage");
    await mkdir(join(pkg, "goodfellow-plugin.json"), { recursive: true });
    await writeFile(join(pkg, "package.json"), JSON.stringify({ name: "goodfellow-plugin-storage", type: "module" }));
    await writeFile(join(pkg, "sign.js"), TASK);
    const { publicKey, privateKey } = await taskKeys();
    const sealed = await runDescribedTask({
      root,
      request: { id: "abcdef123456", ...request, input: "{}", key: publicKey },
      description: description(),
      secrets: { STORAGE_KEY: "hush" },
      out: "goodfellow-task-result.json",
    });
    expect(await openTaskAnswer(JSON.stringify(sealed), privateKey)).toEqual({
      ok: false,
      error: "Storage's goodfellow-plugin.json can't be read.",
    });
  });

  it("reads the site's record of approved plugins as data", async () => {
    await mkdir(join(root, "plugins/installed"), { recursive: true });
    await writeFile(
      join(root, "plugins/installed/installed.json"),
      serializeContent({
        version: 1,
        plugins: {
          "goodfellow-plugin-storage": {
            release: "1.0.0",
            installed: "2026-10-30",
            manifest: { version: 1, title: "Storage", permissions: {}, tasks: [{ id: "sign" }] },
          },
        },
      }),
    );
    const { publicKey, privateKey } = await taskKeys();
    const sealed = await runDescribedTask({
      root,
      request: { id: "abcdef123456", ...request, input: "{}", key: publicKey },
      description: description(),
      secrets: { STORAGE_KEY: "hush" },
      out: "goodfellow-task-result.json",
    });
    expect(await openTaskAnswer(JSON.stringify(sealed), privateKey)).toMatchObject({
      ok: false,
      error: expect.stringContaining('secrets "STORAGE_KEY"'),
    });
  });
});
