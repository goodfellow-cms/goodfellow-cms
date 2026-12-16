import {
  BITBUCKET_PIPELINE_NAMES,
  BITBUCKET_SCHEDULES,
  bitbucketCronAt,
  bitbucketCronInstant,
  bitbucketPipelines,
  CodeChangeError,
  ConflictError,
  formatUpdateResult,
  loadSiteContent,
  newTaskRequestId,
  openTaskAnswer,
  SignInError,
  type StorageLike,
  sealTaskAnswer,
  TASK_BRANCH_PREFIX,
  taskKeys,
  writeChanges,
} from "@goodfellow-cms/core";
import { describe, expect, it } from "vitest";
import { allPages, bitbucketRequest } from "./api.js";
import { rawAuthor } from "./backend.js";
import { type BrowserLocation, bitbucket, bitbucketSetup } from "./index.js";
import { fakeBitbucket } from "./testing.js";

const FILES = {
  "content/site.json": '{"version":1,"title":"St. Joseph"}',
  "content/pages/index.json": '{"version":1,"data":{"root":{"props":{"title":"Home"}},"content":[]}}',
  "content/pages/about.json": '{"version":1,"data":{"root":{"props":{"title":"About"}},"content":[]}}',
  "public/media/logo.svg": "<svg/>",
  "src/styles.css": "@import 'tailwindcss';",
  "bitbucket-pipelines.yml": bitbucketPipelines("goodfellow"),
};

const TOKEN = "editor@example.org:test-token";

function memoryStorage(): StorageLike & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return {
    items,
    getItem: (k) => items.get(k) ?? null,
    setItem: (k, v) => void items.set(k, v),
    removeItem: (k) => void items.delete(k),
  };
}

function fakeLocation(start: string): BrowserLocation & { current: string; assigned: string[] } {
  const location = {
    current: start,
    assigned: [] as string[],
    href: () => location.current,
    assign: (url: string) => void location.assigned.push(url),
    replace: (url: string) => {
      location.current = url;
    },
  };
  return location;
}

function setup(options: Partial<Parameters<typeof fakeBitbucket>[0]> = {}, clientId?: string) {
  const fake = fakeBitbucket({ repo: "parish/site", files: FILES, ...options });
  const local = memoryStorage();
  const session = memoryStorage();
  const location = fakeLocation("https://parish.example/admin/#/settings/theme");
  const host = bitbucket({
    repo: "parish/site",
    clientId,
    fetch: fake.fetch,
    storage: { local, session },
    location,
  });
  return { fake, host, local, session, location };
}

async function signedIn(options: Partial<Parameters<typeof fakeBitbucket>[0]> = {}) {
  const context = setup(options);
  return { ...context, backend: await context.host.signInWithToken(TOKEN, false) };
}

describe("forgetting a sign-in", () => {
  it("forgets a saved sign-in, and one on its way back, without asking Bitbucket", async () => {
    const { host, local, session } = setup();
    await host.signInWithToken(TOKEN, true);
    session.setItem("goodfellow:bitbucket:pending:parish/site", "{}");
    host.forget?.();
    expect([...local.items.keys(), ...session.items.keys()].filter((key) => key.startsWith("goodfellow:"))).toEqual([]);
    expect(await host.restore()).toBeNull();
  });

  it("keeps nothing a sign-in under way saves once the sign-in is forgotten", async () => {
    const { host, local, session } = setup();
    const signingIn = host.signInWithToken(TOKEN, true);
    host.forget?.();
    await signingIn;
    expect([...local.items.keys(), ...session.items.keys()].filter((key) => key.startsWith("goodfellow:"))).toEqual([]);
  });
});

describe("signing in with a token", () => {
  it("signs in with an API token and its email address, loads the site, and saves it where asked", async () => {
    const { host, local, session } = setup();
    expect(host.canRedirect).toBe(false);
    expect(host.tokenLinks?.[0]?.url).toBe("https://bitbucket.org/parish/site/admin/access-tokens");
    const backend = await host.signInWithToken(TOKEN, true);
    expect(backend.user).toMatchObject({ login: "editor", name: "Test Editor" });
    expect(local.items.size).toBe(1);
    expect(session.items.size).toBe(0);
    const content = await loadSiteContent(backend);
    expect(content.pages.map((page) => page.path)).toEqual(["/", "/about"]);
    expect(await backend.list("public/media")).toEqual(["public/media/logo.svg"]);
    expect(await backend.read("src/styles.css")).toBeUndefined();
  });

  it("signs in with a repository access token, which belongs to no account", async () => {
    const { host } = setup({ tokens: { "repo-token": { nickname: "site", access: true } } });
    const backend = await host.signInWithToken("repo-token", false);
    expect(backend.user.login).toBe("access-token");
    expect(await backend.read("content/site.json")).toBe(FILES["content/site.json"]);
  });

  it("refuses accounts that can't publish, tokens Bitbucket doesn't know, and repositories it can't see", async () => {
    const { host } = setup({
      tokens: { "reader@example.org:token": { nickname: "reader", permission: "read" } },
    });
    await expect(host.signInWithToken("reader@example.org:token", false)).rejects.toMatchObject({
      problem: "cant-publish",
    });
    await expect(host.signInWithToken("nope", false)).rejects.toMatchObject({ problem: "invalid" });
    // Anyone can see a public repository: someone Bitbucket lists no permission for can't publish to it either.
    const outsider = setup({ tokens: { "outsider@example.org:token": { nickname: "outsider", listed: false } } });
    await expect(outsider.host.signInWithToken("outsider@example.org:token", false)).rejects.toMatchObject({
      problem: "cant-publish",
    });
    const other = bitbucket({ repo: "parish/other", fetch: setup().fake.fetch });
    await expect(other.signInWithToken(TOKEN, false)).rejects.toMatchObject({ problem: "no-access" });
  });
});

describe("signing in with Bitbucket", () => {
  const oauth = {
    clientId: "consumer-key",
    callback: "https://parish.example/admin/",
    user: { nickname: "owner", displayName: "Parish Owner" },
  };

  it("sends the browser to Bitbucket and finishes signing in with the token it sends back", async () => {
    const { fake, host, location, session } = setup({ oauth }, "consumer-key");
    expect(host.canRedirect).toBe(true);
    await host.startRedirect(false);
    const sent = new URL(location.assigned[0] ?? "");
    expect(`${sent.origin}${sent.pathname}`).toBe("https://bitbucket.org/site/oauth2/authorize");
    expect(sent.searchParams.get("response_type")).toBe("token");

    const answer = await fake.handle(new Request(sent));
    location.current = answer.headers.get("location") ?? "";
    const backend = await host.restore();
    expect(backend?.user.login).toBe("owner");
    // The token is taken out of the address, which goes back to the screen sign-in started from.
    expect(location.current).toBe("https://parish.example/admin/#/settings/theme");
    expect(session.items.size).toBe(1);
  });

  it("takes the token out of the address even in a tab that didn't start signing in", async () => {
    const { host, location } = setup({ oauth }, "consumer-key");
    location.current = "https://parish.example/admin/#access_token=live-token&state=s&expires_in=7200";
    expect(await host.restore()).toBeNull();
    expect(location.current).not.toContain("live-token");
  });

  it("takes the token out of the address where the sign-in it kept can't be read", async () => {
    const { host, location, session, local } = setup({ oauth }, "consumer-key");
    await host.startRedirect(false);
    for (const storage of [session, local]) {
      for (const key of storage.items.keys()) if (key.includes("pending")) storage.items.set(key, "{not json");
    }
    location.current = "https://parish.example/admin/#access_token=live-token&state=s&expires_in=7200";
    expect(await host.restore()).toBeNull();
    expect(location.current).not.toContain("live-token");
    expect([...session.items.keys(), ...local.items.keys()].filter((key) => key.includes("pending"))).toEqual([]);
  });

  it("refuses a return whose state doesn't match", async () => {
    const { host, location } = setup({ oauth }, "consumer-key");
    await host.startRedirect(false);
    location.current = "https://parish.example/admin/#access_token=stolen&state=other&expires_in=7200";
    await expect(host.restore()).rejects.toMatchObject({ problem: "redirect-failed" });
  });

  it("forgets a sign-in that has expired", async () => {
    const { host, local } = setup({ oauth }, "consumer-key");
    local.setItem(
      "goodfellow:bitbucket:parish/site",
      JSON.stringify({ type: "oauth", access: "oauth-1", expiresAt: Date.now() - 1000 }),
    );
    await expect(host.restore()).rejects.toMatchObject({ problem: "invalid" });
    expect(local.items.size).toBe(0);
  });
});

describe("the token", () => {
  it("only ever sends the token in the Authorization header", async () => {
    const fake = fakeBitbucket({ repo: "parish/site", files: FILES });
    const sent: Request[] = [];
    const host = bitbucket({
      repo: "parish/site",
      fetch: async (input, init) => {
        sent.push(new Request(input, init));
        return fake.fetch(input, init);
      },
      storage: { local: memoryStorage(), session: memoryStorage() },
      location: fakeLocation("https://parish.example/admin/"),
    });
    const backend = await host.signInWithToken(TOKEN, false);
    await loadSiteContent(backend);
    expect(sent.length).toBeGreaterThan(0);
    for (const request of sent) {
      expect(request.url).not.toContain("test-token");
      expect(request.headers.get("authorization")).toBe(`Basic ${btoa(TOKEN)}`);
    }
  });
});

describe("the API", () => {
  it("never sends the sign-in to an address outside Bitbucket's API, even one Bitbucket names", async () => {
    const asked: string[] = [];
    const api = {
      apiUrl: "https://api.bitbucket.org/2.0",
      authorization: async () => "Bearer secret",
      fetch: (async (input: RequestInfo | URL) => {
        asked.push(String(input));
        return Response.json({ values: [1], next: "https://cdn.example/page/2" });
      }) as typeof fetch,
    };
    await expect(bitbucketRequest(api, "https://api.bitbucket.org.example/2.0/user")).rejects.toThrow(
      /outside its API/,
    );
    await expect(allPages(api, "/repositories/parish/site/refs/branches")).rejects.toThrow(/outside its API/);
    expect(asked).toEqual(["https://api.bitbucket.org/2.0/repositories/parish/site/refs/branches"]);
  });

  it("refuses a repository that isn't a workspace and a name", () => {
    expect(() => bitbucket({ repo: "parish/site/.." })).toThrow(/workspace\/repository/);
    for (const branch of ["..", "../../user", "main/../.."]) {
      expect(() => bitbucket({ repo: "parish/site", branch }), branch).toThrow(/branch/);
    }
    expect(() => bitbucket({ repo: "parish/site", contentOnly: true, code: "code" })).toThrow(/workspace\/repository/);
  });
});

describe("publishing", () => {
  const about = (title: string) => `{"version":1,"data":{"root":{"props":{"title":"${title}"}},"content":[]}}`;

  it("creates, updates, and deletes files in one commit that names the editor", async () => {
    const { fake, backend } = await signedIn();
    const before = fake.repo.head();
    const { revision } = await backend.write(
      [
        { path: "content/pages/about.json", content: about("About us") },
        { path: "content/pages/new.json", content: about("New") },
        { path: "content/pages/index.json", delete: true },
        { path: "content/pages/missing.json", delete: true },
      ],
      { message: "Update pages", expectedRevision: await backend.revision() },
    );
    expect(revision).toBe(fake.repo.head());
    expect(fake.repo.commitAt(revision)?.parent).toBe(before);
    expect(fake.repo.commitAt(revision)?.message).toBe("Update pages");
    expect(fake.repo.files().get("content/pages/about.json")).toBe(about("About us"));
    expect(fake.repo.files().has("content/pages/index.json")).toBe(false);
    expect(await backend.list("content/pages")).toEqual(["content/pages/about.json", "content/pages/new.json"]);
  });

  it("uploads files that aren't text, such as images, and reads them back", async () => {
    const { fake, backend } = await signedIn();
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x9f]);
    await backend.write([{ path: "public/media/photo.jpg", bytes: photo }], {
      message: "Upload",
      expectedRevision: await backend.revision(),
    });
    expect(fake.repo.files().get("public/media/photo.jpg")).toEqual(photo);
    expect(await backend.readBytes("public/media/photo.jpg")).toEqual(photo);
    expect((await backend.fileSizes?.("public/media"))?.get("public/media/photo.jpg")).toBe(5);
  });

  it("changes the site's config, which isn't in the folders it reads", async () => {
    const { fake, backend } = await signedIn();
    await backend.write([{ path: "goodfellow.config.tsx", content: "export default {};\n" }], {
      message: "Config",
      expectedRevision: await backend.revision(),
    });
    expect(fake.repo.files().get("goodfellow.config.tsx")).toBe("export default {};\n");
  });

  it("says when someone has published since, without moving what reads see", async () => {
    const { fake, backend } = await signedIn();
    const revision = await backend.revision();
    const before = await backend.read("content/pages/about.json");
    expect(await backend.latestRevision()).toBe(revision);
    fake.commit("content/pages/about.json", about("Theirs"));
    const latest = await backend.latestRevision();
    expect(latest).not.toBe(revision);
    expect(await backend.changedPaths(revision, latest)).toEqual(["content/pages/about.json"]);
    expect(await backend.read("content/pages/about.json")).toBe(before);
  });

  it("refuses to save over someone else's commit", async () => {
    const { fake, backend } = await signedIn();
    const loaded = await backend.revision();
    fake.commit("content/pages/about.json", about("Theirs"));
    await expect(
      backend.write([{ path: "content/pages/about.json", content: about("Mine") }], {
        message: "Mine",
        expectedRevision: loaded,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(fake.repo.files().get("content/pages/about.json")).toBe(about("Theirs"));
  });

  it("saves on top of someone else's changes to other files", async () => {
    const { fake, backend } = await signedIn();
    const start = await backend.revision();
    fake.commit("content/pages/index.json", about("Theirs"));
    await writeChanges(backend, [{ path: "content/pages/about.json", content: about("Mine") }], {
      message: "Mine",
      expectedRevision: start,
    });
    expect(fake.repo.files().get("content/pages/about.json")).toBe(about("Mine"));
    expect(fake.repo.files().get("content/pages/index.json")).toBe(about("Theirs"));
  });

  it("reads many files at once, leaving out those it doesn't have", async () => {
    const { backend } = await signedIn();
    expect(
      await backend.readFiles?.(["content/site.json", "content/pages/about.json", "content/missing.json"]),
    ).toEqual(
      new Map([
        ["content/site.json", FILES["content/site.json"]],
        ["content/pages/about.json", FILES["content/pages/about.json"]],
      ]),
    );
  });

  it("reads what others changed when its own commit is too far down the branch to find", async () => {
    const fake = fakeBitbucket({ repo: "parish/site", files: FILES });
    const host = bitbucket({
      repo: "parish/site",
      fetch: async (input, init) => {
        const response = await fake.fetch(input, init);
        // Others publish many times while the save is answered.
        if (init?.method === "POST" && String(input).endsWith("/src")) {
          for (let n = 0; n < 25; n++) fake.commit("content/site.json", `{"version":1,"title":"Theirs ${n}"}`);
        }
        return response;
      },
      storage: { local: memoryStorage(), session: memoryStorage() },
      location: fakeLocation("https://parish.example/admin/"),
    });
    const backend = await host.signInWithToken(TOKEN, false);
    await loadSiteContent(backend);
    const { revision } = await backend.write([{ path: "content/pages/about.json", content: about("About us") }], {
      message: "Update",
      expectedRevision: await backend.revision(),
    });
    expect(revision).toBe(fake.repo.head());
    expect(await backend.read("content/site.json")).toBe('{"version":1,"title":"Theirs 24"}');
    expect(await backend.read("content/pages/about.json")).toBe(about("About us"));
  });

  it("reads files nobody changed from what it read before, after a publish", async () => {
    const { fake, backend } = await signedIn();
    await loadSiteContent(backend);
    await backend.write([{ path: "content/pages/about.json", content: about("About us") }], {
      message: "Update",
      expectedRevision: await backend.revision(),
    });
    const before = fake.requests.length;
    await backend.read("content/site.json");
    await backend.read("content/pages/about.json");
    const reads = fake.requests
      .slice(before)
      .filter((request) => /\/src\/[0-9a-f]{40}\/content\/(site|pages\/about)/.test(request.path));
    expect(reads.map((request) => request.path.split("/").at(-1))).toEqual(["about.json"]);
  });

  it("reports deploys from Vercel's build status, counting a commit it hasn't reported on yet as building", async () => {
    const { fake, backend } = await signedIn({ deployAfterChecks: 1 });
    const { revision } = await backend.write([{ path: "content/pages/about.json", content: about("New") }], {
      message: "Update",
      expectedRevision: await backend.revision(),
    });
    expect((await backend.deployStatus(revision)).state).toBe("building");
    const live = await backend.deployStatus(revision);
    expect(live).toMatchObject({ state: "live", detailsUrl: expect.stringContaining("vercel.com") });
    fake.failBuild(revision);
    expect((await backend.deployStatus(revision)).state).toBe("failed");
  });
});

describe("version history", () => {
  it("lists a file's versions, newest first, a page at a time, and reads each one", async () => {
    const { fake, backend } = await signedIn();
    const first = fake.commit(
      "content/pages/about.json",
      '{"version":1,"data":{"root":{"props":{"title":"A"}},"content":[]}}',
      "First",
    );
    fake.commit(
      "content/pages/about.json",
      '{"version":1,"data":{"root":{"props":{"title":"B"}},"content":[]}}',
      "Second",
    );
    await backend.revision();
    const versions = await backend.history("content/pages/about.json", { perPage: 2 });
    expect(versions.map((version) => version.message)).toEqual(["Second", "First"]);
    expect((await backend.history("content/pages/about.json", { perPage: 2, page: 2 })).map((v) => v.message)).toEqual([
      "Initial commit",
    ]);
    expect(await backend.readAt("content/pages/about.json", first)).toContain('"A"');
    expect(await backend.readAt("content/pages/gone.json", first)).toBeUndefined();
    expect(await backend.changedPaths(first, await backend.revision())).toEqual(["content/pages/about.json"]);
    expect(await backend.filesAt(first).read("content/pages/about.json")).toContain('"A"');
  });
});

describe("what changed between revisions", () => {
  it("says it can't list everything, rather than leave files out, past the pages it reads", async () => {
    // One file a page: more pages than the backend reads, so the list it could give would miss some.
    const { fake, host } = setup({ maxPageLength: 1 });
    const backend = await host.signInWithToken(TOKEN, false);
    const before = await backend.revision();
    fake.repo.commit(
      Array.from({ length: 21 }, (_, index) => ({ path: `content/pages/p${index}.json`, content: "{}" })),
      "Many pages",
    );
    await expect(backend.changedPaths(before, fake.repo.head())).rejects.toThrow("than Bitbucket lists");
  });
});

describe("addresses", () => {
  it("refuses revisions that aren't commits and paths with `.` or `..` parts, asking Bitbucket nothing", async () => {
    const fake = fakeBitbucket({ repo: "parish/site", files: FILES });
    const asked: string[] = [];
    const fetch: typeof globalThis.fetch = (input, init) => {
      asked.push(String(input instanceof Request ? input.url : input));
      return fake.fetch(input, init);
    };
    const backend = await bitbucket({
      repo: "parish/site",
      fetch,
      storage: { local: memoryStorage(), session: memoryStorage() },
      location: fakeLocation("https://parish.example/admin/"),
    }).signInWithToken(TOKEN, false);
    const commit = await backend.revision();
    asked.length = 0;
    const refused = { status: 400 };
    await expect(backend.readAt("package.json", "main")).rejects.toMatchObject(refused);
    await expect(backend.readAt("package.json", "../../../pullrequests")).rejects.toMatchObject(refused);
    await expect(backend.readAt("../../../pullrequests", commit)).rejects.toMatchObject(refused);
    await expect(backend.readAt("content/./site.json", commit)).rejects.toMatchObject(refused);
    await expect(backend.changedPaths(commit, "x/../..")).rejects.toMatchObject(refused);
    await expect(backend.changedPaths("..", commit)).rejects.toMatchObject(refused);
    await expect(backend.filesAt("..").list("content")).rejects.toMatchObject(refused);
    await expect(backend.filesAt("../../x").read("content/site.json")).rejects.toMatchObject(refused);
    expect(await backend.deployStatus("../../pipelines")).toEqual({ state: "unknown" });
    // Nor writes a path written any other way than plainly, which Bitbucket could take for a workflow.
    for (const path of ["./bitbucket-pipelines.yml", "content/../bitbucket-pipelines.yml", "content//site.json"]) {
      await expect(
        backend.write([{ path, content: "" }], { message: "x", expectedRevision: commit }),
      ).rejects.toMatchObject(refused);
    }
    expect(asked).toEqual([]);
    expect(await backend.readAt("content/site.json", commit)).toBe(FILES["content/site.json"]);
  });
});

describe("the whole site's history", () => {
  it("lists the whole site's publishes and reads the site as it was at one", async () => {
    const { fake, backend } = await signedIn();
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 7]);
    fake.repo.commit([{ path: "public/media/church.jpg", bytes: photo }], "Upload church.jpg");
    fake.repo.write("content/pages/about.json", '{"version":1}', "Update About");
    fake.repo.commit([{ path: "public/media/church.jpg", delete: true }], "Delete church.jpg");
    await backend.revision();

    const content = (await backend.history("content")).map((version) => version.message);
    expect(content[0]).toBe("Update About");
    expect(content).not.toContain("Upload church.jpg");
    const media = await backend.history("public/media");
    expect(media.slice(0, 2).map((version) => version.message)).toEqual(["Delete church.jpg", "Upload church.jpg"]);

    const then = backend.filesAt(media[1]?.revision ?? "");
    expect(await then.list("public/media")).toContain("public/media/church.jpg");
    expect(await then.readBytes("public/media/church.jpg")).toEqual(photo);
    expect(await then.read("content/pages/about.json")).toBe(FILES["content/pages/about.json"]);
    // Reading an earlier revision doesn't move the backend's own reads.
    expect(await backend.list("public/media")).not.toContain("public/media/church.jpg");
  });
});

describe("drafts", () => {
  const about = (title: string) => `{"version":1,"data":{"root":{"props":{"title":"${title}"}},"content":[]}}`;

  async function withDraft() {
    const context = await signedIn();
    const drafts = context.backend.drafts;
    if (!drafts) throw new Error("No drafts");
    const draft = await drafts.create("20261014-abc123");
    await draft.store.write([{ path: "content/pages/about.json", content: about("About us") }], {
      message: "Draft changes",
      expectedRevision: await draft.store.revision(),
    });
    return { ...context, drafts, draft };
  }

  it("keeps changes on a branch of their own, and publishes them in one commit", async () => {
    const { fake, draft, drafts } = await withDraft();
    expect(fake.repo.files().get("content/pages/about.json")).toBe(FILES["content/pages/about.json"]);
    expect(await draft.paths()).toEqual(["content/pages/about.json"]);
    expect(await drafts.list()).toEqual(["20261014-abc123"]);
    const { revision } = await draft.publish("Update About");
    expect(fake.repo.head()).toBe(revision);
    expect(fake.repo.files().get("content/pages/about.json")).toBe(about("About us"));
    await expect(drafts.open("20261014-abc123")).rejects.toMatchObject({ problem: "not-found" });
  });

  it("submits a draft for review as a pull request, once", async () => {
    const { fake, draft } = await withDraft();
    const first = await draft.submitForReview({ title: "New About page" });
    expect(first.url).toBe("https://bitbucket.org/parish/site/pull-requests/1");
    expect(await draft.submitForReview({ title: "Again" })).toEqual(first);
    expect(fake.repo.reviews).toEqual([
      expect.objectContaining({ branch: "goodfellow-draft-20261014-abc123", target: "main", title: "New About page" }),
    ]);
  });

  it("asks workspace members for their review, lists drafts waiting for it, and declines it when the draft is thrown away", async () => {
    const context = await signedIn({ members: ["olivia"] });
    const drafts = context.backend.drafts;
    if (!drafts) throw new Error("No drafts");
    const draft = await drafts.create("20261014-abc123");
    await draft.store.write([{ path: "content/pages/about.json", content: about("About us") }], {
      message: "Draft changes",
      expectedRevision: await draft.store.revision(),
    });
    // Its author, and people outside the workspace, aren't asked.
    await draft.submitForReview({ title: "New About page", reviewers: ["olivia", "editor", "stranger"] });
    expect(context.fake.repo.reviews[0]?.reviewers).toEqual(["olivia"]);
    expect(await drafts.reviews()).toEqual([
      { name: "20261014-abc123", url: "https://bitbucket.org/parish/site/pull-requests/1", title: "New About page" },
    ]);
    // A pull request from a fork with the same branch name is someone else's: never listed, and never declined.
    const forked = {
      number: context.fake.repo.reviews.length + 1,
      branch: "goodfellow-draft-20261014-abc123",
      target: "main",
      title: "From a fork",
      description: "",
      state: "open" as const,
      reviewers: [],
      fork: "someone/site",
    };
    context.fake.repo.reviews.push(forked);
    expect(await drafts.reviews()).toHaveLength(1);
    await draft.discard();
    expect(context.fake.repo.reviews[0]?.state).toBe("closed");
    expect(forked.state).toBe("open");
  });

  it("finds the site's own pull request past forks' pages, and never acts on a list cut short", async () => {
    const context = await signedIn();
    const drafts = context.backend.drafts;
    if (!drafts) throw new Error("No drafts");
    const branch = "goodfellow-draft-20261014-abc123";
    const forks = (count: number) =>
      Array.from({ length: count }, () => ({
        number: context.fake.repo.reviews.length + 1,
        branch,
        target: "main",
        title: "From a fork",
        description: "",
        state: "open" as const,
        reviewers: [],
        fork: "someone/site",
      }));
    // Forks' pull requests fill the first pages; the site's own comes after them.
    for (const fork of forks(120))
      context.fake.repo.reviews.push({ ...fork, number: context.fake.repo.reviews.length + 1 });
    const draft = await drafts.create("20261014-abc123");
    await draft.store.write([{ path: "content/pages/about.json", content: about("About us") }], {
      message: "Draft changes",
      expectedRevision: await draft.store.revision(),
    });
    const { url } = await draft.submitForReview({ title: "New About page" });
    expect(await draft.submitForReview({ title: "Again" })).toEqual({ url });
    await draft.discard();
    const own = context.fake.repo.reviews.find((review) => !review.fork);
    expect(own).toMatchObject({ title: "New About page", state: "closed" });
    expect(context.fake.repo.reviews.filter((review) => review.fork && review.state === "open")).toHaveLength(120);

    // Past every page it reads, it says so rather than answer without the site's own.
    const again = await drafts.create("20261014-abc124");
    await again.store.write([{ path: "content/pages/about.json", content: about("About us") }], {
      message: "Draft changes",
      expectedRevision: await again.store.revision(),
    });
    await again.submitForReview({ title: "Second" });
    for (const fork of forks(2001)) {
      context.fake.repo.reviews.push({
        ...fork,
        branch: "goodfellow-draft-20261014-abc124",
        number: context.fake.repo.reviews.length + 1,
      });
    }
    await expect(again.submitForReview({ title: "Second" })).rejects.toMatchObject({ problem: "no-reviews" });
  });

  it("discards a draft, and refuses names it has already", async () => {
    const { fake, draft, drafts } = await withDraft();
    await expect(drafts.create("20261014-abc123")).rejects.toMatchObject({ problem: "exists" });
    await draft.discard();
    expect(fake.repo.branches.has("goodfellow-draft-20261014-abc123")).toBe(false);
  });
});

describe("editors", () => {
  it("lists the repository's people, and gives someone in the workspace permission to edit", async () => {
    const { fake, backend } = await signedIn({ members: ["helper"] });
    const editors = backend.editors;
    if (!editors) throw new Error("No editors");
    const list = await editors.list();
    expect(list.manage).toBe("yes");
    expect(list.editors).toEqual([expect.objectContaining({ login: "editor", role: "owner", self: true })]);
    // An Admin's own sign-in can change editors, with no owner token.
    await editors.invite("helper", "editor");
    expect(fake.permissions.get("{helper}")?.permission).toBe("write");
    await expect(editors.invite("helper", "editor")).rejects.toMatchObject({ problem: "already" });
    await expect(editors.invite("stranger", "editor")).rejects.toMatchObject({ problem: "not-found" });
    const helper = (await editors.list()).editors.find((editor) => editor.login === "helper");
    if (!helper) throw new Error("No helper");
    await editors.setRole(helper, "owner");
    expect(fake.permissions.get("{helper}")?.permission).toBe("admin");
    await editors.remove(helper);
    expect(fake.permissions.has("{helper}")).toBe(false);
  });

  it("refuses `.` and `..` as editors' ids, which would reach the repository itself", async () => {
    const { backend } = await signedIn();
    const editors = backend.editors;
    if (!editors) throw new Error("No editors");
    for (const id of ["..", ".", ""]) {
      const editor = { id, login: "helper", role: "editor" as const };
      await expect(editors.remove(editor), id).rejects.toMatchObject({ problem: "invalid" });
      await expect(editors.setRole(editor, "owner"), id).rejects.toMatchObject({ problem: "invalid" });
    }
  });

  it("gives permission to the member a name is theirs alone, never to one who chose it as their display name", async () => {
    const { fake, backend } = await signedIn({
      members: [
        { nickname: "maria", displayName: "Maria Lopez" },
        // Anyone in the workspace can choose any display name, someone else's nickname included.
        { nickname: "mallory", displayName: "maria" },
        { nickname: "ana", displayName: "Ana Ruiz" },
        { nickname: "ana2", displayName: "Ana Ruiz" },
      ],
    });
    const editors = backend.editors;
    if (!editors) throw new Error("No editors");
    await editors.invite("maria", "editor");
    expect(fake.permissions.get("{maria}")?.permission).toBe("write");
    expect(fake.permissions.has("{mallory}")).toBe(false);
    await editors.invite("Maria Lopez", "owner").catch(() => undefined);
    expect(fake.permissions.has("{mallory}")).toBe(false);
    // Two members go by the same display name, so neither is chosen.
    await expect(editors.invite("Ana Ruiz", "editor")).rejects.toMatchObject({ problem: "ambiguous" });
    expect(fake.permissions.has("{ana}") || fake.permissions.has("{ana2}")).toBe(false);
    await editors.invite("ana2", "editor");
    expect(fake.permissions.get("{ana2}")?.permission).toBe("write");
  });

  it("won't go by a display name in a workspace too large to read every member of", async () => {
    const crowd = Array.from({ length: 1000 }, (_, at) => `member${String(at).padStart(4, "0")}`);
    const { fake, backend } = await signedIn({
      members: [{ nickname: "aaa-mallory", displayName: "Maria Lopez" }, ...crowd, "maria"],
    });
    const editors = backend.editors;
    if (!editors) throw new Error("No editors");
    // The real Maria Lopez could be among the members past the last page read.
    await expect(editors.invite("Maria Lopez", "editor")).rejects.toMatchObject({ problem: "not-found" });
    expect(fake.permissions.has("{aaa-mallory}")).toBe(false);
    await editors.invite("member0001", "editor");
    expect(fake.permissions.get("{member0001}")?.permission).toBe("write");
  });

  it("asks for an owner token where the sign-in can't see everyone's permissions", async () => {
    const { backend } = await signedIn({
      tokens: { [TOKEN]: { nickname: "editor", permission: "write" } },
    });
    const list = await backend.editors?.list();
    expect(list).toMatchObject({ manage: "no", editors: [expect.objectContaining({ self: true, role: "editor" })] });
    await expect(backend.ownerAccess?.applyToken(TOKEN)).rejects.toMatchObject({ problem: "not-allowed" });
  });
});

describe("updates and scheduled changes", () => {
  it("turns on Pipelines and adds the nightly schedule", async () => {
    const { fake, backend } = await signedIn();
    const { updates } = backend;
    if (!updates) throw new Error("No updates");
    expect(await updates.setup()).toBe("needs-setup");
    await updates.enable?.();
    expect(fake.settings.pipelines).toBe(true);
    expect(fake.schedules.map(({ pattern, cron, branch }) => ({ pattern, cron, branch }))).toEqual([
      { pattern: BITBUCKET_PIPELINE_NAMES.update, cron: BITBUCKET_SCHEDULES.update, branch: "main" },
    ]);
    expect(await updates.setup()).toBe("ready");
  });

  it("puts scheduled changes live at their time, with a schedule pinned to each, and removes those that passed", async () => {
    const { fake, backend } = await signedIn();
    const scheduledBuilds = backend.scheduledBuilds;
    expect(await scheduledBuilds?.timing()).toBe("exact");
    const soon = new Date(Date.now() + 3_600_000);
    soon.setUTCSeconds(0, 0);
    const later = new Date(Date.UTC(soon.getUTCFullYear() + 1, 2, 4, 9, 30));
    // The nightly schedule isn't the admin panel's to remove.
    fake.schedules.push({
      uuid: "{nightly}",
      pattern: BITBUCKET_PIPELINE_NAMES.update,
      branch: "main",
      cron: BITBUCKET_SCHEDULES.update,
      enabled: true,
    });
    await scheduledBuilds?.sync?.([soon, later, new Date(Date.now() - 60_000)]);
    const ours = () =>
      fake.schedules.filter((schedule) => schedule.pattern === BITBUCKET_PIPELINE_NAMES.scheduled).map((s) => s.cron);
    expect(ours()).toEqual([bitbucketCronAt(soon), bitbucketCronAt(later)]);
    expect(bitbucketCronAt(later)).toBe(`0 30 9 4 3 ? ${later.getUTCFullYear()}`);
    expect(bitbucketCronInstant(bitbucketCronAt(later))).toEqual(later);

    // A caller that never knew of the soon one, as when someone else scheduled it since it loaded, leaves it.
    await scheduledBuilds?.sync?.([later], { known: [later] });
    expect(ours()).toEqual([bitbucketCronAt(soon), bitbucketCronAt(later)]);
    await scheduledBuilds?.sync?.([later], { known: [soon, later] });
    expect(ours()).toEqual([bitbucketCronAt(later)]);
    expect(fake.schedules.some((schedule) => schedule.uuid === "{nightly}")).toBe(true);
  });

  it("says when the sign-in can't add schedules, and has changes go live with the nightly update without the pipeline", async () => {
    const { fake, backend } = await signedIn({ tokens: { [TOKEN]: { nickname: "editor", permission: "write" } } });
    await expect(backend.scheduledBuilds?.sync?.([new Date(Date.now() + 3_600_000)])).rejects.toMatchObject({
      problem: "not-allowed",
    });
    fake.commit(
      "bitbucket-pipelines.yml",
      "pipelines:\n  custom:\n    update:\n      - step:\n          script: [npx goodfellow nightly --output x]\n",
    );
    await backend.revision();
    expect(await backend.scheduledBuilds?.timing()).toBe("nightly");
  });

  it("says the setup has no update without the pipelines", async () => {
    const { fake, backend } = await signedIn();
    fake.commit("bitbucket-pipelines.yml", "pipelines: {}\n");
    await backend.revision();
    expect(await backend.updates?.setup()).toBe("missing");
    // An update committed that no step after it publishes is thrown away, even where the lockfile's step publishes.
    fake.commit(
      "bitbucket-pipelines.yml",
      [
        "pipelines:",
        "  branches:",
        "    main:",
        "      - step:",
        "          script: [git am goodfellow-publish.patch]",
        "  custom:",
        "    update:",
        "      - step:",
        "          script: [npx goodfellow update --commit]",
        "    scheduled:",
        "      - step:",
        "          script: [git am goodfellow-publish.patch]",
        "",
      ].join("\n"),
    );
    await backend.revision();
    expect(await backend.updates?.setup()).toBe("missing");
    // Nor where the update pipeline's own publishing step is commented out.
    fake.commit(
      "bitbucket-pipelines.yml",
      [
        "pipelines:",
        "  custom:",
        "    update:",
        "      - step:",
        "          script: [npx goodfellow update --commit]",
        "      - step:",
        "          script:",
        "            # - git am goodfellow-publish.patch",
        "            - echo nothing # git am goodfellow-publish.patch",
        "",
      ].join("\n"),
    );
    await backend.revision();
    expect(await backend.updates?.setup()).toBe("missing");
  });

  it("runs the update with the release asked for, rebuilds, and reads what the last run did from its log", async () => {
    const { fake, backend } = await signedIn({ pipelines: true });
    const updates = backend.updates;
    if (!updates) throw new Error("No updates");
    await updates.start("0.6.0");
    await updates.rebuild?.();
    expect(fake.pipelines.map(({ pattern, variables }) => ({ pattern, variables }))).toEqual([
      { pattern: "update", variables: { GOODFELLOW_UPDATE: "0.6.0" } },
      { pattern: "update", variables: { GOODFELLOW_REBUILD: "true" } },
    ]);
    fake.addUpdateRun(`Installing\n${formatUpdateResult({ state: "updated", from: "0.5.0", to: "0.5.1" })}\n`);
    expect(await updates.lastRun()).toMatchObject({ state: "updated", result: { to: "0.5.1" } });
    // The update was made, but the step that publishes it failed.
    fake.addUpdateRun(formatUpdateResult({ state: "updated", from: "0.5.0", to: "0.5.2" }), "COMPLETED", "FAILED");
    expect(await updates.lastRun()).toMatchObject({ state: "failed" });
    fake.addUpdateRun("", "IN_PROGRESS");
    expect((await updates.lastRun())?.state).toBe("running");
  });

  it("keeps when the site rebuilds overnight in the nightly schedule and a repository variable", async () => {
    const { fake, backend } = await signedIn();
    const nightly = backend.updates?.nightly;
    if (!nightly) throw new Error("No nightly setting");
    expect(await nightly.supported()).toBe(true);
    expect(await nightly.get()).toBeUndefined();
    await backend.updates?.enable?.();
    expect(await nightly.get()).toBe("changed");
    await nightly.set("always");
    expect(fake.variables.get("GOODFELLOW_NIGHTLY")?.value).toBe("always");
    expect(await nightly.get()).toBe("always");
    await nightly.set("off");
    expect(fake.schedules[0]?.enabled).toBe(false);
    expect(fake.variables.has("GOODFELLOW_NIGHTLY")).toBe(false);
    expect(await nightly.get()).toBe("off");
  });
});

describe("plugins' tasks", () => {
  async function request() {
    const keys = await taskKeys();
    return {
      keys,
      sent: { id: newTaskRequestId(), plugin: "goodfellow-plugin-s3", task: "sign", input: "{}", key: keys.publicKey },
    };
  }

  it("runs the task pipeline and reads the sealed answer from its branch, then deletes it", async () => {
    const { fake, backend } = await signedIn({
      pipelines: true,
      tasks: async (given) =>
        JSON.stringify(await sealTaskAnswer({ ok: true, output: "signed" }, given.GOODFELLOW_TASK_KEY ?? "")),
    });
    const { tasks } = backend;
    if (!tasks) throw new Error("No tasks");
    expect(await tasks.supported()).toBe(true);
    expect(await tasks.secretsPlace()).toEqual({
      kind: "bitbucket",
      url: "https://bitbucket.org/parish/site/admin/pipelines/repository-variables",
    });
    const { keys, sent } = await request();
    const answer = await tasks.run(sent);
    expect(await openTaskAnswer(answer, keys.privateKey)).toEqual({ ok: true, output: "signed" });
    expect(fake.pipelines[0]?.variables).toMatchObject({
      GOODFELLOW_TASK_REQUEST: sent.id,
      GOODFELLOW_TASK_NAME: "sign",
    });
    expect(fake.repo.branches.has(`${TASK_BRANCH_PREFIX}${sent.id}`)).toBe(false);
  });

  it("says when the task couldn't run, or the site doesn't run Pipelines", async () => {
    const { backend, fake } = await signedIn({ pipelines: true });
    const { sent } = await request();
    await expect(backend.tasks?.run(sent)).rejects.toMatchObject({ problem: "failed" });
    fake.settings.pipelines = false;
    await expect(backend.tasks?.run(sent)).rejects.toMatchObject({ problem: "missing" });
  });
});

describe("a repository of content only", () => {
  it("publishes content, and never the site's code", async () => {
    const fake = fakeBitbucket({ repo: "parish/site", files: FILES });
    const host = bitbucket({ repo: "parish/site", contentOnly: true, fetch: fake.fetch, storage: {} });
    const backend = await host.signInWithToken(TOKEN, false);
    expect(backend.contentOnly).toBe(true);
    expect(backend.updates).toBeUndefined();
    await expect(
      backend.write([{ path: "blocks/x.tsx", content: "" }], {
        message: "Code",
        expectedRevision: await backend.revision(),
      }),
    ).rejects.toBeInstanceOf(CodeChangeError);
  });

  it("follows the code repository's version, with the same sign-in, where the config names it", async () => {
    const fake = fakeBitbucket({
      repo: "parish/site-content",
      files: FILES,
      tokens: { [TOKEN]: { nickname: "editor" }, "content-token": { nickname: "content", access: true } },
    });
    fake.addRepo("parish/site", {
      "package.json": JSON.stringify({ dependencies: { "@goodfellow-cms/react": "0.5.0" } }),
    });
    const host = () =>
      bitbucket({
        repo: "parish/site-content",
        contentOnly: true,
        code: "parish/site",
        fetch: fake.fetch,
        storage: {},
      });
    const backend = await host().signInWithToken(TOKEN, false);
    const updates = backend.updates;
    expect(updates?.code?.repo).toBe("parish/site");
    expect(updates?.code?.webUrl).toBe("https://bitbucket.org/parish/site");
    expect(await updates?.code?.read("package.json")).toContain("0.5.0");
    // The code repository has no update pipeline of its own: Vercel rebuilds the site, as on GitHub and GitLab.
    expect(await updates?.setup()).toBe("missing");

    // A repository access token reaches only the content repository.
    const tokenBackend = await host().signInWithToken("content-token", false);
    expect(await tokenBackend.updates?.setup()).toBe("no-access");
  });
});

describe("on a full-stack site's server", () => {
  it("asks a token that renews itself for a new one where Bitbucket refuses it, and a plain one only once", async () => {
    const fake = fakeBitbucket({
      repo: "parish/site",
      files: FILES,
      tokens: { "site-token": { nickname: "site", access: true } },
    });
    const asked: unknown[] = [];
    const token = async (request?: { refresh?: boolean }) => {
      asked.push(request);
      return request?.refresh ? "site-token" : "expired-token";
    };
    const server = bitbucket({ repo: "parish/site", fetch: fake.fetch }).server?.({ token });
    expect(await server?.revision()).toBeTruthy();
    expect(asked.slice(0, 2)).toEqual([undefined, { refresh: true }]);

    const plain = bitbucket({ repo: "parish/site", fetch: fake.fetch }).server?.({ token: "expired-token" });
    await expect(plain?.revision()).rejects.toBeInstanceOf(SignInError);
  });

  it("reads the revision a browser loaded, and publishes in the editor's name", async () => {
    const fake = fakeBitbucket({
      repo: "parish/site",
      files: FILES,
      tokens: { "site-token": { nickname: "site", access: true } },
    });
    const server = bitbucket({ repo: "parish/site", fetch: fake.fetch }).server?.({ token: "site-token" });
    if (!server) throw new Error("No server");
    const loaded = await server.revision();
    fake.commit("content/pages/index.json", "{}");
    const backend = await server.at(loaded, { name: "Ana Editor", email: "ana@example.org" });
    expect(await backend.read("content/pages/index.json")).toBe(FILES["content/pages/index.json"]);
    await expect(
      backend.write([{ path: "content/pages/index.json", content: "{}\n" }], {
        message: "Mine",
        expectedRevision: loaded,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
    const current = await bitbucket({ repo: "parish/site", fetch: fake.fetch })
      .server?.({ token: "site-token" })
      .revision();
    const author = await server.at(current ?? "", { name: "Ana Editor", email: "ana@example.org" });
    const { revision } = await author.write([{ path: "content/pages/about.json", content: "{}\n" }], {
      message: "About",
      expectedRevision: current ?? "",
    });
    expect(fake.commitAuthors.get(revision)).toBe("Ana Editor <ana@example.org>");
    // Nothing in the name ends it early.
    const odd = await server.at(revision, { name: "Ana <other@example.org>\nX", email: "ana@example.org" });
    const next = await odd.write([{ path: "content/pages/news.json", content: "{}\n" }], {
      message: "News",
      expectedRevision: revision,
    });
    expect(fake.commitAuthors.get(next.revision)).toBe("Ana other@example.org X <ana@example.org>");
  });

  it("writes a commit's author with only a name Bitbucket reads as one, and an email address", () => {
    expect(rawAuthor({ name: "Ana Editor", email: "ana@example.org" })).toBe("Ana Editor <ana@example.org>");
    expect(rawAuthor({ name: "Ana>\r\n<b", email: " ana@example.org " })).toBe("Ana b <ana@example.org>");
    expect(rawAuthor({ name: "", email: "ana@example.org" })).toBe("ana@example.org <ana@example.org>");
    expect(rawAuthor({ name: "Ana", email: "ana@example.org> <b@example.org" })).toBeUndefined();
    expect(rawAuthor({ name: "Ana", email: "not an address" })).toBeUndefined();
    // Control characters, C1's too, never reach the author: taken out of the name, refused in the email address.
    expect(rawAuthor({ name: "Ana\u0085Editor\u009b", email: "ana@example.org" })).toBe("Ana Editor <ana@example.org>");
    expect(rawAuthor({ name: "Ana", email: "ana\u0000@example.org" })).toBeUndefined();
    expect(rawAuthor({ name: "Ana", email: "ana@example\u001b.org" })).toBeUndefined();
    expect(rawAuthor({ name: "Ana", email: "ana@example\u0085.org" })).toBeUndefined();
  });
});

/** The fake's fetch, refusing every request whose address matches. */
function refusing(fetch: typeof globalThis.fetch, address: RegExp): typeof globalThis.fetch {
  return async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!address.test(url)) return fetch(input, init);
    return new Response('{"message":"Server Error"}', { status: 500, headers: { "content-type": "application/json" } });
  };
}

describe("creating a repository", () => {
  it("says which repository it made as soon as Bitbucket has made it, before its files can fail", async () => {
    const fake = fakeBitbucket({ repo: "parish/site" });
    const account = await bitbucketSetup({ fetch: refusing(fake.fetch, /\/src$/) }).signInWithToken(TOKEN);
    const [owner] = await account.owners();
    if (!owner) throw new Error("No owner");
    const made: string[] = [];
    await expect(
      account.createSite(
        { owner, name: "broker", private: false, pages: false, files: [], message: "Add the token broker" },
        undefined,
        (repo) => made.push(repo),
      ),
    ).rejects.toThrow();
    expect(fake.created.has("editor/broker")).toBe(true);
    expect(made).toEqual(["editor/broker"]);
  });

  it("creates it with every file in its first commit, on main", async () => {
    const fake = fakeBitbucket({ repo: "parish/site" });
    const account = await bitbucketSetup({ fetch: fake.fetch }).signInWithToken(TOKEN);
    const [owner] = await account.owners();
    if (!owner) throw new Error("No owner");
    expect(owner).toMatchObject({ path: "editor", kind: "personal" });
    expect(await account.isAvailable(owner, "broker")).toBe(true);
    // Only a repository's name, never one that would reach another of Bitbucket's addresses.
    for (const name of ["..", "x/../../../user", "x?y"]) {
      await expect(account.isAvailable(owner, name)).rejects.toMatchObject({ problem: "name-invalid" });
    }
    // Nor a workspace that would, which creates nothing.
    const asked = fake.created.size;
    for (const path of ["..", "../user", "editor/x"]) {
      await expect(
        account.createSite({
          owner: { ...owner, path },
          name: "broker",
          private: false,
          pages: false,
          files: [],
          message: "x",
        }),
      ).rejects.toMatchObject({ problem: "name-invalid" });
    }
    expect(fake.created.size).toBe(asked);
    const created = await account.createSite({
      owner,
      name: "broker",
      private: false,
      pages: false,
      files: [{ path: "site/broker.json", content: "{}\n" }],
      message: "Add the token broker",
    });
    expect(created).toMatchObject({ repo: "editor/broker", warnings: [] });
    expect(fake.created.get("editor/broker")?.repo.files("main").get("site/broker.json")).toBe("{}\n");
    expect(await account.isAvailable(owner, "broker")).toBe(false);
    await expect(
      account.createSite({ owner, name: "broker", private: false, pages: false, files: [], message: "Again" }),
    ).rejects.toMatchObject({ problem: "name-taken" });
  });
});
