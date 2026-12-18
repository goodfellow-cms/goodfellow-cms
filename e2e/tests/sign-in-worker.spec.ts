import { fakeGitHub } from "@goodfellow-cms/github/testing";
import { testSignIn } from "@goodfellow-cms/worker/testing";
import { expect, type Page, test } from "@playwright/test";
import { files, GITHUB_SITE, routeToFake } from "./backends.js";
import { editor, shown } from "./helpers.js";

/** The sign-in worker the built GitHub site's config names (see `scripts/site.mjs`). */
const SIGN_IN = "https://sign-in.parish.example";

/** The site's own address, where the built GitHub site is served, as its host would serve it. */
const SITE = "https://parish.example";

/** The starter's files, with the site's address in its settings, which the worker gives tokens to. */
function siteFiles(): Record<string, string> {
  const all = files();
  const settings = JSON.parse(all["content/site.json"] ?? "{}") as Record<string, unknown>;
  return { ...all, "content/site.json": `${JSON.stringify({ ...settings, url: `${SITE}/` }, null, 2)}\n` };
}

async function setup(page: Page, options: { installed?: boolean } = {}) {
  const kit = await testSignIn({
    edit: options.installed === false ? [] : [{ id: 11, account: "parish", repositories: ["parish/site"] }],
    owner: [{ id: 21, account: "parish", accountType: "Organization", repositories: ["parish/site"] }],
  });
  const fake = fakeGitHub({
    repo: "parish/site",
    files: siteFiles(),
    tokens: {
      maria: { login: "maria", name: "Maria", id: 4242 },
      olivia: { login: "olivia", name: "Olivia", admin: true },
    },
    accounts: ["anne"],
    deployAfterChecks: 0,
    apps: [kit.apps.edit, kit.apps.owner],
  });
  // The worker reads the site's description from the built site, as it would from the Site address.
  const worker = kit.worker(async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    if (url.origin !== new URL(SITE).origin) return fake.fetch(input, init);
    return fetch(`${GITHUB_SITE}${url.pathname}${url.search}`, { ...init, redirect: "manual" });
  });
  let login = "maria";

  // The built site, at its own address.
  await page.route(
    (url) => url.origin === new URL(SITE).origin,
    async (route) => {
      const url = new URL(route.request().url());
      const response = await fetch(`${GITHUB_SITE}${url.pathname}${url.search}`, { redirect: "manual" });
      const headers = Object.fromEntries(response.headers);
      delete headers["content-encoding"];
      delete headers["content-length"];
      if (headers.location) headers.location = headers.location.replace(GITHUB_SITE, SITE);
      await route.fulfill({ status: response.status, headers, body: Buffer.from(await response.arrayBuffer()) });
    },
  );
  await routeToFake(page, "https://api.github.com", fake.handle);
  /** GitHub's sign-in page, where the person has already agreed: it goes straight back to the worker. */
  const authorize = (url: URL) => {
    const back = new URL(url.searchParams.get("redirect_uri") ?? "");
    back.searchParams.set("code", fake.authorize(login, url.searchParams.get("client_id") ?? ""));
    back.searchParams.set("state", url.searchParams.get("state") ?? "");
    return new Response(null, { status: 302, headers: { location: back.toString() } });
  };
  const isAuthorize = (url: URL) => url.origin === "https://github.com" && url.pathname === "/login/oauth/authorize";
  /** GitHub's install page, where the person installs the app on the site and is signed in as GitHub comes back. */
  const installSlug = (url: URL) =>
    url.origin === "https://github.com" ? url.pathname.match(/^\/apps\/([^/]+)\/installations\/new$/)?.[1] : undefined;
  const install = (url: URL, slug: string) => {
    const { code, installation } = fake.install(slug, login, ["parish/site"]);
    const back = new URL(`${SIGN_IN}/github/callback`);
    back.search = new URLSearchParams({
      code,
      installation_id: String(installation),
      setup_action: "install",
      state: url.searchParams.get("state") ?? "",
    }).toString();
    return new Response(null, { status: 302, headers: { location: back.toString() } });
  };

  // Goodfellow's sign-in worker, the same code Cloudflare runs. Browsers say which page is asking.
  await page.route(
    (url) => url.origin === SIGN_IN || isAuthorize(url) || installSlug(url) !== undefined,
    async (route) => {
      const request = route.request();
      const body = request.postDataBuffer();
      const url = new URL(request.url());
      const headers = await request.allHeaders();
      // The worker's cookies, as the browser would send them back to it on the redirects followed below.
      let cookies = headers.cookie ?? "";
      const keep = (answer: Response) => {
        for (const set of answer.headers.getSetCookie()) {
          const pair = set.split(";")[0] ?? "";
          const name = pair.split("=")[0];
          cookies = [...cookies.split("; ").filter((kept) => kept && !kept.startsWith(`${name}=`)), pair].join("; ");
        }
        return answer;
      };
      let response = isAuthorize(url)
        ? authorize(url)
        : keep(
            await worker.fetch(
              new Request(url, {
                method: request.method(),
                headers,
                body: body && request.method() !== "GET" ? new Uint8Array(body) : undefined,
              }),
            ),
          );
      // Playwright doesn't see where a redirect it answered goes, so the worker's and GitHub's are followed here.
      for (;;) {
        const next = response.status === 302 ? new URL(response.headers.get("location") ?? "") : undefined;
        if (!next) break;
        if (next.origin === SIGN_IN) {
          response = keep(await worker.fetch(new Request(next, { headers: cookies ? { cookie: cookies } : {} })));
        } else if (isAuthorize(next)) response = authorize(next);
        else if (installSlug(next)) response = install(next, installSlug(next) ?? "");
        else {
          // Back to the admin panel, which the browser loads as a page of its own.
          await route.fulfill({
            contentType: "text/html",
            body: `<script>location.replace(${JSON.stringify(next.href)})</script>`,
          });
          return;
        }
      }
      await route.fulfill({
        status: response.status,
        headers: Object.fromEntries(response.headers),
        body: Buffer.from(await response.arrayBuffer()),
      });
    },
  );
  return {
    fake,
    signInAs: (name: string) => {
      login = name;
    },
  };
}

async function signIn(page: Page, path = "/admin/") {
  await page.goto(`${SITE}${path}`);
  await page.getByLabel("Stay signed in on this device").check();
  await page.getByRole("button", { name: "Sign in with GitHub" }).click();
}

test("editors sign in with GitHub through the sign-in worker, and publish as themselves", async ({ page }) => {
  const { fake } = await setup(page);
  await signIn(page);
  await expect(page.getByRole("link", { name: "About us", exact: true })).toBeVisible();
  await expect(page.locator(".gfa-account")).toContainText("Maria");
  expect(page.url()).toBe(`${SITE}/admin/`);
  // What's kept in the browser is the worker's sealed session, never a GitHub token.
  const saved = await page.evaluate(() => localStorage.getItem("goodfellow:github:parish/site"));
  expect(saved).toContain('"type":"worker"');
  expect(saved).not.toMatch(/gh[usr]_/);

  await page.getByRole("link", { name: "About us", exact: true }).click();
  await editor(page).locator(".gf-canvas").first().getByRole("heading", { name: "About us" }).click();
  await editor(page).locator('input[name="text"]:visible').fill("About our parish");
  await page.locator(".gfa-editor-header").getByText("Publish", { exact: true }).click();
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();
  const head = fake.repo.head();
  expect(fake.repo.files(head).get("content/pages/about.json")).toContain("About our parish");
  expect(fake.commitAuthors.get(head)).toMatchObject({ name: "Maria", email: "4242+maria@users.noreply.github.com" });
  // The admin panel's token was for this repository only, with only what editors need.
  // (Its other tokens, which only read the site's address, are revoked as soon as they've been used.)
  const editorsToken = fake.issued.find((token) => token.kind === "installation" && !token.revoked);
  expect(editorsToken).toMatchObject({
    app: "goodfellow-cms",
    repositories: ["parish/site"],
    permissions: { contents: "write", metadata: "read", deployments: "read", actions: "read", pages: "read" },
  });

  await page.reload();
  await expect(page.locator(".gfa-account")).toContainText("Maria");
});

test("an owner signs in with the owners' app for this tab to change editors", async ({ page }) => {
  const { fake, signInAs } = await setup(page);
  signInAs("olivia");
  await signIn(page, "/admin/#/settings/editors");
  const rows = page.locator(".gfa-editors tbody tr");
  await expect(rows.filter({ hasText: "olivia" })).toContainText("Owner");
  await expect(page.getByRole("button", { name: "Invite" })).toHaveCount(0);

  await page.getByRole("button", { name: "Sign in as an owner with GitHub" }).click();
  // GitHub would sign the owner in without asking, so the sign-in service says first where the token goes.
  await expect(page.getByRole("heading", { name: "Sign in as an owner?" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(SITE);
  await page.getByRole("link", { name: "Continue to GitHub" }).click();
  await page.getByLabel("Their GitHub username").fill("anne");
  expect(page.url()).toBe(`${SITE}/admin/#/settings/editors`);
  await page.getByRole("button", { name: "Invite" }).click();
  await expect(rows.filter({ hasText: "anne" })).toContainText("Invited, hasn't accepted yet");
  expect(fake.invitations.map((invitation) => invitation.login)).toEqual(["anne"]);
  expect(
    fake.issued.find((token) => token.kind === "installation" && token.app === "goodfellow-cms-owner"),
  ).toBeDefined();
});

test("an owner installs Goodfellow on the site from the sign-in screen, and is signed in too", async ({ page }) => {
  const { fake, signInAs } = await setup(page, { installed: false });
  signInAs("olivia");
  await signIn(page);
  await expect(page.getByRole("alert")).toContainText("Goodfellow isn't installed on this site on GitHub yet");
  // Signing in with a token still works meanwhile.
  await expect(page.getByLabel("Access token")).toBeVisible();

  await page.getByRole("button", { name: "Install Goodfellow on GitHub" }).click();
  await expect(page.locator(".gfa-account")).toContainText("Olivia");
  expect(page.url()).toBe(`${SITE}/admin/`);
  expect(fake.issued.find((token) => token.kind === "installation" && !token.revoked)).toMatchObject({
    app: "goodfellow-cms",
    repositories: ["parish/site"],
  });
});
