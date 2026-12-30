import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { ContentError } from "./content/errors.js";
import { UPDATE_CHECK } from "./github-workflows.js";
import {
  availableUpdates,
  chooseUpdate,
  DEFAULT_UPDATE_SETTINGS,
  EARLIER_SITE_NEXT,
  EARLIER_SITE_OVERRIDES,
  findUpdateResult,
  formatUpdateResult,
  isUpdateTarget,
  PUCK_CLI,
  parseUpdateSettings,
  planNextjs,
  releaseVersions,
  SITE_NEXT,
  SITE_OVERRIDES,
  setupLines,
  setupRefusesNextjs,
  setupSection,
  siteVersion,
  updateSettingsFile,
  withNextjs,
  withSiteOverrides,
} from "./updates.js";

const versions = ["0.3.0", "0.4.0", "0.4.1", "0.4.2-beta.1", "0.4.3", "0.5.0", "0.5.1", "1.0.0-rc.1"];

describe("what the update job can be asked to install", () => {
  it("is a release's kind or name, never anything a host could read variables into", () => {
    for (const target of ["fixes", "automatic", "latest", "0.16.0", "1.0.0-rc.1"])
      expect(isUpdateTarget(target)).toBe(true);
    // biome-ignore lint/suspicious/noTemplateCurlyInString: GitLab's syntax for a variable, as a host would read it.
    for (const target of ["$GOODFELLOW_DEPLOY_KEY", "${CI_JOB_TOKEN}", "0.16", "^0.16.0", "0.16.0 ", "", 16]) {
      expect(isUpdateTarget(target), String(target)).toBe(false);
    }
  });
});

describe("choosing an update", () => {
  it("finds the newest fixes for the site's release, and the newest release", () => {
    expect(availableUpdates("0.4.1", versions)).toEqual({ fixes: "0.4.3", newer: "0.5.1" });
    expect(availableUpdates("0.5.1", versions)).toEqual({});
    expect(availableUpdates("^0.4.3", versions)).toEqual({ newer: "0.5.1" });
  });

  it("chooses fixes, the newest, or a release itself, which may be older, but never a pre-release", () => {
    expect(chooseUpdate("0.4.1", versions, "fixes")).toBe("0.4.3");
    expect(chooseUpdate("0.4.3", versions, "fixes")).toBeUndefined();
    expect(chooseUpdate("0.4.1", versions, "latest")).toBe("0.5.1");
    expect(chooseUpdate("0.4.1", versions, "0.5.0")).toBe("0.5.0");
    expect(chooseUpdate("0.4.1", versions, "0.3.0")).toBe("0.3.0");
    expect(chooseUpdate("0.4.1", versions, "0.4.1")).toBeUndefined();
    expect(chooseUpdate("0.4.1", versions, "1.0.0-rc.1")).toBeUndefined();
    expect(chooseUpdate("0.4.1", versions, "9.9.9")).toBeUndefined();
  });

  it("leaves out skipped releases, unless one is asked for", () => {
    expect(availableUpdates("0.4.1", versions, ["0.4.3", "0.5.1"])).toEqual({ newer: "0.5.0" });
    expect(chooseUpdate("0.4.1", versions, "fixes", ["0.4.3"])).toBeUndefined();
    expect(chooseUpdate("0.4.0", versions, "fixes", ["0.4.3"])).toBe("0.4.1");
    expect(chooseUpdate("0.4.1", versions, "latest", ["0.5.1"])).toBe("0.5.0");
    expect(chooseUpdate("0.4.1", versions, "0.4.3", ["0.4.3"])).toBe("0.4.3");
  });

  it("reads releases from npm's metadata, oldest first", () => {
    expect(releaseVersions({ versions: { "0.10.0": {}, "0.9.1": {}, "0.9.0-rc.1": {} } })).toEqual(["0.9.1", "0.10.0"]);
    expect(releaseVersions(null)).toEqual([]);
  });

  it("reads the site's version from its package.json", () => {
    expect(siteVersion(JSON.stringify({ dependencies: { "@goodfellow-cms/react": "0.4.1" } }))).toBe("0.4.1");
    expect(siteVersion(JSON.stringify({ dependencies: { "@goodfellow-cms/react": "workspace:*" } }))).toBeUndefined();
    expect(siteVersion("not json")).toBeUndefined();
  });
});

describe("sites' overrides", () => {
  it("adds the overrides sites need, keeping the site's own", () => {
    expect(withSiteOverrides(undefined)).toEqual({
      overrides: SITE_OVERRIDES,
      added: [
        ["@puckeditor/core", "happy-dom"],
        ["@puckeditor/core", "@puckeditor/cli"],
        ["cacache", "glob"],
        ["cacache", "minimatch"],
        ["@tufjs/models", "minimatch"],
        ["happy-dom", "ws"],
        ["miniflare", "ws"],
        ["@cloudflare/vite-plugin", "ws"],
        ["satori", "fflate"],
        ["sharp", "semver"],
        ["htmlparser2", "domutils"],
      ],
    });
    const own = {
      react: "19.3.0",
      "@puckeditor/core": { "happy-dom": "^22.0.0", "@puckeditor/cli": "0.25.0", tslib: "2.8.0" },
      cacache: { glob: "^16.0.0", minimatch: "^12.0.0" },
      "@tufjs/models": { minimatch: "^12.0.0" },
      "happy-dom": { ws: "^9.0.0" },
      miniflare: { ws: "^9.0.0" },
      "@cloudflare/vite-plugin": { ws: "^9.0.0" },
      satori: { fflate: "^0.8.0" },
      sharp: { semver: "^8.0.0" },
      htmlparser2: { domutils: "^5.0.0" },
    };
    expect(withSiteOverrides(own)).toEqual({ overrides: own, added: [] });
    // A site that overrides Puck itself chose its own.
    expect(withSiteOverrides({ "@puckeditor/core": "0.24.1" })).toEqual({
      overrides: {
        "@puckeditor/core": "0.24.1",
        cacache: { glob: "^15.0.5", minimatch: "^11.0.25" },
        "@tufjs/models": { minimatch: "^11.0.25" },
        "happy-dom": { ws: "^8.23.2" },
        miniflare: { ws: "^8.23.2" },
        "@cloudflare/vite-plugin": { ws: "^8.23.2" },
        satori: { fflate: "^0.7.5" },
        sharp: { semver: "^7.8.6" },
        htmlparser2: { domutils: "^4.1.0" },
      },
      added: [
        ["cacache", "glob"],
        ["cacache", "minimatch"],
        ["@tufjs/models", "minimatch"],
        ["happy-dom", "ws"],
        ["miniflare", "ws"],
        ["@cloudflare/vite-plugin", "ws"],
        ["satori", "fflate"],
        ["sharp", "semver"],
        ["htmlparser2", "domutils"],
      ],
    });
    expect(withSiteOverrides({ react: "19.3.0" }).overrides).toEqual({ react: "19.3.0", ...SITE_OVERRIDES });
  });

  it("moves a pin an earlier release wrote to today's, and leaves the site's own", () => {
    const earlier = { "@puckeditor/core": { "@puckeditor/cli": ["0.24.0-canary.1", "0.24.0-canary.2"] } };
    const site = { "@puckeditor/core": { "happy-dom": "^21.0.4", "@puckeditor/cli": "0.24.0-canary.2" } };
    expect(withSiteOverrides(site, earlier)).toEqual({
      overrides: SITE_OVERRIDES,
      added: [
        ["@puckeditor/core", "@puckeditor/cli"],
        ["cacache", "glob"],
        ["cacache", "minimatch"],
        ["@tufjs/models", "minimatch"],
        ["happy-dom", "ws"],
        ["miniflare", "ws"],
        ["@cloudflare/vite-plugin", "ws"],
        ["satori", "fflate"],
        ["sharp", "semver"],
        ["htmlparser2", "domutils"],
      ],
    });
    const own = { "@puckeditor/core": { "happy-dom": "^21.0.4", "@puckeditor/cli": "0.30.0" } };
    expect(withSiteOverrides(own, earlier).overrides["@puckeditor/core"]).toEqual(own["@puckeditor/core"]);
  });

  it("moves the lowest releases earlier releases gave to today's, which fix newer advisories", () => {
    const site = { cacache: { glob: "^14.0.2" }, "@tufjs/models": { minimatch: "^11.0.1" } };
    const { overrides, added } = withSiteOverrides(site);
    expect(overrides).toMatchObject({ cacache: { glob: "^15.0.5" }, "@tufjs/models": { minimatch: "^11.0.25" } });
    expect(added).toEqual(
      expect.arrayContaining([
        ["cacache", "glob"],
        ["cacache", "minimatch"],
        ["@tufjs/models", "minimatch"],
      ]),
    );
    // The release before today's, too.
    const latest = withSiteOverrides({
      cacache: { glob: "^14.0.6" },
      "@tufjs/models": { minimatch: "^11.0.8" },
      "happy-dom": { ws: "^8.23.0" },
      miniflare: { ws: "^8.23.0" },
      "@cloudflare/vite-plugin": { ws: "^8.23.0" },
    });
    expect(latest.overrides).toEqual(SITE_OVERRIDES);
  });

  it("keeps a list of earlier values beside every override, without today's", () => {
    for (const [name, children] of Object.entries(SITE_OVERRIDES)) {
      for (const [child, value] of Object.entries(children)) {
        expect(EARLIER_SITE_OVERRIDES[name]?.[child], `${name} > ${child}`).toBeDefined();
        expect(EARLIER_SITE_OVERRIDES[name]?.[child], `${name} > ${child}`).not.toContain(value);
      }
    }
    // And for no override sites no longer get, which would go on replacing a site's own.
    for (const [name, children] of Object.entries(EARLIER_SITE_OVERRIDES)) {
      for (const child of Object.keys(children)) {
        expect(SITE_OVERRIDES[name]?.[child], `${name} > ${child}`).toBeDefined();
      }
    }
  });

  it("pins Puck's command line to the release the workspace has, never its moving `latest`", async () => {
    const workspace = await readFile(join(import.meta.dirname, "../../../pnpm-workspace.yaml"), "utf8");
    expect(workspace).toContain(`"@puckeditor/core>@puckeditor/cli": "${PUCK_CLI}"`);
    expect(SITE_OVERRIDES["@puckeditor/core"]?.["@puckeditor/cli"]).toBe(PUCK_CLI);
    expect(PUCK_CLI).toMatch(/^\d+\.\d+\.\d+(-[\w.]+)?$/);
  });

  // The repository's own npm installs, which pnpm's overrides don't reach: the wrangler the docs are uploaded with,
  // and the sign-in service's Deploy to Cloudflare copy, which create-goodfellow carries.
  for (const folder of [".github/wrangler", "packages/worker/deploy"]) {
    it(`are taken by ${folder}'s npm install too, for the packages it installs`, async () => {
      const read = async (file: string) =>
        JSON.parse(await readFile(join(import.meta.dirname, "../../..", folder, file), "utf8"));
      const pkg = (await read("package.json")) as { overrides?: Record<string, Record<string, string>> };
      type Entry = {
        version?: string;
        dependencies?: Record<string, string>;
        optionalDependencies?: Record<string, string>;
      };
      const { packages } = (await read("package-lock.json")) as { packages: Record<string, Entry> };
      const isPackage = (path: string, name: string) =>
        path === `node_modules/${name}` || path.endsWith(`/node_modules/${name}`);
      // The copy of `child` that the package at `from` loads, found as Node.js does: its own nested copy first, then
      // each enclosing package's, then the hoisted one.
      const resolve = (from: string, child: string): string | undefined => {
        for (let dir = from; ; ) {
          const candidate = dir ? `${dir}/node_modules/${child}` : `node_modules/${child}`;
          if (candidate in packages) return candidate;
          if (!dir) return undefined;
          const parent = dir.lastIndexOf("/node_modules/");
          dir = parent < 0 ? "" : dir.slice(0, parent);
        }
      };
      let checked = 0;
      for (const [name, children] of Object.entries(SITE_OVERRIDES)) {
        const parents = Object.keys(packages).filter((path) => isPackage(path, name));
        if (parents.length === 0) continue;
        for (const [child, value] of Object.entries(children)) {
          expect(pkg.overrides?.[name]?.[child], `${name} > ${child}`).toBe(value);
          for (const parent of parents) {
            const entry = packages[parent];
            if (!entry?.dependencies?.[child] && !entry?.optionalDependencies?.[child]) continue;
            const path = resolve(parent, child);
            expect(path, `${parent} > ${child}`).toBeDefined();
            const version = packages[path ?? ""]?.version ?? "";
            if (/^\d+\.\d+\.\d+(-[\w.]+)?$/.test(value)) {
              expect(version, path).toBe(value);
            } else {
              // What the override allows: its major, from its lowest release on. Only an exact release or `^x.y.z`
              // (x at least 1) is read, so a range written another way fails here rather than comparing as NaN.
              const range = /^\^([1-9]\d*)\.(\d+)\.(\d+)$/.exec(value);
              expect(
                range,
                `${name} > ${child}: this test reads only x.y.z or ^x.y.z overrides, not ${value}`,
              ).not.toBeNull();
              const found = /^(\d+)\.(\d+)\.(\d+)/.exec(version);
              expect(found, `${path}'s version`).not.toBeNull();
              const [major, minor, patch] = (range ?? []).slice(1).map(Number) as [number, number, number];
              const [hasMajor, hasMinor, hasPatch] = (found ?? []).slice(1).map(Number) as [number, number, number];
              expect(hasMajor, path).toBe(major);
              expect(hasMinor * 1e6 + hasPatch, path).toBeGreaterThanOrEqual(minor * 1e6 + patch);
            }
            checked++;
          }
        }
      }
      // Wrangler brings miniflare, whose ws needs GHSA-37g9-w4hg-h9qr's fix.
      expect(checked).toBeGreaterThan(0);
    });
  }
});

describe("sites' Next.js", () => {
  it("is the release the Next.js starter installs, and was never an earlier one", async () => {
    const starter = JSON.parse(
      await readFile(join(import.meta.dirname, "../../../templates/next/package.json"), "utf8"),
    );
    expect(starter.dependencies.next).toBe(SITE_NEXT);
    expect(EARLIER_SITE_NEXT).not.toContain(SITE_NEXT);
  });

  it("moves a release Goodfellow wrote, with Next.js's packages on the same release", () => {
    const site = {
      dependencies: { next: "16.4.5", "@next/mdx": "16.4.5", "@next/third-parties": "^16.4.0", react: "19.3.0" },
      devDependencies: { "eslint-config-next": "16.4.5" },
    };
    const plan = planNextjs(site, "16.5.2");
    expect(plan).toEqual({
      state: "move",
      from: "16.4.5",
      to: "16.5.2",
      packages: ["next", "@next/mdx", "eslint-config-next"],
    });
    expect(plan.state === "move" && withNextjs(site, plan)).toEqual({
      dependencies: { next: "16.5.2", "@next/mdx": "16.5.2", "@next/third-parties": "^16.4.0", react: "19.3.0" },
      devDependencies: { "eslint-config-next": "16.5.2" },
    });
  });

  it("leaves a release or range the site chose itself", () => {
    expect(planNextjs({ dependencies: { next: "16.5.0" } }, "16.5.2")).toEqual({
      state: "own",
      from: "16.5.0",
      to: "16.5.2",
    });
    expect(planNextjs({ devDependencies: { next: "^16.4.5" } }, "16.5.2")).toMatchObject({ state: "own" });
  });

  it("moves nothing on a site without Next.js, already on the release, or to an older release or a range", () => {
    expect(planNextjs({ dependencies: { react: "19.3.0" } }, "16.5.2")).toEqual({ state: "none" });
    expect(planNextjs({ dependencies: { next: SITE_NEXT } }, SITE_NEXT)).toEqual({ state: "none" });
    expect(planNextjs({ dependencies: { next: SITE_NEXT } }, "16.5.1")).toEqual({ state: "none" });
    expect(planNextjs({ dependencies: { next: "16.5.1" } }, "^16.5.2")).toEqual({ state: "none" });
  });

  it("tells setup files whose update check refuses Next.js from those whose check allows it", () => {
    const old = UPDATE_CHECK.replace(/ const nextjs = [^;]*;/, "").replace(" || nextjs(name)", "");
    expect(old).not.toBe(UPDATE_CHECK);
    expect(setupRefusesNextjs([undefined, `      - run: node -e '${old}'\n`])).toBe(true);
    expect(setupRefusesNextjs([`      - run: node -e '${UPDATE_CHECK}'\n`, "build:\n"])).toBe(false);
    // A file with no update check, such as a host's own, and a comment, which runs nothing, don't count.
    expect(setupRefusesNextjs(["build:\n  script: npm run build\n"])).toBe(false);
    expect(setupRefusesNextjs([`# node -e '${old}'\n      - run: node -e '${UPDATE_CHECK}'\n`])).toBe(false);
    expect(setupRefusesNextjs([`      - run: node -e '${old}' # nextjs(name)\n`])).toBe(true);
  });
});

describe("update settings", () => {
  it("default to installing fixes and skipping nothing", () => {
    expect(parseUpdateSettings(undefined)).toEqual(DEFAULT_UPDATE_SETTINGS);
    expect(parseUpdateSettings('{ "version": 1 }')).toEqual(DEFAULT_UPDATE_SETTINGS);
  });

  it("are written in canonical form, with skipped releases oldest first", () => {
    const text = updateSettingsFile({ automatic: false, skip: ["0.10.0", "0.4.3", "0.4.3"] });
    expect(text).toBe('{\n  "version": 1,\n  "automatic": false,\n  "skip": [\n    "0.4.3",\n    "0.10.0"\n  ]\n}\n');
    expect(parseUpdateSettings(text)).toEqual({ version: 1, automatic: false, skip: ["0.4.3", "0.10.0"] });
  });

  it("say what's wrong with a file that can't be used", () => {
    expect(() => parseUpdateSettings('{ "version": 1, "automatic": "no" }')).toThrow(ContentError);
    expect(() => parseUpdateSettings("not json")).toThrow(/content\/updates\.json/);
  });
});

describe("update results", () => {
  it("are found in a log", () => {
    const result = { state: "updated" as const, from: "0.4.1", to: "0.4.3", kept: [] };
    expect(findUpdateResult(`Installing…\n${formatUpdateResult(result)}\nDone`)).toEqual(result);
    expect(findUpdateResult("goodfellow-update {}")).toBeUndefined();
  });
});

describe("setupSection", () => {
  const workflow = [
    "jobs:",
    "    update:",
    "        steps:",
    "            - run: npx goodfellow update --commit",
    "    publish-update:",
    "        steps:",
    "            # - run: git push",
    "            - run: echo done",
    "    build:",
    "        steps: []",
    "",
  ].join("\n");

  it("gives one section, at whatever indent, without comment lines", () => {
    expect(setupSection(workflow, "publish-update")).toBe(
      "    publish-update:\n        steps:\n            - run: echo done",
    );
    expect(setupSection(workflow, "update")).toContain("update --commit");
    expect(setupSection(workflow, "update")).not.toContain("publish-update");
    expect(setupSection(workflow, "deploy")).toBe("");
  });

  it("reads a long run of tabs and hashes quickly", () => {
    const started = Date.now();
    expect(setupLines(`x${"\t#".repeat(100_000)}`)).toEqual(["x"]);
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("keeps a # in quotes, and an apostrophe within a word opens none", () => {
    expect(setupLines(`      - run: 'echo "Publishing #1"; git push origin HEAD:main'`)).toEqual([
      `      - run: 'echo "Publishing #1"; git push origin HEAD:main'`,
    ]);
    expect(setupLines(`      - run: echo "a \\" #1" # gone`)).toEqual([`      - run: echo "a \\" #1"`]);
    expect(setupLines("      - run: echo don't # git push")).toEqual(["      - run: echo don't"]);
  });

  it("finds quoted and anchored keys", () => {
    const pipeline = ['  "update": &update', "    - step: a", "  'publish-update': !job", "    steps: b"].join("\n");
    expect(setupSection(pipeline, "update")).toBe('  "update": &update\n    - step: a');
    expect(setupSection(pipeline, "publish-update")).toBe("  'publish-update': !job\n    steps: b");
    expect(setupSection("  update: something else\n    x", "update")).toBe("");
  });

  it("leaves out comments after a command", () => {
    expect(setupLines("      - echo nothing # git am goodfellow-publish.patch\n      - run: x")).toEqual([
      "      - echo nothing",
      "      - run: x",
    ]);
  });
});
