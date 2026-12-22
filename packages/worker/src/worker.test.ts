import { describe, expect, it, vi } from "vitest";
import { challengeFor } from "./seal.js";
import { base64, editKey, SITE, setup, WORKER } from "./test-setup.js";
import {
  CODE_PERMISSIONS,
  isLocalAddress,
  isPrivateAddress,
  MISSED_INSTALLATION_MS,
  NEW_REPOSITORY_WAITS,
  PERMISSIONS,
} from "./worker.js";

describe("signing in", () => {
  it("gives the admin panel a token for the site's repository only, with only what editors need", async () => {
    const { fake, signIn, redirect } = setup();
    const { back } = await redirect("maria");
    expect(back.origin + back.pathname + back.hash).toBe(`${SITE}/admin/#/pages`);

    const { response, body } = await signIn();
    expect(response.status).toBe(200);
    expect(response.headers.get("access-control-allow-origin")).toBe(SITE);
    expect(body.user).toEqual({
      login: "maria",
      name: "Maria",
      avatarUrl: "https://avatars.example/maria",
      email: "4242+maria@users.noreply.github.com",
    });
    expect(body.token).toMatch(/^ghs_/);
    expect(fake.issued.find((item) => item.token === body.token)).toMatchObject({
      kind: "installation",
      app: "goodfellow-cms",
      repositories: ["parish/site"],
      permissions: PERMISSIONS.edit,
    });
    // The person's own GitHub token never leaves the worker.
    const own = fake.issued.filter((item) => item.kind === "user").map((item) => item.token);
    expect(own).toHaveLength(2);
    expect(JSON.stringify(body)).not.toMatch(new RegExp(own.join("|")));
    expect(back.toString()).not.toMatch(new RegExp(own.join("|")));
    // And it's revoked as soon as the person has signed in: the worker keeps nothing.
    expect(fake.issued.filter((item) => item.kind === "user").every((item) => item.revoked)).toBe(true);
  });

  it("still signs in where the app hasn't been given the permissions it asked for later", async () => {
    const { fake, signIn, redirect } = setup({ withoutChecks: true });
    await redirect("maria");
    const { response, body } = await signIn();
    expect(response.status).toBe(200);
    const { checks: _, statuses: __, pull_requests: ___, ...older } = PERMISSIONS.edit;
    expect(fake.issued.find((item) => item.token === body.token)?.permissions).toEqual(older);
  });

  it("gives tokens only to the address in the site's settings, never to this computer", async () => {
    const { call } = setup();
    const challenge = await challengeFor("x".repeat(43));
    for (const [back, status] of [
      ["https://evil.example/admin/", 403],
      ["http://parish.example/admin/", 400],
      ["https://localhost:4321/admin/", 403],
    ] as const) {
      const query = new URLSearchParams({ purpose: "edit", repo: "parish/site", return: back, challenge });
      const response = await call(`/github/start?${query}`);
      expect(response.status).toBe(status);
      expect(response.headers.get("location")).toBeNull();
      expect(response.headers.get("content-type")).toMatch(/text\/html/);
    }
    expect(await (await call("/github/check?repo=parish/site", { origin: "https://evil.example" })).json()).toEqual({
      problem: "wrong-address",
    });
    expect(await (await call("/github/check?repo=parish/site", { origin: "http://127.0.0.1:4321" })).json()).toEqual({
      problem: "local-address",
    });
    expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).toEqual({ ok: true });
    expect(isLocalAddress("https://site.localhost")).toBe(true);
    expect(isLocalAddress("https://parish.example")).toBe(false);
    for (const local of ["http://[::]:4321", "http://[::ffff:127.0.0.1]", "http://[::ffff:0:0]", "http://0.0.0.0"]) {
      expect(isLocalAddress(local), local).toBe(true);
      expect(isPrivateAddress(local), local).toBe(true);
    }
    for (const inside of ["https://10.0.0.5", "https://192.168.1.2", "https://169.254.169.254", "https://[fd00::1]"]) {
      expect(isLocalAddress(inside), inside).toBe(false);
      expect(isPrivateAddress(inside), inside).toBe(true);
    }
    expect(isPrivateAddress("https://[::ffff:10.0.0.1]")).toBe(true);
    // Spellings of this computer and of private networks that a check of its own missed.
    for (const local of ["https://localhost./", "https://sub.localhost./", "https://127.0.0.1./"]) {
      expect(isLocalAddress(local), local).toBe(true);
      expect(isPrivateAddress(local), local).toBe(true);
    }
    for (const inside of [
      "https://[::127.0.0.1]",
      "https://[64:ff9b::169.254.169.254]",
      "https://[2002:7f00:1::]",
      "https://[fec0::1]",
      "https://[ff02::1]",
      "https://198.18.0.1",
      "https://224.0.0.1",
    ]) {
      expect(isPrivateAddress(inside), inside).toBe(true);
    }
    expect(isPrivateAddress("https://parish.example")).toBe(false);
  });

  it("gives no tokens to a site on a private network, and never asks there for its description", async () => {
    const asked: string[] = [];
    const { call, fake } = setup({
      answer: async (_method, url) => {
        if (url.endsWith("/goodfellow-site.json")) asked.push(url);
        return undefined;
      },
    });
    fake.repo.write("content/site.json", JSON.stringify({ version: 1, url: "https://10.0.0.5/" }));
    const checked = await call("/github/check?repo=parish/site", { origin: "https://10.0.0.5" });
    expect(await checked.json()).toEqual({ problem: "no-address" });
    expect(asked).toEqual([]);
  });

  it("gives no tokens while the site's description can't be read, since it may name a token broker", async () => {
    for (const answer of [
      () => new Response("Server error", { status: 500 }),
      () => new Response('{"broker":', { status: 200 }),
      () => new Response(JSON.stringify({ broker: { url: "http://localhost:4413/" } }), { status: 200 }),
      // Every build writes a description, so a refusal kept it from the worker, and may hide a token broker.
      () => new Response("Forbidden", { status: 403 }),
      () => new Response("Unauthorized", { status: 401 }),
      // Neither is a page in place of a description, nor says anything of a token broker.
      () => new Response("", { status: 200 }),
      () => new Response("null", { status: 200 }),
      () => new Response("[]", { status: 200 }),
      () => {
        throw new TypeError("fetch failed");
      },
    ]) {
      const { call } = setup({
        answer: async (_method, url) => (url === `${SITE}/goodfellow-site.json` ? answer() : undefined),
      });
      const checked = await call("/github/check?repo=parish/site", { origin: SITE });
      expect(checked.status).toBe(503);
      expect(await checked.json()).toEqual({ problem: "unavailable" });
    }
  });

  it("reads a site's page in place of a description as no description", async () => {
    for (const answer of [
      () => new Response("<!doctype html><title>Parish</title>", { status: 200 }),
      () => new Response("\n  <html><title>Parish</title>", { status: 200 }),
    ]) {
      const { call } = setup({
        answer: async (_method, url) => (url === `${SITE}/goodfellow-site.json` ? answer() : undefined),
      });
      expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).toEqual({ ok: true });
    }
  });

  it("reads a site's addresses for checks anyone can ask for at most every couple of minutes", async () => {
    const { call, fake, tick } = setup();
    const reads = () => fake.requests.filter((request) => request.url.includes("/contents/content/site.json")).length;
    for (let i = 0; i < 5; i++) {
      expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).toEqual({ ok: true });
    }
    expect(await (await call("/github/check?repo=parish/site", { origin: "https://evil.example" })).json()).toEqual({
      problem: "wrong-address",
    });
    expect(reads()).toBe(1);
    tick(3 * 60_000);
    await call("/github/check?repo=parish/site", { origin: SITE });
    expect(reads()).toBe(2);
  });

  it("puts the grant after the #, in the screen's address, for admin panels that ask, and in the query otherwise", async () => {
    const { post, redirect } = setup();
    const { back, verifier } = await redirect("maria", "edit", `${SITE}/admin/#/settings/editors`, { fragment: true });
    expect(back.search).toBe("");
    expect(back.hash.startsWith("#/settings/editors?goodfellow_sign_in=")).toBe(true);
    const grant = new URLSearchParams(back.hash.slice(back.hash.indexOf("?") + 1)).get("goodfellow_sign_in");
    expect((await post("/github/session", { grant, verifier })).status).toBe(200);
    // A return address with no screen gets one with only the grant.
    const bare = await redirect("maria", "edit", `${SITE}/admin/`, { fragment: true });
    expect(bare.back.hash.startsWith("#?goodfellow_sign_in=")).toBe(true);
    // Admin panels from before read the query, so that's where they get it.
    const older = await redirect("maria", "edit", `${SITE}/admin/#/pages`);
    expect(older.back.searchParams.get("goodfellow_sign_in")).toBeTruthy();
    expect(older.back.hash).toBe("#/pages");
  });

  it("gives tokens to the site's admin address too, which its build names", async () => {
    const admin = "https://admin.parish.example";
    const { call, post, redirect } = setup({ admin });
    expect(await (await call("/github/check?repo=parish/site", { origin: admin })).json()).toEqual({ ok: true });
    expect(await (await call("/github/check?repo=parish/site", { origin: "https://evil.example" })).json()).toEqual({
      problem: "wrong-address",
    });

    const { back, verifier } = await redirect("maria", "edit", `${admin}/admin/`);
    expect(back.origin).toBe(admin);
    const grant = back.searchParams.get("goodfellow_sign_in");
    const response = await post("/github/session", { grant, verifier }, admin);
    expect(response.status).toBe(200);
    const { session } = (await response.json()) as { session: string };
    expect((await post("/github/token", { session }, admin)).status).toBe(200);

    // Without an admin address, it's only the Site address.
    expect(await (await setup().call("/github/check?repo=parish/site", { origin: admin })).json()).toEqual({
      problem: "wrong-address",
    });
  });

  it("gives tokens to the site's other copies too, such as staging, which its build names", async () => {
    const staging = "https://staging.parish.example";
    const { call } = setup({
      copies: [`${staging}/`, "https://localhost:4321", "http://plain.parish.example", "not an address"],
    });
    expect(await (await call("/github/check?repo=parish/site", { origin: staging })).json()).toEqual({ ok: true });
    expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).toEqual({ ok: true });
    // Never this computer, or an address without HTTPS.
    for (const origin of ["https://localhost:4321", "http://plain.parish.example"]) {
      expect((await (await call("/github/check?repo=parish/site", { origin })).json()).problem).not.toBe(undefined);
    }
    // A token broker still takes them over.
    const withBroker = setup({ broker: "https://broker.parish.example", copies: [staging] });
    expect(await (await withBroker.call("/github/check?repo=parish/site", { origin: staging })).json()).toEqual({
      problem: "wrong-address",
    });
  });

  it("gives tokens only to the site's token broker, where its build names one", async () => {
    const broker = "https://broker.parish.example";
    const { call } = setup({ broker });
    expect(await (await call("/github/check?repo=parish/site", { origin: broker })).json()).toEqual({ ok: true });
    expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).toEqual({
      problem: "wrong-address",
    });
  });

  it("takes only repositories' names, never one with `..` that would reach another of GitHub's addresses", async () => {
    const { call, fake } = setup();
    const asked = fake.requests.length;
    for (const repo of ["../user", "parish/..", "./site"]) {
      const response = await call(`/github/check?repo=${encodeURIComponent(repo)}`, { origin: SITE });
      expect(response.status, repo).toBe(400);
    }
    expect(fake.requests.length).toBe(asked);
  });

  it("says when the app isn't installed, or the site has no address yet", async () => {
    const notInstalled = setup({ installed: false });
    const response = await notInstalled.call("/github/check?repo=parish/site", { origin: SITE });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      problem: "not-installed",
      installUrl: "https://github.com/apps/goodfellow-cms/installations/new",
    });
    const noAddress = setup({ url: "" });
    expect(await (await noAddress.call("/github/check?repo=parish/site", { origin: SITE })).json()).toEqual({
      problem: "no-address",
    });
  });

  it("asks GitHub about a repository the app isn't on at most once a minute, which anyone can ask about", async () => {
    const { call, fake, tick } = setup({ installed: false });
    const lookups = () =>
      fake.requests.filter((request) => request.url.endsWith("/repos/parish/site/installation")).length;
    for (let i = 0; i < 5; i++) {
      expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).toMatchObject({
        problem: "not-installed",
      });
    }
    expect(lookups()).toBe(1);
    tick(MISSED_INSTALLATION_MS);
    await call("/github/check?repo=parish/site", { origin: SITE });
    expect(lookups()).toBe(2);
  });

  it("never forgets where the app is installed because of the many repositories anyone can ask about", async () => {
    // Fewer than a worker remembers, which works the same way, so the test asks about fewer repositories.
    const remembered = 20;
    const { call, fake } = setup({ maxRemembered: remembered });
    const lookups = (repo: string) =>
      fake.requests.filter((request) => request.url.endsWith(`/repos/${repo}/installation`)).length;
    expect((await call("/github/check?repo=parish/site", { origin: SITE })).status).toBe(200);
    // One asker after another, as requests reach the worker, each remembered as not installed.
    for (let i = 0; i <= remembered; i++) {
      const response = await call(`/github/check?repo=parish/other-${i}`, { origin: SITE });
      expect(await response.json(), `parish/other-${i}`).toMatchObject({ problem: "not-installed" });
    }
    expect(
      fake.requests.filter((request) => /\/repos\/parish\/other-\d+\/installation$/.test(request.url)),
    ).toHaveLength(remembered + 1);
    expect((await call("/github/check?repo=parish/site", { origin: SITE })).status).toBe(200);
    expect(lookups("parish/site")).toBe(1);
    // The repository asked about first was forgotten, so GitHub is asked about it again.
    await call("/github/check?repo=parish/other-0", { origin: SITE });
    expect(lookups("parish/other-0")).toBe(2);
  });

  it("limits how often one address asks for checks, sign-ins, and tokens, with Cloudflare's rate limiter", async () => {
    const asked: string[] = [];
    const LOOKUPS = {
      limit: async ({ key }: { key: string }) => {
        asked.push(key);
        return { success: asked.filter((found) => found === key).length <= 2 };
      },
    };
    const { call } = setup({ env: { LOOKUPS } });
    const check = (address: string) =>
      call("/github/check?repo=parish/site", { origin: SITE, headers: { "cf-connecting-ip": address } });
    expect((await check("203.0.113.1")).status).toBe(200);
    expect((await check("203.0.113.1")).status).toBe(200);
    const refused = await check("203.0.113.1");
    expect(refused.status).toBe(429);
    expect(await refused.json()).toEqual({ problem: "unavailable" });
    // A sign-in the browser went to gets a page to read.
    const start = await call("/github/start?repo=parish/site", { headers: { "cf-connecting-ip": "203.0.113.1" } });
    expect(start.status).toBe(429);
    expect(start.headers.get("content-type")).toContain("text/html");
    expect(await start.text()).toContain("isn't working right now");
    // Exchanging a grant for a session can ask GitHub for tokens too, and one grant can be exchanged until it expires.
    const exchange = await call("/github/session", {
      method: "POST",
      origin: SITE,
      body: JSON.stringify({ grant: "x", verifier: "y".repeat(43) }),
      headers: { "content-type": "text/plain", "cf-connecting-ip": "203.0.113.1" },
    });
    expect(exchange.status).toBe(429);
    // Another address isn't limited by the first's requests, and nor are requests that ask GitHub nothing.
    expect((await check("203.0.113.2")).status).toBe(200);
    expect((await call("/health")).status).toBe(200);
    // One connection's IPv6 addresses count as one, since it can take a new one for every request.
    expect((await check("2001:db8:1:2::1")).status).toBe(200);
    expect((await check("2001:db8:1:2::2")).status).toBe(200);
    expect((await check("2001:db8:1:2:ffff::3")).status).toBe(429);
    asked.splice(-3);
    // Counted under the worker's own address too, since an account's workers can share the limiter's namespace.
    const host = new URL(WORKER).host;
    expect(asked).toEqual([1, 1, 1, 1, 1, 2].map((last) => `${host} 203.0.113.${last}`));

    // A limiter that can't answer leaves signing in working.
    const broken = setup({ env: { LOOKUPS: { limit: () => Promise.reject(new Error("down")) } } });
    expect((await broken.call("/github/check?repo=parish/site", { origin: SITE })).status).toBe(200);
  });

  it("limits how often one address exchanges the same grant, though the grant works again until it expires", async () => {
    const asked: string[] = [];
    const LOOKUPS = {
      limit: async ({ key }: { key: string }) => {
        asked.push(key);
        return { success: asked.filter((found) => found === key).length <= 2 };
      },
    };
    const { call, redirect } = setup({ env: { LOOKUPS } });
    const { back, verifier } = await redirect("maria");
    const grant = back.searchParams.get("goodfellow_sign_in");
    const exchange = () =>
      call("/github/session", {
        method: "POST",
        origin: SITE,
        body: JSON.stringify({ grant, verifier }),
        headers: { "content-type": "text/plain", "cf-connecting-ip": "203.0.113.9" },
      });
    expect((await exchange()).status).toBe(200);
    expect((await exchange()).status).toBe(200);
    expect((await exchange()).status).toBe(429);
  });

  it("says the app isn't installed as soon as it's uninstalled, though it remembers installations", async () => {
    const { apps, post, signIn } = setup();
    const { body } = await signIn();
    // Installed again, which gives it a new installation: renewing finds it.
    apps.edit.installations = [{ id: 12, account: "parish", repositories: ["parish/site"] }];
    const renewed = await post("/github/token", { session: body.session });
    expect(renewed.status).toBe(200);
    const { session } = (await renewed.json()) as { session: string };

    apps.edit.installations = [];
    const response = await post("/github/token", { session });
    expect(response.status).toBe(409);
    expect(await response.json()).toEqual({
      problem: "not-installed",
      installUrl: "https://github.com/apps/goodfellow-cms/installations/new",
    });
    // Or the repository taken out of it.
    apps.edit.installations = [{ id: 12, account: "parish", repositories: ["parish/other"] }];
    expect(await (await post("/github/token", { session })).json()).toMatchObject({ problem: "not-installed" });
  });

  it("needs the verifier only the tab that started signing in knows, from the same address", async () => {
    const { redirect, post } = setup();
    const { back, verifier } = await redirect("maria");
    const grant = back.searchParams.get("goodfellow_sign_in");
    expect((await post("/github/session", { grant, verifier: "y".repeat(43) })).status).toBe(401);
    expect((await post("/github/session", { grant, verifier }, "https://evil.example")).status).toBe(403);
    expect((await post("/github/session", { grant: `${grant}x`, verifier })).status).toBe(401);
    expect((await post("/github/session", { grant, verifier })).status).toBe(200);
  });

  it("goes back with the reason when the person can't publish, or cancelled", async () => {
    const { redirect, call } = setup();
    expect((await redirect("reader")).back.searchParams.get("goodfellow_sign_in_error")).toBe("cant-publish");
    expect((await redirect("maria", "owner")).back.searchParams.get("goodfellow_sign_in_error")).toBe("not-owner");

    const challenge = await challengeFor("x".repeat(43));
    const start = await call(
      `/github/start?${new URLSearchParams({ repo: "parish/site", return: `${SITE}/admin/`, challenge })}`,
    );
    const state = new URL(start.headers.get("location") ?? "").searchParams.get("state") ?? "";
    const cancelled = await call(`/github/callback?${new URLSearchParams({ error: "access_denied", state })}`);
    expect(new URL(cancelled.headers.get("location") ?? "").searchParams.get("goodfellow_sign_in_error")).toBe(
      "cancelled",
    );
    expect((await call("/github/callback?code=1&state=forged")).status).toBe(400);
  });
});

describe("coming back", () => {
  async function start(call: ReturnType<typeof setup>["call"], back: string, extra: Record<string, string> = {}) {
    const query = new URLSearchParams({
      purpose: "edit",
      repo: "parish/site",
      return: back,
      challenge: await challengeFor("x".repeat(43)),
      ...extra,
    });
    return call(`/github/start?${query}`);
  }

  it("goes back only to the admin panel, never to another page at the site's address", async () => {
    const { call } = setup();
    // An editor's redirect at the site's address would pass the grant on, wherever it went.
    for (const back of [`${SITE}/r`, `${SITE}/news/admin/`, `${SITE}/admin/editor/`, `${SITE}/`]) {
      const response = await start(call, back);
      expect(response.status).toBe(403);
      expect(response.headers.get("location")).toBeNull();
    }
    for (const back of [`${SITE}/admin`, `${SITE}/admin/`, `${SITE}/admin/index.html`, `${SITE}/admin/?x=1#/pages`]) {
      expect((await start(call, back)).status).toBe(302);
    }
  });

  it("goes back to the admin panel under a site's own folder, and to a token broker's page only", async () => {
    const inFolder = setup({ url: `${SITE}/parish/` });
    expect((await start(inFolder.call, `${SITE}/parish/admin/`)).status).toBe(302);
    expect((await start(inFolder.call, `${SITE}/parish/r`)).status).toBe(403);

    const broker = "https://broker.parish.example";
    const withBroker = setup({ broker: `${broker}/` });
    expect((await start(withBroker.call, `${broker}/?site=parish`)).status).toBe(302);
    expect((await start(withBroker.call, `${broker}/admin/`)).status).toBe(403);
  });

  it("checks the page it goes back to once Goodfellow is installed, too", async () => {
    const { fake, call } = setup({ installed: false });
    const started = await start(call, `${SITE}/r`, { install: "1" });
    const state = new URL(started.headers.get("location") ?? "").searchParams.get("state") ?? "";
    const { code } = fake.install("goodfellow-cms", "olivia", ["parish/site"]);
    const back = await call(`/github/callback?${new URLSearchParams({ code, state })}`);
    expect(back.status).toBe(403);
    expect(back.headers.get("location")).toBeNull();
  });

  it("never keeps an owner signed in for longer because a link says to", async () => {
    const { signIn, post, tick } = setup({ env: { ALLOWED_ORIGINS: SITE } });
    // The sign-in asks to be remembered, as any link could.
    const { body } = await signIn("olivia", "owner");
    tick(13 * 3_600_000);
    expect((await post("/github/token", { session: body.session })).status).toBe(401);
  });
});

describe("owners' tokens", () => {
  it("can change the site's Actions variables, such as when it rebuilds overnight", async () => {
    const { fake, signIn } = setup({ env: { ALLOWED_ORIGINS: SITE } });
    const { body } = await signIn("olivia", "owner");
    const response = await fake.fetch("https://api.github.com/repos/parish/site/actions/variables", {
      method: "POST",
      headers: { authorization: `Bearer ${body.token}`, "content-type": "application/json" },
      body: JSON.stringify({ name: "GOODFELLOW_NIGHTLY", value: "off" }),
    });
    expect(response.status).toBe(201);
  });
});

describe("requests' bodies", () => {
  it("reads no more of one than a session and a code need", async () => {
    const { signIn, post } = setup({ env: { ALLOWED_ORIGINS: SITE } });
    const { body } = await signIn("olivia", "owner");
    expect((await post("/github/token", { session: body.session, padding: "x".repeat(70_000) })).status).toBe(413);
    expect((await post("/github/token", { session: body.session, padding: "x".repeat(1_000) })).status).toBe(200);
  });
});

describe("staying signed in", () => {
  it("renews the token from the session, checking each time that the person still edits the site", async () => {
    const { fake, signIn, post } = setup();
    const { body } = await signIn();
    const renewed = (await (await post("/github/token", { session: body.session })).json()) as typeof body;
    expect(renewed.token).toMatch(/^ghs_/);
    expect(renewed.token).not.toBe(body.token);
    expect((await post("/github/token", { session: renewed.session }, "https://evil.example")).status).toBe(403);

    fake.collaborators.set("maria", "read");
    const removed = await post("/github/token", { session: renewed.session });
    expect(removed.status).toBe(403);
    expect(await removed.json()).toEqual({ problem: "cant-publish" });
    // The token made before the check was revoked straight away.
    expect(fake.issued.at(-1)).toMatchObject({ kind: "installation", revoked: true });
  });

  it("stops giving tokens once the person's login belongs to another account", async () => {
    const { fake, signIn, post } = setup();
    const { body } = await signIn();
    // Maria renamed her account, and someone else, added to the repository, took the login she gave up.
    fake.accountIds.set("maria", 424242);
    const taken = await post("/github/token", { session: body.session });
    expect(taken.status).toBe(403);
    expect(await taken.json()).toEqual({ problem: "no-access" });
    expect(fake.issued.at(-1)).toMatchObject({ kind: "installation", revoked: true });
  });

  it("stops giving tokens once the site's address changes", async () => {
    const { fake, signIn, post } = setup();
    const { body } = await signIn();
    fake.repo.write("content/site.json", JSON.stringify({ version: 1, url: "https://new.example/" }));
    const moved = await post("/github/token", { session: body.session });
    expect(moved.status).toBe(403);
    expect(await moved.json()).toEqual({ problem: "wrong-address" });
    expect(fake.issued.at(-1)).toMatchObject({ kind: "installation", revoked: true });
  });
});

describe("sessions", () => {
  it("end their lifetime after signing in, however often they're renewed", async () => {
    const { signIn, post, tick } = setup();
    let { body } = await signIn();
    for (let day = 0; day < 29; day++) {
      tick(24 * 3_600_000);
      const renewed = await post("/github/token", { session: body.session });
      expect(renewed.status).toBe(200);
      body = (await renewed.json()) as typeof body;
    }
    tick(2 * 24 * 3_600_000);
    const expired = await post("/github/token", { session: body.session });
    expect(expired.status).toBe(401);
    expect(await expired.json()).toEqual({ problem: "invalid" });
  });
});

describe("renewing", () => {
  it("renews a session only for the address it was given to", async () => {
    const { signIn, post, fake } = setup();
    const { body } = await signIn();
    const before = fake.issued.length;
    for (const origin of ["https://evil.example", "https://staging.parish.example", "null"]) {
      const renewed = await post("/github/token", { session: body.session }, origin);
      expect(renewed.ok, origin).toBe(false);
      expect(JSON.stringify(await renewed.json())).not.toContain("ghs_");
    }
    // Nothing was made for them.
    expect(fake.issued.slice(before).filter((item) => !item.revoked)).toEqual([]);
    expect((await post("/github/token", { session: body.session })).status).toBe(200);
  });
});

describe("checking an address", () => {
  it("revokes the token it reads the site with, even when reading fails", async () => {
    const { fake, call } = setup({ settingsFail: true });
    const response = await call("/github/check?repo=parish/site", { origin: SITE });
    expect(response.status).toBe(502);
    const readers = fake.issued.filter((item) => item.kind === "installation");
    expect(readers.length).toBeGreaterThan(0);
    expect(readers.every((item) => item.revoked)).toBe(true);
  });

  it("gives tokens only to addresses the worker's own settings list, where they list any", async () => {
    const staging = "https://staging.parish.example";
    const { call } = setup({ copies: [staging], env: { ALLOWED_ORIGINS: `${SITE}/` } });
    expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).toEqual({ ok: true });
    // An editor can add a copy to the site's config; the worker's settings can't be changed from the site.
    expect(await (await call("/github/check?repo=parish/site", { origin: staging })).json()).toEqual({
      problem: "wrong-address",
    });
  });

  it("gives tokens to a token broker only where the worker's own settings list it", async () => {
    const broker = "https://broker.parish.example";
    const listed = setup({ broker, env: { ALLOWED_ORIGINS: `${SITE},${broker}` } });
    expect(await (await listed.call("/github/check?repo=parish/site", { origin: broker })).json()).toEqual({
      ok: true,
    });
    // With a broker, the site's own address gets none either, so no address is left.
    const unlisted = setup({ broker, env: { ALLOWED_ORIGINS: SITE } });
    for (const origin of [broker, SITE]) {
      expect(await (await unlisted.call("/github/check?repo=parish/site", { origin })).json()).toEqual({
        problem: "no-address",
      });
    }
  });
});

describe("owners' sign-ins", () => {
  async function start(call: ReturnType<typeof setup>["call"], extra: Record<string, string> = {}, cookie?: string) {
    const query = new URLSearchParams({
      purpose: "owner",
      repo: "parish/site",
      return: `${SITE}/admin/#/settings/editors`,
      challenge: await challengeFor("x".repeat(43)),
      ...extra,
    });
    return call(`/github/start?${query}`, { headers: cookie ? { cookie } : {} });
  }

  it("say where the token goes before going to GitHub, and continue only from that page", async () => {
    const { call, confirmed } = setup();
    const shown = await start(call);
    expect(shown.status).toBe(200);
    expect(shown.headers.get("content-security-policy")).toContain("frame-ancestors 'none'");
    const cookie = shown.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^__Host-goodfellow_confirm=[\w-]+; Path=\/; Secure; HttpOnly; SameSite=Strict/);
    const html = await shown.clone().text();
    expect(html).toContain(SITE);
    expect(html).toContain("parish/site");

    // A link made elsewhere, even with a value copied from the page, comes back to the page.
    const nonce = /confirm=([\w-]+)/.exec(html)?.[1] ?? "";
    expect((await start(call, { confirm: nonce })).status).toBe(200);
    expect((await start(call, { confirm: "made-up" }, cookie.split(";")[0])).status).toBe(200);

    const continued = await confirmed(shown);
    expect(continued.status).toBe(302);
    expect(continued.headers.get("location")).toMatch(/^https:\/\/github\.com\/login\/oauth\/authorize\?/);
  });

  it("come back only to the browser that started them, so a state can't be handed to an owner", async () => {
    // Someone confirms the page in their own browser, then sends an owner GitHub's link with the state they got.
    const { fake, call, confirmed, newBrowser } = setup();
    const started = await confirmed(await start(call));
    const authorize = new URL(started.headers.get("location") ?? "");
    const state = authorize.searchParams.get("state") ?? "";
    const code = fake.authorize("olivia", authorize.searchParams.get("client_id") ?? "");
    newBrowser();
    const back = await call(`/github/callback?${new URLSearchParams({ code, state })}`);
    expect(back.status).toBe(400);
    expect(back.headers.get("location")).toBeNull();
  });

  it("go straight to GitHub for an address the worker's own settings list", async () => {
    const { call } = setup({ env: { ALLOWED_ORIGINS: SITE } });
    expect((await start(call)).status).toBe(302);
  });

  it("aren't asked about on the way to the editors' sign-in", async () => {
    const { redirect } = setup();
    expect((await redirect("maria")).back.searchParams.get("goodfellow_sign_in")).toBeTruthy();
  });
});

describe("installing while signing in", () => {
  it("sends the person to GitHub's install page, and checks where to come back to once Goodfellow can read the site", async () => {
    const { fake, call, post } = setup({ installed: false });
    // The admin panel asked first, so the worker remembers the app wasn't installed; coming back asks again.
    expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).toMatchObject({
      problem: "not-installed",
    });
    const verifier = "v".repeat(43);
    const query = new URLSearchParams({
      purpose: "edit",
      repo: "parish/site",
      return: `${SITE}/admin/`,
      challenge: await challengeFor(verifier),
      install: "1",
    });
    const start = await call(`/github/start?${query}`);
    const install = new URL(start.headers.get("location") ?? "");
    expect(install.origin + install.pathname).toBe("https://github.com/apps/goodfellow-cms/installations/new");
    const state = install.searchParams.get("state") ?? "";

    const { code, installation } = fake.install("goodfellow-cms", "olivia", ["parish/site"]);
    const back = await call(
      `/github/callback?${new URLSearchParams({ code, installation_id: String(installation), setup_action: "install", state })}`,
    );
    const grant = new URL(back.headers.get("location") ?? "").searchParams.get("goodfellow_sign_in");
    const signedIn = await post("/github/session", { grant, verifier });
    expect(signedIn.status).toBe(200);
    expect(((await signedIn.json()) as { user: { login: string } }).user.login).toBe("olivia");
  });

  it("asks GitHub about the installation again only once GitHub has taken the sign-in's code, and never goes back before", async () => {
    const { fake, call } = setup({ installed: false });
    const lookups = () =>
      fake.requests.filter((request) => request.url.endsWith("/repos/parish/site/installation")).length;
    const query = new URLSearchParams({
      repo: "parish/site",
      return: `${SITE}/admin/`,
      challenge: await challengeFor("v".repeat(43)),
      install: "1",
    });
    const state =
      new URL((await call(`/github/start?${query}`)).headers.get("location") ?? "").searchParams.get("state") ?? "";
    const before = lookups();
    // A link replayed with no code, or one GitHub doesn't take: a page here, and nothing asked of GitHub's app.
    for (const params of [{ state }, { state, code: "not-a-code" }] as Record<string, string>[]) {
      const back = await call(`/github/callback?${new URLSearchParams(params)}`);
      expect(back.headers.get("location")).toBeNull();
      expect(back.headers.get("content-type")).toMatch(/text\/html/);
    }
    expect(lookups()).toBe(before);
    // With a real one, it's looked up afresh, and the person goes back signed in.
    const { code } = fake.install("goodfellow-cms", "olivia", ["parish/site"]);
    const back = await call(`/github/callback?${new URLSearchParams({ code, state })}`);
    expect(lookups()).toBe(before + 1);
    expect(new URL(back.headers.get("location") ?? "").searchParams.get("goodfellow_sign_in")).toBeTruthy();
  });

  it("keeps an installation it found over an older lookup's answer that it wasn't installed", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    const { fake, call } = setup({
      installed: false,
      // The admin panel's first check asks GitHub, which answers only once Goodfellow has been installed meanwhile.
      answer: async (_method, url) => {
        if (held || !url.endsWith("/repos/parish/site/installation")) return undefined;
        held = true;
        await gate;
        return Response.json({ message: "Not Found" }, { status: 404 });
      },
    });
    const first = call("/github/check?repo=parish/site", { origin: SITE });
    await vi.waitFor(() => expect(held).toBe(true));
    const query = new URLSearchParams({
      repo: "parish/site",
      return: `${SITE}/admin/`,
      challenge: await challengeFor("v".repeat(43)),
      install: "1",
    });
    const state =
      new URL((await call(`/github/start?${query}`)).headers.get("location") ?? "").searchParams.get("state") ?? "";
    const { code } = fake.install("goodfellow-cms", "olivia", ["parish/site"]);
    const back = await call(`/github/callback?${new URLSearchParams({ code, state })}`);
    expect(new URL(back.headers.get("location") ?? "").searchParams.get("goodfellow_sign_in")).toBeTruthy();
    release();
    // The older answer came last, so both it and later checks use the installation the newer lookup found.
    expect((await first).status).toBe(200);
    expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).not.toMatchObject({
      problem: "not-installed",
    });
  });

  it("answers not-installed when a newer lookup already found the app uninstalled", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let held = false;
    const { apps, call, fake, post, signIn } = setup({
      answer: async (_method, url) => {
        if (held || !url.endsWith("/repos/parish/site/installation")) return undefined;
        held = true;
        await gate;
        return Response.json({ id: 11 });
      },
    });
    // Start a check that hits GitHub, and hold its positive answer while another call sees the app uninstalled.
    const first = call("/github/check?repo=parish/site", { origin: SITE });
    await vi.waitFor(() => expect(held).toBe(true));
    const { body } = await signIn();
    apps.edit.installations = [];
    expect((await post("/github/token", { session: body.session })).status).toBe(409);
    const before = fake.requests.length;
    release();
    const firstResponse = await first;
    expect(firstResponse.status).toBe(409);
    expect(await firstResponse.json()).toMatchObject({ problem: "not-installed" });
    // The stale positive answer must not be used to request a token or look up the installation again.
    expect(fake.requests.length).toBe(before);
  });

  it("never goes back to an address the site's settings don't give, nor without the site chosen", async () => {
    const { fake, call } = setup({ installed: false });
    const callback = async (back: string, repositories: string[]) => {
      const query = new URLSearchParams({
        repo: "parish/site",
        return: back,
        challenge: await challengeFor("v".repeat(43)),
        install: "1",
      });
      const state = new URL((await call(`/github/start?${query}`)).headers.get("location") ?? "").searchParams.get(
        "state",
      );
      const { code } = fake.install("goodfellow-cms", "olivia", repositories);
      return call(`/github/callback?${new URLSearchParams({ code, state: state ?? "" })}`);
    };
    const other = await callback(`${SITE}/admin/`, ["parish/other"]);
    expect(other.headers.get("location")).toBeNull();
    expect(await other.text()).toMatch(/isn't installed on the site's repository/);
    const elsewhere = await callback("https://evil.example/admin/", ["parish/site"]);
    expect(elsewhere.status).toBe(403);
    expect(elsewhere.headers.get("location")).toBeNull();
  });
});

describe("a site whose code is in a repository of its own", () => {
  const CONFIG = 'export default defineConfig({ backend: github({ repo: "parish/site", contentOnly: true }) });\n';

  function withCode(
    code: {
      config?: string;
      private?: boolean;
      collaborators?: Record<string, "admin" | "write" | "read">;
      accountIds?: Record<string, number>;
    } = {},
  ) {
    const context = setup({ repositories: ["parish/site-code"] });
    context.fake.addRepo("parish/site-code", {
      files: { "goodfellow.config.tsx": code.config ?? CONFIG },
      private: code.private ?? true,
      collaborators: code.collaborators ?? { maria: "read", olivia: "write" },
      ...(code.accountIds && { accountIds: code.accountIds }),
    });
    return context;
  }

  it("gives a token that can only read the code repository's updates, and renews it with the site's", async () => {
    const { fake, signIn, post } = withCode();
    const { body } = await signIn("maria", "edit", { code: "parish/site-code" });
    const code = body.code as { token: string; expiresAt: string };
    expect(fake.issued.find((item) => item.token === code.token)).toMatchObject({
      app: "goodfellow-cms",
      repositories: ["parish/site-code"],
      permissions: CODE_PERMISSIONS.edit,
    });
    expect(fake.issued.find((item) => item.token === body.token)?.repositories).toEqual(["parish/site"]);

    const renewed = (await (
      await post("/github/token", { session: body.session, code: "parish/site-code" })
    ).json()) as {
      code?: { token: string };
    };
    expect(renewed.code?.token).toMatch(/^ghs_/);
    expect(renewed.code?.token).not.toBe(code.token);
    // Without asking, there's none.
    expect(await (await post("/github/token", { session: body.session })).json()).not.toHaveProperty("code");
  });

  it("gives tokens only for the first code repository a session asks about", async () => {
    const context = withCode();
    context.fake.addRepo("parish/other-code", {
      files: { "goodfellow.config.tsx": CONFIG },
      private: true,
      collaborators: { maria: "read" },
    });
    context.apps.edit.installations = [
      { id: 11, account: "parish", repositories: ["parish/site", "parish/site-code", "parish/other-code"] },
    ];
    const { fake, post, signIn } = context;
    const asked = () => fake.requests.filter((request) => request.url.includes("/repos/parish/other-code")).length;
    const { body } = await signIn("maria", "edit", { code: "parish/site-code" });
    expect(body).toHaveProperty("code");
    const other = (await (
      await post("/github/token", { session: body.session, code: "parish/other-code" })
    ).json()) as {
      session: string;
      token: string;
    };
    expect(other.token).toMatch(/^ghs_/);
    expect(other).not.toHaveProperty("code");
    expect(asked()).toBe(0);
    // The session it gives back still asks about the first.
    expect(
      await (await post("/github/token", { session: other.session, code: "parish/site-code" })).json(),
    ).toHaveProperty("code");

    // A session that hasn't asked about one, such as one from before sessions kept it, keeps the first it asks about.
    const plain = await signIn("maria", "edit");
    const first = (await (
      await post("/github/token", { session: plain.body.session, code: "parish/site-code" })
    ).json()) as {
      session: string;
    };
    expect(first).toHaveProperty("code");
    expect(
      await (await post("/github/token", { session: first.session, code: "parish/other-code" })).json(),
    ).not.toHaveProperty("code");
    expect(asked()).toBe(0);
  });

  it("gives none where the person's login on the code repository belongs to another account", async () => {
    // GitHub says the code repository's collaborator with Maria's login is another account, which took it.
    const { signIn } = withCode({ accountIds: { maria: 424242 } });
    const { body } = await signIn("maria", "edit", { code: "parish/site-code" });
    expect(body.token).toMatch(/^ghs_/);
    expect(body).not.toHaveProperty("code");
  });

  it("gives owners one that can run its workflows, once they can publish to it", async () => {
    const { fake, signIn } = withCode();
    const { body } = await signIn("olivia", "owner", { code: "parish/site-code" });
    const code = body.code as { token: string };
    expect(fake.issued.find((item) => item.token === code.token)).toMatchObject({
      app: "goodfellow-cms-owner",
      permissions: CODE_PERMISSIONS.owner,
    });
    const reader = withCode({ collaborators: { olivia: "read" } });
    expect((await reader.signIn("olivia", "owner", { code: "parish/site-code" })).body).not.toHaveProperty("code");
  });

  it("gives none for a repository that isn't the site's code, or that the person can't see", async () => {
    const elsewhere = withCode({ config: 'backend: github({ repo: "parish/other" })' });
    const { body } = await elsewhere.signIn("maria", "edit", { code: "parish/site-code" });
    expect(body.token).toMatch(/^ghs_/);
    expect(body).not.toHaveProperty("code");
    // The token made to look was revoked straight away.
    expect(elsewhere.fake.issued.filter((item) => item.repositories?.includes("parish/site-code"))).toEqual([
      expect.objectContaining({ revoked: true }),
    ]);

    const hidden = withCode({ collaborators: {} });
    expect((await hidden.signIn("maria", "edit", { code: "parish/site-code" })).body).not.toHaveProperty("code");
    // Anyone may follow a public repository's updates.
    const open = withCode({ collaborators: {}, private: false });
    expect((await open.signIn("maria", "edit", { code: "parish/site-code" })).body).toHaveProperty("code");
    // Nor for repositories Goodfellow isn't installed on, or the site's own.
    const { signIn } = setup();
    expect((await signIn("maria", "edit", { code: "parish/site-code" })).body).not.toHaveProperty("code");
    expect((await signIn("maria", "edit", { code: "parish/site" })).body).not.toHaveProperty("code");
  });
});

describe("owners and site setup", () => {
  it("gives owners a token from the owners' app, for the Editors and Domain screens", async () => {
    const { fake, signIn } = setup();
    const { body } = await signIn("olivia", "owner");
    expect(fake.issued.find((item) => item.token === body.token)).toMatchObject({
      app: "goodfellow-cms-owner",
      permissions: PERMISSIONS.owner,
    });
    const invitations = await fake.fetch("https://api.github.com/repos/parish/site/invitations", {
      headers: { authorization: `Bearer ${body.token}` },
    });
    expect(invitations.status).toBe(200);
  });

  it("creates a site's repository for the setup page, and gives a token for it", async () => {
    const { fake, redirect, post } = setup();
    const { back, verifier } = await redirect("maria", "setup", "https://setup.example/new-site/");
    const signedIn = await post(
      "/github/session",
      { grant: back.searchParams.get("goodfellow_sign_in"), verifier },
      "https://setup.example",
    );
    const { session } = (await signedIn.json()) as { session: string };
    const owners = (await (await post("/github/setup/owners", { session }, "https://setup.example")).json()) as {
      owners: unknown[];
    };
    expect(owners.owners).toEqual([
      { path: "maria", name: "Maria", kind: "personal", installed: true },
      { path: "parish", name: "parish", kind: "organization", installed: true },
    ]);
    expect((await post("/github/setup/owners", { session }, SITE)).status).toBe(403);

    const created = (await (
      await post(
        "/github/setup/repository",
        { session, owner: "maria", name: "new-site", private: false },
        "https://setup.example",
      )
    ).json()) as { token: string; repo: { full_name: string }; editInstallUrl?: string };
    expect(created.repo.full_name).toBe("maria/new-site");
    expect(created.editInstallUrl).toBe("https://github.com/apps/goodfellow-cms/installations/new");
    expect(fake.issued.find((item) => item.token === created.token)).toMatchObject({
      repositories: ["maria/new-site"],
      permissions: PERMISSIONS.setup,
    });
    // The person's own token was kept only until the repository existed.
    expect(fake.issued.filter((item) => item.kind === "user").every((item) => item.revoked)).toBe(true);
    const again = await post(
      "/github/setup/repository",
      { session, owner: "maria", name: "other-site", private: false },
      "https://setup.example",
    );
    expect(await again.json()).toEqual({ problem: "invalid" });

    const { back: secondBack, verifier: secondVerifier } = await redirect(
      "maria",
      "setup",
      "https://setup.example/new-site/",
    );
    const second = (await (
      await post(
        "/github/session",
        { grant: secondBack.searchParams.get("goodfellow_sign_in"), verifier: secondVerifier },
        "https://setup.example",
      )
    ).json()) as { session: string };
    const taken = await post(
      "/github/setup/repository",
      { session: second.session, owner: "maria", name: "new-site", private: false },
      "https://setup.example",
    );
    expect(await taken.json()).toEqual({ problem: "name-taken" });
  });

  it("doesn't make the person's token until the tab that started the setup sign-in finishes it", async () => {
    const { fake, redirect, post } = setup();
    const { back, verifier } = await redirect("maria", "setup", "https://setup.example/new-site/");
    // The grant in the address holds GitHub's one-time code, not a token.
    expect(fake.issued.filter((item) => item.kind === "user")).toEqual([]);
    const grant = back.searchParams.get("goodfellow_sign_in");
    expect((await post("/github/session", { grant, verifier: "wrong" }, "https://setup.example")).status).toBe(401);
    expect(fake.issued.filter((item) => item.kind === "user")).toEqual([]);
    const signedIn = await post("/github/session", { grant, verifier }, "https://setup.example");
    expect(signedIn.status).toBe(200);
    expect(fake.issued.filter((item) => item.kind === "user" && !item.revoked)).toHaveLength(1);
  });
});

describe("setting up a site in two repositories", () => {
  async function setupSession(context: ReturnType<typeof setup>) {
    const { back, verifier } = await context.redirect("maria", "setup", "https://setup.example/new-site/");
    const signedIn = await context.post(
      "/github/session",
      { grant: back.searchParams.get("goodfellow_sign_in"), verifier },
      "https://setup.example",
    );
    return ((await signedIn.json()) as { session: string }).session;
  }

  it("asks GitHub again whether editors' app is on a repository it has just created", async () => {
    const context = setup();
    const session = await setupSession(context);
    // Asked about before the repository existed, which the worker remembers for a minute.
    await context.call("/github/check?repo=maria/new-site", { origin: SITE });
    context.apps.edit.installations.push({ id: 31, account: "maria", repositories: "all" });
    const created = (await (
      await context.post(
        "/github/setup/repository",
        { session, owner: "maria", name: "new-site", private: false },
        "https://setup.example",
      )
    ).json()) as { repo: { full_name: string }; editInstallUrl?: string };
    expect(created.repo.full_name).toBe("maria/new-site");
    expect(created.editInstallUrl).toBeUndefined();
  });

  it("says a name is free only where GitHub says there's no such repository, never where it refuses to say", async () => {
    for (const [status, available] of [
      [404, true],
      [403, undefined],
      [500, undefined],
    ] as const) {
      const context = setup({
        answer: (method, url) =>
          method === "GET" && new URL(url).pathname === "/repos/maria/site"
            ? Response.json({ message: "No" }, { status })
            : undefined,
      });
      const session = await setupSession(context);
      const response = await context.post(
        "/github/setup/available",
        { session, owner: "maria", name: "site" },
        "https://setup.example",
      );
      const answer = (await response.json()) as { available?: boolean };
      expect(answer.available, String(status)).toBe(available);
      if (available === undefined) expect(response.ok, String(status)).toBe(false);
    }
  });

  it("keeps the person's token until the last repository is created", async () => {
    const context = setup();
    const session = await setupSession(context);
    const create = async (name: string, more?: boolean) =>
      (await (
        await context.post(
          "/github/setup/repository",
          { session, owner: "maria", name, private: true, ...(more && { more }) },
          "https://setup.example",
        )
      ).json()) as { token?: string };
    const userTokens = () => context.fake.issued.filter((item) => item.kind === "user");
    expect((await create("site", true)).token).toMatch(/^ghs_/);
    expect(userTokens().some((item) => !item.revoked)).toBe(true);
    const content = await create("site-content");
    expect(context.fake.issued.find((item) => item.token === content.token)?.permissions).toEqual(PERMISSIONS.setup);
    expect(userTokens().every((item) => item.revoked)).toBe(true);
  });

  it("waits for GitHub to give the installation a repository it has just created, then gives a token for it", async () => {
    const context = setup({ newRepositoryLag: 3 });
    const session = await setupSession(context);
    const response = await context.post(
      "/github/setup/repository",
      { session, owner: "maria", name: "site", private: true },
      "https://setup.example",
    );
    const created = (await response.json()) as { token: string; repo: { full_name: string } };
    expect(response.status).toBe(200);
    expect(created.repo.full_name).toBe("maria/site");
    expect(context.fake.issued.find((item) => item.token === created.token)).toMatchObject({
      repositories: ["maria/site"],
      permissions: PERMISSIONS.setup,
    });
    // With every permission, Secrets included: a repository GitHub can't reach yet isn't a permission it lacks.
    expect(context.waits).toEqual(NEW_REPOSITORY_WAITS.slice(0, 3));
    expect(context.logged).toEqual([]);
  });

  it("says in its logs which request GitHub refused, and how, once it stops waiting, never with a token", async () => {
    const context = setup({ newRepositoryLag: 100 });
    const session = await setupSession(context);
    const response = await context.post(
      "/github/setup/repository",
      { session, owner: "maria", name: "site", private: true },
      "https://setup.example",
    );
    expect(response.status).toBe(502);
    // Naming the repository it made, so the setup page can say it's there.
    expect(await response.json()).toEqual({ problem: "unavailable", created: "maria/site" });
    expect(context.waits).toEqual(NEW_REPOSITORY_WAITS);
    expect(context.logged).toEqual([
      "/github/setup/repository stopped: POST /app/installations/22/access_tokens answered 422: There is at least one repository that does not exist or is not accessible to the parent installation.",
    ]);
    const tokens = context.fake.issued.map((item) => item.token);
    expect(tokens.length).toBeGreaterThan(0);
    for (const token of tokens) expect(context.logged.join("\n")).not.toContain(token);
    // The person's own token isn't kept for a retry once the repository exists, whatever happened after.
    expect(context.fake.issued.filter((item) => item.kind === "user").every((item) => item.revoked)).toBe(true);
  });

  it("revokes the person's token when adding the new repository to an installation of selected ones fails", async () => {
    const context = setup({
      answer: (method, url) =>
        method === "PUT" && /\/user\/installations\/\d+\/repositories\/\d+$/.test(url)
          ? Response.json({ message: "Server error" }, { status: 500 })
          : undefined,
    });
    const session = await setupSession(context);
    const response = await context.post(
      "/github/setup/repository",
      { session, owner: "maria", name: "site", private: true },
      "https://setup.example",
    );
    expect(response.status).toBe(502);
    expect(context.fake.issued.filter((item) => item.kind === "user").every((item) => item.revoked)).toBe(true);
  });

  /** Creates `site` for maria, with GitHub's answers to the new repository's token requests replaced by `answer`. */
  async function createWithTokenAnswers(answer: (attempt: number) => Response | undefined) {
    let attempt = 0;
    const context = setup({
      answer: (method, url, body) => {
        const forSite = Array.isArray((body as { repositories?: unknown })?.repositories)
          ? (body as { repositories: string[] }).repositories.includes("site")
          : false;
        if (method !== "POST" || !/\/access_tokens$/.test(url) || !forSite) return undefined;
        return answer(attempt++);
      },
    });
    const session = await setupSession(context);
    const response = await context.post(
      "/github/setup/repository",
      { session, owner: "maria", name: "site", private: true },
      "https://setup.example",
    );
    return { context, response };
  }

  it("waits for the new repository however GitHub words its 422, which it doesn't promise", async () => {
    const { context, response } = await createWithTokenAnswers((attempt) =>
      attempt < 2 ? Response.json({ message: "Repository not ready" }, { status: 422 }) : undefined,
    );
    expect(response.status).toBe(200);
    // Each refusal was asked again without Secrets first, as GitHub could have been refusing that permission.
    expect(context.waits).toEqual(NEW_REPOSITORY_WAITS.slice(0, 1));
  });

  it("says in its logs why GitHub couldn't be reached, and copes with an answer whose message isn't text", async () => {
    const unreachable = await createWithTokenAnswers(() => {
      throw new TypeError("Network connection lost");
    });
    expect(unreachable.response.status).toBe(502);
    expect(unreachable.context.logged).toEqual([
      "/github/setup/repository stopped: POST /app/installations/22/access_tokens answered nothing: Couldn't reach GitHub: Network connection lost",
    ]);
    const odd = await createWithTokenAnswers(() => Response.json({ message: { code: 1 } }, { status: 500 }));
    expect(odd.response.status).toBe(502);
    expect(await odd.response.json()).toEqual({ problem: "unavailable", created: "maria/site" });
    expect(odd.context.logged).toEqual([
      "/github/setup/repository stopped: POST /app/installations/22/access_tokens answered 500",
    ]);
  });

  it("says in its logs why it couldn't sign as an app, as with a key it can't read, never with the key", async () => {
    const context = setup({
      env: {
        OWNER_PRIVATE_KEY: "-----BEGIN OPENSSH PRIVATE KEY-----\\nb3BlbnNzaA==\\n-----END OPENSSH PRIVATE KEY-----",
      },
    });
    const session = await setupSession(context);
    const response = await context.post(
      "/github/setup/repository",
      { session, owner: "maria", name: "site", private: true },
      "https://setup.example",
    );
    // The repository was made before the key was needed, so the answer names it.
    expect(await response.json()).toEqual({ problem: "unavailable", created: "maria/site" });
    expect(context.logged).toHaveLength(1);
    expect(context.logged[0]).toMatch(/^\/github\/setup\/repository stopped: Error: .*OpenSSH format/);
    expect(context.logged[0]).not.toContain("b3BlbnNzaA");
  });

  it("still creates the repository where the owners' app hasn't been given the Secrets permission", async () => {
    const context = setup({ withoutSecrets: true });
    const session = await setupSession(context);
    const created = (await (
      await context.post(
        "/github/setup/repository",
        { session, owner: "maria", name: "site", private: true },
        "https://setup.example",
      )
    ).json()) as { token: string };
    const { secrets: _, ...withoutSecrets } = PERMISSIONS.setup;
    expect(context.fake.issued.find((item) => item.token === created.token)?.permissions).toEqual(withoutSecrets);
  });
});

describe("keys", () => {
  it("signs in with GitHub's PKCS #1 private keys as well as PKCS #8 ones", async () => {
    // A PKCS #8 key is the PKCS #1 key inside an OCTET STRING, after the version and algorithm.
    const { pkcs8 } = editKey;
    const lengthBytes = (pkcs8[1] ?? 0) & 0x7f;
    let offset = 2 + lengthBytes + 3 + 15;
    expect(pkcs8[offset]).toBe(0x04);
    offset += 2 + ((pkcs8[offset + 1] ?? 0) & 0x7f);
    const pem = `-----BEGIN RSA PRIVATE KEY-----\n${base64(pkcs8.subarray(offset))}\n-----END RSA PRIVATE KEY-----`;
    const { call } = setup({ env: { EDIT_PRIVATE_KEY: pem } });
    expect(await (await call("/github/check?repo=parish/site", { origin: SITE })).json()).toEqual({ ok: true });
  });
});
