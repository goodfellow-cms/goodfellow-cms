import { ConflictError, SignInError, type StorageLike, separateSetupLinks } from "@goodfellow-cms/core";
import { github, githubSetup } from "@goodfellow-cms/github";
import { describe, expect, it, vi } from "vitest";
import { SITE, setup, WORKER } from "./test-setup.js";

function memoryStorage(): StorageLike & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => void values.set(key, value),
    removeItem: (key) => void values.delete(key),
  };
}

/** The admin panel in a browser at `start`, signing in through the worker, which the browser's requests reach as a site's would. */
function browser(site: ReturnType<typeof setup>, start = `${SITE}/admin/#/pages`) {
  let href = start;
  const location = {
    href: () => href,
    assign: (url: string) => {
      href = url;
    },
    replace: (url: string) => {
      href = url;
    },
  };
  const storage = { local: memoryStorage(), session: memoryStorage() };
  const fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    if (!request.url.startsWith(WORKER)) return site.fake.fetch(request);
    // Browsers say which page is asking, which is how the worker knows where tokens go.
    const headers = new Headers(request.headers);
    headers.set("origin", new URL(href).origin);
    return site.worker.fetch(new Request(request, { headers }), site.env);
  }) as typeof globalThis.fetch;

  /** Follows GitHub's sign-in, as `login`, from where the admin panel sent the browser back to the admin panel. */
  async function signInOnGitHub(login: string) {
    const started = await site.confirmed(await site.worker.fetch(new Request(href), site.env));
    const authorize = new URL(started.headers.get("location") ?? "");
    const code = site.fake.authorize(login, authorize.searchParams.get("client_id") ?? "");
    const state = authorize.searchParams.get("state") ?? "";
    const back = await site.worker.fetch(
      new Request(`${WORKER}/github/callback?${new URLSearchParams({ code, state })}`),
      site.env,
    );
    href = back.headers.get("location") ?? "";
  }

  /** Follows GitHub's install page, as `login` choosing `repositories`, back to the admin panel, signed in. */
  async function installOnGitHub(login: string, repositories: string[]) {
    const started = await site.confirmed(await site.worker.fetch(new Request(href), site.env));
    const install = new URL(started.headers.get("location") ?? "");
    const slug = install.pathname.split("/")[2] ?? "";
    const { code, installation } = site.fake.install(slug, login, repositories);
    const query = new URLSearchParams({
      code,
      installation_id: String(installation),
      setup_action: "install",
      state: install.searchParams.get("state") ?? "",
    });
    const back = await site.worker.fetch(new Request(`${WORKER}/github/callback?${query}`), site.env);
    href = back.headers.get("location") ?? "";
  }

  /** The admin panel's GitHub sign-in, as a page load makes it. */
  const host = (code?: string) =>
    github({
      repo: "parish/site",
      signIn: WORKER,
      fetch,
      storage,
      location,
      ...(code && { contentOnly: true, code }),
    });
  /** The setup page's GitHub sign-in. */
  const setupHost = () => githubSetup({ signIn: WORKER, fetch, storage, location });
  return { host, setupHost, storage, signInOnGitHub, installOnGitHub, href: () => href };
}

describe("signing in with GitHub through the worker", () => {
  it("signs editors in, names them as the author of what they publish, and keeps them signed in", async () => {
    const site = setup();
    const page = browser(site);
    const host = page.host();
    expect(host.canRedirect).toBe(true);
    await host.startRedirect(true);
    expect(page.href()).toMatch(new RegExp(`^${WORKER}/github/start\\?`));
    await page.signInOnGitHub("maria");

    const backend = await page.host().restore();
    expect(page.href()).toBe(`${SITE}/admin/#/pages`);
    expect(backend?.user).toEqual({ login: "maria", name: "Maria", avatarUrl: "https://avatars.example/maria" });
    // What's kept is the sealed session, never a GitHub token.
    const saved = page.storage.local.values.get("goodfellow:github:parish/site") ?? "";
    expect(JSON.parse(saved)).toMatchObject({ type: "worker" });
    expect(saved).not.toMatch(/gh[usr]_/);

    const expectedRevision = await backend?.revision();
    const { revision } = (await backend?.write([{ path: "content/pages/about.json", content: "{}\n" }], {
      message: "Add About",
      expectedRevision: expectedRevision ?? "",
    })) ?? { revision: "" };
    expect(site.fake.repo.files(revision).get("content/pages/about.json")).toBe("{}\n");
    expect(site.fake.commitAuthors.get(revision)).toMatchObject({
      name: "Maria",
      email: "4242+maria@users.noreply.github.com",
    });
    site.fake.repo.write("content/pages/about.json", "{ }\n");
    await expect(
      backend?.write([{ path: "content/pages/about.json", content: "[]\n" }], {
        message: "Edit",
        expectedRevision: revision,
      }),
    ).rejects.toBeInstanceOf(ConflictError);

    const again = await page.host().restore();
    expect(again?.user.login).toBe("maria");
    // The person's own GitHub token was revoked as soon as they'd signed in.
    expect(site.fake.issued.filter((item) => item.kind === "user").every((item) => item.revoked)).toBe(true);
    again?.signOut();
    expect(page.storage.local.values.size).toBe(0);
    // Signing out revokes the token the admin panel was using, in the background.
    await vi.waitFor(() => expect(site.fake.issued.at(-1)).toMatchObject({ kind: "installation", revoked: true }));
  });

  it("says a sign-in didn't finish where what this tab kept of it can't be read, cleaning the address first", async () => {
    const site = setup();
    const page = browser(site);
    await page.host().startRedirect(false);
    await page.signInOnGitHub("maria");
    for (const storage of [page.storage.session, page.storage.local]) {
      for (const key of storage.values.keys()) if (key.includes("pending")) storage.values.set(key, "{not json");
    }
    await expect(page.host().restore()).rejects.toMatchObject({ problem: "redirect-failed" });
    expect(page.href()).not.toContain("goodfellow_sign_in");
  });

  it("is offered only on the site's own address, never on this computer", async () => {
    const site = setup();
    expect(browser(site, "http://localhost:4321/admin/").host().canRedirect).toBe(false);
    const elsewhere = browser(site, "https://elsewhere.example/admin/").host();
    expect(elsewhere.canRedirect).toBe(true);
    await expect(elsewhere.startRedirect(false)).rejects.toMatchObject({ problem: "wrong-address" });
    expect(github({ repo: "parish/site", signIn: false }).canRedirect).toBe(false);
  });

  it("says where to install Goodfellow when it isn't installed, and why someone can't sign in", async () => {
    const notInstalled = browser(setup({ installed: false })).host();
    const error = await notInstalled.startRedirect(false).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(SignInError);
    expect(error).toMatchObject({
      problem: "not-installed",
      link: "https://github.com/apps/goodfellow-cms/installations/new",
    });

    const page = browser(setup());
    await page.host().startRedirect(false);
    await page.signInOnGitHub("reader");
    await expect(page.host().restore()).rejects.toMatchObject({ problem: "cant-publish" });
  });

  it("installs Goodfellow on the site and signs in, in one go", async () => {
    const page = browser(setup({ installed: false }));
    await expect(page.host().startRedirect(false)).rejects.toMatchObject({ problem: "not-installed" });
    await page.host().startRedirect(false, { install: true });
    expect(page.href()).toMatch(new RegExp(`^${WORKER}/github/start\\?.*install=1`));
    await page.installOnGitHub("olivia", ["parish/site"]);
    const backend = await page.host().restore();
    expect(page.href()).toBe(`${SITE}/admin/#/pages`);
    expect(backend?.user.login).toBe("olivia");
  });

  it("lets owners sign in with the owners' app for this tab only, to change editors", async () => {
    const site = setup();
    const page = browser(site);
    await page.host().startRedirect(false);
    await page.signInOnGitHub("olivia");
    const signedIn = await page.host().restore();
    expect(signedIn?.ownerAccess?.startRedirect).toBeDefined();
    await signedIn?.ownerAccess?.startRedirect?.();
    await page.signInOnGitHub("olivia");

    const backend = await page.host().restore();
    expect(page.href()).toBe(`${SITE}/admin/#/pages`);
    expect(backend?.ownerAccess?.active).toBe(true);
    await backend?.editors?.setRole({ id: "reader", login: "reader", role: "editor" }, "owner");
    expect(site.fake.collaborators.get("reader")).toBe("admin");
    // Nothing of the owner's sign-in is saved.
    expect(page.storage.local.values.size + page.storage.session.values.size).toBe(1);

    const editor = browser(site);
    await editor.host().startRedirect(false);
    await editor.signInOnGitHub("maria");
    const maria = await editor.host().restore();
    await maria?.ownerAccess?.startRedirect?.();
    await editor.signInOnGitHub("maria");
    const notOwner = await editor.host().restore();
    expect(notOwner?.ownerAccess?.active).toBe(false);
    expect(notOwner?.ownerAccess?.problem).toMatchObject({ problem: "not-owner" });
  });

  it("creates a site's repository for the setup page, with its first commit by the person", async () => {
    const site = setup();
    const page = browser(site, "https://setup.example/new-site/");
    expect(page.setupHost().canRedirect).toBe(true);
    await page.setupHost().startRedirect();
    await page.signInOnGitHub("maria");
    const account = await page.setupHost().restore();
    expect(page.href()).toBe("https://setup.example/new-site/");
    expect(account?.user.login).toBe("maria");
    const owners = (await account?.owners()) ?? [];
    expect(owners.map((owner) => [owner.path, owner.installUrl])).toEqual([
      ["maria", undefined],
      ["parish", undefined],
    ]);
    const [mine] = owners;
    if (!mine || !account) throw new Error("Not signed in");
    expect(await account.isAvailable(mine, "new-site")).toBe(true);

    const created = await account.createSite({
      owner: mine,
      name: "new-site",
      private: false,
      pages: true,
      files: [
        { path: "index.md", content: "Hello\n" },
        { path: ".github/workflows/deploy.yml", content: "on: push\n" },
      ],
      message: "Create the site",
    });
    expect(created).toMatchObject({
      repo: "maria/new-site",
      siteUrl: "https://maria.github.io/new-site/",
      signInInstallUrl: "https://github.com/apps/goodfellow-cms/installations/new",
      warnings: ["sign-in-not-installed"],
    });
    const repo = site.fake.created.get("maria/new-site");
    expect(repo?.repo.files("main").get(".github/workflows/deploy.yml")).toBe("on: push\n");
    expect(repo?.rulesets).toHaveLength(1);
    expect(site.fake.commitAuthors.get(repo?.repo.head("main") ?? "")).toMatchObject({ name: "Maria" });
    // Nothing more can be done with the sign-in: the person's own token was kept only until the repository existed.
    await expect(account.isAvailable(mine, "other-site")).rejects.toMatchObject({ problem: "invalid" });

    const other = browser(site, "https://setup.example/new-site/");
    await other.setupHost().startRedirect();
    await other.signInOnGitHub("olivia");
    const olivia = await other.setupHost().restore();
    const [own] = (await olivia?.owners()) ?? [];
    expect(own?.installUrl).toBe("https://github.com/apps/goodfellow-cms-owner/installations/new");
    await expect(
      olivia?.createSite({ owner: own as never, name: "x", private: false, pages: false, files: [], message: "x" }),
    ).rejects.toMatchObject({ problem: "not-installed" });
  });

  it("gives the setup page only https links from the sign-in service, as the admin panel's sign-in takes them", async () => {
    const site = setup();
    const worker = site.worker.fetch.bind(site.worker);
    // A sign-in service that answers with links that would run code where the setup page shows them.
    site.worker.fetch = async (request, env) => {
      const answer = await worker(request, env);
      const path = new URL(request.url).pathname;
      if (path !== "/github/setup/owners" && path !== "/github/setup/repository") return answer;
      const body = (await answer.json()) as Record<string, unknown>;
      return Response.json(
        { ...body, installUrl: "javascript:alert(1)", ...(body.repo ? { editInstallUrl: "javascript:alert(2)" } : {}) },
        { status: answer.status, headers: answer.headers },
      );
    };
    const page = browser(site, "https://setup.example/new-site/");
    await page.setupHost().startRedirect();
    await page.signInOnGitHub("olivia");
    const olivia = await page.setupHost().restore();
    const [own] = (await olivia?.owners()) ?? [];
    expect(own?.installUrl).toBeUndefined();

    const other = browser(site, "https://setup.example/new-site/");
    await other.setupHost().startRedirect();
    await other.signInOnGitHub("maria");
    const maria = await other.setupHost().restore();
    const [mine] = (await maria?.owners()) ?? [];
    if (!mine || !maria) throw new Error("Not signed in");
    const created = await maria.createSite({
      owner: mine,
      name: "new-site",
      private: false,
      pages: false,
      files: [{ path: "index.md", content: "Hello\n" }],
      message: "Create the site",
    });
    expect(created.signInInstallUrl).toBeUndefined();
  });

  it("follows the updates of a site's code repository, where its content is in a repository of its own", async () => {
    const site = setup({ repositories: ["parish/site-code"] });
    const code = site.fake.addRepo("parish/site-code", {
      files: {
        "goodfellow.config.tsx":
          'backend: github({ repo: "parish/site", contentOnly: true, code: "parish/site-code" }),\n',
        "package.json": '{"dependencies":{"goodfellow":"0.4.1"}}\n',
        ".github/workflows/update.yml": "run: npx goodfellow update --publish\n",
      },
      collaborators: { maria: "read" },
      private: true,
    });
    const page = browser(site);
    await page.host("parish/site-code").startRedirect(false);
    await page.signInOnGitHub("maria");
    const backend = await page.host("parish/site-code").restore();
    const updates = backend?.updates;
    expect(updates?.code?.repo).toBe("parish/site-code");
    expect(await updates?.code?.read("package.json")).toContain("0.4.1");
    expect(await updates?.setup()).toBe("ready");
    // The code repository's token can't change it.
    const codeToken = site.fake.issued.find((item) => item.repositories?.includes("parish/site-code"));
    expect(codeToken?.permissions).toEqual({ actions: "read", contents: "read", metadata: "read" });

    // Once the code no longer names the site, its token stops, and the screen says the sign-in can't see it.
    code.repo.write("goodfellow.config.tsx", 'backend: github({ repo: "parish/elsewhere" }),\n');
    const again = await page.host("parish/site-code").restore();
    expect(await again?.updates?.setup()).toBe("no-access");
    again?.signOut();
  });

  it("tells the setup page which repository it made where the worker couldn't finish making it", async () => {
    // GitHub won't give the new repository's token, however long the worker waits.
    const site = setup({ newRepositoryLag: 100 });
    const page = browser(site, "https://setup.example/new-site/");
    await page.setupHost().startRedirect();
    await page.signInOnGitHub("maria");
    const account = await page.setupHost().restore();
    const [mine] = (await account?.owners()) ?? [];
    if (!mine || !account) throw new Error("Not signed in");
    const made: string[] = [];
    await expect(
      account.createSite(
        { owner: mine, name: "site", private: true, pages: false, files: [], message: "Create" },
        undefined,
        (repo) => made.push(repo),
      ),
    ).rejects.toThrow();
    expect(site.fake.created.has("maria/site")).toBe(true);
    expect(made).toEqual(["maria/site"]);
  });

  it("creates and connects a site's private code and content repositories for the setup page", async () => {
    const site = setup();
    const page = browser(site, "https://setup.example/new-site/");
    await page.setupHost().startRedirect();
    await page.signInOnGitHub("maria");
    const account = await page.setupHost().restore();
    const [mine] = (await account?.owners()) ?? [];
    if (!mine || !account) throw new Error("Not signed in");
    const base = { owner: mine, private: true, files: [{ path: "README.md", content: "Hi\n" }], message: "Create" };
    await account.createSite({ ...base, name: "site", pages: false, more: true });
    const content = await account.createSite({
      ...base,
      name: "site-content",
      pages: true,
      link: {
        code: "maria/site",
        content: "maria/site-content",
        private: true,
        links: separateSetupLinks({ git: "github", host: "github-pages", build: "content" }),
      },
    });
    expect(content.warnings).not.toContain("connect-unavailable");
    expect(site.fake.created.get("maria/site")?.deployKeys).toHaveLength(1);
    expect(site.fake.created.get("maria/site-content")?.secrets.get("GOODFELLOW_CODE_KEY")).toMatch(/OPENSSH/);
    expect(site.fake.created.get("maria/site")?.secrets.get("GOODFELLOW_CONTENT_KEY")).toMatch(/OPENSSH/);
    // The person's own token was kept until the last repository existed.
    expect(site.fake.issued.filter((item) => item.kind === "user").every((item) => item.revoked)).toBe(true);
  });
});
