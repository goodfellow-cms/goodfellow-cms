import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { bitbucketPipelines } from "./bitbucket-setup.js";
import { cloudflareSetupFiles } from "./cloudflare-setup.js";
import { separateSetupFiles } from "./content-repository-setup.js";
import { githubUpdateJobs, UPDATE_CHECK, UPDATE_LOCKFILE, updateLockfileScript } from "./github-workflows.js";
import { gitlabPagesPipelineJobs, PUBLISH_PATCH } from "./gitlab-publish.js";
import { TASK_BRANCH_PREFIX, TASK_RESULT_FILE } from "./plugin-tasks.js";

const ROOT = join(import.meta.dirname, "../../..");

/** A site's `package.json`, and as an update leaves it. */
const SITE = '{ "name": "site", "dependencies": { "goodfellow": "0.9.0" } }\n';
const UPDATED = '{ "name": "site", "dependencies": { "goodfellow": "0.10.0" } }\n';

/** Tests that run git and Node processes, which can take seconds each on Windows while many tests run at once. */
const PROCESS_TIMEOUT = 180_000;

type Job = { script: string[]; artifacts?: { paths?: string[]; reports?: unknown }; environment?: { name: string } };

const jobs = parse(
  gitlabPagesPipelineJobs({ cli: "goodfellow", build: "npx goodfellow build", output: "dist", cachePaths: ".npm/" }),
) as Record<string, Job>;

describe("the GitLab publish job", () => {
  it("runs none of the site's code, and is the only job with the publishing key's environment", () => {
    const publish = jobs.publish;
    expect(publish?.environment?.name).toBe("goodfellow-publish");
    // npm runs only to write the lockfile again, installing nothing and running none of the packages' code.
    const lockfile = updateLockfileScript({ writtenFirst: true });
    expect(lockfile).toContain('execFileSync("npm", ["install", "--package-lock-only", "--ignore-scripts",');
    expect(lockfile.match(/"npm"/g)).toHaveLength(1);
    expect(publish?.script.join("\n")).toContain(
      `npm_config_legacy_peer_deps="\${npm_config_legacy_peer_deps:-$NPM_CONFIG_LEGACY_PEER_DEPS}"`,
    );
    expect(publish?.script.join("\n").replaceAll(lockfile, "")).not.toMatch(/\bnpm\b|\bnpx\b/);
    expect(jobs.prepare?.environment).toBeUndefined();
    expect(jobs.pages?.environment).toBeUndefined();
  });

  it("writes an update's lockfile again between two checks, and the prepare job ends once it writes the lockfile", () => {
    const script = jobs.publish?.script.join("\n") ?? "";
    const check = script.indexOf(UPDATE_CHECK);
    const lockfile = script.indexOf(updateLockfileScript({ writtenFirst: true }));
    expect(check).toBeGreaterThan(script.indexOf(" am "));
    expect(lockfile).toBeGreaterThan(check);
    expect(script.indexOf(UPDATE_CHECK, lockfile)).toBeGreaterThan(lockfile);
    expect(script.indexOf("core.hooksPath=/dev/null push")).toBeGreaterThan(script.lastIndexOf(UPDATE_CHECK));
    // The prepare job writes the lockfile before any of the site's code runs, and leaves it for the publish job
    // without running any after, so the publish job can keep it as it was written.
    const prepare = jobs.prepare?.script ?? [];
    expect(prepare[0]).toContain("package-lock.json");
    expect(prepare[0]).toMatch(
      /commit -m "Write package-lock\.json[^\n]*\n(?:\s*#.*\n)*\s*git format-patch [^\n]*\n\s*exit 0\n/,
    );
    expect(prepare.slice(1).join("\n")).toContain("npm ci");
  });

  it("starts from a fresh clone and a home of its own, and runs no git hooks", () => {
    const job = jobs.publish as Job & { variables?: Record<string, string> };
    expect(job.variables?.GIT_STRATEGY).toBe("clone");
    const script = job.script.join("\n");
    expect(script).toContain('home="$(mktemp -d)"');
    expect(script).toContain('env -i HOME="$home" GIT_CONFIG_NOSYSTEM=1');
    expect(script).not.toContain("/tmp/");
    expect(
      script.match(/\bgit (?:-c [^ ]+ )*(?:am|push)\b/g)?.every((git) => git.includes("core.hooksPath=/dev/null")),
    ).toBe(true);
  });

  it("runs no git hook in any of its git commands, the lockfile's commit among them", async () => {
    const script = (jobs.publish as Job).script.join("\n");
    const run = script
      .split("\n")
      .map((line) => line.trim())
      .find((line) => line.startsWith("run() {"));
    const dir = await mkdtemp(join(tmpdir(), "goodfellow-hooks-"));
    try {
      spawnSync("git", ["init", "-q", dir]);
      await writeFile(join(dir, ".git/hooks/pre-commit"), `#!/bin/sh\necho ran > "${dir}/hooked"\n`, { mode: 0o755 });
      const commit = spawnSync(
        "bash",
        [
          "-e",
          "-c",
          `home="$(mktemp -d)"\n${run}\ncd "$1"\nrun git -c user.name=a -c user.email=a@b.invalid commit -q --allow-empty -m x`,
          "bash",
          dir,
        ],
        { encoding: "utf8" },
      );
      expect(commit.status, commit.stderr).toBe(0);
      await expect(readFile(join(dir, "hooked"), "utf8")).rejects.toThrow();
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("quotes the key's and known hosts' paths in the SSH command, whatever folder mktemp gives", () => {
    const script = (jobs.publish as Job).script.join("\n");
    expect(script).toContain(`ssh -i '$key'`);
    expect(script).toContain(`UserKnownHostsFile='$home/known_hosts'`);
  });

  it("never keeps a lockfile from a job that ran the site's code first", () => {
    const { code } = separateSetupFiles({
      git: "gitlab",
      host: "gitlab-pages",
      build: "content",
      code: "parish/site",
      content: "parish/site-content",
      next: false,
    });
    const pipeline = parse(code.get(".gitlab-ci.yml") ?? "") as Record<string, Job>;
    const script = pipeline.publish?.script.join("\n") ?? "";
    expect(script).toContain(UPDATE_LOCKFILE);
    expect(script).not.toContain(updateLockfileScript({ writtenFirst: true }));
    const github = githubUpdateJobs({ update: "npx goodfellow update", lockfile: true });
    expect(github).toContain(`LOCKFILE: '${UPDATE_LOCKFILE}'`);
    expect(github).toMatch(
      /node -e "\$CHECK"\n\s*BASE="\$base" node -e "\$LOCKFILE"\n\s*BASE="\$base" node -e "\$CHECK"/,
    );
    // Its own Node.js and npm, with no cache another job could have saved.
    expect(github).toMatch(
      /actions\/setup-node@v5\n\s*with:\n\s*node-version: 22\n\s*check-latest: true\n\s*package-manager-cache: false\n\s*- uses: actions\/download-artifact/,
    );
  });

  it("gets only files from the prepare job, never variables", () => {
    expect(jobs.prepare?.artifacts?.reports).toBeUndefined();
    expect(jobs.prepare?.artifacts?.paths).toContain(PUBLISH_PATCH);
  });

  it("is in every GitLab pipeline that publishes updates", async () => {
    for (const site of ["templates/starter", "templates/next", "examples/parish"]) {
      const pipeline = parse(await readFile(join(ROOT, site, ".gitlab-ci.yml"), "utf8")) as Record<string, Job>;
      expect(pipeline.publish?.script).toEqual(jobs.publish?.script);
      expect(JSON.stringify(pipeline)).not.toContain("update --publish");
      expect(JSON.stringify(pipeline)).not.toContain("CI_JOB_TOKEN}@");
    }
    const hook = parse(cloudflareSetupFiles({ git: "gitlab", next: false }).get(".gitlab-ci.yml") ?? "") as Record<
      string,
      Job
    >;
    expect(hook.publish?.environment?.name).toBe("goodfellow-publish");
    expect(JSON.stringify(hook)).not.toContain("update --publish");
  });
});

describe("the GitLab publish job's script", { timeout: PROCESS_TIMEOUT }, () => {
  let dir: string;
  let base: string;
  const git = (...args: string[]) => {
    const result = spawnSync("git", args, { cwd: dir, encoding: "utf8" });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };

  beforeEach(async () => {
    dir = await mkdtemp(join(tmpdir(), "goodfellow-publish-"));
    git("init", "-q", "-b", "main");
    git("config", "user.name", "Test");
    git("config", "user.email", "test@example.org");
    await writeFile(join(dir, "package.json"), SITE);
    await writeFile(join(dir, "goodfellow.config.tsx"), "export default {};\n");
    git("add", ".");
    git("commit", "-q", "-m", "Start");
    base = git("rev-parse", "HEAD");
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
  });

  /** Commits `files` as the prepare job would, writes its patch, and runs the publish job's script at the start. */
  async function publish(files: Record<string, string>, env: Record<string, string> = {}) {
    for (const [path, text] of Object.entries(files)) await writeFile(join(dir, path), text);
    if (Object.keys(files).length > 0) {
      git("add", ".");
      git("commit", "-q", "-m", "Update");
    }
    const patch = git("format-patch", "--binary", "--stdout", `${base}..HEAD`);
    git("checkout", "-q", base);
    await writeFile(join(dir, PUBLISH_PATCH), patch ? `${patch}\n` : "");
    const script = jobs.publish?.script.join("\n") ?? "";
    return spawnSync("bash", ["-e", "-c", script], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, CI_COMMIT_SHA: base, CI_COMMIT_BRANCH: "main", GOODFELLOW_DEPLOY_KEY: "", ...env },
    });
  }

  it("publishes nothing when the prepare job committed nothing", async () => {
    const result = await publish({});
    expect(result.status).toBe(0);
    expect(git("rev-parse", "HEAD")).toBe(base);
  });

  it("refuses commits that change what an update never does", async () => {
    const result = await publish({
      "package.json": UPDATED,
      "goodfellow.config.tsx": "x",
    });
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("not published: goodfellow.config.tsx");
    expect(result.stdout).not.toContain("no key");
  });

  it("checks an update, then needs the key to publish it", async () => {
    const result = await publish({ "package.json": UPDATED });
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("no key to publish with");
  });

  it("refuses an update's lockfile where the lockfile before didn't have every package package.json named", async () => {
    // The site had a lockfile before, but its root leaves out the package package.json names, so npm would add it
    // unchecked: the one the update brings isn't the update's.
    const lockfile = (root: Record<string, unknown>) =>
      `${JSON.stringify({ lockfileVersion: 3, packages: { "": { name: "site", ...root } } }, null, 2)}\n`;
    await writeFile(join(dir, "package-lock.json"), lockfile({}));
    git("add", "package-lock.json");
    git("commit", "-q", "-m", "A lockfile without the site's packages");
    base = git("rev-parse", "HEAD");
    const result = await publish({
      "package.json": UPDATED,
      "package-lock.json": lockfile({ dependencies: { goodfellow: "0.10.0" } }),
    });
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("package-lock.json was not published");
    expect(result.stdout).toContain("written for packages package.json named before the update");
    expect(result.stdout).not.toContain("no key");
  });

  it("runs git and Node.js without the variables the pipeline was started with", async () => {
    const result = await publish(
      { "package.json": UPDATED, "goodfellow.config.tsx": "x" },
      { NODE_OPTIONS: "--require ./missing.cjs", GIT_DIR: "/nowhere" },
    );
    expect(result.stdout).toContain("not published: goodfellow.config.tsx");
  });
});

describe("Bitbucket's publish step", { timeout: PROCESS_TIMEOUT }, () => {
  let dir: string;
  let origin: string;
  let base: string;
  const git = (cwd: string, ...args: string[]) => {
    const result = spawnSync("git", args, { cwd, encoding: "utf8" });
    if (result.status !== 0) throw new Error(result.stderr);
    return result.stdout.trim();
  };

  beforeEach(async () => {
    origin = await mkdtemp(join(tmpdir(), "goodfellow-bitbucket-origin-"));
    dir = await mkdtemp(join(tmpdir(), "goodfellow-bitbucket-"));
    git(origin, "init", "-q", "--bare", "-b", "main");
    git(dir, "init", "-q", "-b", "main");
    git(dir, "config", "user.name", "Test");
    git(dir, "config", "user.email", "test@example.org");
    await writeFile(join(dir, "package.json"), SITE);
    await writeFile(join(dir, "goodfellow.config.tsx"), "export default {};\n");
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "Start");
    git(dir, "remote", "add", "origin", origin);
    git(dir, "push", "-q", "origin", "main");
    base = git(dir, "rev-parse", "HEAD");
  });
  afterEach(async () => {
    await rm(dir, { recursive: true, force: true });
    await rm(origin, { recursive: true, force: true });
  });

  /**
   * Commits `files` as the step before would, and runs a publish step at the start: the update pipeline's, or the
   * main branch's, which publishes the lockfile.
   */
  async function publish(files: Record<string, string>, decision = "false", step: "update" | "lockfile" = "update") {
    for (const [path, text] of Object.entries(files)) await writeFile(join(dir, path), text);
    git(dir, "add", ".");
    git(dir, "commit", "-q", "-m", "Update");
    const patch = git(dir, "format-patch", "--binary", "--stdout", `${base}..HEAD`);
    git(dir, "checkout", "-q", base);
    await writeFile(join(dir, PUBLISH_PATCH), `${patch}\n`);
    await writeFile(join(dir, "goodfellow-build.txt"), decision);
    const pipeline = parse(bitbucketPipelines("goodfellow")) as {
      pipelines: {
        branches: { main: Array<{ step?: { script: string[] } }> };
        custom: { update: Array<{ step?: { script: string[] } }> };
      };
    };
    const steps = step === "update" ? pipeline.pipelines.custom.update[2] : pipeline.pipelines.branches.main[1];
    const script = steps?.step?.script.join("\n") ?? "";
    // Without -e, as Bitbucket runs a script's command: a failed line inside it doesn't stop it by itself.
    return spawnSync("bash", ["-c", script], {
      cwd: dir,
      encoding: "utf8",
      env: { ...process.env, BITBUCKET_COMMIT: base, BITBUCKET_BRANCH: "main", VERCEL_DEPLOY_HOOK: "" },
    });
  }

  it("publishes an update that changes only what an update does", async () => {
    const result = await publish({ "package.json": UPDATED });
    expect(result.status, result.stderr).toBe(0);
    expect(git(origin, "show", "main:package.json")).toContain('"goodfellow": "0.10.0"');
  });

  it("writes an update's lockfile again, and keeps only the lockfile step's as it was written", () => {
    const text = bitbucketPipelines("goodfellow");
    const pipeline = parse(text) as {
      pipelines: {
        branches: { main: Array<{ step?: { script: string[] } }> };
        custom: { update: Array<{ step?: { script: string[] } }> };
      };
    };
    const lockfileStep = pipeline.pipelines.branches.main[1]?.step?.script.join("\n") ?? "";
    const updateStep = pipeline.pipelines.custom.update[2]?.step?.script.join("\n") ?? "";
    expect(lockfileStep).toContain(updateLockfileScript({ writtenFirst: true }));
    expect(updateStep).toContain(UPDATE_LOCKFILE);
    expect(updateStep).not.toContain(updateLockfileScript({ writtenFirst: true }));
    expect(updateStep.indexOf(UPDATE_LOCKFILE)).toBeGreaterThan(updateStep.indexOf(UPDATE_CHECK));
    expect(updateStep.lastIndexOf(UPDATE_CHECK)).toBeGreaterThan(updateStep.indexOf(UPDATE_LOCKFILE));
  });

  it("publishes nothing else the step before committed", async () => {
    const result = await publish({ "package.json": "{}\n", "goodfellow.config.tsx": "x" });
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("not published: goodfellow.config.tsx");
    expect(git(origin, "rev-parse", "main")).toBe(base);
  });

  it("publishes nothing else the lockfile step committed either", async () => {
    const result = await publish({ "package.json": "{}\n", "goodfellow.config.tsx": "x" }, "false", "lockfile");
    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain("not published: goodfellow.config.tsx");
    expect(git(origin, "rev-parse", "main")).toBe(base);
  });

  it("leaves a plugin task's answer only if every line before the push worked", async () => {
    const pipeline = parse(bitbucketPipelines("goodfellow")) as {
      pipelines: { custom: Record<string, Array<{ step?: { name: string; script: string[] } }>> };
    };
    const step = Object.values(pipeline.pipelines.custom)
      .flat()
      .find((s) => s.step?.name === "Plugin task's answer");
    const script = step?.step?.script.join("\n") ?? "";
    expect(script).not.toBe("");
    await writeFile(join(dir, TASK_RESULT_FILE), '{"version":1}');
    // git as it is, except that clearing the index fails, as it would where the index is locked.
    const bin = await mkdtemp(join(tmpdir(), "goodfellow-bin-"));
    try {
      const real = spawnSync("sh", ["-c", "command -v git"], { encoding: "utf8" }).stdout.trim();
      await writeFile(join(bin, "git"), `#!/bin/sh\nfor a; do [ "$a" = rm ] && exit 1; done\nexec ${real} "$@"\n`);
      await chmod(join(bin, "git"), 0o755);
      const result = spawnSync("bash", ["-c", script], {
        cwd: dir,
        encoding: "utf8",
        env: { ...process.env, PATH: `${bin}:${process.env.PATH}`, GOODFELLOW_TASK_REQUEST: "abc123" },
      });
      expect(result.status).not.toBe(0);
      expect(git(origin, "branch", "--list", `${TASK_BRANCH_PREFIX}*`)).toBe("");
    } finally {
      await rm(bin, { recursive: true, force: true });
    }
  });
});
