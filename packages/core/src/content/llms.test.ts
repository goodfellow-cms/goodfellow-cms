import { describe, expect, it } from "vitest";
import { llmsTxt } from "./llms.js";
import type { Page, SiteContent } from "./load.js";
import { siteSettingsSchema } from "./schemas.js";

function site(overrides: Partial<SiteContent> = {}, settingsOverrides: Record<string, unknown> = {}): SiteContent {
  return {
    settings: siteSettingsSchema.parse({
      version: 1,
      title: "St. Joseph",
      description: "A welcoming parish community.",
      url: "https://parish.example",
      ...settingsOverrides,
    }),
    menus: {},
    header: { version: 1, data: { root: {}, content: [] } },
    footer: { version: 1, data: { root: {}, content: [] } },
    pages: [],
    collections: [
      {
        id: "news",
        file: "content/collections/news/_collection.json",
        settings: {
          version: 1,
          name: "News",
          entryName: "Story",
          path: "/news/{slug}",
          fields: [
            { name: "title", label: "Title", type: "text", required: true },
            { name: "summary", label: "Summary", type: "textarea" },
          ],
          template: { root: { props: {} }, content: [] },
        },
        entries: [
          {
            collection: "news",
            slug: "fair",
            path: "/news/fair",
            file: "content/collections/news/fair.json",
            content: { version: 1, fields: { title: "Autumn Fair", summary: "Food and games on the lawn." } },
          },
        ],
      },
      {
        id: "memos",
        file: "content/collections/memos/_collection.json",
        settings: {
          version: 1,
          name: "Staff Memos",
          entryName: "Memo",
          path: "/memos/{slug}",
          visibility: "members",
          fields: [{ name: "title", label: "Title", type: "text", required: true }],
          template: { root: { props: {} }, content: [] },
        },
        entries: [
          {
            collection: "memos",
            slug: "pay",
            path: "/memos/pay",
            file: "content/collections/memos/pay.json",
            content: { version: 1, fields: { title: "Payroll" } },
          },
        ],
      },
    ],
    customCss: "",
    ...overrides,
  };
}

const page = (path: string, props: Record<string, unknown> = {}, extra: Partial<Page> = {}): Page => ({
  path,
  file: `content/pages/${path === "/" ? "index" : path.slice(1)}.json`,
  content: { version: 1, data: { root: { props }, content: [] } },
  ...extra,
});

describe("llmsTxt", () => {
  it("lists public pages and collections, leaving out noIndex, 404, members-only, and added views", () => {
    const pages: Page[] = [
      page("/", { title: "St. Joseph" }),
      page("/about", { title: "About us", description: "Our history and mission." }),
      page("/404", { title: "Not found" }),
      page("/hidden", { title: "Hidden", noIndex: true }),
      page("/members-page", { title: "Handbook", visibility: "members" }),
      page("/news/2", { title: "News" }, { view: { block: "list", path: "/news", title: "Page 2" } }),
      page("/news/fair", { title: "Autumn Fair" }, { entry: { collection: "news", slug: "fair" } }),
      page("/memos/pay", { title: "Payroll" }, { entry: { collection: "memos", slug: "pay" } }),
    ];
    const txt = llmsTxt(site(), pages);
    expect(txt).toBe(
      [
        "# St. Joseph",
        "",
        "> A welcoming parish community.",
        "",
        "## Pages",
        "",
        "- [St. Joseph](https://parish.example/)",
        "- [About us](https://parish.example/about/): Our history and mission.",
        "",
        "## News",
        "",
        "- [Autumn Fair](https://parish.example/news/fair/): Food and games on the lawn.",
        "",
      ].join("\n"),
    );
  });

  it("returns undefined without a site address or when the whole site is noIndex", () => {
    const pages = [page("/", { title: "St. Joseph" })];
    expect(llmsTxt(site({}, { url: undefined }), pages)).toBeUndefined();
    expect(llmsTxt(site({}, { noIndex: true }), pages)).toBeUndefined();
  });

  it("escapes backslashes and square brackets in link labels", () => {
    const pages = [page("/guide", { title: "Path C:\\docs [beta]" })];
    expect(llmsTxt(site(), pages)).toContain("- [Path C:\\\\docs \\[beta\\]](https://parish.example/guide/)");
  });
});
