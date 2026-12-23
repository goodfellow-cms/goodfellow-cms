import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  GITHUB_PACKAGES_WORKFLOW,
  githubPackagesWorkflow,
  INSTALL_PACKAGES_STEP,
  KEEP_PACKAGES_JOB,
  KEEP_PACKAGES_OUTPUT,
  KEPT_PACKAGES_STEP,
  PACKAGES_ARTIFACT,
} from "./packages-setup.js";

const ROOT = join(import.meta.dirname, "../../..");

type Step = { id?: string; if?: string; uses?: string; run?: string; env?: object; with?: Record<string, unknown> };
type Jobs = Record<string, { permissions?: Record<string, string>; needs?: string | string[]; steps: Step[] }>;

describe("the starters' kept packages", () => {
  it.each(["templates/starter", "templates/next", "examples/parish"])("are set up in %s", async (site) => {
    const deploy = await readFile(join(ROOT, site, ".github/workflows/deploy.yml"), "utf8");
    expect(await readFile(join(ROOT, site, GITHUB_PACKAGES_WORKFLOW), "utf8")).toBe(githubPackagesWorkflow());
    // Both builds, build-lockfile's too.
    for (const part of [KEPT_PACKAGES_STEP, INSTALL_PACKAGES_STEP, KEEP_PACKAGES_OUTPUT]) {
      expect(deploy.split(part)).toHaveLength(3);
    }
    expect(deploy).toContain(KEEP_PACKAGES_JOB);
    const jobs = parse(deploy).jobs as Jobs;
    for (const job of ["build", "build-lockfile"]) {
      expect(jobs[job]?.permissions).toEqual({ contents: "read", pages: "read", actions: "read" });
      // GitHub's token is only in the step that finds and unpacks the copy, which runs none of the site's code.
      const withToken = jobs[job]?.steps.filter((step) => JSON.stringify(step).includes("github.token"));
      expect(withToken?.map((step) => step.id)).toEqual(["kept"]);
    }
    // The deploy never waits for a copy to be kept.
    expect(jobs.deploy?.needs).toEqual(["build", "build-lockfile"]);
    expect(jobs["keep-packages"]?.permissions).toEqual({ actions: "write" });
    expect(jobs["keep-packages"]?.steps.some((step) => step.uses)).toBe(false);
  });

  it("are made without running the site's code or reading a cache, by a job that can only read", () => {
    const { on, jobs } = parse(githubPackagesWorkflow()) as { on: object; jobs: Jobs };
    expect(Object.keys(on)).toEqual(["workflow_dispatch"]);
    expect(jobs.keep?.permissions).toEqual({ contents: "read" });
    const steps = jobs.keep?.steps ?? [];
    expect(steps.map((step) => step.uses?.split("@")[0]).filter(Boolean)).toEqual([
      "actions/checkout",
      "actions/setup-node",
      "actions/upload-artifact",
    ]);
    expect(steps[1]?.with).toMatchObject({ "package-manager-cache": false });
    expect(steps[1]?.with).not.toHaveProperty("cache");
    expect(steps.flatMap((step) => step.run ?? [])[0]).toMatch(/^npm ci --ignore-scripts /);
    expect(steps.at(-1)?.with?.name).toBe(PACKAGES_ARTIFACT);
    // The job that can delete copies checks nothing out.
    expect(jobs.tidy?.permissions).toEqual({ actions: "write" });
    expect(jobs.tidy?.steps.some((step) => step.uses)).toBe(false);
  });
});

/** Runs the step with a `gh` that answers from files. Its shell and tools are Linux's, where it always runs. */
describe.skipIf(process.platform !== "linux")("finding the kept packages", { timeout: 60_000 }, () => {
  const [kept] = parse(KEPT_PACKAGES_STEP) as Step[];
  const [install] = parse(INSTALL_PACKAGES_STEP) as Step[];
  const HEAD = "a".repeat(40);
  const MAIN = "b".repeat(40);
  const OTHER = "c".repeat(40);
  const MADE = {
    path: GITHUB_PACKAGES_WORKFLOW,
    head_branch: "main",
    head_sha: MAIN,
    event: "workflow_dispatch",
    conclusion: "success",
    head_repository: { id: 1 },
    repository: { id: 1 },
  };
  let dir: string;
  let digest: string;

  const artifact = (id: number, more = {}) => ({
    id,
    expired: false,
    digest: `sha256:${digest}`,
    workflow_run: { id: id * 10 },
    ...more,
  });

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "goodfellow-packages-"));
    await mkdir(join(dir, "bin"));
    const program = (name: string, script: string) =>
      writeFile(join(dir, "bin", name), `#!/bin/bash\n${script}\n`, { mode: 0o755 });
    await program(
      "gh",
      `address=\${2#repos/parish/site/}; file="$ANSWERS/$(echo "\${address%%\\?*}" | tr / -)"
[ -f "$file" ] || exit 1
if [ "$3" = --jq ]; then jq -r "$4" "$file"; else cat "$file"; fi`,
    );
    await program("git", `echo ${HEAD}`);
    // The copy is a plain archive here, so neither tool has to be installed.
    await program("unzip", 'cat "$2"');
    await program("zstd", "cat");
    await mkdir(join(dir, "made/node_modules/a"), { recursive: true });
    await writeFile(join(dir, "made/node_modules/a/index.js"), "kept");
    const copy = execFileSync("tar", ["-cf", "-", "-C", join(dir, "made"), "node_modules"]);
    digest = createHash("sha256").update(copy).digest("hex");
    for (const id of [1, 2]) await writeFile(join(dir, `actions-artifacts-${id}-zip`), copy);
    await writeFile(join(dir, `compare-${MAIN}...${HEAD}`), JSON.stringify({ status: "ahead" }));
    await writeFile(join(dir, `compare-${HEAD}...${HEAD}`), JSON.stringify({ status: "identical" }));
    await writeFile(join(dir, `compare-${OTHER}...${HEAD}`), JSON.stringify({ status: "diverged" }));
    await writeFile(join(dir, ".npmrc"), "# Comment\nignore-scripts=true\n");
    await writeFile(join(dir, "package-lock.json"), JSON.stringify({ packages: { "": {}, "node_modules/a": {} } }));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  /** Which copy it asked for, what it said, and whether the packages are there. */
  async function run() {
    await writeFile(join(dir, "output"), "");
    await rm(join(dir, "node_modules"), { recursive: true, force: true });
    const { status } = spawnSync("bash", ["-e", "-c", kept?.run ?? "exit 9"], {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
        ANSWERS: dir,
        RUNNER_TEMP: dir,
        GITHUB_OUTPUT: join(dir, "output"),
        GITHUB_REPOSITORY: "parish/site",
        NAME: "goodfellow-packages-x",
      },
    });
    const said = (await readFile(join(dir, "output"), "utf8")).split("\n").filter(Boolean);
    return { worked: status === 0, said, unpacked: existsSync(join(dir, "node_modules/a/index.js")) };
  }

  async function answers(artifacts: object[], runs: Record<number, object>) {
    await writeFile(join(dir, "actions-artifacts"), JSON.stringify({ artifacts }));
    for (const [id, made] of Object.entries(runs)) {
      await writeFile(join(dir, `actions-runs-${id}`), JSON.stringify(made));
    }
  }

  const USED = { worked: true, said: ["usable=true", "used=true"], unpacked: true };
  const NONE = { worked: true, said: ["usable=true"], unpacked: false };
  const NEVER = { worked: true, said: [], unpacked: false };

  it("unpacks one a run of packages.yml made at the branch's newest commit or an earlier one", async () => {
    await answers([artifact(2, { expired: true }), artifact(1)], { 10: MADE });
    expect(await run()).toEqual(USED);
    await answers([artifact(1)], { 10: { ...MADE, head_sha: HEAD } });
    expect(await run()).toEqual(USED);
    await answers([], {});
    expect(await run()).toEqual(NONE);
  });

  it.each([
    ["another workflow", { path: ".github/workflows/plugin-task.yml" }],
    ["a tag or branch with a commit that isn't in this one, whatever its name", { head_sha: OTHER }],
    ["another event", { event: "pull_request" }],
    ["a run that failed", { conclusion: "failure" }],
    ["a run that hasn't finished", { conclusion: null }],
    ["a fork", { head_repository: { id: 2 } }],
  ])("passes over a newer one from %s", async (_, made) => {
    // What the newer one has is never read, or its digest would stop the step.
    const newer = artifact(2, { digest: `sha256:${"0".repeat(64)}` });
    await answers([newer, artifact(1)], { 10: MADE, 20: { ...MADE, ...made } });
    expect(await run()).toEqual(USED);
    await answers([newer], {});
    expect(await run()).toEqual(NONE);
  });

  it("isn't tried where packages are in folders of their own", async () => {
    await answers([artifact(1)], { 10: MADE });
    await writeFile(join(dir, "package-lock.json"), JSON.stringify({ packages: { "": {}, "packages/own": {} } }));
    expect(await run()).toEqual(NEVER);
  });

  it.each([
    ["ignore-scripts=true\r\n", true],
    ["  ignore-scripts = true  \n", true],
    ["ignore-scripts=false\nignore-scripts=true\n", true],
    ["ignore-scripts=true\nignore-scripts=false\n", false],
    ["# ignore-scripts=true\n", false],
    ["ignore-scripts=trueish\n", false],
    ["", false],
  ])("is tried only where no install scripts run: %j", async (npmrc, tried) => {
    await answers([artifact(1)], { 10: MADE });
    await writeFile(join(dir, ".npmrc"), npmrc);
    expect(await run()).toEqual(tried ? USED : NEVER);
  });

  it("refuses one that isn't what GitHub recorded, and has another made", async () => {
    await answers([artifact(1, { digest: `sha256:${"0".repeat(64)}` })], { 10: MADE });
    expect(await run()).toEqual({ ...NONE, worked: false });
    await answers([artifact(1, { digest: null })], { 10: MADE });
    expect(await run()).toEqual({ ...NONE, worked: false });
    expect(install).toEqual({
      if: "steps.lockfile.outputs.stale != 'true' && steps.kept.outputs.used != 'true'",
      run: "npm ci",
    });
  });

  it("asks for no other where GitHub couldn't be asked", async () => {
    expect(await run()).toEqual({ ...NEVER, worked: false });
    await answers([artifact(1)], {});
    expect(await run()).toEqual({ ...NEVER, worked: false });
  });
});
