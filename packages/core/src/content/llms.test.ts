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

  it("percent-encodes Markdown destination delimiters in standalone and collection links", () => {
    const pages: Page[] = [
      page("/about", { title: "About" }),
      page("/news/fair", { title: "Autumn Fair" }, { entry: { collection: "news", slug: "fair" } }),
    ];
    const txt = llmsTxt(site({}, { url: "https://example.org/a)b" }), pages);
    expect(txt).toContain("- [About](https://example.org/a%29b/about/)");
    expect(txt).toContain("- [Autumn Fair](https://example.org/a%29b/news/fair/): Food and games on the lawn.");
  });

  it("resolves entry placeholders in collection template descriptions when no summary field exists", () => {
    const base = site();
    const guides = {
      id: "guides",
      file: "content/collections/guides/_collection.json",
      settings: {
        version: 1 as const,
        name: "Guides",
        entryName: "Guide",
        path: "/guides/{slug}",
        fields: [{ name: "title", label: "Title", type: "text" as const, required: true }],
        template: { root: { props: { description: "Information about {title}" } }, content: [] },
      },
      entries: [
        {
          collection: "guides",
          slug: "start",
          path: "/guides/start",
          file: "content/collections/guides/start.json",
          content: { version: 1 as const, fields: { title: "Getting Started" } },
        },
      ],
    };
    const pages: Page[] = [
      page(
        "/guides/start",
        { title: "Getting Started", description: "Information about {title}" },
        { entry: { collection: "guides", slug: "start" } },
      ),
    ];
    const txt = llmsTxt({ ...base, collections: [guides] }, pages);
    expect(txt).toContain(
      "- [Getting Started](https://parish.example/guides/start/): Information about Getting Started",
    );
  });

  it("formats entry placeholders in the entry page's language", () => {
    const base = site({}, { language: "en", languages: [{ code: "es", label: "Español" }] });
    const news = {
      id: "news",
      file: "content/collections/news/_collection.json",
      settings: {
        version: 1 as const,
        name: "News",
        entryName: "Story",
        path: "/news/{slug}",
        fields: [
          { name: "title", label: "Title", type: "text" as const, required: true },
          { name: "date", label: "Date", type: "date" as const },
        ],
        template: { root: { props: { description: "Publicado el {date}" } }, content: [] },
      },
      entries: [
        {
          collection: "news",
          slug: "feria",
          path: "/es/news/feria",
          file: "content/collections/news/feria.json",
          content: { version: 1 as const, fields: { title: "Feria de Otoño", date: "2026-05-03" } },
        },
      ],
    };
    const pages: Page[] = [
      page(
        "/es/news/feria",
        { title: "Feria de Otoño", description: "Publicado el {date}" },
        { entry: { collection: "news", slug: "feria" } },
      ),
    ];
    const txt = llmsTxt({ ...base, collections: [news] }, pages);
    expect(txt).toContain("mayo");
    expect(txt).not.toContain("May");
  });

  it("doesn't repeat the site's description in the page's language as a translated page's note", () => {
    const base = site(
      {},
      {
        language: "en",
        languages: [{ code: "es", label: "Español" }],
        translations: { es: { description: "Una comunidad parroquial acogedora." } },
      },
    );
    const news = {
      id: "news",
      file: "content/collections/news/_collection.json",
      settings: {
        version: 1 as const,
        name: "News",
        entryName: "Story",
        path: "/news/{slug}",
        fields: [{ name: "title", label: "Title", type: "text" as const, required: true }],
        template: { root: { props: {} }, content: [] },
      },
      entries: [
        {
          collection: "news",
          slug: "feria",
          path: "/es/news/feria",
          file: "content/collections/news/feria.json",
          content: { version: 1 as const, fields: { title: "Feria de Otoño" } },
        },
      ],
    };
    const pages: Page[] = [
      page("/es/contacto", { title: "Contacto" }),
      page("/es/news/feria", { title: "Feria de Otoño" }, { entry: { collection: "news", slug: "feria" } }),
    ];
    const txt = llmsTxt({ ...base, collections: [news] }, pages);
    expect(txt).toContain("- [Contacto](https://parish.example/es/contacto/)\n");
    expect(txt).toContain("- [Feria de Otoño](https://parish.example/es/news/feria/)\n");
    expect(txt).not.toContain("Una comunidad parroquial acogedora.");
  });
});
