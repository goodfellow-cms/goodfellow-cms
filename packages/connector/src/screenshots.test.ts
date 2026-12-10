import { beforeEach, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({ at: "", running: "", handed: [] as unknown[] }));

vi.mock("@cloudflare/puppeteer", () => ({
  default: {
    launch: async () => ({
      close: async () => {},
      newPage: async () => ({
        setViewport: async () => {},
        emulateMediaFeatures: async () => {},
        goto: async () => {},
        setContent: async () => {},
        url: () => browser.at,
        waitForFunction: async () => {},
        waitForNetworkIdle: async () => {},
        // Runs the function as the page would, where the page is by then (`running`).
        evaluate: async (run: (...args: unknown[]) => unknown, ...args: unknown[]) => {
          const page = globalThis as unknown as Record<string, unknown>;
          page.location = { origin: new URL(browser.running || browser.at).origin };
          page.window = {
            goodfellowPreview: async (request: unknown) => {
              browser.handed.push(request);
              return { ok: true };
            },
          };
          try {
            return await run(...args);
          } finally {
            delete page.location;
            delete page.window;
          }
        },
        screenshot: async () => new Uint8Array([0x89, 0x50, 0x4e, 0x47]),
      }),
    }),
  },
}));

const { browserScreenshots } = await import("./screenshots.js");

describe("browserScreenshots", () => {
  beforeEach(() => {
    browser.handed = [];
    browser.running = "";
  });
  const take = () =>
    browserScreenshots({} as never).take({
      url: "https://parish.example/admin/#/preview",
      width: 390,
      preview: { files: { "content/pages/secret.json": "{}" }, path: "/" },
    });

  it("hands a draft to the site's own preview page", async () => {
    browser.at = "https://parish.example/admin/#/preview";
    await take();
    expect(browser.handed).toHaveLength(1);
  });

  it("never hands a draft to a page the preview page sent the browser on to", async () => {
    browser.at = "https://elsewhere.example/admin/";
    await expect(take()).rejects.toThrow(/another site/);
    expect(browser.handed).toEqual([]);
  });

  it("never hands a draft to a page that went to another site after it was checked", async () => {
    browser.at = "https://parish.example/admin/#/preview";
    browser.running = "https://elsewhere.example/";
    await expect(take()).rejects.toThrow(/another site/);
    expect(browser.handed).toEqual([]);
  });
});
