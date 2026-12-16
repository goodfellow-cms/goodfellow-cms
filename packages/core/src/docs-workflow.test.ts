import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = join(import.meta.dirname, "../../..");

type Step = { name?: string; uses?: string; run?: string; with?: Record<string, unknown> };
type Workflow = {
  permissions?: Record<string, string>;
  jobs: Record<
    string,
    { secrets?: unknown; uses?: string; steps?: Step[]; permissions?: Record<string, string>; environment?: unknown }
  >;
};

async function workflow(name: string): Promise<Workflow> {
  return parse(await readFile(join(ROOT, ".github/workflows", name), "utf8")) as Workflow;
}

/**
 * The release workflow calls docs.yml with `secrets: inherit`, since GitHub passes a called workflow's jobs their
 * environment's secrets only that way, which hands docs.yml every secret the repository has. A job gets only the
 * secrets it names, so what keeps them from the build job, which runs the released code and the packages it
 * installs, is that it names none.
 */
describe("the docs workflow", () => {
  it("names no secret in the job that runs the docs' code", async () => {
    const build = (await workflow("docs.yml")).jobs.build;
    expect(build).toBeDefined();
    expect(JSON.stringify(build)).not.toMatch(/secrets\s*\./);
    expect(build?.secrets).toBeUndefined();
  });

  it("is the only workflow the release passes every secret to", async () => {
    const inherited = Object.values((await workflow("release.yml")).jobs)
      .filter((job) => job.secrets === "inherit")
      .map((job) => job.uses);
    expect(inherited).toEqual(["./.github/workflows/docs.yml"]);
  });
});

describe("the docs' upload", () => {
  it("installs wrangler from the lockfile checked in beside it, every package with its integrity hash", async () => {
    const steps = (await workflow("docs.yml")).jobs.deploy?.steps ?? [];
    const install = steps.find((step) => step.run?.includes("wrangler.status"))?.run ?? "";
    expect(install).toContain("npm ci");
    expect(install).toContain("--ignore-scripts");
    expect(install).not.toMatch(/npm install/);
    const folder = join(ROOT, ".github/wrangler");
    const manifest = JSON.parse(await readFile(join(folder, "package.json"), "utf8"));
    const lock = JSON.parse(await readFile(join(folder, "package-lock.json"), "utf8"));
    const wrangler = manifest.dependencies.wrangler;
    expect(wrangler).toMatch(/^\d+\.\d+\.\d+$/);
    expect(lock.packages["node_modules/wrangler"].version).toBe(wrangler);
    const packages = Object.entries(lock.packages as Record<string, { integrity?: string; resolved?: string }>);
    for (const [path, entry] of packages.filter(([path]) => path !== "")) {
      expect(entry.integrity, path).toMatch(/^sha512-/);
      expect(entry.resolved, path).toMatch(/^https:\/\/registry\.npmjs\.org\//);
    }
  });
});

describe("the docs workflow's jobs", () => {
  it("may each read the repository where they check it out", async () => {
    const docs = await workflow("docs.yml");
    for (const [name, job] of Object.entries(docs.jobs)) {
      if (!job.steps?.some((step) => step.uses?.startsWith("actions/checkout@"))) continue;
      const permissions = job.permissions ?? docs.permissions ?? {};
      expect(["read", "write"], name).toContain(permissions.contents);
    }
  });
});

describe("CI's and the docs' checkouts", () => {
  it("leave no git credentials behind for the code they run", async () => {
    for (const name of ["ci.yml", "docs.yml"]) {
      for (const [job, { steps = [] }] of Object.entries((await workflow(name)).jobs)) {
        for (const step of steps.filter((step) => step.uses?.startsWith("actions/checkout@"))) {
          expect(step.with?.["persist-credentials"], `${name} ${job}`).toBe(false);
        }
      }
    }
  });
});

describe("what's released and deployed", () => {
  it("stages releases only in the npm environment, which only master may use", async () => {
    expect((await workflow("release.yml")).jobs.publish?.environment).toBe("npm");
  });

  it("deploys the docs only from commits on master, releases' tags included", async () => {
    const steps = (await workflow("docs.yml")).jobs.check?.steps ?? [];
    const script = steps.find((step) => step.name === "Find the version to build")?.run;
    expect(script).toBeDefined();
    const folder = await mkdtemp(join(tmpdir(), "docs-version-"));
    try {
      const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
      const git = (...args: string[]) => {
        const run = spawnSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.org", ...args], {
          cwd: folder,
          env,
          encoding: "utf8",
        });
        if (run.status !== 0) throw new Error(run.stderr);
        return run.stdout.trim();
      };
      git("init", "--quiet", "--initial-branch=master");
      // The Sponsors list the step reads from master, as the repository has it.
      await mkdir(join(folder, ".github"));
      await writeFile(join(folder, ".github/sponsors.json"), "[]\n");
      git("add", "--all");
      git("commit", "--quiet", "--message", "Release");
      git("tag", "v1.0.0");
      git("commit", "--quiet", "--allow-empty", "--message", "Docs fix");
      git("update-ref", "refs/remotes/origin/master", "HEAD");
      git("checkout", "--quiet", "-b", "other");
      git("commit", "--quiet", "--allow-empty", "--message", "Unreviewed");
      git("tag", "v9.9.9");
      git("update-ref", "refs/remotes/origin/other", "HEAD");
      git("checkout", "--quiet", "master");
      const version = async (ref: string) => {
        const output = join(folder, ".output");
        await writeFile(output, "");
        const run = spawnSync("bash", ["-eo", "pipefail", "-c", script ?? ""], {
          cwd: folder,
          env: { ...env, REF: ref, LIVE: "", GITHUB_OUTPUT: output, GITHUB_STEP_SUMMARY: join(folder, ".summary") },
          encoding: "utf8",
        });
        return run.status === 0 ? /^commit=(.+)$/m.exec(await readFile(output, "utf8"))?.[1] : `refused: ${run.stdout}`;
      };
      expect(await version("master")).toBe(git("rev-parse", "master"));
      expect(await version("v1.0.0")).toBe(git("rev-parse", "v1.0.0^{commit}"));
      expect(await version("other")).toMatch(/^refused: .*isn't on master/);
      expect(await version("v9.9.9")).toMatch(/^refused: .*isn't on master/);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });
});
