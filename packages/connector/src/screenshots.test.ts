import { beforeEach, describe, expect, it, vi } from "vitest";

const browser = vi.hoisted(() => ({ at: "", handed: [] as unknown[] }));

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
        evaluate: async (_: unknown, request: unknown) => {
          browser.handed.push(request);
          return { ok: true };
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
});
