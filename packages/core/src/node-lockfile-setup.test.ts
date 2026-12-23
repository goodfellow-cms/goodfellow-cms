import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  GITHUB_BUILD_CONCURRENCY,
  GITHUB_DEPLOY_CONCURRENCY,
  GITHUB_NEWEST_REF,
  GITHUB_PAGES_DEPLOY_STEP,
  githubBuildCacheStep,
  githubUpdateJobs,
  LOCKFILE_CACHE,
} from "./github-workflows.js";
import { gitlabPagesPipelineJobs } from "./gitlab-publish.js";
import {
  BUILD_LOCKFILE_JOB,
  BUILD_LOCKFILE_STEP,
  GITLAB_LOCKFILE_VARIABLES,
  githubLockfileJobs,
  LOCKFILE_CHECK,
  LOCKFILE_JOB,
  LOCKFILE_REGISTRY_CHECK,
  PUBLISH_LOCKFILE_JOB,
} from "./lockfile-setup.js";
import { KEPT_PACKAGES_STEP_ID } from "./packages-setup.js";

const ROOT = join(import.meta.dirname, "../../..");

/** Tests that start Node processes, each of which can take seconds to start on Windows while many tests run at once, so a test can take a minute. */
const NODE_TIMEOUT = 180_000;

describe("the lockfile check", { timeout: NODE_TIMEOUT }, () => {
  async function check(
    site: unknown,
    lock?: unknown,
    npmrc?: string,
    env?: Record<string, string | undefined>,
  ): Promise<boolean> {
    const dir = await mkdtemp(join(tmpdir(), "goodfellow-lockfile-"));
    try {
      await writeFile(join(dir, "package.json"), JSON.stringify(site));
      if (npmrc !== undefined) await writeFile(join(dir, ".npmrc"), npmrc);
      if (lock !== undefined) await writeFile(join(dir, "package-lock.json"), JSON.stringify(lock));
      const cleanEnv = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^npm_config_/i.test(k)));
      execFileSync(process.execPath, ["-e", LOCKFILE_CHECK], {
        cwd: dir,
        stdio: "ignore",
        env: {
          ...cleanEnv,
          npm_config_userconfig: join(dir, ".no-user-npmrc"),
          npm_config_globalconfig: join(dir, ".no-global-npmrc"),
          ...env,
        },
      });
      return true;
    } catch {
      return false;
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  }

  it("passes when package-lock.json has every package and range package.json names, as npm ci needs", async () => {
    const site = {
      name: "site",
      dependencies: { react: "19.3.0", clsx: "2.1.1" },
      devDependencies: { goodfellow: "0.40.0" },
    };
    const lock = {
      packages: {
        "": {
          name: "site",
          dependencies: { clsx: "2.1.1", react: "19.3.0" },
          devDependencies: { goodfellow: "0.40.0" },
        },
        "node_modules/clsx": { version: "2.1.1" },
        "node_modules/react": { version: "19.3.0" },
        "node_modules/goodfellow": { version: "0.40.0" },
      },
    };
    expect(await check(site, lock)).toBe(true);
    expect(
      await check({ ...site, dependencies: { ...site.dependencies, "goodfellow-plugin-guestbook": "1.0.0" } }, lock),
    ).toBe(false);
    expect(await check({ ...site, devDependencies: { goodfellow: "0.40.1" } }, lock)).toBe(false);
    expect(await check(site)).toBe(false);
  });

  it("fails where a package package.json names has no entry of its own, so the lockfile is written again", async () => {
    const site = { name: "site", dependencies: { react: "19.3.0" } };
    const root = { name: "site", dependencies: { react: "19.3.0" } };
    expect(await check(site, { packages: { "": root } })).toBe(false);
    expect(await check(site, { packages: { "": root, "node_modules/react": { version: "19.3.0" } } })).toBe(true);
  });

  it("needs no entry for a peer npm doesn't install: one marked optional, or any with legacy-peer-deps", async () => {
    const peers = { name: "site", peerDependencies: { react: "19.3.0" } };
    const lock = { packages: { "": peers } };
    // npm installs a required peer, so its entry is needed.
    expect(await check(peers, lock)).toBe(false);
    expect(await check({ ...peers, peerDependenciesMeta: { react: { optional: true } } }, lock)).toBe(true);
    expect(await check(peers, lock, "fund=false\nlegacy-peer-deps = true\n")).toBe(true);
    expect(await check(peers, lock, 'legacy-peer-deps="true"\n')).toBe(true);
    expect(await check(peers, lock, "legacy-peer-deps='true'\n")).toBe(true);
    expect(await check(peers, lock, "legacy-peer-deps=true # comment\n")).toBe(true);
    expect(await check(peers, lock, "legacy-peer-deps=true ; comment\n")).toBe(true);
    expect(await check(peers, lock, 'legacy-peer-deps="true" # comment\r\n')).toBe(true);
    expect(await check(peers, lock, "legacy-peer-deps\n")).toBe(true);
    expect(await check(peers, lock, "legacy-peer-deps=\n")).toBe(true);
    expect(await check(peers, lock, "legacy-peer-deps=false\nlegacy-peer-deps=true\n")).toBe(true);
    expect(await check(peers, lock, "legacy-peer-deps=false\n")).toBe(false);
    expect(await check(peers, lock, 'legacy-peer-deps="false"\n')).toBe(false);
    expect(await check(peers, lock, "legacy-peer-deps='false'\n")).toBe(false);
    expect(await check(peers, lock, "legacy-peer-deps=false # comment\n")).toBe(false);
    expect(await check(peers, lock, "legacy-peer-deps=true\nlegacy-peer-deps=false\n")).toBe(false);
    expect(await check(peers, lock, "# legacy-peer-deps=true\n")).toBe(false);
    expect(await check(peers, lock, "[section]\nlegacy-peer-deps=true\n")).toBe(false);
    expect(LOCKFILE_CHECK).not.toContain("'");
    expect(LOCKFILE_CHECK).not.toContain("$");

    // npm precedence: env > project > user > global.
    const cfgDir = await mkdtemp(join(tmpdir(), "goodfellow-npmrc-"));
    try {
      const userRc = join(cfgDir, "user.npmrc");
      const globalRc = join(cfgDir, "global.npmrc");
      await writeFile(userRc, "legacy-peer-deps=true\n");
      await writeFile(globalRc, "legacy-peer-deps=true\n");
      expect(await check(peers, lock, "", { npm_config_legacy_peer_deps: "true" })).toBe(true);
      expect(await check(peers, lock, "legacy-peer-deps=true\n", { NPM_CONFIG_LEGACY_PEER_DEPS: "false" })).toBe(false);
      expect(await check(peers, lock, "", { npm_config_userconfig: userRc })).toBe(true);
      expect(await check(peers, lock, "legacy-peer-deps=false\n", { npm_config_userconfig: userRc })).toBe(false);
      expect(
        await check(peers, lock, "", {
          npm_config_userconfig: join(cfgDir, "missing"),
          npm_config_globalconfig: globalRc,
        }),
      ).toBe(true);
      await writeFile(userRc, "legacy-peer-deps=false\n");
      expect(await check(peers, lock, "", { npm_config_userconfig: userRc, npm_config_globalconfig: globalRc })).toBe(
        false,
      );
      // Interpolates ${NAME} in userconfig paths before ~/ expansion, leaving undefined vars unchanged.
      await writeFile(userRc, "legacy-peer-deps=true\n");
      expect(
        await check(peers, lock, "", { npm_config_userconfig: `\${NPM_CFG_DIR}/user.npmrc`, NPM_CFG_DIR: cfgDir }),
      ).toBe(true);
      expect(await check(peers, lock, "", { npm_config_userconfig: `\${UNSET_NPM_CFG_DIR}/user.npmrc` })).toBe(false);
      // Matches npm's boolean conversion-before-interpolation order: interpolated "false" stays truthy, "" is falsy.
      expect(await check(peers, lock, `legacy-peer-deps=\${LEGACY}\n`, { LEGACY: "false" })).toBe(true);
      expect(await check(peers, lock, `legacy-peer-deps=\${LEGACY}\n`, { LEGACY: "" })).toBe(false);
    } finally {
      await rm(cfgDir, { recursive: true, force: true });
    }
  });
});

describe("the lockfile's registry check", { timeout: NODE_TIMEOUT }, () => {
  it("refuses a lockfile that takes a package from anywhere but npm's registry the committed one didn't", async () => {
    const dir = await mkdtemp(join(tmpdir(), "goodfellow-lockfile-registry-"));
    const lock = (...resolved: string[]) =>
      JSON.stringify({
        packages: Object.fromEntries(
          resolved.map((address, index) => [`node_modules/p${index}`, { resolved: address }]),
        ),
      });
    const passes = async (text: string) => {
      await writeFile(join(dir, "package-lock.json"), text);
      try {
        execFileSync(process.execPath, ["-e", LOCKFILE_REGISTRY_CHECK], { cwd: dir, stdio: "ignore" });
        return true;
      } catch {
        return false;
      }
    };
    try {
      const git = (...args: string[]) => execFileSync("git", args, { cwd: dir, stdio: "ignore" });
      git("init", "-q");
      // A package the site already took from elsewhere stays allowed.
      await writeFile(join(dir, "package-lock.json"), lock("https://git.example/own.tgz"));
      git("add", "package-lock.json");
      git("-c", "user.name=T", "-c", "user.email=t@example.org", "commit", "-q", "-m", "lock");
      expect(await passes(lock("https://git.example/own.tgz", "https://registry.npmjs.org/a/-/a-1.0.0.tgz"))).toBe(
        true,
      );
      expect(await passes(lock("https://registry.npmjs.org/a/-/a-1.0.0.tgz", "https://evil.example/b.tgz"))).toBe(
        false,
      );
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("the starters' workflows", () => {
  const read = (path: string) => readFile(join(ROOT, path), "utf8");

  it("write the lockfile in the company example, building and deploying with the one they published", async () => {
    const deploy = await read("examples/company/.github/workflows/deploy.yml");
    expect(deploy).toContain(githubLockfileJobs());
    const jobs = parse(deploy).jobs as Record<
      string,
      {
        needs?: string[];
        if?: string;
        steps: { uses?: string; with?: { ref?: string }; env?: Record<string, string> }[];
      }
    >;
    const published = `\${{ needs.publish-lockfile.outputs.sha || github.sha }}`;
    for (const job of ["build", "deploy"]) {
      expect(jobs[job]?.needs).toContain("publish-lockfile");
      const checkout = jobs[job]?.steps.find((step) => step.uses?.startsWith("actions/checkout@"));
      expect(checkout?.with?.ref).toBe(published);
    }
    // Deploy checks that commit is main's newest before it checks it out.
    expect(jobs.deploy?.steps[0]?.env?.DEPLOYING).toBe(published);
    // Never after the lockfile job failed.
    expect(jobs.build?.if).toContain("needs.lockfile.result == 'success'");
  });

  it("write the lockfile as the setups planned for new sites do", async () => {
    for (const [site, cli] of [
      ["templates/starter", "goodfellow"],
      ["examples/parish", "goodfellow"],
      ["templates/next", "goodfellow-next"],
    ] as const) {
      const deploy = await read(`${site}/.github/workflows/deploy.yml`);
      expect(deploy).toContain(githubLockfileJobs({ afterBuild: true }));
      // The jobs that check the lockfile set up Node.js without npm's cache where there's no lockfile, whatever package.json says, since
      // setup-node fails without one before the check could ask for it.
      const steps = parse(deploy).jobs as Record<
        string,
        { steps: { uses?: string; with?: { cache?: string; "package-manager-cache"?: boolean } }[] }
      >;
      for (const job of ["update", "build"]) {
        const setup = steps[job]?.steps.find((step) => step.uses?.startsWith("actions/setup-node@"));
        // The build needs no cache of npm's where it has the packages already.
        const kept = job === "build" ? `steps.${KEPT_PACKAGES_STEP_ID}.outputs.used != 'true' && ` : "";
        expect(setup?.with?.cache, `${site} ${job}`).toBe(`\${{ ${kept}${LOCKFILE_CACHE} }}`);
        // Nor where package.json names npm, which turns setup-node's own caching on.
        expect(setup?.with?.["package-manager-cache"], `${site} ${job}`).toBe(false);
      }
      expect(deploy).toContain(BUILD_LOCKFILE_STEP);
      // Setups planned for new sites, content repositories, and brokers wait for GitHub Pages as this does.
      expect(deploy).toContain(GITHUB_PAGES_DEPLOY_STEP);
      // Both builds keep what later builds use again, from npm ci on, and only where they run.
      const next = cli === "goodfellow-next";
      expect(deploy).toContain(githubBuildCacheStep({ next, when: "steps.lockfile.outputs.stale != 'true'" }));
      type Step = { id?: string; if?: string; uses?: string; run?: string; with?: Record<string, string> };
      const jobs = parse(deploy).jobs as Record<
        string,
        { needs?: string | string[]; if?: string; outputs?: Record<string, string>; steps: Step[] }
      >;
      // The build checks the lockfile first, before any of the site's code, and does nothing else where it's stale.
      const build = jobs.build?.steps ?? [];
      const at = build.findIndex((step) => step.id === "lockfile");
      expect(build.slice(0, at).map((step) => step.uses?.split("@")[0] ?? step.id)).toEqual([
        "actions/checkout",
        KEPT_PACKAGES_STEP_ID,
        "actions/setup-node",
      ]);
      for (const step of build.slice(at + 1))
        expect(step.if).toMatch(/^steps\.lockfile\.outputs\.stale != 'true'( && [^|]+)?$/);
      expect(jobs.build?.outputs?.stale).toBe(`\${{ steps.lockfile.outputs.stale }}`);
      expect(jobs.build?.needs).not.toContain("lockfile");
      // The lockfile is written for the commit the build found it out of date at, an update's where one was
      // published, and published on top of it.
      const checkedOut = (job: string) =>
        jobs[job]?.steps.find((step) => step.uses?.startsWith("actions/checkout@"))?.with?.ref;
      expect(jobs.build?.outputs?.ref).toBe(`\${{ steps.lockfile.outputs.ref }}`);
      expect(build[at]?.run).toContain('echo "ref=$(git rev-parse HEAD)"');
      // Every build takes the branch's newest commit, so whichever builds last never deploys older content, and only
      // a publish's stops another. The others queue, and no deploy is stopped.
      expect(checkedOut("build")).toBe(GITHUB_NEWEST_REF);
      expect(checkedOut(BUILD_LOCKFILE_JOB)).toBe(GITHUB_NEWEST_REF);
      expect(deploy).toContain(GITHUB_BUILD_CONCURRENCY);
      expect(deploy).toContain(GITHUB_DEPLOY_CONCURRENCY);
      // Publishes wait for no other run, and the runs that can publish an update take turns.
      expect(parse(deploy).concurrency).toEqual({
        group: `\${{ github.event_name == 'push' && format('publish-{0}', github.run_id) || 'pages-other' }}`,
        "cancel-in-progress": false,
      });
      const turns = Object.entries(parse(deploy).jobs as Record<string, { concurrency?: Record<string, unknown> }>);
      expect(
        Object.fromEntries(turns.flatMap(([job, { concurrency }]) => (concurrency ? [[job, concurrency]] : []))),
      ).toEqual({
        build: {
          group: "pages-build",
          "cancel-in-progress": `\${{ github.event_name == 'push' && github.run_attempt == 1 }}`,
          queue: `\${{ github.event_name == 'push' && github.run_attempt == 1 && 'single' || 'max' }}`,
        },
        [BUILD_LOCKFILE_JOB]: { group: "pages-build", "cancel-in-progress": false, queue: "max" },
        deploy: { group: "pages", "cancel-in-progress": false, queue: "max" },
      });
      expect(checkedOut(LOCKFILE_JOB)).toBe(`\${{ needs.build.outputs.ref }}`);
      expect(jobs[LOCKFILE_JOB]?.outputs?.ref).toBe(`\${{ needs.build.outputs.ref }}`);
      expect(checkedOut(PUBLISH_LOCKFILE_JOB)).toBe(`\${{ needs.${LOCKFILE_JOB}.outputs.ref }}`);
      // build-lockfile is the same build, with the lockfile publish-lockfile published, checked again since a newer
      // publish may have changed package.json: then nothing is deployed, and that publish's own run builds the site.
      expect(jobs[BUILD_LOCKFILE_JOB]?.steps).toEqual(build);
      expect(jobs[BUILD_LOCKFILE_JOB]?.outputs?.stale).toBe(jobs.build?.outputs?.stale);
      expect(jobs.deploy?.if).toBe(
        `\${{ !cancelled() && ((needs.build.result == 'success' && needs.build.outputs.stale != 'true') || (needs.build-lockfile.result == 'success' && needs.build-lockfile.outputs.stale != 'true')) }}`,
      );
      expect(jobs.deploy?.needs).toEqual(["build", BUILD_LOCKFILE_JOB]);
      expect(deploy).toContain(
        githubUpdateJobs({ update: `npx ${cli} update`, nightly: `npx ${cli} nightly`, lockfile: true }),
      );
      const pipeline = await read(`${site}/.gitlab-ci.yml`);
      expect(pipeline).toContain(GITLAB_LOCKFILE_VARIABLES);
      expect(pipeline).toContain(
        gitlabPagesPipelineJobs({
          cli,
          build: next ? "npm run build" : "npx goodfellow build",
          output: next ? "out" : "dist",
          cachePaths: next ? ".npm/, .next/cache/" : ".npm/",
        }),
      );
    }
  });
});
