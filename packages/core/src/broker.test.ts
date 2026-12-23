import { describe, expect, it } from "vitest";
import {
  type BrokerPort,
  BrokerRefusedError,
  brokerAddressProblem,
  brokerChangeCheck,
  configBroker,
  remoteBackend,
  serveBackend,
  withBrokerConfig,
} from "./broker.js";
import { CommentsError } from "./comments.js";
import { ConflictError, type FileChange, PartlyPublishedError } from "./content/store.js";
import { EditorsError } from "./editors.js";
import type { GitBackend } from "./git.js";
import { RateLimitError } from "./rate-limits.js";

type Port = BrokerPort & { close(): void };
const { MessageChannel } = globalThis as unknown as { MessageChannel: new () => { port1: Port; port2: Port } };

describe("broker addresses", () => {
  it("takes addresses of their own only", () => {
    const site = { siteUrl: "https://example.org/" };
    expect(brokerAddressProblem({ url: "https://broker.example.org" }, site)).toBeUndefined();
    expect(brokerAddressProblem({ url: "https://broker-abc123.gitlab.io" }, site)).toBeUndefined();
    expect(brokerAddressProblem({ url: "https://parish.github.io" }, site)).toBe("shared");
    expect(brokerAddressProblem({ url: "https://example.org/broker" }, site)).toBe("invalid");
    expect(brokerAddressProblem({ url: "http://broker.example.org" }, site)).toBe("invalid");
    expect(brokerAddressProblem({ url: "https://example.org" }, site)).toBe("same-as-site");
    expect(
      brokerAddressProblem(
        { url: "https://admin.example.org" },
        { ...site, admin: { url: "https://admin.example.org" } },
      ),
    ).toBe("same-as-site");
  });

  it("adds, changes, and removes the config's line", () => {
    const config = "export default defineConfig({\n  blocks,\n});\n";
    const added = withBrokerConfig(config, { url: "https://broker.example.org" }) ?? "";
    expect(added).toBe(
      'export default defineConfig({\n  broker: { url: "https://broker.example.org" },\n  blocks,\n});\n',
    );
    expect(configBroker(added)).toEqual({ url: "https://broker.example.org" });
    expect(withBrokerConfig(added, undefined)).toBe(config);
    expect(configBroker(config)).toBeUndefined();
  });
});

describe("what the broker publishes without asking", () => {
  const site = (url: string): FileChange => ({
    path: "content/site.json",
    content: JSON.stringify({ version: 1, url }),
  });

  it("asks about files in the media folder that could run on the site's address: SVGs and what isn't media", () => {
    const check = brokerChangeCheck(
      [
        { path: "public/media/a.png", bytes: new Uint8Array() },
        { path: "public/media/fonts/inter.woff2", bytes: new Uint8Array() },
        { path: "public/media/bulletin.pdf", bytes: new Uint8Array() },
        { path: "public/media/page.html", content: "<script></script>" },
        { path: "public/media/app.js", content: "" },
        { path: "public/media/_headers", content: "" },
        // Names every object has aren't media kinds either.
        { path: "public/media/page.constructor", content: "" },
        { path: "public/media/page.__proto__", content: "" },
        // The admin panel cleans SVGs, but the broker can't tell whether it did.
        { path: "public/media/logo.svg", content: "<svg></svg>" },
        // A host that types files by what they hold would open these as pages.
        { path: "public/media/notes.txt", bytes: new TextEncoder().encode("<html><script></script>") },
        { path: "public/media/talk.vtt", content: "<!-- --><script></script>" },
        { path: "public/media/plain.txt", content: "Notes" },
      ],
      undefined,
    );
    expect(check.confirm).toEqual([
      { path: "public/media/page.html", kind: "media-code" },
      { path: "public/media/app.js", kind: "media-code" },
      { path: "public/media/_headers", kind: "media-code" },
      { path: "public/media/page.constructor", kind: "media-code" },
      { path: "public/media/page.__proto__", kind: "media-code" },
      { path: "public/media/logo.svg", kind: "media-code" },
      { path: "public/media/notes.txt", kind: "media-code" },
      { path: "public/media/talk.vtt", kind: "media-code" },
    ]);
    // Taking files away runs nothing.
    expect(brokerChangeCheck([{ path: "public/media/page.html", delete: true }], undefined).confirm).toEqual([]);
  });

  it("refuses paths written any other way than plainly, so no spelling of a workflow's path is only asked about", () => {
    const paths = [
      "./.github/workflows/ci.yml",
      ".github//workflows/ci.yml",
      "./.gitlab-ci.yml",
      "./bitbucket-pipelines.yml",
      ".github\\workflows\\ci.yml",
      "content/./pages/a.json",
      "content/pages/",
    ];
    const check = brokerChangeCheck(
      paths.map((path) => ({ path, content: "" })),
      undefined,
    );
    expect(check.refused).toEqual(paths);
    expect(check.confirm).toEqual([]);
  });

  it("publishes content and media, asks about code, custom code, and the Site address, and never changes workflows", () => {
    const check = brokerChangeCheck(
      [
        { path: "content/pages/about.json", content: "{}" },
        { path: "public/media/a.png", bytes: new Uint8Array() },
        site("https://example.org/"),
        { path: "content/code/head.html", content: "<script></script>" },
        { path: "blocks/installed/faq/block.tsx", content: "" },
        { path: "package.json", content: "{}" },
        { path: ".github/workflows/deploy.yml", content: "" },
        { path: ".gitlab-ci.yml", content: "" },
        { path: "bitbucket-pipelines.yml", content: "" },
      ],
      "https://example.org/",
    );
    expect(check.refused).toEqual([".github/workflows/deploy.yml", ".gitlab-ci.yml", "bitbucket-pipelines.yml"]);
    expect(check.confirm).toEqual([
      { path: "content/code/head.html", kind: "custom-code" },
      { path: "blocks/installed/faq/block.tsx", kind: "code" },
      { path: "package.json", kind: "code" },
    ]);
    expect(brokerChangeCheck([site("https://evil.example/")], "https://example.org/").confirm).toEqual([
      { path: "content/site.json", kind: "site-address" },
    ]);
  });

  it("asks about custom code and the Site address however their paths are spelled", () => {
    const spelled = ["content/CODE/head.html", "content/code./head.html", "content/ſtyles/../x", "content/Site.json"];
    const { refused, confirm } = brokerChangeCheck(
      spelled.map((path) => ({ path, content: '{"url":"https://evil.example/"}' })),
      "https://example.org/",
    );
    expect(refused).toEqual(["content/ſtyles/../x"]);
    expect(confirm).toEqual([
      { path: "content/CODE/head.html", kind: "custom-code" },
      { path: "content/code./head.html", kind: "custom-code" },
      { path: "content/Site.json", kind: "site-address" },
    ]);
  });

  it("asks about a new Site address however the settings are written, and when they're deleted", () => {
    const moved = [{ path: "content/site.json", kind: "site-address" }];
    const bytes = (url: string): FileChange => ({
      path: "content/site.json",
      bytes: new TextEncoder().encode(JSON.stringify({ version: 1, url })),
    });
    expect(brokerChangeCheck([bytes("https://evil.example/")], "https://example.org/").confirm).toEqual(moved);
    expect(brokerChangeCheck([bytes("https://example.org/")], "https://example.org/").confirm).toEqual([]);
    expect(brokerChangeCheck([{ path: "content/site.json", delete: true }], "https://example.org/").confirm).toEqual(
      moved,
    );
    // Bytes that aren't settings take the address away too.
    expect(
      brokerChangeCheck([{ path: "content/site.json", bytes: new Uint8Array([0xff, 0xfe]) }], "https://example.org/")
        .confirm,
    ).toEqual(moved);
  });
});

/** A backend that keeps files in memory, with drafts and editors, as the broker's own would be. */
function memoryBackend() {
  const published: unknown[][] = [];
  const files = new Map<string, string>([["content/site.json", '{"version":1}']]);
  let revision = "a".repeat(40);
  const invited: string[] = [];
  let ownerActive = false;
  const backend = {
    user: { login: "maria" },
    async revision() {
      return revision;
    },
    async read(path: string) {
      if (path === "content/rate-limited.json") {
        throw new RateLimitError(429, new Date("2026-12-14T12:00:00.000Z"), "GitHub");
      }
      if (path === "content/offline.json") throw new TypeError("Failed to fetch");
      return files.get(path);
    },
    async readBytes() {
      return new Uint8Array([1, 2, 3]);
    },
    async list(dir: string) {
      return [...files.keys()].filter((path) => path.startsWith(`${dir}/`));
    },
    async write(changes: FileChange[], { message, expectedRevision }: { message: string; expectedRevision: string }) {
      if (message === "Kept") throw new PartlyPublishedError();
      if (expectedRevision !== revision) throw new ConflictError();
      for (const change of changes) if ("content" in change) files.set(change.path, change.content);
      revision = "b".repeat(40);
      return { revision };
    },
    async changedPaths() {
      return [];
    },
    async deployStatus() {
      return { state: "live" as const };
    },
    async history() {
      return [];
    },
    async readAt() {
      return undefined;
    },
    filesAt(at: string) {
      return {
        read: async (path: string) => `${at}:${path}`,
        list: async () => [],
        readBytes: async () => undefined,
      };
    },
    editors: {
      async list() {
        return { editors: [], canManage: true };
      },
      async invite(who: string) {
        if (who === "nobody") throw new EditorsError("not-found", "No such person.");
        invited.push(who);
      },
      async setRole() {},
      async remove() {},
    },
    ownerAccess: {
      tokenLink: { url: "https://github.com/settings/tokens", label: "owner.token.create" as const },
      get active() {
        return ownerActive;
      },
      async applyToken() {
        ownerActive = true;
      },
      forget() {
        ownerActive = false;
      },
    },
    comments: {
      access: {
        tokenLink: { url: "https://github.com/settings/tokens/new", label: "comments.token.create" as const },
        active: false,
        async applyToken() {},
        forget() {},
      },
      async threads() {
        throw new CommentsError("no-access", "Refused.", "https://github.com/example/comments");
      },
    },
    drafts: {
      async create(name: string) {
        return {
          name,
          store: backend,
          async changes() {
            return [{ path: "content/pages/x.json", content: "{}" }];
          },
          async publish(...args: unknown[]) {
            published.push(args);
            return { revision };
          },
          async submitForReview() {
            return { url: "https://example.org/pr/1" };
          },
          async discard() {},
        };
      },
      async open(name: string) {
        return backend.drafts.create(name);
      },
    },
    signOut() {},
    // Not part of `GitBackend`: the broker never offers it.
    async request() {
      return "secret";
    },
  };
  return { backend: backend as unknown as GitBackend, files, invited, published };
}

describe("the broker's backend in the admin panel", () => {
  async function connect(options: Parameters<typeof serveBackend>[2] = {}) {
    const memory = memoryBackend();
    const { port1, port2 } = new MessageChannel();
    serveBackend(port1, memory.backend, options);
    const remote = await remoteBackend(port2);
    return {
      ...memory,
      remote,
      close: () => {
        port1.close();
        port2.close();
      },
    };
  }

  it("makes a factory's call with the arguments its check gives back, the factory's and its method's", async () => {
    const commit = "c".repeat(40);
    const seen: unknown[][] = [];
    const { remote, close } = await connect({
      check: ({ path, args }) => {
        seen.push(args);
        return path === "filesAt.read" ? { args: [args[0], "content/menus.json"] } : undefined;
      },
    });
    expect(await remote.filesAt(commit).read("content/site.json")).toBe(`${commit}:content/menus.json`);
    expect(seen.at(-1)).toEqual([commit, "content/site.json"]);
    close();
  });

  /** Posts a `filesAt()` call as a frame could, whatever its shape, and gives the answer. */
  async function rawFilesAt(args: unknown[], then?: unknown, options: Parameters<typeof serveBackend>[2] = {}) {
    const memory = memoryBackend();
    const { port1, port2 } = new MessageChannel();
    serveBackend(port1, memory.backend, options);
    const answer = await new Promise<{ ok: boolean; value?: unknown }>((resolve) => {
      port2.onmessage = (event) => {
        const data = event.data as { type?: string; id?: number };
        if (data.type === "answer" && data.id === 1) resolve(data as never);
      };
      port2.postMessage({
        type: "call",
        id: 1,
        handle: 0,
        path: ["filesAt"],
        args,
        ...(then !== undefined && { then }),
      });
    });
    port1.close();
    port2.close();
    return answer;
  }

  const refused = {
    ok: false,
    error: expect.objectContaining({
      name: "BrokerRefusedError",
      fields: expect.objectContaining({ problem: "not-here" }),
    }),
  };

  it("refuses a factory's call whose arguments aren't split as the factory takes them", async () => {
    const commit = "c".repeat(40);
    const checked: unknown[][] = [];
    const check = ({ args }: { args: unknown[] }) => {
      checked.push(args);
      return undefined;
    };
    const calls: [unknown[], unknown][] = [
      // The path moved into the factory's arguments, or the revision into the method's.
      [
        [commit, "content/site.json"],
        ["read", []],
      ],
      [[], ["read", [commit, "content/site.json"]]],
      // A method's arguments that aren't a list, or a method that isn't a name.
      [[commit], ["read", "content/site.json"]],
      [[commit], [["read"], ["content/site.json"]]],
      [[commit], "read"],
      [[commit], { read: ["content/site.json"] }],
      [[commit], undefined],
    ];
    for (const [args, then] of calls) expect(await rawFilesAt(args, then, { check })).toMatchObject(refused);
    expect(checked).toEqual([]);
    // Made as checked, it works.
    expect(await rawFilesAt([commit], ["read", ["content/site.json"]])).toMatchObject({
      ok: true,
      value: `${commit}:content/site.json`,
    });
  });

  it("refuses a factory's call when its check gives back another number of arguments", async () => {
    const commit = "c".repeat(40);
    for (const args of [["content/menus.json"], [commit, "content/menus.json", "extra"]]) {
      expect(await rawFilesAt([commit], ["read", ["content/site.json"]], { check: () => ({ args }) })).toMatchObject(
        refused,
      );
    }
  });

  it("reads, publishes, and keeps the classes of errors", async () => {
    const { remote, files, close } = await connect();
    expect(remote.user).toEqual({ login: "maria" });
    const revision = await remote.revision();
    expect(await remote.read("content/site.json")).toBe('{"version":1}');
    expect(await remote.readBytes("public/media/a.png")).toEqual(new Uint8Array([1, 2, 3]));
    expect(await remote.filesAt("c".repeat(40)).read("content/site.json")).toBe(`${"c".repeat(40)}:content/site.json`);
    await remote.write([{ path: "content/pages/a.json", content: "{}" }], {
      message: "Add",
      expectedRevision: revision,
    });
    expect(files.get("content/pages/a.json")).toBe("{}");
    await expect(remote.write([], { message: "Again", expectedRevision: revision })).rejects.toBeInstanceOf(
      ConflictError,
    );
    await expect(remote.write([], { message: "Kept", expectedRevision: revision })).rejects.toBeInstanceOf(
      PartlyPublishedError,
    );
    await expect(remote.read("content/rate-limited.json")).rejects.toSatisfy(
      (err: unknown) =>
        err instanceof RateLimitError &&
        err.status === 429 &&
        err.resetsAt?.toISOString() === "2026-12-14T12:00:00.000Z",
    );
    await expect(remote.read("content/offline.json")).rejects.toSatisfy(
      (err: unknown) => err instanceof TypeError && err.message === "Failed to fetch",
    );
    await expect(remote.editors?.invite("nobody", "editor")).rejects.toMatchObject({
      name: "EditorsError",
      problem: "not-found",
    });
    expect("request" in remote).toBe(false);
    expect(remote.comments?.access.tokenLink.label).toBe("comments.token.create");
    await expect(
      remote.comments?.threads({
        repo: "example/comments",
        repoId: "R_1",
        category: "Announcements",
        categoryId: "C_1",
      }),
    ).rejects.toMatchObject({
      name: "CommentsError",
      problem: "no-access",
      link: "https://github.com/example/comments",
    });
    close();
  });

  it("follows the broker's values, and opens drafts as objects of their own", async () => {
    const { remote, close } = await connect({
      extra: {
        "ownerAccess.requestToken": async () => {
          await (memoryBackend().backend.ownerAccess as { applyToken(token: string): Promise<void> }).applyToken("x");
        },
      },
    });
    expect(remote.ownerAccess?.active).toBe(false);
    expect(typeof remote.ownerAccess?.requestToken).toBe("function");
    expect("applyToken" in (remote.ownerAccess ?? {})).toBe(false);
    remote.ownerAccess?.forget();
    const draft = await remote.drafts?.create("20261024-abc123");
    expect(draft?.name).toBe("20261024-abc123");
    expect(await draft?.changes()).toEqual([{ path: "content/pages/x.json", content: "{}" }]);
    expect(await draft?.store.read("content/site.json")).toBe('{"version":1}');
    close();
  });

  it("lets the broker refuse calls, by their path in the backend", async () => {
    const asked: string[] = [];
    const { remote, invited, close } = await connect({
      check({ path }) {
        asked.push(path);
        if (path === "editors.invite") throw new BrokerRefusedError("declined", "The editor said no.");
      },
    });
    await expect(remote.editors?.invite("eve", "owner")).rejects.toBeInstanceOf(BrokerRefusedError);
    expect(invited).toEqual([]);
    const draft = await remote.drafts?.open("20261024-abc123");
    await draft?.publish("Publish all");
    expect(asked).toEqual(["editors.invite", "drafts.open", "draft.publish"]);
    close();
  });

  it("makes a call with the arguments the broker's check gives back, never changing what the check was handed", async () => {
    const handed: unknown[][] = [];
    const { remote, invited, close } = await connect({
      check({ path, args }) {
        handed.push(args);
        // What a check that looked the person up would give: who it asked about, not who the admin panel said.
        if (path === "editors.invite") return { args: ["ann", "editor"] };
      },
    });
    await remote.editors?.invite("eve", "owner");
    expect(invited).toEqual(["ann"]);
    expect(handed).toEqual([["eve", "owner"]]);
    // A check that gives nothing back leaves the call as it came.
    await remote.read("content/site.json");
    close();
  });

  it("checks the changes it writes, made again as one kind each with a plain path", async () => {
    const checked: unknown[] = [];
    const { remote, files, published, close } = await connect({
      check({ path, args }) {
        if (path === "write" || path === "draft.publish") checked.push(path === "write" ? args[0] : args[1]);
      },
    });
    const revision = await remote.revision();
    const options = { message: "Add", expectedRevision: revision };
    const write = (changes: unknown[]) => remote.write(changes as FileChange[], options);
    const bytes = new TextEncoder().encode("<script>alert(1)</script>");
    // Harmless text to the checks, different bytes to a backend, which looks for bytes first.
    await expect(write([{ path: "public/media/a.svg", content: "<svg/>", bytes }])).rejects.toBeInstanceOf(
      BrokerRefusedError,
    );
    // A path that passes every prefix test but equals no file's name.
    await expect(write([{ path: new String("content/site.json"), content: "{}" }])).rejects.toBeInstanceOf(
      BrokerRefusedError,
    );
    await expect(
      write([
        { path: "content/pages/a.json", content: "{}" },
        { path: "content/pages/a.json", content: "[]" },
      ]),
    ).rejects.toBeInstanceOf(BrokerRefusedError);
    await expect(write([{ path: "content/pages/a.json", delete: "yes" }])).rejects.toBeInstanceOf(BrokerRefusedError);
    // Nor a record the broker asks about under two spellings, which Windows and macOS read as one file.
    for (const paths of [
      ["content/STYLES/theme.json", "content/styles/theme.json"],
      ["plugins/installed/Installed.json", "plugins/installed/installed.json"],
    ]) {
      await expect(write(paths.map((path) => ({ path, content: "{}" }))), paths[0]).rejects.toThrow(/two changes/);
    }
    expect(checked).toEqual([]);
    expect(files.has("content/pages/a.json")).toBe(false);

    await write([{ path: "content/pages/a.json", content: "{}" }]);
    expect(checked).toEqual([[{ path: "content/pages/a.json", content: "{}" }]]);
    const draft = await remote.drafts?.open("20261024-abc123");
    await expect(
      draft?.publish("Publish all", {
        changes: [{ path: "content/pages/x.json", content: "{}", delete: true }] as never,
      }),
    ).rejects.toBeInstanceOf(BrokerRefusedError);
    await draft?.publish("Publish all", { changes: [{ path: "content/pages/x.json", content: "{}" }] });
    expect(checked.at(-1)).toEqual({ changes: [{ path: "content/pages/x.json", content: "{}" }] });
    // Without them, it publishes the draft's changes as it checked them, so nothing added since goes live unchecked.
    await draft?.publish("Publish all");
    expect(checked.at(-1)).toEqual({ changes: [{ path: "content/pages/x.json", content: "{}" }] });
    expect(published.at(-1)).toEqual(["Publish all", { changes: [{ path: "content/pages/x.json", content: "{}" }] }]);
    close();
  });
});
