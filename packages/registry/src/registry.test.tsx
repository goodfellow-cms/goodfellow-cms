import { readdir, readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import {
  checkedFetchJson,
  EMPTY_RECORD,
  type FileChange,
  type GoodfellowConfig,
  planInstall,
  REGISTRY_DIGESTS_FILE,
  REGISTRY_PACKAGES,
  registryIndexSchema,
  registryItemSchema,
  type SiteContent,
  siteSettingsSchema,
} from "@goodfellow-cms/core";
import { blockParts, sanitizeHtml } from "@goodfellow-cms/react";
import { createPageRenderer } from "@goodfellow-cms/react/server";
import type { ComponentConfig } from "@puckeditor/core";
import { describe, expect, it, vi } from "vitest";
import registry from "../registry.json" with { type: "json" };

const built = fileURLToPath(new URL("../r/", import.meta.url));

/** The HTML Custom HTML hands the Client Component that runs its scripts. */
const scriptsRun = vi.hoisted((): string[] => []);
vi.mock("../site/blocks/installed/custom-html/html-scripts", async (importOriginal) => {
  const original = await importOriginal<typeof import("../site/blocks/installed/custom-html/html-scripts")>();
  return {
    ...original,
    HtmlWithScripts: (props: { html: string; className: string }) => {
      scriptsRun.push(props.html);
      return original.HtmlWithScripts(props);
    },
  };
});
const REGISTRY = "https://registry.example/r/{name}.json";
const registries = { "@goodfellow": REGISTRY };
const fetchJson = async (url: string) => {
  const name = url.slice("https://registry.example/r/".length);
  return JSON.parse(await readFile(`${built}${name}`, "utf8"));
};
const blockNames = registry.items.map((item) => item.name);

describe("the built registry", () => {
  it("lists every block and shadcn component, each valid", async () => {
    const index = registryIndexSchema.parse(await fetchJson("https://registry.example/r/registry.json"));
    const files = (await readdir(built)).filter((file) => file !== "registry.json" && file !== REGISTRY_DIGESTS_FILE);
    expect(files.sort()).toEqual(index.items.map((item) => `${item.name}.json`).sort());
    for (const file of files) {
      const item = registryItemSchema.parse(JSON.parse(await readFile(`${built}${file}`, "utf8")));
      // Sites have these packages from the start, since the admin panel can't add packages.
      for (const dependency of item.dependencies) {
        expect(REGISTRY_PACKAGES, `${item.name} needs ${dependency}`).toContain(dependency.replace(/(.)@.*$/, "$1"));
      }
    }
    expect(index.items.filter((item) => item.meta?.goodfellow).map((item) => item.name)).toEqual(blockNames);
  });

  it("writes each file's SHA-256, which the admin panel built with it takes them only with", async () => {
    const digests = JSON.parse(await readFile(`${built}${REGISTRY_DIGESTS_FILE}`, "utf8")) as Record<string, string>;
    const files = (await readdir(built)).filter((file) => file !== REGISTRY_DIGESTS_FILE);
    expect(Object.keys(digests).sort()).toEqual(files.map((file) => file.slice(0, -".json".length)).sort());
    const fetch = checkedFetchJson(
      REGISTRY,
      digests,
      (url) => readFile(`${built}${url.slice(REGISTRY.indexOf("{name}"))}`, "utf8"),
      fetchJson,
    );
    for (const name of blockNames) {
      await planInstall({
        ref: `@goodfellow/${name}`,
        registries,
        fetchJson: fetch,
        readFile: async () => undefined,
        record: EMPTY_RECORD,
        blocks: [],
      });
    }
  });

  it.each(blockNames)("installs %s with every file it imports", async (name) => {
    const files = new Map<string, string>();
    const plan = await planInstall({
      ref: `@goodfellow/${name}`,
      registries,
      fetchJson,
      readFile: async (path) => files.get(path),
      record: EMPTY_RECORD,
      blocks: [],
    });
    for (const change of plan.changes as Array<Extract<FileChange, { content: string }>>) {
      files.set(change.path, change.content);
    }
    expect(files.get("blocks/installed/index.ts")).toContain(`"${name}": block0`);
    for (const [path, content] of files) {
      for (const [, imported] of content.matchAll(/from "@\/([^"]+)"/g)) {
        expect(
          [...files.keys()].some((file) => file.replace(/\.tsx?$/, "") === imported),
          `${path} imports @/${imported}`,
        ).toBe(true);
      }
    }
  });
});

describe("blocks", () => {
  const settings = siteSettingsSchema.parse({ version: 1, title: "St. Joseph" });
  const content: SiteContent = {
    settings,
    menus: {},
    header: { version: 1, data: { root: {}, content: [] } },
    footer: { version: 1, data: { root: {}, content: [] } },
    pages: [],
    collections: [],
    customCss: "",
  };

  it.each(blockNames)("renders %s with its default settings", async (name) => {
    const block = (await import(`../site/blocks/installed/${name}/block.tsx`)).default as ComponentConfig;
    const config: GoodfellowConfig = { blocks: { [name]: block } };
    const html = await createPageRenderer(config)(content, {
      path: "/",
      file: "content/pages/index.json",
      content: {
        version: 1,
        data: {
          root: { props: { title: "Home" } },
          content: [{ type: name, props: { id: "b", ...block.defaultProps } }],
        },
      },
    });
    expect(html).toContain('<main id="gf-main" tabindex="-1" class="gf-main" data-pagefind-body="">');
    expect(html).not.toContain("<!--$!-->");
  });

  it.each(blockNames)("names %s's parts after the block, so they can't clash with others'", async (name) => {
    const block = (await import(`../site/blocks/installed/${name}/block.tsx`)).default as ComponentConfig;
    const parts = Object.keys(blockParts(block) ?? {});
    expect(parts.length).toBeGreaterThan(0);
    for (const part of parts) expect(part === `gf-${name}` || part.startsWith(`gf-${name}-`), part).toBe(true);
  });

  it("keeps every answer and tab in the page, hidden until shown", async () => {
    const render = async (name: string, props: Record<string, unknown>) => {
      const block = (await import(`../site/blocks/installed/${name}/block.tsx`)).default as ComponentConfig;
      return createPageRenderer({ blocks: { [name]: block } })(content, {
        path: "/",
        file: "content/pages/index.json",
        content: {
          version: 1,
          data: { root: { props: {} }, content: [{ type: name, props: { id: "b", ...block.defaultProps, ...props } }] },
        },
      });
    };
    const faq = await render("shadcn-faq", {});
    expect(faq).toContain("A question people ask");
    expect(faq.match(/Its answer\./g)).toHaveLength(2);
    expect(faq).toContain("[&amp;&gt;[data-slot=accordion-content][data-state=closed]]:hidden");
    const tabs = await render("shadcn-tabs", {});
    expect(tabs).toContain("What the second tab shows.");
  });

  it("makes custom HTML safe unless told to use it as written", async () => {
    const name = "custom-html";
    const block = (await import(`../site/blocks/installed/${name}/block.tsx`)).default as ComponentConfig;
    const render = (props: Record<string, unknown>) =>
      createPageRenderer({ blocks: { "custom-html": block } })(content, {
        path: "/",
        file: "content/pages/index.json",
        content: {
          version: 1,
          data: {
            root: { props: {} },
            content: [{ type: "custom-html", props: { id: "b", ...block.defaultProps, ...props } }],
          },
        },
      });
    const html = '<p class="note" onclick="steal()">Hi</p><script>window.ran = true;</script>';
    const safe = await render({ html, className: "my-html" });
    expect(safe).toContain('<div class="gf-custom-html my-html"><p class="note">Hi</p></div>');
    expect(safe).not.toContain("window.ran");
    const asWritten = await render({ html, sanitize: false });
    expect(asWritten).toContain(`<div class="gf-custom-html">${html}</div>`);
    // Scripts run after Next.js's navigations too, however their tag is written.
    scriptsRun.length = 0;
    await render({ html: '<script/src="https://widgets.example/a.js"></script>', sanitize: false });
    expect(scriptsRun).toEqual(['<script/src="https://widgets.example/a.js"></script>']);
    // Saved without the setting, or with anything but false in it, it's made safe: pages give a setting left out its
    // starting value, sanitize: true, and null or "false" isn't false.
    for (const props of [{ html }, { html, sanitize: null }, { html, sanitize: "false" }]) {
      const saved = await createPageRenderer({ blocks: { "custom-html": block } })(content, {
        path: "/",
        file: "content/pages/index.json",
        content: { version: 1, data: { root: { props: {} }, content: [{ type: name, props: { id: "b", ...props } }] } },
      });
      expect(saved, JSON.stringify(props)).toContain('<div class="gf-custom-html"><p class="note">Hi</p></div>');
      expect(saved, JSON.stringify(props)).not.toContain("window.ran");
      expect(saved).not.toContain("steal()");
    }
  });

  it("holds custom HTML used as written back until visitors agree, on a site that asks", async () => {
    const name = "custom-html";
    const block = (await import(`../site/blocks/installed/${name}/block.tsx`)).default as ComponentConfig;
    const asking = { ...content, settings: siteSettingsSchema.parse({ ...content.settings, consent: {} }) };
    const render = (props: Record<string, unknown>) =>
      createPageRenderer({ blocks: { "custom-html": block } })(asking, {
        path: "/",
        file: "content/pages/index.json",
        content: {
          version: 1,
          data: {
            root: { props: {} },
            content: [{ type: "custom-html", props: { id: "b", ...block.defaultProps, sanitize: false, ...props } }],
          },
        },
      });
    const map = '<iframe src="https://www.google.com/maps/embed?pb=1"></iframe><script>window.ran = true;</script>';
    const held = await render({ html: map });
    expect(held).toContain(`<template data-gf-consent-code="body">${map}</template>`);
    expect(held).toContain("This comes from google.com, which can set cookies.");
    // Nothing outside the template loads.
    expect(held.replace(/<template[\s\S]*?<\/template>/g, "")).not.toMatch(/<iframe|window\.ran/);
    // HTML that loads nothing shows at once: styles without addresses, drawings, forms, and text that looks like an
    // attribute, outside a tag or in a value.
    for (const html of [
      "<p>Plain</p>",
      '<div style="color:red">Hello</div>',
      '<svg viewBox="0 0 2 2"><path d="M0 0h2v2z"/></svg>',
      '<form><input name="q"><button>Search</button></form>',
      "<p>Set option = true, and the data = 5.</p>",
      '<p title="onclick=x src=y">Hi</p>',
      // An unquoted value's `=` and quotes start nothing, and plain character references read as text.
      "<p title=a=b class=x>Hi</p>",
      "<p>Tom &amp; Jerry&nbsp;&mdash; 5 &lt; 6</p>",
      // Other references in text, which CSS never reads, are only text.
      "<p>caf&eacute; &bsol;75 rl(x)</p>",
      // CSS named in text loads nothing, however it's spelled.
      "<p>Use url() for CSS images, or image-set() and @import.</p>",
      "<p>Or write &#117;rl() and \\75 rl().</p>",
      // Comments, quotes in them included, a drawing's title, and a text area's text show at once too.
      '<!-- Widget by "Acme" --><p>Hi</p><!-- end -->',
      '<!DOCTYPE html><p>5 < 6</p><?note "x"?>',
      '<svg viewBox="0 0 2 2"><title>A "square"</title><path d="M0 0h2v2z"/></svg>',
      '<svg><title /><circle r="2" /></svg>',
      '<svg><desc>Diagram</desc><circle r="2" /></svg>',
      "<math><mi>x</mi><mo>+</mo><mn>1</mn></math>",
      '<svg viewBox="0 0 2 2"><path d="M0 0h2v2z"/></svg><textarea><b>Example</b></textarea>',
      "<template><p>Draft</p></template><p>Visible</p>",
      '<form><textarea name="m">Say "hi"</textarea><button>Send</button></form>',
    ]) {
      expect(await render({ html }), html).toContain(`<div class="gf-custom-html">${html}</div>`);
    }
    // Anything that loads from another site, or runs, waits too: images, media, styles, and event handlers.
    for (const html of [
      '<img src="https://tracker.example/pixel.gif" alt="">',
      '<picture><source srcset="https://tracker.example/a.png"></picture>',
      '<p onclick="track()">Hi</p>',
      '<details open ontoggle="track()"><summary>x</summary></details>',
      "<style>@import 'https://tracker.example/a.css';</style>",
      '<div style="background:url(https://tracker.example/a.png)">x</div>',
      '<video><source src="https://tracker.example/a.mp4"></video>',
      '<noscript><img src="https://tracker.example/p.gif"></noscript>',
      '<meta http-equiv="refresh" content="0;url=https://elsewhere.example">',
      '<svg><image href="https://tracker.example/a.png"/></svg>',
      '<svg><use href="https://tracker.example/s.svg#i"/></svg>',
      "<div style=\"background:image-set('https://tracker.example/a.png' 1x)\">x</div>",
      // A `>` in a value doesn't end the tag.
      '<table title=">" background="https://tracker.example/a.png"><tr><td>x</td></tr></table>',
      // An `=` in an unquoted value starts no quoted one, so the handler after it counts.
      `<button title=x=" onclick="fetch('https://tracker.example/p')">Go</button>`,
      // CSS spelled with character references or CSS's escapes, as browsers read it.
      '<div style="background:&#117;rl(https://tracker.example/p)">x</div>',
      '<div style="background:&#x75;rl(https://tracker.example/p)">x</div>',
      '<div style="background:u\\72 l(https://tracker.example/p)">x</div>',
      '<div style="background:url&lpar;https://tracker.example/p)">x</div>',
      // Any other reference in a tag may spell CSS, and a CR LF after a hex escape ends it as one character.
      '<div style="background:&bsol;75 rl(https://tracker.example/p)">x</div>',
      '<div style="background:u\\72&#13;&#10;l(https://tracker.example/p)">x</div>',
      '<div style="background:u\\72\r\nl(https://tracker.example/p)">x</div>',
      // CSS in any attribute a drawing reads.
      '<svg><rect width="2" height="2" fill="url(https://tracker.example/p#g)"/></svg>',
      // A no-break space isn't one of HTML's spaces, so after `=` it starts an unquoted value, quote and all.
      `<div title=\u00a0" style="--x:'>';background:url(https://tracker.example/p)">x</div>`,
      // A quote in a comment, or in a bogus one (`<!x>`, `<?x>`, `</ x>`), starts no value: browsers end those at their
      // own ends, so a handler or an address after them counts.
      `<!-- <x a=" --> <details open ontoggle="fetch('https://tracker.example/p')"><summary>x</summary></details>`,
      '<!-- <x a=" --> <input type=image src="https://tracker.example/p.png">',
      '<!-- <x a=" --> <table background="https://tracker.example/a.png"><tr><td>x</td></tr></table>',
      '<!-- <x a=" --!> <details open ontoggle="track()"><summary>x</summary></details>',
      '<!x <y a="> <details open ontoggle="track()"><summary>x</summary></details>',
      '<?x <y a="> <details open ontoggle="track()"><summary>x</summary></details>',
      '</ <y a="> <details open ontoggle="track()"><summary>x</summary></details>',
      // An `=` where a name starts is the name's, quote and all, after a value or a `/` too.
      '<details open ="x" =" ontoggle="track()"><summary>x</summary></details>',
      '<details open/=" ontoggle="track()"><summary>x</summary></details>',
      // A text area's or a title's text is text, and `<![CDATA[` outside a drawing is a comment to its first `>`.
      '<textarea><x a="</textarea><details open ontoggle="track()"><summary>x</summary></details>',
      '<title><x a="</title><details open ontoggle="track()"><summary>x</summary></details>',
      '<![CDATA[<x a="]]><details open ontoggle="track()"><summary>x</summary></details>',
      // A script's text, markup and comments in it included, runs to its end tag.
      '<script>var s = "<p title=\\"", t = "<!--";</script><p>Hi</p>',
      // A name that's no reference, such as one of every object's own, may spell CSS in a tag like any other.
      '<div style="background:&toString;https://tracker.example/p)">x</div>',
    ]) {
      expect(await render({ html }), html).toContain(`<template data-gf-consent-code="body">${html}</template>`);
    }
    // HTML that leaves a comment, a value, a tag, or a text element open would hide the template's end, its note and
    // button, and the rest of the page in it, as would a template of its own, and HTML that reads two ways may: in a
    // drawing, a title's or a style's content is markup, and `<![CDATA[` is text to `]]>`. So none of it is held as
    // written: each is made safe first, which here leaves nothing that loads.
    for (const html of [
      '<svg><title><x a="</title><animate onbegin="track()" attributeName="x" dur="1s"/></svg>',
      '<svg><![CDATA[<x a="]]><animate onbegin="track()" attributeName="x" dur="1s"/></svg>',
      "<svg><p></svg><textarea><b>Example</b></textarea>",
      "<svg><desc><b>Hi</b></desc></svg><textarea><b>Example</b></textarea>",
      "<textarea/><b>Example</b>",
      "<template><p>Hi</p>",
      '<template><p onclick="track()">Draft</p></template><p>Visible</p>',
      "<p>Hi</p><!-- left open",
      "<p>Hi</p><!x left open",
      "<form><textarea>left open",
      "<p>Hi</p><plaintext>",
      '<p title="x>Hi',
      '<p title="x">Hi</p><b class="a" style="background:url(https://tracker.example/p)',
    ]) {
      const page = await render({ html });
      expect(page, html).not.toContain(html);
      expect(page, html).not.toContain("<template data-gf-consent-code");
      expect(page, html).toContain(`<div class="gf-custom-html">${sanitizeHtml(html)}</div>`);
      expect(page, html).not.toMatch(/ontoggle|onbegin|onclick|<[a-z][^>]*tracker\.example/);
    }
    // What still loads once it's made safe waits, closed, so the note and button follow the template.
    const leftOpen = await render({ html: '<img src="https://tracker.example/pixel.gif" alt=""><!-- left open' });
    expect(leftOpen).toContain(
      '<template data-gf-consent-code="body"><img src="https://tracker.example/pixel.gif" alt></template><div class="gf-consent-placeholder',
    );
    // HTML that would end the template early is made safe, and what still loads waits all the same.
    const breakout = await render({ html: '<img src="https://tracker.example/pixel.gif" alt=""></template><p>Hi</p>' });
    expect(breakout).toContain('<template data-gf-consent-code="body">');
    expect(breakout.replace(/<template[\s\S]*?<\/template>/g, "")).not.toContain("https://tracker.example");
    // Made safe, what loads nothing shows at once.
    expect(await render({ html: "<script>track()</script></template><p>Hi</p>" })).toContain(
      '<div class="gf-custom-html"><p>Hi</p></div>',
    );
  });
});

describe("the parish site's blocks", () => {
  const settings = siteSettingsSchema.parse({ version: 1, title: "St. Joseph" });
  const page = (path: string, title: string) => ({
    path,
    file: `content/pages${path === "/" ? "/index" : path}.json`,
    content: { version: 1, data: { root: { props: { title } }, content: [] } },
  });
  const content: SiteContent = {
    settings,
    menus: {
      main: [
        { label: "Home", href: "/" },
        {
          label: "Parish life",
          href: "/parish-life",
          children: [
            { label: "Ministries", href: "/parish-life/ministries" },
            { label: "Groups", href: "/parish-life/groups" },
          ],
        },
      ],
    },
    header: { version: 1, data: { root: {}, content: [] } },
    footer: { version: 1, data: { root: {}, content: [] } },
    pages: [
      page("/", "Home"),
      page("/parish-life", "Parish life"),
      page("/parish-life/ministries", "Ministries"),
      page("/parish-life/ministries/choir", "Choir"),
      page("/parish-life/ministries/ushers", "Ushers"),
      page("/parish-life/groups", "Groups"),
    ] as SiteContent["pages"],
    collections: [],
    customCss: "",
  };
  const render = async (name: string, props: Record<string, unknown>, path = "/") => {
    const block = (await import(`../site/blocks/installed/${name}/block.tsx`)).default as ComponentConfig;
    return createPageRenderer({ blocks: { [name]: block } })(content, {
      path,
      file: "content/pages/index.json",
      content: {
        version: 1,
        data: { root: { props: {} }, content: [{ type: name, props: { id: "b", ...block.defaultProps, ...props } }] },
      },
    });
  };

  it("reads RSS and Atom feeds' titles, links, and dates, and nothing else", async () => {
    const { readFeedItems } = await import("../site/blocks/installed/feed-list/block.js");
    const rss = `<rss><channel><item><title><![CDATA[Fish &amp; chips]]></title><link>https://news.example/1</link>
      <pubDate>Tue, 01 Oct 2026 10:00:00 GMT</pubDate><description>Not shown</description></item>
      <item><title>Bad link</title><link>javascript:alert(1)</link></item></channel></rss>`;
    expect(readFeedItems(rss)).toEqual([
      { title: "Fish & chips", link: "https://news.example/1", date: "Tue, 01 Oct 2026 10:00:00 GMT" },
    ]);
    const atom = `<feed><entry><title>Episode 2</title><link rel="enclosure" href="https://cdn.example/2.mp3"/>
      <link href="https://podcast.example/2"/><updated>2026-10-02T00:00:00Z</updated></entry></feed>`;
    expect(readFeedItems(atom)).toEqual([
      { title: "Episode 2", link: "https://podcast.example/2", date: "2026-10-02T00:00:00Z" },
    ]);
  });

  it("reads references to no character in a feed's titles as browsers do, never throwing", async () => {
    const { readFeedItems } = await import("../site/blocks/installed/feed-list/block.js");
    const rss =
      "<rss><channel><item><title>A &#x110000; B &#9999999999;</title><link>https://news.example/1</link></item></channel></rss>";
    expect(readFeedItems(rss)).toEqual([{ title: "A \ufffd B \ufffd", link: "https://news.example/1", date: "" }]);
  });

  it("reads feeds whose tags never end quickly", async () => {
    const { readFeedItems } = await import("../site/blocks/installed/feed-list/block.js");
    const item = `<item><title>${"<![CDATA[".repeat(100_000)}</title><link>https://news.example/1</link></item>`;
    expect(readFeedItems(item)).toHaveLength(1);
    for (const broken of ["<item>", "<item ", "<entry>", "<link "])
      expect(readFeedItems(broken.repeat(100_000))).toEqual([]);
  });

  it("maps an address, or Google Maps' own embed code, and nothing else", async () => {
    const { mapAddress } = await import("../site/blocks/installed/map/block.js");
    expect(mapAddress("1 Main St, Springfield", 15)).toBe(
      "https://maps.google.com/maps?q=1+Main+St%2C+Springfield&z=15&output=embed",
    );
    expect(
      mapAddress('<iframe src="https://www.google.com/maps/embed?pb=!1m18&amp;x=1" width="600"></iframe>', 15),
    ).toBe("https://www.google.com/maps/embed?pb=!1m18&x=1");
    expect(mapAddress('<iframe src="https://evil.example/maps/embed"></iframe>', 15)).toBeUndefined();
    expect(mapAddress("<script>alert(1)</script>", 15)).toBeUndefined();
    const html = await render("map", { query: "1 Main St" });
    expect(html).toContain('sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"');
    expect(await render("map", { query: "" })).not.toContain("Enter an address");
  });

  it("maps OpenStreetMap's embed code, a link to a place on it, or a latitude and longitude, and nothing else", async () => {
    const { osmMapAddress } = await import("../site/blocks/installed/map/block.js");
    expect(
      osmMapAddress(
        '<iframe src="https://www.openstreetmap.org/export/embed.html?bbox=-0.08%2C51.50%2C-0.07%2C51.51&amp;layer=mapnik&amp;marker=51.505%2C-0.075"></iframe>',
        15,
      ),
    ).toBe(
      "https://www.openstreetmap.org/export/embed.html?bbox=-0.08,51.50,-0.07,51.51&layer=mapnik&marker=51.505,-0.075",
    );
    const linked = osmMapAddress("https://www.openstreetmap.org/?mlat=51.5055&mlon=-0.0754#map=17/51.5/-0.07", 15);
    expect(linked).toMatch(
      /^https:\/\/www\.openstreetmap\.org\/export\/embed\.html\?bbox=[-\d.,]+&layer=mapnik&marker=51\.5055,-0\.0754$/,
    );
    expect(osmMapAddress("51.5055, -0.0754", 15)).toMatch(/marker=51\.5055,-0\.0754$/);
    // Addresses would need OpenStreetMap's search, and only its own maps are shown.
    expect(osmMapAddress("1 Main St, Springfield", 15)).toBeUndefined();
    expect(osmMapAddress("https://evil.example/export/embed.html?bbox=1,2,3,4", 15)).toBeUndefined();
    expect(osmMapAddress("51.5, 200", 15)).toBeUndefined();
    const html = await render("map", { service: "openstreetmap", query: "51.5055, -0.0754" });
    expect(html).toContain("openstreetmap.org/export/embed.html");
  });

  it("links to the other pages in the page's part of the menu, or a submenu page's own pages", async () => {
    const links = (html: string) => [...html.matchAll(/<a [^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/g)].map((m) => m[2]);
    expect(links(await render("section-links", {}, "/parish-life/groups"))).toEqual(["Ministries", "Groups"]);
    const choir = await render("section-links", {}, "/parish-life/ministries/choir");
    expect(links(choir)).toEqual(["Choir", "Ushers"]);
    const current = [...choir.matchAll(/<a [^>]*aria-current="page"[^>]*>([^<]+)<\/a>/g)].map((m) => m[1]);
    expect(current).toEqual(["Choir"]);
  });

  it("gives the slideshow a stop button, and hides pictures without a description from screen readers", async () => {
    const html = await render("slideshow-hero", {
      slides: [
        { image: "/media/a.jpg", alt: "The church at dawn" },
        { image: "/media/b.jpg", alt: "" },
      ],
    });
    expect(html).toContain(">Pause</button>");
    // A dot's button is bigger than the dot, which lights up wherever the pointer is on the button.
    expect(html).toMatch(/<button [^>]*class="group [^"]*"[^>]*><span [^>]*class="[^"]*group-hover:bg-white\/70/);
    expect(html).toContain('alt="The church at dawn"');
    expect(html).toMatch(
      /<img[^>]*aria-hidden="true"[^>]*src="\/media\/b.jpg"|<img[^>]*src="\/media\/b.jpg"[^>]*aria-hidden="true"/,
    );
    // The first picture is what visitors wait for, and the ones that show later come after everything else.
    const [first, second] = html.match(/<img [^>]*>/g) ?? [];
    expect(first).not.toMatch(/loading=|fetchPriority="low"/);
    expect(second).toMatch(/loading="lazy"[^>]*fetchPriority="low"|fetchPriority="low"[^>]*loading="lazy"/);
  });

  it("names each social network for screen readers", async () => {
    const html = await render("social-links", {
      links: [{ network: "youtube", href: "https://youtube.example/@parish" }],
    });
    expect(html).toContain('<span class="sr-only">YouTube</span>');
  });
});

describe("people, numbers, timelines, countdowns, and comments", () => {
  const base = siteSettingsSchema.parse({
    version: 1,
    title: "St. Joseph",
    language: "en",
    timeZone: "America/Chicago",
  });
  const render = async (name: string, props: Record<string, unknown>, settings = base) => {
    const block = (await import(`../site/blocks/installed/${name}/block.tsx`)).default as ComponentConfig;
    const html = await createPageRenderer({ blocks: { [name]: block } })(
      {
        settings,
        menus: {},
        header: { version: 1, data: { root: {}, content: [] } },
        footer: { version: 1, data: { root: {}, content: [] } },
        pages: [],
        collections: [],
        customCss: "",
      },
      {
        path: "/news/fair",
        file: "content/pages/news/fair.json",
        content: {
          version: 1,
          data: { root: { props: {} }, content: [{ type: name, props: { id: "b", ...block.defaultProps, ...props } }] },
        },
      },
    );
    return html.slice(html.indexOf("<main"), html.indexOf("</main>"));
  };

  it("says what kind of notice it is in words, but not on one saved before it had them", async () => {
    const notice = (await import("../site/blocks/installed/shadcn-notice/block.js")).default as ComponentConfig;
    const { kindWords: _words, ...saved } = notice.defaultProps as Record<string, unknown>;
    const fresh = await render("shadcn-notice", { kind: "warning", title: "Horarios de Navidad" });
    expect(fresh).toContain("Warning: </span>Horarios de Navidad");
    // Without its words, a notice saved earlier gets no English ones on a site in another language.
    const html = await createPageRenderer({ blocks: { "shadcn-notice": notice } })(
      {
        settings: { ...base, language: "es" },
        menus: {},
        header: { version: 1, data: { root: {}, content: [] } },
        footer: { version: 1, data: { root: {}, content: [] } },
        pages: [],
        collections: [],
        customCss: "",
      },
      {
        path: "/",
        file: "content/pages/index.json",
        content: {
          version: 1,
          data: {
            root: { props: {} },
            content: [
              { type: "shadcn-notice", props: { id: "n", ...saved, kind: "warning", title: "Horarios de Navidad" } },
            ],
          },
        },
      },
    );
    expect(html).toContain("Horarios de Navidad");
    expect(html).not.toContain("Warning");
    expect(html).not.toContain("gf-shadcn-notice-kind");
  });

  it("puts people's names a level under the heading, with their photos hidden from screen readers", async () => {
    const people = [
      { photo: "/media/ann.jpg", name: "Ann Lee", role: "Secretary", bio: "", email: "ann@example.org", link: "" },
    ];
    const html = await render("people", { people });
    expect(html).toMatch(/<h2 [^>]*>Our team<\/h2>/);
    expect(html).toMatch(/<h3 [^>]*>Ann Lee<\/h3>/);
    expect(html).toMatch(/<img (?=[^>]*alt="")(?=[^>]*aria-hidden="true")[^>]*src="\/media\/ann.jpg"/);
    expect(html).toContain('href="mailto:ann@example.org"');
    expect(await render("people", { people, heading: "" })).toMatch(/<h2 [^>]*>Ann Lee<\/h2>/);
  });

  it("names whose each logo is, and shows nothing to visitors without any", async () => {
    const html = await render("logos", { logos: [{ image: "/media/diocese.png", name: "The diocese", link: "" }] });
    expect(html).toMatch(/<img [^>]*alt="The diocese"/);
    expect(await render("logos", {})).not.toContain("gf-logos");
  });

  it("gives each number the words it counts as its term", async () => {
    const html = await render("numbers", {});
    expect(html).toMatch(/<dt [^>]*>Members<\/dt><dd [^>]*>1,200<\/dd>/);
  });

  it("lists a timeline's moments in order", async () => {
    const html = await render("timeline", {});
    expect(html).toMatch(/<ol [^>]*>.*2010.*Getting started.*2018.*2025.*<\/ol>/s);
    expect(html).toMatch(/<h3 [^>]*>Opening our new space<\/h3>/);
  });

  it("keeps wrapped Tabs inside their container, hides empty Carousel on live pages, and gives Notices role note", async () => {
    const tabs = await render("shadcn-tabs", {});
    expect(tabs).toContain("h-auto min-h-9 flex-wrap");
    const emptyCarousel = await render("shadcn-carousel", { slides: [{ image: "", alt: "", caption: "" }] });
    expect(emptyCarousel).not.toContain("gf-shadcn-carousel");
    // Its later slides are asked for with the page, though last, so none slides in empty.
    const slides = ["a", "b"].map((name) => ({ image: `/media/${name}.jpg`, alt: "", caption: "" }));
    const carousel = await render("shadcn-carousel", { slides });
    expect(carousel).toMatch(/<img [^>]*src="\/media\/b\.jpg"/);
    const later = /<img [^>]*src="\/media\/b\.jpg"[^>]*>/.exec(carousel)?.[0];
    expect(later).toContain('fetchPriority="low"');
    expect(later).not.toContain("loading=");
    const infoNotice = await render("shadcn-notice", { kind: "info", title: "Note", text: "<p>Hi</p>" });
    expect(infoNotice).toContain('role="note"');
    const urgentNotice = await render("shadcn-notice", { kind: "urgent", title: "Closed", text: "<p>Today</p>" });
    expect(urgentNotice).toContain('role="note"');
    const cards = await render("shadcn-cards", { title: "Features" });
    expect(cards).toMatch(/<h3[^>]*>First<\/h3>/);
    const panel = await render("panel", { title: "Info" });
    expect(panel).toContain("border-border");
  });

  it("counts down to a moment in the site's time zone, saying when it is before it starts counting", async () => {
    const { countdownInstant } = await import("../site/blocks/installed/countdown/block.js");
    expect(countdownInstant("2027-12-24", "18:00", "America/Chicago")?.toISOString()).toBe("2027-12-25T00:00:00.000Z");
    expect(countdownInstant("2027-12-24", "", "America/Chicago")?.toISOString()).toBe("2027-12-24T06:00:00.000Z");
    expect(countdownInstant("24/12/2027", "18:00", "America/Chicago")).toBeUndefined();
    expect(countdownInstant("2027-12-24", "6pm", "America/Chicago")).toBeUndefined();
    const { pauseWords } = await import("../site/blocks/installed/countdown/block.js");
    // A countdown saved before its pause button had words gets them in the page's language, where there are some.
    expect(pauseWords("es-MX")).toEqual({ pause: "Pausar la cuenta atrás", resume: "Reanudar la cuenta atrás" });
    expect(pauseWords("fr")).toEqual({ pause: "Pause countdown", resume: "Resume countdown" });
    expect(pauseWords(undefined).pause).toBe("Pause countdown");
    const future = await render("countdown", { date: "2099-12-24", time: "18:00" });
    expect(future).toContain('<time dateTime="2099-12-25T00:00:00.000Z"');
    expect(future).toContain("Thursday, December 24, 2099 at 6:00");
    const past = await render("countdown", { date: "2000-12-24", time: "18:00" });
    expect(past).toContain(">It&#x27;s here!</p>");
    expect(past).not.toContain("<time");
    expect(await render("countdown", {})).not.toContain("gf-countdown");
  });

  it("reads Giscus's code, and loads Giscus only on the built site, waiting for visitors that are asked", async () => {
    const { giscusSettings } = await import("../site/blocks/installed/comments/block.js");
    const code = `<script src="https://giscus.app/client.js"
        data-repo="stjoseph/website" data-repo-id="R_kgDOabc123" data-category="Comments"
        data-category-id="DIC_kwDOabc123" data-mapping="pathname" crossorigin="anonymous" async></script>`;
    expect(giscusSettings(code)).toEqual({
      repo: "stjoseph/website",
      repoId: "R_kgDOabc123",
      category: "Comments",
      categoryId: "DIC_kwDOabc123",
    });
    expect(giscusSettings(code.replace("stjoseph/website", "stjoseph/web site"))).toBeUndefined();
    expect(giscusSettings("<p>Hi</p>")).toBeUndefined();
    // Without consent, the island loads Giscus's script once the page has loaded.
    expect(await render("comments", { code })).toContain('<div class="giscus gf-comments-frame w-full"></div>');
    expect(await render("comments", {})).not.toContain("gf-comments");
    // Without code, it shows where Site Settings says comments are kept.
    const kept = siteSettingsSchema.parse({
      ...base,
      comments: {
        repo: "stjoseph/comments",
        repoId: "R_kgDOdef456",
        category: "Announcements",
        categoryId: "DIC_kwDOdef456",
      },
    });
    expect(await render("comments", {}, kept)).toContain('<div class="giscus gf-comments-frame w-full"></div>');
    // Code that isn't Giscus's never falls back to the setting, so a mistake shows in the editor.
    expect(await render("comments", { code: "<p>Hi</p>" }, kept)).not.toContain("gf-comments");
    // A site that asks keeps it in a template until the visitor agrees.
    const asking = siteSettingsSchema.parse({ ...base, consent: {} });
    const held = await render("comments", { code: code.replace("Comments", "Q&A") }, asking);
    expect(held).toMatch(
      /<template data-gf-consent-code="body"><script src="https:\/\/giscus.app\/client.js" crossorigin="anonymous" async data-repo="stjoseph\/website" data-repo-id="R_kgDOabc123" data-category="Q&amp;A" [^<]*data-mapping="pathname" [^<]*data-lang="en"[^<]*><\/script><\/template>/,
    );
    expect(held.replace(/<template[\s\S]*?<\/template>/g, "")).not.toContain('giscus.app/client.js"');
    expect(held).toContain("This comes from giscus.app");
  });

  it("shows Disqus's comments from its code or Site settings, by the page's address", async () => {
    const { disqusLoader } = await import("../site/blocks/installed/comments/block.js");
    const code = `<div id="disqus_thread"></div><script>(function() { var d = document, s = d.createElement('script');
      s.src = 'https://stjoseph.disqus.com/embed.js'; (d.head || d.body).appendChild(s); })();</script>`;
    expect(await render("comments", { code })).toContain(
      '<div id="disqus_thread" class="gf-comments-frame w-full"></div>',
    );
    const kept = siteSettingsSchema.parse({
      ...base,
      url: "https://stjoseph.example/",
      comments: { disqus: "stjoseph" },
    });
    expect(await render("comments", {}, kept)).toContain('id="disqus_thread"');
    // A site that asks holds the script that loads Disqus until the visitor agrees.
    const held = await render(
      "comments",
      {},
      { ...kept, consent: siteSettingsSchema.parse({ ...base, consent: {} }).consent },
    );
    expect(held).toContain(
      `<template data-gf-consent-code="body"><script>${disqusLoader({
        script: "https://stjoseph.disqus.com/embed.js",
        identifier: "/news/fair",
        url: "https://stjoseph.example/news/fair",
      })}</script></template>`,
    );
    expect(held).toContain("This comes from disqus.com");
    expect(held.replace(/<template[\s\S]*?<\/template>/g, "")).not.toContain("embed.js");
    // Nothing in the page's address can end the script.
    expect(disqusLoader({ script: "https://a.disqus.com/embed.js", identifier: "/</script>" })).not.toContain("</");
    expect(disqusLoader({ script: "https://a.disqus.com/embed.js" })).toContain(
      "this.page.identifier=location.pathname",
    );
  });

  it("offers Giscus's reactions and box for writing only for Giscus's comments", async () => {
    const block = (await import("../site/blocks/installed/comments/block.js")).default as ComponentConfig;
    const fields = async (code: string, comments?: unknown) =>
      Object.keys(
        (await block.resolveFields?.(
          { props: { ...block.defaultProps, code } } as never,
          {
            fields: block.fields,
            metadata: { site: siteSettingsSchema.parse({ ...base, ...(comments ? { comments } : {}) }) },
          } as never,
        )) ?? {},
      );
    const giscus = `<script src="https://giscus.app/client.js" data-repo="stjoseph/website" data-repo-id="R_kgDOabc123"
      data-category="Comments" data-category-id="DIC_kwDOabc123"></script>`;
    expect(await fields(giscus)).toEqual(["heading", "code", "reactions", "input", "className"]);
    expect(await fields("", { disqus: "stjoseph" })).toEqual(["heading", "code", "className"]);
    expect(await fields("https://comments.example.org")).toEqual(["heading", "code", "className"]);
    // Code for another service wins over Site settings' Giscus.
    const kept = {
      repo: "stjoseph/comments",
      repoId: "R_kgDOdef456",
      category: "Announcements",
      categoryId: "DIC_kw1",
    };
    expect(await fields("", kept)).toContain("reactions");
    expect(await fields("stjoseph", kept)).not.toContain("reactions");
  });

  it("shows Garrul's comments from the owner's own Worker, named by the page's address", async () => {
    const code = `<div id="garrul" data-slug="my-post-slug" data-api="https://comments.example.org"></div>
<script src="https://comments.example.org/embed.js" defer></script>`;
    const kept = siteSettingsSchema.parse({
      ...base,
      url: "https://stjoseph.example/",
      comments: { garrul: "https://comments.example.org" },
    });
    const shown = await render("comments", { code }, kept);
    expect(shown).toContain(
      '<div id="garrul" class="gf-comments-frame w-full" data-api="https://comments.example.org" data-slug="/news/fair" data-url="https://stjoseph.example/news/fair" data-lang="en" data-theme="light"></div>',
    );
    // Garrul's script comes from its address, so a block's code, which any editor can change, names only the owners'.
    expect(await render("comments", { code })).not.toContain("comments.example.org");
    const other = await render("comments", { code: "https://elsewhere.example" }, kept);
    expect(other).not.toContain("elsewhere.example");
    expect(other).not.toContain("<script");
    expect(await render("comments", {}, kept)).toContain('data-url="https://stjoseph.example/news/fair"');
    const held = await render(
      "comments",
      {},
      {
        ...kept,
        consent: siteSettingsSchema.parse({ ...base, consent: {} }).consent,
      },
    );
    expect(held).toContain(
      '<template data-gf-consent-code="body"><script src="https://comments.example.org/embed.js" async></script></template>',
    );
    expect(held).toContain("This comes from comments.example.org");
  });
});
