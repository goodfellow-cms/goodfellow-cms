import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fakeBitbucket } from "@goodfellow-cms/bitbucket/testing";
import { blocks } from "@goodfellow-cms/blocks";
import { type FakeGitHubApp, fakeGitHub } from "@goodfellow-cms/github/testing";
import { fakeGitLab } from "@goodfellow-cms/gitlab/testing";
import type { Screenshotter } from "@goodfellow-cms/mcp";
import { describeSite } from "@goodfellow-cms/react";
import { base64UrlEncode, challengeFor } from "@goodfellow-cms/worker/seal";
import { testKeyPair } from "@goodfellow-cms/worker/testing";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { describe, expect, it } from "vitest";
import { type ConnectorEnv, createConnector } from "./connector.js";
import { PERMISSIONS } from "./github.js";
import { memoryGrants, REFRESH_GRACE_MS } from "./grants.js";

const CONNECTOR = "https://claude.goodfellow.example";
const CLAUDE = "https://claude.ai/api/mcp/auth_callback";
const SITE = "https://parish.example";
const starter = resolve(import.meta.dirname, "../../../templates/starter");

function starterFiles(): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of readdirSync(join(starter, "content"), { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name)
      .slice(starter.length + 1)
      .split("\\")
      .join("/");
    files[path] = readFileSync(join(starter, path), "utf8");
  }
  const site = JSON.parse(files["content/site.json"] ?? "{}");
  files["content/site.json"] = `${JSON.stringify({ ...site, url: SITE }, null, 2)}\n`;
  return files;
}

const key = await testKeyPair();
const description = describeSite({ blocks });

function setup(
  options: {
    installed?: boolean;
    screenshots?: Screenshotter;
    push?: boolean;
    /** The projects GitLab lists for the person, where the test gives more than the fake's one. */
    gitlabProjects?: string[];
    /** The default branch of every one of them, `main` unless it says. */
    gitlabBranch?: string;
  } = {},
) {
  const app: FakeGitHubApp = {
    id: "301",
    slug: "goodfellow-for-claude",
    clientId: "Iv1.claude",
    clientSecret: "claude-secret",
    publicKey: key.publicKey,
    permissions: { contents: "write", pull_requests: "write", metadata: "read" },
    installations:
      options.installed === false
        ? []
        : [{ id: 31, account: "parish", accountType: "Organization", repositories: ["parish/site"] }],
  };
  const github = fakeGitHub({
    repo: "parish/site",
    files: starterFiles(),
    tokens: { maria: { login: "maria", name: "Maria", id: 4242, push: options.push } },
    orgs: ["parish"],
    apps: [app],
  });
  const gitlab = fakeGitLab({
    project: "parish/site",
    url: "https://gitlab.example",
    files: starterFiles(),
    oauth: { clientId: "gl-client", user: { username: "maria", name: "Maria" } },
  });
  const bitbucket = fakeBitbucket({
    repo: "parish/site",
    files: starterFiles(),
    tokens: {},
    oauth: {
      clientId: "bb-key",
      secret: "bb-secret",
      callback: `${CONNECTOR}/connect/bitbucket/callback`,
      user: { nickname: "maria", displayName: "Maria", permission: "write" },
    },
  });
  const documents = new Map<string, unknown>();
  const outgoing: string[] = [];
  /** Hosts that can't be reached, as when the network drops. */
  const unreachable = new Set<string>();
  /** Hosts whose answers are lost on the way back, after they've done what was asked. */
  const lost = new Set<string>();
  /** Hosts whose requests arrive late, after the connector has given up on them (`deliverLate()`). */
  const late = new Set<string>();
  const held: Array<{ host: string; request: Request }> = [];
  const fetcher = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const request = new Request(input, init);
    const { host, pathname } = new URL(request.url);
    outgoing.push(request.url);
    if (unreachable.has(host)) throw new TypeError("fetch failed");
    if (late.has(host)) {
      held.push({ host, request: request.clone() });
      throw new TypeError("fetch failed");
    }
    if (lost.has(host)) {
      await (host === "gitlab.example" ? gitlab : bitbucket).fetch(request);
      throw new TypeError("fetch failed");
    }
    if (host === "api.github.com" || host === "github.com") return github.fetch(request);
    if (host === "gitlab.example" && options.gitlabProjects && pathname === "/api/v4/projects") {
      return Response.json(
        options.gitlabProjects.map((project) => ({
          path_with_namespace: project,
          default_branch: options.gitlabBranch ?? "main",
        })),
      );
    }
    if (host === "gitlab.example") return gitlab.fetch(request);
    if (host === "api.bitbucket.org" || host === "bitbucket.org") return bitbucket.fetch(request);
    if (request.url === `${SITE}/goodfellow-site.json`) return Response.json(description);
    if (documents.has(request.url)) return Response.json(documents.get(request.url));
    return new Response(`No ${host}${pathname}`, { status: 404 });
  }) as typeof fetch;
  const grants = memoryGrants();
  let clock = Date.now();
  const connector = createConnector({
    fetch: fetcher,
    now: () => clock,
    grants: () => grants,
    screenshots: async () => options.screenshots,
  });
  const env: ConnectorEnv = {
    SESSION_KEY: base64UrlEncode(crypto.getRandomValues(new Uint8Array(32))),
    GITHUB_APP_ID: app.id,
    GITHUB_APP_SLUG: app.slug,
    GITHUB_CLIENT_ID: app.clientId,
    GITHUB_CLIENT_SECRET: app.clientSecret,
    GITHUB_PRIVATE_KEY: key.pem,
    GITLAB_URL: "https://gitlab.example",
    GITLAB_CLIENT_ID: "gl-client",
    GITLAB_CLIENT_SECRET: "gl-secret",
    BITBUCKET_CLIENT_ID: "bb-key",
    BITBUCKET_CLIENT_SECRET: "bb-secret",
  };

  /** A browser: it keeps the connector's cookies. */
  const jar = new Map<string, string>();
  async function visit(path: string, init: RequestInit = {}) {
    const cookie = [...jar].map(([name, value]) => `${name}=${value}`).join("; ");
    const response = await connector.fetch(
      new Request(path.startsWith("http") ? path : `${CONNECTOR}${path}`, {
        ...init,
        headers: { ...(cookie && { cookie }), ...(init.headers as Record<string, string>) },
      }),
      env,
    );
    for (const header of response.headers.getSetCookie()) {
      const [pair = ""] = header.split(";");
      const [name = "", value = ""] = pair.split("=");
      if (value) jar.set(name, value);
      else jar.delete(name);
    }
    return response;
  }
  const post = (path: string, body: Record<string, string | string[]>) => {
    const form = new URLSearchParams();
    for (const [name, value] of Object.entries(body)) for (const item of [value].flat()) form.append(name, item);
    return visit(path, {
      method: "POST",
      body: form.toString(),
      headers: { "content-type": "application/x-www-form-urlencoded" },
    });
  };

  async function register(redirectUri = CLAUDE) {
    const response = await visit("/register", {
      method: "POST",
      body: JSON.stringify({ client_name: "Claude", redirect_uris: [redirectUri] }),
      headers: { "content-type": "application/json" },
    });
    expect(response.status).toBe(201);
    return ((await response.json()) as { client_id: string }).client_id;
  }

  /** Claude's side of `/authorize`, up to the page asking where the site is. */
  async function startAuthorize(clientId: string, redirectUri = CLAUDE) {
    const verifier = base64UrlEncode(crypto.getRandomValues(new Uint8Array(32)));
    const query = new URLSearchParams({
      response_type: "code",
      client_id: clientId,
      redirect_uri: redirectUri,
      code_challenge: await challengeFor(verifier),
      code_challenge_method: "S256",
      state: "claude-state",
      resource: `${CONNECTOR}/mcp`,
    });
    const response = await visit(`/authorize?${query}`);
    const html = await response.text();
    return {
      response,
      html,
      verifier,
      link: (host: string) => html.match(new RegExp(`href="(/connect/${host}\\?request=[^"]+)"`))?.[1] ?? "",
    };
  }

  /** Signs in with GitHub as `login` and comes back to the page choosing sites. */
  async function signInWithGitHub(clientId: string, login = "maria") {
    const started = await startAuthorize(clientId);
    const toGitHub = await visit(started.link("github"));
    expect(toGitHub.status).toBe(302);
    const authorize = new URL(toGitHub.headers.get("location") ?? "");
    expect(authorize.origin + authorize.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${CONNECTOR}/connect/github/callback`);
    const code = github.authorize(login, authorize.searchParams.get("client_id") ?? "");
    const callback = await visit(
      `/connect/github/callback?${new URLSearchParams({ code, state: authorize.searchParams.get("state") ?? "" })}`,
    );
    return { ...started, callback, page: await callback.text(), state: authorize.searchParams.get("state") ?? "" };
  }

  async function allow(page: string, sites: string[]) {
    const picker = page.match(/name="picker" value="([^"]+)"/)?.[1] ?? "";
    return post("/connect/confirm", { picker, site: sites });
  }

  async function exchange(clientId: string, code: string, verifier: string) {
    return post("/token", {
      grant_type: "authorization_code",
      code,
      redirect_uri: CLAUDE,
      client_id: clientId,
      code_verifier: verifier,
    });
  }

  async function connectGitHub() {
    const clientId = await register();
    const { page, verifier } = await signInWithGitHub(clientId);
    const back = new URL((await allow(page, ["parish/site"])).headers.get("location") ?? "");
    const response = await exchange(clientId, back.searchParams.get("code") ?? "", verifier);
    expect(response.status).toBe(200);
    const tokens = (await response.json()) as { access_token: string; refresh_token: string; expires_in: number };
    return { clientId, tokens };
  }

  async function mcp(access: string) {
    const client = new Client({ name: "test", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(`${CONNECTOR}/mcp`), {
        fetch: (input, init) => connector.fetch(new Request(input, init), env),
        requestInit: { headers: { authorization: `Bearer ${access}` } },
      }),
    );
    async function call(name: string, args: Record<string, unknown> = {}) {
      const result = (await client.callTool({ name, arguments: args })) as {
        isError?: boolean;
        content: Array<{ type: string; text?: string }>;
      };
      const text = result.content[0]?.text ?? "";
      return { isError: result.isError === true, text, json: () => JSON.parse(text) };
    }
    return { client, call };
  }

  return {
    app,
    github,
    gitlab,
    bitbucket,
    unreachable,
    lost,
    late,
    /** Lets the requests held back reach their hosts at last, giving each answer's status. */
    async deliverLate() {
      const statuses: number[] = [];
      for (const { host, request } of held.splice(0)) {
        statuses.push((await (host === "gitlab.example" ? gitlab : bitbucket).fetch(request)).status);
      }
      return statuses;
    },
    grants,
    documents,
    outgoing,
    env,
    connector,
    jar,
    visit,
    post,
    register,
    startAuthorize,
    signInWithGitHub,
    allow,
    exchange,
    connectGitHub,
    mcp,
    tick: (ms: number) => {
      clock += ms;
    },
  };
}

describe("finding how to connect", () => {
  it("answers Claude's first request with where to sign in", async () => {
    const { visit } = setup();
    const response = await visit("/mcp", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "initialize", params: {} }),
      headers: { "content-type": "application/json", accept: "application/json, text/event-stream" },
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toBe(
      `Bearer resource_metadata="${CONNECTOR}/.well-known/oauth-protected-resource/mcp"`,
    );
    const resource = await (await visit("/.well-known/oauth-protected-resource/mcp")).json();
    expect(resource).toMatchObject({ resource: `${CONNECTOR}/mcp`, authorization_servers: [CONNECTOR] });
    const server = await (await visit("/.well-known/oauth-authorization-server")).json();
    expect(server).toMatchObject({
      issuer: CONNECTOR,
      authorization_endpoint: `${CONNECTOR}/authorize`,
      token_endpoint: `${CONNECTOR}/token`,
      registration_endpoint: `${CONNECTOR}/register`,
      code_challenge_methods_supported: ["S256"],
      token_endpoint_auth_methods_supported: ["none"],
      client_id_metadata_document_supported: true,
    });
  });

  it("registers only clients going back to https:// addresses or apps on this computer", async () => {
    const { visit } = setup();
    for (const uri of ["http://claude.example/callback", "javascript:alert(1)", "https://claude.example/#x"]) {
      const response = await visit("/register", {
        method: "POST",
        body: JSON.stringify({ redirect_uris: [uri] }),
        headers: { "content-type": "application/json" },
      });
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ error: "invalid_redirect_uri" });
    }
    const local = await visit("/register", {
      method: "POST",
      body: JSON.stringify({ client_name: "Claude Code", redirect_uris: ["http://localhost:3118/callback"] }),
      headers: { "content-type": "application/json" },
    });
    expect(local.status).toBe(201);
  });
});

describe("connecting with GitHub", () => {
  it("lets the person choose sites, and gives Claude tokens for those only", async () => {
    const { github, register, startAuthorize, signInWithGitHub, allow, exchange, jar } = setup();
    const clientId = await register();
    const { response, html } = await startAuthorize(clientId);
    // A page asking which host, which says where Claude will go back to.
    expect(response.status).toBe(200);
    expect(response.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    expect(html).toContain("Sign in with GitHub");
    expect(html).toContain("Sign in with GitLab");
    expect(html).toContain("Sign in with Bitbucket");
    // Any app can call itself Claude, so the page names where it goes back to first.
    expect(html).toContain("<h1>Connect claude.ai to your sites</h1>");

    const { page, verifier, callback } = await signInWithGitHub(clientId);
    expect(page).toContain("Allow claude.ai</button>");
    expect(callback.status).toBe(200);
    expect(page).toContain('value="parish/site"');
    // The form may go on to Claude's address, and nowhere else.
    expect(callback.headers.get("content-security-policy")).toContain("form-action 'self' https://claude.ai");
    // The person's own GitHub token was revoked once it had shown who they are.
    const own = github.issued.filter((item) => item.kind === "user");
    expect(own).toHaveLength(1);
    expect(own.every((item) => item.revoked)).toBe(true);

    const allowed = await allow(page, ["parish/site"]);
    expect(allowed.status).toBe(303);
    const back = new URL(allowed.headers.get("location") ?? "");
    expect(back.origin + back.pathname).toBe(CLAUDE);
    expect(back.searchParams.get("state")).toBe("claude-state");
    expect(back.searchParams.get("iss")).toBe(CONNECTOR);
    expect(jar.size).toBe(0);
    const code = back.searchParams.get("code") ?? "";

    // Only with the verifier Claude kept.
    expect((await exchange(clientId, code, "x".repeat(43))).status).toBe(400);
    const tokens = await exchange(clientId, code, verifier);
    expect(tokens.status).toBe(200);
    const body = (await tokens.json()) as Record<string, unknown>;
    expect(body).toMatchObject({ token_type: "Bearer", expires_in: 3600 });
    expect(JSON.stringify(body)).not.toContain(own[0]?.token ?? "none");
  });

  it("lists a hundred sites with long names, and connects one of them", async () => {
    const context = setup();
    const names = Array.from({ length: 99 }, (_, i) => `parish/${"a-rather-long-repository-name-".repeat(2)}${i}`);
    for (const name of names) context.github.addRepo(name, { files: { "package.json": "{}\n" } });
    const installation = context.app.installations[0];
    if (installation && Array.isArray(installation.repositories)) installation.repositories.push(...names);
    const clientId = await context.register();
    const { page } = await context.signInWithGitHub(clientId);
    const picker = page.match(/name="picker" value="([^"]+)"/)?.[1] ?? "";
    // Longer than a sealed value that travels in an address may be.
    expect(picker.length).toBeGreaterThan(16_384);
    expect(page.match(/name="site"/g)).toHaveLength(100);
    const allowed = await context.allow(page, [names[0] ?? ""]);
    expect(allowed.status).toBe(303);
    expect(new URL(allowed.headers.get("location") ?? "").searchParams.get("code")).toBeTruthy();
  });

  it("lists as many sites as its form can hold, and says when there were more", async () => {
    // A hundred GitLab projects with the longest paths GitLab allows in subgroups.
    const projects = Array.from(
      { length: 100 },
      (_, i) => `parish/${"subgroup-".repeat(28)}${String(i).padStart(3, "0")}`,
    );
    const context = setup({ gitlabProjects: ["parish/site", ...projects], gitlabBranch: `release/${"a".repeat(100)}` });
    const clientId = await context.register();
    const started = await context.startAuthorize(clientId);
    const authorize = new URL((await context.visit(started.link("gitlab"))).headers.get("location") ?? "");
    const page = await (await context.visit(context.gitlab.authorize(authorize.toString()))).text();
    const listed = page.match(/name="site"/g)?.length ?? 0;
    expect(listed).toBeGreaterThan(1);
    expect(listed).toBeLessThan(100);
    expect(page).toContain(`These are the first ${listed} of your 100 sites`);
    // As many as a connection may have, with names this long, can't all be carried in its code and tokens.
    const many = await context.allow(page, projects.slice(0, 20));
    expect(many.status).toBe(400);
    expect(await many.text()).toContain("choose fewer");
    const allowed = await context.allow(page, ["parish/site"]);
    expect(allowed.status).toBe(303);
  });

  it("refuses a code used twice, and ends the connection it made", async () => {
    const { register, signInWithGitHub, allow, exchange, post } = setup();
    const clientId = await register();
    const { page, verifier } = await signInWithGitHub(clientId);
    const code =
      new URL((await allow(page, ["parish/site"])).headers.get("location") ?? "").searchParams.get("code") ?? "";
    const first = (await (await exchange(clientId, code, verifier)).json()) as { refresh_token: string };
    const again = await exchange(clientId, code, verifier);
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ error: "invalid_grant" });
    const refresh = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: first.refresh_token,
      client_id: clientId,
    });
    expect(refresh.status).toBe(400);
    // Nor a third time, once the connection has ended.
    expect((await exchange(clientId, code, verifier)).status).toBe(400);
  });

  it("refreshes once with each refresh token", async () => {
    const { connectGitHub, post, tick } = setup();
    const { clientId, tokens } = await connectGitHub();
    const refresh = (token: string) =>
      post("/token", { grant_type: "refresh_token", refresh_token: token, client_id: clientId });
    const next = await refresh(tokens.refresh_token);
    expect(next.status).toBe(200);
    const renewed = (await next.json()) as { refresh_token: string; access_token: string };
    expect(renewed.refresh_token).not.toBe(tokens.refresh_token);
    // Asked again at once, as after an answer Claude didn't get, the old one still works.
    expect((await refresh(tokens.refresh_token)).status).toBe(200);
    tick(REFRESH_GRACE_MS + 1_000);
    // Later, the old one again: someone else may have it, so the connection ends, and the new one stops working too.
    expect((await refresh(tokens.refresh_token)).status).toBe(400);
    expect((await refresh(renewed.refresh_token)).status).toBe(400);
    // Another client can't use it.
    expect(
      (await post("/token", { grant_type: "refresh_token", refresh_token: renewed.refresh_token, client_id: "other" }))
        .status,
    ).toBe(400);
  });

  it("only finishes in the browser that started", async () => {
    const { register, signInWithGitHub, jar, allow } = setup();
    const clientId = await register();
    const started = await signInWithGitHub(clientId);
    jar.clear();
    const allowed = await allow(started.page, ["parish/site"]);
    expect(allowed.status).toBe(400);
    expect(allowed.headers.get("location")).toBeNull();
    expect(await allowed.text()).toContain("Start again from Claude");
  });

  it("never sends the person anywhere the client didn't register", async () => {
    const { register, startAuthorize } = setup();
    const clientId = await register();
    const { response, html } = await startAuthorize(clientId, "https://evil.example/callback");
    expect(response.status).toBe(400);
    expect(response.headers.get("location")).toBeNull();
    expect(html).toContain("Unknown address");
    const unknown = await startAuthorize("not-a-client");
    expect(unknown.html).toContain("Unknown app");
  });

  it("shows a request it can't use, rather than sending the person to the client's address", async () => {
    const { register, visit } = setup();
    const clientId = await register();
    const requests: Array<Record<string, string>> = [
      { response_type: "token" },
      { code_challenge_method: "plain" },
      { resource: "https://elsewhere.example" },
    ];
    for (const wrong of requests) {
      const query = new URLSearchParams({
        response_type: "code",
        client_id: clientId,
        redirect_uri: CLAUDE,
        code_challenge: "a".repeat(43),
        code_challenge_method: "S256",
        ...wrong,
      });
      const response = await visit(`/authorize?${query}`);
      expect(response.status).toBe(400);
      expect(response.headers.get("location")).toBeNull();
      expect(await response.text()).toContain("Can&#39;t connect");
    }
  });

  it("asks an owner to install the app when it isn't on any site the person edits", async () => {
    const { register, signInWithGitHub } = setup({ installed: false });
    const clientId = await register();
    const { page, state } = await signInWithGitHub(clientId);
    expect(page).toContain("Install Goodfellow for Claude");
    expect(page).toContain(`https://github.com/apps/goodfellow-for-claude/installations/new?state=${state}`);
  });

  it("signs the person in when GitHub comes back from changing an installation without doing so", async () => {
    const { register, signInWithGitHub, visit } = setup({ installed: false });
    const clientId = await register();
    const { state } = await signInWithGitHub(clientId);
    const back = await visit(
      `/connect/github/callback?${new URLSearchParams({ installation_id: "1", setup_action: "update", state })}`,
    );
    expect(back.status).toBe(302);
    const authorize = new URL(back.headers.get("location") ?? "");
    expect(authorize.origin + authorize.pathname).toBe("https://github.com/login/oauth/authorize");
    expect(authorize.searchParams.get("state")).toBe(state);
    expect(authorize.searchParams.get("redirect_uri")).toBe(`${CONNECTOR}/connect/github/callback`);
    // Without an installation, it's still the person saying no.
    const neither = await visit(`/connect/github/callback?${new URLSearchParams({ state })}`);
    expect(new URL(neither.headers.get("location") ?? "").searchParams.get("error")).toBe("access_denied");
  });

  it("accepts clients that describe themselves in a document", async () => {
    const { documents, startAuthorize } = setup();
    const id = "https://client.example/oauth/client.json";
    documents.set(id, { client_id: id, client_name: "Claude", redirect_uris: [CLAUDE] });
    const { html } = await startAuthorize(id);
    expect(html).toContain("Sign in with GitHub");
    documents.set(id, { client_id: "https://elsewhere.example/client.json", redirect_uris: [CLAUDE] });
    expect((await startAuthorize(id)).html).toContain("Unknown app");
  });

  it("never reads a client's document from this computer or a private network", async () => {
    const { documents, startAuthorize } = setup();
    for (const id of [
      "https://localhost/client.json",
      "https://127.0.0.1/client.json",
      "https://10.0.0.5/client.json",
      "https://169.254.169.254/latest/meta-data",
      "https://[::1]/client.json",
      "https://[fd00::1]/client.json",
    ]) {
      documents.set(id, { client_id: id, client_name: "Inside", redirect_uris: [CLAUDE] });
      expect((await startAuthorize(id)).html, id).toContain("Unknown app");
    }
  });
});

describe("working on sites", () => {
  it("works on the chosen sites with tokens that last only as long as each request", async () => {
    const { github, connectGitHub, mcp } = setup();
    const { tokens } = await connectGitHub();
    const { client, call } = await mcp(tokens.access_token);
    const { tools } = await client.listTools();
    expect(tools.map((tool) => tool.name)).toEqual(expect.arrayContaining(["get_site", "save_page", "publish"]));
    expect(tools.map((tool) => tool.name)).not.toContain("screenshot");

    expect((await call("list_sites")).json()).toEqual([{ site: "github:parish/site" }]);
    const site = (await call("get_site", { site: "github:parish/site" })).json();
    expect(site).toMatchObject({ address: SITE });

    const saved = (
      await call("save_page", {
        site: "github:parish/site",
        address: "/about",
        blocks: [
          {
            type: "Heading",
            id: "b1",
            parent: null,
            slot: null,
            props: { text: "About St. Joseph", level: "h1", align: "left" },
          },
        ],
      })
    ).json();
    expect((await call("publish", { site: "github:parish/site", draft: saved.draft, message: "About" })).isError).toBe(
      false,
    );
    // Commits name the person, not the app.
    expect([...github.commitAuthors.values()]).toContainEqual(
      expect.objectContaining({ name: "Maria", email: "4242+maria@users.noreply.github.com" }),
    );

    const installation = github.issued.filter((item) => item.kind === "installation");
    expect(installation.length).toBeGreaterThan(0);
    for (const item of installation) {
      expect(item).toMatchObject({
        app: "goodfellow-for-claude",
        repositories: ["parish/site"],
        permissions: PERMISSIONS,
      });
      expect(item.revoked).toBe(true);
    }

    expect((await call("get_site", { site: "github:parish/other" })).text).toContain(
      "wasn't connected to github:parish/other",
    );
  });

  it("stops when the person can't edit the site any more", async () => {
    const { github, connectGitHub, mcp } = setup();
    const { tokens } = await connectGitHub();
    github.collaborators.set("maria", "read");
    const { call } = await mcp(tokens.access_token);
    const result = await call("get_site", { site: "github:parish/site" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("can't edit parish/site any more");
  });

  it("stops when the person's login belongs to another account", async () => {
    const { github, connectGitHub, mcp } = setup();
    const { tokens } = await connectGitHub();
    // Maria renamed her account, and someone else, added to the repository, took the login she gave up.
    github.accountIds.set("maria", 424242);
    const { call } = await mcp(tokens.access_token);
    const result = await call("get_site", { site: "github:parish/site" });
    expect(result.isError).toBe(true);
    expect(result.text).toContain("can't edit parish/site any more");
  });

  it("refuses tokens that have expired", async () => {
    const { connectGitHub, visit, tick } = setup();
    const { tokens } = await connectGitHub();
    tick(3_601_000);
    const response = await visit("/mcp", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
      headers: {
        authorization: `Bearer ${tokens.access_token}`,
        "content-type": "application/json",
        accept: "application/json, text/event-stream",
      },
    });
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
  });

  it("ends access tokens as soon as their connection is revoked", async () => {
    const { connectGitHub, visit, post } = setup();
    const { clientId, tokens } = await connectGitHub();
    const list = () =>
      visit("/mcp", {
        method: "POST",
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }),
        headers: {
          authorization: `Bearer ${tokens.access_token}`,
          "content-type": "application/json",
          accept: "application/json, text/event-stream",
        },
      });
    expect((await list()).status).toBe(200);
    await post("/revoke", { token: tokens.refresh_token, client_id: clientId });
    const response = await list();
    expect(response.status).toBe(401);
    expect(response.headers.get("www-authenticate")).toContain('error="invalid_token"');
  });

  it("ends the connection when Claude revokes its access token", async () => {
    const { connectGitHub, post } = setup();
    const { clientId, tokens } = await connectGitHub();
    await post("/revoke", { token: tokens.access_token, client_id: clientId });
    const refreshed = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(refreshed.status).toBe(400);
  });

  it("takes screenshots where it can", async () => {
    const taken: string[] = [];
    const { connectGitHub, mcp } = setup({
      screenshots: {
        async take({ url }) {
          taken.push(url);
          return new Uint8Array([137, 80, 78, 71]);
        },
      },
    });
    const { tokens } = await connectGitHub();
    const { client } = await mcp(tokens.access_token);
    expect((await client.listTools()).tools.map((tool) => tool.name)).toContain("screenshot");
  });
});

describe("connecting with GitLab", () => {
  it("keeps the person's GitLab tokens sealed in Claude's, and renews them with Claude's", async () => {
    const {
      unreachable,
      lost,
      late,
      deliverLate,
      grants,
      gitlab,
      register,
      startAuthorize,
      visit,
      allow,
      exchange,
      post,
      mcp,
    } = setup();
    const clientId = await register();
    const started = await startAuthorize(clientId);
    const toGitLab = await visit(started.link("gitlab"));
    const authorize = new URL(toGitLab.headers.get("location") ?? "");
    expect(authorize.origin + authorize.pathname).toBe("https://gitlab.example/oauth/authorize");
    expect(authorize.searchParams.get("scope")).toBe("api");
    const callback = await visit(gitlab.authorize(authorize.toString()));
    const page = await callback.text();
    expect(page).toContain('value="parish/site"');
    const code =
      new URL((await allow(page, ["parish/site"])).headers.get("location") ?? "").searchParams.get("code") ?? "";
    const tokens = (await (await exchange(clientId, code, started.verifier)).json()) as {
      access_token: string;
      refresh_token: string;
    };
    expect(tokens.access_token).not.toMatch(/oauth-access/);

    const { call } = await mcp(tokens.access_token);
    expect((await call("get_site", { site: "gitlab:parish/site" })).json()).toMatchObject({ address: SITE });

    // A renewal the host couldn't be reached for gives no new tokens, so the same refresh token works again.
    unreachable.add("gitlab.example");
    const failed = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(failed.status).toBe(503);
    unreachable.delete("gitlab.example");

    const renewed = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(renewed.status).toBe(200);
    const next = (await renewed.json()) as { access_token: string; refresh_token: string };
    expect((await (await mcp(next.access_token)).call("get_site", { site: "gitlab:parish/site" })).isError).toBe(false);

    // Asked again with the same one, GitLab isn't asked to renew its refresh token twice, and what was given still works.
    const again = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(again.status).toBe(400);
    expect(await again.json()).toMatchObject({ error: "invalid_grant" });
    expect((await (await mcp(next.access_token)).call("get_site", { site: "gitlab:parish/site" })).isError).toBe(false);

    // Two renewals at once: the first can't be told whether it worked, so Claude tries again, and the first only
    // reaches GitLab after the second has renewed GitLab's token. GitLab refuses the late one, which nobody is
    // waiting for, and the connection carries on with the second's tokens.
    late.add("gitlab.example");
    const slow = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: next.refresh_token,
      client_id: clientId,
    });
    expect(slow.status).toBe(503);
    late.delete("gitlab.example");
    const overtaking = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: next.refresh_token,
      client_id: clientId,
    });
    expect(overtaking.status).toBe(200);
    const latest = (await overtaking.json()) as { access_token: string; refresh_token: string };
    const lateAnswers = await deliverLate();
    expect(lateAnswers).toHaveLength(1);
    expect(lateAnswers[0]).toBeGreaterThanOrEqual(400);
    expect((await (await mcp(latest.access_token)).call("get_site", { site: "gitlab:parish/site" })).isError).toBe(
      false,
    );
    expect(grants.rows.size).toBe(1);

    // If GitLab did renew its own token and only its answer was lost, trying again fails at GitLab and ends the
    // connection, so the refresh token left usable gets no one anything.
    lost.add("gitlab.example");
    const lostRenewal = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: latest.refresh_token,
      client_id: clientId,
    });
    expect(lostRenewal.status).toBe(503);
    lost.delete("gitlab.example");
    const retried = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: latest.refresh_token,
      client_id: clientId,
    });
    expect(retried.status).toBe(400);
    // The connection has ended: its id is kept only so it can't be made again.
    expect([...grants.rows.values()].map((row) => row.generation)).toEqual([0]);
  });
});

describe("connecting with Bitbucket", () => {
  it("keeps the person's Bitbucket tokens sealed in Claude's, and renews them with Claude's", async () => {
    const {
      unreachable,
      lost,
      late,
      deliverLate,
      grants,
      bitbucket,
      register,
      startAuthorize,
      visit,
      allow,
      exchange,
      post,
      mcp,
      outgoing,
    } = setup();
    const clientId = await register();
    const started = await startAuthorize(clientId);
    const toBitbucket = await visit(started.link("bitbucket"));
    const authorize = new URL(toBitbucket.headers.get("location") ?? "");
    expect(authorize.origin + authorize.pathname).toBe("https://bitbucket.org/site/oauth2/authorize");
    expect(authorize.searchParams.get("response_type")).toBe("code");
    const back = await bitbucket.fetch(authorize.toString());
    const callback = await visit(back.headers.get("location") ?? "");
    const page = await callback.text();
    expect(page).toContain('value="parish/site"');
    const code =
      new URL((await allow(page, ["parish/site"])).headers.get("location") ?? "").searchParams.get("code") ?? "";
    const tokens = (await (await exchange(clientId, code, started.verifier)).json()) as {
      access_token: string;
      refresh_token: string;
    };
    // Claude's tokens are sealed, so Bitbucket's never show in them.
    expect(tokens.access_token).not.toMatch(/oauth-|refresh-/);
    expect(tokens.refresh_token).not.toMatch(/oauth-|refresh-/);

    const { call } = await mcp(tokens.access_token);
    expect((await call("get_site", { site: "bitbucket:parish/site" })).json()).toMatchObject({ address: SITE });
    expect((await call("get_site", { site: "bitbucket:parish/other" })).isError).toBe(true);
    expect(outgoing.some((address) => /oauth-|refresh-|bb-secret/.test(address))).toBe(false);

    // A renewal the host couldn't be reached for gives no new tokens, so the same refresh token works again.
    unreachable.add("bitbucket.org");
    const failed = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(failed.status).toBe(503);
    unreachable.delete("bitbucket.org");

    const renewed = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(renewed.status).toBe(200);
    const next = (await renewed.json()) as { access_token: string; refresh_token: string };
    expect((await (await mcp(next.access_token)).call("get_site", { site: "bitbucket:parish/site" })).isError).toBe(
      false,
    );
    // Bitbucket's refresh token worked once, so the old one from Claude is refused.
    const again = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: tokens.refresh_token,
      client_id: clientId,
    });
    expect(again.status).toBe(400);

    // Two renewals at once: the first can't be told whether it worked, so Claude tries again, and the first only
    // reaches Bitbucket after the second has renewed Bitbucket's token. Bitbucket refuses the late one, which nobody is
    // waiting for, and the connection carries on with the second's tokens.
    late.add("bitbucket.org");
    const slow = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: next.refresh_token,
      client_id: clientId,
    });
    expect(slow.status).toBe(503);
    late.delete("bitbucket.org");
    const overtaking = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: next.refresh_token,
      client_id: clientId,
    });
    expect(overtaking.status).toBe(200);
    const latest = (await overtaking.json()) as { access_token: string; refresh_token: string };
    const lateAnswers = await deliverLate();
    expect(lateAnswers).toHaveLength(1);
    expect(lateAnswers[0]).toBeGreaterThanOrEqual(400);
    expect((await (await mcp(latest.access_token)).call("get_site", { site: "bitbucket:parish/site" })).isError).toBe(
      false,
    );
    expect(grants.rows.size).toBe(1);

    // If Bitbucket did renew its own token and only its answer was lost, trying again fails at Bitbucket and ends the
    // connection, so the refresh token left usable gets no one anything.
    lost.add("bitbucket.org");
    const lostRenewal = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: latest.refresh_token,
      client_id: clientId,
    });
    expect(lostRenewal.status).toBe(503);
    lost.delete("bitbucket.org");
    const retried = await post("/token", {
      grant_type: "refresh_token",
      refresh_token: latest.refresh_token,
      client_id: clientId,
    });
    expect(retried.status).toBe(400);
    // The connection has ended: its id is kept only so it can't be made again.
    expect([...grants.rows.values()].map((row) => row.generation)).toEqual([0]);
  });

  it("says when the account can't publish to any repository", async () => {
    const { bitbucket, register, startAuthorize, visit } = setup();
    for (const entry of bitbucket.permissions.values()) entry.permission = "read";
    const started = await startAuthorize(await register());
    const authorize = new URL((await visit(started.link("bitbucket"))).headers.get("location") ?? "");
    const callback = await visit((await bitbucket.fetch(authorize.toString())).headers.get("location") ?? "");
    expect(callback.status).toBe(400);
    expect(await callback.text()).toContain("publish to any repository");
  });
});

describe("undoing a rotation", () => {
  it("never undoes a later rotation, or brings back a connection that ended", async () => {
    const grants = memoryGrants();
    await grants.create("a", 10_000, 0);
    expect(await grants.rotate("a", 1, 10_000, 1)).toBe("rotated");
    expect(await grants.rotate("a", 2, 10_000, 2)).toBe("rotated");
    // Undoing the first rotation, after a second, changes nothing.
    await grants.unrotate("a", 1);
    expect(grants.rows.get("a")?.generation).toBe(3);
    await grants.unrotate("a", 2);
    expect(grants.rows.get("a")?.generation).toBe(2);
    await grants.revoke("a");
    await grants.unrotate("a", 1);
    expect(grants.rows.get("a")?.generation).toBe(0);
    expect(await grants.active("a", 3)).toBe(false);
    expect(await grants.rotate("a", 1, 10_000, 3)).toBe(false);
    // An ended connection's id is kept until it would have lapsed, so it can't be made again.
    expect(await grants.create("a", 10_000, 3)).toBe(false);
    expect(await grants.create("b", 20_000, 10_001)).toBe(true);
    expect(grants.rows.has("a")).toBe(false);
  });
});
