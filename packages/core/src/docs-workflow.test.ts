import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, stat, symlink, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { zipSync } from "fflate";
import { describe, expect, it } from "vitest";
import { parse } from "yaml";

const ROOT = join(import.meta.dirname, "../../..");

type Step = {
  id?: string;
  name?: string;
  uses?: string;
  run?: string;
  with?: Record<string, unknown>;
  env?: Record<string, string>;
};
type Job = {
  secrets?: unknown;
  uses?: string;
  steps?: Step[];
  permissions?: Record<string, string>;
  outputs?: Record<string, string>;
};
type Workflow = { permissions?: Record<string, string>; jobs: Record<string, Job> };

async function workflow(name: string): Promise<Workflow> {
  return parse(await readFile(join(ROOT, ".github/workflows", name), "utf8")) as Workflow;
}

/**
 * `unzip -q <file> -d <folder>`, which GitHub's runners have and Playwright's image, where CI runs these tests,
 * doesn't.
 */
async function addUnzip(bin: string): Promise<void> {
  const script = `#!/usr/bin/env node
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { dirname, join } = require("node:path");
const { unzipSync } = require(${JSON.stringify(createRequire(import.meta.url).resolve("fflate"))});
const [quiet, file, into, folder] = process.argv.slice(2);
if (quiet !== "-q" || into !== "-d" || !folder) throw new Error("unzip: " + process.argv.slice(2).join(" "));
for (const [path, bytes] of Object.entries(unzipSync(readFileSync(file)))) {
  mkdirSync(dirname(join(folder, path)), { recursive: true });
  writeFileSync(join(folder, path), bytes);
}
`;
  await writeFile(join(bin, "unzip"), script, { mode: 0o755 });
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

  it("deploys the docs the build job uploaded, by their number and digest", async () => {
    const { jobs } = await workflow("docs.yml");
    const upload = jobs.build?.steps?.find((step) => step.with?.name === "docs");
    expect(upload?.uses).toMatch(/^actions\/upload-artifact@/);
    expect(jobs.build?.outputs).toEqual({
      docs: `\${{ steps.${upload?.id}.outputs.artifact-id }}`,
      digest: `\${{ steps.${upload?.id}.outputs.artifact-digest }}`,
    });
    const step = jobs.deploy?.steps?.find((step) => step.name === "Download what the build job built");
    expect(step?.env).toMatchObject({
      ARTIFACT: expect.stringContaining("needs.build.outputs.docs "),
      DIGEST: expect.stringContaining("needs.build.outputs.digest "),
    });
    const folder = await mkdtemp(join(tmpdir(), "docs-download-"));
    try {
      // gh as the step uses it: each artifact by its number alone, as a zip.
      await mkdir(join(folder, "bin"));
      await writeFile(
        join(folder, "bin/gh"),
        '#!/usr/bin/env bash\n[ "$1" = api ] || exit 1\ncat "$ARTIFACTS/$(basename "$(dirname "$2")").zip"\n',
        { mode: 0o755 },
      );
      await addUnzip(join(folder, "bin"));
      const zip = (text: string) => Buffer.from(zipSync({ "goodfellow.mcpb": Buffer.from(text) }));
      const digest = (bytes: Buffer) => createHash("sha256").update(bytes).digest("hex");
      const [built, other] = [zip("the extension"), zip("another")];
      await writeFile(join(folder, "7.zip"), built);
      await writeFile(join(folder, "8.zip"), other);
      const download = async (artifact: string, expected: string) => {
        const runner = await mkdtemp(join(folder, "runner-"));
        const run = spawnSync("bash", ["-eo", "pipefail", "-c", step?.run ?? ""], {
          env: {
            ...process.env,
            PATH: `${join(folder, "bin")}:${process.env.PATH}`,
            ARTIFACTS: folder,
            RUNNER_TEMP: runner,
            GITHUB_REPOSITORY: "goodfellow-cms/goodfellow-cms",
            ARTIFACT: artifact,
            DIGEST: expected,
          },
          encoding: "utf8",
        });
        return {
          ok: run.status === 0,
          mcpb: await readFile(join(runner, "docs/goodfellow.mcpb"), "utf8").catch(() => null),
        };
      };
      expect(await download("7", digest(built))).toEqual({ ok: true, mcpb: "the extension" });
      // Other docs than the digest's, docs that are gone, and a build job that said nothing.
      expect(await download("8", digest(built))).toEqual({ ok: false, mcpb: null });
      expect(await download("9", digest(built))).toEqual({ ok: false, mcpb: null });
      expect(await download("", "")).toEqual({ ok: false, mcpb: null });
      expect(await download("7", "")).toEqual({ ok: false, mcpb: null });
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("reuses only docs an earlier run uploaded before its demo job started", async () => {
    const step = (await workflow("docs.yml")).jobs.check?.steps?.find((step) => step.id === "reuse");
    const folder = await mkdtemp(join(tmpdir(), "docs-reuse-"));
    try {
      const bin = join(folder, "bin");
      await mkdir(bin);
      // Answers from files, through jq as gh's own --jq does.
      await writeFile(
        join(bin, "gh"),
        `#!/usr/bin/env bash
case "$2" in
  */zip) exec cat "$ANSWERS/$(basename "$(dirname "$2")").zip" ;;
  */artifacts?*) exec cat "$ANSWERS/artifacts.json" ;;
  */jobs?*) file=jobs-$(basename "$(dirname "$2")").json ;;
  *) file=run.json ;;
esac
jq -r "$4" "$ANSWERS/$file"
`,
        { mode: 0o755 },
      );
      await addUnzip(bin);
      await writeFile(join(bin, "npm"), "#!/usr/bin/env bash\necho 1.0.0\n", { mode: 0o755 });
      // The version at the commit, and every commit on master.
      await writeFile(
        join(bin, "git"),
        `#!/usr/bin/env bash\nif [ "$1" = show ]; then echo '{"version":"1.0.0"}'; fi\n`,
        { mode: 0o755 },
      );
      type Made = { id: number; run: number; at: string };
      type Demo = { name?: string; at: string; conclusion?: string };
      const reuse = async (made: Made[], demos: Record<number, Demo[]>) => {
        const answers = await mkdtemp(join(folder, "answers-"));
        const answer = (name: string, value: unknown) => writeFile(join(answers, name), JSON.stringify(value));
        await answer("artifacts.json", {
          artifacts: made.map(({ id, run, at }) => ({
            id,
            created_at: at,
            expired: false,
            workflow_run: { id: run },
          })),
        });
        for (const { id } of made) {
          const files = { "goodfellow-build.json": Buffer.from("{}"), "docs.txt": Buffer.from(String(id)) };
          await writeFile(join(answers, `${id}.zip`), zipSync(files));
        }
        for (const [run, jobs] of Object.entries(demos)) {
          await answer(`jobs-${run}.json`, {
            jobs: [
              { name: "build", conclusion: "success", started_at: "2026-01-01T00:00:00Z" },
              ...jobs.map(({ name = "demo", at, conclusion = "success" }) => ({ name, conclusion, started_at: at })),
            ],
          });
        }
        await answer("run.json", {
          head_branch: "master",
          conclusion: "success",
          path: ".github/workflows/docs.yml",
          event: "schedule",
          head_repository: { full_name: "goodfellow-cms/goodfellow-cms" },
          head_sha: "a".repeat(40),
        });
        const run = spawnSync("bash", ["-eo", "pipefail", "-c", step?.run ?? ""], {
          env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            ANSWERS: answers,
            RUNNER_TEMP: answers,
            GITHUB_OUTPUT: join(answers, "output"),
            GITHUB_REPOSITORY: "goodfellow-cms/goodfellow-cms",
            SITE: "docs-site",
            COMMIT: "a".repeat(40),
          },
          encoding: "utf8",
        });
        expect(run.status, run.stderr).toBe(0);
        const output = await readFile(join(answers, "output"), "utf8").catch(() => "");
        return output.includes("reused=true") ? readFile(join(answers, "site/docs.txt"), "utf8") : undefined;
      };
      const [before, demo, after] = ["2026-01-02T10:00:00Z", "2026-01-02T10:01:00Z", "2026-01-02T10:02:00Z"];
      expect(await reuse([{ id: 7, run: 1, at: before }], { 1: [{ at: demo }] })).toBe("7");
      // As the release workflow's runs name the job.
      expect(await reuse([{ id: 7, run: 1, at: before }], { 1: [{ name: "docs / demo", at: demo }] })).toBe("7");
      // Uploaded once the demo job had started, or in a second attempt after the first one's.
      expect(await reuse([{ id: 7, run: 1, at: after }], { 1: [{ at: demo }] })).toBeUndefined();
      expect(await reuse([{ id: 7, run: 1, at: demo }], { 1: [{ at: demo }] })).toBeUndefined();
      expect(await reuse([{ id: 7, run: 1, at: after }], { 1: [{ at: demo }, { at: "2026-01-02T10:03:00Z" }] })).toBe(
        undefined,
      );
      // A run with no demo job of its own, or whose demo didn't run, says nothing of when.
      expect(await reuse([{ id: 7, run: 1, at: before }], { 1: [] })).toBeUndefined();
      expect(
        await reuse([{ id: 7, run: 1, at: before }], { 1: [{ at: demo, conclusion: "skipped" }] }),
      ).toBeUndefined();
      // An older run's, where the newest can't be used.
      expect(
        await reuse(
          [
            { id: 7, run: 1, at: before },
            { id: 8, run: 2, at: after },
          ],
          { 1: [{ at: demo }], 2: [{ at: demo }] },
        ),
      ).toBe("7");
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

describe("what's released and deployed", () => {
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
