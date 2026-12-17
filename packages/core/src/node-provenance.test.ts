import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { serializeContent } from "./content/serialize.js";
import {
  checkEarlyInstall,
  checkEarlyTheme,
  type EarlyInstall,
  EarlyInstallError,
  lockfileMatches,
  npmCommand,
  signerIdentity,
  verifiedSource,
  writeEarlyLockfile,
} from "./node-provenance.js";
import { type FakeThemeRelease, fakePlugins, fakeVerifier } from "./themes-testing.js";

const NAME = "goodfellow-plugin-guestbook";
const REPO = "https://github.com/example/goodfellow-plugin-guestbook";
const WORKFLOW = ".github/workflows/release.yml";
const source = { repository: REPO, workflow: WORKFLOW };

function npm(releases: Partial<FakeThemeRelease>[]) {
  const fake = fakePlugins({
    plugins: [{ name: NAME, releases: releases.map((release) => ({ version: "1.0.0", files: {}, ...release })) }],
  });
  return { fetch: fake.fetch, verify: fakeVerifier };
}

const earlyUpdate = (early = { from: "1.0.0", ...source }): EarlyInstall => ({
  kind: "plugin",
  name: NAME,
  release: "1.1.0",
  early,
});

describe("verifiedSource", () => {
  it("gives where a release was built once its signature checks out", async () => {
    const options = npm([{ version: "1.0.0", provenance: true, repository: REPO }]);
    expect(await verifiedSource(NAME, "1.0.0", options)).toMatchObject({
      ok: true,
      source,
      integrity: expect.any(String),
    });
  });

  it("refuses a release without provenance, and one whose signature doesn't check out", async () => {
    const options = npm([
      { version: "1.0.0" },
      { version: "1.0.1", provenance: true, repository: REPO, badSignature: true },
    ]);
    expect(await verifiedSource(NAME, "1.0.0", options)).toMatchObject({ ok: false, problem: "no-provenance" });
    expect(await verifiedSource(NAME, "1.0.1", options)).toMatchObject({ ok: false, problem: "unverified" });
    expect(await verifiedSource(NAME, "9.9.9", options)).toMatchObject({ ok: false, problem: "unavailable" });
  });

  it("refuses a statement with no SHA-512 where npm's integrity isn't one either", async () => {
    const options = npm([{ version: "1.0.0", provenance: true, repository: REPO }]);
    const answer = (body: unknown) => ({
      ok: true,
      status: 200,
      json: async () => body,
      text: async () => JSON.stringify(body),
    });
    const fetch = async (url: string) => {
      const found = await options.fetch(url);
      const body = (await found.json()) as {
        versions?: Record<string, { dist: { integrity: string } }>;
        attestations?: { bundle: { dsseEnvelope: { payload: string; signatures: { sig: string }[] } } }[];
      };
      const release = body.versions?.["1.0.0"];
      if (release) release.dist.integrity = "sha1-YWJj";
      for (const attestation of body.attestations ?? []) {
        const envelope = attestation.bundle.dsseEnvelope;
        const statement = JSON.parse(atob(envelope.payload));
        for (const subject of statement.subject as { digest: unknown }[]) subject.digest = { sha256: "00" };
        envelope.payload = btoa(JSON.stringify(statement));
        envelope.signatures = [{ sig: envelope.payload }];
      }
      return answer(body);
    };
    expect(await verifiedSource(NAME, "1.0.0", { ...options, fetch })).toMatchObject({
      ok: false,
      problem: "unverified",
    });
  });

  it("names the workflow's certificate as GitHub and GitLab sign them", () => {
    const statement = { repository: REPO, repositoryUrl: REPO, workflow: WORKFLOW, ref: "refs/tags/v1", subjects: [] };
    expect(signerIdentity(statement)).toEqual({
      issuer: "https://token.actions.githubusercontent.com",
      uri: `${REPO}/${WORKFLOW}@refs/tags/v1`,
    });
    expect(
      signerIdentity({ ...statement, repositoryUrl: "https://gitlab.com/example/site", workflow: ".gitlab-ci.yml" }),
    ).toEqual({ issuer: "https://gitlab.com", uri: "https://gitlab.com/example/site//.gitlab-ci.yml@refs/tags/v1" });
    expect(signerIdentity({ ...statement, repositoryUrl: "https://example.org/site" })).toBeUndefined();
  });
});

describe("checkEarlyInstall", () => {
  const young = { age: 1 };

  it("lets an update of the installed release through when both were built by the record's repository and workflow", async () => {
    const options = npm([
      { version: "1.0.0", provenance: true, repository: REPO },
      { version: "1.1.0", provenance: true, repository: REPO, ...young },
    ]);
    expect(await checkEarlyInstall(earlyUpdate(), "1.0.0", options)).toMatchObject({ ok: true, young: true });
  });

  it("refuses a first install, another workflow, another repository, a missing attestation, and a bad signature", async () => {
    const problem = async (releases: Partial<FakeThemeRelease>[], installed: string | undefined = "1.0.0") => {
      const checked = await checkEarlyInstall(earlyUpdate(), installed, npm(releases));
      return checked.ok ? "ok" : checked.problem;
    };
    const before = { version: "1.0.0", provenance: true, repository: REPO };
    expect(await problem([before, { version: "1.1.0", provenance: true, repository: REPO, ...young }], "")).toBe(
      "not-installed",
    );
    expect(
      await problem([
        before,
        { version: "1.1.0", provenance: true, repository: REPO, workflow: ".github/workflows/x.yml", ...young },
      ]),
    ).toBe("other-source");
    expect(
      await problem([
        before,
        { version: "1.1.0", provenance: true, builtBy: "https://github.com/evil/guestbook", ...young },
      ]),
    ).toBe("other-source");
    expect(await problem([before, { version: "1.1.0", ...young }])).toBe("no-provenance");
    expect(
      await problem([before, { version: "1.1.0", provenance: true, repository: REPO, badSignature: true, ...young }]),
    ).toBe("unverified");
    // The release installed needs verified provenance too.
    expect(
      await problem([{ version: "1.0.0" }, { version: "1.1.0", provenance: true, repository: REPO, ...young }]),
    ).toBe("no-provenance");
  });

  it("refuses a release built from another branch than the release before it, and takes one tag after another", async () => {
    const check = async (before: string, next: string) => {
      const options = npm([
        { version: "1.0.0", provenance: true, repository: REPO, ref: before },
        { version: "1.1.0", provenance: true, repository: REPO, ref: next, ...young },
      ]);
      const checked = await checkEarlyInstall(earlyUpdate(), "1.0.0", options);
      return checked.ok ? "ok" : checked.problem;
    };
    expect(await check("refs/heads/main", "refs/heads/main")).toBe("ok");
    expect(await check("refs/heads/main", "refs/heads/other")).toBe("other-source");
    expect(await check("refs/heads/main", "refs/tags/v1.1.0")).toBe("other-source");
    expect(await check("refs/tags/v1.0.0", "refs/tags/v1.1.0")).toBe("ok");
    expect(await check("refs/tags/v1.0.0", "refs/heads/main")).toBe("other-source");
    // Only a tag of the same form as the release's before it: any tag a writer pushes isn't a release's.
    expect(await check("refs/tags/v1.0.0", "refs/tags/v1.1.0-beta.1")).toBe("ok");
    expect(await check("refs/tags/v1.0.0", "refs/tags/x")).toBe("other-source");
  });

  it("needs nothing once the release is old enough", async () => {
    const checked = await checkEarlyInstall(earlyUpdate(), "1.0.0", npm([{ version: "1.0.0" }, { version: "1.1.0" }]));
    expect(checked).toMatchObject({ ok: true, young: false });
  });
});

describe("lockfileMatches", () => {
  it("asks what the lockfile check asks: the root's lists, and an entry of each package's own", () => {
    const isolated = { env: {}, user: "", global: "" };
    const site = { dependencies: { react: "19.3.0" }, peerDependencies: { clsx: "2.1.1" } };
    const root = { "": { ...site } };
    const react = { "node_modules/react": { version: "19.3.0" } };
    const clsx = { "node_modules/clsx": { version: "2.1.1" } };
    expect(lockfileMatches(site, { packages: { ...root, ...react, ...clsx } }, "", isolated)).toBe(true);
    expect(lockfileMatches(site, { packages: { ...root, ...clsx } }, "", isolated)).toBe(false);
    // A peer npm doesn't install needs no entry: one marked optional, or any with legacy-peer-deps.
    expect(lockfileMatches(site, { packages: { ...root, ...react } }, "", isolated)).toBe(false);
    expect(
      lockfileMatches(
        { ...site, peerDependenciesMeta: { clsx: { optional: true } } },
        { packages: { ...root, ...react } },
        "",
        isolated,
      ),
    ).toBe(true);
    expect(lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps=true\n", isolated)).toBe(true);
    expect(lockfileMatches(site, { packages: { ...root, ...react } }, 'legacy-peer-deps="true"\n', isolated)).toBe(
      true,
    );
    expect(lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps='true'\n", isolated)).toBe(
      true,
    );
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps=true # comment\n", isolated),
    ).toBe(true);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps=true ; comment\n", isolated),
    ).toBe(true);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, 'legacy-peer-deps="true" # comment\r\n', isolated),
    ).toBe(true);
    expect(lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps\n", isolated)).toBe(true);
    expect(lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps=\n", isolated)).toBe(true);
    expect(lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps=false\n", isolated)).toBe(
      false,
    );
    expect(lockfileMatches(site, { packages: { ...root, ...react } }, 'legacy-peer-deps="false"\n', isolated)).toBe(
      false,
    );
    expect(lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps='false'\n", isolated)).toBe(
      false,
    );
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps=false # comment\n", isolated),
    ).toBe(false);
    expect(
      lockfileMatches(
        site,
        { packages: { ...root, ...react } },
        "legacy-peer-deps=true\nlegacy-peer-deps=false\n",
        isolated,
      ),
    ).toBe(false);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "[section]\nlegacy-peer-deps=true\n", isolated),
    ).toBe(false);
    // npm precedence: env > project > user > global.
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "", {
        env: { npm_config_legacy_peer_deps: "true" },
        user: "",
        global: "",
      }),
    ).toBe(true);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps=true\n", {
        env: { NPM_CONFIG_LEGACY_PEER_DEPS: "false" },
        user: "",
        global: "",
      }),
    ).toBe(false);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "", {
        env: {},
        user: "legacy-peer-deps=true\n",
        global: "",
      }),
    ).toBe(true);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "legacy-peer-deps=false\n", {
        env: {},
        user: "legacy-peer-deps=true\n",
        global: "",
      }),
    ).toBe(false);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "", {
        env: {},
        user: "",
        global: "legacy-peer-deps=true\n",
      }),
    ).toBe(true);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, "", {
        env: {},
        user: "legacy-peer-deps=false\n",
        global: "legacy-peer-deps=true\n",
      }),
    ).toBe(false);
    // Interpolates ${NAME} in userconfig paths before ~/ expansion, leaving undefined vars unchanged.
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, `userconfig=\${NPM_DIR}/user.npmrc\n`, {
        env: { NPM_DIR: "/cfg" },
        global: "",
        readFile: (p) => (p === "/cfg/user.npmrc" ? "legacy-peer-deps=true\n" : undefined),
      }),
    ).toBe(true);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, `userconfig=\${UNSET_DIR}/user.npmrc\n`, {
        env: {},
        global: "",
        readFile: (p) => (p === `\${UNSET_DIR}/user.npmrc` ? "legacy-peer-deps=true\n" : undefined),
      }),
    ).toBe(true);
    // Matches npm's boolean conversion-before-interpolation order: interpolated "false" stays truthy, "" is falsy.
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, `legacy-peer-deps=\${LEGACY}\n`, {
        env: { LEGACY: "false" },
        user: "",
        global: "",
      }),
    ).toBe(true);
    expect(
      lockfileMatches(site, { packages: { ...root, ...react } }, `legacy-peer-deps=\${LEGACY}\n`, {
        env: { LEGACY: "" },
        user: "",
        global: "",
      }),
    ).toBe(false);
  });
});

describe("writeEarlyLockfile", () => {
  let dir: string;
  afterEach(() => rm(dir, { recursive: true, force: true }));

  async function site(record: Record<string, unknown>, locked: string) {
    dir = await mkdtemp(join(tmpdir(), "goodfellow-early-"));
    const write = async (path: string, text: string) => {
      await mkdir(dirname(join(dir, path)), { recursive: true });
      await writeFile(join(dir, path), text);
    };
    await write("package.json", `${JSON.stringify({ name: "site", dependencies: { [NAME]: "1.1.0" } }, null, 2)}\n`);
    await write(
      "package-lock.json",
      JSON.stringify({
        packages: {
          "": { name: "site", dependencies: { [NAME]: locked } },
          [`node_modules/${NAME}`]: { version: locked },
        },
      }),
    );
    await write(
      "plugins/installed/installed.json",
      serializeContent({
        version: 1,
        plugins: {
          [NAME]: {
            release: "1.1.0",
            installed: "2026-10-30",
            manifest: { version: 1, title: "Guestbook" },
            ...record,
          },
        },
      }),
    );
  }

  it("writes the lockfile with the early release and nothing newer than it, putting package.json back", async () => {
    await site({ provenance: source, early: { from: "1.0.0", ...source } }, "1.0.0");
    const options = npm([
      { version: "1.0.0", provenance: true, repository: REPO },
      { version: "1.1.0", provenance: true, repository: REPO, age: 1 },
    ]);
    const calls: string[][] = [];
    let named = "";
    const result = await writeEarlyLockfile(dir, {
      ...options,
      now: new Date("2026-10-30T12:00:00Z"),
      npm: async (args) => {
        if (calls.length === 0)
          named = JSON.parse(await readFile(join(dir, "package.json"), "utf8")).dependencies[NAME];
        calls.push(args);
        return 0;
      },
    });
    expect(result.written).toBe(true);
    expect(result.early.map((install) => install.release)).toEqual(["1.1.0"]);
    // Everything else as ever, with the plugin at the release it updates, which npm will take.
    expect(named).toBe("1.0.0");
    expect(calls[0]).toContain("--before=2026-10-27T12:00:00.000Z");
    expect(calls[1]?.slice(0, 2)).toEqual(["install", `${NAME}@1.1.0`]);
    expect(calls[1]?.find((arg) => arg.startsWith("--before="))).toMatch(/^--before=20\d\d-/);
    expect(JSON.parse(await readFile(join(dir, "package.json"), "utf8")).dependencies[NAME]).toBe("1.1.0");
  });

  it("refuses what the early release brings that's younger than anything else an install adds", async () => {
    const now = new Date("2026-10-30T12:00:00Z");
    const registry = (age: number) =>
      fakePlugins({
        now,
        plugins: [
          {
            name: NAME,
            releases: [
              { version: "1.0.0", files: {}, provenance: true, repository: REPO },
              { version: "1.1.0", files: {}, provenance: true, repository: REPO, age: 1 },
            ],
          },
        ],
        packages: [{ name: "tiny-dep", releases: [{ version: "2.0.0", files: {}, age }] }],
      });
    const fromNpm = (name: string, version: string) =>
      `https://registry.npmjs.org/${name}/-/${name.split("/").pop()}-${version}.tgz`;
    const writing = async (
      age: number,
      options: { also?: Record<string, object>; fetch?: (fetch: typeof globalThis.fetch) => typeof fetch } = {},
    ) => {
      await site({ provenance: source, early: { from: "1.0.0", ...source } }, "1.0.0");
      const lock = join(dir, "package-lock.json");
      const before = await readFile(lock, "utf8");
      let calls = 0;
      const fetch = registry(age).fetch as typeof globalThis.fetch;
      const written = writeEarlyLockfile(dir, {
        fetch: options.fetch ? options.fetch(fetch) : fetch,
        verify: fakeVerifier,
        now,
        npm: async () => {
          calls += 1;
          // The plugin's install adds it and a package it needs, published as long ago as `age` says.
          if (calls === 2) {
            const written = JSON.parse(await readFile(lock, "utf8"));
            written.packages[`node_modules/${NAME}`] = { version: "1.1.0", resolved: fromNpm(NAME, "1.1.0") };
            written.packages["node_modules/tiny-dep"] = { version: "2.0.0", resolved: fromNpm("tiny-dep", "2.0.0") };
            Object.assign(written.packages, options.also);
            await writeFile(lock, JSON.stringify(written));
          }
          return 0;
        },
      });
      return { written, before, lock };
    };
    const refused = await writing(1);
    await expect(refused.written).rejects.toThrow(/brings tiny-dep 2\.0\.0, published less than 3 days ago/);
    expect(JSON.parse(await readFile(join(dir, "package.json"), "utf8")).dependencies[NAME]).toBe("1.1.0");
    // The lockfile npm wrote on the way is put back too.
    expect(await readFile(refused.lock, "utf8")).toBe(refused.before);
    await rm(dir, { recursive: true, force: true });

    // As npm writes it where omit-lockfile-registry-resolved is set: no `resolved`, still from npm's registry.
    const unresolved = await writing(1, { also: { "node_modules/tiny-dep": { version: "2.0.0" } } });
    await expect(unresolved.written).rejects.toThrow(/brings tiny-dep 2\.0\.0, published less than 3 days ago/);
    expect(await readFile(unresolved.lock, "utf8")).toBe(unresolved.before);
    await rm(dir, { recursive: true, force: true });

    // A registry that can't be asked says so, rather than that the package is young.
    const unasked = await writing(5, {
      fetch: (fetch) => async (input, init) =>
        String(input).includes("tiny-dep") ? new Response("", { status: 503 }) : fetch(input, init),
    });
    await expect(unasked.written).rejects.toThrow(/npm couldn't say when tiny-dep 2\.0\.0 was published.*503/);
    expect(await readFile(unasked.lock, "utf8")).toBe(unasked.before);
    await rm(dir, { recursive: true, force: true });

    // What a package brings in its own tarball, packages from elsewhere, and the site's own folders aren't asked
    // about, since npm's registry doesn't have them.
    const elsewhere = await writing(5, {
      also: {
        [`node_modules/${NAME}/node_modules/patched`]: {
          version: "1.0.0-patched",
          inBundle: true,
          resolved: fromNpm("patched", "1.0.0-patched"),
        },
        "node_modules/@acme/util": { version: "2.0.0", resolved: "https://npm.acme.dev/@acme/util/-/util-2.0.0.tgz" },
        "node_modules/from-git": { version: "1.0.0", resolved: "git+ssh://git@example.org/from-git.git#abc" },
        "packages/my-ws": { version: "1.0.0" },
      },
    });
    expect((await elsewhere.written).written).toBe(true);
  });

  it("fails, writing nothing, when the record lies about where the release came from", async () => {
    // As a browser that says the release was built by the same workflow when it wasn't.
    await site({ provenance: source, early: { from: "1.0.0", ...source } }, "1.0.0");
    const options = npm([
      { version: "1.0.0", provenance: true, repository: REPO },
      { version: "1.1.0", provenance: true, builtBy: "https://github.com/evil/guestbook", age: 1 },
    ]);
    const calls: string[][] = [];
    const written = writeEarlyLockfile(dir, {
      ...options,
      npm: async (args) => {
        calls.push(args);
        return 0;
      },
    });
    await expect(written).rejects.toBeInstanceOf(EarlyInstallError);
    await expect(written).rejects.toThrow(/evil\/guestbook/);
    expect(calls).toEqual([]);
  });

  it("does nothing where the lockfile has everything already", async () => {
    await site({ early: { from: "1.0.0", ...source } }, "1.1.0");
    const result = await writeEarlyLockfile(dir, { ...npm([]), npm: async () => 1 });
    expect(result).toEqual({ written: false, early: [] });
  });
});

describe("checkEarlyTheme", () => {
  let dir: string;
  afterEach(() => rm(dir, { recursive: true, force: true }));
  const THEME = "goodfellow-theme-harbor";
  const themeNpm = (releases: Partial<FakeThemeRelease>[]) => {
    const fake = fakePlugins({
      plugins: [{ name: THEME, releases: releases.map((release) => ({ version: "1.0.0", files: {}, ...release })) }],
    });
    return { fetch: fake.fetch, verify: fakeVerifier };
  };
  const record = (release: string, extra: Record<string, unknown> = {}) =>
    serializeContent({ version: 1, name: THEME, release, title: "Harbor", ...extra });
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], { cwd: dir });

  async function commit(text: string) {
    await mkdir(join(dir, "content/styles"), { recursive: true });
    await writeFile(join(dir, "content/styles/theme.json"), text);
    git("add", "--all");
    git("commit", "--quiet", "--message", "Theme");
  }

  it("checks the release before it in git's history, and refuses one the site didn't have", {
    timeout: 60_000,
  }, async () => {
    dir = await mkdtemp(join(tmpdir(), "goodfellow-early-theme-"));
    git("init", "--quiet");
    const options = themeNpm([
      { version: "1.0.0", provenance: true, repository: `https://github.com/example/${THEME}` },
      { version: "1.1.0", provenance: true, repository: `https://github.com/example/${THEME}`, age: 1 },
    ]);
    const early = { from: "1.0.0", repository: `https://github.com/example/${THEME}`, workflow: WORKFLOW };
    await commit(record("1.0.0"));
    await commit(record("1.1.0", { early }));
    expect(await checkEarlyTheme(dir, options)).toMatchObject({ name: THEME, release: "1.1.0" });

    // A first install that says it updates a release the site never had.
    git("checkout", "--quiet", "--orphan", "first");
    git("rm", "--quiet", "-r", "--cached", ".");
    await commit(record("1.1.0", { early }));
    await expect(checkEarlyTheme(dir, options)).rejects.toThrow(/no release of it/);
  });

  it("stops where a shallow copy can't show the release before, until the theme is old enough", {
    timeout: 60_000,
  }, async () => {
    dir = await mkdtemp(join(tmpdir(), "goodfellow-early-theme-"));
    const full = join(dir, "full");
    await mkdir(full);
    const inFull = (...args: string[]) =>
      execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.org", ...args], { cwd: full });
    inFull("init", "--quiet");
    const early = { from: "1.0.0", repository: `https://github.com/example/${THEME}`, workflow: WORKFLOW };
    const write = async (text: string) => {
      await mkdir(join(full, "content/styles"), { recursive: true });
      await writeFile(join(full, "content/styles/theme.json"), text);
      inFull("add", "--all");
      inFull("commit", "--quiet", "--message", "Theme");
    };
    await write(record("1.0.0"));
    await write(record("1.1.0", { early }));
    const shallow = join(dir, "shallow");
    execFileSync("git", ["clone", "--quiet", "--depth", "1", `file://${full}`, shallow]);
    const releases = (age: number) => [
      { version: "1.0.0", provenance: true, repository: `https://github.com/example/${THEME}` },
      { version: "1.1.0", provenance: true, repository: `https://github.com/example/${THEME}`, age },
    ];
    await expect(checkEarlyTheme(shallow, themeNpm(releases(1)))).rejects.toThrow(/shallow clone.*fetch-depth: 0/);
    expect(await checkEarlyTheme(shallow, themeNpm(releases(30)))).toMatchObject({ release: "1.1.0" });
    expect(await checkEarlyTheme(full, themeNpm(releases(1)))).toMatchObject({ release: "1.1.0" });

    // Without a git repository, or with the record not committed yet, it says so, rather than ask for more history.
    const copy = join(dir, "copy");
    await mkdir(join(copy, "content/styles"), { recursive: true });
    await writeFile(join(copy, "content/styles/theme.json"), record("1.1.0", { early }));
    await expect(checkEarlyTheme(copy, themeNpm(releases(1)))).rejects.toThrow(/isn't a git repository/);
    execFileSync("git", ["init", "--quiet"], { cwd: copy });
    await expect(checkEarlyTheme(copy, themeNpm(releases(1)))).rejects.toThrow(
      /isn't in git's history after one with the release before it/,
    );
    // Committing the record alone shows nothing before it, so it still waits while the release is young, and goes
    // ahead once it's old enough.
    execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.org", "add", "--all"], { cwd: copy });
    execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@example.org", "commit", "-qm", "Theme"], {
      cwd: copy,
    });
    await expect(checkEarlyTheme(copy, themeNpm(releases(1)))).rejects.toThrow(/no release of it/);
    expect(await checkEarlyTheme(copy, themeNpm(releases(30)))).toMatchObject({ release: "1.1.0" });
  });

  it("says where the record before it in git's history can't be read, rather than that git can't", {
    timeout: 60_000,
  }, async () => {
    dir = await mkdtemp(join(tmpdir(), "goodfellow-early-theme-"));
    git("init", "--quiet");
    const early = { from: "1.0.0", repository: `https://github.com/example/${THEME}`, workflow: WORKFLOW };
    await commit("{ not a record");
    await commit(record("1.1.0", { early }));
    const options = themeNpm([
      { version: "1.0.0", provenance: true, repository: `https://github.com/example/${THEME}` },
      { version: "1.1.0", provenance: true, repository: `https://github.com/example/${THEME}`, age: 1 },
    ]);
    await expect(checkEarlyTheme(dir, options)).rejects.toThrow(/isn't a theme record Goodfellow can read/);
  });
});

describe("npmCommand", () => {
  it("starts npm itself where it isn't a .cmd file", () => {
    expect(npmCommand(["install", "a&b"], "linux")).toEqual({ file: "npm", args: ["install", "a&b"] });
  });

  it("runs npm's own script with Node on Windows, with no shell to read its arguments", () => {
    expect(npmCommand(["install", "%PATH%"], "win32", "C:\\node\\node.exe", {})).toEqual({
      file: "C:\\node\\node.exe",
      args: ["C:\\node\\node_modules\\npm\\bin\\npm-cli.js", "install", "%PATH%"],
    });
    expect(
      npmCommand(["ci"], "win32", "C:\\node\\node.exe", { npm_execpath: "D:\\npm\\bin\\npm-cli.js" }).args[0],
    ).toBe("D:\\npm\\bin\\npm-cli.js");
    expect(npmCommand(["ci"], "win32", "C:\\node\\node.exe", { npm_execpath: "C:\\pnpm\\pnpm.cjs" }).args[0]).toBe(
      "C:\\node\\node_modules\\npm\\bin\\npm-cli.js",
    );
  });
});
