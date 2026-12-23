import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import {
  GITHUB_PACKAGES_WORKFLOW,
  githubPackagesWorkflow,
  INSTALL_PACKAGES_STEPS,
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
    for (const part of [KEPT_PACKAGES_STEP, INSTALL_PACKAGES_STEPS, KEEP_PACKAGES_OUTPUT]) {
      expect(deploy.split(part)).toHaveLength(3);
    }
    expect(deploy).toContain(KEEP_PACKAGES_JOB);
    const jobs = parse(deploy).jobs as Jobs;
    for (const job of ["build", "build-lockfile"]) {
      expect(jobs[job]?.permissions).toEqual({ contents: "read", pages: "read", actions: "read" });
      // GitHub's token is only in the steps that find and unpack the copy, which run none of the site's code.
      const withToken = jobs[job]?.steps.filter((step) => JSON.stringify(step).includes("github.token"));
      expect(withToken?.map((step) => step.id)).toEqual(["kept", "unpack"]);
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

/** Runs the steps with a `gh` that answers from files. Windows has no such shell, and the steps run only on Linux. */
describe.skipIf(process.platform === "win32")("finding the kept packages", { timeout: 60_000 }, () => {
  const [found] = parse(KEPT_PACKAGES_STEP) as Step[];
  const [unpack, install] = parse(INSTALL_PACKAGES_STEPS) as Step[];
  const MADE = {
    path: GITHUB_PACKAGES_WORKFLOW,
    head_branch: "main",
    event: "workflow_dispatch",
    conclusion: "success",
    head_repository: { id: 1 },
    repository: { id: 1 },
  };
  const artifact = (id: number, run: number, more = {}) => ({
    id,
    expired: false,
    digest: `sha256:${String(id).repeat(64)}`,
    workflow_run: { id: run },
    ...more,
  });
  let dir: string;

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "goodfellow-packages-"));
    await mkdir(join(dir, "bin"));
    await writeFile(
      join(dir, "bin/gh"),
      `#!/bin/bash
address=\${2#repos/parish/site/actions/}; file="$ANSWERS/$(echo "\${address%%\\?*}" | tr / -)"
[ -f "$file" ] || exit 1
if [ "$3" = --jq ]; then jq -r "$4" "$file"; else cat "$file"; fi
`,
    );
    await chmod(join(dir, "bin/gh"), 0o755);
    await writeFile(join(dir, ".npmrc"), "# Comment\nignore-scripts=true\n");
    await writeFile(join(dir, "package-lock.json"), JSON.stringify({ packages: { "": {}, "node_modules/a": {} } }));
  });
  afterEach(() => rm(dir, { recursive: true, force: true }));

  async function run(step: Step | undefined, env: Record<string, string> = {}) {
    await writeFile(join(dir, "output"), "");
    const { status } = spawnSync("bash", ["-e", "-c", step?.run ?? "exit 9"], {
      cwd: dir,
      env: {
        ...process.env,
        PATH: `${join(dir, "bin")}${delimiter}${process.env.PATH}`,
        ANSWERS: dir,
        RUNNER_TEMP: dir,
        GITHUB_OUTPUT: join(dir, "output"),
        GITHUB_REPOSITORY: "parish/site",
        GITHUB_REF_NAME: "main",
        NAME: "goodfellow-packages-x",
        ...env,
      },
    });
    const output = Object.fromEntries(
      (await readFile(join(dir, "output"), "utf8")).split("\n").flatMap((line) => (line ? [line.split("=")] : [])),
    );
    return { status, output };
  }

  async function answers(artifacts: object[], runs: Record<number, object>) {
    await writeFile(join(dir, "artifacts"), JSON.stringify({ artifacts }));
    for (const [id, made] of Object.entries(runs)) await writeFile(join(dir, `runs-${id}`), JSON.stringify(made));
  }

  it("takes the newest one a run of packages.yml on this branch made", async () => {
    await answers([artifact(3, 30, { expired: true }), artifact(2, 20), artifact(1, 10)], {
      10: MADE,
      20: MADE,
      30: MADE,
    });
    expect(await run(found)).toEqual({ status: 0, output: { usable: "true", id: "2", digest: "2".repeat(64) } });
  });

  it.each([
    ["another workflow", { path: ".github/workflows/plugin-task.yml" }],
    ["another branch", { head_branch: "goodfellow-draft-x" }],
    ["another event", { event: "pull_request" }],
    ["a run that failed", { conclusion: "failure" }],
    ["a run that hasn't finished", { conclusion: null }],
    ["a fork", { head_repository: { id: 2 } }],
  ])("passes over a newer one from %s", async (_, made) => {
    await answers([artifact(2, 20), artifact(1, 10)], { 10: MADE, 20: { ...MADE, ...made } });
    expect((await run(found)).output.id).toBe("1");
    await answers([artifact(2, 20)], {});
    expect((await run(found)).output).toEqual({ usable: "true" });
  });

  it("isn't tried where install scripts run, or packages are in folders of their own", async () => {
    await answers([artifact(1, 10)], { 10: MADE });
    await writeFile(join(dir, "package-lock.json"), JSON.stringify({ packages: { "": {}, "packages/own": {} } }));
    expect(await run(found)).toEqual({ status: 0, output: {} });
    await writeFile(join(dir, "package-lock.json"), JSON.stringify({ packages: { "": {} } }));
    expect((await run(found)).output.id).toBe("1");
    await writeFile(join(dir, ".npmrc"), "# ignore-scripts=true\n");
    expect(await run(found)).toEqual({ status: 0, output: {} });
  });

  it("refuses one that isn't what GitHub recorded, before unpacking it, and installs the packages instead", async () => {
    await writeFile(join(dir, "artifacts-1-zip"), "not the copy");
    expect((await run(unpack, { ID: "1", DIGEST: "1".repeat(64) })).status).not.toBe(0);
    expect((await run(unpack, { ID: "1", DIGEST: "" })).status).not.toBe(0);
    expect((await run(unpack, { ID: "2", DIGEST: "1".repeat(64) })).status).not.toBe(0);
    expect(install?.run).toBe("npm ci");
    expect(install?.if).toBe("steps.lockfile.outputs.stale != 'true' && steps.unpack.outcome != 'success'");
  });
});
