import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = join(import.meta.dirname, "../../..");

type Step = { uses?: string; run?: string; with?: Record<string, unknown> };
type Workflow = {
  permissions?: Record<string, string>;
  jobs: Record<string, { secrets?: unknown; uses?: string; steps?: Step[]; permissions?: Record<string, string> }>;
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
