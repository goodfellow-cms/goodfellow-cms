import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = join(import.meta.dirname, "../../..");

type Step = { name?: string; uses?: string; run?: string; with?: Record<string, unknown> };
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
  it("names no secret in the jobs that run the docs' code and the demo's", async () => {
    const { jobs } = await workflow("docs.yml");
    for (const name of ["build", "demo"]) {
      expect(jobs[name], name).toBeDefined();
      expect(JSON.stringify(jobs[name]), name).not.toMatch(/secrets\s*\./);
      expect(jobs[name]?.secrets, name).toBeUndefined();
    }
  });

  it("builds the demo, which installs packages with no lockfile, apart from what else it deploys", async () => {
    const { jobs } = await workflow("docs.yml");
    const runs = (name: string) => (jobs[name]?.steps ?? []).map((step) => step.run ?? "").join("\n");
    expect(runs("build")).not.toMatch(/demo\.mjs|screenshots\.mjs/);
    expect(runs("demo")).toMatch(/scripts\/demo\.mjs/);
    // The deploy job adds only the demo's folder and the screenshots, as pictures, from what the demo job left.
    const add = (jobs.deploy?.steps ?? []).find((step) => step.name === "Add the demo and the screenshots")?.run ?? "";
    expect(add).toContain("--name docs-demo");
    const folder = await mkdtemp(join(tmpdir(), "docs-demo-"));
    try {
      // gh as the step uses it, handing over a folder made here as the demo job's artifact.
      await mkdir(join(folder, "bin"));
      await writeFile(
        join(folder, "bin/gh"),
        '#!/usr/bin/env bash\nwhile [ "$1" != --dir ]; do shift; done\ncp -R "$MADE" "$2"\n',
        { mode: 0o755 },
      );
      const deploy = async (files: Record<string, string | Buffer>, demo = "true", downloads = true) => {
        await rm(join(folder, "made"), { recursive: true, force: true });
        await rm(join(folder, "runner"), { recursive: true, force: true });
        for (const [path, text] of Object.entries(files)) {
          await mkdir(join(folder, "made", path, ".."), { recursive: true });
          await writeFile(join(folder, "made", path), text);
        }
        await mkdir(join(folder, "runner/docs"), { recursive: true });
        await writeFile(join(folder, "runner/docs/goodfellow.mcpb"), "the extension");
        const run = spawnSync("bash", ["-eo", "pipefail", "-c", add], {
          env: {
            ...process.env,
            PATH: `${join(folder, "bin")}:${process.env.PATH}`,
            MADE: downloads ? join(folder, "made") : join(folder, "missing"),
            RUNNER_TEMP: join(folder, "runner"),
            DEMO: demo,
          },
          encoding: "utf8",
        });
        const read = (path: string) => readFile(join(folder, "runner/docs", path), "utf8").catch(() => null);
        return { ok: run.status === 0, demo: await read("demo/index.html"), mcpb: await read("goodfellow.mcpb") };
      };
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      expect(await deploy({ "demo/index.html": "demo", "screenshots/admin.png": png })).toEqual({
        ok: true,
        demo: "demo",
        mcpb: "the extension",
      });
      for (const extra of ["goodfellow.mcpb", "index.html", "screenshots/page.html", "screenshots/x/a.png"]) {
        const checked = await deploy({ "demo/index.html": "demo", [extra]: "changed" });
        expect(checked, extra).toMatchObject({ ok: false, mcpb: "the extension" });
      }
      // A file named as a picture that isn't one.
      expect(await deploy({ "demo/index.html": "demo", "screenshots/admin.png": "<html>" })).toMatchObject({
        ok: false,
      });
      // A release with no demo adds none; one with a demo that can't be downloaded stops rather than deploying without.
      expect(await deploy({}, "")).toEqual({ ok: true, demo: null, mcpb: "the extension" });
      expect(await deploy({}, "true", false)).toMatchObject({ ok: false });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("uploads the demo's folders as folders, with no links, and only a release with no demo may leave none", async () => {
    const { jobs } = await workflow("docs.yml");
    const steps = jobs.demo?.steps ?? [];
    const check = steps.find((step) => step.name === "Check what it made")?.run ?? "";
    const upload = steps.find((step) => step.uses?.startsWith("actions/upload-artifact"));
    // An error where this release has a demo.
    expect(upload?.with?.["if-no-files-found"]).toMatch(/steps\.made\.outputs\.demo == 'true' && 'error'/);
    const folder = await mkdtemp(join(tmpdir(), "docs-demo-job-"));
    try {
      const made = async (files: string[], link = false) => {
        const docs = join(folder, String(Math.random()).slice(2));
        await mkdir(join(docs, "scripts"), { recursive: true });
        await writeFile(join(docs, "scripts/demo.mjs"), "");
        for (const path of files) {
          await mkdir(join(docs, path, ".."), { recursive: true });
          await writeFile(join(docs, path), "x");
        }
        if (link) await symlink("/etc/hostname", join(docs, "dist/demo/x"));
        const output = join(docs, "output");
        const run = spawnSync("bash", ["-eo", "pipefail", "-c", check], {
          cwd: docs,
          env: { ...process.env, GITHUB_OUTPUT: output },
          encoding: "utf8",
        });
        const exists = async (path: string) => (await stat(join(docs, path)).catch(() => null))?.isDirectory() ?? false;
        return {
          ok: run.status === 0,
          output: await readFile(output, "utf8").catch(() => ""),
          folders: [await exists("dist/demo"), await exists("dist/screenshots")],
        };
      };
      // Only one of the two folders: the other is made, so the artifact's root stays dist/.
      expect(await made(["dist/demo/index.html"])).toEqual({ ok: true, output: "demo=true\n", folders: [true, true] });
      expect(await made(["dist/demo/index.html"], true)).toMatchObject({ ok: false });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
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
