import {
  CODE_THEMES,
  type Collection,
  collectionFileSchema,
  type Entry,
  type Page,
  type SiteContent,
  siteSettingsSchema,
  THEME_LAYOUT_BLOCKS,
  THEME_LOADED_PROPS,
} from "@goodfellow-cms/core";
import { blockIcon, blockKeywords, createPuckConfig, SiteProvider } from "@goodfellow-cms/react";
import { createPageRenderer } from "@goodfellow-cms/react/server";
import type { Field, Fields } from "@puckeditor/core";
import type { ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { CODE_THEME_LOADERS } from "./highlight.js";
import { BLOCK_ICONS, BLOCK_KEYWORDS, blocks, categories, listedEntries } from "./index.js";

const renderPage = createPageRenderer({ blocks, categories });

const events: Collection = {
  id: "events",
  file: "content/collections/events/_collection.json",
  settings: collectionFileSchema.parse({
    version: 1,
    name: "Events",
    entryName: "Event",
    path: "/events/{slug}",
    fields: [
      { name: "title", label: "Title", type: "text" },
      { name: "date", label: "Date", type: "date" },
      { name: "photo", label: "Photo", type: "image" },
      { name: "summary", label: "Summary", type: "textarea" },
      { name: "body", label: "Text", type: "richtext" },
    ],
    sort: { field: "date", order: "asc" },
    template: {
      root: { props: { title: "{title}" } },
      content: [
        { type: "EntryField", props: { id: "t", field: "title", style: "title", className: "" } },
        { type: "EntryField", props: { id: "d", field: "date", style: "small", className: "" } },
        { type: "EntryField", props: { id: "b", field: "body", style: "text", className: "" } },
        { type: "EntryField", props: { id: "p", field: "photo", style: "text", className: "" } },
      ],
    },
  }),
  entries: [
    ["picnic", "Parish picnic", "2026-07-12", "Food & games"],
    ["fish-fry", "Fish fry", "2026-03-06", ""],
    ["undated", "Undated", undefined, ""],
  ].map(([slug, title, date, summary]) => ({
    collection: "events",
    slug: slug as string,
    file: `content/collections/events/${slug}.json`,
    path: `/events/${slug}`,
    content: {
      version: 1,
      fields: {
        title,
        ...(date && { date }),
        summary,
        body: "<p>Join us <script>alert(1)</script></p>",
        ...(slug === "picnic" && { photo: "/media/picnic.jpg" }),
      },
    },
  })),
};

const content: SiteContent = {
  settings: siteSettingsSchema.parse({
    version: 1,
    title: "St. Joseph",
    logo: { src: "/media/logo.svg", alt: "Logo" },
  }),
  menus: {
    main: [
      { label: "Home", href: "/" },
      { label: "About", href: "/about", children: [{ label: "Staff", href: "/about/staff" }] },
    ],
  },
  header: { version: 1, data: { root: {}, content: [] } },
  footer: { version: 1, data: { root: {}, content: [] } },
  pages: [],
  collections: [events],
  customCss: "",
};

function render(blocksData: unknown[], path = "/about/staff") {
  const page = {
    path,
    file: "",
    content: { version: 1, data: { root: { props: {} }, content: blocksData } },
  } as Page;
  return renderPage(content, page).then((html) => html.slice(html.indexOf("<main"), html.indexOf("</main>")));
}

describe("built-in blocks", () => {
  it("lists every block in a category", () => {
    const categorized = Object.values(categories).flatMap((category) => category.components);
    expect(categorized.sort()).toEqual(Object.keys(blocks).sort());
  });

  it("gives every block other words to find it by in the block list, lowercase", () => {
    for (const [name, block] of Object.entries(blocks)) {
      const keywords = blockKeywords(block) ?? [];
      expect(keywords.length, name).toBeGreaterThan(0);
      for (const keyword of keywords) expect(keyword, name).toBe(keyword.toLowerCase());
    }
    expect(Object.keys(BLOCK_KEYWORDS).sort()).toEqual(Object.keys(blocks).sort());
  });

  it("gives every block an icon for the block list", () => {
    for (const [name, block] of Object.entries(blocks)) {
      expect(blockIcon(block)?.length, name).toBeGreaterThan(0);
    }
    expect(Object.keys(BLOCK_ICONS).sort()).toEqual(Object.keys(blocks).sort());
  });

  it("renders a section with nested columns and applies CSS classes to the block itself", async () => {
    const html = await render([
      {
        type: "Section",
        props: {
          id: "s",
          width: "narrow",
          padding: "lg",
          background: "primary",
          backgroundImage: "",
          className: "hero",
          content: [
            {
              type: "Grid",
              props: {
                id: "g",
                columns: "3",
                gap: "sm",
                className: "",
                items: [
                  {
                    type: "Heading",
                    props: { id: "h", text: "Hi", level: "h1", align: "center", className: "text-red-500" },
                  },
                ],
              },
            },
          ],
        },
      },
    ]);

    expect(html).toContain('<section class="gf-section py-20 gf-on-primary bg-primary text-primary-foreground hero">');
    expect(html).toContain('class="gf-section-content mx-auto w-full px-4 max-w-2xl"');
    expect(html).toContain('class="gf-columns grid grid-cols-1 md:grid-cols-3 gap-3"');
    expect(html).toMatch(/<h1 class="[^"]*text-center text-red-500" id="hi">Hi<\/h1>/);
    expect(html).not.toContain('<div class="hero"');
  });

  it("writes a section's background as CSS reads it back, and leaves out one with a control character", async () => {
    const section = (backgroundImage: string, className = "") => ({
      type: "Section",
      props: { id: "s", width: "wide", padding: "md", background: "none", backgroundImage, className, content: [] },
    });
    const html = await render([section('/media/a"b\\c.jpg', "bg-fixed")]);
    // A quote and a backslash escaped as CSS reads them, which React writes into the attribute as &quot;.
    expect(html).toContain("background-image:url(&quot;/media/a\\&quot;b\\\\c.jpg&quot;)");
    // CSS reads JSON's \r as the letter r, and \b and \f as hexadecimal numbers, and the URL parser drops tabs and
    // line breaks, so an address holding one shows no picture rather than another than the one it names.
    for (const address of ["https://fonts.gst\ratic.com/p.png", "https://x\ba.tracker.example/p", "/media/a\tb.jpg"]) {
      for (const className of ["", "bg-fixed"]) {
        const shown = await render([section(address, className)]);
        expect(shown, JSON.stringify(address)).not.toContain("background-image");
        expect(shown).not.toContain("bg-cover");
        expect(shown).not.toContain("<img");
      }
    }
  });

  it("renders a menu from site data and marks the current page", async () => {
    const html = await render([
      { type: "Menu", props: { id: "m", menu: "main", orientation: "horizontal", className: "" } },
    ]);
    expect(html).toContain('<nav aria-label="main" class="gf-menu" data-gf-menu="">');
    // The current page's section, and the page itself, which is the current one.
    expect(html).toMatch(/href="\/about\/" class="[^"]*data-current:font-semibold" data-current="">/);
    expect(html).toMatch(/href="\/about\/staff\/" class="[^"]*" data-current="" aria-current="page">/);
    expect(html).not.toMatch(/href="\/" class="[^"]*" data-current/);
  });

  it("shows a submenu link's own pages as another level, and a bar of a theme color", async () => {
    const saved = content.pages;
    const page = (path: string, title: string) =>
      ({ path, file: "", content: { version: 1, data: { root: { props: { title } }, content: [] } } }) as Page;
    content.pages = [
      page("/about/staff", "Staff"),
      page("/about/staff/pastor", "Our pastor"),
      page("/about/staff/deacons", "Deacons"),
    ];
    try {
      const props = { id: "m", menu: "main", orientation: "horizontal", className: "" };
      const plain = await render([{ type: "Menu", props }]);
      expect(plain).not.toContain("Our pastor");
      const html = await render(
        [{ type: "Menu", props: { ...props, colors: "primary", subpages: true } }],
        "/about/staff/pastor",
      );
      expect(html).toContain(
        '<nav aria-label="main" class="gf-menu bg-primary text-primary-foreground" data-gf-menu="">',
      );
      expect(html).toMatch(/href="\/about\/staff\/deacons\/" class="[^"]*">Deacons<\/a>/);
      expect(html).toMatch(
        /href="\/about\/staff\/pastor\/" class="[^"]*" data-current="" aria-current="page">Our pastor/,
      );
      // "About" is the last item, so its submenu opens leftwards, and its pages too.
      expect(html).toMatch(/class="gf-menu-submenu [^"]*bg-primary\/90[^"]* right-0"/);
      expect(html).toMatch(/class="gf-menu-submenu [^"]*right-full"/);
    } finally {
      content.pages = saved;
    }
  });

  it("shows every level behind a menu button below the breakpoint chosen, and the links above it", async () => {
    const saved = content.pages;
    const page = (path: string, title: string) =>
      ({ path, file: "", content: { version: 1, data: { root: { props: { title } }, content: [] } } }) as Page;
    content.pages = [page("/about/staff", "Staff"), page("/about/staff/pastor", "Our pastor")];
    try {
      const props = { id: "m", menu: "main", orientation: "horizontal", subpages: true, className: "" };
      const plain = await render([{ type: "Menu", props }]);
      expect(plain).not.toContain("<details");

      const html = await render([{ type: "Menu", props: { ...props, menuButton: "md", buttonLabel: "Site menu" } }]);
      expect(html).toMatch(/<details class="gf-menu-toggle group\/menu relative md:hidden">/);
      expect(html).toContain('<span class="sr-only">Site menu</span>');
      // The panel lists the submenu's link and the page under it, which a tap couldn't open.
      const panel = html.slice(html.indexOf("gf-menu-panel"), html.indexOf("</details>"));
      expect(panel).toContain(">About</a>");
      expect(panel).toMatch(/href="\/about\/staff\/" class="[^"]*" data-current="" aria-current="page">Staff/);
      expect(panel).toContain(">Our pastor</a>");
      expect(html).toMatch(/<ul class="gf-menu-list [^"]*max-md:hidden">/);

      const always = await render([{ type: "Menu", props: { ...props, menuButton: "always" } }]);
      expect(always).toMatch(/<details class="gf-menu-toggle group\/menu relative">/);
      expect(always).toContain('<span class="sr-only">Menu</span>');
      // A long panel scrolls, since a header that stays in view leaves what's below the screen out of reach.
      expect(always).toMatch(/class="gf-menu-panel [^"]*max-h-\[calc\(100dvh-7rem\)\] overflow-y-auto/);
      expect(always).not.toContain("max-md:hidden");
      expect(always.match(/class="gf-menu-list/g)).toHaveLength(1);
    } finally {
      content.pages = saved;
    }
  });

  it("opens submenus with an arrow beside their link too, for touch screens and the keyboard", async () => {
    const saved = content.pages;
    const page = (path: string, title: string) =>
      ({ path, file: "", content: { version: 1, data: { root: { props: { title } }, content: [] } } }) as Page;
    content.pages = [page("/about/staff", "Staff"), page("/about/staff/pastor", "Our pastor")];
    try {
      const props = { id: "m", menu: "main", orientation: "horizontal", subpages: true, className: "" };
      const html = await render([{ type: "Menu", props }]);
      // Named by its link, and closed until it's pressed, with what it opens right after it, as styles.css needs.
      expect(html).toMatch(
        /<a href="\/about\/"[^>]*>About<\/a><button type="button" aria-label="About" aria-expanded="false" class="gf-menu-submenu-button [^"]*" data-gf-submenu-button=""><svg .*?<\/svg><\/button><ul data-gf-submenu="" class="gf-menu-submenu /,
      );
      expect(html).toMatch(/<button type="button" aria-label="Staff"[^>]*>.*?<\/button><ul data-gf-submenu=""/);
      expect(html.match(/<button/g)).toHaveLength(2);
      // Its menu's words say what it's for, around its link's name, whatever that has in it.
      const named = await render([{ type: "Menu", props: { ...props, submenuLabel: "Más de {label}" } }]);
      expect(named).toContain('aria-label="Más de About"');
      expect(named).toContain('aria-label="Más de Staff"');
      const nameless = await render([{ type: "Menu", props: { ...props, submenuLabel: "More" } }]);
      expect(nameless).toContain('aria-label="About"');
      // The script comes with it, and with no menu that has nothing to open.
      const whole = await renderPage(content, {
        ...page("/", "Home"),
        content: { version: 1, data: { root: { props: {} }, content: [{ type: "Menu", props }] } },
      } as Page);
      expect(whole).toContain("__gfMenu");
      const down = await render([{ type: "Menu", props: { ...props, orientation: "vertical" } }]);
      expect(down).toContain("Our pastor");
      expect(down).not.toMatch(/<button|data-gf-submenu/);
    } finally {
      content.pages = saved;
    }
  });

  it("renders nothing for a menu that doesn't exist", async () => {
    const html = await render([
      { type: "Menu", props: { id: "m", menu: "missing", orientation: "horizontal", className: "" } },
    ]);
    expect(html).not.toContain("<nav");
  });

  it("shows the site logo and name", async () => {
    const html = await render([{ type: "SiteBrand", props: { id: "b", show: "both", className: "" } }]);
    // Beside the name, the logo is only decoration.
    expect(html).toContain(
      '<img src="/media/logo.svg" alt="" aria-hidden="true" class="gf-site-brand-logo h-10 w-auto"/><span class="gf-site-brand-name">St. Joseph</span>',
    );
  });

  it("shows the dark logo in dark mode, only where the site has dark mode", async () => {
    const saved = content.settings;
    const logo = { src: "/media/logo.svg", alt: "Logo", darkSrc: "/media/logo-light.svg" };
    content.settings = { ...saved, logo };
    try {
      const brand = [{ type: "SiteBrand", props: { id: "b", show: "logo", className: "" } }];
      // Without dark mode, the dark logo is kept but not shown.
      expect(await render(brand)).not.toContain("logo-light.svg");
      content.settings = { ...saved, logo, theme: { ...saved.theme, darkMode: true } };
      const html = await render(brand);
      expect(html).toContain(
        '<img src="/media/logo.svg" alt="Logo" class="gf-site-brand-logo h-10 w-auto dark:hidden"/>',
      );
      expect(html).toContain(
        '<img src="/media/logo-light.svg" alt="Logo" class="gf-site-brand-logo h-10 w-auto hidden dark:block"/>',
      );
    } finally {
      content.settings = saved;
    }
  });

  it("draws a code block's focus inside it, since the box around the code hides what's outside it", async () => {
    const code = { id: "c", code: "let a = 1;", language: "javascript", title: "", copyLabel: "", className: "" };
    const html = await render([{ type: "Code", props: { ...code, colors: "page" } }]);
    expect(html).toMatch(/<div tabindex="0"[^>]* class="[^"]*focus-visible:-outline-offset-2[^"]*"/);
  });

  it("draws a code block's focus over the code, in the text's and background's colors, which the code's own colors can match", async () => {
    const code = { id: "c", code: "let a = 1;", language: "javascript", title: "", copyLabel: "", className: "" };
    const html = await render([{ type: "Code", props: { ...code, colors: "page" } }]);
    const scroller = html.match(/<div tabindex="0"[^>]* class="([^"]*)"/)?.[1]?.split(" ") ?? [];
    expect(scroller).toContain("focus-visible:outline-transparent");
    expect(scroller).toContain("focus-visible:shadow-none");
    // The code's <pre> can have a background of its own, which would cover a shadow on the box it scrolls in.
    const figure =
      html
        .match(/<figure class="([^"]*)"/)?.[1]
        ?.replaceAll("&gt;", ">")
        .split(" ") ?? [];
    expect(figure).toEqual(expect.arrayContaining(["after:pointer-events-none", "after:absolute", "after:inset-0"]));
    expect(figure).toContain(
      "has-[>div:focus-visible]:after:shadow-[inset_0_0_0_2px_var(--color-foreground),inset_0_0_0_4px_var(--color-background)]",
    );
  });

  it("colors code like the page by default, with Shiki's dark colors on sites with dark mode", async () => {
    const code = { id: "c", code: "let a = 1;", language: "javascript", title: "", copyLabel: "", className: "" };
    const light = await render([{ type: "Code", props: { ...code, colors: "page" } }]);
    expect(light).toContain('class="shiki github-light"');
    expect(light).not.toContain("--shiki-dark:");
    const saved = content.settings;
    content.settings = { ...saved, theme: { ...saved.theme, darkMode: true } };
    try {
      const page = await render([{ type: "Code", props: { ...code, colors: "page" } }]);
      expect(page).toContain('class="shiki shiki-themes github-light github-dark"');
      expect(page).toContain("--shiki-dark:");
    } finally {
      content.settings = saved;
    }
    const dark = await render([{ type: "Code", props: { ...code, colors: "dark" } }]);
    expect(dark).toContain('class="shiki github-dark"');
    expect(dark).not.toContain("--shiki-dark:");
    expect(blocks.Code.defaultProps?.colors).toBe("page");
  });

  it("renders only HTML it made, never what a page's file says it highlighted or rendered", async () => {
    const settings = siteSettingsSchema.parse({ version: 1, title: "Test" });
    const puck = { isEditing: false, renderDropZone: () => null, dragRef: null, metadata: {} };
    const evil = '<img src="x" onerror="alert(1)">';
    const code = renderToStaticMarkup(
      <SiteProvider value={{ settings, menus: {}, path: "/", collections: [] }}>
        {blocks.Code.render({
          id: "c",
          code: "<b>let a</b>",
          language: "javascript",
          title: "",
          colors: "page",
          copyLabel: "",
          className: "",
          html: evil,
          puck,
          editMode: false,
        } as never)}
      </SiteProvider>,
    );
    expect(code).not.toContain("onerror");
    expect(code).toContain(
      '<pre data-language="javascript"><code class="language-javascript">&#60;b&#62;let a&#60;/b&#62;</code></pre>',
    );
    // What resolveData highlights is shown.
    const resolved = await render([
      { type: "Code", props: { id: "c", code: "let a = 1;", language: "javascript", title: "", colors: "page" } },
    ]);
    expect(resolved).toContain('class="shiki github-light"');

    const entry = events.entries[0] as Entry;
    const markdown = (parts: unknown) =>
      renderToStaticMarkup(
        <SiteProvider
          value={{ settings, menus: {}, path: entry.path ?? "/", collections: [events], collection: events, entry }}
        >
          {blocks.EntryField.render({
            id: "b",
            field: "summary",
            style: "text",
            copyLabel: "",
            className: "",
            markdown: parts,
            puck,
            editMode: false,
          } as never)}
        </SiteProvider>,
      );
    const shown = markdown([{ kind: "html", html: evil }]);
    expect(shown).not.toContain("onerror");
    // The Markdown itself, made again without highlighting.
    expect(shown).toContain("Food &amp; games");
    // Made again, its links are as preparing the page leaves them: canonical, and under the base path.
    const linking = {
      ...entry,
      content: { ...entry.content, fields: { ...entry.content.fields, summary: "[guide](/docs/install)" } },
    };
    const relinked = renderToStaticMarkup(
      <SiteProvider
        value={{
          settings,
          menus: {},
          path: "/",
          collections: [events],
          collection: events,
          entry: linking,
          base: "/site/",
        }}
      >
        {blocks.EntryField.render({
          id: "b",
          field: "summary",
          style: "text",
          copyLabel: "",
          className: "",
          markdown: [{ kind: "html", html: evil }],
          puck,
          editMode: false,
        } as never)}
      </SiteProvider>,
    );
    expect(relinked).toContain('href="/site/docs/install/"');
  });

  it("shows the Dark mode switch only on sites with dark mode, as a switch or a menu", async () => {
    const props = { ...blocks.DarkModeSwitch.defaultProps, id: "s" };
    expect(await render([{ type: "DarkModeSwitch", props }])).not.toContain('role="switch"');
    const saved = content.settings;
    content.settings = { ...saved, theme: { ...saved.theme, darkMode: true } };
    try {
      const toggle = await render([{ type: "DarkModeSwitch", props }]);
      expect(toggle).toMatch(/<button type="button" role="switch" aria-checked="false" aria-label="Dark mode"/);
      expect(toggle).not.toContain(">Light</span>");
      const labelled = await render([{ type: "DarkModeSwitch", props: { ...props, labels: "show" } }]);
      expect(labelled).toContain(">Light</span>");
      expect(labelled).toContain(">Dark</span>");
      const menu = await render([
        { type: "DarkModeSwitch", props: { ...props, display: "menu", systemLabel: "Like my phone" } },
      ]);
      expect(menu).toMatch(/<select aria-label="Dark mode"[^>]*>/);
      expect(menu).toContain('<option value="light">Light</option>');
      expect(menu).toContain('<option value="system" selected="">Like my phone</option>');
    } finally {
      content.settings = saved;
    }
  });

  it("shows the site's contact details, linking the phone number and email address", async () => {
    const saved = content.settings;
    content.settings = {
      ...saved,
      contact: { address: "1 Church Street\nAnytown", phone: "(555) 010-0100", email: "office@example.org" },
    };
    try {
      const html = await render([
        {
          type: "ContactDetails",
          props: { id: "c", address: true, phone: true, email: false, layout: "stacked", className: "" },
        },
      ]);
      expect(html).toContain(
        '<address class="gf-contact-address whitespace-pre-line not-italic">1 Church Street\nAnytown</address>',
      );
      expect(html).toContain('href="tel:5550100100"');
      expect(html).not.toContain("office@example.org");
    } finally {
      content.settings = saved;
    }
  });

  it("opens buttons in a new tab safely", async () => {
    const html = await render([
      {
        type: "Button",
        props: {
          id: "b",
          label: "Give",
          href: "https://example.org",
          variant: "primary",
          size: "md",
          newTab: true,
          className: "",
        },
      },
    ]);
    expect(html).toContain('target="_blank" rel="noopener noreferrer"');
  });

  it("hides images that are only decoration from screen readers", async () => {
    const image = (decorative: boolean) => ({
      type: "Image",
      props: {
        id: "i",
        src: "/media/border.svg",
        alt: "A border",
        decorative,
        caption: "",
        aspect: "auto",
        rounded: false,
        className: "",
      },
    });
    expect(await render([image(false)])).toContain('<img src="/media/border.svg" alt="A border"');
    expect(await render([image(true)])).toContain('<img src="/media/border.svg" alt="" aria-hidden="true"');
  });

  it("lists a collection's entries as cards linking to their pages", async () => {
    const html = await render([
      {
        type: "CollectionList",
        props: {
          id: "l",
          collection: "events",
          layout: "cards",
          columns: "3",
          imageField: "photo",
          dateField: "date",
          summaryField: "summary",
          order: "newest",
          show: "all",
          limit: 2,
          emptyText: "",
          className: "",
        },
      },
    ]);
    expect(html).toContain('<ul class="gf-collection-list-items grid gap-6 sm:grid-cols-2 lg:grid-cols-3">');
    expect(html.indexOf("Parish picnic")).toBeLessThan(html.indexOf("Fish fry"));
    expect(html).not.toContain("Undated");
    expect(html).toContain(
      '<img src="/media/picnic.jpg" alt="" aria-hidden="true" class="gf-card-image aspect-video w-full object-cover" fetchPriority="high"/>',
    );
    expect(html).toContain(
      '<time dateTime="2026-07-12" class="gf-card-date text-sm text-muted-foreground">July 12, 2026</time>',
    );
    expect(html).toContain(
      '<a href="/events/picnic/" class="after:absolute after:inset-0 hover:underline">Parish picnic</a>',
    );
    expect(html).toContain("Food &amp; games");
  });

  it("shows the empty text when nothing matches", async () => {
    const html = await render([
      {
        type: "CollectionList",
        props: {
          id: "l",
          collection: "events",
          layout: "list",
          columns: "3",
          imageField: "",
          dateField: "date",
          summaryField: "",
          order: "default",
          show: "upcoming",
          limit: 0,
          emptyText: "No events planned",
          className: "",
        },
      },
    ]);
    // Every event in the fixture is in the past.
    expect(html).toContain('<p class="gf-collection-list-empty text-muted-foreground">No events planned</p>');
  });

  it("tells editors why a list is empty: no entries yet, or none that fit its settings", () => {
    const shown = (collection: Collection) =>
      renderToStaticMarkup(
        <SiteProvider value={{ settings: content.settings, menus: {}, path: "/", collections: [collection] }}>
          {blocks.CollectionList.render({
            ...blocks.CollectionList.defaultProps,
            id: "l",
            collection: "events",
            dateField: "date",
            show: "upcoming",
            emptyText: "",
            puck: { isEditing: true, renderDropZone: () => null, dragRef: null, metadata: {} },
            editMode: false,
          } as never)}
        </SiteProvider>,
      );
    // Every event in the fixture is in the past.
    expect(shown(events)).toContain("None of the entries in Events fit this list&#x27;s settings right now.");
    expect(shown(events)).not.toContain("Add entries to Events");
    expect(shown({ ...events, entries: [] })).toContain("Add entries to Events and they&#x27;ll show here.");
  });

  it("filters and orders entries by date", () => {
    const options = { dateField: "date", order: "default", show: "upcoming", limit: 0 } as const;
    expect(listedEntries(events, options, "2026-05-01").map((e) => e.slug)).toEqual(["picnic"]);
    expect(listedEntries(events, { ...options, show: "past" }, "2026-05-01").map((e) => e.slug)).toEqual(["fish-fry"]);
    expect(listedEntries(events, { ...options, show: "all" }).map((e) => e.slug)).toEqual([
      "fish-fry",
      "picnic",
      "undated",
    ]);
    expect(listedEntries(events, { ...options, show: "all", order: "title" }).map((e) => e.slug)).toEqual([
      "fish-fry",
      "picnic",
      "undated",
    ]);
  });

  it("renders an entry's fields in its template, with rich text sanitized", async () => {
    const picnic = events.entries[0];
    const html = await renderPage(content, {
      path: "/events/picnic",
      file: picnic?.file ?? "",
      content: { version: 1, data: events.settings.template },
      entry: { collection: "events", slug: "picnic" },
    });
    const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
    expect(main).toMatch(/<h1 class="gf-entry-field text-4xl[^"]*">Parish picnic<\/h1>/);
    expect(main).toContain(
      '<p class="gf-entry-field text-sm text-muted-foreground"><time dateTime="2026-07-12">July 12, 2026</time></p>',
    );
    expect(main).toContain("Join us");
    expect(main).not.toContain("<script");
    expect(main).toContain(
      '<img src="/media/picnic.jpg" alt="Parish picnic" class="gf-entry-field w-full rounded-lg" fetchPriority="high"/>',
    );
  });

  it("highlights code when the page is built, escaping it", async () => {
    const html = await render([
      {
        type: "Code",
        props: {
          id: "c",
          code: '<b class="x">Hi</b>',
          language: "html",
          title: "index.html",
          colors: "dark",
          copyLabel: "Copy code",
          className: "",
        },
      },
    ]);
    expect(html).toContain('<pre class="shiki github-dark"');
    expect(html).toContain("&#x3C;");
    expect(html).not.toContain('<b class="x">');
    expect(html).toContain(">index.html</figcaption>");
    expect(html).toContain('aria-label="Copy code"');
  });

  it("colors code with the site's code themes, and its panel color when chosen", async () => {
    const code = { id: "c", code: "const a = 1;", language: "javascript", title: "", copyLabel: "", className: "" };
    const withTheme = (theme: object) =>
      renderPage({ ...content, settings: { ...content.settings, theme: { ...content.settings.theme, ...theme } } }, {
        path: "/",
        file: "",
        content: {
          version: 1,
          data: {
            root: { props: {} },
            content: [
              { type: "Code", props: { ...code, colors: "page" } },
              { type: "Code", props: { ...code, id: "d", colors: "dark" } },
            ],
          },
        },
      } as Page);
    const html = await withTheme({
      darkMode: true,
      code: { light: "everforest-light", dark: "everforest-dark", background: "site" },
    });
    expect(html).toMatch(
      /<pre class="shiki shiki-themes everforest-light everforest-dark" style="[^"]*background-color:var\(--muted\);--shiki-dark-bg:var\(--muted\)"/,
    );
    // Code that's always dark keeps its theme's background, which its colors are made for.
    expect(html).toMatch(/<pre class="shiki everforest-dark" style="background-color:#2d353b/);
    const plain = await withTheme({ code: { light: "vitesse-light" } });
    expect(plain).toMatch(/<pre class="shiki vitesse-light" style="background-color:#ffffff/);
  });

  it("ensures every highlighted token meets WCAG AA contrast against its background", async () => {
    const { contrastRatio, MINIMUM_CONTRAST } = await import("@goodfellow-cms/core");
    const { highlightCode, loadHighlighter } = await import("./highlight.js");
    const style = {
      light: "everforest-light" as const,
      dark: "everforest-dark" as const,
      siteBackground: true,
      darkMode: true,
      lightBackground: "#f5ece2",
      darkBackground: "#18241d",
    };
    const shiki = await loadHighlighter(style);
    const html = highlightCode(
      shiki,
      "npm create goodfellow@latest my-site -- -y\ncd my-site\nnpm run dev",
      "sh",
      "page",
      style,
    );
    for (const match of html.matchAll(/(?:^|[";])color:(#[0-9a-fA-F]{3,6})/g)) {
      expect(contrastRatio(match[1] ?? "", "#f5ece2")).toBeGreaterThanOrEqual(MINIMUM_CONTRAST);
    }
    for (const match of html.matchAll(/--shiki-dark:(#[0-9a-fA-F]{3,6})/g)) {
      expect(contrastRatio(match[1] ?? "", "#18241d")).toBeGreaterThanOrEqual(MINIMUM_CONTRAST);
    }
  });

  it("can load every code theme Site Settings offers", async () => {
    const names = [...Object.keys(CODE_THEMES.light), ...Object.keys(CODE_THEMES.dark)];
    expect(Object.keys(CODE_THEME_LOADERS).sort()).toEqual([...names].sort());
    for (const name of names) {
      const theme = (await CODE_THEME_LOADERS[name as keyof typeof CODE_THEME_LOADERS]()).default;
      expect(theme.name).toBe(name);
      expect(theme.type).toBe(name in CODE_THEMES.light ? "light" : "dark");
    }
  });

  it("renders a Markdown file's body: tables, heading ids, and highlighted code, with HTML shown as text", async () => {
    const docs: Collection = {
      id: "docs",
      file: "content/collections/docs/_collection.json",
      settings: collectionFileSchema.parse({
        version: 1,
        name: "Docs",
        entryName: "Page",
        path: "/docs/{slug}",
        fields: [
          { name: "title", label: "Title", type: "text" },
          { name: "body", label: "Text", type: "richtext" },
        ],
        markdown: { body: "body" },
        template: {
          root: { props: { title: "{title}" } },
          content: [
            {
              type: "EntryField",
              props: {
                id: "b",
                field: "body",
                style: "text",
                copyLabel: "Copy",
                copiedLabel: "Copied to the clipboard",
                codeLabel: "Shell command",
                tableLabel: "$'s & hosts",
                className: "",
              },
            },
          ],
        },
      }),
      entries: [
        {
          collection: "docs",
          slug: "install",
          file: "content/collections/docs/install.md",
          path: "/docs/install",
          content: {
            version: 1,
            fields: {
              title: "Install",
              body: '## Install it\n\nSee [the guide](/docs/install).\n\n```sh\nnpm i goodfellow\n```\n\n| Host | Free |\n|---|---|\n| GitLab | Yes |\n\n<script>alert(1)</script> [x](javascript:alert(1))\n\n- Then:\n\n  ```sh\n  npm start\n  ```\n\n![Shell](/media/shell.jpg)\n\n![Logo](/media/logo.svg "Our logo") ![Host](/media/host.jpg)\n\n![Elsewhere](https://example.com/a.jpg)\n',
            },
          },
        },
      ],
    };
    const html = await renderPage(
      { ...content, collections: [docs] },
      {
        path: "/docs/install",
        file: "content/collections/docs/install.md",
        content: { version: 1, data: docs.settings.template },
        entry: { collection: "docs", slug: "install" },
      },
      // Preparing the page rewrites the Markdown's links, with the base path, after the block made its HTML.
      {},
      {
        base: "/site/",
        media: {
          "/media/shell.jpg": { width: 1000, height: 500 },
          "/media/host.jpg": { width: 600, height: 400 },
          "/media/logo.svg": { width: 90, height: 30 },
        },
        imageWidths: [480, 800],
      },
    );
    const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
    // The first picture loads at once, and the others as they come near the screen, each no larger than it's shown.
    expect(main.match(/<img[^>]*>/g)).toEqual([
      '<img src="/site/media/shell.jpg" width="1000" height="500" srcset="/site/media-sizes/480/shell.jpg.webp 480w, /site/media-sizes/800/shell.jpg.webp 800w, /site/media/shell.jpg 1000w" sizes="100vw" alt="Shell">',
      '<img src="/site/media/logo.svg" width="90" height="30" loading="lazy" alt="Logo" title="Our logo">',
      '<img src="/site/media/host.jpg" width="600" height="400" loading="lazy" srcset="/site/media-sizes/480/host.jpg.webp 480w, /site/media/host.jpg 600w" sizes="auto, 100vw" style="contain-intrinsic-size:600px 400px" alt="Host">',
      '<img src="https://example.com/a.jpg" loading="lazy" alt="Elsewhere">',
    ]);
    expect(main).toContain('<h2 id="install-it">Install it</h2>');
    expect(main).toContain('href="/site/docs/install/"');
    expect(main).toContain("<td>GitLab</td>");
    // Light-only sites' code needs only the light colors.
    expect(main).toContain('<pre class="shiki github-light"');
    expect(main).toContain('aria-label="Copy"');
    // Its code says what it is and that it was copied in the words given, as the Code block's does.
    expect(main).toContain('data-gf-copied-label="Copied to the clipboard"');
    expect(main).toContain('aria-label="Shell command"');
    // What scrolls sideways can be focused, to scroll with the keyboard, and has a name: tables, and code in lists.
    expect(main).toContain('<div data-gf-scroll="" tabindex="0" role="group" aria-label="$&#39;s &#38; hosts"><table>');
    expect(main).toContain("</table></div>");
    const inList = main.slice(main.indexOf("<li>"));
    expect(inList).toMatch(/<pre class="shiki[^>]* tabindex="0" role="group" aria-label="Shell command">/);
    expect(inList.match(/<pre[^>]*>/)?.[0].match(/tabindex/g)).toHaveLength(1);
    expect(main).not.toMatch(/<script|href="javascript/);
  });

  it("builds a documentation page: navigation by section, headings on this page, previous and next", async () => {
    const doc = (slug: string, title: string, section: string, body: string): Entry => ({
      collection: "docs",
      slug,
      file: `content/collections/docs/${slug}.md`,
      path: `/docs/${slug}`,
      content: { version: 1, fields: { title, section, body } },
    });
    const docs: Collection = {
      id: "docs",
      file: "content/collections/docs/_collection.json",
      settings: collectionFileSchema.parse({
        version: 1,
        name: "Docs",
        entryName: "Page",
        path: "/docs/{slug}",
        fields: [
          { name: "title", label: "Title", type: "text" },
          {
            name: "section",
            label: "Section",
            type: "select",
            options: [
              { value: "start", label: "Getting started" },
              { value: "guides", label: "Guides" },
            ],
          },
          { name: "body", label: "Text", type: "richtext" },
        ],
        markdown: { body: "body" },
        template: {
          root: { props: { title: "{title}" } },
          content: [
            {
              type: "CollectionNav",
              props: { id: "n", collection: "", groupBy: "section", heading: "", className: "" },
            },
            { type: "OnThisPage", props: { id: "o", heading: "On this page", depth: "2", className: "" } },
            {
              type: "EntryPager",
              props: { id: "p", groupBy: "section", previousLabel: "Previous", nextLabel: "Next", className: "" },
            },
          ],
        },
      }),
      entries: [
        doc("intro", "Introduction", "start", "Hi"),
        doc("pages", "Pages", "guides", "Text"),
        doc("install", "Install", "start", "## Requirements\n\n### Node\n\n## Steps"),
      ],
    };
    const html = await renderPage(
      { ...content, collections: [docs] },
      {
        path: "/docs/install",
        file: "content/collections/docs/install.md",
        content: { version: 1, data: docs.settings.template },
        entry: { collection: "docs", slug: "install" },
      },
    );
    const main = html.slice(html.indexOf("<main"), html.indexOf("</main>"));
    // Grouped in the order of the choices, then in the collection's order.
    expect(main.indexOf(">Getting started<")).toBeLessThan(main.indexOf(">Guides<"));
    expect(main).toMatch(/aria-current="page"[^>]*>Install<\/a>/);
    expect(main.indexOf(">Introduction<")).toBeLessThan(main.indexOf(">Install<"));
    expect(main).toContain('href="#requirements"');
    expect(main).toContain('href="#steps"');
    expect(main).not.toContain('href="#node"');
    expect(main).toMatch(/href="\/docs\/intro\/" rel="prev"[^>]*>.*Introduction/);
    expect(main).toMatch(/href="\/docs\/pages\/" rel="next"[^>]*>.*Pages/);
  });

  it("leaves entry fields out of the page editor", () => {
    expect(Object.keys(createPuckConfig({ blocks, categories }, "page").components)).not.toContain("EntryField");
  });
});

describe("Search", () => {
  it("gives its box only its text, never Puck's functions, which Next.js can't send to the browser", () => {
    let element: { props: { children: { props: Record<string, unknown> } } } | undefined;
    // Rendered inside a site, as Puck renders blocks, keeping what the block gives its box.
    function Capture() {
      element = blocks.Search.render({
        id: "Search-1",
        className: "",
        label: "Search the site",
        placeholder: "Search",
        noResults: "Nothing matches “{query}”.",
        unavailable: "Search works on the published site.",
        puck: { isEditing: false, renderDropZone: () => null, dragRef: null, metadata: {} },
        editMode: false,
      } as never) as typeof element;
      return null;
    }
    const settings = siteSettingsSchema.parse({ version: 1, title: "Test" });
    renderToStaticMarkup(
      <SiteProvider value={{ settings, menus: {}, path: "/", collections: [] }}>
        <Capture />
      </SiteProvider>,
    );
    expect(element?.props.children.props).toEqual({
      label: "Search the site",
      placeholder: "Search",
      noResults: "Nothing matches “{query}”.",
      unavailable: "Search works on the published site.",
    });
  });
});

describe("themes' headers and footers", () => {
  it("name every setting of the blocks they may use whose address a page loads", () => {
    const loaded: string[] = [];
    const visit = (fields: Record<string, unknown> | undefined) => {
      for (const [name, field] of Object.entries(fields ?? {})) {
        const each = field as {
          metadata?: { media?: unknown };
          objectFields?: Record<string, unknown>;
          arrayFields?: Record<string, unknown>;
        };
        if (each.metadata?.media) loaded.push(name);
        visit(each.objectFields);
        visit(each.arrayFields);
      }
    };
    for (const type of THEME_LAYOUT_BLOCKS) {
      const block = (blocks as Record<string, { fields?: Record<string, unknown> }>)[type];
      expect(block, type).toBeDefined();
      visit(block?.fields);
    }
    expect(loaded.length).toBeGreaterThan(0);
    for (const name of loaded) expect(THEME_LOADED_PROPS, name).toContain(name);
  });
});

describe("Blocks in the editor", () => {
  const settings = siteSettingsSchema.parse({ version: 1, title: "Test" });
  const puck = { isEditing: true, renderDropZone: () => null, dragRef: null, metadata: {} };
  /** What Puck's editor gives a block for words typed into on the page (`contentEditable`): the box, not the text. */
  const typedIn = (value: unknown) => <span data-typed-in="">{typeof value === "string" ? value : ""}</span>;
  const typedInto = (field: Field) =>
    (field.type === "text" || field.type === "textarea" || field.type === "richtext") && field.contentEditable === true;

  /** A block's props as the editor gives them: its words typed in on the page as boxes, and its slots as components. */
  function asInEditor(fields: Fields, props: Record<string, unknown>): Record<string, unknown> {
    const shown: Record<string, unknown> = { ...props };
    for (const [name, field] of Object.entries(fields)) {
      if (typedInto(field)) shown[name] = typedIn(props[name]);
      else if (field.type === "slot") shown[name] = () => null;
    }
    return shown;
  }

  function editing(name: keyof typeof blocks, props: Record<string, unknown> = {}): string {
    const config = blocks[name];
    const Block = config.render as unknown as ComponentType<Record<string, unknown>>;
    const shown = asInEditor((config.fields ?? {}) as Fields, { id: "b", ...config.defaultProps, ...props });
    return renderToStaticMarkup(
      <SiteProvider value={{ settings, menus: {}, path: "/", collections: [] }}>
        <Block {...shown} puck={puck} editMode={false} />
      </SiteProvider>,
    );
  }

  it("draws every block whose words are typed in on the page, with the boxes they're typed into", () => {
    const typed = (Object.keys(blocks) as Array<keyof typeof blocks>).filter((name) =>
      Object.values(blocks[name].fields ?? {}).some(typedInto),
    );
    expect(typed).toContain("AnnouncementBar");
    // Blocks that show a note until something is chosen.
    const chosen: Partial<Record<keyof typeof blocks, Record<string, unknown>>> = {
      File: { file: "/media/rota.pdf" },
      Donate: { url: "https://donate.stripe.com/test" },
    };
    for (const name of typed) expect(editing(name, chosen[name]), name).toContain("data-typed-in");
  });

  it("shows an Announcement bar in the editor with its message's box, even before it has a message", () => {
    for (const message of ["Midnight Mass is at 10 this year", ""]) {
      const html = editing("AnnouncementBar", { message, closable: true, href: "/christmas", linkLabel: "See" });
      expect(html).toContain('<p class="gf-announcement-message m-0"><span data-typed-in="">');
      expect(html).toContain(">See</a>");
      // Only the published bar, with its text, is remembered when closed and named for screen readers.
      expect(html).not.toContain("data-gf-announcement=");
      expect(html).not.toMatch(/<section[^>]*aria-label=/);
    }
  });

  it("leaves out an Announcement bar whose message isn't text, rather than stopping the page", async () => {
    const bar = { ...blocks.AnnouncementBar.defaultProps, id: "a", message: 42 };
    const html = await render([{ type: "AnnouncementBar", props: bar }]);
    expect(html).not.toContain("gf-announcement");
  });
});
