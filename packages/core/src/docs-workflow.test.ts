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

/** What the `unzip` in `addUnzip()` reads a zip with. */
const FFLATE = createRequire(import.meta.url).resolve("fflate");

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
type Workflow = { permissions?: Record<string, string>; env?: Record<string, string>; jobs: Record<string, Job> };

async function workflow(name: string): Promise<Workflow> {
  return parse(await readFile(join(ROOT, ".github/workflows", name), "utf8")) as Workflow;
}

/**
 * `unzip -q <file> -d <folder>`, where this computer has none, as Playwright's image, where CI runs these tests,
 * doesn't (GitHub's runners do). Like unzip with nobody to ask, it fails rather than replace a file, and it writes
 * nothing outside the folder.
 */
async function addUnzip(bin: string): Promise<void> {
  if (spawnSync("unzip", ["-v"]).status === 0) return;
  const script = `#!/usr/bin/env node
const { mkdirSync, readFileSync, writeFileSync } = require("node:fs");
const { dirname, join, resolve, sep } = require("node:path");
const { unzipSync } = require(process.env.FFLATE);
const [quiet, file, into, folder] = process.argv.slice(2);
if (quiet !== "-q" || into !== "-d" || !folder) throw new Error("unzip: " + process.argv.slice(2).join(" "));
for (const [path, bytes] of Object.entries(unzipSync(readFileSync(file)))) {
  const target = join(resolve(folder), path);
  if (!target.startsWith(resolve(folder) + sep)) throw new Error("unzip: outside the folder: " + path);
  mkdirSync(path.endsWith("/") ? target : dirname(target), { recursive: true });
  if (!path.endsWith("/")) writeFileSync(target, bytes, { flag: "wx" });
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
    // The deploy job adds only the screenshots, as pictures, to the docs from what the demo job left, never the demo.
    const name = "Check the demo and add the screenshots";
    const add = (jobs.deploy?.steps ?? []).find((step) => step.name === name)?.run ?? "";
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
        const exists = async (path: string) => Boolean(await stat(join(folder, "runner/docs", path)).catch(() => null));
        return {
          ok: run.status === 0,
          demo: await exists("demo"),
          picture: await exists("screenshots/admin.png"),
          mcpb: await read("goodfellow.mcpb"),
        };
      };
      const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
      expect(await deploy({ "demo/index.html": "demo", "screenshots/admin.png": png })).toEqual({
        ok: true,
        demo: false,
        picture: true,
        mcpb: "the extension",
      });
      // Cloudflare Pages would run the last two, rather than serve them.
      for (const extra of [
        "goodfellow.mcpb",
        "index.html",
        "screenshots/page.html",
        "screenshots/x/a.png",
        "demo/_worker.js",
        "demo/_worker.js/index.js",
      ]) {
        const checked = await deploy({ "demo/index.html": "demo", [extra]: "changed" });
        expect(checked, extra).toMatchObject({ ok: false, mcpb: "the extension" });
      }
      // A file named as a picture that isn't one.
      expect(await deploy({ "demo/index.html": "demo", "screenshots/admin.png": "<html>" })).toMatchObject({
        ok: false,
      });
      // A release with no demo adds none; one with a demo that can't be downloaded stops rather than deploying without.
      expect(await deploy({}, "")).toEqual({ ok: true, demo: false, picture: false, mcpb: "the extension" });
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
            FFLATE,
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

  it("sends the demo's old addresses to its new one, before the docs' own redirects", async () => {
    const { env, jobs } = await workflow("docs.yml");
    const send = jobs.deploy?.steps?.find((step) => step.name === "Send the demo's old addresses to its new one");
    const folder = await mkdtemp(join(tmpdir(), "docs-redirects-"));
    try {
      await mkdir(join(folder, "docs"));
      const redirects = async () => {
        const run = spawnSync("bash", ["-eo", "pipefail", "-c", send?.run ?? ""], {
          env: { ...process.env, RUNNER_TEMP: folder, DEMO_URL: env?.DEMO_URL },
          encoding: "utf8",
        });
        expect(run.status, run.stderr).toBe(0);
        return (await readFile(join(folder, "docs/_redirects"), "utf8")).split("\n").filter(Boolean);
      };
      // Each names a query and an anchor, so Pages and the browser don't carry over the old address's.
      const demo = [
        "/demo https://demo.goodfellowcms.com/?from=docs#/ 302",
        "/demo/* https://demo.goodfellowcms.com/:splat?from=docs#/ 302",
      ];
      expect(await redirects()).toEqual(demo);
      await writeFile(join(folder, "docs/_redirects"), "/old /new/ 301\n");
      expect(await redirects()).toEqual([...demo, "/old /new/ 301"]);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("uploads the demo to a project of its own, before the docs, which don't wait for it", async () => {
    const { jobs } = await workflow("docs.yml");
    const upload = jobs.deploy?.steps?.find((step) => step.name === "Upload to Cloudflare Pages");
    expect(upload?.env).toMatchObject({
      PROJECT: expect.stringContaining("'goodfellowcms'"),
      DEMO_PROJECT: expect.stringContaining("'goodfellow-demo'"),
    });
    const folder = await mkdtemp(join(tmpdir(), "docs-upload-"));
    try {
      const runner = join(folder, "runner");
      const wrangler = join(runner, "wrangler/node_modules/.bin");
      await mkdir(wrangler, { recursive: true });
      await mkdir(join(folder, "bin"));
      await writeFile(join(runner, "wrangler.log"), "");
      await writeFile(join(runner, "wrangler.status"), "0\n");
      // Says what it was asked to upload, and fails for the project that isn't there.
      await writeFile(
        join(wrangler, "wrangler"),
        '#!/usr/bin/env bash\necho "uploaded $(basename "$3") to $5"\n[ "$5" != "$GONE" ]\n',
        { mode: 0o755 },
      );
      await writeFile(join(folder, "bin/curl"), '#!/usr/bin/env bash\n[ "$ANSWERS" = true ]\n', { mode: 0o755 });
      const [commit, other] = ["a".repeat(40), "b".repeat(40)];
      const deploy = (given: { live?: string; gone?: string; answers?: boolean; demo?: string }) => {
        const run = spawnSync("bash", ["-eo", "pipefail", "-c", upload?.run ?? ""], {
          env: {
            ...process.env,
            PATH: `${join(folder, "bin")}:${process.env.PATH}`,
            RUNNER_TEMP: runner,
            CLOUDFLARE_API_TOKEN: "x",
            CLOUDFLARE_ACCOUNT_ID: "x",
            PROJECT: "docs-project",
            DEMO_PROJECT: "demo-project",
            DEMO_URL: "https://demo.example.org",
            COMMIT: commit,
            LIVE: given.live ?? "",
            DEMO: given.demo ?? "true",
            GONE: given.gone ?? "",
            ANSWERS: String(given.answers ?? true),
          },
          encoding: "utf8",
        });
        return { ok: run.status === 0, uploaded: run.stdout.match(/(?<=^uploaded ).*/gm) ?? [] };
      };
      const [demo, docs] = ["demo to demo-project", "docs to docs-project"];
      expect(deploy({})).toEqual({ ok: true, uploaded: [demo, docs] });
      // A release from before the demo has none to upload, nor an address to wait for.
      expect(deploy({ demo: "", answers: false })).toEqual({ ok: true, uploaded: [docs] });
      // With no project or address for the demo yet, live docs from the same commit stay, and any others are replaced.
      for (const missing of [{ gone: "demo-project" }, { answers: false }]) {
        expect(deploy({ ...missing, live: commit })).toEqual({ ok: false, uploaded: [demo] });
        expect(deploy({ ...missing, live: other })).toEqual({ ok: false, uploaded: [demo, docs] });
        expect(deploy(missing)).toEqual({ ok: false, uploaded: [demo, docs] });
      }
      expect(deploy({ gone: "docs-project" }).ok).toBe(false);
    } finally {
      await rm(folder, { recursive: true, force: true });
    }
  });

  it("builds the demo for the root of its address, and older releases' screenshots of one at /demo/", async () => {
    const { env, jobs } = await workflow("docs.yml");
    const steps = jobs.demo?.steps ?? [];
    const build = steps.find((step) => step.run?.startsWith("node scripts/demo.mjs"));
    expect(build?.run).toBe("node scripts/demo.mjs / dist/demo");
    expect(build?.env?.GOODFELLOW_SITE_URL).toMatch(/^\$\{\{ env\.DEMO_URL \}\}$/);
    expect(env?.DEMO_URL).toBe("https://demo.goodfellowcms.com");
    const take = steps.find((step) => step.run?.includes("node scripts/screenshots.mjs"))?.run ?? "";
    const folder = await mkdtemp(join(tmpdir(), "docs-screenshots-"));
    try {
      await mkdir(join(folder, "bin"));
      await mkdir(join(folder, "scripts"));
      // In place of the scripts: says what it was run with, and builds the demo as a file that says where it's for.
      await writeFile(
        join(folder, "bin/node"),
        '#!/usr/bin/env bash\necho "$*"\nif [ "$1" = scripts/demo.mjs ]; then mkdir -p "$3"; echo "$2" > "$3/index.html"; fi\n',
        { mode: 0o755 },
      );
      const run = async (screenshots: string) => {
        await rm(join(folder, "dist"), { recursive: true, force: true });
        await rm(join(folder, "runner"), { recursive: true, force: true });
        await mkdir(join(folder, "dist/demo"), { recursive: true });
        await mkdir(join(folder, "runner"));
        await writeFile(join(folder, "dist/demo/index.html"), "/\n");
        await writeFile(join(folder, "scripts/screenshots.mjs"), screenshots);
        const { status, stdout, stderr } = spawnSync("bash", ["-eo", "pipefail", "-c", take], {
          cwd: folder,
          env: {
            ...process.env,
            PATH: `${join(folder, "bin")}:${process.env.PATH}`,
            RUNNER_TEMP: join(folder, "runner"),
          },
          encoding: "utf8",
        });
        expect(status, stderr).toBe(0);
        // Whichever was used for the screenshots, the one left to upload is the one for the root.
        expect(await readFile(join(folder, "dist/demo/index.html"), "utf8")).toBe("/\n");
        return stdout.replaceAll(folder, "").split("\n").filter(Boolean);
      };
      expect(await run(await readFile(join(ROOT, "docs/scripts/screenshots.mjs"), "utf8"))).toEqual([
        "scripts/screenshots.mjs dist  /runner/sign-in-preview dist/demo",
      ]);
      expect(await run("// Takes the screenshots of the docs, with the demo at /demo/.\n")).toEqual([
        "scripts/demo.mjs /demo/ dist/demo",
        "scripts/screenshots.mjs dist  /runner/sign-in-preview",
      ]);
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
            FFLATE,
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
