/**
 * Screenshots with Cloudflare's Browser Rendering, whose free plan gives a
 * few minutes of browser time a day. Without its binding, the connector
 * offers no screenshot tool.
 */
import puppeteer, { type BrowserWorker } from "@cloudflare/puppeteer";
import { imagePage, type Screenshotter, ToolError } from "@goodfellow-cms/mcp";

interface PreviewWindow {
  goodfellowPreview?: (request: unknown) => Promise<{ ok: boolean; problem?: string }>;
}

const TIMEOUT = 30_000;

export function browserScreenshots(binding: BrowserWorker): Screenshotter {
  return {
    async take({ url, width, preview, image, dark }) {
      let browser: Awaited<ReturnType<typeof puppeteer.launch>>;
      try {
        browser = await puppeteer.launch(binding);
      } catch {
        throw new ToolError(
          "Screenshots aren't available just now: the connector may have used its browser time for today. Try again later.",
        );
      }
      try {
        const page = await browser.newPage();
        await page.setViewport({ width, height: 900 });
        await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }]);
        if (image) await page.setContent(imagePage(url), { waitUntil: "networkidle0", timeout: TIMEOUT });
        else await page.goto(url, { waitUntil: "networkidle0", timeout: TIMEOUT });
        if (preview) {
          await page.waitForFunction(() => typeof (window as PreviewWindow).goodfellowPreview === "function", {
            timeout: TIMEOUT,
          });
          // A draft's files go only to the site's own preview page, never to a page it was sent on to.
          if (new URL(page.url()).origin !== new URL(url).origin) {
            throw new ToolError(
              "The draft couldn't be shown: the site's preview page sent the browser to another site.",
            );
          }
          // Checked again where the files are handed over, since the page may have gone elsewhere since.
          const result = await page.evaluate(
            (request, origin) =>
              location.origin === origin
                ? (window as PreviewWindow).goodfellowPreview?.(request)
                : { ok: false, problem: "the site's preview page sent the browser to another site." },
            preview,
            new URL(url).origin,
          );
          if (!result?.ok) {
            throw new ToolError(
              `The draft couldn't be shown: ${result?.problem ?? "the site's preview page didn't answer"}`,
            );
          }
          // Its images and fonts.
          await page.waitForNetworkIdle({ timeout: TIMEOUT });
        }
        return new Uint8Array(await page.screenshot({ fullPage: true, type: "png" }));
      } finally {
        await browser.close();
      }
    },
  };
}
