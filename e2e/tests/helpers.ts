import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { test as base, expect, type FrameLocator, type Locator, type Page } from "@playwright/test";
import { resetContent, site } from "../scripts/site.mjs";

/**
 * Waits for a dev server to load the site's code again after it changed on disk. Until its
 * watcher has seen every change, it can mix old modules with new ones. `next dev` also
 * recompiles every page that imports the code, which can take a minute on a slow computer.
 * Leaves the page on the last of `urls`.
 */
export async function waitForCode(page: Page, urls = ["/"], timeout = 30_000): Promise<void> {
  await page.waitForTimeout(1_000);
  for (const url of urls) {
    await expect(async () => {
      // In the browser, since `next dev` compiles a page's scripts when they're first loaded.
      expect((await page.goto(url, { timeout }))?.status()).toBe(200);
      // The watcher reports changes in bursts, each reloading open pages, which would cut off
      // the test's next navigation. Done once a page stays loaded for a while.
      await page.evaluate(() => Object.assign(window, { codeSettled: true }));
      await page.waitForTimeout(2_000);
      expect(await page.evaluate(() => "codeSettled" in window).catch(() => false)).toBe(true);
    }).toPass({ timeout });
  }
}

/** Every test starts from the starter template's content, including tests that only send requests. */
export const test = base.extend({
  page: async ({ page }, use) => {
    if (resetContent()) await waitForCode(page);
    await use(page);
  },
  request: async ({ request }, use) => {
    resetContent();
    await use(request);
  },
});

export { expect };

export function readSiteFile(path: string): string {
  return readFileSync(join(site as string, path), "utf8");
}

export function writeSiteFile(path: string, content: string): void {
  mkdirSync(dirname(join(site as string, path)), { recursive: true });
  writeFileSync(join(site as string, path), content);
}

export function readJson(path: string): Record<string, unknown> {
  return JSON.parse(readSiteFile(path));
}

/**
 * Text as it's shown in `scope`. Each admin page and editor frame has one live region that says status messages to
 * screen readers and holds the last one's words, so a status message's words are on the page twice; this leaves out
 * the live region's copy.
 */
export function shown(scope: Page | FrameLocator | Locator, text: string | RegExp, options?: { exact?: boolean }) {
  return scope.getByText(text, options).locator("xpath=self::*[not(@data-gfa-live-region)]");
}

/** The admin panel's status messages in `scope` that can be seen, such as "Published.". */
export function statusMessages(scope: Page | FrameLocator | Locator) {
  return scope.locator("[data-gfa-status]:visible");
}

/** The editor: Puck, the site's config, and its blocks, in the frame sandboxed away from the admin panel's page. */
export function editor(page: Page) {
  return page.frameLocator("iframe.gfa-editor-frame");
}

/** The editor's canvas: the page being edited, which Puck draws in the editor's frame. */
export function canvas(page: Page) {
  return editor(page).locator(".gf-canvas").first();
}

/**
 * Checks the editor's frame is sandboxed with `allow-scripts` alone, by what
 * a block's code could try from inside it: none of it reaches the admin
 * panel's page, storage, the network (the development servers' local backend
 * included) or WebRTC. The admin panel's own policy keeps its frames on the
 * editor's pages, so none can be shown from another address there.
 */
export async function expectSandboxed(page: Page) {
  await expect(page.locator("iframe.gfa-editor-frame")).toHaveAttribute("sandbox", "allow-scripts");
  const tried = await canvas(page).evaluate(async () => {
    const attempt = async (run: () => unknown) => {
      try {
        await run();
        return "allowed";
      } catch {
        return "refused";
      }
    };
    return {
      parent: await attempt(() => window.parent.document.title),
      storage: await attempt(() => window.localStorage.length),
      cookie: await attempt(() => document.cookie),
      fetch: await attempt(() => fetch("/admin/")),
      localBackend: await attempt(() =>
        fetch("/__goodfellow/api/version", { headers: { "x-goodfellow-request": "1" } }),
      ),
      webrtc: typeof (window as { RTCPeerConnection?: unknown }).RTCPeerConnection,
    };
  });
  expect(tried).toEqual({
    parent: "refused",
    storage: "refused",
    cookie: "refused",
    fetch: "refused",
    localBackend: "refused",
    webrtc: "undefined",
  });
  const refused = await page.evaluate(
    () =>
      new Promise<string>((resolve) => {
        document.addEventListener("securitypolicyviolation", (event) => resolve(event.effectiveDirective), {
          once: true,
        });
        const frame = document.createElement("iframe");
        frame.hidden = true;
        frame.src = "https://elsewhere.invalid/";
        document.body.append(frame);
      }),
  );
  expect(refused).toBe("frame-src");
}

/**
 * Opens the editor for a page and waits for its canvas to show it. The frame
 * starts Puck and the site's code in a page of its own, which a development
 * server still starting other sites can take longer than the usual wait to serve.
 */
export async function openPageEditor(page: Page, path: string, heading: string) {
  await page.goto(`/admin#/pages/edit?path=${encodeURIComponent(path)}`);
  await expect(canvas(page).getByRole("heading", { name: heading })).toBeVisible({ timeout: 20_000 });
}

/** A field in Puck's right-hand panel. Puck renders hidden copies of fields, so only visible ones count. */
export function field(page: Page, name: string) {
  return editor(page).locator(`input[name="${name}"]:visible, textarea[name="${name}"]:visible`).first();
}

export async function publishInEditor(page: Page) {
  await page.locator(".gfa-editor").getByText("Publish", { exact: true }).click();
}

/**
 * The files Tailwind scans for class names in a copy of a site, as `@tailwindcss/postcss` finds them from its CSS file,
 * read with the copy's own Tailwind. A copy that scanned its packages took `next dev` past the memory CI's runners have.
 */
export async function tailwindScans(siteDir: string, css: string): Promise<string[]> {
  const fromPlugin = createRequire(createRequire(join(siteDir, "package.json")).resolve("@tailwindcss/postcss"));
  const { compile } = fromPlugin("@tailwindcss/node");
  const { Scanner } = fromPlugin("@tailwindcss/oxide");
  const file = join(siteDir, css);
  const compiler = await compile(readFileSync(file, "utf8"), { base: dirname(file), onDependency: () => {} });
  const root =
    compiler.root === "none"
      ? []
      : compiler.root === null
        ? [{ base: siteDir, pattern: "**/*", negated: false }]
        : [{ ...compiler.root, negated: false }];
  const scanner = new Scanner({ sources: [...root, ...compiler.sources] });
  scanner.scan();
  return scanner.files;
}
