import {
  CodeChangeError,
  ConflictError,
  EDITABLE_FOLDERS,
  loadSiteContent,
  PartlyPublishedError,
  SignInError,
  type StorageLike,
  writeChanges,
} from "@goodfellow-cms/core";
import { describe, expect, it, vi } from "vitest";
import { GitLabBackend } from "./backend.js";
import { type BrowserLocation, gitlab, redirectUri } from "./index.js";
import { fakeGitLab } from "./testing.js";

const FILES = {
  "content/site.json": '{"version":1,"title":"St. Joseph"}',
  "content/pages/index.json": '{"version":1,"data":{"root":{"props":{"title":"Home"}},"content":[]}}',
  "content/pages/about.json": '{"version":1,"data":{"root":{"props":{"title":"About"}},"content":[]}}',
  "public/media/logo.svg": "<svg/>",
  "src/styles.css": "@import 'tailwindcss';",
};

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

function setup(options: Partial<Parameters<typeof fakeGitLab>[0]> = {}, clientId?: string) {
  const fake = fakeGitLab({ project: "parish/web/site", files: FILES, ...options });
  const local = memoryStorage();
  const session = memoryStorage();
  const location = fakeLocation("https://parish.example/admin/#/settings/theme");
  const host = gitlab({
    project: "parish/web/site",
    clientId,
    fetch: fake.fetch,
    storage: { local, session },
    location,
  });
  return { fake, host, local, session, location };
}

describe("forgetting a sign-in", () => {
  it("forgets a saved sign-in, and one on its way back, without asking GitLab", async () => {
    const { host, local, session } = setup();
    await host.signInWithToken("test-token", true);
    session.setItem("goodfellow:gitlab:pending:parish/web/site", "{}");
    host.forget?.();
    expect([...local.items.keys(), ...session.items.keys()].filter((key) => key.startsWith("goodfellow:"))).toEqual([]);
    expect(await host.restore()).toBeNull();
  });

  it("keeps nothing a sign-in under way saves once the sign-in is forgotten", async () => {
    const { host, local, session } = setup();
    const signingIn = host.signInWithToken("test-token", true);
    host.forget?.();
    await signingIn;
    expect([...local.items.keys(), ...session.items.keys()].filter((key) => key.startsWith("goodfellow:"))).toEqual([]);
  });
});

describe("signing in with a token", () => {
  it("signs in, loads the site, and saves the token where asked", async () => {
    const { host, local, session } = setup();
    expect(host.canRedirect).toBe(false);
    expect(host.tokenLinks?.[0]?.url).toBe(
      "https://gitlab.com/-/user_settings/personal_access_tokens?name=Goodfellow+admin&scopes=api",
    );

    const backend = await host.signInWithToken("test-token", true);
    expect(backend.user.login).toBe("editor");
    expect(local.items.size).toBe(1);
    expect(session.items.size).toBe(0);
    const content = await loadSiteContent(backend);
    expect(content.pages.map((page) => page.path)).toEqual(["/", "/about"]);
    expect(await backend.list("public/media")).toEqual(["public/media/logo.svg"]);
    expect(await backend.read("src/styles.css")).toBeUndefined();
  });

  it("refuses accounts that can't publish", async () => {
    const { host } = setup({ tokens: { reporter: { username: "reporter", accessLevel: 20 } } });
    await expect(host.signInWithToken("reporter", false)).rejects.toMatchObject({ problem: "cant-publish" });
    await expect(host.signInWithToken("nope", false)).rejects.toMatchObject({ problem: "invalid" });
  });
});

describe("signing in with GitLab (OAuth with PKCE)", () => {
  it("sends the browser to GitLab and finishes signing in when it comes back", async () => {
    const { fake, host, location, session } = setup(
      { oauth: { clientId: "app-1", user: { username: "oauth-editor" } } },
      "app-1",
    );
    expect(host.canRedirect).toBe(true);
    expect(await host.restore()).toBeNull();

    await host.startRedirect(false);
    const authorize = new URL(location.assigned[0] ?? "");
    expect(authorize.origin + authorize.pathname).toBe("https://gitlab.com/oauth/authorize");
    expect(authorize.searchParams.get("redirect_uri")).toBe("https://parish.example/admin/");
    expect(authorize.searchParams.get("scope")).toBe("api");

    // GitLab sends the browser back with a code.
    location.current = fake.authorize(authorize.toString());
    const backend = await host.restore();
    expect(backend?.user.login).toBe("oauth-editor");
    expect(location.current).toBe("https://parish.example/admin/#/settings/theme");
    // The saved sign-in now works without redirecting again.
    expect(session.items.size).toBe(1);
    expect((await host.restore())?.user.login).toBe("oauth-editor");
  });

  it("takes the code out of the address where the sign-in it kept can't be read", async () => {
    const { fake, host, location, session, local } = setup(
      { oauth: { clientId: "app-1", user: { username: "u" } } },
      "app-1",
    );
    await host.startRedirect(false);
    for (const storage of [session, local]) {
      for (const key of storage.items.keys()) if (key.includes("pending")) storage.items.set(key, "{not json");
    }
    location.current = fake.authorize(location.assigned[0] ?? "");
    expect(await host.restore()).toBeNull();
    expect(location.current).not.toContain("code=");
    expect([...session.items.keys(), ...local.items.keys()].filter((key) => key.includes("pending"))).toEqual([]);
  });

  it("ends the sign-in at GitLab when the editor signs out, so a copy of its tokens stops working", async () => {
    const { fake, host, location, session } = setup({ oauth: { clientId: "app-1", user: { username: "u" } } }, "app-1");
    await host.startRedirect(false);
    location.current = fake.authorize(location.assigned[0] ?? "");
    const backend = await host.restore();
    const kept = JSON.parse([...session.items.values()][0] ?? "{}") as { access: string; refresh: string };
    const works = async () =>
      (await fake.fetch("https://gitlab.com/api/v4/user", { headers: { authorization: `Bearer ${kept.access}` } })).ok;
    expect(await works()).toBe(true);
    backend?.signOut();
    await vi.waitFor(async () => expect(await works()).toBe(false));
    const refreshed = await fake.fetch("https://gitlab.com/oauth/token", {
      method: "POST",
      body: new URLSearchParams({ client_id: "app-1", grant_type: "refresh_token", refresh_token: kept.refresh }),
    });
    expect(refreshed.ok).toBe(false);
  });

  it("ends a sign-in another tab has renewed since, so that tab can't keep it going", async () => {
    const fake = fakeGitLab({
      project: "parish/web/site",
      files: FILES,
      oauth: { clientId: "app-1", user: { username: "u" }, expiresIn: 1 },
    });
    const local = memoryStorage();
    const session = memoryStorage();
    const location = fakeLocation("https://parish.example/admin/#/pages");
    const tab = () =>
      gitlab({
        project: "parish/web/site",
        clientId: "app-1",
        fetch: fake.fetch,
        storage: { local, session },
        location,
      });
    const first = tab();
    await first.startRedirect(true);
    location.current = fake.authorize(location.assigned[0] ?? "");
    const signedIn = await first.restore();
    // The second tab picks up the remembered sign-in and renews it, which this tab hasn't seen.
    const other = await tab().restore();
    await other?.revision();
    const renewed = JSON.parse([...local.items.values()][0] ?? "{}") as { access: string; refresh: string };
    const works = async () =>
      (await fake.fetch("https://gitlab.com/api/v4/user", { headers: { authorization: `Bearer ${renewed.access}` } }))
        .ok;
    expect(await works()).toBe(true);
    signedIn?.signOut();
    await vi.waitFor(async () => expect(await works()).toBe(false));
    await expect(other?.revision()).rejects.toMatchObject({ problem: "invalid" });
    expect([...local.items.keys()]).toEqual([]);
  });

  it("keeps nothing a renewal brings once the editor has signed out, and ends it at GitLab", async () => {
    const fake = fakeGitLab({
      project: "parish/web/site",
      files: FILES,
      oauth: { clientId: "app-1", user: { username: "u" }, expiresIn: 1 },
    });
    let held = false;
    let release: (() => void) | undefined;
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      // GitLab has renewed the sign-in, but its answer hasn't arrived yet.
      const answer = await fake.fetch(request);
      if (held && request.url.endsWith("/oauth/token")) {
        await new Promise<void>((done) => {
          release = done;
        });
      }
      return answer;
    }) as typeof fetch;
    const local = memoryStorage();
    const session = memoryStorage();
    const location = fakeLocation("https://parish.example/admin/#/pages");
    const host = gitlab({
      project: "parish/web/site",
      clientId: "app-1",
      fetch: fetcher,
      storage: { local, session },
      location,
    });
    await host.startRedirect(true);
    location.current = fake.authorize(location.assigned[0] ?? "");
    const backend = await host.restore();
    // A renewal on its way to GitLab when the editor signs out.
    held = true;
    const reading = backend?.revision().catch((error: unknown) => error);
    await vi.waitFor(() => expect(release).toBeDefined());
    backend?.signOut();
    release?.();
    expect(await reading).toMatchObject({ problem: "invalid" });
    expect([...local.items.keys(), ...session.items.keys()]).toEqual([]);
    await expect(backend?.revision()).rejects.toMatchObject({ problem: "invalid" });
    // Both the sign-in it had and the one the renewal brought are ended.
    await vi.waitFor(async () => {
      const revoked = await Promise.all(
        fake.requests
          .filter((request) => request.url.endsWith("/oauth/revoke"))
          .map(async (request) => new URLSearchParams(await request.clone().text()).get("token")),
      );
      expect(new Set(revoked).size).toBe(2);
    });
    // And every access token the sign-in was given, the ones renewals replaced included.
    const given = new Set(
      fake.requests.flatMap((request) => request.headers.get("authorization")?.replace(/^Bearer /, "") ?? []),
    );
    expect(given.size).toBeGreaterThan(1);
    for (const access of given) {
      const answer = await fake.fetch("https://gitlab.com/api/v4/user", {
        headers: { authorization: `Bearer ${access}` },
      });
      expect(answer.status).toBe(401);
    }
  });

  it("keeps nothing a restore's renewal brings once the sign-in is forgotten, while it waits for GitLab", async () => {
    const fake = fakeGitLab({
      project: "parish/web/site",
      files: FILES,
      oauth: { clientId: "app-1", user: { username: "u" }, expiresIn: 1 },
    });
    let held = false;
    let release: (() => void) | undefined;
    const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const request = new Request(input, init);
      if (held && request.url.endsWith("/api/v4/user")) return new Promise<Response>(() => {});
      const answer = await fake.fetch(request);
      // GitLab has renewed the sign-in, but its answer arrives only once the sign-in has been forgotten.
      if (held && request.url.endsWith("/oauth/token")) await new Promise<void>((done) => (release = done));
      return answer;
    }) as typeof fetch;
    const local = memoryStorage();
    const session = memoryStorage();
    const location = fakeLocation("https://parish.example/admin/#/pages");
    const tab = () =>
      gitlab({ project: "parish/web/site", clientId: "app-1", fetch: fetcher, storage: { local, session }, location });
    const first = tab();
    await first.startRedirect(true);
    location.current = fake.authorize(location.assigned[0] ?? "");
    await first.restore();
    // As the token broker does with a sign-in kept from before it: restoring renews it, and then reading the person
    // never answers, so the broker gives up waiting and forgets it.
    held = true;
    const host = tab();
    void host.restore();
    await vi.waitFor(() => expect(release).toBeDefined());
    host.forget?.();
    release?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect([...local.items.keys(), ...session.items.keys()].filter((key) => key.startsWith("goodfellow:"))).toEqual([]);
  });

  it("rejects a return whose state doesn't match", async () => {
    const { fake, host, location } = setup({ oauth: { clientId: "app-1", user: { username: "u" } } }, "app-1");
    await host.startRedirect(false);
    const back = new URL(fake.authorize(location.assigned[0] ?? ""));
    back.searchParams.set("state", "forged");
    location.current = back.toString();
    await expect(host.restore()).rejects.toMatchObject({ problem: "redirect-failed" });
  });

  it("refreshes the access token when it expires", async () => {
    const { fake, host, location } = setup(
      { oauth: { clientId: "app-1", user: { username: "u" }, expiresIn: 1 } },
      "app-1",
    );
    await host.startRedirect(true);
    location.current = fake.authorize(location.assigned[0] ?? "");
    const backend = await host.restore();
    await backend?.revision();
    const refreshes = fake.requests.filter((request) => request.url.endsWith("/oauth/token")).length;
    expect(refreshes).toBeGreaterThanOrEqual(2);
  });

  it("renews the access token once for requests that need a new one together, as GitLab allows", async () => {
    const { fake, host, location } = setup(
      { oauth: { clientId: "app-1", user: { username: "u" }, expiresIn: 1 } },
      "app-1",
    );
    await host.startRedirect(true);
    location.current = fake.authorize(location.assigned[0] ?? "");
    const backend = await host.restore();
    const refreshes = () => fake.requests.filter((request) => request.url.endsWith("/oauth/token")).length;
    const before = refreshes();
    // Each refresh token works once, so seven renewals at once would sign the editor out.
    await Promise.all(Array.from({ length: 7 }, () => backend?.revision()));
    expect(refreshes() - before).toBe(1);
  });

  it("renews once when GitLab refuses the access token of several requests at once", async () => {
    const { fake, host, location } = setup({ oauth: { clientId: "app-1", user: { username: "u" } } }, "app-1");
    await host.startRedirect(true);
    location.current = fake.authorize(location.assigned[0] ?? "");
    const backend = await host.restore();
    const refreshes = () => fake.requests.filter((request) => request.url.endsWith("/oauth/token")).length;
    const before = refreshes();
    fake.expireAccessTokens();
    await Promise.all(Array.from({ length: 7 }, () => backend?.revision()));
    expect(refreshes() - before).toBe(1);
  });

  it("keeps a sign-in remembered in two tabs working when one of them renews it", async () => {
    const { fake, host, location, local, session } = setup(
      { oauth: { clientId: "app-1", user: { username: "u" } } },
      "app-1",
    );
    await host.startRedirect(true);
    location.current = fake.authorize(location.assigned[0] ?? "");
    const first = await host.restore();
    // Another tab, which reads the same remembered sign-in.
    const tab = () =>
      gitlab({
        project: "parish/web/site",
        clientId: "app-1",
        fetch: fake.fetch,
        storage: { local, session: memoryStorage() },
        location: fakeLocation("https://parish.example/admin/"),
      });
    const second = await tab().restore();
    // GitLab ends both tabs' access token; the first renews, which ends the refresh token the second still holds.
    const refreshes = () => fake.requests.filter((request) => request.url.endsWith("/oauth/token")).length;
    fake.expireAccessTokens();
    await first?.revision();
    const renewed = refreshes();
    // The second takes what the first saved, without asking GitLab with the refresh token it ended.
    expect(await second?.revision()).toMatch(/^[0-9a-f]{40}$/);
    expect(refreshes()).toBe(renewed);
    expect(session.items.size + local.items.size).toBe(1);

    // And where the other tab renews while this one is renewing, with the same refresh token.
    const key = "goodfellow:gitlab:https://gitlab.com:parish/web/site";
    let raced = false;
    const racing = gitlab({
      project: "parish/web/site",
      clientId: "app-1",
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (!raced && request.url.endsWith("/oauth/token")) {
          raced = true;
          // Another tab renews first, with the refresh token this one is about to send, and saves what it got.
          const stored = JSON.parse(local.getItem(key) ?? "{}");
          const response = await fake.fetch("https://gitlab.com/oauth/token", {
            method: "POST",
            body: new URLSearchParams({
              grant_type: "refresh_token",
              refresh_token: stored.refresh,
              client_id: "app-1",
              redirect_uri: "https://parish.example/admin/",
              code_verifier: stored.verifier,
            }),
          });
          const answer = (await response.json()) as { access_token: string; refresh_token: string };
          local.setItem(
            key,
            JSON.stringify({
              ...stored,
              access: answer.access_token,
              refresh: answer.refresh_token,
              expiresAt: Date.now() + 7_200_000,
            }),
          );
        }
        return fake.fetch(request);
      },
      storage: { local, session: memoryStorage() },
      location: fakeLocation("https://parish.example/admin/"),
    });
    const third = await racing.restore();
    fake.expireAccessTokens();
    expect(await third?.revision()).toMatch(/^[0-9a-f]{40}$/);
    expect(raced).toBe(true);
  });

  it("keeps tokens another tab saved while this one was checking the sign-in", async () => {
    const { fake, host, location, local } = setup({ oauth: { clientId: "app-1", user: { username: "u" } } }, "app-1");
    await host.startRedirect(true);
    location.current = fake.authorize(location.assigned[0] ?? "");
    await host.restore();
    const key = "goodfellow:gitlab:https://gitlab.com:parish/web/site";
    let renewedElsewhere: string | undefined;
    const tab = gitlab({
      project: "parish/web/site",
      clientId: "app-1",
      fetch: async (input, init) => {
        const request = new Request(input, init);
        if (!renewedElsewhere && request.url.includes("/api/v4/projects/")) {
          // While this tab checks the project, another renews the same sign-in and saves what it got.
          const stored = JSON.parse(local.getItem(key) ?? "{}");
          const response = await fake.fetch("https://gitlab.com/oauth/token", {
            method: "POST",
            body: new URLSearchParams({
              grant_type: "refresh_token",
              refresh_token: stored.refresh,
              client_id: "app-1",
              redirect_uri: "https://parish.example/admin/",
              code_verifier: stored.verifier,
            }),
          });
          const answer = (await response.json()) as { access_token: string; refresh_token: string };
          renewedElsewhere = answer.refresh_token;
          local.setItem(
            key,
            JSON.stringify({
              ...stored,
              access: answer.access_token,
              refresh: answer.refresh_token,
              expiresAt: Date.now() + 7_200_000,
            }),
          );
        }
        return fake.fetch(request);
      },
      storage: { local, session: memoryStorage() },
      location: fakeLocation("https://parish.example/admin/"),
    });
    const backend = await tab.restore();
    expect(renewedElsewhere).toBeTruthy();
    // What's kept is the newer sign-in, not the one this tab started with, which GitLab has ended.
    expect(JSON.parse(local.getItem(key) ?? "{}").refresh).toBe(renewedElsewhere);
    fake.expireAccessTokens();
    expect(await backend?.revision()).toMatch(/^[0-9a-f]{40}$/);
  });

  it("takes the code out of the address even in a tab that didn't start signing in", async () => {
    const { host, location } = setup({ oauth: { clientId: "app-1", user: { username: "u" } } }, "app-1");
    location.current = "https://parish.example/admin/?code=one-time&state=s#/pages";
    expect(await host.restore()).toBeNull();
    expect(location.current).toBe("https://parish.example/admin/#/pages");
  });

  it("builds a redirect address that matches whether or not the address ends in a slash", () => {
    expect(redirectUri("https://parish.example/admin#/pages")).toBe("https://parish.example/admin/");
    expect(redirectUri("https://parish.example/repo/admin/?code=1")).toBe("https://parish.example/repo/admin/");
  });
});

describe("the token", () => {
  it("only ever sends the token in the Authorization header", async () => {
    const { fake, host } = setup();
    const backend = await host.signInWithToken("test-token", false);
    await loadSiteContent(backend);
    expect(fake.requests.length).toBeGreaterThan(0);
    for (const request of fake.requests) {
      expect(request.url).not.toContain("test-token");
      expect(request.headers.get("authorization")).toBe("Bearer test-token");
    }
  });
});

describe("reading", () => {
  async function signedIn() {
    const context = setup();
    return { ...context, backend: await context.host.signInWithToken("test-token", false) };
  }

  it("says when someone has published since, without moving what reads see", async () => {
    const { fake, backend } = await signedIn();
    const revision = await backend.revision();
    const before = await backend.read("content/site.json");
    expect(await backend.latestRevision()).toBe(revision);
    fake.commit([{ path: "content/site.json", content: '{"version":1,"title":"Changed"}' }], "Theirs");
    const latest = await backend.latestRevision();
    expect(latest).not.toBe(revision);
    expect(await backend.changedPaths(revision, latest)).toEqual(["content/site.json"]);
    expect(await backend.read("content/site.json")).toBe(before);
  });
});

describe("publishing", () => {
  async function signedIn(options?: Partial<Parameters<typeof fakeGitLab>[0]>) {
    const context = setup(options);
    return { ...context, backend: await context.host.signInWithToken("test-token", false) };
  }

  it("creates, updates, and deletes files in one commit", async () => {
    const { fake, backend } = await signedIn();
    const start = await backend.revision();
    const { revision } = await backend.write(
      [
        { path: "content/pages/news.json", content: "{}" },
        { path: "content/site.json", content: '{"version":1,"title":"New"}' },
        { path: "content/pages/about.json", delete: true },
        { path: "content/pages/missing.json", delete: true },
      ],
      { message: "Edit", expectedRevision: start },
    );
    expect(fake.repo.commitAt(revision)).toMatchObject({ parent: start, message: "Edit" });
    expect([...fake.repo.files().keys()].filter((path) => path.startsWith("content/")).sort()).toEqual([
      "content/pages/index.json",
      "content/pages/news.json",
      "content/site.json",
    ]);
  });

  it("reads and writes the code of installed blocks", async () => {
    const { backend } = await signedIn({
      files: { ...FILES, "components/ui/button.tsx": "export function Button() {}\n" },
    });
    expect(await backend.read("components/ui/button.tsx")).toBe("export function Button() {}\n");
    await backend.write(
      [
        { path: "blocks/installed/shadcn-faq/block.tsx", content: "export default {};\n" },
        { path: "lib/utils.ts", content: "export {};\n" },
      ],
      { message: "Add the FAQ block", expectedRevision: await backend.revision() },
    );
    await backend.revision();
    expect(await backend.read("blocks/installed/shadcn-faq/block.tsx")).toBe("export default {};\n");
    expect(await backend.read("lib/utils.ts")).toBe("export {};\n");
  });

  it("changes the site's config, which isn't in the folders it reads", async () => {
    const { fake, backend } = await signedIn({ files: { ...FILES, "goodfellow.config.tsx": "export default {};\n" } });
    await backend.write([{ path: "goodfellow.config.tsx", content: "export default { admin: {} };\n" }], {
      message: "Give the admin panel its own address",
      expectedRevision: await backend.revision(),
    });
    expect(fake.repo.files().get("goodfellow.config.tsx")).toBe("export default { admin: {} };\n");
  });

  it("uploads files that aren't text, such as images, and reads them back", async () => {
    const { fake, backend } = await signedIn();
    const image = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00, 0x80]);
    await backend.write([{ path: "public/media/photo.png", bytes: image }], {
      message: "Add photo.png",
      expectedRevision: await backend.revision(),
    });
    expect(fake.repo.files().get("public/media/photo.png")).toEqual(image);
    expect(await backend.list("public/media")).toContain("public/media/photo.png");
    expect(await backend.readBytes("public/media/photo.png")).toEqual(image);
    expect(await backend.readBytes("public/media/missing.png")).toBeUndefined();
  });

  it("refuses to save over someone else's commit", async () => {
    const { fake, backend } = await signedIn();
    const start = await backend.revision();
    fake.commit([{ path: "content/site.json", content: "theirs" }], "Theirs");
    await expect(
      backend.write([{ path: "content/site.json", content: "mine" }], { message: "Mine", expectedRevision: start }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(fake.repo.files().get("content/site.json")).toBe("theirs");
    // Reads still see the site as the editor loaded it, until it's loaded again.
    expect(await backend.read("content/site.json")).toBe(FILES["content/site.json"]);
  });

  it("keeps reads where the editor loaded them when the branch moves while GitLab refuses the commit", async () => {
    const fake = fakeGitLab({ project: "parish/web/site", files: FILES });
    // Someone else publishes after the check, and GitLab refuses this commit for another reason.
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (init?.method === "POST" && url.pathname.endsWith("/repository/commits")) {
        fake.commit([{ path: "content/pages/index.json", content: "theirs" }], "Theirs");
        return new Response(JSON.stringify({ message: "Something else went wrong" }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      }
      return fake.fetch(input, init);
    };
    const host = gitlab({
      project: "parish/web/site",
      fetch,
      storage: { local: memoryStorage(), session: memoryStorage() },
      location: fakeLocation("https://parish.example/admin/"),
    });
    const backend = await host.signInWithToken("test-token", false);
    const start = await backend.revision();
    await expect(
      backend.write([{ path: "content/site.json", content: "mine" }], { message: "Mine", expectedRevision: start }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(await backend.read("content/pages/index.json")).toBe(FILES["content/pages/index.json"]);
  });

  it("takes back a save that landed on someone else's newer commit, so it's checked again", async () => {
    const fake = fakeGitLab({ project: "parish/web/site", files: FILES });
    // Someone else publishes after the check, just before this commit reaches GitLab.
    let theirs = false;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (!theirs && init?.method === "POST" && url.pathname.endsWith("/repository/commits")) {
        theirs = true;
        fake.commit([{ path: "content/permissions.json", content: "{}" }], "Theirs");
      }
      return fake.fetch(input, init);
    };
    const host = gitlab({
      project: "parish/web/site",
      fetch,
      storage: { local: memoryStorage(), session: memoryStorage() },
      location: fakeLocation("https://parish.example/admin/"),
    });
    const backend = await host.signInWithToken("test-token", false);
    const start = await backend.revision();
    await expect(
      backend.write([{ path: "content/site.json", content: "mine" }], { message: "Mine", expectedRevision: start }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(fake.reverted).toHaveLength(1);
    expect(fake.repo.files().get("content/site.json")).toBe(FILES["content/site.json"]);
    expect(fake.repo.files().get("content/permissions.json")).toBe("{}");
    // Reads still see the site as the editor loaded it, until it's loaded again.
    expect(await backend.read("content/site.json")).toBe(FILES["content/site.json"]);
  });

  it("takes back a save whose parent it can't read, so it's checked again", async () => {
    const fake = fakeGitLab({ project: "parish/web/site", files: FILES });
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (init?.method === "POST" && url.pathname.endsWith("/repository/commits")) {
        // GitLab answers without the parents, and then can't be asked for them.
        const answer = await fake.fetch(input, init);
        const { parent_ids: _, ...commit } = (await answer.json()) as Record<string, unknown>;
        return new Response(JSON.stringify(commit), { status: answer.status, headers: answer.headers });
      }
      if ((init?.method ?? "GET") === "GET" && /\/repository\/commits\/[0-9a-f]{40}$/.test(url.pathname)) {
        return new Response("", { status: 503 });
      }
      return fake.fetch(input, init);
    };
    const host = gitlab({
      project: "parish/web/site",
      fetch,
      storage: { local: memoryStorage(), session: memoryStorage() },
      location: fakeLocation("https://parish.example/admin/"),
    });
    const backend = await host.signInWithToken("test-token", false);
    const start = await backend.revision();
    await expect(
      backend.write([{ path: "content/site.json", content: "mine" }], { message: "Mine", expectedRevision: start }),
    ).rejects.toBeInstanceOf(ConflictError);
    expect(fake.reverted).toHaveLength(1);
    expect(fake.repo.files().get("content/site.json")).toBe(FILES["content/site.json"]);
  });

  it("says so when it can't take back a save that landed on a newer commit", async () => {
    const fake = fakeGitLab({ project: "parish/web/site", files: FILES });
    let theirs = false;
    const fetch: typeof globalThis.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input));
      if (!theirs && init?.method === "POST" && url.pathname.endsWith("/repository/commits")) {
        theirs = true;
        fake.commit([{ path: "content/permissions.json", content: "{}" }], "Theirs");
      }
      if (url.pathname.endsWith("/revert")) {
        return new Response(JSON.stringify({ message: "Sorry, we cannot revert this commit automatically." }), {
          status: 400,
          headers: { "content-type": "application/json" },
        });
      }
      return fake.fetch(input, init);
    };
    const host = gitlab({
      project: "parish/web/site",
      fetch,
      storage: { local: memoryStorage(), session: memoryStorage() },
      location: fakeLocation("https://parish.example/admin/"),
    });
    const backend = await host.signInWithToken("test-token", false);
    const start = await backend.revision();
    const saving = backend.write([{ path: "content/site.json", content: "mine" }], {
      message: "Mine\n\nMore",
      expectedRevision: start,
    });
    await expect(saving).rejects.toThrow(/"Mine" was saved on top of someone else's newer change/);
    await expect(saving).rejects.toBeInstanceOf(PartlyPublishedError);
    // The commit the branch kept, so a full-stack site's server can tell the site it's published.
    const kept = fake.repo.head();
    expect(fake.repo.commits.get(kept)?.message).toBe("Mine\n\nMore");
    await expect(saving).rejects.toMatchObject({ revision: kept });
    await expect(saving).rejects.not.toBeInstanceOf(ConflictError);
  });

  it("saves on top of changes to other files", async () => {
    const { fake, backend } = await signedIn();
    const start = await backend.revision();
    fake.commit([{ path: "content/pages/index.json", content: "theirs" }], "Theirs");
    await writeChanges(backend, [{ path: "content/site.json", content: "mine" }], {
      message: "Mine",
      expectedRevision: start,
    });
    expect(fake.repo.files().get("content/site.json")).toBe("mine");
    expect(fake.repo.files().get("content/pages/index.json")).toBe("theirs");
  });

  it("lists and reads its own commits from what it wrote, rather than asking GitLab again", async () => {
    const fake = fakeGitLab({ project: "parish/web/site", files: FILES });
    const asked: string[] = [];
    const host = gitlab({
      project: "parish/web/site",
      fetch: ((input: RequestInfo | URL, init?: RequestInit) => {
        asked.push(String(input));
        return fake.fetch(input, init);
      }) as typeof fetch,
      storage: { local: memoryStorage(), session: memoryStorage() },
    });
    const drafts = (await host.signInWithToken("test-token", false)).drafts;
    if (!drafts) throw new Error("GitLab keeps drafts");
    const draft = await drafts.create("goodfellow-draft-carry");
    for (const title of ["One", "Two", "Three"]) {
      await writeChanges(
        draft.store,
        [
          { path: `content/pages/${title.toLowerCase()}.json`, content: `{"title":"${title}"}` },
          { path: "content/pages/about.json", delete: true },
          { path: "public/media/dot.png", bytes: new Uint8Array([0x89, 0x50, title.length]) },
        ],
        { message: title, expectedRevision: await draft.store.revision() },
      );
    }
    // The folders were listed once, for the draft's first save, and nothing written was read back.
    const listings = () => asked.filter((url) => url.includes("/repository/tree?")).length;
    const once = listings();
    expect(once).toBe(EDITABLE_FOLDERS.length);
    const reads = () => asked.filter((url) => /\/blobs\/[0-9a-f]+\/raw/.test(url)).length;
    const read = reads();
    expect(await draft.store.read("content/pages/two.json")).toBe('{"title":"Two"}');
    expect(reads()).toBe(read);
    expect(listings()).toBe(once);
    // What it lists is what GitLab lists.
    const other = await gitlab({
      project: "parish/web/site",
      fetch: fake.fetch,
      storage: { local: memoryStorage(), session: memoryStorage() },
    }).signInWithToken("test-token", false);
    const fresh = other.drafts?.open("goodfellow-draft-carry");
    const listed = await (await fresh)?.store.list("content/pages");
    expect(await draft.store.list("content/pages")).toEqual(listed);
    expect(await draft.store.readBytes("public/media/dot.png")).toEqual(new Uint8Array([0x89, 0x50, 5]));
  });

  it("reports deploys from the commit's pipeline", async () => {
    const { fake, backend } = await signedIn({ deployAfterChecks: 1 });
    const revision0 = await backend.revision();
    expect(await backend.deployStatus("0".repeat(40))).toEqual({ state: "unknown" });
    // Only a commit's id goes in the address, where `..` would reach another of the project's.
    const asked = fake.requests.length;
    expect(await backend.deployStatus("../../pipelines")).toEqual({ state: "unknown" });
    expect(await backend.deployStatus("main")).toEqual({ state: "unknown" });
    // Nor a path that isn't plain, which would reach another of GitLab's addresses with the token.
    await expect(backend.readAt("..", revision0)).rejects.toMatchObject({ status: 400 });
    await expect(backend.readAt("content/../../x", revision0)).rejects.toMatchObject({ status: 400 });
    // Nor a project or branch that would reach another of GitLab's addresses, such as the project's own.
    expect(() => gitlab({ project: ".." })).toThrow();
    expect(() => gitlab({ project: "parish/site", branch: ".." })).toThrow();
    expect(() => gitlab({ project: "parish/site", url: "http://gitlab.example.org" })).toThrow("url");
    for (const path of ["./.gitlab-ci.yml", "content/../.gitlab-ci.yml", "content//site.json"]) {
      await expect(
        backend.write([{ path, content: "" }], { message: "x", expectedRevision: revision0 }),
      ).rejects.toMatchObject({ status: 400 });
    }
    expect(fake.requests.length).toBe(asked);
    const { revision } = await backend.write([{ path: "content/site.json", content: "{}" }], {
      message: "Publish",
      expectedRevision: await backend.revision(),
    });
    expect((await backend.deployStatus(revision)).state).toBe("building");
    expect(await backend.deployStatus(revision)).toEqual({
      state: "live",
      detailsUrl: "https://gitlab.com/parish/web/site/-/jobs/1",
    });
  });

  it("follows Cloudflare's commit status, and counts a commit it hasn't reported on yet as building", async () => {
    const { backend, fake } = await signedIn({ deployAfterChecks: 0, deployJob: "Cloudflare Pages", external: true });
    const { revision } = await backend.write([{ path: "content/site.json", content: "{}" }], {
      message: "Publish",
      expectedRevision: await backend.revision(),
    });
    expect(await backend.deployStatus(revision)).toEqual({
      state: "live",
      detailsUrl: "https://gitlab.com/parish/web/site/-/jobs/1",
    });
    // A commit Cloudflare hasn't reported on yet, after one it has.
    const next = fake.repo.commit([{ path: "content/site.json", content: '{"a":1}' }], "Publish again");
    expect(await backend.deployStatus(next)).toEqual({ state: "building" });
    // One whose commit before had nothing either.
    const unknown = await signedIn({ deployJob: "Cloudflare Pages", external: true });
    const first = unknown.fake.repo.commit([{ path: "content/site.json", content: "{}" }], "First");
    expect(await unknown.backend.deployStatus(first)).toEqual({ state: "unknown" });
  });
});

describe("version history", () => {
  it("lists a file's published versions, newest first, and reads each one", async () => {
    const { fake, host } = setup();
    const backend = await host.signInWithToken("test-token", false);
    const about = (title: string) => `{"version":1,"data":{"root":{"props":{"title":"${title}"}},"content":[]}}`;
    fake.repo.write("content/pages/about.json", about("About us"), "Update About", "Maria");
    fake.repo.write("content/site.json", '{"version":1,"title":"St. Joseph Parish"}', "Update site settings");
    await writeChanges(backend, [{ path: "content/pages/about.json", content: about("Who we are") }], {
      message: "Update Who we are",
      expectedRevision: await backend.revision(),
    });

    const versions = await backend.history("content/pages/about.json");
    expect(versions.map((version) => [version.message, version.author])).toEqual([
      ["Update Who we are", "Test Editor"],
      ["Update About", "Maria"],
      ["Initial commit", "GitLab"],
    ]);
    expect(versions[0]?.date).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(await backend.readAt("content/pages/about.json", versions[1]?.revision ?? "")).toBe(about("About us"));
    expect(await backend.readAt("content/pages/new.json", versions[1]?.revision ?? "")).toBeUndefined();
    expect(await backend.history("content/pages/about.json", { perPage: 2, page: 2 })).toHaveLength(1);
  });

  it("lists the whole site's publishes and reads the site as it was at one", async () => {
    const { fake, host } = setup();
    const backend = await host.signInWithToken("test-token", false);
    const photo = new Uint8Array([0xff, 0xd8, 0xff, 7]);
    fake.repo.commit([{ path: "public/media/church.jpg", bytes: photo }], "Upload church.jpg");
    fake.repo.write("content/pages/about.json", '{"version":1}', "Update About");
    fake.repo.commit([{ path: "public/media/church.jpg", delete: true }], "Delete church.jpg");
    await backend.revision();

    expect((await backend.history("content")).map((version) => version.message)).toEqual([
      "Update About",
      "Initial commit",
    ]);
    const media = await backend.history("public/media");
    expect(media.slice(0, 2).map((version) => version.message)).toEqual(["Delete church.jpg", "Upload church.jpg"]);

    const then = backend.filesAt(media[1]?.revision ?? "");
    expect(await then.list("public/media")).toContain("public/media/church.jpg");
    expect(await then.readBytes("public/media/church.jpg")).toEqual(photo);
    expect(await then.read("content/pages/about.json")).toBe(
      await backend.readAt("content/pages/about.json", media[1]?.revision ?? ""),
    );
    expect(await then.readFiles?.(["content/site.json", "content/pages/missing.json"])).toEqual(
      new Map([["content/site.json", await backend.readAt("content/site.json", media[1]?.revision ?? "")]]),
    );
    // Reading an earlier revision doesn't move the backend's own reads.
    expect(await backend.list("public/media")).not.toContain("public/media/church.jpg");
  });

  it("lists versions up to the revision it's reading", async () => {
    const { fake, host } = setup();
    const backend = await host.signInWithToken("test-token", false);
    await backend.revision();
    fake.repo.write("content/pages/about.json", "{}", "Someone else's change");
    expect((await backend.history("content/pages/about.json")).map((version) => version.message)).toEqual([
      "Initial commit",
    ]);
  });
});

describe("failed rebuilds", () => {
  async function published(failure: Parameters<ReturnType<typeof fakeGitLab>["failBuild"]>[1]) {
    const { fake, host } = setup();
    const backend = await host.signInWithToken("test-token", false);
    const { revision } = await backend.write([{ path: "content/site.json", content: "{}" }], {
      message: "Publish",
      expectedRevision: await backend.revision(),
    });
    fake.failBuild(revision, failure);
    return backend.deployStatus(revision);
  }

  it("finds what goodfellow build said in the job's log", async () => {
    const status = await published({
      trace: [
        "\u001b[32;1m$ npm ci --cache .npm --prefer-offline\u001b[0;m",
        "added 300 packages",
        "\u001b[32;1m$ npx goodfellow build\u001b[0;m",
        'goodfellow-build-problem {"kind":"content","file":"content/pages/about.json","message":"isn\'t valid JSON."}',
        "ERROR: Job failed: exit code 1",
      ].join("\n"),
    });
    expect(status).toMatchObject({
      state: "failed",
      problem: {
        step: "build",
        cause: { kind: "content", file: "content/pages/about.json", message: "isn't valid JSON." },
        detail: "pages: script_failure",
      },
    });
  });

  it("follows the newer publish's build where it cancelled this one's, and reports a cancelled build otherwise", async () => {
    const { fake, host } = setup({ deployAfterChecks: 0 });
    const backend = await host.signInWithToken("test-token", false);
    const { revision } = await backend.write([{ path: "content/site.json", content: "{}" }], {
      message: "Publish",
      expectedRevision: await backend.revision(),
    });
    fake.cancelBuild(revision);
    expect(await backend.deployStatus(revision)).toMatchObject({ state: "failed" });
    const { revision: newer } = await backend.write([{ path: "content/pages/index.json", content: "{}" }], {
      message: "Another publish",
      expectedRevision: await backend.revision(),
    });
    expect(await backend.deployStatus(revision)).toMatchObject({ state: "live" });
    expect(await backend.deployStatus(newer)).toMatchObject({ state: "live" });
  });

  it("tells installing packages, GitLab's own problems, and used-up minutes apart", async () => {
    expect((await published({ trace: "$ npm ci --cache .npm\nnpm ERR! code ERESOLVE\n" })).problem?.step).toBe(
      "install",
    );
    expect((await published({ failureReason: "runner_system_failure" })).problem?.step).toBe("host");
    expect((await published({ failureReason: "ci_quota_exceeded" })).problem?.step).toBe("not-started");
    expect((await published({ job: "pages:deploy" })).problem?.step).toBe("deploy");
  });
});

describe("updates", () => {
  async function site(ci = "pages:\n  script:\n    - npx goodfellow update --publish\n", token = "test-token") {
    const fake = fakeGitLab({
      project: "parish/site",
      files: { ...FILES, ".gitlab-ci.yml": ci },
      tokens: { "test-token": { username: "maria" }, developer: { username: "joseph", accessLevel: 30 } },
    });
    const backend = await gitlab({ project: "parish/site", fetch: fake.fetch }).signInWithToken(token, false);
    if (!backend.updates) throw new Error("No updates");
    return { fake, updates: backend.updates };
  }

  const KEYED = "publish:\n  environment:\n    name: goodfellow-publish\n";

  it("gives the publish job a deploy key of its own, which only its environment gets, and a nightly schedule", async () => {
    const { fake, updates } = await site(KEYED);
    fake.updateSettings.jobTokenPush = true;
    expect(await updates.setup()).toBe("needs-setup");
    await updates.enable?.();
    const [key] = fake.updateSettings.deployKeys;
    expect(fake.updateSettings.deployKeys).toHaveLength(1);
    expect(key).toMatchObject({ title: "Goodfellow publishing", can_push: true });
    expect(key?.key).toMatch(/^ssh-ed25519 /);
    expect(fake.protectedBranches.get("main")?.deployKeys).toEqual([key?.id]);
    const variable = fake.updateSettings.variables.get("GOODFELLOW_DEPLOY_KEY goodfellow-publish");
    expect(variable).toMatchObject({
      masked: true,
      protected: true,
      raw: true,
      environment_scope: "goodfellow-publish",
    });
    expect(atob(variable?.value ?? "")).toMatch(/^-----BEGIN OPENSSH PRIVATE KEY-----\n/);
    expect(fake.updateSettings.variables.size).toBe(1);
    // Job tokens no longer publish: only the publish job does.
    expect(fake.updateSettings.jobTokenPush).toBe(false);
    expect(fake.updateSettings.schedules).toEqual([expect.objectContaining({ ref: "main", cron: "17 4 * * *" })]);
    expect(await updates.setup()).toBe("ready");

    // Turning updates on again makes a new key, since the old one's private half can't be read back.
    await updates.enable?.();
    const [replaced] = fake.updateSettings.deployKeys;
    expect(fake.updateSettings.deployKeys).toHaveLength(1);
    expect(replaced?.id).not.toBe(key?.id);
    expect(fake.protectedBranches.get("main")?.deployKeys).toEqual([replaced?.id]);
    expect(fake.updateSettings.variables.get("GOODFELLOW_DEPLOY_KEY goodfellow-publish")?.value).not.toBe(
      variable?.value,
    );
    expect(fake.updateSettings.schedules).toHaveLength(1);

    const keyId = replaced?.id ?? 0;
    // A wildcard protection covering the branch counts as the branch's.
    fake.protectedBranches.delete("main");
    fake.protectedBranches.set("ma*", { push: 30, merge: 30, forcePush: false, deployKeys: [keyId] });
    expect(await updates.setup()).toBe("ready");
    // An unprotected branch's pipelines never get the protected key.
    fake.protectedBranches.delete("ma*");
    expect(await updates.setup()).toBe("needs-setup");
    // A protection made again without the key, which then can't publish to the main branch.
    fake.protectedBranches.set("main", { push: 30, merge: 30, forcePush: false });
    expect(await updates.setup()).toBe("needs-setup");
    fake.protectedBranches.set("main", { push: 30, merge: 30, forcePush: false, deployKeys: [keyId] });
    expect(await updates.setup()).toBe("ready");
    // The key's variable changed so other branches' or jobs' pipelines could have it.
    const id = "GOODFELLOW_DEPLOY_KEY goodfellow-publish";
    const stored = fake.updateSettings.variables.get(id);
    if (!stored) throw new Error("No variable");
    fake.updateSettings.variables.set(id, { ...stored, protected: false });
    expect(await updates.setup()).toBe("needs-setup");
    fake.updateSettings.variables.set(id, { ...stored, masked: false });
    expect(await updates.setup()).toBe("needs-setup");
  });

  it("makes no key where people who can't change the main branch could reach it from another", async () => {
    const { fake, updates } = await site(KEYED);
    const refused = async (names: string) => {
      await expect(updates.enable?.()).rejects.toMatchObject({
        problem: "exposed",
        message: expect.stringContaining(`: ${names}.`),
      });
      expect(fake.updateSettings.deployKeys).toHaveLength(0);
      expect(fake.updateSettings.variables.size).toBe(0);
    };
    fake.protectedBranches.set("release", { push: 30, merge: 40, forcePush: false });
    fake.protectedBranches.set("team-*", { push: 40, merge: 30, forcePush: false });
    fake.protectedTags.set("v1", 30);
    await refused("release, team-*, and v1");
    for (const name of ["a", "b", "c", "d"])
      fake.protectedBranches.set(name, { push: 30, merge: 30, forcePush: false });
    await refused("release, team-*, a, b, c, and 2 more");
    for (const name of ["release", "team-*", "a", "b", "c", "d"]) fake.protectedBranches.delete(name);
    await refused("v1");
    // Ones only Maintainers change, or nobody does, let no one else reach it, however many there are.
    for (let tag = 1; tag <= 100; tag++) fake.protectedTags.set(`v${tag}`, 40);
    // Someone let through by name may have any role, unless the main branch lets them through too.
    fake.protectedBranches.set("release", { push: 40, merge: 40, forcePush: false, users: [7] });
    await refused("release");
    const now = fake.protectedBranches.get("main");
    if (now) fake.protectedBranches.set("main", { ...now, users: [7] });
    // Whoever has another deploy key's private half could reach it too.
    fake.protectedBranches.set("release", { push: 40, merge: 40, forcePush: false, deployKeys: [90] });
    await refused("release");
    fake.protectedBranches.delete("release");
    fake.protectedBranches.set("frozen", { push: 0, merge: 0, forcePush: false });
    await updates.enable?.();
    expect(fake.updateSettings.deployKeys).toHaveLength(1);
    expect(fake.protectedBranches.get("main")?.users).toEqual([7]);
    // Where Developers may change the main branch itself, others they can change give them nothing more.
    fake.protectedBranches.set("release", { push: 30, merge: 30, forcePush: false });
    const main = fake.protectedBranches.get("main");
    if (main) fake.protectedBranches.set("main", { ...main, push: 30 });
    await updates.enable?.();
    expect(fake.updateSettings.deployKeys).toHaveLength(1);
  });

  it("keeps the publishing key where letting editors publish changes the main branch's protection", async () => {
    const fake = fakeGitLab({
      project: "parish/site",
      files: { ...FILES, ".gitlab-ci.yml": KEYED },
      tokens: { "test-token": { username: "maria" } },
    });
    const backend = await gitlab({ project: "parish/site", fetch: fake.fetch }).signInWithToken("test-token", false);
    await backend.updates?.enable?.();
    const [key] = fake.updateSettings.deployKeys;
    await backend.editors?.letEditorsPublish?.();
    expect(fake.protectedBranches.get("main")).toMatchObject({ push: 30, deployKeys: [key?.id] });
  });

  it("protects an unprotected main branch for Developers, as protected variables need", async () => {
    const { fake, updates } = await site(KEYED);
    fake.protectedBranches.delete("main");
    // Someone let through elsewhere by name may be no Developer; Developers themselves may change the main branch.
    fake.protectedBranches.set("release", { push: 30, merge: 30, forcePush: false, users: [7] });
    await expect(updates.enable?.()).rejects.toMatchObject({ problem: "exposed" });
    expect(fake.updateSettings.deployKeys).toHaveLength(0);
    fake.protectedBranches.set("release", { push: 30, merge: 30, forcePush: false });
    await updates.enable?.();
    expect(fake.protectedBranches.get("main")).toMatchObject({ push: 30, merge: 30 });
    expect(fake.protectedBranches.get("main")?.deployKeys).toHaveLength(1);
  });

  it("lets no role push to the main branch where a wildcard lets only one person or deploy key", async () => {
    const { fake, updates } = await site(KEYED);
    fake.protectedBranches.delete("main");
    fake.protectedBranches.set("*", { push: 0, merge: 40, forcePush: false, users: [7], deployKeys: [90] });
    await updates.enable?.();
    expect(fake.protectedBranches.get("main")).toMatchObject({ push: 0, merge: 40 });
  });

  it("takes the key away again where GitLab won't let it publish to the main branch", async () => {
    const fake = fakeGitLab({
      project: "parish/site",
      files: { ...FILES, ".gitlab-ci.yml": KEYED },
      tokens: { "test-token": { username: "maria" } },
      noProtectionChanges: true,
    });
    const backend = await gitlab({ project: "parish/site", fetch: fake.fetch }).signInWithToken("test-token", false);
    await expect(backend.updates?.enable?.()).rejects.toMatchObject({ problem: "publishing" });
    expect(fake.updateSettings.deployKeys).toEqual([]);
    expect(fake.updateSettings.variables.size).toBe(0);
  });

  it("for pipelines from before the publish job, lets job tokens publish and adds a nightly schedule", async () => {
    const { fake, updates } = await site();
    expect(await updates.setup()).toBe("needs-setup");
    await updates.enable?.();
    expect(fake.updateSettings).toMatchObject({ jobTokenPush: true, schedules: [{ ref: "main", cron: "17 4 * * *" }] });
    expect(await updates.setup()).toBe("ready");
    await updates.enable?.();
    expect(fake.updateSettings.schedules).toHaveLength(1);
    expect(await (await site("pages:\n  script: [npx goodfellow build]\n")).updates.setup()).toBe("missing");
    await expect((await site(undefined, "developer")).updates.enable?.()).rejects.toMatchObject({
      problem: "not-allowed",
    });
  });

  it("lets nothing push where the pipeline has no update job, not even one commented out", async () => {
    for (const ci of [
      "pages:\n  script: [npx goodfellow build]\n",
      "pages:\n  script:\n    # - npx goodfellow update --publish\n    - npx goodfellow build\n",
      "# publish:\n#   environment:\n#     name: goodfellow-publish\npages: {}\n",
    ]) {
      const { fake, updates } = await site(ci);
      expect(await updates.setup()).toBe("missing");
      await expect(updates.enable?.()).rejects.toMatchObject({ problem: "missing" });
      expect(fake.updateSettings.jobTokenPush).toBe(false);
      expect(fake.updateSettings.deployKeys).toEqual([]);
    }
  });

  it("protects the main branch only as far as the wildcards covering it already did", async () => {
    const { fake, updates } = await site(KEYED);
    // Only Maintainers may push to any branch: a protection of main's own for Developers would let more push.
    fake.protectedBranches.delete("main");
    fake.protectedBranches.set("*", { push: 40, merge: 40, forcePush: false });
    await updates.enable?.();
    expect(fake.protectedBranches.get("main")).toMatchObject({ push: 40, merge: 40 });
  });

  it("keeps a wildcard's No one, and reads every page of protections to find it", async () => {
    const closed = await site(KEYED);
    closed.fake.protectedBranches.delete("main");
    closed.fake.protectedBranches.set("m*", { push: 0, merge: 0, forcePush: false });
    await closed.updates.enable?.();
    expect(closed.fake.protectedBranches.get("main")).toMatchObject({ push: 0, merge: 0 });

    const many = await site(KEYED);
    many.fake.protectedBranches.delete("main");
    for (let i = 0; i < 150; i++)
      many.fake.protectedBranches.set(`release-${i}`, { push: 40, merge: 40, forcePush: false });
    // On the second page of GitLab's list.
    many.fake.protectedBranches.set("*", { push: 40, merge: 40, forcePush: false });
    await many.updates.enable?.();
    expect(many.fake.protectedBranches.get("main")).toMatchObject({ push: 40, merge: 40 });
  });

  it("rebuilds the site in a pipeline that only builds it", async () => {
    const { fake, updates } = await site();
    await updates.rebuild?.();
    expect(fake.updateRuns[0]?.variables).toEqual([
      { key: "GOODFELLOW_REBUILD", variable_type: "env_var", value: "true" },
    ]);
  });

  it("keeps when the site rebuilds overnight in its nightly schedule", async () => {
    const { fake, updates } = await site(
      "pages:\n  script:\n    - npx goodfellow nightly --output nightly.env\n    - npx goodfellow update --publish\n",
    );
    const nightly = updates.nightly;
    if (!nightly) throw new Error("No nightly setting");
    expect(await nightly.supported()).toBe(true);
    expect(await (await site()).updates.nightly?.supported()).toBe(false);
    // Not set up yet.
    expect(await nightly.get()).toBeUndefined();
    await expect(nightly.set("off")).rejects.toMatchObject({ problem: "missing" });
    await updates.enable?.();
    expect(await nightly.get()).toBe("changed");

    // Never turns the schedule off, which still counts as set up.
    await nightly.set("off");
    expect(fake.updateSettings.schedules[0]).toMatchObject({ active: false });
    expect(await nightly.get()).toBe("off");
    expect(await updates.setup()).toBe("ready");
    // Every night gives it the variable the pages job reads.
    await nightly.set("always");
    expect(fake.updateSettings.schedules[0]).toMatchObject({
      active: true,
      variables: { GOODFELLOW_NIGHTLY: "always" },
    });
    expect(await nightly.get()).toBe("always");
    await nightly.set("changed");
    expect(fake.updateSettings.schedules[0]?.variables).toEqual({});
    expect(await nightly.get()).toBe("changed");
  });

  it("runs the update with the release asked for, and reads what it did from the log", async () => {
    const { fake, updates } = await site();
    await updates.start("0.5.0");
    expect(fake.updateRuns[0]?.variables).toEqual([
      { key: "GOODFELLOW_UPDATE", variable_type: "env_var", value: "0.5.0" },
    ]);
    // Only a release's name or kind, since GitLab would expand a $VARIABLE in what it's sent.
    await expect(updates.start("$GOODFELLOW_DEPLOY_KEY")).rejects.toThrow("isn't a release");
    expect(fake.updateRuns).toHaveLength(1);
    expect(await updates.lastRun()).toMatchObject({ state: "running" });

    fake.addUpdateRun({
      trace:
        'Updating…\ngoodfellow-update {"state":"updated","from":"0.4.1","to":"0.4.3","kept":[]}\n$ npx goodfellow build',
    });
    expect(await updates.lastRun()).toMatchObject({
      state: "updated",
      result: { from: "0.4.1", to: "0.4.3" },
      detailsUrl: "https://gitlab.com/parish/site/-/pipelines/1001",
    });
  });

  it("reads what the update did from the prepare job, where the pipeline has one", async () => {
    const fake = fakeGitLab({
      project: "parish/site",
      files: { ...FILES, ".gitlab-ci.yml": KEYED },
      tokens: { "test-token": { username: "maria" } },
      updateJob: "prepare",
    });
    const backend = await gitlab({ project: "parish/site", fetch: fake.fetch }).signInWithToken("test-token", false);
    const trace = 'goodfellow-update {"state":"updated","from":"0.4.1","to":"0.4.3","kept":[]}\n';
    fake.addUpdateRun({ trace, publish: "success" });
    expect(await backend.updates?.lastRun()).toMatchObject({ state: "updated", result: { to: "0.4.3" } });
    // Made, but the publish job didn't publish it.
    fake.addUpdateRun({ trace, publish: "failed" });
    expect(await backend.updates?.lastRun()).toMatchObject({ state: "failed" });
  });
});

describe("drafts", () => {
  const about = (title: string) => `{"version":1,"data":{"root":{"props":{"title":"${title}"}},"content":[]}}`;
  const photo = new Uint8Array([0xff, 0xd8, 0xff, 0x00, 0x9f]);

  async function withDraft() {
    const context = setup();
    const backend = await context.host.signInWithToken("test-token", false);
    const drafts = backend.drafts;
    if (!drafts) throw new Error("No drafts");
    const draft = await drafts.create("20261014-abc123");
    await draft.store.write(
      [
        { path: "content/pages/about.json", content: about("About us") },
        { path: "public/media/photo.jpg", bytes: photo },
        { path: "content/pages/index.json", delete: true },
      ],
      { message: "Draft changes", expectedRevision: await draft.store.revision() },
    );
    return { ...context, drafts, draft };
  }

  it("keeps changes on a branch of their own, uploads included", async () => {
    const { fake, draft } = await withDraft();
    expect(fake.repo.files().get("content/pages/about.json")).toBe(FILES["content/pages/about.json"]);
    expect(await draft.changes()).toEqual([
      { path: "content/pages/about.json", content: about("About us") },
      { path: "content/pages/index.json", delete: true },
      { path: "public/media/photo.jpg", bytes: photo },
    ]);
  });

  it("lists the drafts there are, newest first, and the files each changed", async () => {
    const { drafts, draft, fake } = await withDraft();
    await drafts.create("20261015-def456");
    fake.repo.branches.set("feature", fake.repo.head());
    expect(await drafts.list()).toEqual(["20261015-def456", "20261014-abc123"]);
    expect(await draft.paths()).toEqual([
      "content/pages/about.json",
      "content/pages/index.json",
      "public/media/photo.jpg",
    ]);
  });

  it("publishes a draft in one commit, on top of other people's changes to other files, then removes it", async () => {
    const { fake, draft, drafts } = await withDraft();
    fake.repo.write("src/styles.css", "@import 'tailwindcss'; /* changed */");
    const { revision } = await draft.publish("Update About");
    expect(fake.repo.head()).toBe(revision);
    expect(fake.repo.files().get("content/pages/about.json")).toBe(about("About us"));
    expect(fake.repo.files().get("public/media/photo.jpg")).toEqual(photo);
    expect(fake.repo.files().has("content/pages/index.json")).toBe(false);
    await expect(drafts.open("20261014-abc123")).rejects.toMatchObject({ problem: "not-found" });
  });

  it("refuses to publish over someone else's change to the same page, and keeps the draft", async () => {
    const { fake, draft, drafts } = await withDraft();
    fake.repo.write("content/pages/about.json", about("About the parish"));
    await expect(draft.publish("Update About")).rejects.toBeInstanceOf(ConflictError);
    expect((await drafts.open("20261014-abc123")).name).toBe("20261014-abc123");
  });

  it("lists every draft and every one waiting for review, past the first page of merge requests", async () => {
    const { fake, drafts } = await withDraft();
    const names = Array.from({ length: 120 }, (_, n) => `20261020-x${String(n).padStart(5, "0")}`);
    for (const name of names) {
      fake.repo.branches.set(`goodfellow-draft-${name}`, fake.repo.head());
      fake.repo.openReview(`goodfellow-draft-${name}`, name, "");
    }
    expect(await drafts.list()).toHaveLength(121);
    expect(await drafts.reviews()).toHaveLength(120);
  });

  it("submits a draft for review as a merge request, once", async () => {
    const { fake, draft } = await withDraft();
    const first = await draft.submitForReview({ title: "New About page" });
    expect(first.url).toBe("https://gitlab.com/parish/web/site/-/merge_requests/1");
    expect(await draft.submitForReview({ title: "Again" })).toEqual(first);
    expect(fake.repo.reviews).toEqual([
      expect.objectContaining({ branch: "goodfellow-draft-20261014-abc123", target: "main", title: "New About page" }),
    ]);
  });

  it("asks reviewers it finds for their review, lists drafts waiting for it, and closes it when the draft is published", async () => {
    const { fake, draft, drafts } = await withDraft();
    await draft.submitForReview({ title: "New About page", reviewers: ["editor", "nobody"] });
    expect(fake.repo.reviews[0]?.reviewers).toEqual(["editor"]);
    expect(await drafts.reviews()).toEqual([
      {
        name: "20261014-abc123",
        url: "https://gitlab.com/parish/web/site/-/merge_requests/1",
        title: "New About page",
      },
    ]);
    // A merge request from a fork with the same branch name is someone else's: never listed, and never closed.
    const forked = {
      number: fake.repo.reviews.length + 1,
      branch: "goodfellow-draft-20261014-abc123",
      target: "main",
      title: "From a fork",
      description: "",
      state: "open" as const,
      reviewers: [],
      fork: "someone/site",
    };
    fake.repo.reviews.push(forked);
    expect(await drafts.reviews()).toHaveLength(1);
    // Forks' merge requests with the draft's branch name, listed first, don't hide the site's own past a first page.
    fake.repo.reviews.unshift(
      ...Array.from({ length: 25 }, (_, index) => ({ ...forked, number: 100 + index, state: "open" as const })),
    );
    // GitLab keeps a merge request open when its branch goes, so publishing closes it.
    await draft.publish("Update About");
    expect(fake.repo.reviews.find((review) => !review.fork)?.state).toBe("closed");
    expect(forked.state).toBe("open");
    expect(await drafts.reviews()).toEqual([]);
  });

  it("discards a draft, and refuses names it doesn't have", async () => {
    const { fake, draft, drafts } = await withDraft();
    await expect(drafts.create("20261014-abc123")).rejects.toMatchObject({ problem: "exists" });
    await draft.discard();
    expect(fake.repo.branches.has("goodfellow-draft-20261014-abc123")).toBe(false);
    await expect(drafts.open("20261014-abc123")).rejects.toMatchObject({ problem: "not-found" });
  });
});

describe("reading many files", () => {
  it("reads them in one request rather than one each", async () => {
    const { host, fake } = setup();
    const backend = await host.signInWithToken("test-token", false);
    const files = await backend.readFiles?.(["content/site.json", "content/pages/about.json", "content/missing.json"]);
    expect(files).toEqual(
      new Map([
        ["content/site.json", FILES["content/site.json"]],
        ["content/pages/about.json", FILES["content/pages/about.json"]],
      ]),
    );
    expect(fake.graphqlReads).toBe(1);
    await backend.readFiles?.(["content/site.json"]);
    expect(fake.graphqlReads).toBe(1);
  });

  it("says how large files are without reading them", async () => {
    const { host } = setup();
    const backend = await host.signInWithToken("test-token", false);
    const sizes = await backend.fileSizes?.("content");
    expect(sizes?.get("content/site.json")).toBe(new TextEncoder().encode(FILES["content/site.json"]).length);
    expect([...(sizes?.keys() ?? [])].every((path) => path.startsWith("content/"))).toBe(true);
  });
});

describe("a project of content only", () => {
  it("publishes content, and never the site's code, which is kept in a project of its own", async () => {
    const fake = fakeGitLab({ project: "parish/web/site-content", files: FILES });
    const host = gitlab({
      project: "parish/web/site-content",
      contentOnly: true,
      fetch: fake.fetch,
      storage: {},
      location: fakeLocation("https://parish.example/admin/"),
    });
    const backend = await host.signInWithToken("test-token", false);
    expect(backend.contentOnly).toBe(true);
    // Goodfellow's updates run where the code is.
    expect(backend.updates).toBeUndefined();

    const revision = await backend.revision();
    await expect(
      backend.write([{ path: "lib/utils.ts", content: "export {};" }], {
        message: "Add a helper",
        expectedRevision: revision,
      }),
    ).rejects.toBeInstanceOf(CodeChangeError);
    await backend.write([{ path: "content/pages/about.json", content: "{}" }], {
      message: "Update About",
      expectedRevision: revision,
    });
    expect(await (await host.signInWithToken("test-token", false)).read("content/pages/about.json")).toBe("{}");

    const git = host.server?.({ token: "test-token" });
    expect(git?.contentOnly).toBe(true);
    expect((await git?.at(await backend.revision()))?.contentOnly).toBe(true);
  });
});

describe("deploy status of a project that only asks Vercel to rebuild the site", () => {
  it("says nothing of it", async () => {
    const { host } = setup({ deployAfterChecks: 0, deployJob: "rebuild" });
    const backend = await host.signInWithToken("test-token", false);
    const { revision } = await backend.write([{ path: "content/pages/about.json", content: "{}" }], {
      message: "Update About",
      expectedRevision: await backend.revision(),
    });
    expect(await backend.deployStatus(revision)).toEqual({ state: "unknown" });
  });
});

describe("on a full-stack site's server", () => {
  const ALICE = { name: "Alice Editor", email: "alice@example.org" };

  function server() {
    const fake = fakeGitLab({ project: "parish/web/site", files: FILES });
    const git = gitlab({ project: "parish/web/site", fetch: fake.fetch }).server?.({ token: "test-token" });
    if (!git) throw new Error("gitlab() has no server access");
    return { fake, git };
  }

  it("asks a token that renews itself for a new one where GitLab refuses it, and a plain one only once", async () => {
    const fake = fakeGitLab({ project: "parish/web/site", files: FILES });
    const asked: unknown[] = [];
    const token = async (request?: { refresh?: boolean }) => {
      asked.push(request);
      return request?.refresh ? "test-token" : "expired-token";
    };
    const git = gitlab({ project: "parish/web/site", fetch: fake.fetch }).server?.({ token });
    expect(await git?.revision()).toBeTruthy();
    expect(asked.slice(0, 2)).toEqual([undefined, { refresh: true }]);

    const plain = gitlab({ project: "parish/web/site", fetch: fake.fetch }).server?.({ token: "expired-token" });
    await expect(plain?.revision()).rejects.toBeInstanceOf(SignInError);
  });

  it("reads the revision a browser loaded, even after someone publishes", async () => {
    const { fake, git } = server();
    const revision = await git.revision();
    fake.commit([{ path: "content/site.json", content: '{"version":1,"title":"Changed"}' }], "Theirs");
    expect(await (await git.at(revision)).read("content/site.json")).toBe(FILES["content/site.json"]);
    expect(await git.revision()).not.toBe(revision);
  });

  it("publishes in the editor's name, and refuses to save over a newer commit", async () => {
    const { fake, git } = server();
    const revision = await git.revision();
    const saved = await (await git.at(revision, ALICE)).write([{ path: "content/pages/about.json", content: "{}" }], {
      message: "Update About",
      expectedRevision: revision,
    });
    expect(fake.commitAuthors.get(saved.revision)).toEqual(ALICE);
    expect((await (await git.at(saved.revision)).history("content/pages/about.json"))[0]?.author).toBe(ALICE.name);

    await expect(
      (await git.at(revision, ALICE)).write([{ path: "content/site.json", content: "{}" }], {
        message: "Late",
        expectedRevision: revision,
      }),
    ).rejects.toBeInstanceOf(ConflictError);
  });
});

describe("updates in a code project of their own", () => {
  const CODE_CI =
    "update:\n  script:\n    - npx goodfellow update --publish\nbuild:\n  trigger:\n    project: parish/site-content\n";

  /** The content project's backend, whose updates run in the code project, which the fake serves. */
  function contentBackend(fake: ReturnType<typeof fakeGitLab>, token = "test-token") {
    return new GitLabBackend({
      api: { apiUrl: "https://gitlab.com/api/v4", token: async () => token, canRefresh: false, fetch: fake.fetch },
      project: "parish/site-content",
      branch: "main",
      contentOnly: true,
      code: { project: "parish/site", webUrl: "https://gitlab.com" },
      user: { login: "maria" },
      onSignOut: () => {},
    });
  }

  it("follows the code project's update job, and reads the site's release there", async () => {
    const fake = fakeGitLab({
      project: "parish/site",
      files: { ".gitlab-ci.yml": CODE_CI, "package.json": '{"dependencies":{"goodfellow":"0.4.3"}}' },
      updateJob: "update",
      tokens: { "test-token": { username: "maria" } },
    });
    const updates = contentBackend(fake).updates;
    if (!updates?.code) throw new Error("No code project");
    expect(updates.code).toMatchObject({ repo: "parish/site", webUrl: "https://gitlab.com/parish/site" });
    expect(await updates.code.read("package.json")).toContain("0.4.3");
    expect(await updates.code.history("package.json")).toHaveLength(1);

    expect(await updates.setup()).toBe("needs-setup");
    await updates.enable?.();
    expect(await updates.setup()).toBe("ready");
    await updates.start("fixes");
    expect(fake.updateRuns[0]?.variables).toEqual([
      { key: "GOODFELLOW_UPDATE", variable_type: "env_var", value: "fixes" },
    ]);
    fake.addUpdateRun({ trace: 'goodfellow-update {"state":"up-to-date","from":"0.4.3"}\n' });
    expect(await updates.lastRun()).toMatchObject({ state: "up-to-date" });
  });

  it("says when the sign-in can't see the code project", async () => {
    const fake = fakeGitLab({ project: "parish/elsewhere", tokens: { "test-token": { username: "maria" } } });
    const updates = contentBackend(fake).updates;
    expect(await updates?.setup()).toBe("no-access");
    expect(await updates?.lastRun()).toBeUndefined();
  });
});

describe("scheduled builds", () => {
  async function site(token = "test-token", files: Record<string, string> = { ".gitlab-ci.yml": "pages: {}\n" }) {
    const fake = fakeGitLab({
      project: "parish/site",
      files: { ...FILES, ...files },
      visibility: "public",
      tokens: {
        "test-token": { username: "maria" },
        developer: { username: "joseph", accessLevel: 30 },
      },
    });
    const backend = await gitlab({ project: "parish/site", fetch: fake.fetch }).signInWithToken(token, false);
    return { fake, backend, builds: backend.scheduledBuilds };
  }

  it("adds a pipeline schedule at each scheduled time, and removes ones no longer needed", async () => {
    const { fake, backend, builds } = await site("developer");
    // Developers can add schedules for the main branch once they may merge to it, as letting editors publish allows.
    await expect(builds?.sync?.([new Date("2099-01-01T00:00:00Z")])).rejects.toMatchObject({ problem: "not-allowed" });
    const owner = await gitlab({ project: "parish/site", fetch: fake.fetch }).signInWithToken("test-token", false);
    await owner.editors?.letEditorsPublish?.();
    expect(await builds?.timing()).toBe("exact");
    expect(await backend.repositoryVisibility?.()).toBe("public");
    // Someone else's, such as the nightly one, is left alone.
    fake.updateSettings.schedules.push({ id: 99, ref: "main", cron: "17 4 * * *", active: true, owner: "maria" });

    const advent = new Date("2099-11-29T14:00:00Z");
    const fair = new Date("2099-11-01T23:00:00Z");
    await builds?.sync?.([advent, fair, new Date("2000-01-01T00:00:00Z")]);
    expect(fake.updateSettings.schedules.slice(1)).toEqual([
      {
        id: 1,
        ref: "main",
        cron: "0 23 1 11 *",
        cronTimezone: "UTC",
        description: "Goodfellow: build the site for a scheduled change at 2099-11-01T23:00Z",
        active: true,
        owner: "joseph",
        variables: { GOODFELLOW_SCHEDULED_CHANGE: "2099-11-01T23:00Z" },
      },
      expect.objectContaining({
        cron: "0 14 29 11 *",
        variables: { GOODFELLOW_SCHEDULED_CHANGE: "2099-11-29T14:00Z" },
      }),
    ]);

    // Once a time is no longer scheduled, its schedule goes; ones still needed stay as they are.
    await builds?.sync?.([advent]);
    expect(fake.updateSettings.schedules.map((schedule) => schedule.id)).toEqual([99, 2]);
  });

  it("keeps the schedule of a time the caller never knew of, as one someone else scheduled since it loaded", async () => {
    const { fake, builds } = await site();
    const advent = new Date("2099-11-29T14:00:00Z");
    const fair = new Date("2099-11-01T23:00:00Z");
    await builds?.sync?.([advent, fair]);
    expect(fake.updateSettings.schedules).toHaveLength(2);
    // An editor who only ever saw Advent scheduled leaves the fair's schedule alone.
    await builds?.sync?.([advent], { known: [advent] });
    expect(fake.updateSettings.schedules).toHaveLength(2);
    // One who saw the fair scheduled, and took it away, removes it.
    await builds?.sync?.([advent], { known: [advent, fair] });
    expect(fake.updateSettings.schedules.map((schedule) => schedule.variables)).toEqual([
      { GOODFELLOW_SCHEDULED_CHANGE: "2099-11-29T14:00Z" },
    ]);
  });

  it("removes a schedule it couldn't give its variable, which would run the nightly update", async () => {
    const fake = fakeGitLab({ project: "parish/site", files: { ...FILES, ".gitlab-ci.yml": "pages: {}\n" } });
    const failing: typeof fetch = async (input, init) => {
      const request = new Request(input, init);
      if (request.method === "POST" && new URL(request.url).pathname.endsWith("/variables")) {
        return new Response("Server error", { status: 500 });
      }
      return fake.fetch(request);
    };
    const backend = await gitlab({ project: "parish/site", fetch: failing }).signInWithToken("test-token", false);
    await expect(backend.scheduledBuilds?.sync?.([new Date("2099-11-29T14:00:00Z")])).rejects.toThrow();
    expect(fake.updateSettings.schedules).toEqual([]);
  });

  it("says when a site has no pipeline to build it", async () => {
    expect(await (await site("test-token", {})).builds?.timing()).toBe("none");
  });
});
