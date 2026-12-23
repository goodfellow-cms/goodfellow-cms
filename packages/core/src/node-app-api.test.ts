import { describe, expect, it, vi } from "vitest";
import { APP_API_HEADER, type AppEditor, isSettingsPath } from "./app-api.js";
import type { CollectionSource, SourcedItem } from "./content/collection-sources.js";
import type { OwnersOnlyFields } from "./content/owners-only.js";
import { ConflictError, type FileChange, PartlyPublishedError } from "./content/store.js";
import type { EarlyInstallCheck } from "./early-installs.js";
import { type CommitAuthor, encodeBase64Bytes, GitApiError, type GitBackend, type ServerGit } from "./git.js";
import { appApi as nodeAppApi } from "./node-app-api.js";
import { nodeProvenance } from "./node-provenance.js";
import { newTaskRequestId, PluginTaskError, type PluginTaskRequest, taskInputParts, taskKeys } from "./plugin-tasks.js";
import type { PluginServerEditor } from "./plugins.js";
import { type AppApiOptions, appApi, type PublishedChanges } from "./server-app-api.js";
import { FakeRepo, fakeFileBytes, fakePlugins, fakeVerifier } from "./testing.js";

const FILES = {
  "content/site.json": '{"version":1,"title":"St. Joseph"}',
  "content/pages/index.json": '{"version":1,"data":{"root":{"props":{}},"content":[]}}',
  "public/media/logo.png": new Uint8Array([1, 2, 3]),
  "package.json": '{"name":"secret"}',
  "content/collections/jobs/_collection.json":
    '{"version":1,"name":"Jobs","entryName":"Job","path":"/jobs/{slug}","fields":[{"name":"title","label":"Title","type":"text"}]}',
};

/** The repository as a server reaches it, over a fake one, recording who each commit names. */
function fakeServerGit(repo: FakeRepo) {
  const authors = new Map<string, CommitAuthor>();
  const opened: string[] = [];
  const reviews: {
    from?: string;
    changes: FileChange[];
    title: string;
    author?: string;
    reviewers?: readonly string[];
  }[] = [];
  const taskRuns: { request: PluginTaskRequest; author?: string }[] = [];
  const backend = (revision: string, author?: CommitAuthor): GitBackend => {
    const text = (path: string) => {
      const file = repo.files(revision).get(path);
      return file === undefined ? undefined : new TextDecoder().decode(fakeFileBytes(file));
    };
    return {
      user: { login: author?.name ?? "site" },
      revision: async () => repo.head(),
      latestRevision: async () => repo.head(),
      read: async (path) => text(path),
      readBytes: async (path) => {
        const file = repo.files(revision).get(path);
        return file === undefined ? undefined : fakeFileBytes(file);
      },
      list: async (dir) => [...repo.files(revision).keys()].filter((path) => path.startsWith(`${dir}/`)).sort(),
      async write(changes: FileChange[], { message, expectedRevision }) {
        if (repo.head() !== expectedRevision) throw new ConflictError();
        const sha = repo.commit(changes, message, { author: author?.name });
        if (author) authors.set(sha, author);
        return { revision: sha };
      },
      changedPaths: async (from, to) => repo.changedPaths(from, to),
      deployStatus: async () => ({ state: "live" }),
      history: async (path) =>
        repo.history(path, revision).map((commit) => ({
          revision: commit.sha,
          date: commit.date,
          message: commit.message,
          ...(commit.author && { author: commit.author }),
        })),
      readAt: async (path, at) => {
        const file = repo.files(at).get(path);
        return file === undefined ? undefined : new TextDecoder().decode(fakeFileBytes(file));
      },
      filesAt: (at) => backend(at),
      signOut: () => {},
      tasks: {
        supported: async () => true,
        secretsPlace: async () => ({
          kind: "github",
          url: "https://github.com/parish/site/settings/secrets/actions/new",
        }),
        async run(request) {
          taskRuns.push({ request, ...(author && { author: author.name }) });
          if (request.task === "slow") throw new PluginTaskError("timeout", "The workflow didn't answer.");
          return `sealed for ${request.id}`;
        },
      },
      drafts: {
        async create(_name, options) {
          const review: (typeof reviews)[number] = {
            ...(options?.from && { from: options.from }),
            changes: [],
            title: "",
          };
          return {
            name: _name,
            store: {
              ...backend(options?.from ?? repo.head(), author),
              revision: async () => "draft",
              async write(changes: FileChange[]) {
                review.changes.push(...changes);
                return { revision: "draft-2" };
              },
            },
            changes: async () => review.changes,
            paths: async () => review.changes.map((change) => change.path),
            publish: async () => ({ revision: "" }),
            async submitForReview({ title, reviewers }) {
              reviews.push({
                ...review,
                title,
                ...(author && { author: author.name }),
                ...(reviewers && { reviewers }),
              });
              return { url: "https://github.example/parish/site/pull/1" };
            },
            discard: async () => {},
          };
        },
        open: async () => {
          throw new Error("no drafts");
        },
        list: async () => [],
        reviews: async () => [],
      },
    };
  };
  const git: ServerGit = {
    revision: async () => repo.head(),
    at: async (revision, author) => {
      opened.push(revision);
      return backend(revision, author);
    },
  };
  return { git, authors, opened, reviews, taskRuns };
}

const ALICE: AppEditor = { login: "alice", name: "Alice Editor", email: "alice@example.org", role: "editor" };
const OWEN: AppEditor = { ...ALICE, login: "owen", name: "Owen Owner", email: "owen@example.org", role: "owner" };

function setup(
  editor: AppEditor | null | false = ALICE,
  {
    contentOnly = false,
    codeChanges,
    ownersOnly,
    provenance,
    onPublish,
    sources,
  }: {
    sources?: AppApiOptions["sources"];
    contentOnly?: boolean;
    codeChanges?: "review" | "publish";
    ownersOnly?: OwnersOnlyFields;
    provenance?: EarlyInstallCheck;
    onPublish?: AppApiOptions["onPublish"];
  } = {},
) {
  const repo = new FakeRepo(FILES);
  const server = fakeServerGit(repo);
  const errors: unknown[] = [];
  let signedIn = editor;
  const api = appApi({
    git: contentOnly ? { ...server.git, contentOnly } : server.git,
    authorize: () => signedIn,
    signIn: "/sign-in?next=/admin/",
    signOut: "/sign-out",
    onError: (error) => errors.push(error),
    ...(codeChanges && { codeChanges }),
    ...(ownersOnly && { ownersOnly }),
    ...(provenance && { provenance }),
    ...(onPublish && { onPublish }),
    ...(sources && { sources }),
  });
  const call = (endpoint: string, init: RequestInit & { query?: Record<string, string> } = {}) => {
    const url = new URL(`https://parish.example/api/goodfellow/${endpoint}`);
    for (const [key, value] of Object.entries(init.query ?? {})) url.searchParams.set(key, value);
    return api(
      new Request(url, {
        ...init,
        headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin", ...init.headers },
      }),
      endpoint,
    );
  };
  const post = (endpoint: string, body: unknown) =>
    call(endpoint, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  return {
    api,
    repo,
    ...server,
    errors,
    call,
    post,
    signIn: (next: AppEditor | null | false) => {
      signedIn = next;
    },
  };
}

describe("appApi", () => {
  it("stops reading a body once it's too large, whatever its length says", async () => {
    const { call } = setup();
    let sent = 0;
    const piece = new Uint8Array(1024 * 1024);
    const body = new ReadableStream<Uint8Array>({
      pull(controller) {
        sent++;
        controller.enqueue(piece);
      },
    });
    const answer = await call("files", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body,
      duplex: "half",
    } as RequestInit);
    expect(answer.status).toBe(400);
    expect(await answer.json()).toMatchObject({ message: "That's too large." });
    expect(sent).toBeLessThan(100);
  });

  it("answers a body that's too large without waiting on a clone of the request nobody reads", async () => {
    const { api } = setup();
    const piece = new Uint8Array(1024 * 1024);
    const request = new Request("https://parish.example/api/goodfellow/files", {
      method: "POST",
      headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin", "content-type": "application/json" },
      body: new ReadableStream<Uint8Array>({
        pull(controller) {
          controller.enqueue(piece);
        },
      }),
      duplex: "half",
    } as RequestInit);
    const kept = request.clone();
    const answer = await api(request, "files");
    expect(answer.status).toBe(400);
    await kept.body?.cancel();
  });

  it("asks for an object where a body is JSON but no object", async () => {
    const { call } = setup();
    for (const body of ["null", "[]", "42"]) {
      const answer = await call("files", { method: "POST", headers: { "content-type": "application/json" }, body });
      expect(answer.status).toBe(400);
      expect(await answer.json()).toMatchObject({ message: "Send an object." });
    }
  });

  it("says who's signed in, or where to sign in", async () => {
    const { call, signIn } = setup();
    expect(await (await call("session")).json()).toEqual({
      signedIn: true,
      user: { login: "alice", name: "Alice Editor" },
      role: "editor",
      ai: [],
      codeReview: true,
      signOut: "/sign-out",
    });
    signIn(null);
    expect(await (await call("session/")).json()).toEqual({
      signedIn: false,
      signIn: "/sign-in?next=/admin/",
      signOut: "/sign-out",
    });
    signIn(false);
    expect(await (await call("session")).json()).toMatchObject({ signedIn: false, notAllowed: true });
  });

  it("gives the items of collections with a source to people signed in to edit, and nothing of the source's failures", async () => {
    const items = [{ slug: "welder", fields: { title: "Welder" } }];
    // What the collection's fields don't name, and items a file couldn't hold, stay on the server.
    const rows = [
      { slug: "welder", fields: { title: "Welder", applicant: "ann@example.org" } },
      { slug: "big", fields: { title: 1n } },
    ] as unknown as SourcedItem[];
    let failing = false;
    const { call, signIn, errors } = setup(ALICE, {
      sources: {
        jobs: {
          items: async () => {
            if (failing) throw new Error("password authentication failed for user jobs");
            return rows;
          },
        },
      },
    });
    const answer = await call("collections/jobs/items");
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ items });
    expect((await call("collections/news/items")).status).toBe(404);
    expect((await call("collections/constructor/items")).status).toBe(404);
    // Asked with the settings a publish would give the collection, for its checks, which only owners change.
    const proposed = {
      version: 1,
      name: "Jobs",
      entryName: "Job",
      path: "/jobs/{slug}",
      fields: [
        { name: "title", label: "Title", type: "text" },
        { name: "applicant", label: "Applicant", type: "text" },
      ],
    };
    const asking = (body: unknown) =>
      call("collections/jobs/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
      });
    expect((await asking({ settings: proposed })).status).toBe(403);
    signIn(OWEN);
    expect(await (await asking({ settings: proposed })).json()).toEqual({
      items: [{ slug: "welder", fields: { title: "Welder", applicant: "ann@example.org" } }],
    });
    expect((await asking({ settings: { name: "Jobs" } })).status).toBe(400);
    signIn(ALICE);
    failing = true;
    const failed = await call("collections/jobs/items");
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("password");
    expect(errors).toHaveLength(1);
    signIn(null);
    expect((await call("collections/jobs/items")).status).toBe(401);
    // Without sources, there's nothing to give, nor for a collection the site has no settings for.
    expect((await setup().call("collections/jobs/items")).status).toBe(404);
    const unset = setup(ALICE, { sources: { events: { items: async () => items } } });
    expect((await unset.call("collections/events/items")).status).toBe(404);
  });

  it("asks no source for a collection whose settings aren't published, and refuses a body that isn't an object", async () => {
    const asked = vi.fn(async (): Promise<SourcedItem[]> => {
      throw new Error("The events system didn't answer.");
    });
    const { call, signIn, errors } = setup(ALICE, { sources: { events: { items: asked } } });
    // Only a draft has its settings: it isn't published, whether or not its system answers, and that's not asked.
    expect((await call("collections/events/items")).status).toBe(404);
    expect(asked).not.toHaveBeenCalled();
    expect(errors).toHaveLength(0);
    signIn(OWEN);
    for (const body of ["null", "1", '"settings"']) {
      const answer = await call("collections/events/items", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body,
      });
      expect(answer.status).toBe(400);
    }
    expect(asked).not.toHaveBeenCalled();
  });

  it("makes sources given as a function only when their items are asked for, failing only that", async () => {
    const make = vi.fn((): CollectionSource => {
      throw new Error("JOBS_DATABASE_URL isn't set");
    });
    const { call, errors } = setup(ALICE, { sources: make });
    expect(await (await call("session")).json()).toMatchObject({ signedIn: true });
    expect((await call("revision")).status).toBe(200);
    expect(make).not.toHaveBeenCalled();
    const failed = await call("collections/jobs/items");
    expect(failed.status).toBe(502);
    expect(await failed.text()).not.toContain("JOBS_DATABASE_URL");
    expect(errors).toHaveLength(1);
    const items = [{ slug: "welder", fields: { title: "Welder" } }];
    const working = setup(ALICE, { sources: (id) => (id === "jobs" ? { items: async () => items } : undefined) });
    expect(await (await working.call("collections/jobs/items")).json()).toEqual({ items });
    expect((await working.call("collections/news/items")).status).toBe(404);
  });

  it("never writes code to a repository that holds only the site's content", async () => {
    const { call, post, repo } = setup(OWEN, { contentOnly: true });
    expect(await (await call("session")).json()).toMatchObject({ signedIn: true, contentOnly: true });
    const response = await post("write", {
      changes: [{ path: "blocks/installed/index.ts", content: "export {};" }],
      message: "Add a block",
      expectedRevision: repo.head(),
    });
    expect(response.status).toBe(400);
    expect(repo.files(repo.head()).has("blocks/installed/index.ts")).toBe(false);

    const saved = await post("write", {
      changes: [{ path: "content/pages/about.json", content: "{}" }],
      message: "Add About",
      expectedRevision: repo.head(),
    });
    expect(saved.status).toBe(200);
  });

  it("answers nothing else to people who aren't signed in or allowed", async () => {
    const { call, signIn } = setup(null);
    expect((await call("revision")).status).toBe(401);
    signIn(false);
    const response = await call("revision");
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: "not-allowed" });
  });

  it("refuses requests another site could have made", async () => {
    const { call } = setup();
    expect((await call("revision", { headers: { [APP_API_HEADER]: "" } })).status).toBe(403);
    expect((await call("revision", { headers: { "sec-fetch-site": "cross-site" } })).status).toBe(403);
    expect((await call("revision", { headers: { "sec-fetch-site": "same-site" } })).status).toBe(403);
    // Without Sec-Fetch-Site, the origin must be the site's own.
    const noFetchSite = (origin: string) =>
      appApi({ git: setup().git, authorize: () => ALICE, signIn: "/" })(
        new Request("https://parish.example/api/goodfellow/revision", {
          headers: { [APP_API_HEADER]: "1", origin },
        }),
        "revision",
      );
    expect((await noFetchSite("https://evil.example")).status).toBe(403);
    expect((await noFetchSite("https://parish.example")).status).toBe(200);
  });

  it("reads the revision the browser loaded, even after someone publishes", async () => {
    const { call, repo } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    repo.write("content/site.json", '{"version":1,"title":"Changed"}');
    const file = await call("file", { query: { path: "content/site.json", revision } });
    expect(await file.json()).toEqual({ content: FILES["content/site.json"] });
    const bytes = await call("file", { query: { path: "public/media/logo.png", revision, as: "bytes" } });
    expect(await bytes.json()).toEqual({ base64: encodeBase64Bytes(new Uint8Array([1, 2, 3])) });
    const missing = await call("file", { query: { path: "content/menus.json", revision } });
    expect(missing.status).toBe(404);
    const files = await call("files", { query: { dir: "content/pages", revision } });
    expect(await files.json()).toEqual({ files: ["content/pages/index.json"] });
  });

  it("keeps one backend for each revision read, rather than one for each file", async () => {
    const { call, opened } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    await call("file", { query: { path: "content/site.json", revision } });
    await call("file", { query: { path: "content/pages/index.json", revision } });
    await call("files", { query: { dir: "content", revision } });
    expect(opened).toEqual([revision]);
  });

  it("reads several files at once", async () => {
    const { call, post } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const response = await post("files", { revision, paths: ["content/site.json", "content/menus.json"] });
    expect(await response.json()).toEqual({ files: { "content/site.json": FILES["content/site.json"] } });
  });

  it("reads and lists only the folders the admin panel edits", async () => {
    const { call, post } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    for (const path of ["package.json", "../content/site.json", "content/../package.json", "/etc/passwd"]) {
      expect((await call("file", { query: { path, revision } })).status).toBe(400);
      expect((await call("version", { query: { path, revision } })).status).toBe(400);
    }
    expect((await call("files", { query: { dir: "", revision } })).status).toBe(400);
    expect((await call("files", { query: { dir: "src", revision } })).status).toBe(400);
    expect((await post("files", { revision, paths: ["package.json"] })).status).toBe(400);
    expect((await call("file", { query: { path: "content/site.json", revision: "main" } })).status).toBe(400);
  });

  it("publishes in the editor's name, and refuses to save over someone else's change", async () => {
    const { call, post, repo, authors } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const saved = await post("write", {
      changes: [
        { path: "content/pages/about.json", content: "{}" },
        { path: "public/media/photo.png", base64: encodeBase64Bytes(new Uint8Array([9])) },
      ],
      message: "Add About",
      expectedRevision: revision,
    });
    const { revision: next } = (await saved.json()) as { revision: string };
    expect(authors.get(next)).toEqual({ name: "Alice Editor", email: "alice@example.org" });
    expect([...fakeFileBytes(repo.files().get("public/media/photo.png") ?? "")]).toEqual([9]);

    const late = await post("write", {
      changes: [{ path: "content/pages/index.json", content: "{}" }],
      message: "Late",
      expectedRevision: revision,
    });
    expect(late.status).toBe(409);
  });

  it("tells the site what each publish changed, and who published it, once it's published", async () => {
    const published: PublishedChanges[] = [];
    const { call, post, repo } = setup(ALICE, {
      onPublish: (changes) => {
        // Called once the commit is on the branch, before the editor hears it worked.
        expect(repo.head()).toBe(changes.revision);
        published.push(changes);
      },
    });
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const saved = await post("write", {
      changes: [
        { path: "content/pages/about.json", content: "{}" },
        { path: "content/pages/index.json", delete: true },
      ],
      message: "Add About",
      expectedRevision: revision,
    });
    const { revision: next } = (await saved.json()) as { revision: string };
    expect(published).toEqual([
      { paths: ["content/pages/about.json", "content/pages/index.json"], editor: ALICE, revision: next },
    ]);
    // Nothing is published, so nothing is said, for a save that's refused.
    await post("write", {
      changes: [{ path: "content/site.json", content: "{}" }],
      message: "No",
      expectedRevision: next,
    });
    await post("write", {
      changes: [{ path: "content/pages/a.json", content: "{}" }],
      message: "Late",
      expectedRevision: revision,
    });
    expect(published).toHaveLength(1);
  });

  it("still says a publish worked when the site's hook fails, and passes the failure on", async () => {
    const failure = new Error("The cache couldn't be reached.");
    const { call, post, errors } = setup(ALICE, {
      onPublish: async () => {
        throw failure;
      },
    });
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const saved = await post("write", {
      changes: [{ path: "content/pages/about.json", content: "{}" }],
      message: "Add About",
      expectedRevision: revision,
    });
    expect(saved.status).toBe(200);
    expect(errors).toEqual([failure]);
  });

  it("tells the site about a save the branch kept though it couldn't be taken back", async () => {
    const repo = new FakeRepo(FILES);
    const server = fakeServerGit(repo);
    const published: PublishedChanges[] = [];
    const kept = "c".repeat(40);
    const api = appApi({
      git: {
        revision: server.git.revision,
        at: async (revision, author) => {
          const backend = await server.git.at(revision, author);
          return {
            ...backend,
            write: async (_changes, { message }) => {
              // Only GitLab knows the commit it couldn't revert; without one there's nothing to name.
              throw new PartlyPublishedError("Kept on the branch.", message === "Known" ? kept : undefined);
            },
          };
        },
      },
      authorize: () => ALICE,
      signIn: "/sign-in",
      signOut: "/sign-out",
      onError: () => {},
      onPublish: (changes) => {
        published.push(changes);
      },
    });
    const save = async (message: string) =>
      api(
        new Request("https://parish.example/api/goodfellow/write", {
          method: "POST",
          headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin", "content-type": "application/json" },
          body: JSON.stringify({
            changes: [{ path: "content/pages/about.json", content: "{}" }],
            message,
            expectedRevision: repo.head(),
          }),
        }),
        "write",
      );
    const known = await save("Known");
    // The editor still checks the site's history before saving again.
    expect(known.status).toBe(502);
    expect(await known.json()).toEqual({ error: "partly-published" });
    expect(published).toEqual([{ paths: ["content/pages/about.json"], editor: ALICE, revision: kept }]);
    const unknown = await save("Unknown");
    expect(unknown.status).toBe(502);
    expect(published).toHaveLength(1);
  });

  it("still says to check the site's history when the site's hook and its reporting fail", async () => {
    const repo = new FakeRepo(FILES);
    const server = fakeServerGit(repo);
    const api = appApi({
      git: {
        revision: server.git.revision,
        at: async (revision, author) => ({
          ...(await server.git.at(revision, author)),
          write: async () => {
            throw new PartlyPublishedError("Kept on the branch.", "c".repeat(40));
          },
        }),
      },
      authorize: () => ALICE,
      signIn: "/sign-in",
      signOut: "/sign-out",
      onError: () => {
        throw new Error("The log couldn't be written.");
      },
      onPublish: async () => {
        throw new Error("The cache couldn't be reached.");
      },
    });
    const response = await api(
      new Request("https://parish.example/api/goodfellow/write", {
        method: "POST",
        headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin", "content-type": "application/json" },
        body: JSON.stringify({
          changes: [{ path: "content/pages/about.json", content: "{}" }],
          message: "Known",
          expectedRevision: repo.head(),
        }),
      }),
      "write",
    );
    expect(await response.json()).toEqual({ error: "partly-published" });
  });

  it("publishes only on top of the live branch, whatever revision the browser names", async () => {
    // As GitHub does: a commit that follows on from the branch moves it, so a parent ahead of it, such as a commit
    // waiting for review, would be published with the save.
    const repo = new FakeRepo(FILES);
    const server = fakeServerGit(repo);
    const opened: string[] = [];
    const api = appApi({
      git: {
        revision: server.git.revision,
        at: async (revision, author) => {
          opened.push(revision);
          const backend = await server.git.at(revision, author);
          return { ...backend, write: async () => ({ revision: "f".repeat(40) }) };
        },
      },
      authorize: () => ALICE,
      signIn: "/sign-in",
      signOut: "/sign-out",
      onError: () => {},
    });
    const ahead = "a".repeat(40);
    const response = await api(
      new Request("https://parish.example/api/goodfellow/write", {
        method: "POST",
        headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin", "content-type": "application/json" },
        body: JSON.stringify({
          changes: [{ path: "content/pages/about.json", content: "{}" }],
          message: "About",
          expectedRevision: ahead,
        }),
      }),
      "write",
    );
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({ error: "conflict" });
    expect(opened).not.toContain(ahead);
  });

  it("lets only owners change settings, whatever the browser sends", async () => {
    const { call, post, signIn } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const settings = { changes: [{ path: "content/site.json", content: "{}" }], message: "Retitle" };
    const refused = await post("write", { ...settings, expectedRevision: revision });
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "owners-only" });
    const outside = await post("write", {
      changes: [{ path: "package.json", content: "{}" }],
      message: "Sneaky",
      expectedRevision: revision,
    });
    expect(outside.status).toBe(400);

    signIn(OWEN);
    expect((await post("write", { ...settings, expectedRevision: revision })).status).toBe(200);
  });

  it("lets only owners change settings blocks mark as theirs", async () => {
    const ownersOnly: OwnersOnlyFields = { "custom-html": { fields: ["sanitize"], defaults: { sanitize: true } } };
    const { call, post, signIn } = setup(ALICE, { ownersOnly });
    // As the admin panel saves it: with the block's starting value, unless a test says it's left out.
    const page = (sanitize: boolean | null | "left out" = true, html = "<p>Hi</p>") =>
      JSON.stringify({
        version: 1,
        data: {
          root: { props: { title: "About" } },
          content: [
            { type: "custom-html", props: { id: "html-1", html, ...(sanitize !== "left out" && { sanitize }) } },
          ],
        },
      });
    const write = async (content: string) => {
      const { revision } = (await (await call("revision")).json()) as { revision: string };
      return post("write", {
        changes: [{ path: "content/pages/about.json", content }],
        message: "Edit About",
        expectedRevision: revision,
      });
    };

    expect((await write(page())).status).toBe(200);
    expect((await write(page(true, "<p>Hello</p>"))).status).toBe(200);
    // Left out, the setting is its starting value, as pages draw it, so a block saved without it can be edited.
    expect((await write(page("left out", "<p>Saved without it</p>"))).status).toBe(200);
    expect((await write(page("left out", "<p>Edited without it</p>"))).status).toBe(200);
    // null is a value of its own, which pages draw as it's saved.
    expect((await write(page(null, "<script>alert(1)</script>"))).status).toBe(403);
    const refused = await write(page(false, "<script>alert(1)</script>"));
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: "owners-only", paths: ["content/pages/about.json"] });

    signIn(OWEN);
    expect((await write(page(false))).status).toBe(200);
    signIn(ALICE);
    // The owner's block used as written is theirs whole: its HTML would run as the editor wrote it.
    expect((await write(page(false, "<p>Changed</p>"))).status).toBe(403);
    expect((await write(page(true))).status).toBe(403);
    expect((await write(page("left out", "<p>Changed</p>"))).status).toBe(403);
    // Sent as bytes, the page is read all the same.
    signIn(OWEN);
    expect((await write(page())).status).toBe(200);
    signIn(ALICE);
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const bytes = await post("write", {
      changes: [
        {
          path: "content/pages/about.json",
          base64: encodeBase64Bytes(new TextEncoder().encode(page(false, "<script>x</script>"))),
        },
      ],
      message: "Edit About",
      expectedRevision: revision,
    });
    expect(bytes.status).toBe(403);
  });

  it("lets only owners change who a page is for", async () => {
    const { call, post, signIn } = setup();
    const page = (visibility?: string, title = "About") =>
      JSON.stringify({
        version: 1,
        data: { root: { props: { title, ...(visibility && { visibility }) } }, content: [] },
      });
    const write = async (content: string, path = "content/pages/about.json") => {
      const { revision } = (await (await call("revision")).json()) as { revision: string };
      return post("write", { changes: [{ path, content }], message: "Edit", expectedRevision: revision });
    };

    expect((await write(page())).status).toBe(200);
    expect((await write(page("everyone", "About us"))).status).toBe(200);
    const members = await write(page("members"));
    expect(members.status).toBe(403);
    expect(await members.json()).toEqual({ error: "owners-only", paths: ["content/pages/about.json"] });
    expect((await write(page("members"), "content/pages/new.json")).status).toBe(403);

    signIn(OWEN);
    expect((await write(page("members"))).status).toBe(200);
    signIn(ALICE);
    expect((await write(page("members", "Members' about"))).status).toBe(200);
    // Nor in another spelling, which would replace it where the repository is checked out on Windows or macOS.
    for (const path of ["content/PAGES/about.json", "content/pages/ABOUT.json", "content/pages./about.json"]) {
      const spelled = await write(page("everyone"), path);
      expect(spelled.status, path).toBe(403);
      expect(await spelled.json(), path).toEqual({ error: "owners-only" });
    }
    // Making it public again publishes it to everyone, however the page is sent.
    expect((await write(page())).status).toBe(403);
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const bytes = await post("write", {
      changes: [{ path: "content/pages/about.json", base64: encodeBase64Bytes(new TextEncoder().encode(page())) }],
      message: "Edit",
      expectedRevision: revision,
    });
    expect(bytes.status).toBe(403);
    const review = await post("review", {
      changes: [{ path: "content/pages/about.json", content: page() }],
      title: "Public",
      from: revision,
    });
    expect(review.status).toBe(403);
    // Nor can it be taken away and published again for everyone: deleting a members' page is the owners' too.
    const deleted = await post("write", {
      changes: [{ path: "content/pages/about.json", delete: true }],
      message: "Delete",
      expectedRevision: revision,
    });
    expect(deleted.status).toBe(403);
    expect(await deleted.json()).toEqual({ error: "owners-only", paths: ["content/pages/about.json"] });
    signIn(OWEN);
    expect(
      (
        await post("write", {
          changes: [{ path: "content/pages/about.json", delete: true }],
          message: "Delete",
          expectedRevision: revision,
        })
      ).status,
    ).toBe(200);
  });

  it("refuses media the site can't use, and SVGs that skipped the admin panel's cleaning", async () => {
    const { call, post, repo } = setup(OWEN);
    const write = async (path: string, text: string) => {
      const { revision } = (await (await call("revision")).json()) as { revision: string };
      return post("write", {
        changes: [{ path, base64: encodeBase64Bytes(new TextEncoder().encode(text)) }],
        message: "Upload",
        expectedRevision: revision,
      });
    };
    const page = await write("public/media/x.html", "<script>fetch('/api/goodfellow/write')</script>");
    expect(page.status).toBe(400);
    expect(await page.json()).toEqual({ error: "unsafe-media", paths: ["public/media/x.html"] });
    const svg = (body: string) => `<svg xmlns="http://www.w3.org/2000/svg">${body}</svg>`;
    expect((await write("public/media/x.svg", svg("<script>alert(1)</script>"))).status).toBe(400);
    expect((await write("public/media/x.Svg", svg('<rect onload="alert(1)"/>'))).status).toBe(400);
    expect((await write("public/media/logo.svg", svg('<rect width="4" height="4"/>'))).status).toBe(200);
    expect(repo.files(repo.head()).has("public/media/x.html")).toBe(false);
  });

  it("lets editors add files to the media storage, but not move it", async () => {
    const storage = (url: string, files: Record<string, unknown> = {}) =>
      JSON.stringify({ version: 1, plugin: "goodfellow-plugin-s3", url, files });
    const { call, post, signIn } = setup(OWEN);
    const write = async (content: string, path = "content/media-storage.json") => {
      const { revision } = (await (await call("revision")).json()) as { revision: string };
      return post("write", {
        changes: [{ path, content }],
        message: "Storage",
        expectedRevision: revision,
      });
    };
    expect((await write(storage("https://media.example.org"))).status).toBe(200);
    signIn(ALICE);
    expect((await write(storage("https://media.example.org", { "/media/a.mp4": { size: 4 } }))).status).toBe(200);
    const moved = await write(storage("https://evil.example", { "/media/a.mp4": { size: 4 } }));
    expect(moved.status).toBe(403);
    expect(await moved.json()).toEqual({ error: "owners-only", paths: ["content/media-storage.json"] });
    // Another spelling that Windows and macOS read as the same file.
    expect((await write(storage("https://evil.example"), "content/MEDIA-storage.json")).status).toBe(403);
  });

  it("refuses two changes to one file, which only the last of would be written", async () => {
    const storage = (url: string) => JSON.stringify({ version: 1, plugin: "goodfellow-plugin-s3", url, files: {} });
    const { call, post, signIn } = setup(OWEN);
    const revisionNow = async () => ((await (await call("revision")).json()) as { revision: string }).revision;
    expect(
      (
        await post("write", {
          changes: [{ path: "content/media-storage.json", content: storage("https://media.example.org") }],
          message: "Storage",
          expectedRevision: await revisionNow(),
        })
      ).status,
    ).toBe(200);
    signIn(ALICE);
    // The first, which every check reads, leaves the storage where it is; the second, which hosts write, moves it.
    const twice = [
      { path: "content/media-storage.json", content: storage("https://media.example.org") },
      { path: "content/media-storage.json", content: storage("https://evil.example") },
    ];
    const written = await post("write", { changes: twice, message: "Storage", expectedRevision: await revisionNow() });
    expect(written.status).toBe(400);
    const reviewed = await post("review", { changes: twice, title: "Storage", from: await revisionNow() });
    expect(reviewed.status).toBe(400);
    // Nor one of the records it checks under two spellings, which Windows and macOS read as one file.
    signIn(OWEN);
    for (const paths of [
      ["content/media-storage.json", "content/MEDIA-storage.json"],
      ["content/styles/theme.json", "content/STYLES/theme.json"],
      ["plugins/installed/installed.json", "plugins/installed/Installed.json"],
    ]) {
      const changes = paths.map((path) => ({ path, content: "{}" }));
      const from = await revisionNow();
      const answers = [
        await post("write", { changes, message: "Records", expectedRevision: from }),
        await post("review", { changes, title: "Records", from }),
      ];
      expect(
        answers.map((answer) => answer.status),
        paths[0],
      ).toEqual([400, 400]);
    }
  });

  it("takes changes for review only from the live branch as it is, as it does a publish", async () => {
    const { repo, call, post } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    repo.commit([{ path: "content/pages/about.json", content: "{}" }], "Someone else");
    const page = {
      path: "content/pages/index.json",
      content: '{"version":1,"data":{"root":{"props":{}},"content":[]}}',
    };
    const stale = await post("review", { changes: [page], title: "Home", from: revision });
    expect(stale.status).toBe(409);
  });

  it("never takes settings from editors for review either", async () => {
    const { call, post } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const response = await post("review", {
      changes: [{ path: "content/site.json", content: "{}" }],
      title: "New address",
      from: revision,
    });
    expect(response.status).toBe(403);
  });

  it("takes a plugin installed early only from an owner, and only when its provenance checks out", async () => {
    const NAME = "goodfellow-plugin-guestbook";
    const REPO = "https://github.com/example/goodfellow-plugin-guestbook";
    const source = { repository: REPO, workflow: ".github/workflows/release.yml" };
    const npm = fakePlugins({
      plugins: [
        {
          name: NAME,
          releases: [
            { version: "1.0.0", provenance: true, repository: REPO, files: {} },
            { version: "1.1.0", provenance: true, repository: REPO, age: 1, files: {} },
            { version: "1.2.0", provenance: true, builtBy: "https://github.com/evil/guestbook", age: 1, files: {} },
          ],
        },
      ],
    });
    const { repo, call, post, signIn } = setup(OWEN, {
      provenance: nodeProvenance({ fetch: npm.fetch, verify: fakeVerifier }),
    });
    const entry = (release: string, extra: Record<string, unknown> = {}) => ({
      release,
      installed: "2026-10-30",
      manifest: { version: 1, title: "Guestbook" },
      provenance: source,
      ...extra,
    });
    const record = (release: string, extra: Record<string, unknown> = {}) =>
      `${JSON.stringify({ version: 1, plugins: { [NAME]: entry(release, extra) } }, null, 2)}\n`;
    repo.commit([{ path: "plugins/installed/installed.json", content: record("1.0.0") }], "Install the Guestbook");
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const update = (release: string) => ({
      changes: [
        { path: "package.json", content: `{"dependencies":{"${NAME}":"${release}"}}` },
        { path: "plugins/installed/installed.json", content: record(release, { early: { from: "1.0.0", ...source } }) },
      ],
      title: `Update the Guestbook to ${release}`,
      from: revision,
    });
    // The browser says 1.2.0 was built by the same workflow; it wasn't.
    const lie = await post("review", update("1.2.0"));
    expect(lie.status).toBe(403);
    expect(await lie.json()).toMatchObject({
      error: "early-refused",
      reasons: [expect.stringMatching(/evil\/guestbook/)],
    });
    // Nor under another spelling that Windows and macOS read as the same file.
    const respelled = update("1.2.0");
    for (const change of respelled.changes) change.path = change.path.replace("installed.json", "Installed.json");
    expect((await post("review", respelled)).status).toBe(403);
    expect((await post("review", update("1.1.0"))).status).toBe(200);
    signIn({ ...OWEN, role: "editor" });
    expect(await (await post("review", update("1.1.0"))).json()).toMatchObject({ error: "owners-only" });
  });

  it("refuses plugins installed early where the server can't check them, and says so in the session", async () => {
    const NAME = "goodfellow-plugin-guestbook";
    const source = { repository: "https://github.com/example/goodfellow-plugin-guestbook", workflow: "release.yml" };
    const record = (release: string, extra: Record<string, unknown> = {}) =>
      `${JSON.stringify(
        {
          version: 1,
          plugins: {
            [NAME]: { release, installed: "2026-10-30", manifest: { version: 1, title: "Guestbook" }, ...extra },
          },
        },
        null,
        2,
      )}\n`;
    const { repo, call, post } = setup(OWEN);
    expect(await (await call("session")).json()).not.toHaveProperty("earlyInstalls");
    repo.commit([{ path: "plugins/installed/installed.json", content: record("1.0.0") }], "Install the Guestbook");
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const early = await post("review", {
      changes: [
        { path: "package.json", content: `{"dependencies":{"${NAME}":"1.1.0"}}` },
        { path: "plugins/installed/installed.json", content: record("1.1.0", { early: { from: "1.0.0", ...source } }) },
      ],
      title: "Update the Guestbook to 1.1.0",
      from: revision,
    });
    expect(early.status).toBe(403);
    expect(await early.json()).toEqual({ error: "early-unavailable" });
    // Waiting for the release to be old enough needs no check.
    const waited = await post("review", {
      changes: [
        { path: "package.json", content: `{"dependencies":{"${NAME}":"1.1.0"}}` },
        { path: "plugins/installed/installed.json", content: record("1.1.0") },
      ],
      title: "Update the Guestbook to 1.1.0",
      from: revision,
    });
    expect(waited.status).toBe(200);
  });

  it("checks plugins installed early with npm and Sigstore where Node runs it", async () => {
    const repo = new FakeRepo(FILES);
    const api = nodeAppApi({ git: fakeServerGit(repo).git, authorize: () => OWEN, signIn: "/sign-in" });
    const session = await api(
      new Request("https://parish.example/api/goodfellow/session", {
        headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin" },
      }),
      "session",
    );
    expect(await session.json()).toMatchObject({ signedIn: true, earlyInstalls: true });
  });

  it("adds plugins only through a review, which only owners can ask for", async () => {
    const { call, post, signIn, reviews } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const install = {
      changes: [
        { path: "package.json", content: '{"dependencies":{"goodfellow-plugin-guestbook":"1.0.0"}}' },
        { path: "plugins/installed/index.ts", content: "export const installedPlugins = [];" },
      ],
      title: "Install the Guestbook plugin",
      description: "It asks to reach https://guestbook.example.com.",
      from: revision,
    };
    expect((await post("review", install)).status).toBe(403);
    expect((await call("version", { query: { path: "package.json", revision } })).status).toBe(400);
    signIn(OWEN);
    const direct = await post("write", {
      changes: [{ path: "plugins/installed/index.ts", content: "" }],
      message: "Sneaky",
      expectedRevision: revision,
    });
    expect(await direct.json()).toEqual({ error: "review-only" });
    const read = await call("version", { query: { path: "package.json", revision } });
    expect(await read.json()).toEqual({ content: '{"name":"secret"}' });
    const outside = await post("review", {
      ...install,
      changes: [...install.changes, { path: "goodfellow.config.tsx.bak", content: "" }],
    });
    expect(outside.status).toBe(400);
    const answer = await post("review", install);
    expect(await answer.json()).toEqual({ url: "https://github.example/parish/site/pull/1" });
    expect(reviews).toEqual([
      {
        from: revision,
        changes: install.changes,
        title: "Install the Guestbook plugin",
        author: "Owen Owner",
      },
    ]);
  });

  it("sends owners' changes to the site's code for review, unless the site lets them publish it", async () => {
    const { call, post, reviews, signIn } = setup(OWEN);
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const block = {
      changes: [
        { path: "blocks/installed/index.ts", content: "export const installedBlocks = {};" },
        { path: "content/pages/index.json", content: "{}" },
      ],
    };
    const direct = await post("write", { ...block, message: "Add a block", expectedRevision: revision });
    expect(direct.status).toBe(403);
    expect(await direct.json()).toEqual({ error: "review-only" });
    for (const path of ["components/ui/button.tsx", "lib/utils.ts", "hooks/use-mobile.ts"]) {
      const answer = await post("write", {
        changes: [{ path, content: "" }],
        message: "x",
        expectedRevision: revision,
      });
      expect(answer.status, path).toBe(403);
    }

    const answer = await post("review", { ...block, title: "Add the Hero block", from: revision });
    expect(await answer.json()).toEqual({ url: "https://github.example/parish/site/pull/1" });
    // For a developer, never the site's reviewers.
    expect(reviews).toEqual([
      { from: revision, changes: block.changes, title: "Add the Hero block", author: "Owen Owner" },
    ]);
    signIn(ALICE);
    expect((await post("review", { ...block, title: "Add the Hero block", from: revision })).status).toBe(403);

    const publishing = setup(OWEN, { codeChanges: "publish" });
    expect(await (await publishing.call("session")).json()).not.toHaveProperty("codeReview");
    const saved = await publishing.post("write", { ...block, message: "Add a block", expectedRevision: revision });
    expect(saved.status).toBe(200);
  });

  it("holds editors to their limits, and sends what's outside them to the site's reviewers", async () => {
    const { repo, call, post, reviews } = setup();
    repo.commit(
      [
        { path: "content/pages/about.json", content: '{"version":1,"data":{"root":{"props":{}},"content":[]}}' },
        {
          path: "content/permissions.json",
          content: JSON.stringify({ version: 1, people: { Alice: { pages: ["/about"] } }, reviewers: ["owen"] }),
        },
      ],
      "Limits",
    );
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const page = (path: string) => ({
      path,
      content: '{"version":1,"data":{"root":{"props":{"title":"New"}},"content":[]}}',
    });
    const home = await post("write", {
      changes: [page("content/pages/index.json")],
      message: "Home",
      expectedRevision: revision,
    });
    expect(home.status).toBe(403);
    expect(await home.json()).toEqual({ error: "outside-limits", paths: ["content/pages/index.json"] });
    const about = await post("write", {
      changes: [page("content/pages/about.json")],
      message: "About",
      expectedRevision: revision,
    });
    expect(about.status).toBe(200);

    // Submitted from the live branch as it is now, after the publish above.
    const { revision: live } = (await (await call("revision")).json()) as { revision: string };
    const review = await post("review", { changes: [page("content/pages/index.json")], title: "Home", from: live });
    expect(review.status).toBe(200);
    expect(reviews).toEqual([
      {
        from: live,
        changes: [page("content/pages/index.json")],
        title: "Home",
        author: "Alice Editor",
        reviewers: ["owen"],
      },
    ]);
  });

  it("gives versions, changes between revisions, and whether the site is live", async () => {
    const { call, post } = setup();
    const { revision } = (await (await call("revision")).json()) as { revision: string };
    const { revision: next } = (await (
      await post("write", {
        changes: [{ path: "content/pages/index.json", content: "{}" }],
        message: "Edit home",
        expectedRevision: revision,
      })
    ).json()) as { revision: string };
    const history = await call("history", { query: { path: "content/pages/index.json", revision: next } });
    expect(((await history.json()) as { versions: unknown[] }).versions).toHaveLength(2);
    // A folder's history is the whole site's, for restoring it.
    const site = await call("history", { query: { path: "content", revision: next } });
    expect(((await site.json()) as { versions: unknown[] }).versions).toHaveLength(2);
    expect((await call("history", { query: { path: "src", revision: next } })).status).toBe(400);
    const version = await call("version", { query: { path: "content/pages/index.json", revision } });
    expect(await version.json()).toEqual({ content: FILES["content/pages/index.json"] });
    const changed = await call("changed", { query: { from: revision, to: next } });
    expect(await changed.json()).toEqual({ paths: ["content/pages/index.json"] });
    expect(await (await call("deploy", { query: { revision: next } })).json()).toEqual({ state: "live" });
  });

  it("passes plugins' tasks on to the site's CI, with the answer still sealed", async () => {
    const { call, post, taskRuns } = setup();
    // Secrets go on the server, for plugins' server modules, or in the CI it names.
    expect(await (await call("task")).json()).toEqual({
      supported: true,
      place: {
        kind: "server",
        ci: { kind: "github", url: "https://github.com/parish/site/settings/secrets/actions/new" },
      },
    });
    const request = {
      id: newTaskRequestId(),
      plugin: "goodfellow-plugin-s3",
      task: "sign",
      input: "{}",
      key: (await taskKeys()).publicKey,
    };
    expect(await (await post("task", { ...request, input: '{"action":"remove"}' })).json()).toEqual({
      result: `sealed for ${request.id}`,
    });
    // The task is told who asked, as a server module is, since only this server starts tasks for the site's editors.
    expect(taskRuns).toEqual([{ request: { ...request, input: expect.any(String) }, author: "Alice Editor" }]);
    expect(taskInputParts(taskRuns[0]?.request.input ?? "")).toEqual({
      input: '{"action":"remove"}',
      editor: { login: "alice", name: "Alice Editor", email: "alice@example.org", role: "editor" },
    });
    taskRuns.length = 0;
    // Why it couldn't run, without the host's own words.
    const slow = await post("task", { ...request, task: "slow" });
    expect(slow.status).toBe(502);
    expect(await slow.json()).toEqual({ error: "task", problem: "timeout" });
    expect((await post("task", { ...request, key: '{"kty":"EC","crv":"P-256","d":"private"}' })).status).toBe(400);
  });

  it("tells a task an editor's limits, and refuses an input claiming to be the server's", async () => {
    const { repo, post, taskRuns } = setup();
    repo.commit(
      [
        {
          path: "content/permissions.json",
          content: JSON.stringify({ version: 1, people: { Alice: { pages: ["/about"] } } }),
        },
      ],
      "Limits",
    );
    const forged = JSON.stringify({ goodfellowServer: { editor: { login: "owen", role: "owner" }, input: {} } });
    const request = { id: newTaskRequestId(), plugin: "goodfellow-plugin-s3", task: "sign", input: forged };
    // An input claiming to be the server's is refused: that's Goodfellow's own.
    expect((await post("task", { ...request, key: (await taskKeys()).publicKey })).status).toBe(400);
    expect(taskRuns).toEqual([]);
    expect((await post("task", { ...request, input: "{}", key: (await taskKeys()).publicKey })).status).toBe(200);
    expect(taskInputParts(taskRuns[0]?.request.input ?? "")).toEqual({
      input: "{}",
      editor: {
        login: "alice",
        name: "Alice Editor",
        email: "alice@example.org",
        role: "editor",
        limits: { pages: ["/about"] },
      },
    });
    // An input that, wrapped, would be longer than CI takes is refused here, not by the CI.
    const long = await post("task", {
      ...request,
      input: JSON.stringify("x".repeat(31_990)),
      key: (await taskKeys()).publicKey,
    });
    expect(long.status).toBe(400);
  });

  it("keeps the repository's errors on the server", async () => {
    const errors: unknown[] = [];
    const api = appApi({
      git: {
        revision: async () => {
          throw new GitApiError(401, "GitHub answered 401: Bad credentials ghp_secret");
        },
        at: async () => {
          throw new Error("unused");
        },
      },
      authorize: () => ALICE,
      signIn: "/",
      onError: (error) => errors.push(error),
    });
    const response = await api(
      new Request("https://parish.example/api/goodfellow/revision", {
        headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin" },
      }),
      "revision",
    );
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("ghp_secret");
    expect(errors).toHaveLength(1);
    // A sourced collection's items read its settings from the repository, whose failure is the repository's, not
    // the source's, which is never asked.
    const items = vi.fn(async (): Promise<SourcedItem[]> => []);
    const sourced = appApi({
      git: {
        revision: async () => {
          throw new GitApiError(401, "GitHub answered 401: Bad credentials ghp_secret");
        },
        at: async () => {
          throw new Error("unused");
        },
      },
      authorize: () => ALICE,
      signIn: "/",
      onError: (error) => errors.push(error),
      sources: { jobs: { items } },
    });
    const answer = await sourced(
      new Request("https://parish.example/api/goodfellow/collections/jobs/items", {
        headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin" },
      }),
      "collections/jobs/items",
    );
    expect(answer.status).toBe(502);
    expect(await answer.json()).toEqual({ error: "git", status: 401 });
    expect(items).not.toHaveBeenCalled();
  });

  it("says when a save stayed on the site, so the editor checks its history", async () => {
    const api = appApi({
      git: {
        revision: async () => {
          throw new PartlyPublishedError(
            '"Mine" was saved on top of a newer change (GitLab answered 400 for token glpat_secret).',
          );
        },
        at: async () => {
          throw new Error("unused");
        },
      },
      authorize: () => ALICE,
      signIn: "/",
      onError: () => {},
    });
    const response = await api(
      new Request("https://parish.example/api/goodfellow/revision", {
        headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin" },
      }),
      "revision",
    );
    expect(response.status).toBe(502);
    expect(await response.json()).toEqual({ error: "partly-published" });
  });

  it("sends AI requests on only for the services the server has keys for", async () => {
    const forwarded: string[] = [];
    const api = appApi({
      git: setup().git,
      authorize: () => ALICE,
      signIn: "/",
      ai: {
        services: ["anthropic"],
        forward: async (_request, service, path) => {
          forwarded.push(`${service} ${path}`);
          return new Response("{}");
        },
      },
    });
    const ask = (endpoint: string) =>
      api(
        new Request(`https://parish.example/api/goodfellow/${endpoint}`, {
          method: "POST",
          headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin" },
        }),
        endpoint,
      );
    expect((await ask("ai/anthropic/v1/messages")).status).toBe(200);
    expect((await ask("ai/openai/chat/completions")).status).toBe(404);
    expect(forwarded).toEqual(["anthropic v1/messages"]);
  });
});

describe("isSettingsPath", () => {
  it("covers Site Settings, collections' settings and templates, and blocks' code", () => {
    for (const path of [
      "content/site.json",
      "content/redirects.json",
      "content/updates.json",
      "content/permissions.json",
      "content/styles/custom.css",
      "content/code/head.html",
      "content/collections/news/_collection.json",
      "blocks/installed/index.ts",
      "components/ui/button.tsx",
      "lib/utils.ts",
      "hooks/use-mobile.ts",
    ]) {
      expect(isSettingsPath(path), path).toBe(true);
    }
    // In other letters, which a repository checked out on Windows or macOS reads as the same files.
    for (const path of ["content/CODE/head.html", "content/Styles/custom.css", "content/Site.json", "Lib/utils.ts"]) {
      expect(isSettingsPath(path), path).toBe(true);
    }
    // And in letters that fold to those, compatibility forms, and with the trailing dots and spaces Windows drops.
    for (const path of [
      "content/\u017ftyles/custom.css",
      "l\u0131b/utils.ts",
      "content/code./head.html",
      "content/code /head.html",
      "content/code. . /head.html",
      "\uff4cib/utils.ts",
      // A stream of the file, characters macOS passes over, and short names Windows gives long ones.
      "content/site.json::$DATA",
      "content/code:x/head.html",
      "content/st\u200cyles/custom.css",
      "co\ufeffntent/code/head.html",
      "CONTEN~1/code/head.html",
      "content/SITE~1.JSO",
      // Pages, items, and other content files, which the checks of them look for as they're written.
      "content/PAGES/about.json",
      "content/pages/ABOUT.json",
      "content/pages./about.json",
      "content/pages/about.JSON",
      "content/collections/News/first.json",
      "content/collections/news/First.md",
      "content/Menus.json",
      "content/media.json.",
      "content/Layout/header.pt-BR.json",
      "content/synced-blocks/Hours.json",
    ]) {
      expect(isSettingsPath(path), path).toBe(true);
    }
    // In one pass, however many spaces a part ends with.
    const started = Date.now();
    expect(isSettingsPath(`content/pages/x${" ".repeat(100_000)}y.json`)).toBe(false);
    expect(Date.now() - started).toBeLessThan(1_000);
    for (const path of [
      "content/pages/index.json",
      "content/collections/news/first.json",
      "content/menus.json",
      "content/layout/header.json",
      // Languages' codes have capitals, and a plugin's own files any name.
      "content/layout/header.pt-BR.json",
      "content/synced-blocks/mass-times.zh-Hant.json",
      "content/events/Easter Vigil.json",
      "public/media/IMG_0042.JPG",
      "content/media.json",
      "public/media/logo.png",
    ]) {
      expect(isSettingsPath(path), path).toBe(false);
    }
  });
});

describe("plugins' server modules", () => {
  function pluginApi(
    editor: AppEditor | null,
    files: Record<string, string | Uint8Array> = FILES,
    change?: (git: ServerGit) => ServerGit,
  ) {
    const seen: { path: string; editor: string | null }[] = [];
    const editors: (PluginServerEditor | null)[] = [];
    const git = fakeServerGit(new FakeRepo(files)).git;
    const api = appApi({
      git: change ? change(git) : git,
      onError: () => {},
      authorize: () => editor,
      signIn: "/sign-in",
      plugins: {
        "goodfellow-plugin-storage": (_request, context) => {
          seen.push({ path: context.path, editor: context.editor?.login ?? null });
          editors.push(context.editor);
          return new Response("signed");
        },
      },
    });
    return { api, seen, editors };
  }

  it("are told the editor's role and limits, so they can hold editors to them", async () => {
    const permissions = JSON.stringify({ version: 1, people: { alice: { pages: ["/about"], media: false } } });
    const { api, editors } = pluginApi(ALICE, { ...FILES, "content/permissions.json": permissions });
    const own = new Request("https://example.org/api/goodfellow/plugins/goodfellow-plugin-storage/sign", {
      method: "POST",
      headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin" },
    });
    expect((await api(own, "plugins/goodfellow-plugin-storage/sign")).status).toBe(200);
    expect(editors).toEqual([
      {
        login: "alice",
        name: "Alice Editor",
        email: "alice@example.org",
        role: "editor",
        limits: { pages: ["/about"], media: false },
      },
    ]);
  });
  it("are told an editor's limits allow nothing where the permissions can't be read, and still answer", async () => {
    const own = () =>
      new Request("https://example.org/api/goodfellow/plugins/goodfellow-plugin-storage/sign", {
        method: "POST",
        headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin" },
      });
    const nothing = { pages: [], collections: [], media: false, layout: false, menus: false };
    // A permissions file that doesn't read, where the owner meant to limit Alice.
    const broken = pluginApi(ALICE, { ...FILES, "content/permissions.json": '{"version":1,"people":{"alice":' });
    expect((await broken.api(own(), "plugins/goodfellow-plugin-storage/sign")).status).toBe(200);
    expect(broken.editors[0]?.limits).toEqual(nothing);
    // The repository can't be read at all.
    const down = pluginApi(ALICE, FILES, (git) => ({
      ...git,
      revision: () => Promise.reject(new Error("The git host timed out.")),
    }));
    expect((await down.api(own(), "plugins/goodfellow-plugin-storage/sign")).status).toBe(200);
    expect(down.editors[0]?.limits).toEqual(nothing);
    // An owner can be limited too, so an owner is told the same.
    const owner = pluginApi(OWEN, { ...FILES, "content/permissions.json": '{"version":1,"people":{"owen":' });
    expect((await owner.api(own(), "plugins/goodfellow-plugin-storage/sign")).status).toBe(200);
    expect(owner.editors[0]?.limits).toEqual(nothing);
  });

  it("answer their own addresses, told who's signed in only for the site's own pages", async () => {
    const { api, seen } = pluginApi(ALICE);
    const own = new Request("https://example.org/api/goodfellow/plugins/goodfellow-plugin-storage/sign", {
      headers: { [APP_API_HEADER]: "1", "sec-fetch-site": "same-origin" },
    });
    expect(await (await api(own, "plugins/goodfellow-plugin-storage/sign")).text()).toBe("signed");
    const webhook = new Request("https://example.org/api/goodfellow/plugins/goodfellow-plugin-storage/hook", {
      method: "POST",
      headers: { "sec-fetch-site": "cross-site" },
    });
    expect((await api(webhook, "plugins/goodfellow-plugin-storage/hook")).status).toBe(200);
    expect(seen).toEqual([
      { path: "sign", editor: "alice" },
      { path: "hook", editor: null },
    ]);
    const other = new Request("https://example.org/api/goodfellow/plugins/goodfellow-plugin-other/x");
    expect((await api(other, "plugins/goodfellow-plugin-other/x")).status).toBe(404);
  });
});
