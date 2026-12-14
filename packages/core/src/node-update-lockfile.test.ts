import { execFileSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { UPDATE_LOCKFILE, updateLockfileScript } from "./github-workflows.js";
import { LOCKFILE_CHECK } from "./lockfile-check.js";
import { NPM_REGISTRY, VERSION_PACKAGE } from "./updates.js";

/** Tests that start git and Node processes, which can take seconds each while many tests run at once. */
const PROCESS_TIMEOUT = 180_000;

/** A lockfile entry for a package from npm's registry, at its own tarball. */
const fromNpm = (name: string, version: string) => ({
  version,
  resolved: `${NPM_REGISTRY}/${name}/-/${name.split("/").pop()}-${version}.tgz`,
  integrity: "sha512-unchecked",
});

const lockfile = (root: Record<string, unknown>, packages: Record<string, unknown>) =>
  `${JSON.stringify({ name: "site", lockfileVersion: 3, packages: { "": { name: "site", ...root }, ...packages } }, null, 2)}\n`;

const SITE = { name: "site", dependencies: { "@goodfellow-cms/core": "^0.9.0", react: "^19.3.0" } };
const UPDATED = { name: "site", dependencies: { "@goodfellow-cms/core": "^0.10.0", react: "^19.3.0" } };

/**
 * Stands in for npm on the PATH: records what it was run with and the lockfile it started from, and writes the
 * lockfile npm would, adding each package `package.json` names that the lockfile doesn't have, at the release its
 * range names. Setting `FAIL` makes it fail; it also changes `package.json`, as `npm install` can.
 */
const FAKE_NPM = `#!/usr/bin/env node
const fs = require("fs");
const lock = JSON.parse(fs.readFileSync("package-lock.json", "utf8"));
fs.writeFileSync(process.env.NPM_RECORD, JSON.stringify({ args: process.argv.slice(2), lock }));
fs.writeFileSync("package.json", "{}\\n");
if (process.env.FAIL) process.exit(1);
const site = JSON.parse(fs.readFileSync(process.env.SITE_PACKAGE, "utf8"));
lock.packages[""].dependencies = site.dependencies;
for (const [name, range] of Object.entries(site.dependencies)) {
  const version = range.replace(/^[~^]/, "");
  const at = "node_modules/" + name;
  if (!lock.packages[at] || !lock.packages[at].version.startsWith(version.split(".").slice(0, 2).join("."))) {
    lock.packages[at] = { version, resolved: "${NPM_REGISTRY}/" + name + "/-/" + name.split("/").pop() + "-" + version + ".tgz", integrity: "sha512-unchecked" };
  }
}
fs.writeFileSync("package-lock.json", JSON.stringify(lock, null, 2) + "\\n");
`;

describe.skipIf(process.platform === "win32")("the publish jobs' lockfile", { timeout: PROCESS_TIMEOUT }, () => {
  let dir: string;
  let bin: string;
  let base: string;
  /** What npm's registry says of Goodfellow's releases, which the script's `fetch` is given in place of npm's. */
  let packument: { status: number; body: unknown };
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], {
      cwd: dir,
      encoding: "utf8",
    }).trim();
  const write = (path: string, text: string) => writeFile(join(dir, path), text);
  const record = async () =>
    JSON.parse(await readFile(join(bin, "record.json"), "utf8")) as {
      args: string[];
      lock: { packages: Record<string, unknown> };
    };

  /** Commits what's written, as the update job would, and runs the script on everything since `base`. */
  const run = async (script = UPDATE_LOCKFILE, env: Record<string, string> = {}) => {
    git("add", "--all");
    git("commit", "--quiet", "--allow-empty", "--message", "Update");
    await rm(join(bin, "record.json"), { force: true });
    const fake = join(bin, "fetch.mjs");
    await writeFile(
      fake,
      `const answer = ${JSON.stringify(packument)};
globalThis.fetch = async (url) => url === ${JSON.stringify(`${NPM_REGISTRY}/${VERSION_PACKAGE}`)} ? new Response(JSON.stringify(answer.body), { status: answer.status }) : new Response("", { status: 404 });`,
    );
    try {
      const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_config_/i.test(k)));
      const output = execFileSync(process.execPath, ["--import", `file://${fake}`, "-e", script], {
        cwd: dir,
        env: {
          ...cleanEnv,
          npm_config_userconfig: join(dir, ".no-user-npmrc"),
          npm_config_globalconfig: join(dir, ".no-global-npmrc"),
          BASE: base,
          PATH: `${bin}${delimiter}${process.env.PATH}`,
          NPM_RECORD: join(bin, "record.json"),
          SITE_PACKAGE: join(bin, "package.json"),
          ...env,
        },
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      return { passed: true, output };
    } catch (error) {
      return { passed: false, output: String((error as { stdout?: string }).stdout) };
    }
  };
  /** Writes `package.json` as the update left it, and where the fake npm reads it, since it overwrites the site's. */
  const writePackage = async (site: unknown) => {
    const text = `${JSON.stringify(site, null, 2)}\n`;
    await write("package.json", text);
    await writeFile(join(bin, "package.json"), text);
  };
  const headLock = () => JSON.parse(git("show", "HEAD:package-lock.json")) as { packages: Record<string, unknown> };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "goodfellow-update-lockfile-"));
    bin = await mkdtemp(join(tmpdir(), "goodfellow-update-lockfile-bin-"));
    await writeFile(join(bin, "npm"), FAKE_NPM);
    await chmod(join(bin, "npm"), 0o755);
    packument = { status: 200, body: { time: { "0.10.0": "2026-11-01T00:00:00.000Z" } } };
    git("init", "--quiet");
    await writePackage(SITE);
    await write(
      "package-lock.json",
      lockfile(SITE, {
        "node_modules/@goodfellow-cms/core": fromNpm("@goodfellow-cms/core", "0.9.0"),
        "node_modules/react": fromNpm("react", "19.3.0"),
        "node_modules/glob": fromNpm("glob", "10.4.5"),
      }),
    );
    await mkdir(join(dir, "src"));
    await write("src/site.tsx", "export {};\n");
    git("add", "--all");
    git("commit", "--quiet", "--message", "Site");
    base = git("rev-parse", "HEAD");
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(bin, { recursive: true, force: true });
  });

  it("does nothing where the update leaves the lockfile as it was", async () => {
    await write("src/site.tsx", "export const changed = true;\n");
    const result = await run();
    expect(result.passed, result.output).toBe(true);
    await expect(readFile(join(bin, "record.json"))).rejects.toThrow();
    expect(git("rev-list", "--count", `${base}..HEAD`)).toBe("1");
  });

  it("writes it again from the one before, leaving out any package the update's lockfile added", async () => {
    await writePackage(UPDATED);
    // The update's job ran the site's code, which could add a package whose install script runs at the next
    // `npm ci`, from npm's registry at its own tarball, which UPDATE_CHECK alone lets through.
    await write(
      "package-lock.json",
      lockfile(UPDATED, {
        "node_modules/@goodfellow-cms/core": fromNpm("@goodfellow-cms/core", "0.10.0"),
        "node_modules/react": fromNpm("react", "19.3.0"),
        "node_modules/glob": fromNpm("glob", "10.4.5"),
        "node_modules/left-pad-evil": { ...fromNpm("left-pad-evil", "1.0.0"), hasInstallScript: true },
      }),
    );
    const result = await run();
    expect(result.passed, result.output).toBe(true);
    const { args, lock } = await record();
    // npm started from the lockfile before the update, not the update's.
    expect(lock.packages["node_modules/@goodfellow-cms/core"]).toEqual(fromNpm("@goodfellow-cms/core", "0.9.0"));
    expect(lock.packages).not.toHaveProperty(["node_modules/left-pad-evil"]);
    expect(args.slice(0, 5)).toEqual(["install", "--package-lock-only", "--ignore-scripts", "--no-audit", "--no-fund"]);
    // A cache of its own, which no other job could have written.
    expect(args[5]).toBe("--cache");
    expect(args[6]).toContain("goodfellow-npm-");
    // As the update does: only what npm had a day after the release came out.
    expect(args[7]).toBe("--before=2026-11-02T00:00:00.000Z");
    expect(args[8]).toBe(`--registry=${NPM_REGISTRY}/`);
    // What's published is what npm wrote, in a commit of its own, with package.json as the update left it.
    const written = headLock();
    expect(written.packages["node_modules/@goodfellow-cms/core"]).toEqual(fromNpm("@goodfellow-cms/core", "0.10.0"));
    expect(written.packages).not.toHaveProperty(["node_modules/left-pad-evil"]);
    expect(JSON.parse(git("show", "HEAD:package.json"))).toEqual(UPDATED);
    expect(git("status", "--porcelain")).toBe("");
    expect(git("log", "-1", "--format=%s")).toBe("Write package-lock.json where the update is published");
  });

  it("leaves out the entries the update's lockfile left out, for npm to write again", async () => {
    await writePackage(UPDATED);
    await write(
      "package-lock.json",
      lockfile(UPDATED, {
        "node_modules/@goodfellow-cms/core": fromNpm("@goodfellow-cms/core", "0.10.0"),
        "node_modules/react": fromNpm("react", "19.3.0"),
      }),
    );
    const result = await run();
    expect(result.passed, result.output).toBe(true);
    const { lock } = await record();
    expect(Object.keys(lock.packages)).toEqual(["", "node_modules/@goodfellow-cms/core", "node_modules/react"]);
  });

  it("takes nothing newer than now, and publishes nothing where npm doesn't say when the release came out", async () => {
    await writePackage(UPDATED);
    await write("package-lock.json", lockfile(UPDATED, {}));
    packument = { status: 200, body: { time: { "0.10.0": new Date(Date.now() + 86_400_000).toISOString() } } };
    expect((await run()).passed).toBe(true);
    const at = (await record()).args.find((arg) => arg.startsWith("--before="));
    expect(Date.parse(at?.slice("--before=".length) ?? "")).toBeLessThanOrEqual(Date.now());

    git("reset", "--quiet", "--hard", base);
    await writePackage(UPDATED);
    await write("package-lock.json", lockfile(UPDATED, {}));
    packument = { status: 200, body: { time: {} } };
    const unsaid = await run();
    expect(unsaid.passed).toBe(false);
    expect(unsaid.output).toContain("npm did not say when Goodfellow 0.10.0 came out");
    await expect(readFile(join(bin, "record.json"))).rejects.toThrow();
  });

  it("takes releases a few days old where no Goodfellow release changed", async () => {
    await write("package-lock.json", lockfile(SITE, { "node_modules/react": fromNpm("react", "19.3.0") }));
    expect((await run()).passed).toBe(true);
    const at = (await record()).args.find((arg) => arg.startsWith("--before="));
    expect(Date.now() - Date.parse(at?.slice("--before=".length) ?? "")).toBeGreaterThan(2 * 86_400_000);
  });

  it("publishes nothing where npm's registry can't say, or npm can't write it", async () => {
    await writePackage(UPDATED);
    await write("package-lock.json", lockfile(UPDATED, {}));
    packument = { status: 500, body: {} };
    const unanswered = await run();
    expect(unanswered.passed).toBe(false);
    expect(unanswered.output).toContain("package-lock.json was not published");

    packument = { status: 200, body: { time: { "0.10.0": "2026-11-01T00:00:00.000Z" } } };
    const failed = await run(UPDATE_LOCKFILE, { FAIL: "1" });
    expect(failed.passed).toBe(false);
    expect(failed.output).toContain("npm could not write it");
    // package.json is put back as the update left it, though npm changed it.
    expect(JSON.parse(await readFile(join(dir, "package.json"), "utf8"))).toEqual(UPDATED);
  });

  it("refuses a lockfile where the one before didn't have every package package.json named", async () => {
    // A plugin installed from the admin panel, whose lockfile hasn't been written yet.
    git("reset", "--quiet", "--hard", base);
    const plugin = { ...SITE, dependencies: { ...SITE.dependencies, "goodfellow-plugin-x": "1.0.0" } };
    await writePackage(plugin);
    git("commit", "--quiet", "--all", "--message", "Install a plugin");
    base = git("rev-parse", "HEAD");
    await write(
      "package-lock.json",
      lockfile(
        { dependencies: plugin.dependencies },
        {
          "node_modules/goodfellow-plugin-x": { ...fromNpm("goodfellow-plugin-x", "1.0.0"), hasInstallScript: true },
        },
      ),
    );
    const result = await run();
    expect(result.passed).toBe(false);
    expect(result.output).toContain("the update waits until it is written");
    await expect(readFile(join(bin, "record.json"))).rejects.toThrow();

    // Nor where its root named the package but it had no entry of its own, which npm would add unchecked.
    git("reset", "--quiet", "--hard", base);
    await write("package-lock.json", lockfile({ dependencies: plugin.dependencies }, {}));
    git("commit", "--quiet", "--all", "--message", "Name the plugin in the lockfile's root alone");
    const named = git("rev-parse", "HEAD");
    const previous = base;
    base = named;
    await write(
      "package-lock.json",
      lockfile(
        { dependencies: plugin.dependencies },
        {
          "node_modules/goodfellow-plugin-x": { ...fromNpm("goodfellow-plugin-x", "1.0.0"), hasInstallScript: true },
        },
      ),
    );
    const unlisted = await run();
    expect(unlisted.passed).toBe(false);
    expect(unlisted.output).toContain("the update waits until it is written");
    await expect(readFile(join(bin, "record.json"))).rejects.toThrow();
    // The lockfile check finds such a lockfile out of date too, so the lockfile job or step writes it again and
    // the update can go ahead after it, rather than waiting for good.
    git("reset", "--quiet", "--hard", named);
    expect(() => execFileSync(process.execPath, ["-e", LOCKFILE_CHECK], { cwd: dir, stdio: "ignore" })).toThrow();
    // Where the job wrote the lockfile first, it did so because that check failed, and ran nothing after, so
    // what it wrote is kept, as long as package.json is as it was.
    await write(
      "package-lock.json",
      lockfile(
        { dependencies: plugin.dependencies },
        { "node_modules/goodfellow-plugin-x": fromNpm("goodfellow-plugin-x", "1.0.0") },
      ),
    );
    const unlistedFirst = await run(updateLockfileScript({ writtenFirst: true }));
    expect(unlistedFirst.passed, unlistedFirst.output).toBe(true);
    await expect(readFile(join(bin, "record.json"))).rejects.toThrow();
    // Never with an update, which ran the site's code.
    git("reset", "--quiet", "--hard", named);
    await writePackage({ ...plugin, dependencies: { ...plugin.dependencies, "@goodfellow-cms/core": "^0.10.0" } });
    await write(
      "package-lock.json",
      lockfile(
        { dependencies: plugin.dependencies },
        { "node_modules/goodfellow-plugin-x": fromNpm("goodfellow-plugin-x", "1.0.0") },
      ),
    );
    const unlistedUpdate = await run(updateLockfileScript({ writtenFirst: true }));
    expect(unlistedUpdate.passed).toBe(false);
    expect(unlistedUpdate.output).toContain("package-lock.json was not published");
    base = previous;

    // Where the job that made the commits wrote the lockfile before running any of the site's code, it's kept.
    git("reset", "--quiet", "--hard", base);
    await write("package-lock.json", lockfile({ dependencies: plugin.dependencies }, {}));
    const written = await run(updateLockfileScript({ writtenFirst: true }));
    expect(written.passed, written.output).toBe(true);
    await expect(readFile(join(bin, "record.json"))).rejects.toThrow();

    // Never with an update, which ran the site's code.
    git("reset", "--quiet", "--hard", base);
    await writePackage({ ...plugin, dependencies: { ...plugin.dependencies, "@goodfellow-cms/core": "^0.10.0" } });
    await write("package-lock.json", lockfile({ dependencies: plugin.dependencies }, {}));
    const updated = await run(updateLockfileScript({ writtenFirst: true }));
    expect(updated.passed).toBe(false);
    expect(updated.output).toContain("package-lock.json was not published");
  });

  it("needs no entry for an optional peer npm doesn't install", async () => {
    const peers = {
      peerDependencies: { "goodfellow-peer": "*" },
      peerDependenciesMeta: { "goodfellow-peer": { optional: true } },
    };
    git("reset", "--quiet", "--hard", base);
    await writePackage({ ...SITE, ...peers });
    await write(
      "package-lock.json",
      lockfile(
        { dependencies: SITE.dependencies, ...peers },
        {
          "node_modules/@goodfellow-cms/core": fromNpm("@goodfellow-cms/core", "0.9.0"),
          "node_modules/react": fromNpm("react", "19.3.0"),
        },
      ),
    );
    git("commit", "--quiet", "--all", "--message", "Name an optional peer");
    base = git("rev-parse", "HEAD");
    await writePackage({ ...UPDATED, ...peers });
    await write("package-lock.json", lockfile({ dependencies: UPDATED.dependencies, ...peers }, {}));
    for (const script of [UPDATE_LOCKFILE, updateLockfileScript({ writtenFirst: true })]) {
      const result = await run(script);
      expect(result.passed, result.output).toBe(true);
      expect((await record()).args).toContain("--package-lock-only");
    }

    // A peer that isn't optional still needs one.
    await writePackage({ ...UPDATED, peerDependencies: peers.peerDependencies });
    git("add", "--all");
    git("commit", "--quiet", "--message", "Make the peer required");
    base = git("rev-parse", "HEAD");
    await writePackage({ ...UPDATED, peerDependencies: peers.peerDependencies, version: "1.0.1" });
    await write("package-lock.json", lockfile({ dependencies: UPDATED.dependencies, ...peers }, {}));
    const required = await run();
    expect(required.passed).toBe(false);
    expect(required.output).toContain("the update waits until it is written");

    // Unless .npmrc sets legacy-peer-deps (plain, quoted, or inline-commented), when npm installs no peer.
    for (const [npmrc, allowed] of [
      ["legacy-peer-deps=true\n", true],
      ['legacy-peer-deps="true"\n', true],
      ["legacy-peer-deps='true'\n", true],
      ["legacy-peer-deps=true # comment\n", true],
      ['legacy-peer-deps="false"\n', false],
      ["legacy-peer-deps=true\nlegacy-peer-deps=false\n", false],
    ] as const) {
      git("reset", "--quiet", "--hard", base);
      await write(".npmrc", npmrc);
      git("add", "--all");
      git("commit", "--quiet", "--message", "Configure legacy-peer-deps");
      const commitBase = git("rev-parse", "HEAD");
      await writePackage({ ...UPDATED, peerDependencies: peers.peerDependencies, version: "1.0.1" });
      await write("package-lock.json", lockfile({ dependencies: UPDATED.dependencies, ...peers }, {}));
      const legacy = await run(UPDATE_LOCKFILE, { BASE: commitBase });
      expect(legacy.passed, `${npmrc}: ${legacy.output}`).toBe(allowed);
    }

    // Env and user config follow npm precedence: env > project > user.
    const userConfig = join(dir, ".user-npmrc");
    await writeFile(userConfig, "legacy-peer-deps=true\n");
    for (const [extraEnv, allowed] of [
      [{ npm_config_userconfig: userConfig }, true],
      [{ npm_config_userconfig: userConfig, npm_config_legacy_peer_deps: "false" }, false],
      [{ npm_config_legacy_peer_deps: "true" }, true],
    ] as [Record<string, string>, boolean][]) {
      git("reset", "--quiet", "--hard", base);
      await writePackage({ ...UPDATED, peerDependencies: peers.peerDependencies, version: "1.0.1" });
      await write("package-lock.json", lockfile({ dependencies: UPDATED.dependencies, ...peers }, {}));
      const result = await run(UPDATE_LOCKFILE, { BASE: base, ...extraEnv });
      expect(result.passed, `${JSON.stringify(extraEnv)}: ${result.output}`).toBe(allowed);
    }
  });

  it("writes an update's lockfile again in jobs whose lockfile is written first too", async () => {
    await writePackage(UPDATED);
    await write("package-lock.json", lockfile(UPDATED, { "node_modules/evil": fromNpm("evil", "1.0.0") }));
    const result = await run(updateLockfileScript({ writtenFirst: true }));
    expect(result.passed, result.output).toBe(true);
    expect(headLock().packages).not.toHaveProperty(["node_modules/evil"]);
  });
});
