import {
  type Collection,
  collectionFileSchema,
  type GoodfellowConfig,
  type Page,
  type SiteContent,
  siteSettingsSchema,
} from "@goodfellow-cms/core";
import type { ComponentConfig, Slot } from "@puckeditor/core";
import { lazy, type ReactNode, Suspense } from "react";
import { describe, expect, it } from "vitest";
import { ConsentFrame } from "./consent.js";
import { createPageRenderer } from "./server.js";
import { useSite } from "./site-context.js";

function EntryDate() {
  const { entry } = useSite();
  return <time>{String(entry?.content.fields.date)}</time>;
}

function CurrentPath() {
  const { path, settings } = useSite();
  return (
    <span>
      {settings.title} at {path}
    </span>
  );
}

const resolved: ComponentConfig<{ text: string }> = {
  fields: { text: { type: "text" } },
  resolveData: async ({ props }) => ({ props: { ...props, text: `resolved ${props.text}` } }),
  render: ({ text }) => <p>{text}</p>,
};

const answers: ComponentConfig<{ items: { answer: ReactNode }[] }> = {
  fields: { items: { type: "array", arrayFields: { answer: { type: "richtext" } } } },
  render: ({ items }) => (
    <div className="answers">
      {items.map((item, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: a fixed list in a test.
        <div key={index}>{item.answer}</div>
      ))}
    </div>
  ),
};

const config: GoodfellowConfig = {
  blocks: {
    Heading: {
      fields: { text: { type: "text" } },
      render: ({ text }) => <h1>{text}</h1>,
    },
    Body: {
      fields: { body: { type: "richtext" } },
      render: ({ body }) => <div className="body">{body}</div>,
    },
    Answers: answers,
    Where: { render: () => <CurrentPath /> },
    EntryDate: { render: () => <EntryDate /> },
    Resolved: resolved,
    Player: { render: () => <ConsentFrame title="Video" src="https://www.youtube-nocookie.com/embed/abc" /> },
  },
};

const settings = siteSettingsSchema.parse({
  version: 1,
  title: "St. Joseph",
  url: "https://example.org",
  titleTemplate: "%s | St. Joseph",
  socialImage: "/media/share.png",
  theme: { colors: { primary: "#1e3a8a" }, fonts: { heading: "Cinzel" } },
});

function makeContent(overrides: Partial<SiteContent> = {}): SiteContent {
  return {
    settings,
    menus: {},
    header: { version: 1, data: { root: {}, content: [] } },
    footer: { version: 1, data: { root: {}, content: [] } },
    pages: [],
    collections: [],
    customCss: "",
    ...overrides,
  };
}

function makePage(content: unknown[], rootProps: Record<string, unknown> = {}, path = "/about"): Page {
  return {
    path,
    file: "content/pages/about.json",
    content: {
      version: 1,
      data: { root: { props: rootProps }, content: content as Page["content"]["data"]["content"] },
    },
  };
}

const renderPage = createPageRenderer(config);

describe("renderPage", () => {
  it("renders a complete document with head tags and theme", async () => {
    const html = await renderPage(
      makeContent(),
      makePage([{ type: "Heading", props: { id: "h", text: "About us" } }], {
        title: "About",
        className: "page-about",
      }),
      { stylesheets: ["/assets/site.css"] },
    );

    expect(html.startsWith('<!DOCTYPE html><html lang="en">')).toBe(true);
    expect(html).toContain("<title>About | St. Joseph</title>");
    expect(html).toContain('<link rel="canonical" href="https://example.org/about/"/>');
    expect(html).toContain('<meta property="og:image" content="https://example.org/media/share.png"/>');
    // Search engines may show its pictures large, and link previews show the site's name and a large picture.
    expect(html).toContain('<meta name="robots" content="max-image-preview:large"/>');
    expect(html).toContain('<meta property="og:site_name" content="St. Joseph"/>');
    expect(html).toContain('<meta name="twitter:card" content="summary_large_image"/>');
    expect(html).toContain('<link rel="stylesheet" href="/assets/site.css"/>');
    expect(html).toContain("family=Cinzel:wght@");
    expect(html).toContain("--primary:#1e3a8a");
    expect(html).toContain(
      '<main id="gf-main" tabindex="-1" class="gf-main page-about" data-pagefind-body=""><div><h1>About us</h1></div></main>',
    );
    expect(html).not.toContain("<header");
  });

  it("leaves a page out of the site's search where its settings say so", async () => {
    const heading = [{ type: "Heading", props: { id: "h", text: "Staff only" } }];
    const left = await renderPage(makeContent(), makePage(heading, { title: "Staff", noSearch: true }));
    expect(left).toContain('<main id="gf-main" tabindex="-1" class="gf-main"><div><h1>Staff only</h1></div></main>');
    const found = await renderPage(makeContent(), makePage(heading, { title: "Staff", noSearch: false }));
    expect(found).toContain('<main id="gf-main" tabindex="-1" class="gf-main" data-pagefind-body="">');
    // Members' pages too, whose words anyone could read in the index.
    const members = await renderPage(makeContent(), makePage(heading, { title: "Staff", visibility: "members" }));
    expect(members).toContain('<main id="gf-main" tabindex="-1" class="gf-main"><div><h1>Staff only</h1></div></main>');
  });

  it("leaves a collection's items out of the site's search where its template says so", async () => {
    const template = { root: { props: { title: "{title}", noSearch: true } }, content: [] };
    const minutes: Collection = {
      id: "minutes",
      file: "content/collections/minutes/_collection.json",
      settings: collectionFileSchema.parse({
        version: 1,
        name: "Minutes",
        entryName: "Minutes",
        path: "/minutes/{slug}",
        fields: [{ name: "title", label: "Title", type: "text" }],
        template,
      }),
      entries: [
        {
          collection: "minutes",
          slug: "march",
          file: "content/collections/minutes/march.json",
          path: "/minutes/march",
          content: { version: 1, fields: { title: "March" } },
        },
      ],
    };
    const html = await renderPage(makeContent({ collections: [minutes] }), {
      path: "/minutes/march",
      file: "content/collections/minutes/march.json",
      content: { version: 1, data: minutes.settings.template },
      entry: { collection: "minutes", slug: "march" },
    });
    expect(html).toContain("<title>March | St. Joseph</title>");
    expect(html).toContain('<main id="gf-main" tabindex="-1" class="gf-main"><div></div></main>');
  });

  it("writes a long page whole, with what a block waited for in its place, never moved to the end", async () => {
    // A component that loads a moment later, as Puck's rich text does.
    const Late = lazy(async () => {
      await new Promise((resolve) => setTimeout(resolve, 10));
      // Over 500 bytes, which React would move.
      return { default: () => <p>Loaded late. {"Text that came later. ".repeat(40)}</p> };
    });
    const Waits: ComponentConfig = {
      render: () => (
        <Suspense fallback={null}>
          <Late />
        </Suspense>
      ),
    };
    const render = createPageRenderer({ blocks: { ...config.blocks, Waits } });
    // Past React's 12.8 kB chunks, after which it would move the late part to the end of the page.
    const long = Array.from({ length: 40 }, (_, index) => ({
      type: "Heading",
      props: { id: `h${index}`, text: "A heading long enough to make the page long. ".repeat(10) },
    }));
    const html = await render(makeContent(), makePage([...long, { type: "Waits", props: { id: "w" } }]));
    expect(html.length).toBeGreaterThan(20_000);
    expect(html).not.toContain('hidden id="S:');
    expect(html.indexOf("Loaded late")).toBeLessThan(html.indexOf("</main>"));
  });

  it("lists the credits of the photos a page shows at the end of its content", async () => {
    const Photo: ComponentConfig<{ src: string }> = { render: ({ src }) => <img src={src} alt="" /> };
    const render = createPageRenderer({ blocks: { ...config.blocks, Photo } });
    const credits = {
      "/media/choir.jpg": {
        title: "Choir",
        creator: "Ann Example",
        creatorUrl: "https://www.flickr.com/people/ann",
        source: "Flickr",
        sourceUrl: "https://www.flickr.com/photos/ann/1",
        license: "CC BY 2.0",
        licenseUrl: "https://creativecommons.org/licenses/by/2.0/",
      },
      "/media/unused.jpg": { title: "Unused", creator: "", source: "", license: "CC0 1.0" },
    };
    const html = await render(
      makeContent({ credits, settings: { ...settings, externalLinksInNewTab: true } }),
      makePage([{ type: "Photo", props: { id: "p", src: "/media/choir.jpg" } }]),
    );
    expect(html).toContain(
      '<div class="gf-credits" data-pagefind-ignore=""><ul><li><a href="https://www.flickr.com/photos/ann/1" rel="noopener" target="_blank">Choir</a> · <a href="https://www.flickr.com/people/ann" rel="noopener" target="_blank">Ann Example</a> · Flickr · <a href="https://creativecommons.org/licenses/by/2.0/" rel="license noopener" target="_blank">CC BY 2.0</a></li></ul></div></main>',
    );
    expect(html).not.toContain("Unused");
    // A page without credited photos has no list.
    expect(await render(makeContent({ credits }), makePage([]))).not.toContain("gf-credits");
  });

  it("never links a credit to an address that would run code, whatever the credits file says", async () => {
    const Photo: ComponentConfig<{ src: string }> = { render: ({ src }) => <img src={src} alt="" /> };
    const render = createPageRenderer({ blocks: { ...config.blocks, Photo } });
    const credits = {
      "/media/choir.jpg": {
        title: "Choir",
        creator: "Ann",
        source: "",
        sourceUrl: "javascript:alert(1)",
        license: "CC0 1.0",
        licenseUrl: " JavaScript:alert(2)",
      },
    };
    const html = await render(
      makeContent({ credits } as never),
      makePage([{ type: "Photo", props: { id: "p", src: "/media/choir.jpg" } }]),
    );
    expect(html).toContain("<li>Choir<!-- --> · <!-- -->Ann<!-- --> · <!-- -->CC0 1.0</li>");
    expect(html).not.toMatch(/javascript:/i);
  });

  it("adds the site's own code to the head and the end of the body", async () => {
    const html = await renderPage(
      makeContent({
        code: {
          head: '<!-- Analytics -->\n<script async src="https://example.org/tag.js?id=1&amp;x=2"></script>\n<script>window.n = 1 < 2;</script>\n<meta name="verify" content="abc">',
          body: '<noscript><iframe src="https://example.org/ns"></iframe></noscript>',
        },
      }),
      makePage([]),
    );
    const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
    expect(head).toContain('<script async="" src="https://example.org/tag.js?id=1&amp;x=2"></script>');
    expect(head).toContain("<script>window.n = 1 < 2;</script>");
    expect(head).toContain('<meta name="verify" content="abc"/>');
    expect(html).toContain(
      '<div data-goodfellow-code="" style="display:contents"><noscript><iframe src="https://example.org/ns"></iframe></noscript></div></body>',
    );
    // Code that doesn't belong in the head is left out (the admin panel won't publish it).
    const wrong = await renderPage(makeContent({ code: { head: "<div>Hi</div>", body: "" } }), makePage([]));
    expect(wrong).not.toContain("<div>Hi</div>");
  });

  it("holds back other sites' content and the site's code on a site that asks visitors first", async () => {
    const code = {
      head: '<meta name="verify" content="abc"><script async src="https://example.org/tag.js"></script>',
      body: "<script>window.n = 1;</script>",
    };
    const asks = siteSettingsSchema.parse({ ...settings, consent: { policy: "/privacy" } });
    const html = await renderPage(
      makeContent({ settings: asks, code }),
      makePage([{ type: "Player", props: { id: "p" } }]),
    );
    const head = html.slice(html.indexOf("<head>"), html.indexOf("</head>"));
    // Meta tags such as site verification stay, as search engines read them.
    expect(head).toContain('<meta name="verify" content="abc"/>');
    expect(head).toContain(
      '<template data-gf-consent-code="head" data-gf-consent-kind="content"><script async src="https://example.org/tag.js"></script></template>',
    );
    expect(html).toContain(
      '<template data-gf-consent-code="body" data-gf-consent-kind="content"><script>window.n = 1;</script></template>',
    );
    expect(html).toContain('<iframe title="Video" data-gf-consent-src="https://www.youtube-nocookie.com/embed/abc">');
    expect(html).toContain("This comes from youtube-nocookie.com, which can set cookies.");
    // The notice comes after the footer, even without one, then the script that shows it.
    expect(html).toMatch(
      /<div id="gf-consent" data-gf-consent-notice="" data-gf-consent-kinds="content" data-gf-consent-days="180" class="gf-consent" role="dialog" aria-labelledby="gf-consent-message" hidden=""/,
    );
    // With only other sites' content to ask about, there's nothing to choose between.
    expect(html).not.toContain('data-gf-consent-choose=""');
    expect(html).toContain('<p id="gf-consent-message">');
    expect(html).toContain('<a href="/privacy/">Privacy</a>');
    expect(html.indexOf('id="gf-consent"')).toBeLessThan(html.indexOf("goodfellow-consent"));

    // The site's own stylesheet stays in the page; code that would end its template early is left out.
    const own = await renderPage(
      makeContent({
        settings: asks,
        code: {
          head: '<link rel="stylesheet" href="/extra.css"><script>document.write("</template>")</script>',
          body: "<p>Hi</p></template><script>window.early = 1;</script>",
        },
      }),
      makePage([]),
    );
    expect(own).toContain('<link rel="stylesheet" href="/extra.css"/>');
    expect(own).not.toContain("document.write");
    expect(own).not.toContain("window.early");

    // Code for statistics waits for its own choice, and code the site needs loads without asking.
    const kinds = siteSettingsSchema.parse({
      ...settings,
      consent: { days: 30, code: { head: "needed", body: "statistics" } },
    });
    const chosen = await renderPage(makeContent({ settings: kinds, code }), makePage([]));
    expect(chosen).toContain('<script async="" src="https://example.org/tag.js"></script>');
    expect(chosen).toContain(
      '<template data-gf-consent-code="body" data-gf-consent-kind="statistics"><script>window.n = 1;</script></template>',
    );
    expect(chosen).toContain('data-gf-consent-kinds="content statistics" data-gf-consent-days="30"');
    expect(chosen).toContain('<input type="checkbox" data-gf-consent-kind="statistics"/>Statistics that count visits');
    expect(chosen).toContain('<button type="button" data-gf-consent-choose="">Choose</button>');
    expect(chosen).toContain('<button type="button" data-gf-consent-save="" hidden="">Save my choices</button>');

    // A site that doesn't ask shows them as they are.
    const plain = await renderPage(makeContent({ code }), makePage([{ type: "Player", props: { id: "p" } }]));
    expect(plain).toContain('<iframe title="Video" src="https://www.youtube-nocookie.com/embed/abc">');
    expect(plain).not.toContain("gf-consent");
    expect(plain).not.toContain("goodfellow-consent");
  });

  it("counts visits with the site's service, waiting for visitors' agreement where the site asks", async () => {
    const stats = { service: "goatcounter", endpoint: "https://parish.goatcounter.com/count" } as const;
    const script =
      '<script async="" data-goatcounter="https://parish.goatcounter.com/count" src="https://gc.zgo.at/count.js"></script>';
    const head = (html: string) => html.slice(html.indexOf("<head>"), html.indexOf("</head>"));

    const plain = await renderPage(makeContent({ settings: { ...settings, stats } }), makePage([]));
    expect(head(plain)).toContain(script);
    expect(plain).not.toContain("gf-consent");

    const asks = siteSettingsSchema.parse({ ...settings, stats, consent: {} });
    const held = await renderPage(makeContent({ settings: asks }), makePage([]));
    expect(head(held)).toContain(
      '<template data-gf-consent-code="head" data-gf-consent-kind="statistics"><script async data-goatcounter="https://parish.goatcounter.com/count" src="https://gc.zgo.at/count.js"></script></template>',
    );
    expect(held).toContain('data-gf-consent-kinds="content statistics"');

    // Counting the site says needs no agreement loads straight away, and isn't asked about.
    const needed = siteSettingsSchema.parse({ ...asks, stats: { ...stats, purpose: "needed" } });
    const straight = await renderPage(makeContent({ settings: needed }), makePage([]));
    expect(head(straight)).toContain(script);
    expect(straight).toContain('data-gf-consent-kinds="content"');

    // "Page not found" isn't counted.
    const missing = await renderPage(makeContent({ settings: { ...settings, stats } }), makePage([], {}, "/404"));
    expect(missing).not.toContain("goatcounter");
  });

  it("renders the header and footer around the page", async () => {
    const html = await renderPage(
      makeContent({
        header: { version: 1, data: { root: {}, content: [{ type: "Where", props: { id: "w" } }] } },
        footer: { version: 1, data: { root: {}, content: [{ type: "Heading", props: { id: "f", text: "Bye" } }] } },
      }),
      makePage([]),
    );
    expect(html).toMatch(
      /<header class="gf-header"><div><span>St. Joseph<!-- --> at <!-- -->\/about<\/span><\/div><\/header><main/,
    );
    expect(html).toContain('<footer class="gf-footer"><div><h1>Bye</h1></div></footer>');
  });

  it("puts each synced block's own blocks in place of where it's placed, header and footer too", async () => {
    const synced = {
      name: "welcome",
      file: "content/synced-blocks/welcome.json",
      content: {
        version: 1 as const,
        title: "Welcome",
        data: {
          root: { props: {} },
          content: [
            { type: "Heading", props: { id: "h", text: "Welcome" } },
            { type: "Resolved", props: { id: "r", text: "inside" } },
          ],
        },
      },
    };
    const html = await renderPage(
      makeContent({
        syncedBlocks: [synced],
        footer: {
          version: 1,
          data: { root: {}, content: [{ type: "SyncedBlock", props: { id: "s2", block: "welcome" } }] },
        },
      }),
      makePage([
        { type: "SyncedBlock", props: { id: "s1", block: "welcome" } },
        { type: "SyncedBlock", props: { id: "s3", block: "gone" } },
      ]),
    );
    expect(html).toContain(
      '<main id="gf-main" tabindex="-1" class="gf-main" data-pagefind-body=""><div><h1>Welcome</h1><p>resolved inside</p></div></main>',
    );
    expect(html).toContain('<footer class="gf-footer"><div><h1>Welcome</h1><p>resolved inside</p></div></footer>');
  });

  it("wraps blocks in their CSS classes only when set", async () => {
    const html = await renderPage(
      makeContent(),
      makePage([
        { type: "Heading", props: { id: "a", text: "Plain" } },
        { type: "Heading", props: { id: "b", text: "Styled", className: "text-center mt-4" } },
      ]),
    );
    expect(html).toContain(
      '<main id="gf-main" tabindex="-1" class="gf-main" data-pagefind-body=""><div><h1>Plain</h1><div class="text-center mt-4"><h1>Styled</h1></div></div></main>',
    );
  });

  it("runs resolveData before rendering", async () => {
    const html = await renderPage(makeContent(), makePage([{ type: "Resolved", props: { id: "r", text: "text" } }]));
    expect(html).toContain("<p>resolved text</p>");
  });

  it("renders rich text itself, in one pass, with only the formatting Puck's editor makes", async () => {
    const body = '<p style="text-align: center">Hi <img src="https://tracker.example/x.gif"></p>';
    const html = await renderPage(makeContent(), makePage([{ type: "Body", props: { id: "b", body } }]));
    expect(html).toContain('<div class="rich-text"><p style="text-align: center">Hi </p></div>');
    // No Suspense boundary waiting for Puck's renderer, and none of its editor's classes.
    expect(html).not.toMatch(/<!--\$-->|RichTextEditor|tracker/);
  });

  it("renders rich text in lists the same way", async () => {
    const items = [{ answer: "<p>At <em>nine</em>.</p><script>steal()</script>" }, { answer: "Plain" }];
    const html = await renderPage(makeContent(), makePage([{ type: "Answers", props: { id: "a", items } }]));
    expect(html).toContain(
      '<div class="answers"><div><div class="rich-text"><p>At <em>nine</em>.</p></div></div><div><div class="rich-text"><p>Plain</p></div></div></div>',
    );
  });

  it("renders rich text without scripts, event handlers, or javascript: links", async () => {
    const body =
      '<p onclick="steal()">Hello <strong>world</strong><script>alert(1)</script></p>' +
      '<p><a href="javascript:alert(1)">bad</a> <a href="/about">good</a></p><img src=x onerror=alert(1)>';
    const html = await renderPage(makeContent(), makePage([{ type: "Body", props: { id: "b", body } }]));

    expect(html).toContain("Hello <strong>world</strong>");
    expect(html).toContain('href="/about/"');
    expect(html).not.toMatch(/<script|onclick|onerror|javascript:/i);
  });

  it("opens rich text's links in the same tab, or other sites' in a new tab if the settings say so", async () => {
    const body = '<p><a href="https://github.com">GitHub</a> and <a href="/about">About</a></p>';
    const page = makePage([{ type: "Body", props: { id: "b", body } }]);
    const newTabs = await renderPage(makeContent({ settings: { ...settings, externalLinksInNewTab: true } }), page);
    expect(newTabs).toContain('<a href="https://github.com" target="_blank" rel="noopener noreferrer">GitHub</a>');
    expect(newTabs).toContain('<a href="/about/">About</a>');
    // Puck's renderer opened every link in a new tab, marked nofollow, without a target of its own; Goodfellow's
    // adds nothing.
    const sameTabs = await renderPage(makeContent(), page);
    expect(sameTabs).toContain('<a href="https://github.com">GitHub</a>');
    expect(sameTabs).not.toContain("nofollow");
  });

  it("renders an entry's page from its collection's template", async () => {
    const videos: Collection = {
      id: "videos",
      file: "content/collections/videos/_collection.json",
      settings: collectionFileSchema.parse({
        version: 1,
        name: "Videos",
        entryName: "Video",
        path: "/videos/{slug}",
        fields: [
          { name: "title", label: "Title", type: "text" },
          { name: "date", label: "Date", type: "date" },
          { name: "body", label: "Text", type: "richtext" },
        ],
        template: {
          root: { props: { title: "{title}", description: "Recorded {date}" } },
          content: [
            { type: "Heading", props: { id: "h", text: "{title} {unknown}" } },
            { type: "Body", props: { id: "b", body: "<p>Watch {title}</p>" } },
            { type: "EntryDate", props: { id: "d" } },
          ],
        },
      }),
      entries: [
        {
          collection: "videos",
          slug: "easter",
          file: "content/collections/videos/easter.json",
          path: "/videos/easter",
          content: { version: 1, fields: { title: "Easter <Vigil>", date: "2026-04-04" } },
        },
      ],
    };
    const html = await renderPage(makeContent({ collections: [videos] }), {
      path: "/videos/easter",
      file: "content/collections/videos/easter.json",
      content: { version: 1, data: videos.settings.template },
      entry: { collection: "videos", slug: "easter" },
    });

    expect(html).toContain("<title>Easter &lt;Vigil&gt; | St. Joseph</title>");
    expect(html).toContain('<meta name="description" content="Recorded April 4, 2026"/>');
    expect(html).toContain("<h1>Easter &lt;Vigil&gt; {unknown}</h1>");
    expect(html).toContain("<p>Watch Easter &lt;Vigil&gt;</p>");
    expect(html).toContain("<time>2026-04-04</time>");
  });

  it("gives blocks saved without some settings their defaults, in slots too", async () => {
    const Label: ComponentConfig<{ text: string; tone: string; kept?: string }> = {
      fields: {
        text: { type: "text" },
        tone: { type: "text" },
        kept: { type: "text", metadata: { noDefault: true } },
      },
      defaultProps: { text: "Default text", tone: "quiet", kept: "filled in" },
      render: ({ text, tone, kept }) => <p data-tone={tone.toUpperCase()}>{`${text}|${kept ?? "left out"}`}</p>,
    };
    const Box: ComponentConfig<{ items: Slot; title: string }> = {
      fields: { items: { type: "slot" }, title: { type: "text" } },
      defaultProps: {
        items: [{ type: "Label", props: { id: "from-defaults", text: "A default's block" } }],
        title: "Box",
      },
      render: ({ items: Items, title }) => (
        <section>
          <h2>{title}</h2>
          <Items />
        </section>
      ),
    };
    const render = createPageRenderer({ blocks: { ...config.blocks, Label, Box } });
    const page = makePage([
      { type: "Box", props: { id: "box" } },
      { type: "Box", props: { id: "full", title: "Full", items: [{ type: "Label", props: { id: "in-slot" } }] } },
    ]);
    const html = await render(makeContent(), page);
    expect(html).toContain("<h2>Box</h2>");
    // A missing slot is empty, never the default's blocks, which have no ids of their own.
    expect(html).not.toContain("A default&#x27;s block");
    expect(html).not.toContain("A default's block");
    expect(html).toContain('<p data-tone="QUIET">Default text|left out</p>');
  });

  it("leaves a block the site no longer has out, filling in its neighbours' defaults, and empties slots in defaults", async () => {
    const Label: ComponentConfig<{ text: string }> = {
      fields: { text: { type: "text" } },
      defaultProps: { text: "Known" },
      render: ({ text }) => <p>{text}</p>,
    };
    const Box: ComponentConfig<{ items: Slot }> = {
      fields: { items: { type: "slot" } },
      render: ({ items: Items }) => (
        <section>
          <Items />
        </section>
      ),
    };
    const Panel: ComponentConfig<{ inner: { body: Slot; note: string } }> = {
      fields: { inner: { type: "object", objectFields: { body: { type: "slot" }, note: { type: "text" } } } },
      defaultProps: {
        inner: { body: [{ type: "Label", props: { id: "in-default", text: "Inside a default" } }], note: "A note" },
      },
      render: ({ inner }) => {
        const Body = inner.body as unknown as () => ReactNode;
        return (
          <aside>
            {inner.note}
            <Body />
          </aside>
        );
      },
    };
    const render = createPageRenderer({ blocks: { ...config.blocks, Label, Box, Panel } });
    const html = await render(
      makeContent(),
      makePage([
        {
          type: "Box",
          props: {
            id: "b",
            items: [
              { type: "Gone", props: { id: "g" } },
              { type: "Label", props: { id: "l" } },
            ],
          },
        },
        { type: "Gone", props: { id: "top" } },
        { type: "Panel", props: { id: "p" } },
      ]),
    );
    expect(html).toContain("<section><div><p>Known</p></div></section>");
    expect(html).toContain("<aside>A note");
    expect(html).not.toContain("Inside a default");
  });

  it("advertises parallel Markdown and llms.txt links in head when provided", async () => {
    const renderPage = createPageRenderer({ blocks: {} });
    const html = await renderPage(makeContent(), makePage([]), {
      markdownUrl: "/docs/quickstart.md",
      llmsUrl: "/llms.txt",
    });
    expect(html).toContain('<link rel="alternate" type="text/markdown" href="/docs/quickstart.md"/>');
    expect(html).toContain('<link rel="alternate" type="text/plain" title="llms.txt" href="/llms.txt"/>');
    const hidden = await renderPage(makeContent(), makePage([], { noIndex: true }), { llmsUrl: "/llms.txt" });
    expect(hidden).not.toContain('title="llms.txt"');
  });
});
