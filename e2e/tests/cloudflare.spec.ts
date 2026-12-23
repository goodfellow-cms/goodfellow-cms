import { cloudflareSetupFiles, cloudflareWorkersSetupFiles, withWrangler } from "@goodfellow-cms/core";
import { fakeGitHub } from "@goodfellow-cms/github/testing";
import { fakeGitLab } from "@goodfellow-cms/gitlab/testing";
import { expect, type Page, test } from "@playwright/test";
import { files, GITHUB_SITE, GITLAB_SITE, routeToFake } from "./backends.js";
import { editor, shown } from "./helpers.js";

/** The starter as a site Cloudflare Pages, or Workers, builds: its setup files in place of the other hosts', and a video. */
function cloudflareFiles(git: "github" | "gitlab", workers = false): Record<string, string> {
  const all = files();
  for (const path of [
    ".github/workflows/deploy.yml",
    ".github/workflows/scheduled.yml",
    ".github/workflows/packages.yml",
    ".gitlab-ci.yml",
    "vercel.ts",
  ]) {
    delete all[path];
  }
  return {
    ...all,
    ...Object.fromEntries(
      workers
        ? cloudflareWorkersSetupFiles({ git, next: false, name: "site" })
        : cloudflareSetupFiles({ git, next: false }),
    ),
    ...(workers ? { "package.json": withWrangler(all["package.json"] ?? "{}") } : {}),
    "public/media/welcome.mp4": "video",
  };
}

async function publishAbout(page: Page) {
  await page.getByRole("link", { name: "About us", exact: true }).click();
  await editor(page).locator(".gf-canvas").first().getByRole("heading", { name: "About us" }).click();
  await editor(page).locator('input[name="text"]:visible').fill("About our parish");
  await page.locator(".gfa-editor-header").getByText("Publish", { exact: true }).click();
  await expect(shown(page, "Published.", { exact: true })).toBeVisible();
}

/** What every Cloudflare site's admin panel shows: its way of connecting a domain, and the note on videos. */
async function expectCloudflareScreens(page: Page, site: string, workers = false) {
  await page.goto(`${site}/admin/#/settings/domain`);
  const [shownWorker, hidden] = workers
    ? ["On Cloudflare Workers: the domain has to use Cloudflare's nameservers", "On Cloudflare Pages"]
    : ["On Cloudflare Pages: open the site's project", "On Cloudflare Workers"];
  await expect(page.getByText(shownWorker)).toBeVisible();
  await expect(page.getByText(hidden)).toHaveCount(0);
  await expect(page.getByText("On Vercel")).toHaveCount(0);

  await page.goto(`${site}/admin/#/media`);
  const note = page.getByRole("note").filter({ hasText: "published with Cloudflare, whose terms" });
  await expect(note).toBeVisible();
  await expect(note.getByRole("link", { name: "Cloudflare's terms" })).toHaveAttribute(
    "href",
    "https://www.cloudflare.com/service-specific-terms-application-services/",
  );
}

test("follows Cloudflare Pages' build of a site kept on GitHub, and explains its domain and videos", async ({
  page,
}) => {
  const fake = fakeGitHub({
    repo: "parish/site",
    files: cloudflareFiles("github"),
    tokens: { "good-token": { login: "maria", name: "Maria" } },
    cloudflare: { afterChecks: 1 },
  });
  await routeToFake(page, "https://api.github.com", fake.handle);
  await page.goto(`${GITHUB_SITE}/admin/`);
  await page.getByLabel("Access token").fill("good-token");
  await page.getByRole("button", { name: "Sign in" }).click();

  await publishAbout(page);
  await expect(page.locator(".gfa-deploy")).toHaveText("Updating the live site…");
  await expect(page.locator(".gfa-deploy")).toHaveText("The live site is up to date", { timeout: 15_000 });
  await expectCloudflareScreens(page, GITHUB_SITE);
});

test("follows Cloudflare Pages' build of a site kept on GitLab, and explains its domain and videos", async ({
  page,
}) => {
  const fake = fakeGitLab({
    project: "parish/site",
    files: cloudflareFiles("gitlab"),
    tokens: { "glpat-test": { username: "maria" } },
    deployAfterChecks: 1,
    deployJob: "Cloudflare Pages",
    external: true,
  });
  await routeToFake(page, "https://gitlab.com/api", fake.handle);
  await page.goto(`${GITLAB_SITE}/admin/`);
  await page.getByText("Or sign in with an access token").click();
  await page.getByLabel("Access token").fill("glpat-test");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await publishAbout(page);
  await expect(page.locator(".gfa-deploy")).toHaveText("The live site is up to date", { timeout: 15_000 });
  await expectCloudflareScreens(page, GITLAB_SITE);
});

test("follows a Cloudflare Worker's build of a site kept on GitHub, and explains Workers' domains", async ({
  page,
}) => {
  const fake = fakeGitHub({
    repo: "parish/site",
    files: cloudflareFiles("github", true),
    tokens: { "good-token": { login: "maria", name: "Maria" } },
    cloudflare: { afterChecks: 1, workers: "site" },
  });
  await routeToFake(page, "https://api.github.com", fake.handle);
  await page.goto(`${GITHUB_SITE}/admin/`);
  await page.getByLabel("Access token").fill("good-token");
  await page.getByRole("button", { name: "Sign in" }).click();

  await publishAbout(page);
  // Workers Builds reports nothing until the build is done, so the admin panel goes by the commit before it.
  await expect(page.locator(".gfa-deploy")).toHaveText("Updating the live site…");
  await expect(page.locator(".gfa-deploy")).toHaveText("The live site is up to date", { timeout: 15_000 });
  await expectCloudflareScreens(page, GITHUB_SITE, true);
});

test("follows a Cloudflare Worker's build of a site kept on GitLab, and explains Workers' domains", async ({
  page,
}) => {
  const fake = fakeGitLab({
    project: "parish/site",
    files: cloudflareFiles("gitlab", true),
    tokens: { "glpat-test": { username: "maria" } },
    deployAfterChecks: 1,
    deployJob: "Workers Builds: site",
    external: true,
  });
  await routeToFake(page, "https://gitlab.com/api", fake.handle);
  await page.goto(`${GITLAB_SITE}/admin/`);
  await page.getByText("Or sign in with an access token").click();
  await page.getByLabel("Access token").fill("glpat-test");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();

  await publishAbout(page);
  await expect(page.locator(".gfa-deploy")).toHaveText("The live site is up to date", { timeout: 15_000 });
  await expectCloudflareScreens(page, GITLAB_SITE, true);
});
