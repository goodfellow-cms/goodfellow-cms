import { type Page, type SiteContent, siteSettingsSchema } from "@goodfellow-cms/core";
import { createPageRenderer } from "@goodfellow-cms/react/server";
import { describe, expect, it } from "vitest";
import { DocsArticle } from "./docs-article";

const renderPage = createPageRenderer({ blocks: { DocsArticle } });

interface SiteOptions {
  noIndex?: boolean;
  templateProps?: Record<string, unknown>;
  visibility?: "members";
}

function site(url?: string, options: SiteOptions = {}): SiteContent {
  return {
    settings: siteSettingsSchema.parse({
      version: 1,
      title: "Goodfellow CMS",
      ...(url && { url }),
      ...(options.noIndex && { noIndex: true }),
      language: "en",
      logo: { src: "/media/logo.svg", alt: "Goodfellow" },
    }),
    menus: {},
    header: { version: 1, data: { root: {}, content: [] } },
    footer: { version: 1, data: { root: {}, content: [] } },
    pages: [],
    collections: [
      {
        id: "docs",
        file: "content/collections/docs/_collection.json",
        settings: {
          version: 1,
          name: "Docs",
          entryName: "Page",
          path: "/docs/{slug}",
          fields: [
            { name: "title", label: "Title", type: "text", required: true },
            { name: "description", label: "Description", type: "textarea" },
          ],
          ...(options.visibility && { visibility: options.visibility }),
          template: { root: { props: options.templateProps ?? {} }, content: [] },
        },
        entries: [
          {
            collection: "docs",
            slug: "quickstart",
            path: "/docs/quickstart",
            file: "content/collections/docs/quickstart.md",
            content: {
              version: 1,
              fields: {
                title: "Quickstart",
                description: "Get a site running in a minute.",
              },
            },
          },
        ],
      },
    ],
    customCss: "",
  };
}

describe("DocsArticle", () => {
  it("writes TechArticle structured data for a documentation entry", async () => {
    const page: Page = {
      path: "/docs/quickstart",
      file: "content/collections/docs/quickstart.md",
      entry: { collection: "docs", slug: "quickstart" },
      content: {
        version: 1,
        data: {
          root: { props: { title: "Quickstart" } },
          content: [{ type: "DocsArticle", props: { id: "DocsArticle-1" } }],
        },
      },
    };
    const html = await renderPage(site("https://goodfellowcms.com"), page);
    const match = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/s);
    expect(match).toBeTruthy();
    expect(JSON.parse(match?.[1] ?? "")).toMatchObject({
      "@context": "https://schema.org",
      "@type": "TechArticle",
      headline: "Quickstart",
      description: "Get a site running in a minute.",
      url: "https://goodfellowcms.com/docs/quickstart/",
      mainEntityOfPage: "https://goodfellowcms.com/docs/quickstart/",
      inLanguage: "en",
      about: {
        "@type": "SoftwareApplication",
        name: "Goodfellow CMS",
        alternateName: "Goodfellow",
      },
      publisher: {
        "@type": "Organization",
        name: "Goodfellow CMS",
        logo: "https://goodfellowcms.com/media/logo.svg",
      },
    });
  });

  it("renders nothing when the site has no address or no entry", async () => {
    const page: Page = {
      path: "/about",
      file: "content/pages/about.json",
      content: {
        version: 1,
        data: {
          root: { props: { title: "About" } },
          content: [{ type: "DocsArticle", props: { id: "DocsArticle-1" } }],
        },
      },
    };
    const html = await renderPage(site(), page);
    expect(html).not.toContain('"@type":"TechArticle"');
  });

  const entryPage = (view?: Page["view"]): Page => ({
    path: view ? "/docs/quickstart/page/2" : "/docs/quickstart",
    file: "content/collections/docs/quickstart.md",
    entry: { collection: "docs", slug: "quickstart" },
    ...(view && { view }),
    content: {
      version: 1,
      data: {
        root: { props: { title: "Quickstart" } },
        content: [{ type: "DocsArticle", props: { id: "DocsArticle-1" } }],
      },
    },
  });

  it.each([
    ["the whole site is hidden from search engines", site("https://goodfellowcms.com", { noIndex: true }), entryPage()],
    [
      "the collection's template hides its pages from search engines",
      site("https://goodfellowcms.com", { templateProps: { noIndex: true } }),
      entryPage(),
    ],
    [
      "the collection's template is for members only",
      site("https://goodfellowcms.com", { templateProps: { visibility: "members" } }),
      entryPage(),
    ],
    ["the collection is for members only", site("https://goodfellowcms.com", { visibility: "members" }), entryPage()],
    [
      "the page is one a block added",
      site("https://goodfellowcms.com"),
      entryPage({ block: "List-1", path: "/docs/quickstart", page: 2, title: "Page 2" }),
    ],
  ])("renders nothing when %s", async (_reason, content, page) => {
    const html = await renderPage(content, page);
    expect(html).not.toContain('"@type":"TechArticle"');
  });
});
