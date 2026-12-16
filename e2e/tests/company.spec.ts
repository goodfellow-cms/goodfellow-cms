import { createHmac } from "node:crypto";
import { expect, type Page, test } from "@playwright/test";
import { COMPANY, COMPANY_PASSWORD, COMPANY_PEOPLE, COMPANY_TOTP_SECRET, companySite } from "../scripts/site.mjs";
import { editor, shown, tailwindScans } from "./helpers.js";

// The company example, built into a Cloudflare Worker with vinext and served in workerd with a local D1 database,
// as Cloudflare would: the full-stack contract `next-server.spec.ts` checks on Node, here on Workers, with the
// example's own sign-in (Better Auth) and accounts.
const SITE = `http://localhost:${COMPANY.port}`;
const GITHUB = `http://127.0.0.1:${COMPANY.github}`;

/** Asks the site's fake content repository, as only the site's server does. */
async function github<T>(path: string): Promise<T> {
  const response = await fetch(`${GITHUB}${path}`, { headers: { authorization: `Bearer ${COMPANY.token}` } });
  return (await response.json()) as T;
}

/** The code an authenticator app shows now for `secret` (RFC 6238: SHA-1, 6 digits, 30 seconds). */
function totp(secret: Buffer): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(Math.floor(Date.now() / 30_000)));
  const hash = createHmac("sha1", secret).update(counter).digest();
  const offset = (hash.at(-1) ?? 0) & 0xf;
  return String((hash.readUInt32BE(offset) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** The secret behind the base32 key an authenticator app is given. */
function fromBase32(key: string): Buffer {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  let bits = "";
  for (const char of key.replace(/=+$/, "").toUpperCase()) bits += alphabet.indexOf(char).toString(2).padStart(5, "0");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)));
}

let signIns = 0;

/**
 * Signs in with the site's own form, with a code from the admin's authenticator app, and goes on to `next`. Each
 * sign-in comes from an address of its own, which Cloudflare gives the Worker as cf-connecting-ip, so the tests'
 * sign-ins together don't reach the limit on tries from one address (`SIGN_IN_LIMIT`), which another test checks.
 */
async function signIn(page: Page, as: keyof typeof COMPANY_PEOPLE, next = "/admin/") {
  signIns += 1;
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `203.0.113.${signIns % 250}` });
  await page.goto(`${SITE}/sign-in/?next=${encodeURIComponent(next)}`);
  await page.getByLabel("Email address").fill(COMPANY_PEOPLE[as].email);
  await page.getByLabel("Password").fill(COMPANY_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  if ("twoFactor" in COMPANY_PEOPLE[as]) {
    await page.getByLabel("Code from your authenticator app").fill(totp(Buffer.from(COMPANY_TOTP_SECRET)));
    await page.getByRole("button", { name: "Continue" }).click();
  }
  await expect(page).toHaveURL(`${SITE}${next}`);
}

test.beforeEach(async () => {
  await fetch(`${GITHUB}/__reset`, { method: "POST" });
});

test("keeps Tailwind to the copy's own files, never the packages its node_modules links to", async () => {
  const files = await tailwindScans(companySite, "app/site.css");
  expect(files.filter((file) => /[\\/]node_modules[\\/]/.test(file))).toEqual([]);
  expect(files.some((file) => file.endsWith("goodfellow.config.tsx"))).toBe(true);
});

test("renders each page once from the content repository, then serves it without rendering", async ({ request }) => {
  const asked = async () => ((await (await fetch(`${GITHUB}/__requests`)).json()) as { requests: number }).requests;
  for (const address of ["/", "/about/", "/news/", "/news/welcome/"]) {
    // The first visit renders the page from the content repository; every one after is the kept copy, which asks
    // GitHub nothing.
    expect((await request.get(`${SITE}${address}`)).status(), address).toBe(200);
    const before = await asked();
    const page = await request.get(`${SITE}${address}`);
    expect(page.status(), address).toBe(200);
    expect(page.headers()["x-vinext-cache"], address).toBe("HIT");
    expect(await asked(), address).toBe(before);
  }
  expect((await request.get(`${SITE}/no-such-page/`)).status()).toBe(404);
});

test("keeps the members' page to people who are signed in", async ({ page, request }) => {
  const signedOut = await request.get(`${SITE}/members/`, { maxRedirects: 0 });
  expect(signedOut.status()).toBe(307);
  expect(new URL(signedOut.headers().location ?? "", SITE).href).toBe(`${SITE}/sign-in/?next=%2Fmembers%2F`);
  // A session cookie is checked, not only seen.
  const madeUp = await request.get(`${SITE}/members/`, {
    maxRedirects: 0,
    headers: { cookie: "better-auth.session_token=made-up.c2lnbmF0dXJl" },
  });
  expect(madeUp.status()).toBe(307);

  // The header's Sign in comes back to the page it was pressed on, its query and fragment too.
  await page.goto(`${SITE}/about/?from=letter#team`);
  const header = page.getByRole("banner");
  await expect(header.getByRole("link", { name: "Sign in" })).toHaveAttribute(
    "href",
    "/sign-in/?next=%2Fabout%2F%3Ffrom%3Dletter%23team",
  );
  await expect(header.getByRole("link", { name: "Your account" })).toHaveCount(0);
  // After moving to another page through the menu, which keeps the header as it is, it comes back to that one.
  await header.getByRole("link", { name: "News", exact: true }).click();
  await expect(page).toHaveURL(`${SITE}/news/`);
  await header.getByRole("link", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${SITE}/sign-in/?next=%2Fnews%2F`);

  await page.goto(`${SITE}/members/`);
  await expect(page).toHaveURL(`${SITE}/sign-in/?next=%2Fmembers%2F`);
  await page.getByLabel("Email address").fill(COMPANY_PEOPLE.editor.email);
  await page.getByLabel("Password").fill("not the password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert")).toHaveText("That email address and password don't match an account here.");

  await page.getByLabel("Password").fill(COMPANY_PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${SITE}/members/`);
  // The page is the same for everyone; the browser fills in who's here.
  await expect(page.getByText(`Signed in as ${COMPANY_PEOPLE.editor.name}.`)).toBeVisible();
  // Once signed in, the header has their account and Sign out instead.
  await expect(header.getByRole("link", { name: "Your account" })).toHaveAttribute("href", "/account/");
  await expect(header.getByRole("link", { name: "Sign in" })).toHaveCount(0);

  await page.getByRole("main").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL(`${SITE}/`);
  await expect(header.getByRole("link", { name: "Sign in" })).toBeVisible();
  await page.goto(`${SITE}/members/`);
  await expect(page).toHaveURL(`${SITE}/sign-in/?next=%2Fmembers%2F`);
});

test("shows everyone but subscribers a members-only page's teaser, and subscribers all of it", async ({
  page,
  request,
}) => {
  const intro = "Everything we share with subscribers";
  const membersOnly = "Replace this with what only subscribers read.";
  const paywall = "The rest is for subscribers";
  const teaser = async () => {
    const answer = await request.get(`${SITE}/handbook/`);
    expect(answer.status()).toBe(200);
    return answer.text();
  };
  // Signed out: the teaser, the same for everyone, from the cache.
  await teaser();
  const signedOut = await request.get(`${SITE}/handbook/`);
  expect(signedOut.headers()["x-vinext-cache"]).toBe("HIT");
  // A subscriber gets another page at the same address, so no shared cache may give them this one.
  expect(signedOut.headers().vary?.toLowerCase()).toContain("cookie");
  const html = await signedOut.text();
  expect(html).toContain(intro);
  expect(html).toContain(paywall);
  expect(html).not.toContain(membersOnly);

  // The members' version answers only requests the proxy sends it, however its address is spelled.
  for (const address of ["/members/pages/handbook/", "/members/%70ages/handbook/", "/%6Dembers/pages/handbook/"]) {
    const direct = await request.get(`${SITE}${address}`, { maxRedirects: 0 });
    expect(direct.status(), address).toBe(404);
    expect(await direct.text(), address).not.toContain(membersOnly);
  }

  // Signed in without a subscription: still the teaser.
  await signIn(page, "editor", "/handbook/");
  await expect(page.getByRole("heading", { name: paywall })).toBeVisible();
  await expect(page.getByText(membersOnly)).toHaveCount(0);
  await page.goto(`${SITE}/sign-out/`);
  await page.getByRole("button", { name: "Sign out" }).click();

  // A subscriber: the whole page, without the paywall, from the cache too, and kept from every shared cache.
  await signIn(page, "subscriber", "/handbook/");
  await expect(page.getByText(membersOnly)).toBeVisible();
  await expect(page.getByRole("heading", { name: paywall })).toHaveCount(0);
  await page.reload();
  const full = await page.request.get(`${SITE}/handbook/`);
  expect(await full.text()).toContain(membersOnly);
  expect(full.headers()["x-vinext-cache"]).toBe("HIT");
  expect(full.headers()["cache-control"]).toContain("private");
  // Even a subscriber can't open the members' version's own address.
  expect((await page.request.get(`${SITE}/members/pages/handbook/`)).status()).toBe(404);

  // Signed out again: the teaser, whatever the cookie that said they subscribe still says.
  await page.goto(`${SITE}/sign-out/`);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto(`${SITE}/handbook/`);
  await expect(page.getByRole("heading", { name: paywall })).toBeVisible();
  await expect(page.getByText(membersOnly)).toHaveCount(0);
});

test("limits how often one address can try to sign in, counting in the Worker's database", async ({ request }) => {
  // An address of its own, which Cloudflare gives the Worker as cf-connecting-ip, so the other tests' sign-ins
  // aren't counted with these.
  const attempt = async () =>
    (
      await request.post(`${SITE}/api/auth/sign-in/email/`, {
        headers: { origin: SITE, "cf-connecting-ip": "198.51.100.7" },
        data: { email: COMPANY_PEOPLE.editor.email, password: "a guess" },
      })
    ).status();
  const answers: number[] = [];
  for (let tried = 0; tried < 11; tried++) answers.push(await attempt());
  expect(answers.slice(0, 10)).toEqual(Array(10).fill(401));
  expect(answers[10]).toBe(429);
});

test("signs out only when the site's own pages ask", async ({ request }) => {
  const elsewhere = await request.post(`${SITE}/sign-out/`, { headers: { "sec-fetch-site": "cross-site" } });
  expect(elsewhere.status()).toBe(403);
  const typedIn = await request.get(`${SITE}/sign-out/`, { headers: { "sec-fetch-site": "none" } });
  expect(await typedIn.text()).toContain("Sign out?");
});

test("publishes to the content repository through the Worker, naming the editor as the author", async ({ page }) => {
  // The page as visitors see it before, which Workers Cache keeps.
  expect(await (await page.request.get(`${SITE}/about/`)).text()).not.toContain("About our company");
  await signIn(page, "editor");
  await expect(page.locator(".gfa-account")).toContainText(COMPANY_PEOPLE.editor.name);
  await page.getByRole("link", { name: "About us", exact: true }).click();
  const heading = editor(page).locator(".gf-canvas").first().getByRole("heading", { name: "About us" });
  await heading.click();
  await editor(page).locator('input[name="text"]:visible').fill("About our company");
  await page.locator(".gfa-editor-header").getByText("Publish", { exact: true }).click();
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();

  const [commit] = await github<Array<{ commit: { author: { name: string } } }>>(
    `/repos/${COMPANY.repo}/commits?path=content/pages/about.json`,
  );
  expect(commit?.commit.author.name).toBe(COMPANY_PEOPLE.editor.name);
  const about = await github<{ content: string }>(`/repos/${COMPANY.repo}/contents/content/pages/about.json`);
  expect(Buffer.from(about.content, "base64").toString("utf8")).toContain("About our company");
  // The token the Worker publishes with never reaches the browser.
  expect(await page.content()).not.toContain(COMPANY.token);
  // Visitors see it without the site being built again: the publish asked for its pages to render again.
  expect(await (await page.request.get(`${SITE}/about/`)).text()).toContain("About our company");
});

test("leaves Site Settings to the site's admins, whatever an editor's browser sends", async ({ page }) => {
  await signIn(page, "editor");
  await expect(page.getByRole("link", { name: "About us", exact: true })).toBeVisible();
  await expect(page.locator(".gfa-nav").getByRole("link", { name: "Settings" })).toHaveCount(0);
  const status = await page.evaluate(async () => {
    const { revision } = await (
      await fetch("/api/goodfellow/revision/", { headers: { "x-goodfellow-request": "1" } })
    ).json();
    const response = await fetch("/api/goodfellow/write/", {
      method: "POST",
      headers: { "x-goodfellow-request": "1", "content-type": "application/json" },
      body: JSON.stringify({
        changes: [{ path: "content/site.json", content: "{}" }],
        message: "Retitle",
        expectedRevision: revision,
      }),
    });
    return response.status;
  });
  expect(status).toBe(403);

  await page.goto(`${SITE}/sign-out/`);
  await signIn(page, "admin");
  await page.locator(".gfa-nav").getByRole("link", { name: "Settings" }).click();
  await page.getByLabel("Site name").fill("Northwind");
  await page.getByRole("button", { name: "Publish" }).click();
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();
  const [commit] = await github<Array<{ commit: { author: { name: string } } }>>(
    `/repos/${COMPANY.repo}/commits?path=content/site.json`,
  );
  expect(commit?.commit.author.name).toBe(COMPANY_PEOPLE.admin.name);
});

test("tells the admin panel where to sign in, and refuses requests from other sites", async ({ request }) => {
  const session = await request.get(`${SITE}/api/goodfellow/session/`, {
    headers: { "x-goodfellow-request": "1", "sec-fetch-site": "same-origin" },
  });
  expect(await session.json()).toMatchObject({ signedIn: false, signIn: "/sign-in/?next=/admin/" });
  const crossSite = await request.get(`${SITE}/api/goodfellow/revision/`, {
    headers: { "x-goodfellow-request": "1", "sec-fetch-site": "cross-site" },
  });
  expect(crossSite.status()).toBe(403);
});

/** The link to `path` in the newest message the fake Resend was sent for `to` with one, waiting for it to arrive. */
async function emailedLink(to: string, path: string): Promise<string> {
  let found: string | undefined;
  await expect(async () => {
    const sent = (await (await fetch(`http://127.0.0.1:${COMPANY.resend}/__sent`)).json()) as Array<{
      to: string[];
      text: string;
    }>;
    found = sent
      .filter((email) => email.to.includes(to))
      .map((email) => email.text.match(/https?:\/\/\S+/)?.[0])
      .filter((link) => link !== undefined && new URL(link).pathname === path)
      .at(-1);
    expect(found).toBeDefined();
  }).toPass();
  return found ?? "";
}

test("lets readers sign up, and admins give them a subscription by hand and take it away", async ({ page }) => {
  // The database lasts the whole run, so each run signs someone new up.
  const email = `rita-${Date.now()}@example.org`;
  const password = "rita's long password";
  const membersOnly = "Replace this with what only subscribers read.";
  const paywall = "The rest is for subscribers";
  signIns += 1;
  await page.setExtraHTTPHeaders({ "cf-connecting-ip": `198.51.100.${signIns % 250}` });

  // From the paywall, to signing up, keeping the page to come back to.
  await page.goto(`${SITE}/handbook/`);
  await page.getByRole("link", { name: "Already subscribed? Sign in" }).click();
  await page.getByRole("link", { name: "Sign up" }).click();
  await expect(page).toHaveURL(`${SITE}/sign-up/?next=%2Fhandbook`);
  await page.getByLabel("Your name").fill("Rita Reader");
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Sign up" }).click();
  // The confirmation takes the keyboard's focus from the form it replaces, so screen readers read it out.
  await expect(page.locator(":focus")).toContainText(`We've sent a link to ${email}`);

  const readerSignIn = async () => {
    await page.goto(`${SITE}/sign-in/?next=${encodeURIComponent("/handbook/")}`);
    await page.getByLabel("Email address").fill(email);
    await page.getByLabel("Password").fill(password);
    await page.getByRole("button", { name: "Sign in" }).click();
  };
  // Nobody can sign in with the address until a password is chosen from the link sent to it.
  await readerSignIn();
  await expect(page.getByRole("alert")).toContainText("don't match an account here");

  // The link chooses the password, then signing in goes back to the page, which is still the teaser.
  const choosing = await emailedLink(email, "/accept-invite/");
  expect(new URL(choosing).origin).toBe(SITE);
  await page.goto(choosing);
  await expect(page.getByRole("heading", { name: "Choose your password" })).toBeVisible();
  await page.getByLabel("New password").fill(password);
  await page.getByLabel("The same password again").fill(password);
  await page.getByRole("button", { name: "Set my password" }).click();
  await expect(page.locator(":focus")).toContainText("Your password is set.");
  await page.getByRole("link", { name: "Sign in" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill(password);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page).toHaveURL(`${SITE}/handbook/`);
  await expect(page.getByRole("heading", { name: paywall })).toBeVisible();
  await expect(page.getByText(membersOnly)).toHaveCount(0);
  // A reader can't edit, or see who can.
  expect((await page.request.get(`${SITE}/api/editors/`)).status()).toBe(403);
  await page.goto(`${SITE}/sign-out/`);
  await page.getByRole("button", { name: "Sign out" }).click();

  // An admin gives them a subscription; the editors page never lists them.
  await signIn(page, "admin", "/admin/editors/");
  await expect(page.getByRole("cell", { name: COMPANY_PEOPLE.editor.email })).toBeVisible();
  await expect(page.getByRole("cell", { name: email })).toHaveCount(0);
  await page.goto(`${SITE}/admin/subscribers/`);
  await expect(page.getByRole("row", { name: new RegExp(email) })).toContainText("None");
  await page.getByLabel("Their account's email address").fill(email);
  await page.getByRole("button", { name: "Give the subscription" }).click();
  await expect(page.getByRole("status")).toHaveText(`${email} subscribes now.`);
  await expect(page.getByRole("row", { name: new RegExp(email) })).toContainText("Given, with no end");
  await page.goto(`${SITE}/sign-out/`);
  await page.getByRole("button", { name: "Sign out" }).click();

  // Now the whole page.
  await readerSignIn();
  await expect(page).toHaveURL(`${SITE}/handbook/`);
  await expect(page.getByText(membersOnly)).toBeVisible();
  await page.goto(`${SITE}/sign-out/`);
  await page.getByRole("button", { name: "Sign out" }).click();

  // Taken away, it's the teaser again, from their next sign-in.
  await signIn(page, "admin", "/admin/subscribers/");
  await page
    .getByRole("row", { name: new RegExp(email) })
    .getByRole("button", { name: "Take away the subscription you gave" })
    .click();
  await expect(page.getByRole("status")).toContainText("has been taken away");
  await page.goto(`${SITE}/sign-out/`);
  await page.getByRole("button", { name: "Sign out" }).click();
  await readerSignIn();
  await expect(page).toHaveURL(`${SITE}/handbook/`);
  await expect(page.getByRole("heading", { name: paywall })).toBeVisible();
});

test("sells subscriptions through Stripe Checkout, and ends them when Stripe says they've ended", async ({ page }) => {
  const membersOnly = "Replace this with what only subscribers read.";
  const paywall = "The rest is for subscribers";
  const STRIPE = `http://127.0.0.1:${COMPANY.stripe}`;
  const signOut = async () => {
    await page.goto(`${SITE}/sign-out/`);
    await page.getByRole("button", { name: "Sign out" }).click();
  };

  // Someone not signed in is asked to first, and comes back to the Subscribe page.
  await page.goto(`${SITE}/handbook/`);
  await page.getByRole("main").getByRole("link", { name: "Subscribe", exact: true }).click();
  await expect(page).toHaveURL(`${SITE}/subscribe/`);
  await page.getByRole("button", { name: "Subscribe for a month at a time" }).click();
  await expect(page).toHaveURL(new RegExp(`^${SITE}/sign-in/\\?next=`));
  await signIn(page, "buyer", "/subscribe/");
  await page.getByRole("button", { name: "Subscribe for a month at a time" }).click();

  // At Stripe, paying sends the site Stripe's events and comes back to the page, which is now the whole handbook's
  // subscribers can read.
  await expect(page).toHaveURL(new RegExp(`^${STRIPE}/checkout/cs_`));
  await page.getByRole("button", { name: "Pay" }).click();
  await expect(page).toHaveURL(`${SITE}/subscribe/`);
  await page.goto(`${SITE}/handbook/`);
  await expect(page.getByText(membersOnly)).toBeVisible();

  // The account page goes to Stripe's customer portal for it.
  await page.goto(`${SITE}/account/`);
  await page.getByRole("button", { name: "Manage your subscription" }).click();
  await expect(page).toHaveURL(new RegExp(`^${STRIPE}/portal/cus_`));
  await expect(page.getByRole("heading", { name: "Your subscription" })).toBeVisible();

  // The admins' Subscribers page lists it, as paid for, which they can't take away.
  await signOut();
  await signIn(page, "admin", "/admin/subscribers/");
  const row = page.getByRole("row", { name: new RegExp(COMPANY_PEOPLE.buyer.email) });
  await expect(row).toContainText("Paid, until");
  await expect(row.getByRole("button", { name: "Take away the subscription you gave" })).toHaveCount(0);
  await signOut();

  // Cancelled in Stripe, it's the teaser again, from their next sign-in.
  const subscriptions = (await (await fetch(`${STRIPE}/__subscriptions`)).json()) as Array<{
    id: string;
    status: string;
    metadata: { userId?: string };
  }>;
  const bought = subscriptions.filter((one) => one.metadata.userId === "buyer" && one.status === "active");
  expect(bought).toHaveLength(1);
  const cancelled = await fetch(`${STRIPE}/__cancel?subscription=${bought[0]?.id}`, { method: "POST" });
  expect(cancelled.status).toBe(204);
  await signIn(page, "buyer", "/handbook/");
  await expect(page.getByRole("heading", { name: paywall })).toBeVisible();
  await expect(page.getByText(membersOnly)).toHaveCount(0);
});

test("lets admins invite editors, who choose a password, and lets anyone choose a new one", async ({ page }) => {
  // The database lasts the whole run, so each run invites someone new.
  const email = `ivy-${Date.now()}@example.org`;
  await signIn(page, "admin", "/admin/editors/");
  await expect(page.getByRole("cell", { name: COMPANY_PEOPLE.editor.email })).toBeVisible();
  await page.getByLabel("Name", { exact: true }).fill("Ivy Invited");
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("They can").selectOption("admin");
  await page.getByRole("button", { name: "Send the invitation" }).click();
  await expect(page.getByRole("status")).toHaveText(new RegExp(`We've emailed ${email}`));
  await expect(page.getByRole("cell", { name: "Ivy Invited (invited)" })).toBeVisible();

  const invitation = await emailedLink(email, "/accept-invite/");
  expect(invitation).toMatch(new RegExp(`^${SITE}/accept-invite/\\?token=`));
  await page.goto(`${SITE}/sign-out/`);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto(invitation);
  await page.getByLabel("New password").fill("ivy's first password");
  await page.getByLabel("The same password again").fill("ivy's first password");
  await page.getByRole("button", { name: "Set my password" }).click();
  await expect(page.locator(":focus")).toContainText("Your password is set.");
  // The link works once.
  await page.goto(invitation);
  await page.getByLabel("New password").fill("another long password");
  await page.getByLabel("The same password again").fill("another long password");
  await page.getByRole("button", { name: "Set my password" }).click();
  await expect(page.getByRole("alert")).toContainText("already been used or has run out");

  // Forgot it already.
  await page.goto(`${SITE}/sign-in/`);
  await page.getByRole("link", { name: "Forgot your password?" }).click();
  await page.getByLabel("Email address").fill(email);
  await page.getByRole("button", { name: "Send me a link" }).click();
  await expect(page.locator(":focus")).toContainText("If that address has an account here");
  const reset = await emailedLink(email, "/reset-password/");
  expect(reset).toMatch(new RegExp(`^${SITE}/reset-password/\\?token=`));
  await page.goto(reset);
  await page.getByLabel("New password").fill("ivy's second password");
  await page.getByLabel("The same password again").fill("ivy's second password");
  await page.getByRole("button", { name: "Change my password" }).click();
  await expect(page.locator(":focus")).toContainText("Your password is changed");

  await page.goto(`${SITE}/sign-in/?next=%2Fadmin%2Feditors%2F`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("ivy's second password");
  await page.getByRole("button", { name: "Sign in" }).click();
  // An admin with only a password can't manage editors until she turns on two-factor sign-in.
  await expect(page.getByRole("alert")).toHaveText(/Turn on two-factor sign-in on your account page first/);
  await page.getByRole("link", { name: "Your account" }).click();
  await page.getByLabel("Your password").fill("ivy's second password");
  await page.getByRole("button", { name: "Turn on two-factor sign-in" }).click();
  await expect(page.getByRole("img", { name: "The code for your authenticator app" })).toBeVisible();
  const key = fromBase32((await page.locator("li code").first().textContent()) ?? "");
  await page.getByLabel("The code your app shows now").fill("000000");
  await page.getByRole("button", { name: "Turn it on" }).click();
  await expect(page.getByRole("alert")).toContainText("That code didn't work");
  await page.getByLabel("The code your app shows now").fill(totp(key));
  await page.getByRole("button", { name: "Turn it on" }).click();
  await expect(page.getByRole("status")).toHaveText(/Two-factor sign-in is on/);
  await page.goto(`${SITE}/admin/editors/`);
  await expect(page.getByRole("cell", { name: email })).toBeVisible();

  // Signing in now asks for a code after the password.
  await page.goto(`${SITE}/sign-out/`);
  await page.getByRole("button", { name: "Sign out" }).click();
  await page.goto(`${SITE}/sign-in/?next=%2Fmembers%2F`);
  await page.getByLabel("Email address").fill(email);
  await page.getByLabel("Password").fill("ivy's second password");
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.getByLabel("Code from your authenticator app").fill(totp(key));
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByText("Signed in as Ivy Invited.")).toBeVisible();
});

test("checks the setup code on the Worker, and makes no admin on a site that has one", async ({ page }) => {
  await page.goto(`${SITE}/setup/`);
  const fill = async (code: string) => {
    await page.getByLabel("Setup code").fill(code);
    await page.getByLabel("Your email address").fill("mallory@example.org");
    await page.getByLabel("Your name").fill("Mallory");
    await page.getByLabel("New password").fill(COMPANY_PASSWORD);
    await page.getByLabel("The same password again").fill(COMPANY_PASSWORD);
    await page.getByRole("button", { name: "Make me the admin" }).click();
  };
  await fill("WRON-GCOD-EXXX-XXXX-XXXX-XXXX");
  await expect(page.getByRole("alert")).toHaveText(/isn't this site's setup code/);
  // The right code, typed in lowercase, on a site whose admins the test database already has.
  await fill(COMPANY.setupCode.toLowerCase());
  await expect(page.getByRole("alert")).toHaveText("This site has its first admin already. Sign in instead.");
});

test("takes the setup code from the setup page's link, out of the address at once", async ({ page }) => {
  await page.goto(`${SITE}/setup/#code=${COMPANY.setupCode}`);
  await expect(page.getByLabel("Setup code")).toHaveValue(COMPANY.setupCode);
  expect(new URL(page.url()).hash).toBe("");
  // Not in the history entry either.
  await page.reload();
  await expect(page.getByLabel("Setup code")).toHaveValue("");
});

test("keeps Better Auth's admin routes from the browser", async ({ page }) => {
  await signIn(page, "admin");
  const statuses = await page.evaluate(async () =>
    Promise.all(
      ["/api/auth/admin/list-users", "/api/auth//admin/list-users"].map(
        async (path) => (await fetch(path, { credentials: "include" })).status,
      ),
    ),
  );
  expect(statuses).toEqual([404, 404]);
});

test("keeps the editors and subscribers pages to the site's admins", async ({ page }) => {
  await signIn(page, "editor");
  const answers = await page.evaluate(async () => {
    const list = await fetch("/api/editors/");
    const invite = await fetch("/api/editors/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "mallory@example.org", name: "Mallory", role: "admin" }),
    });
    const readers = await fetch("/api/subscribers/");
    const give = await fetch("/api/subscribers/", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ email: "mallory@example.org" }),
    });
    return [list.status, invite.status, readers.status, give.status];
  });
  expect(answers).toEqual([403, 403, 403, 403]);
});
